import * as THREE from 'three';
import {PATROL, patrolDeckY, patrolHalfBeam, patrolHullGeometry, patrolKeelDepth} from './PatrolVesselProfile';

/**
 * Original procedural 50 m wave-piercing offshore patrol vessel (OFFSHORE PATROL 50).
 * No imported artwork, reference textures, logos, or third-party CAD geometry.
 */

interface RawMeshPart {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function createProceduralDeckTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  // Non-slip dark maritime steel/composite deck with subtle panel seams & salt wear
  ctx.fillStyle = '#4b555d';
  ctx.fillRect(0, 0, 256, 256);
  // Fine non-slip diamond grit
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  for (let y = 0; y < 256; y += 8) {
    for (let x = (y % 16 === 0 ? 0 : 4); x < 256; x += 8) {
      ctx.fillRect(x, y, 2, 2);
    }
  }
  // Subtle welded deck-plate seams
  ctx.strokeStyle = 'rgba(20,26,30,0.38)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  // Faint sea-salt & moisture streaks
  ctx.fillStyle = 'rgba(215,226,232,0.05)';
  for (let i = 0; i < 36; i++) {
    const px = (i * 73) % 256;
    const py = (i * 139) % 256;
    ctx.fillRect(px, py, 14 + (i % 18), 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHullRoughnessTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  // Base satin naval paint roughness (~0.38) with subtle waterline salt & plate micro-variation
  ctx.fillStyle = '#626262';
  ctx.fillRect(0, 0, 256, 128);
  // Subtle vertical hull frame ripples
  ctx.fillStyle = 'rgba(130,130,130,0.16)';
  for (let x = 0; x < 256; x += 16) ctx.fillRect(x, 0, 2, 128);
  // Slightly rougher salt-spray band near lower hull
  const grad = ctx.createLinearGradient(0, 80, 0, 128);
  grad.addColorStop(0, 'rgba(170,170,170,0)');
  grad.addColorStop(1, 'rgba(170,170,170,0.42)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 80, 256, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(4, 1);
  return tex;
}

/** Builds a clean tapered polygonal prism (closed, outward normals) for deckhouses, bridge tiers, and cowls. */
function makePolygonalTier(
  baseOutline: [number, number][],
  topOutline: [number, number][],
  height: number
): THREE.BufferGeometry {
  const n = baseOutline.length;
  const ps: number[] = [];
  const ix: number[] = [];
  for (const [x, z] of baseOutline) ps.push(x, 0, z);
  for (const [x, z] of topOutline) ps.push(x, height, z);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    ix.push(i, i + n, j + n, i, j + n, j);
  }
  for (let i = 1; i < n - 1; i++) {
    ix.push(0, i, i + 1);
    ix.push(n, n + i + 1, n + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

/** Builds a conformal two-tone band hugging the exact lofted hull surface between two height offsets. */
function makeHullBandGeometry(
  stationsZ: readonly number[],
  yMinFn: (z: number) => number,
  yMaxFn: (z: number) => number,
  outset: number
): THREE.BufferGeometry {
  const ps: number[] = [];
  const ix: number[] = [];
  const sampleX = (z: number, y: number) => {
    const w = patrolHalfBeam(z);
    const d = patrolKeelDepth(z);
    const topY = patrolDeckY(z);
    const chineY = z < 5 ? 0.14 : 0.14 + 0.18 * Math.min(1, (z - 5) / 20);
    const isBow = z > 17;
    const chineW = isBow ? w * 0.78 : w * 0.93;
    const bilgeW = isBow ? w * 0.44 : w * 0.78;
    const bilgeY = -d * (isBow ? 0.46 : 0.62);
    if (y >= chineY) {
      const t = Math.max(0, Math.min(1, (y - chineY) / Math.max(0.1, topY - chineY)));
      return chineW + (w - chineW) * t + outset;
    }
    if (y >= bilgeY) {
      const t = Math.max(0, Math.min(1, (y - bilgeY) / Math.max(0.1, chineY - bilgeY)));
      return bilgeW + (chineW - bilgeW) * t + outset;
    }
    const t = Math.max(0, Math.min(1, (y + d) / Math.max(0.1, bilgeY + d)));
    return bilgeW * t + outset;
  };

  for (const side of [-1, 1]) {
    const base = ps.length / 3;
    for (let i = 0; i < stationsZ.length; i++) {
      const z = stationsZ[i];
      const y0 = yMinFn(z);
      const y1 = yMaxFn(z);
      const x0 = sampleX(z, y0) * side;
      const x1 = sampleX(z, y1) * side;
      ps.push(x0, y0, z, x1, y1, z);
    }
    for (let i = 0; i < stationsZ.length - 1; i++) {
      const a = base + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (side > 0) ix.push(a, d, c, a, b, d);
      else ix.push(a, c, d, a, d, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

/** Builds a lofted deck surface conforming cleanly to patrolHalfBeam and patrolDeckY. */
function makeConformalDeckGeometry(zStart: number, zEnd: number, steps: number, inset: number, yOffset: number): THREE.BufferGeometry {
  const ps: number[] = [];
  const uvs: number[] = [];
  const ix: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = zStart + (zEnd - zStart) * t;
    const w = Math.max(0.18, patrolHalfBeam(z) - inset);
    const y = patrolDeckY(z) + yOffset;
    ps.push(-w, y, z, w, y, z);
    uvs.push(0, t, 1, t);
  }
  for (let i = 0; i < steps; i++) {
    const a = i * 2;
    ix.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

/** Merges multiple transformed Box/Cylinder primitives into a single BufferGeometry to minimize draw calls. */
function buildMergedGeometry(parts: RawMeshPart[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const p of parts) {
    totalVerts += p.positions.length / 3;
    totalIdx += p.indices.length;
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const idx = new Uint32Array(totalIdx);
  let vOff = 0;
  let iOff = 0;
  for (const p of parts) {
    pos.set(p.positions, vOff * 3);
    norm.set(p.normals, vOff * 3);
    uv.set(p.uvs, vOff * 2);
    for (let i = 0; i < p.indices.length; i++) idx[iOff + i] = p.indices[i] + vOff;
    vOff += p.positions.length / 3;
    iOff += p.indices.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(Array.from(idx));
  return g;
}

function appendBoxPart(
  parts: RawMeshPart[],
  x: number, y: number, z: number,
  w: number, h: number, l: number,
  rx = 0, ry = 0, rz = 0
) {
  const hw = w * 0.5, hh = h * 0.5, hl = l * 0.5;
  const faces: { n: [number, number, number]; v: [number, number, number][] }[] = [
    { n: [1, 0, 0], v: [[hw, -hh, hl], [hw, -hh, -hl], [hw, hh, -hl], [hw, hh, hl]] },
    { n: [-1, 0, 0], v: [[-hw, -hh, -hl], [-hw, -hh, hl], [-hw, hh, hl], [-hw, hh, -hl]] },
    { n: [0, 1, 0], v: [[-hw, hh, hl], [hw, hh, hl], [hw, hh, -hl], [-hw, hh, -hl]] },
    { n: [0, -1, 0], v: [[-hw, -hh, -hl], [hw, -hh, -hl], [hw, -hh, hl], [-hw, -hh, hl]] },
    { n: [0, 0, 1], v: [[-hw, -hh, hl], [hw, -hh, hl], [hw, hh, hl], [-hw, hh, hl]] },
    { n: [0, 0, -1], v: [[hw, -hh, -hl], [-hw, -hh, -hl], [-hw, hh, -hl], [hw, hh, -hl]] }
  ];
  const euler = new THREE.Euler(rx, ry, rz);
  const q = new THREE.Quaternion().setFromEuler(euler);
  const vec = new THREE.Vector3();
  const nvec = new THREE.Vector3();
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let base = 0;
  for (const f of faces) {
    nvec.set(f.n[0], f.n[1], f.n[2]).applyQuaternion(q);
    for (let i = 0; i < 4; i++) {
      vec.set(f.v[i][0], f.v[i][1], f.v[i][2]).applyQuaternion(q);
      positions.push(vec.x + x, vec.y + y, vec.z + z);
      normals.push(nvec.x, nvec.y, nvec.z);
      uvs.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    base += 4;
  }
  parts.push({ positions, normals, uvs, indices });
}

function appendRodPart(parts: RawMeshPart[], a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  const dir = b.clone().sub(a);
  const len = dir.length();
  if (len < 1e-4) return;
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const segs = 6;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const ang = (i / segs) * Math.PI * 2;
    const cx = Math.cos(ang), cz = Math.sin(ang);
    n.set(cx, 0, cz).applyQuaternion(q);
    for (const s of [-0.5, 0.5]) {
      v.set(cx * radius, s * len, cz * radius).applyQuaternion(q).add(mid);
      positions.push(v.x, v.y, v.z);
      normals.push(n.x, n.y, n.z);
      uvs.push(i / segs, s + 0.5);
    }
  }
  for (let i = 0; i < segs; i++) {
    const k = i * 2;
    indices.push(k, k + 2, k + 3, k, k + 3, k + 1);
  }
  parts.push({ positions, normals, uvs, indices });
}

export class PatrolVesselModel {
  readonly group = new THREE.Group();
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  private readonly textures = new Set<THREE.Texture>();
  private readonly props: THREE.Group[] = [];
  private readonly rudders: THREE.Group[] = [];
  private readonly needles: THREE.Group[] = [];
  private readonly nav: THREE.MeshStandardMaterial[] = [];
  private readonly floodlights: THREE.MeshStandardMaterial[] = [];
  private radar: THREE.Group;
  private disposed = false;

  constructor() {
    this.group.name = 'OffshorePatrol50';

    const deckTex = createProceduralDeckTexture();
    const hullRoughTex = createHullRoughnessTexture();
    if (deckTex) this.textures.add(deckTex);
    if (hullRoughTex) this.textures.add(hullRoughTex);

    const mat = (
      color: number,
      roughness = 0.45,
      metalness = 0.15,
      extra?: Partial<THREE.MeshStandardMaterialParameters>
    ) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
      this.materials.add(m);
      return m;
    };

    // Original anthracite / crisp maritime white / high-visibility rescue orange PBR palette
    const hullMat = mat(0x28323c, 0.40, 0.28, hullRoughTex ? { roughnessMap: hullRoughTex } : undefined);
    const antifoulingMat = mat(0x1b1f25, 0.62, 0.10);
    const whiteMat = mat(0xe6ebef, 0.32, 0.14);
    const whiteTrimMat = mat(0xd2dbe0, 0.38, 0.18);
    const orangeMat = mat(0xe85a1b, 0.36, 0.16);
    const glassMat = mat(0x0f2430, 0.08, 0.80);
    const interiorMat = mat(0x141a20, 0.88, 0.05);
    const deckMat = mat(0x525e66, 0.86, 0.06, deckTex ? { map: deckTex } : undefined);
    const rubberMat = mat(0x181c20, 0.92, 0.02);
    const steelMat = mat(0xb6c3ca, 0.24, 0.88);
    const bronzeMat = mat(0xb58b4c, 0.28, 0.84);

    const add = (
      g: THREE.BufferGeometry,
      m: THREE.Material,
      x = 0, y = 0, z = 0,
      parent: THREE.Object3D = this.group
    ) => {
      this.geometries.add(g);
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    };

    const bg = new THREE.BoxGeometry(1, 1, 1);
    const cg = new THREE.CylinderGeometry(1, 1, 1, 12);
    const sg = new THREE.SphereGeometry(1, 12, 8);
    const box = (m: THREE.Material, x: number, y: number, z: number, w: number, h: number, l: number, p: THREE.Object3D = this.group) => {
      const o = add(bg, m, x, y, z, p);
      o.scale.set(w, h, l);
      return o;
    };
    const cyl = (m: THREE.Material, x: number, y: number, z: number, r: number, h: number, p: THREE.Object3D = this.group) => {
      const o = add(cg, m, x, y, z, p);
      o.scale.set(r, h, r);
      return o;
    };

    // Merged static detail buckets (dramatically lowers draw calls while adding rich detail)
    const steelParts: RawMeshPart[] = [];
    const hullDetailParts: RawMeshPart[] = [];
    const whiteDetailParts: RawMeshPart[] = [];
    const orangeDetailParts: RawMeshPart[] = [];
    const rubberParts: RawMeshPart[] = [];
    const glassParts: RawMeshPart[] = [];

    // 1. LOFTED CLOSED MANIFOLD WAVE-PIERCING HULL + TWO-TONE ANTIFOULING & WATERLINE BAND
    const hull = patrolHullGeometry();
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(hull.positions, 3));
    hg.setIndex(hull.indices);
    hg.computeVertexNormals();
    add(hg, hullMat);

    const bandStations = [-25, -21, -15, -8, -4, 0, 4, 8, 13, 18, 22, 24.4] as const;
    // Dark antifouling lower hull skirt
    add(makeHullBandGeometry(bandStations, z => -patrolKeelDepth(z) * 0.92, () => 0.16, 0.045), antifoulingMat);
    // Crisp white boot-top waterline stripe
    add(makeHullBandGeometry(bandStations, () => 0.16, () => 0.33, 0.055), whiteMat);

    // Conformal non-slip aft working deck & raised foredeck walking surface
    add(makeConformalDeckGeometry(-24.6, -5.2, 8, 0.28, 0.02), deckMat);
    add(makeConformalDeckGeometry(1.5, 24.2, 10, 0.26, 0.02), deckMat);

    // Original diagonal maritime rescue orange + white topside chevron stripes on forward hull
    const stripeStations = [11, 13, 15, 17, 19] as const;
    add(makeHullBandGeometry(stripeStations, z => 1.55 + (z - 11) * 0.16, z => 2.15 + (z - 11) * 0.16, 0.062), orangeMat);
    add(makeHullBandGeometry([10.0, 12.0, 14.0, 16.0, 18.0], z => 1.35 + (z - 10) * 0.16, z => 1.60 + (z - 10) * 0.16, 0.058), whiteMat);

    // 2. RAISED BULWARKS, PORTS, FENDERS, RAILINGS & STAIRS (PORT & STARBOARD)
    for (const side of [-1, 1]) {
      // Aft working-deck low steel bulwark wall & top cap rail
      for (const z of [-22, -18, -14, -10, -6.5]) {
        const w = patrolHalfBeam(z) - 0.14;
        appendBoxPart(hullDetailParts, side * w, 3.06, z, 0.16, 0.72, 3.85);
        appendBoxPart(orangeDetailParts, side * (w + 0.03), 3.44, z, 0.20, 0.08, 3.85);
      }

      // Recessed chamfered hull portholes with stainless frames along forward hull topside
      for (const z of [2.5, 4.7, 6.9, 9.1, 11.3, 13.5, 15.6]) {
        const w = patrolHalfBeam(z) * 0.975;
        const py = patrolDeckY(z) - 0.95;
        appendBoxPart(steelParts, side * w, py, z, 0.14, 0.44, 1.05);
        appendBoxPart(glassParts, side * (w + 0.025), py, z, 0.12, 0.32, 0.90);
      }

      // Heavy vulcanized rubber D-fenders along aft working-deck hull & stern push-knees
      for (const z of [-23.4, -20.5, -16.8, -12.8, -8.8, -4.8]) {
        const w = patrolHalfBeam(z) * 0.985;
        appendBoxPart(rubberParts, side * w, 1.72, z, 0.34, 0.52, 2.25);
      }
      // Vertical stern corner push-fenders
      appendBoxPart(rubberParts, side * 3.65, 1.80, -24.95, 0.38, 1.85, 0.32);

      // Stainless steel stanchions & double handrails along foredeck (following sheer)
      const foreZ = [1.8, 4.8, 7.8, 10.8, 13.8, 16.8, 19.6, 22.0, 23.8];
      const foreTop: THREE.Vector3[] = [];
      const foreMid: THREE.Vector3[] = [];
      for (const z of foreZ) {
        const w = Math.max(0.28, patrolHalfBeam(z) - 0.24);
        const dy = patrolDeckY(z);
        const pBot = new THREE.Vector3(side * w, dy, z);
        const pMid = new THREE.Vector3(side * w, dy + 0.56, z);
        const pTop = new THREE.Vector3(side * w, dy + 1.08, z);
        appendRodPart(steelParts, pBot, pTop, 0.036);
        foreMid.push(pMid);
        foreTop.push(pTop);
      }
      for (let i = 1; i < foreTop.length; i++) {
        appendRodPart(steelParts, foreTop[i - 1], foreTop[i], 0.032);
        appendRodPart(steelParts, foreMid[i - 1], foreMid[i], 0.024);
      }

      // Aft working deck perimeter safety stanchions above bulwark
      const aftZ = [-24.0, -20.5, -17.0, -13.5, -10.0, -6.5];
      const aftTop: THREE.Vector3[] = [];
      for (const z of aftZ) {
        const w = patrolHalfBeam(z) - 0.14;
        const pBot = new THREE.Vector3(side * w, 3.44, z);
        const pTop = new THREE.Vector3(side * w, 3.92, z);
        appendRodPart(steelParts, pBot, pTop, 0.032);
        aftTop.push(pTop);
      }
      for (let i = 1; i < aftTop.length; i++) {
        appendRodPart(steelParts, aftTop[i - 1], aftTop[i], 0.028);
      }

      // Inclined steel companionway stairs from aft working deck (y=2.68) up to forward walkway (y=4.28)
      for (let s = 0; s < 6; s++) {
        const sz = -7.0 + s * 0.52;
        const sy = 2.86 + s * 0.26;
        appendBoxPart(steelParts, side * 3.65, sy, sz, 0.72, 0.07, 0.36);
      }
      appendRodPart(steelParts, new THREE.Vector3(side * 3.30, 3.65, -7.2), new THREE.Vector3(side * 3.30, 5.20, -4.2), 0.032);
      appendRodPart(steelParts, new THREE.Vector3(side * 4.00, 3.65, -7.2), new THREE.Vector3(side * 4.00, 5.20, -4.2), 0.032);

      // Twin mooring bollards (aft, mid, fore)
      for (const z of [-23.2, -9.5, 19.5]) {
        const w = patrolHalfBeam(z) - 0.65;
        const dy = patrolDeckY(z);
        appendBoxPart(steelParts, side * w, dy + 0.08, z, 0.38, 0.14, 0.76);
        cyl(steelMat, side * w, dy + 0.34, z - 0.20, 0.11, 0.42);
        cyl(steelMat, side * w, dy + 0.34, z + 0.20, 0.11, 0.42);
      }

      // Anchor hawsepipe & stainless anchor fluke at wave-piercing bow
      appendBoxPart(hullDetailParts, side * 0.72, 3.85, 23.2, 0.18, 0.55, 0.72);
      appendBoxPart(steelParts, side * 0.80, 3.72, 23.35, 0.16, 0.78, 0.48, 0, 0, side * 0.22);
    }

    // 3. SCULPTED MULTI-TIER PATROL SUPERSTRUCTURE & REVERSE-RAKED BRIDGE
    // Lower white aluminum accommodation deckhouse (y = 4.24 .. 6.48)
    const lowerBase: [number, number][] = [
      [-3.25, -4.5], [-3.25, 10.5], [-2.55, 13.6], [2.55, 13.6], [3.25, 10.5], [3.25, -4.5]
    ];
    const lowerTop: [number, number][] = [
      [-3.12, -4.2], [-3.12, 9.8], [-2.28, 12.2], [2.28, 12.2], [3.12, 9.8], [3.12, -4.2]
    ];
    add(makePolygonalTier(lowerBase, lowerTop, 2.26), whiteMat, 0, 4.24, 0);

    // Forward sloped forecastle glacis / companionway trunk blending smoothly onto foredeck
    const glacisBase: [number, number][] = [[-2.48, 13.4], [-1.75, 17.8], [1.75, 17.8], [2.48, 13.4]];
    const glacisTop: [number, number][] = [[-2.18, 12.0], [-1.55, 14.2], [1.55, 14.2], [2.18, 12.0]];
    add(makePolygonalTier(glacisBase, glacisTop, 1.48), whiteTrimMat, 0, 4.35, 0);

    // Anthracite architectural collar belt between accommodation deck and panoramic bridge
    const beltBase: [number, number][] = [[-3.38, -4.4], [-3.38, 10.1], [-2.42, 12.6], [2.42, 12.6], [3.38, 10.1], [3.38, -4.4]];
    const beltTop: [number, number][] = [[-3.38, -4.4], [-3.38, 10.1], [-2.42, 12.6], [2.42, 12.6], [3.38, 10.1], [3.38, -4.4]];
    add(makePolygonalTier(beltBase, beltTop, 0.24), hullMat, 0, 6.46, 0);

    // Upper reverse-raked panoramic wheelhouse (base narrower, top leaning forward/outward like modern offshore patrol bridges)
    const brBase: [number, number][] = [[-2.85, 2.2], [-2.85, 9.4], [-2.05, 11.1], [2.05, 11.1], [2.85, 9.4], [2.85, 2.2]];
    const brMid: [number, number][] = [[-2.92, 2.1], [-2.92, 9.55], [-2.12, 11.35], [2.12, 11.35], [2.92, 9.55], [2.92, 2.1]];
    // Lower white bridge coaming waist (y = 6.68 .. 7.56)
    add(makePolygonalTier(brBase, brMid, 0.88), whiteMat, 0, 6.68, 0);

    // Recessed dark interior bridge cabin for authentic glazing depth (visible behind/between mullions)
    const intBase: [number, number][] = [[-2.62, 2.45], [-2.62, 9.2], [-1.85, 10.8], [1.85, 10.8], [2.62, 9.2], [2.62, 2.45]];
    add(makePolygonalTier(intBase, intBase, 1.38), interiorMat, 0, 7.52, 0);

    // Reverse-raked panoramic wrap-around dark reflective bridge glazing (y = 7.54 .. 8.86)
    const glBase: [number, number][] = [[-2.90, 2.15], [-2.90, 9.52], [-2.10, 11.32], [2.10, 11.32], [2.90, 9.52], [2.90, 2.15]];
    const glTop: [number, number][] = [[-3.18, 1.85], [-3.18, 9.85], [-2.32, 11.88], [2.32, 11.88], [3.18, 9.85], [3.18, 1.85]];
    add(makePolygonalTier(glBase, glTop, 1.34), glassMat, 0, 7.54, 0);

    // Sculpted overhanging bridge roof visor + high-vis orange patrol accent rim (y = 8.86 .. 9.28)
    const roofBase: [number, number][] = [[-3.32, 1.65], [-3.32, 10.0], [-2.45, 12.18], [2.45, 12.18], [3.32, 10.0], [3.32, 1.65]];
    const roofTop: [number, number][] = [[-3.18, 1.82], [-3.18, 9.88], [-2.30, 11.90], [2.30, 11.90], [3.18, 9.88], [3.18, 1.82]];
    add(makePolygonalTier(roofBase, roofTop, 0.34), whiteMat, 0, 8.86, 0);
    add(makePolygonalTier(roofBase, roofBase, 0.11), orangeMat, 0, 8.84, 0);

    // Crisp anthracite bridge window mullions (front, angled corners, sides, aft)
    for (const [mx, mz, rotY] of [
      [-1.08, 11.62, 0], [0, 11.62, 0], [1.08, 11.62, 0],
      [-2.62, 10.62, -0.58], [2.62, 10.62, 0.58],
      [-3.06, 7.6, 0], [3.06, 7.6, 0],
      [-3.06, 4.9, 0], [3.06, 4.9, 0],
      [-1.55, 2.0, 0], [0, 2.0, 0], [1.55, 2.0, 0]
    ]) {
      appendBoxPart(hullDetailParts, mx, 8.22, mz, 0.14, 1.38, 0.16, 0, rotY, 0);
    }

    // Accommodation windows, watertight bulkhead doors, ventilation louvers & lifebuoys
    for (const side of [-1, 1]) {
      // Lower deckhouse side windows with steel frames
      for (const z of [0.8, 3.6, 6.4, 9.0]) {
        appendBoxPart(hullDetailParts, side * 3.22, 5.52, z, 0.14, 0.82, 1.65);
        appendBoxPart(glassParts, side * 3.26, 5.52, z, 0.10, 0.66, 1.48);
      }
      // Watertight steel side door on lower deckhouse
      appendBoxPart(steelParts, side * 3.24, 5.20, -2.0, 0.14, 1.82, 0.92);
      appendBoxPart(glassParts, side * 3.28, 5.66, -2.0, 0.08, 0.42, 0.36);

      // Engine-room exhaust & ventilation intake louver housings aft of wheelhouse
      appendBoxPart(hullDetailParts, side * 2.25, 7.45, -1.6, 1.05, 1.95, 2.35);
      appendBoxPart(orangeDetailParts, side * 2.25, 8.46, -1.6, 1.12, 0.16, 2.42);
      for (let lv = 0; lv < 4; lv++) {
        appendBoxPart(steelParts, side * 2.80, 6.95 + lv * 0.28, -1.6, 0.08, 0.10, 1.85);
      }

      // Bridge wing navigation light consoles & side handrails
      appendBoxPart(whiteDetailParts, side * 3.48, 7.10, 8.6, 0.65, 0.32, 1.35);
      // High-visibility orange lifebuoys mounted on bridge flanks
      cyl(orangeMat, side * 3.04, 7.12, 3.6, 0.38, 0.13).rotation.z = Math.PI / 2;
      cyl(whiteMat, side * 3.07, 7.12, 3.6, 0.22, 0.14).rotation.z = Math.PI / 2;
    }

    // Aft bulkhead watertight doors & ventilation grilles overlooking the working deck
    appendBoxPart(steelParts, -1.55, 3.62, -4.58, 0.95, 1.80, 0.16);
    appendBoxPart(steelParts, 1.55, 3.62, -4.58, 0.95, 1.80, 0.16);
    appendBoxPart(hullDetailParts, 0, 3.75, -4.58, 1.55, 1.10, 0.18);
    // Aft deckhouse overhead floodlight bar
    appendBoxPart(steelParts, 0, 6.38, -4.52, 4.4, 0.12, 0.22);

    // 4. INTEGRATED SWEPT-BACK RADAR & COMMUNICATIONS MAST
    // Swept A-frame mast legs
    appendRodPart(whiteDetailParts, new THREE.Vector3(-1.35, 9.15, 6.3), new THREE.Vector3(-0.42, 13.8, 5.1), 0.16);
    appendRodPart(whiteDetailParts, new THREE.Vector3(1.35, 9.15, 6.3), new THREE.Vector3(0.42, 13.8, 5.1), 0.16);
    appendRodPart(whiteDetailParts, new THREE.Vector3(0, 9.15, 3.8), new THREE.Vector3(0, 13.6, 5.0), 0.14);
    // Mast cross-platforms & yards
    appendBoxPart(whiteDetailParts, 0, 11.45, 5.65, 2.35, 0.14, 0.95);
    appendBoxPart(hullDetailParts, 0, 12.95, 5.30, 3.20, 0.12, 0.24);
    appendBoxPart(whiteDetailParts, 0, 13.85, 5.10, 1.25, 0.14, 0.68);
    // Rotating open-array X-band radar scanner
    this.radar = new THREE.Group();
    this.radar.position.set(0, 11.88, 5.72);
    this.group.add(this.radar);
    cyl(whiteMat, 0, -0.18, 0, 0.24, 0.34, this.radar);
    box(whiteMat, 0, 0.04, 0, 2.85, 0.16, 0.30, this.radar);
    box(orangeMat, 0, 0.04, 0.16, 2.85, 0.07, 0.04, this.radar);

    // Twin satcom domes, secondary radome & tall whip VHF/HF antennas
    for (const x of [-1.85, 1.85]) {
      const dome = add(sg, whiteMat, x, 9.56, 4.25);
      dome.scale.set(0.56, 0.64, 0.56);
      cyl(steelMat, x, 9.18, 4.25, 0.24, 0.26);
      // Tall angled whip antennas
      appendRodPart(steelParts, new THREE.Vector3(x * 0.95, 9.20, 8.9), new THREE.Vector3(x * 1.15, 14.6, 8.2), 0.028);
    }
    const secDome = add(sg, whiteMat, 0, 13.32, 5.32);
    secDome.scale.set(0.36, 0.30, 0.36);

    // 5. AFT WORKING DECK: ORIGINAL RESCUE RIB + ARTICULATED DAVIT CRANE + SAFETY LOCKERS
    // Rescue RIB cradle on port-aft working deck (x = -1.35, z = -15.8)
    const rx = -1.35, rz = -15.8;
    appendBoxPart(steelParts, rx, 2.84, rz - 1.5, 2.1, 0.28, 0.22);
    appendBoxPart(steelParts, rx, 2.84, rz + 1.5, 2.1, 0.28, 0.22);
    // RIB rigid anthracite V-hull
    const ribHullBase: [number, number][] = [[-0.82, -2.7], [0.82, -2.7], [0.85, 1.4], [0, 3.1], [-0.85, 1.4]];
    const ribHullTop: [number, number][] = [[-1.08, -2.8], [1.08, -2.8], [1.08, 1.5], [0, 3.3], [-1.08, 1.5]];
    add(makePolygonalTier(ribHullBase, ribHullTop, 0.68), hullMat, rx, 2.94, rz);
    // High-visibility orange inflatable sponson tubes (port, starboard & bow collar)
    for (const s of [-1, 1]) {
      const tube = cyl(orangeMat, rx + s * 1.04, 3.56, rz - 0.55, 0.29, 4.35);
      tube.rotation.x = Math.PI / 2;
      appendRodPart(orangeDetailParts, new THREE.Vector3(rx + s * 1.04, 3.56, rz + 1.62), new THREE.Vector3(rx, 3.68, rz + 3.22), 0.27);
    }
    // RIB center helm console, tinted windscreen, roll-bar & black outboard motor
    appendBoxPart(whiteDetailParts, rx, 3.92, rz - 0.15, 0.72, 0.92, 0.85);
    appendBoxPart(glassParts, rx, 4.35, rz + 0.18, 0.66, 0.36, 0.12, -0.35, 0, 0);
    appendBoxPart(rubberParts, rx, 3.58, rz - 3.05, 0.42, 0.95, 0.55);

    // Articulated hydraulic slewing davit crane on starboard aft working deck (x = 2.65, z = -11.4)
    cyl(orangeMat, 2.65, 3.55, -11.4, 0.34, 1.75);
    box(hullMat, 2.65, 4.52, -11.4, 0.85, 0.48, 0.92);
    appendRodPart(orangeDetailParts, new THREE.Vector3(2.65, 4.72, -11.4), new THREE.Vector3(1.15, 6.25, -13.9), 0.22);
    appendRodPart(steelParts, new THREE.Vector3(2.55, 3.95, -11.75), new THREE.Vector3(1.85, 5.42, -12.75), 0.11); // hydraulic ram
    appendRodPart(orangeDetailParts, new THREE.Vector3(1.15, 6.25, -13.9), new THREE.Vector3(-0.95, 5.85, -15.7), 0.16); // knuckle jib
    appendRodPart(steelParts, new THREE.Vector3(-0.95, 5.85, -15.7), new THREE.Vector3(-0.95, 4.35, -15.7), 0.035); // hoist wire

    // Safety equipment lockers, watertight aft deck hatches & foredeck liferaft canisters
    appendBoxPart(whiteDetailParts, 2.45, 3.28, -17.6, 1.15, 1.15, 2.25);
    appendBoxPart(orangeDetailParts, 2.45, 3.88, -17.6, 1.18, 0.08, 2.28);
    appendBoxPart(hullDetailParts, 0, 2.86, -21.8, 2.2, 0.34, 1.85); // aft steering gear hatch
    // Twin foredeck inflatable liferaft canisters in cradles
    for (const x of [-1.45, 1.45]) {
      const dy = patrolDeckY(17.5);
      appendBoxPart(steelParts, x, dy + 0.14, 17.5, 0.72, 0.24, 1.45);
      const raft = cyl(whiteMat, x, dy + 0.56, 17.5, 0.36, 1.38);
      raft.rotation.x = Math.PI / 2;
    }
    // Forward anchor windlass housing
    appendBoxPart(hullDetailParts, 0, patrolDeckY(21.0) + 0.36, 21.0, 1.55, 0.68, 1.35);

    // 6. BRIDGE HELM TELEMETRY GAUGES (2 animated needles on forward helm dash)
    for (const x of [-0.68, 0.68]) {
      const dial = cyl(rubberMat, x, 7.62, 10.95, 0.21, 0.06);
      dial.rotation.x = Math.PI / 2;
      const pivot = new THREE.Group();
      pivot.position.set(x, 7.62, 10.99);
      this.group.add(pivot);
      box(orangeMat, 0, 0.08, 0, 0.036, 0.16, 0.024, pivot);
      this.needles.push(pivot);
    }

    // 7. NAVIGATION LIGHTS & NIGHT DECK FLOODLIGHTS
    for (const [x, y, z, c] of [
      [-3.72, 7.36, 8.6, 0xff2a2a], // Port red
      [3.72, 7.36, 8.6, 0x22ff66],  // Starboard green
      [0, 14.35, 5.10, 0xffffff],   // Masthead white
      [0, 3.85, -24.5, 0xffffff]    // Stern white
    ]) {
      const m = mat(c, 0.22, 0);
      m.emissive.setHex(c);
      this.nav.push(m);
      const o = add(sg, m, x, y, z);
      o.scale.set(0.15, 0.15, 0.15);
    }
    // Bridge roof forward searchlights & aft working-deck LED floodlights
    for (const [x, y, z] of [[-1.6, 9.34, 11.2], [1.6, 9.34, 11.2], [-1.7, 6.38, -4.60], [1.7, 6.38, -4.60]]) {
      const fm = mat(0xfff5e0, 0.18, 0.1);
      fm.emissive.setHex(0xffe8b8);
      this.floodlights.push(fm);
      box(steelMat, x, y, z, 0.34, 0.22, 0.24);
      box(fm, x, y, z + (z > 0 ? 0.13 : -0.13), 0.26, 0.14, 0.05);
    }

    // Commit merged static detail geometries (6 draw calls for hundreds of architectural parts!)
    if (steelParts.length) add(buildMergedGeometry(steelParts), steelMat);
    if (hullDetailParts.length) add(buildMergedGeometry(hullDetailParts), hullMat);
    if (whiteDetailParts.length) add(buildMergedGeometry(whiteDetailParts), whiteMat);
    if (orangeDetailParts.length) add(buildMergedGeometry(orangeDetailParts), orangeMat);
    if (rubberParts.length) add(buildMergedGeometry(rubberParts), rubberMat);
    if (glassParts.length) add(buildMergedGeometry(glassParts), glassMat);

    // 8. UNDERWATER KARINA SKEG + TRIPLE SHAFTS, V-STRUTS, 3 PROPELLERS & 3 HYDROFOIL RUDDERS
    // Centerline hydrodynamic keel skeg
    box(antifoulingMat, 0, -2.05, -14.5, 0.28, 0.85, 11.5);
    for (const x of [-2.15, 0, 2.15]) {
      // Inclined shaft tunnel bossing + V-strut bracket supporting shaft before propeller
      const shaftBoss = cyl(steelMat, x, -1.35, -20.8, 0.14, 4.4);
      shaftBoss.rotation.x = Math.PI / 2 - 0.11;
      const strutL = box(antifoulingMat, x - 0.22, -1.18, -21.95, 0.08, 1.05, 0.38);
      strutL.rotation.z = -0.36;
      const strutR = box(antifoulingMat, x + 0.22, -1.18, -21.95, 0.08, 1.05, 0.38);
      strutR.rotation.z = 0.36;

      // Rotating 4-blade skewed bronze propeller group (must stay at z = -22.7)
      const prop = new THREE.Group();
      prop.position.set(x, -1.56, -22.7);
      this.group.add(prop);
      cyl(bronzeMat, 0, 0, 0.02, 0.23, 0.68, prop).rotation.x = Math.PI / 2;
      const cap = add(sg, bronzeMat, 0, 0, -0.32, prop);
      cap.scale.set(0.21, 0.21, 0.28);
      for (let i = 0; i < 4; i++) {
        const blade = new THREE.Group();
        blade.rotation.z = (i * Math.PI) / 2;
        prop.add(blade);
        const bMesh = box(bronzeMat, 0, 0.42, 0, 0.28, 0.66, 0.075, blade);
        bMesh.rotation.y = 0.42;
        bMesh.rotation.z = 0.20;
      }
      this.props.push(prop);

      // Articulated hydrofoil rudder group (must stay at z = -24.05)
      const rudder = new THREE.Group();
      rudder.position.set(x, -1.50, -24.05);
      this.group.add(rudder);
      cyl(steelMat, 0, 0.62, 0, 0.10, 0.72, rudder);
      const foilBase: [number, number][] = [[0, 0.26], [0.11, 0.06], [0.06, -0.52], [0, -0.78], [-0.06, -0.52], [-0.11, 0.06]];
      const foilTop: [number, number][] = [[0, 0.30], [0.12, 0.08], [0.07, -0.56], [0, -0.84], [-0.07, -0.56], [-0.12, 0.08]];
      add(makePolygonalTier(foilBase, foilTop, 1.28), antifoulingMat, 0, -0.64, 0, rudder);
      this.rudders.push(rudder);
    }
  }

  updateVisuals(dt: number, speed: number, throttle: number, rudder: number, sun: number) {
    if (this.disposed) return;
    const t = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.05)) : 0;
    speed = Number.isFinite(speed) ? speed : 0;
    throttle = Number.isFinite(throttle) ? Math.max(-0.5, Math.min(1, throttle)) : 0;
    this.radar.rotation.y += t * 1.45;
    // Match triple shaft RPM smoothly to propulsion load & water flow speed
    const shaftOmega = (throttle * 31 + Math.sign(throttle || speed) * Math.min(6, Math.abs(speed) * 0.35)) * t;
    for (let i = 0; i < this.props.length; i++) {
      this.props[i].rotation.z += (i === 1 ? -1 : 1) * shaftOmega;
    }
    const rudderAngle = Number.isFinite(rudder) ? Math.max(-1, Math.min(1, rudder)) * 0.42 : 0;
    for (const r of this.rudders) r.rotation.y = rudderAngle;
    const readings = [Math.min(1, Math.abs(speed) / PATROL.speedLimit), Math.min(1, Math.abs(throttle))];
    for (let i = 0; i < this.needles.length; i++) {
      this.needles[i].rotation.z = 2.2 - 4.4 * readings[i];
    }
    const night = sun < 0.05;
    for (const m of this.nav) m.emissiveIntensity = night ? 1.8 : 0;
    for (const m of this.floodlights) m.emissiveIntensity = night ? 1.4 : 0;
  }

  getStats() {
    let meshes = 0;
    let triangles = 0;
    this.group.traverse(o => {
      if (o instanceof THREE.Mesh) {
        meshes++;
        triangles += (o.geometry.index?.count ?? o.geometry.getAttribute('position').count) / 3;
      }
    });
    return {
      meshes,
      triangles,
      materials: this.materials.size,
      textures: this.textures.size,
      disposed: this.disposed,
      propellers: this.props.length,
      rudders: this.rudders.length,
      gauges: this.needles.length
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    this.group.clear();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const tx of this.textures) tx.dispose();
    this.geometries.clear();
    this.materials.clear();
    this.textures.clear();
  }
}
