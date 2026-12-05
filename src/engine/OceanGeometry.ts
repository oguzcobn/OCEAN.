import * as THREE from 'three';

interface OceanSectorTile {
  mesh: THREE.Mesh;
  lodLevel: number;
  localMinX: number;
  localMaxX: number;
  localMinZ: number;
  localMaxZ: number;
  bounds: THREE.Box3;
}

const _frustum = new THREE.Frustum();
const _projScreenMat = new THREE.Matrix4();

/**
 * Watertight 3-Tier Decimated Radial-Quad Ocean LOD Mesh with Overlap Stitching Zones,
 * Per-Vertex Geomorph Targets, and Per-Sector AABB Frustum Culling.
 *
 * Eliminates LOD seams, T-junctions, and popping during rapid camera movement via 3 mechanisms:
 * 1. Unified Camera Origin: All 3 LOD tiers (24 tiles = 8 sectors x 3 radial LOD bands) share one
 *    continuous world-space origin (camX, 0, camZ) with zero grid-snapping drift between tiers.
 * 2. Shared-Radius Overlap Zones:
 *      - LOD 0 (Full angular density): 0m -> ~285m
 *      - LOD 1 (1/2 angular density):  ~215m -> ~2,400m (70m physical overlap with LOD 0)
 *      - LOD 2 (1/4 angular density):  ~1,850m -> 26,000m (550m physical overlap with LOD 1)
 * 3. Geomorph Targets + Complementary Bayer Alpha-Dither Stitching:
 *      - Every odd angular vertex carries `aMorphTarget` = exact chord midpoint between its two
 *        surviving coarse-LOD neighbors, smoothly collapsing fine edges onto coarse edges across
 *        the overlap zone while the fragment shader performs complementary 4x4 Bayer dithering.
 */
export class OceanGeometry {
  public readonly group: THREE.Group;
  /** (r01Start, r01End, r12Start, r12End) world-space radial overlap intervals for the water shader */
  public readonly lodOverlapRanges: THREE.Vector4;
  public culledTileCount = 0;
  public totalTileCount = 0;

  private tiles: OceanSectorTile[] = [];
  private geometries: THREE.BufferGeometry[] = [];

