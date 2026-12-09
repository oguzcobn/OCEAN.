import * as THREE from 'three';
import {FEEDER, FEEDER_SECTIONS, feederDeckSheer, feederHalfBeam, feederHullGeometry} from './ContainerFeederProfile';

interface BoxSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

function createMergedBoxes(specs: BoxSpec[]): THREE.BufferGeometry {
  const base = new THREE.BoxGeometry(1, 1, 1);
  const bPos = base.getAttribute('position');
  const bNorm = base.getAttribute('normal');
  const bUv = base.getAttribute('uv');
  const bIdx = base.getIndex()!;
  const vPerBox = bPos.count;
  const iPerBox = bIdx.count;

  const positions = new Float32Array(specs.length * vPerBox * 3);
  const normals = new Float32Array(specs.length * vPerBox * 3);
  const uvs = new Float32Array(specs.length * vPerBox * 2);
  const indices = new Uint32Array(specs.length * iPerBox);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3();

  for (let bi = 0; bi < specs.length; bi++) {
    const sp = specs[bi];
    e.set(sp.rx ?? 0, sp.ry ?? 0, sp.rz ?? 0);
    q.setFromEuler(e);
    p.set(sp.x, sp.y, sp.z);
    s.set(sp.sx, sp.sy, sp.sz);
    m.compose(p, q, s);
    nm.getNormalMatrix(m);

    const vOff = bi * vPerBox;
    for (let vi = 0; vi < vPerBox; vi++) {
      v.fromBufferAttribute(bPos, vi).applyMatrix4(m);
      positions[(vOff + vi) * 3] = v.x;
      positions[(vOff + vi) * 3 + 1] = v.y;
      positions[(vOff + vi) * 3 + 2] = v.z;

      v.fromBufferAttribute(bNorm, vi).applyMatrix3(nm).normalize();
      normals[(vOff + vi) * 3] = v.x;
      normals[(vOff + vi) * 3 + 1] = v.y;
      normals[(vOff + vi) * 3 + 2] = v.z;

      uvs[(vOff + vi) * 2] = bUv.getX(vi);
      uvs[(vOff + vi) * 2 + 1] = bUv.getY(vi);
    }

    const iOff = bi * iPerBox;
    for (let ii = 0; ii < iPerBox; ii++) {
      indices[iOff + ii] = bIdx.getX(ii) + vOff;
    }
  }

  base.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

function makeContainerTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 256;

  // Albedo overlay (neutral white-modulated corrugated steel + structural rails + ISO corner castings + subtle salt wear)
  const cMap = document.createElement('canvas');
  cMap.width = w;
  cMap.height = h;
  const ctx = cMap.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#e8e8e6';
  ctx.fillRect(0, 0, w, h);

  // Corrugated vertical steel ribs (trapezoidal light/shadow)
  const ribCount = 26;
  const ribW = (w - 36) / ribCount;
  for (let i = 0; i < ribCount; i++) {
    const rx = 18 + i * ribW;
    const grad = ctx.createLinearGradient(rx, 0, rx + ribW, 0);
    grad.addColorStop(0.0, '#b5b7b9');
    grad.addColorStop(0.22, '#f5f6f7');
    grad.addColorStop(0.52, '#e4e5e6');
    grad.addColorStop(0.78, '#aeb2b5');
    grad.addColorStop(1.0, '#cfd2d4');
    ctx.fillStyle = grad;
    ctx.fillRect(rx, 20, ribW, h - 40);
  }

  // Top and bottom longitudinal structural rails
  ctx.fillStyle = '#d3d5d7';
  ctx.fillRect(0, 0, w, 20);
  ctx.fillRect(0, h - 20, w, 20);
  ctx.fillStyle = '#9aa0a4';
  ctx.fillRect(0, 18, w, 3);
  ctx.fillRect(0, h - 21, w, 3);

  // End corner posts & subtle door locking-bar lines
  ctx.fillStyle = '#cfd1d3';
  ctx.fillRect(0, 0, 18, h);
  ctx.fillRect(w - 18, 0, 18, h);
  ctx.fillStyle = '#7b8085';
  ctx.fillRect(17, 18, 2, h - 36);
  ctx.fillRect(w - 19, 18, 2, h - 36);

  // Subtle vertical door seam & 4 galvanized locking rods (visible on container end faces & side trim)
  ctx.fillStyle = '#8b9094';
  ctx.fillRect(w * 0.5 - 1, 20, 2, h - 40);
  ctx.fillStyle = '#dcdfe2';
  for (const fx of [0.24, 0.42, 0.58, 0.76]) {
    ctx.fillRect(w * fx - 1.5, 22, 3, h - 44);
  }

  // ISO corner castings (darkened recessed blocks at all 4 corners)
  ctx.fillStyle = '#5c6064';
  const cw = 20, ch = 20;
  ctx.fillRect(0, 0, cw, ch);
  ctx.fillRect(w - cw, 0, cw, ch);
  ctx.fillRect(0, h - ch, cw, ch);
  ctx.fillRect(w - cw, h - ch, cw, ch);
  ctx.fillStyle = '#2d3135';
  for (const [cx, cy] of [[5, 6], [w - 15, 6], [5, h - 14], [w - 15, h - 14]]) {
    ctx.fillRect(cx, cy, 10, 8);
  }

  // Subtle marine weathering & salt streaks along bottom rail
  const wear = ctx.createLinearGradient(0, h - 55, 0, h);
  wear.addColorStop(0, 'rgba(80, 68, 56, 0)');
  wear.addColorStop(1, 'rgba(65, 52, 42, 0.24)');
  ctx.fillStyle = wear;
  ctx.fillRect(0, h - 55, w, 55);

  // Bump map for corrugated depth
  const cBump = document.createElement('canvas');
  cBump.width = w;
  cBump.height = h;
  const bCtx = cBump.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);
  for (let i = 0; i < ribCount; i++) {
    const rx = 18 + i * ribW;
    const grad = bCtx.createLinearGradient(rx, 0, rx + ribW, 0);
    grad.addColorStop(0.0, '#2a2a2a');
    grad.addColorStop(0.28, '#f0f0f0');
    grad.addColorStop(0.58, '#e8e8e8');
    grad.addColorStop(0.84, '#242424');
    grad.addColorStop(1.0, '#606060');
    bCtx.fillStyle = grad;
    bCtx.fillRect(rx, 20, ribW, h - 40);
  }
  bCtx.fillStyle = '#d8d8d8';
  bCtx.fillRect(0, 0, w, 19);
  bCtx.fillRect(0, h - 19, w, 19);
  bCtx.fillRect(0, 0, 17, h);
  bCtx.fillRect(w - 17, 0, 17, h);

  // Roughness map (painted steel slightly smoother on ridges, rougher in weathered crevices)
  const cRough = document.createElement('canvas');
  cRough.width = w;
  cRough.height = h;
  const rCtx = cRough.getContext('2d')!;
  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, 0, w, h);
  for (let i = 0; i < ribCount; i++) {
    const rx = 18 + i * ribW;
    rCtx.fillStyle = '#9c9c9c';
    rCtx.fillRect(rx + ribW * 0.2, 20, ribW * 0.42, h - 40);
    rCtx.fillStyle = '#d0d0d0';
    rCtx.fillRect(rx + ribW * 0.75, 20, ribW * 0.2, h - 40);
  }
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, h - 24, w, 24);

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.anisotropy = 4;
  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.anisotropy = 4;
  return {map, bumpMap, roughnessMap};
}

function makeHullTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#e6eaee';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle welded steel strakes & vertical butt seams
  ctx.strokeStyle = 'rgba(20, 32, 44, 0.14)';
  ctx.lineWidth = 2;
  for (let y = 24; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(20, 32, 44, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 32; x < 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePropBladeGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.18, 0.25);
  shape.bezierCurveTo(-0.52, 0.85, -0.62, 1.75, -0.18, 2.38);
  shape.bezierCurveTo(0.18, 2.52, 0.56, 2.12, 0.52, 1.45);
  shape.bezierCurveTo(0.46, 0.88, 0.28, 0.42, 0.18, 0.25);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 1,
    curveSegments: 6,
  });
  geo.translate(0, 0, -0.06);
  geo.computeVertexNormals();
  return geo;
}

function makeRudderGeometry(): THREE.BufferGeometry {
  // Hydrofoil spade rudder cross-section extruded vertically
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.15);
  shape.bezierCurveTo(0.36, 0.92, 0.34, -0.15, 0.14, -1.15);
  shape.lineTo(0, -1.35);
  shape.lineTo(-0.14, -1.15);
  shape.bezierCurveTo(-0.34, -0.15, -0.36, 0.92, 0, 1.15);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 5.1,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.05,
    bevelSegments: 1,
    curveSegments: 6,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 2.55, -0.18);
  geo.computeVertexNormals();
  return geo;
}

function makeFlushDeckGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const [z, w] of FEEDER_SECTIONS) {
    const y = feederDeckSheer(z) + 0.04;
    const hw = Math.max(0.05, w * 0.985);
    positions.push(-hw, y, z, hw, y, z);
  }
  for (let i = 0; i < FEEDER_SECTIONS.length - 1; i++) {
    const a = i * 2, b = i * 2 + 1, c = b + 2, d = a + 2;
    indices.push(a, d, c, a, c, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Original 150 m merchant container feeder, fixed illustrative container load. Instanced boxes, no licensed assets. */
export class ContainerFeederModel {
  readonly group = new THREE.Group();
  private geometries = new Set<THREE.BufferGeometry>();
  private materials = new Set<THREE.Material>();
  private textures = new Set<THREE.Texture>();
  private prop = new THREE.Group();
  private rudder = new THREE.Group();
  private radar = new THREE.Group();
  private needles: THREE.Group[] = [];
  private nav: THREE.MeshStandardMaterial[] = [];
  private nightGlow: THREE.MeshStandardMaterial[] = [];
  private disposed = false;
  private containerCount = 0;

  constructor() {
    this.group.name = 'ContainerFeeder150';

    const mat = (
      color: number,
      roughness = 0.55,
      metalness = 0.12,
      extra?: Partial<THREE.MeshStandardMaterialParameters>,
    ) => {
      const m = new THREE.MeshStandardMaterial({color, roughness, metalness, ...extra});
      this.materials.add(m);
      return m;
    };

    const hullTex = makeHullTexture();
    if (hullTex) this.textures.add(hullTex);

    const hullMat = mat(0x1f394d, 0.56, 0.18, hullTex ? {map: hullTex} : undefined);
    const bootTop = mat(0xdbe0dd, 0.52, 0.08);
    const antiFouling = mat(0x8e3326, 0.62, 0.08);
    const deckMat = mat(0x4b5b5c, 0.84, 0.08);
    const hatchMat = mat(0x5b4238, 0.78, 0.14);
    const whiteMat = mat(0xe8eae6, 0.40, 0.08);
    const offWhiteMat = mat(0xd5d8d3, 0.48, 0.10);
    const glassMat = mat(0x1c3442, 0.14, 0.58);
    const cabinGlowMat = mat(0x203846, 0.18, 0.45);
    cabinGlowMat.emissive.setHex(0xffc978);
    cabinGlowMat.emissiveIntensity = 0;
    this.nightGlow.push(cabinGlowMat);

    const funnelRed = mat(0xa33a2b, 0.46, 0.12);
    const steelMat = mat(0x8d979a, 0.36, 0.68);
    const darkSteelMat = mat(0x363d42, 0.48, 0.58);
    const bronzeMat = mat(0xb68d46, 0.26, 0.78);
    const blackMat = mat(0x202528, 0.65, 0.22);
    const lifeboatOrange = mat(0xd95a22, 0.38, 0.12);
    const safetyYellow = mat(0xd4aa3c, 0.46, 0.18);
    const needleMat = mat(0xf5c44f, 0.3, 0.2);

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
    const sphereGeo = new THREE.SphereGeometry(1, 10, 8);
    const coneGeo = new THREE.ConeGeometry(0.62, 1.35, 12);

    const mesh = (
      g: THREE.BufferGeometry,
      m: THREE.Material | THREE.Material[],
      x = 0,
      y = 0,
      z = 0,
      parent: THREE.Object3D = this.group,
    ) => {
      this.geometries.add(g);
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    };
    const box = (
      m: THREE.Material,
      x: number,
      y: number,
      z: number,
      sx: number,
      sy: number,
      sz: number,
      parent: THREE.Object3D = this.group,
    ) => {
      const o = mesh(boxGeo, m, x, y, z, parent);
      o.scale.set(sx, sy, sz);
      return o;
    };
    const cyl = (
      m: THREE.Material,
      x: number,
      y: number,
      z: number,
      r: number,
      h: number,
      parent: THREE.Object3D = this.group,
    ) => {
      const o = mesh(cylGeo, m, x, y, z, parent);
      o.scale.set(r, h, r);
      return o;
    };

    // 1. Sculpted 150 m x 24 m closed manifold hull with 3-band maritime paint (topsides / boot-top / antifouling)
    const hull = feederHullGeometry();
    const hullGeo = new THREE.BufferGeometry();
    hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(hull.positions, 3));
    hullGeo.setAttribute('uv', new THREE.Float32BufferAttribute(hull.uvs, 2));
    hullGeo.setIndex(hull.indices);
    hullGeo.computeVertexNormals();

    const p = hull.positions;
    const buckets: [number[], number[], number[]] = [[], [], []];
    for (let i = 0; i < hull.indices.length; i += 3) {
      const i0 = hull.indices[i], i1 = hull.indices[i + 1], i2 = hull.indices[i + 2];
      const maxY = Math.max(p[i0 * 3 + 1], p[i1 * 3 + 1], p[i2 * 3 + 1]);
      const matIdx = maxY <= 0.025 ? 2 : maxY <= 0.86 ? 1 : 0;
      buckets[matIdx].push(i0, i1, i2);
    }
    hullGeo.setIndex([...buckets[0], ...buckets[1], ...buckets[2]]);
    hullGeo.clearGroups();
    hullGeo.addGroup(0, buckets[0].length, 0);
    hullGeo.addGroup(buckets[0].length, buckets[1].length, 1);
    hullGeo.addGroup(buckets[0].length + buckets[1].length, buckets[2].length, 2);
    mesh(hullGeo, [hullMat, bootTop, antiFouling]);

    // 2. Flush Lofted Weather Deck (exact hull sheer & taper, zero overhang)
    mesh(makeFlushDeckGeometry(), deckMat);
    // Forecastle green-water breakwater V-wall protecting Bay 8
    const bwLeft = box(whiteMat, -3.1, 8.2, 56.8, 6.4, 2.35, 0.45);
    bwLeft.rotation.y = 0.24;
    const bwRight = box(whiteMat, 3.1, 8.2, 56.8, 6.4, 2.35, 0.45);
    bwRight.rotation.y = -0.24;

    // 3. Instanced ISO 40-ft Containers (185 visual boxes across 5 PBR corrugated color buckets)
    const cTex = makeContainerTextures();
    if (cTex) {
      this.textures.add(cTex.map);
      this.textures.add(cTex.bumpMap);
      this.textures.add(cTex.roughnessMap);
    }
    const containerPalette = [0x2e5977, 0x9f3f2d, 0xc49f67, 0x3f6c5d, 0xb8752d];
    const containerMats = containerPalette.map(c =>
      mat(
        c,
        0.74,
        0.22,
        cTex ? {map: cTex.map, bumpMap: cTex.bumpMap, bumpScale: 0.14, roughnessMap: cTex.roughnessMap} : undefined,
      ),
    );

    const loads: {x: number; y: number; z: number; color: number}[] = [];
    const hatchSpecs: BoxSpec[] = [];
    const lashingSpecs: BoxSpec[] = [];

    for (let bay = 0; bay < 8; bay++) {
      const z = -34 + bay * 11.6;
      const half = Math.min(feederHalfBeam(z - 5.675), feederHalfBeam(z + 5.675));
      const hatchW = Math.max(6, (half - 1.1) * 2);
      // Raised steel hatch coaming + pontoon hatch cover under each bay
      hatchSpecs.push({x: 0, y: 6.72, z, sx: hatchW, sy: 0.36, sz: 11.15});
      for (let lane = -3; lane <= 3; lane++) {
        const x = lane * 2.65;
        if (Math.abs(x) + 1.23 > half - 0.8) continue;
        const tiers = bay === 7 ? 2 : bay % 3 === 0 ? 3 : 4;
        for (let tier = 0; tier < tiers; tier++) {
          loads.push({
            x,
            y: 8.18 + tier * 2.62,
            z,
            color: (bay * 7 + (lane + 3) * 3 + tier * 2) % containerMats.length,
          });
        }
      }
    }

    const matrix = new THREE.Matrix4();
    for (let c = 0; c < containerMats.length; c++) {
      const group = loads.filter(l => l.color === c);
      const inst = new THREE.InstancedMesh(boxGeo, containerMats[c], group.length);
      this.geometries.add(boxGeo);
      for (let i = 0; i < group.length; i++) {
        const l = group[i];
        matrix.makeScale(2.44, 2.58, 11.35);
        matrix.setPosition(l.x, l.y, l.z);
        inst.setMatrixAt(i, matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      this.group.add(inst);
    }
    this.containerCount = loads.length;

    // Lashing bridges between container bays (walkway deck + vertical columns)
    for (const z of [-40.0, -28.2, -16.6, -5.0, 6.6, 18.2, 29.8, 41.4, 53.0]) {
      const half = feederHalfBeam(z);
      const span = Math.max(8, half * 1.72);
      lashingSpecs.push({x: 0, y: 8.95, z, sx: span, sy: 0.16, sz: 0.55});
      lashingSpecs.push({x: 0, y: 9.75, z, sx: span, sy: 0.08, sz: 0.08});
      for (const sx of [-span * 0.45, -span * 0.15, span * 0.15, span * 0.45]) {
        lashingSpecs.push({x: sx, y: 7.75, z, sx: 0.22, sy: 2.4, sz: 0.24});
      }
    }
    mesh(createMergedBoxes(hatchSpecs), hatchMat);
    mesh(createMergedBoxes(lashingSpecs), darkSteelMat);

    // 4. Multi-Tier Aft Accommodation & Panoramic Navigation Bridge (z = -46 .. -70)
    // A-Deck / B-Deck / C-Deck / D-Deck / Boat Deck (stepped aft profile)
    box(whiteMat, 0, 8.75, -56.5, 19.4, 4.4, 21.5);   // Lower accommodation (2 decks)
    box(whiteMat, 0, 12.6, -58.2, 17.8, 3.4, 18.0);   // Mid accommodation
    box(whiteMat, 0, 15.8, -59.5, 16.4, 3.1, 15.2);   // Upper officer deck
    box(whiteMat, 0, 18.4, -59.8, 15.4, 2.2, 13.0);   // Navigation bridge base

    // Recessed deck terrace walkways & overhangs
    box(deckMat, 0, 10.98, -47.0, 19.0, 0.12, 3.0);
    box(deckMat, 0, 14.32, -49.8, 17.4, 0.12, 2.4);
    box(deckMat, 0, 17.38, -51.8, 16.0, 0.12, 2.4);
    box(deckMat, 0, 17.38, -66.8, 16.0, 0.12, 3.2);

    // Bridge front angled visor, panoramic bridge glazing & full-beam cantilevered bridge wings
    box(whiteMat, 0, 19.65, -59.6, 15.6, 2.15, 11.4); // Bridge wheelhouse core
    box(cabinGlowMat, 0, 19.75, -53.85, 15.2, 1.48, 0.22); // Forward panoramic bridge windows
    for (const x of [-7.82, 7.82]) {
      box(cabinGlowMat, x, 19.75, -59.2, 0.20, 1.48, 10.2); // Side bridge windows
    }
    box(whiteMat, 0, 20.95, -59.5, 24.4, 0.42, 12.4); // Compass deck / bridge roof extending over wings
    box(whiteMat, 0, 21.35, -53.4, 24.4, 0.35, 0.45); // Forward anti-glare bridge brow
    // Cantilevered bridge wings (port & starboard to full 24.4 m beam)
    for (const side of [-1, 1]) {
      box(whiteMat, side * 10.0, 18.55, -55.2, 4.6, 1.35, 4.4);
      box(deckMat, side * 10.0, 19.26, -55.2, 4.5, 0.10, 4.2);
      box(offWhiteMat, side * 11.95, 19.95, -55.2, 0.42, 1.15, 3.6); // Wing weather screen
      // Wing diagonal support strut
      const strut = box(whiteMat, side * 9.8, 17.1, -55.2, 3.8, 0.36, 0.55);
      strut.rotation.z = side * 0.52;
    }

    // Accommodation porthole & window strips + vertical bridge mullions (merged for minimal draw calls)
    const windowSpecs: BoxSpec[] = [];
    const mullionSpecs: BoxSpec[] = [];
    // Bridge vertical mullions
    for (const x of [-6.4, -4.2, -2.1, 0, 2.1, 4.2, 6.4]) {
      mullionSpecs.push({x, y: 19.75, z: -53.72, sx: 0.14, sy: 1.52, sz: 0.14});
    }
    // Forward cabin windows on A/B/C/D tiers
    for (const [y, z, halfW] of [
      [9.4, -45.72, 8.2],
      [12.9, -49.18, 7.6],
      [16.0, -51.88, 6.8],
    ]) {
      for (let x = -halfW; x <= halfW + 0.01; x += 2.2) {
        windowSpecs.push({x, y, z, sx: 1.15, sy: 0.78, sz: 0.12});
      }
    }
    // Side cabin windows
    for (const side of [-1, 1]) {
      for (const [y, x, zStart, zEnd] of [
        [9.4, side * 9.72, -48, -65],
        [12.9, side * 8.92, -51, -65],
        [16.0, side * 8.22, -53.5, -65],
      ]) {
        for (let z = zStart; z >= zEnd; z -= 2.8) {
          windowSpecs.push({x, y, z, sx: 0.12, sy: 0.78, sz: 1.15});
        }
      }
    }
    mesh(createMergedBoxes(windowSpecs), cabinGlowMat);
    mesh(createMergedBoxes(mullionSpecs), darkSteelMat);

    // 5. Sculpted Merchant Funnel / Exhaust Casing & Twin Uptake Pipes
    box(whiteMat, 0, 23.2, -65.2, 4.8, 4.4, 5.4);
    box(funnelRed, 0, 25.8, -65.4, 4.9, 1.35, 5.2);
    box(blackMat, 0, 26.85, -65.6, 4.4, 0.78, 4.6);
    for (const x of [-0.95, 0.95]) {
      cyl(darkSteelMat, x, 27.6, -65.7, 0.48, 1.2);
    }
    // Engine casing ventilation louvers
    for (const side of [-1, 1]) {
      box(darkSteelMat, side * 2.45, 22.8, -65.2, 0.14, 2.2, 3.2);
    }

    // 6. Swept Radar Mast, Rotating X-Band Open-Array Scanner, Satcom Radomes & Forward Jackstaff
    cyl(whiteMat, 0, 24.4, -57.2, 0.36, 6.8);
    box(whiteMat, 0, 25.4, -57.2, 6.2, 0.24, 0.30); // Signal yardarm
    box(whiteMat, 0, 23.6, -57.2, 3.8, 0.20, 0.24); // Lower radar platform
    this.radar.position.set(0, 27.95, -57.2);
    this.group.add(this.radar);
    box(whiteMat, 0, 0, 0, 5.2, 0.24, 0.42, this.radar);
    cyl(darkSteelMat, 0, -0.25, 0, 0.28, 0.42, this.radar);
    // Secondary fixed S-band radar & twin white VSAT satcom radomes on compass deck
    box(whiteMat, 0, 24.0, -56.2, 2.6, 0.18, 0.26);
    for (const x of [-4.2, 4.2]) {
      cyl(whiteMat, x, 21.8, -58.5, 0.24, 1.3);
      mesh(sphereGeo, whiteMat, x, 22.65, -58.5).scale.setScalar(0.88);
    }
    // Forward forecastle mast / jackstaff
    cyl(whiteMat, 0, 11.4, 69.5, 0.18, 7.6);
    box(whiteMat, 0, 13.8, 69.5, 2.4, 0.14, 0.16);

    // 7. Lifeboats in Gravity Davits, Liferafts, Anchor Windlasses, Anchors & Mooring Deck Hardware
    for (const side of [-1, 1]) {
      // Enclosed orange lifeboat in white davit cradle
      const lb = box(lifeboatOrange, side * 9.55, 13.35, -60.5, 2.35, 1.45, 7.2);
      lb.rotation.z = side * 0.04;
      box(whiteMat, side * 9.55, 14.15, -60.5, 1.75, 0.32, 4.2); // Lifeboat canopy
      for (const dz of [-2.4, 2.4]) {
        box(whiteMat, side * 9.15, 12.6, -60.5 + dz, 1.3, 2.2, 0.32); // Davit arms
      }
      // White cylindrical liferaft canister
      const raft = cyl(whiteMat, side * 9.55, 11.55, -52.5, 0.42, 1.45);
      raft.rotation.x = Math.PI / 2;
      // Forecastle heavy anchor windlass & mooring bollards
      cyl(darkSteelMat, side * 3.1, 7.75, 63.5, 0.65, 1.15);
      box(darkSteelMat, side * 3.1, 7.55, 64.9, 1.4, 0.55, 2.2);
      cyl(blackMat, side * 4.6, 7.55, 61.5, 0.36, 0.95);
      cyl(blackMat, side * 4.6, 7.55, 63.2, 0.36, 0.95);
      // Hull recessed bower anchor at bow
      const anchorX = side * (feederHalfBeam(65.5) * 0.96);
      box(darkSteelMat, anchorX, 4.35, 65.5, 0.45, 2.1, 1.15);
      // Aft mooring bollards & winches
      cyl(blackMat, side * 6.8, 7.15, -71.5, 0.36, 0.95);
      box(darkSteelMat, side * 4.4, 7.25, -70.8, 1.6, 0.85, 1.9);
      // Safety yellow deck life-ring / rescue gear lockers
      box(safetyYellow, side * 8.9, 8.2, -53.2, 1.35, 0.65, 2.1);
    }

    // 8. Continuous Perimeter Railings, Exterior Companionway Stairs & Gunwale Bulwarks (merged static geometry)
    const railSpecs: BoxSpec[] = [];
    const stairSpecs: BoxSpec[] = [];
    for (const side of [-1, 1]) {
      const zStops = [-73, -67, -58, -48, -36, -24, -12, 0, 12, 24, 36, 48, 56, 63, 69, 73];
      for (let i = 0; i < zStops.length; i++) {
        const z = zStops[i];
        const x = side * (feederHalfBeam(z) * 0.95);
        const yBase = feederDeckSheer(z);
        railSpecs.push({x, y: yBase + 0.58, z, sx: 0.10, sy: 1.15, sz: 0.10});
        if (i < zStops.length - 1) {
          const z2 = zStops[i + 1];
          const x2 = side * (feederHalfBeam(z2) * 0.95);
          const y2 = feederDeckSheer(z2);
          const dx = x2 - x, dy = y2 - yBase, dz = z2 - z;
          const len = Math.hypot(dx, dy, dz);
          const yaw = Math.atan2(dx, dz);
          const pitch = -Math.atan2(dy, Math.hypot(dx, dz));
          for (const hOff of [0.58, 1.12]) {
            railSpecs.push({
              x: (x + x2) * 0.5,
              y: (yBase + y2) * 0.5 + hOff,
              z: (z + z2) * 0.5,
              sx: 0.08,
              sy: 0.08,
              sz: len,
              rx: pitch,
              ry: yaw,
            });
          }
        }
      }
      // Exterior bridge & accommodation stair flights
      stairSpecs.push({x: side * 8.95, y: 12.6, z: -48.6, sx: 0.95, sy: 0.16, sz: 4.4, rx: 0.72});
      stairSpecs.push({x: side * 8.25, y: 15.8, z: -51.0, sx: 0.90, sy: 0.16, sz: 4.0, rx: 0.72});
    }
    // Bridge wing & compass deck railings
    for (const [y, z, span] of [
      [21.75, -53.4, 24.2],
      [21.75, -65.5, 15.2],
      [19.85, -53.2, 24.0],
    ]) {
      railSpecs.push({x: 0, y, z, sx: span, sy: 0.08, sz: 0.08});
    }
    mesh(createMergedBoxes(railSpecs), steelMat);
    mesh(createMergedBoxes(stairSpecs), darkSteelMat);

    // 9. Bridge Helm Console & Dual Telemetry Gauges (exact 2-needle contract)
    box(blackMat, 0, 18.85, -55.3, 6.2, 0.52, 0.72);
    for (const x of [-1.3, 1.3]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 19.15, -55.65);
      this.group.add(pivot);
      box(needleMat, 0, 0.18, 0, 0.06, 0.36, 0.04, pivot);
      this.needles.push(pivot);
    }

    // 10. COLREG Navigation Lights (Port, Starboard, Aft Masthead, Fore Masthead, Stern)
    for (const [x, y, z, c] of [
      [-12.15, 20.1, -55.2, 0xff3322],
      [12.15, 20.1, -55.2, 0x22ff55],
      [0, 28.65, -57.2, 0xffffff],
      [0, 15.35, 69.5, 0xffffff],
      [0, 8.1, -74.6, 0xffffff],
    ]) {
      const m = mat(c, 0.3, 0.1);
      m.emissive.setHex(c);
      m.emissiveIntensity = 0;
      this.nav.push(m);
      mesh(sphereGeo, m, x, y, z).scale.setScalar(0.28);
    }

    // 11. Underwater Stern Skeg, Shaft Bossing, 5-Blade Skewed Bronze Propeller & Hydrofoil Spade Rudder
    box(antiFouling, 0, -5.05, -67.2, 1.35, 3.8, 10.5); // Stern deadwood / skeg
    const shaft = cyl(steelMat, 0, -5.15, -69.2, 0.56, 7.6);
    shaft.rotation.x = Math.PI / 2;

    this.prop.position.set(0, -5.15, -73);
    this.group.add(this.prop);
    const hub = cyl(bronzeMat, 0, 0, 0, 0.64, 1.45, this.prop);
    hub.rotation.x = Math.PI / 2;
    const spinner = mesh(coneGeo, bronzeMat, 0, 0, -1.25, this.prop);
    spinner.rotation.x = -Math.PI / 2;

    const bladeGeo = makePropBladeGeometry();
    for (let i = 0; i < 5; i++) {
      const bladeWrap = new THREE.Group();
      bladeWrap.rotation.z = (i * Math.PI * 2) / 5;
      this.prop.add(bladeWrap);
      const bladeMesh = mesh(bladeGeo, bronzeMat, 0, 0, 0, bladeWrap);
      bladeMesh.rotation.y = 0.44;
    }

    this.rudder.position.set(0, -4.8, -74.7);
    this.group.add(this.rudder);
    const rudderGeo = makeRudderGeometry();
    mesh(rudderGeo, antiFouling, 0, 0, 0, this.rudder);
    // Rudder stock / pintle horn
    cyl(steelMat, 0, 2.85, 0, 0.28, 1.6, this.rudder);
  }

  updateVisuals(dt: number, speed: number, throttle: number, rudder: number, sun: number) {
    if (this.disposed) return;
    const t = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.05)) : 0;
    const power = Number.isFinite(throttle) ? Math.max(-0.5, Math.min(1, throttle)) : 0;
    this.prop.rotation.z += power * 10 * t;
    this.rudder.rotation.y = Number.isFinite(rudder) ? Math.max(-1, Math.min(1, rudder)) * 0.4 : 0;
    this.radar.rotation.y += t * 0.85;
    this.needles[0].rotation.z = 2.2 - 4.4 * Math.min(1, Math.abs(Number.isFinite(speed) ? speed : 0) / FEEDER.speedLimit);
    this.needles[1].rotation.z = 2.2 - 4.4 * Math.abs(power);
    const night = sun < 0;
    for (const m of this.nav) m.emissiveIntensity = night ? 1.8 : 0;
    for (const m of this.nightGlow) m.emissiveIntensity = night ? 0.65 : 0;
  }

  getStats() {
    let meshes = 0;
    let triangles = 0;
    this.group.traverse(o => {
      if (o instanceof THREE.Mesh) {
        meshes++;
        triangles +=
          ((o.geometry.index?.count ?? o.geometry.getAttribute('position').count) / 3) *
          (o instanceof THREE.InstancedMesh ? o.count : 1);
      }
    });
    return {
      meshes,
      triangles,
      disposed: this.disposed,
      propellers: 1,
      rudders: 1,
      gauges: this.needles.length,
      visibleContainers: this.containerCount,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    this.group.traverse(o => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.group.clear();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.clear();
    this.materials.clear();
    this.textures.clear();
  }
}