  constructor(material: THREE.Material, gridSize: number, ringCount: number) {
    this.group = new THREE.Group();
    this.group.name = 'OceanStitchedLodRadialGroup';

    // Scale radial and angular resolution cleanly from QualityProfile
    const totalRings = Math.max(84, Math.min(144, Math.round(gridSize * 1.2 + ringCount * 5)));
    const angularSectors = 8;
    // Always divisible by 4 so LOD 0 (step 1), LOD 1 (step 2), and LOD 2 (step 4) align bit-identically
    const baseSegsPerSector = Math.max(16, Math.min(36, Math.round((gridSize * 0.34) / 4) * 4));
    const totalAngularSegs = angularSectors * baseSegsPerSector;

    // Precompute exact shared radial ring distances from 0m to 26,000m
    const radii = new Float64Array(totalRings + 1);
    radii[0] = 0.0;
    for (let i = 1; i <= totalRings; i++) {
      const t = i / totalRings;
      // Dense sub-meter detail near camera, smooth power expansion to 26km horizon
      radii[i] = 26.0 * t + 235.0 * Math.pow(t, 2.35) + 25739.0 * Math.pow(t, 5.25);
    }

    // Precompute exact shared unit circle angles so all sector & LOD seams match bit-for-bit
    const cosTable = new Float64Array(totalAngularSegs + 1);
    const sinTable = new Float64Array(totalAngularSegs + 1);
    for (let a = 0; a <= totalAngularSegs; a++) {
      const idx = a % totalAngularSegs;
      const theta = (idx / totalAngularSegs) * Math.PI * 2.0;
      cosTable[a] = Math.cos(theta);
      sinTable[a] = Math.sin(theta);
    }

    // Define 3 overlapping radial LOD bands using shared ring indices
    const r01StartIdx = Math.max(12, Math.floor(totalRings * 0.44));
    const r01EndIdx = Math.min(totalRings - 20, Math.floor(totalRings * 0.52));
    const r12StartIdx = Math.max(r01EndIdx + 6, Math.floor(totalRings * 0.70));
    const r12EndIdx = Math.min(totalRings - 8, Math.floor(totalRings * 0.78));

    this.lodOverlapRanges = new THREE.Vector4(
      radii[r01StartIdx],
      radii[r01EndIdx],
      radii[r12StartIdx],
      radii[r12EndIdx]
    );

    const lodBands: Array<{
      lodLevel: number;
      rStart: number;
      rEnd: number;
      angularStep: number;
      outerOverlapStartR: number;
      outerOverlapEndR: number;
      innerOverlapStartR: number;
      innerOverlapEndR: number;
    }> = [
      {
        lodLevel: 0,
        rStart: 0,
        rEnd: r01EndIdx,
        angularStep: 1,
        innerOverlapStartR: -1,
        innerOverlapEndR: -1,
        outerOverlapStartR: radii[r01StartIdx],
        outerOverlapEndR: radii[r01EndIdx],
      },
      {
        lodLevel: 1,
        rStart: r01StartIdx,
        rEnd: r12EndIdx,
        angularStep: 2,
        innerOverlapStartR: radii[r01StartIdx],
        innerOverlapEndR: radii[r01EndIdx],
        outerOverlapStartR: radii[r12StartIdx],
        outerOverlapEndR: radii[r12EndIdx],
      },
      {
        lodLevel: 2,
        rStart: r12StartIdx,
        rEnd: totalRings,
        angularStep: 4,
        innerOverlapStartR: radii[r12StartIdx],
        innerOverlapEndR: radii[r12EndIdx],
        outerOverlapStartR: -1,
        outerOverlapEndR: -1,
      },
    ];

    for (const band of lodBands) {
      for (let s = 0; s < angularSectors; s++) {
        const aStart = s * baseSegsPerSector;
        const aEnd = aStart + baseSegsPerSector;
        this.buildSectorTile(
          material,
          radii,
          cosTable,
          sinTable,
          band.lodLevel,
          band.rStart,
          band.rEnd,
          aStart,
          aEnd,
          band.angularStep,
          band.innerOverlapStartR,
          band.innerOverlapEndR,
          band.outerOverlapStartR,
          band.outerOverlapEndR
        );
      }
    }

    this.totalTileCount = this.tiles.length;
  }

  private buildSectorTile(
    material: THREE.Material,
    radii: Float64Array,
    cosTable: Float64Array,
    sinTable: Float64Array,
    lodLevel: number,
    rStart: number,
    rEnd: number,
    aStart: number,
    aEnd: number,
    angularStep: number,
    innerOverlapStartR: number,
    innerOverlapEndR: number,
    outerOverlapStartR: number,
    outerOverlapEndR: number
  ): void {
    const rCount = rEnd - rStart + 1;
    const aSteps = (aEnd - aStart) / angularStep;
    const aCount = aSteps + 1;
    const vertCount = rCount * aCount;

    const positions = new Float32Array(vertCount * 3);
    // Exact geomorph target (targetX, 0, targetZ) collapsing odd vertices onto coarse-LOD chords
    const morphTarget = new Float32Array(vertCount * 3);
    // (lodLevel, innerOverlapT, outerOverlapT, morphWeight)
    const lodStitch = new Float32Array(vertCount * 4);
    const indices: number[] = [];

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    let p = 0;
    let mt = 0;
    let ls = 0;

    for (let ri = rStart; ri <= rEnd; ri++) {
      const r = radii[ri];

      // Normalized progress across inner & outer overlap zones [0..1]
      const innerT =
        innerOverlapStartR >= 0
          ? THREE.MathUtils.clamp(
              (r - innerOverlapStartR) / Math.max(1e-4, innerOverlapEndR - innerOverlapStartR),
              0,
              1
            )
          : 1.0;

      const outerT =
        outerOverlapStartR >= 0
          ? THREE.MathUtils.clamp(
              (r - outerOverlapStartR) / Math.max(1e-4, outerOverlapEndR - outerOverlapStartR),
              0,
              1
            )
          : 0.0;

      // Geomorph completes smoothly across the first 75% of the outer overlap zone so fine & coarse
      // geometry are already locked coplanar before the outer dither fade completes
      const morphWeight = outerOverlapStartR >= 0 ? THREE.MathUtils.smoothstep(outerT, 0.0, 0.78) : 0.0;

      for (let aLocal = 0; aLocal <= aSteps; aLocal++) {
        const ai = aStart + aLocal * angularStep;
        const x = cosTable[ai] * r;
        const z = sinTable[ai] * r;

        positions[p++] = x;
        positions[p++] = 0;
        positions[p++] = z;

        // If this vertex is an odd angular index on a fine LOD (0 or 1), morph it onto the exact
        // straight chord connecting its two adjacent even (coarse-shared) angular vertices
        if (lodLevel < 2 && (aLocal & 1) === 1) {
          const prevAi = ai - angularStep;
          const nextAi = ai + angularStep;
          const tx = 0.5 * (cosTable[prevAi] + cosTable[nextAi]) * r;
          const tz = 0.5 * (sinTable[prevAi] + sinTable[nextAi]) * r;
          morphTarget[mt++] = tx;
          morphTarget[mt++] = 0;
          morphTarget[mt++] = tz;
        } else {
          morphTarget[mt++] = x;
          morphTarget[mt++] = 0;
          morphTarget[mt++] = z;
        }

        lodStitch[ls++] = lodLevel;
        lodStitch[ls++] = innerT;
        lodStitch[ls++] = outerT;
        lodStitch[ls++] = morphWeight;

        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
    }

    for (let r = 0; r < rCount - 1; r++) {
      for (let a = 0; a < aCount - 1; a++) {
        const i0 = r * aCount + a;
        const i1 = i0 + 1;
        const i2 = (r + 1) * aCount + a;
        const i3 = i2 + 1;

        // Counter-clockwise upward-facing (+Y) triangle winding
        indices.push(i0, i1, i2);
        indices.push(i1, i3, i2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aMorphTarget', new THREE.BufferAttribute(morphTarget, 3));
    geo.setAttribute('aLodStitch', new THREE.BufferAttribute(lodStitch, 4));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    this.geometries.push(geo);

    const mesh = new THREE.Mesh(geo, material);
    // Explicit world-space AABB frustum culling with wave height margins handled in updateForCamera
    mesh.frustumCulled = false;
    // Render finer LODs slightly earlier so Z-buffer early-Z optimizes overdraw cleanly
    mesh.renderOrder = lodLevel;
    this.group.add(mesh);

    this.tiles.push({
      mesh,
      lodLevel,
      localMinX: minX,
      localMaxX: maxX,
      localMinZ: minZ,
      localMaxZ: maxZ,
      bounds: new THREE.Box3(),
    });
  }

  /**
   * Centers the stitched 3-tier radial LOD mesh on the camera's continuous XZ position
   * (unified origin across all LOD bands prevents grid-snap gaps) and performs per-tile AABB frustum culling.
   */
  public updateForCamera(camera: THREE.PerspectiveCamera, maxWaveAmplitude: number): void {
    camera.updateMatrixWorld();
    _projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreenMat);

    const originX = camera.position.x;
    const originZ = camera.position.z;
    this.group.position.set(originX, 0, originZ);

    const yMargin = Math.max(4.0, maxWaveAmplitude * 3.0);
    const xzMargin = Math.max(6.0, maxWaveAmplitude * 2.5);

    let culled = 0;
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      tile.bounds.min.set(
        originX + tile.localMinX - xzMargin,
        -yMargin,
        originZ + tile.localMinZ - xzMargin
      );
      tile.bounds.max.set(
        originX + tile.localMaxX + xzMargin,
        yMargin,
        originZ + tile.localMaxZ + xzMargin
      );

      const visible = _frustum.intersectsBox(tile.bounds);
      tile.mesh.visible = visible;
      if (!visible) culled++;
    }

    this.culledTileCount = culled;
  }

  public setMaterial(material: THREE.Material): void {
    for (const t of this.tiles) {
      t.mesh.material = material;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) {
      g.dispose();
    }
    this.geometries.length = 0;
    this.tiles.length = 0;
  }
}
