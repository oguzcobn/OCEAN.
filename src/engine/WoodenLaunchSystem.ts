import * as THREE from 'three';
import { VesselDetails } from './VesselDetails';

function createSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates procedural varnished Mediterranean mahogany hull & foredeck planking textures
 * with pale maple caulking seams, wood grain figure, and glossy lacquer micro-variation.
 */
function createMahoganyDeckTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const rand = createSeededRand(55103);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 512;
  const bCtx = b.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 512);

  // Rich warm varnished mahogany base
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0.0, '#5a2514');
  grad.addColorStop(0.35, '#6e2f19');
  grad.addColorStop(0.65, '#632916');
  grad.addColorStop(1.0, '#542111');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Fine longitudinal mahogany wood fibers
  for (let i = 0; i < 420; i++) {
    const x = rand() * 512;
    const w = 1 + rand() * 3.5;
    const dark = rand() > 0.45;
    ctx.fillStyle = dark
      ? `rgba(34, 11, 5, ${(0.08 + rand() * 0.16).toFixed(3)})`
      : `rgba(176, 98, 56, ${(0.06 + rand() * 0.12).toFixed(3)})`;
    ctx.fillRect(x, 0, w, 512);

    const bv = dark ? Math.round(98 + rand() * 20) : Math.round(134 + rand() * 20);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, 0, w, 512);
  }

  // Classic Riva-style pale maple inlaid plank seams
  const plankCount = 12;
  const plankW = 512 / plankCount;
  for (let i = 0; i <= plankCount; i++) {
    const px = i * plankW;
    ctx.fillStyle = 'rgba(235, 218, 186, 0.72)';
    ctx.fillRect(px - 1.5, 0, 3, 512);
    ctx.fillStyle = 'rgba(28, 10, 4, 0.45)';
    ctx.fillRect(px + 1.5, 0, 1.2, 512);

    bCtx.fillStyle = '#525252';
    bCtx.fillRect(px - 1.5, 0, 3, 512);
  }

  // Centerline king plank highlight
  ctx.fillStyle = 'rgba(244, 232, 206, 0.85)';
  ctx.fillRect(254, 0, 4, 512);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

/**
 * Generates warm teak cockpit floorboard texture with dark marine Sikaflex caulk lines.
 */
function createTeakFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const rand = createSeededRand(88317);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9e774c';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 320; i++) {
    const x = rand() * 512;
    ctx.fillStyle =
      rand() > 0.5 ? 'rgba(65, 44, 22, 0.12)' : 'rgba(205, 172, 128, 0.12)';
    ctx.fillRect(x, 0, 1.5 + rand() * 3, 512);
  }
  for (let x = 0; x < 512; x += 28) {
    ctx.fillStyle = '#201a14';
    ctx.fillRect(x, 0, 3, 512);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;
  return map;
}

/**
 * Evaluates beam half-width, sheer deck height, chine height, and keel depth
 * along the 6.2 m classic mahogany launch hull (uL in [0 = stern (-2.95), 1 = bow (+3.25)]).
 */
function evalLaunchSection(uL: number): {
  z: number;
  halfDeckW: number;
  halfChineW: number;
  sheerY: number;
  chineY: number;
  keelY: number;
} {
  const z = THREE.MathUtils.lerp(-2.95, 3.25, uL);
  // Graceful classic runabout tumblehome aft + sweeping flared bow entry
  const bowT = Math.max(0, (uL - 0.52) / 0.48);
  const sternT = Math.max(0, (0.28 - uL) / 0.28);

  const halfDeckW =
    1.08 *
    Math.pow(Math.max(0.004, 1.0 - Math.pow(bowT, 1.65)), 0.62) *
    (1.0 - 0.18 * sternT * sternT);
  const halfChineW = halfDeckW * (0.86 - 0.12 * bowT);

  // Sweeping Mediterranean sheerline (rises elegantly toward the stem)
  const sheerY = 0.56 + Math.pow(bowT, 1.6) * 0.28 - sternT * 0.06;
  const chineY = -0.02 + Math.pow(bowT, 1.8) * 0.24;
  const keelY = -0.40 + Math.pow(bowT, 1.95) * 0.58;

  return { z, halfDeckW, halfChineW, sheerY, chineY, keelY };
}

/**
 * Builds the continuous flared mahogany hull shell (keel -> chine -> sheer)
 * plus watertight transom cap.
 */
function createLaunchHullGeometry(): THREE.BufferGeometry {
  const lenSegs = 36;
  const profSegs = 16; // 0=port sheer -> 4=port chine -> 8=keel -> 12=stbd chine -> 16=stbd sheer
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= lenSegs; i++) {
    const uL = i / lenSegs;
    const sec = evalLaunchSection(uL);

    for (let j = 0; j <= profSegs; j++) {
      const uP = j / profSegs;
      const s = uP * 2 - 1; // -1 (port sheer) .. 0 (keel) .. +1 (stbd sheer)
      const sign = s < 0 ? -1 : 1;
      const a = Math.abs(s);

      let x = 0;
      let y = 0;
      if (a <= 0.5) {
        // Deep-V bottom from keel (0) to chine (0.5)
        const t = a / 0.5;
        x = sign * sec.halfChineW * t;
        y = THREE.MathUtils.lerp(sec.keelY, sec.chineY, Math.pow(t, 0.92));
      } else {
        // Flared topside from chine (0.5) to sheer (1.0)
        const t = (a - 0.5) / 0.5;
        // Subtle convex barrel flare on topsides
        const flareBulge = Math.sin(t * Math.PI) * 0.055 * (1.0 - Math.max(0, (uL - 0.7) * 2.0));
        x = sign * (THREE.MathUtils.lerp(sec.halfChineW, sec.halfDeckW, t) + flareBulge);
        y = THREE.MathUtils.lerp(sec.chineY, sec.sheerY, t);
      }

      verts.push(x, y, sec.z);
      uvs.push(uL * 2.4, uP * 1.4);
    }
  }

  const stride = profSegs + 1;
  for (let i = 0; i < lenSegs; i++) {
    for (let j = 0; j < profSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the crowned mahogany foredeck + side gunwales + aft sunpad deck around the recessed cockpit.
 */
function createLaunchForeAndAftDecks(): THREE.BufferGeometry {
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const addDeckStrip = (uStart: number, uEnd: number, segs: number, crownH: number) => {
    const base = verts.length / 3;
    const cols = 8;
    for (let i = 0; i <= segs; i++) {
      const uL = THREE.MathUtils.lerp(uStart, uEnd, i / segs);
      const sec = evalLaunchSection(uL);
      for (let j = 0; j <= cols; j++) {
        const uP = j / cols;
        const s = uP * 2 - 1;
        const x = s * sec.halfDeckW;
        const crown = (1 - s * s) * crownH;
        verts.push(x, sec.sheerY + crown, sec.z);
        uvs.push(uP * 1.6, uL * 3.0);
      }
    }
    const stride = cols + 1;
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < cols; j++) {
        const a = base + i * stride + j;
        const b = a + 1;
        const c = base + (i + 1) * stride + j;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  };

  // Sweeping foredeck from windscreen (z = +0.70, uL ≈ 0.59) to bow apex (uL = 1.0)
  addDeckStrip(0.585, 1.0, 16, 0.085);
  // Aft engine hatch / sundeck from stern (uL = 0.0) to cockpit aft bulkhead (uL = 0.21)
  addDeckStrip(0.0, 0.21, 8, 0.055);

  // Port & Starboard side gunwale coamings bridging foredeck & aft deck (uL ∈ [0.21, 0.585])
  for (const side of [-1, 1]) {
    const base = verts.length / 3;
    const segs = 12;
    for (let i = 0; i <= segs; i++) {
      const uL = THREE.MathUtils.lerp(0.21, 0.585, i / segs);
      const sec = evalLaunchSection(uL);
      const outerX = side * sec.halfDeckW;
      const innerX = side * (sec.halfDeckW - 0.20);
      verts.push(outerX, sec.sheerY, sec.z);
      uvs.push(0, uL * 3.0);
      verts.push(innerX, sec.sheerY + 0.02, sec.z);
      uvs.push(0.25, uL * 3.0);
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (side > 0) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Museum-grade procedural 6.2m Classic Mediterranean Mahogany Runabout ("Ahşap Gezi Teknesi")
 * featuring varnished inlaid mahogany foredeck, cream marine upholstery, wrap-around chrome windscreen,
 * teak recessed cockpit, twin red/green navigation lamps, brass propeller & articulating rudder.
 * Bow faces +Z.
 */
export class WoodenLaunchModel {
  public readonly group: THREE.Group;
  public readonly details: VesselDetails;

  private rudderPivot: THREE.Group;
  private propellerPivot: THREE.Group;
  private steeringWheelPivot: THREE.Group;
  private throttleLeverPivot: THREE.Group;
  private sternNavLightMat: THREE.MeshStandardMaterial;
  private portNavLightMat: THREE.MeshStandardMaterial;
  private stbdNavLightMat: THREE.MeshStandardMaterial;
  private textures: THREE.Texture[] = [];

  constructor(maxAnisotropy = 8) {
    this.group = new THREE.Group();
    this.group.name = 'ClassicMahoganyLaunch';

    const mahoganyTex = createMahoganyDeckTextures(maxAnisotropy);
    const teakTex = createTeakFloorTexture(maxAnisotropy);
    this.textures.push(mahoganyTex.map, mahoganyTex.bumpMap, teakTex);

    const varnishedMahoganyMat = new THREE.MeshPhysicalMaterial({
      map: mahoganyTex.map,
      bumpMap: mahoganyTex.bumpMap,
      bumpScale: 0.006,
      roughness: 0.16,
      metalness: 0.04,
      clearcoat: 0.92,
      clearcoatRoughness: 0.10,
      side: THREE.DoubleSide,
    });
    const creamHullMat = new THREE.MeshStandardMaterial({
      color: 0xece6da,
      roughness: 0.24,
      metalness: 0.05,
    });
    const teakDeckMat = new THREE.MeshStandardMaterial({
      map: teakTex,
      roughness: 0.68,
      metalness: 0.02,
    });
    const creamLeatherMat = new THREE.MeshStandardMaterial({
      color: 0xe8dfd0,
      roughness: 0.72,
      metalness: 0.02,
    });
    const navyPipingMat = new THREE.MeshStandardMaterial({
      color: 0x1b3048,
      roughness: 0.62,
      metalness: 0.06,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe6edf4,
      roughness: 0.12,
      metalness: 0.96,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd2a452,
      roughness: 0.24,
      metalness: 0.90,
    });
    const windscreenMat = new THREE.MeshPhysicalMaterial({
      color: 0x193044,
      roughness: 0.06,
      metalness: 0.10,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });

    this.sternNavLightMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffd28a,
      emissiveIntensity: 0.6,
      roughness: 0.15,
    });
    this.portNavLightMat = new THREE.MeshStandardMaterial({
      color: 0xff453a,
      emissive: 0xff3b30,
      emissiveIntensity: 0.8,
      roughness: 0.18,
    });
    this.stbdNavLightMat = new THREE.MeshStandardMaterial({
      color: 0x30d158,
      emissive: 0x26e878,
      emissiveIntensity: 0.8,
      roughness: 0.18,
    });

    // 1. Continuous Flared Varnished Mahogany Hull Shell
    const hullGeo = createLaunchHullGeometry();
    const hullMesh = new THREE.Mesh(hullGeo, varnishedMahoganyMat);
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    this.group.add(hullMesh);

    // 2. Sculpted Watertight Deep-V Transom Board (flush with stern at z = -2.95)
    const sternSec = evalLaunchSection(0);
    const transomShape = new THREE.Shape();
    transomShape.moveTo(-sternSec.halfDeckW, sternSec.sheerY);
    transomShape.lineTo(sternSec.halfDeckW, sternSec.sheerY);
    transomShape.lineTo(sternSec.halfChineW, sternSec.chineY);
    transomShape.lineTo(0, sternSec.keelY);
    transomShape.lineTo(-sternSec.halfChineW, sternSec.chineY);
    transomShape.closePath();

    const transomGeo = new THREE.ExtrudeGeometry(transomShape, {
      depth: 0.08,
      bevelEnabled: false,
    });
    transomGeo.translate(0, 0, -0.04);
    const transomMesh = new THREE.Mesh(transomGeo, varnishedMahoganyMat);
    transomMesh.position.set(0, 0, -2.95);
    transomMesh.castShadow = true;
    transomMesh.receiveShadow = true;
    this.group.add(transomMesh);

    // 3. Crowned Inlaid Mahogany Foredeck, Side Gunwales & Aft Sundeck
    const decksGeo = createLaunchForeAndAftDecks();
    const decksMesh = new THREE.Mesh(decksGeo, varnishedMahoganyMat);
    decksMesh.castShadow = true;
    decksMesh.receiveShadow = true;
    this.group.add(decksMesh);

    // 4. Polished Chrome Bow Cutwater & Perimeter Rub-Rail Trim
    for (const side of [-1, 1]) {
      const railPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 20; i++) {
        const uL = i / 20;
        const sec = evalLaunchSection(uL);
        railPts.push(new THREE.Vector3(side * (sec.halfDeckW + 0.015), sec.sheerY, sec.z));
      }
      const railCurve = new THREE.CatmullRomCurve3(railPts);
      const railMesh = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 32, 0.018, 8, false), chromeMat);
      this.group.add(railMesh);
    }

    // 5. Recessed Teak Cockpit Floorboards + Cream Inner Coaming Panels
    const floorGeo = new THREE.BoxGeometry(1.64, 0.06, 2.38);
    const floorMesh = new THREE.Mesh(floorGeo, teakDeckMat);
    floorMesh.position.set(0, 0.10, -0.46);
    floorMesh.receiveShadow = true;
    this.group.add(floorMesh);

    // Forward & Aft Cockpit Bulkheads (seal cockpit visually)
    const fwdBulkhead = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.52, 0.08), creamHullMat);
    fwdBulkhead.position.set(0, 0.34, 0.72);
    this.group.add(fwdBulkhead);

    const aftBulkhead = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.50, 0.08), creamHullMat);
    aftBulkhead.position.set(0, 0.32, -1.64);
    this.group.add(aftBulkhead);

    // 6. Wrap-Around Classic Chrome-Framed Panoramic Windscreen
    const wsFramePts = [
      new THREE.Vector3(-0.88, 0.62, 0.08),
      new THREE.Vector3(-0.84, 0.88, 0.42),
      new THREE.Vector3(-0.46, 0.94, 0.76),
      new THREE.Vector3(0.0, 0.96, 0.86),
      new THREE.Vector3(0.46, 0.94, 0.76),
      new THREE.Vector3(0.84, 0.88, 0.42),
      new THREE.Vector3(0.88, 0.62, 0.08),
    ];
    const wsTopCurve = new THREE.CatmullRomCurve3(wsFramePts);
    const wsTopBar = new THREE.Mesh(new THREE.TubeGeometry(wsTopCurve, 32, 0.017, 8, false), chromeMat);
    this.group.add(wsTopBar);

    const wsCenterPanel = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.33, 0.02), windscreenMat);
    wsCenterPanel.position.set(0, 0.78, 0.74);
    wsCenterPanel.rotation.x = -0.46;
    this.group.add(wsCenterPanel);

    for (const side of [-1, 1]) {
      const wsSidePanel = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.30, 0.72), windscreenMat);
      wsSidePanel.position.set(side * 0.78, 0.74, 0.40);
      wsSidePanel.rotation.y = side * 0.44;
      wsSidePanel.rotation.z = side * 0.22;
      this.group.add(wsSidePanel);
    }

    // 7. Varnished Mahogany Dashboard, Cream-Rim Helm Wheel & Chrome Throttle Lever
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.28, 0.26), varnishedMahoganyMat);
    dash.position.set(0, 0.56, 0.56);
    this.group.add(dash);

    // Classic Ivory & Chrome Steering Wheel (port helm)
    this.steeringWheelPivot = new THREE.Group();
    this.steeringWheelPivot.position.set(-0.38, 0.58, 0.38);
    this.steeringWheelPivot.rotation.x = -0.34;
    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 10, 26), creamLeatherMat);
    this.steeringWheelPivot.add(wheelRim);
    const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.06, 12), chromeMat);
    wheelHub.rotation.x = Math.PI / 2;
    this.steeringWheelPivot.add(wheelHub);
    for (let s = 0; s < 3; s++) {
      const a = (s / 3) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.17, 8), chromeMat);
      spoke.position.set(Math.sin(a) * 0.085, Math.cos(a) * 0.085, 0);
      spoke.rotation.z = -a;
      this.steeringWheelPivot.add(spoke);
    }
    this.group.add(this.steeringWheelPivot);

    // Chrome Throttle Lever
    this.throttleLeverPivot = new THREE.Group();
    this.throttleLeverPivot.position.set(-0.74, 0.54, 0.34);
    const leverStem = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.012, 0.22, 8), chromeMat);
    leverStem.position.y = 0.10;
    this.throttleLeverPivot.add(leverStem);
    const leverBall = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), navyPipingMat);
    leverBall.position.y = 0.22;
    this.throttleLeverPivot.add(leverBall);
    this.group.add(this.throttleLeverPivot);

    // 8. Plush Cream-Leather Forward & Aft Bench Seats + Aft Sunpad Mattress
    const addBench = (zCenter: number, width: number) => {
      const base = new THREE.Mesh(new THREE.BoxGeometry(width, 0.26, 0.48), creamHullMat);
      base.position.set(0, 0.25, zCenter);
      this.group.add(base);

      const seatCush = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.10, 0.50), creamLeatherMat);
      seatCush.position.set(0, 0.42, zCenter);
      seatCush.castShadow = true;
      this.group.add(seatCush);

      const backCush = new THREE.Mesh(new THREE.BoxGeometry(width + 0.02, 0.34, 0.11), creamLeatherMat);
      backCush.position.set(0, 0.62, zCenter - 0.21);
      backCush.rotation.x = -0.14;
      backCush.castShadow = true;
      this.group.add(backCush);

      const piping = new THREE.Mesh(new THREE.BoxGeometry(width + 0.05, 0.028, 0.52), navyPipingMat);
      piping.position.set(0, 0.465, zCenter);
      this.group.add(piping);
    };

    addBench(-0.18, 1.54);
    addBench(-1.32, 1.48);

    // Aft Cream Sunpad Cushion on Engine Hatch
    const sunpad = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 0.96), creamLeatherMat);
    sunpad.position.set(0, 0.64, -2.26);
    sunpad.castShadow = true;
    this.group.add(sunpad);

    // 9. Chrome Foredeck Cleats, Twin Bi-Color Bow Navigation Lamp & Stern Pole Light
    const bowLightHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.062, 0.075, 14), chromeMat);
    bowLightHousing.position.set(0, 0.88, 2.86);
    this.group.add(bowLightHousing);

    const portLens = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.045), this.portNavLightMat);
    portLens.position.set(-0.042, 0.88, 2.88);
    this.group.add(portLens);

    const stbdLens = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.045), this.stbdNavLightMat);
    stbdLens.position.set(0.042, 0.88, 2.88);
    this.group.add(stbdLens);

    const sternPole = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.68, 8), chromeMat);
    sternPole.position.set(0, 0.86, -2.86);
    this.group.add(sternPole);

    const sternLens = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.06, 12), this.sternNavLightMat);
    sternLens.position.set(0, 1.21, -2.86);
    this.group.add(sternLens);

    // 10. Submerged Inboard Bronze Propeller Shaft, 3-Blade Brass Propeller & Articulating Rudder
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.05, 10), brassMat);
    shaft.rotation.x = Math.PI / 2 - 0.16;
    shaft.position.set(0, -0.41, -2.28);
    this.group.add(shaft);

    this.propellerPivot = new THREE.Group();
    this.propellerPivot.position.set(0, -0.49, -2.76);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.032, 0.11, 12), brassMat);
    hub.rotation.x = Math.PI / 2;
    this.propellerPivot.add(hub);
    for (let b = 0; b < 3; b++) {
      const wrap = new THREE.Group();
      wrap.rotation.z = (b / 3) * Math.PI * 2;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.14, 0.014), brassMat);
      blade.position.y = 0.085;
      blade.rotation.y = 0.45;
      wrap.add(blade);
      this.propellerPivot.add(wrap);
    }
    this.group.add(this.propellerPivot);

    this.rudderPivot = new THREE.Group();
    this.rudderPivot.position.set(0, -0.39, -2.96);
    const rudderBlade = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.34, 0.24), brassMat);
    rudderBlade.position.set(0, -0.14, -0.06);
    this.rudderPivot.add(rudderBlade);
    this.group.add(this.rudderPivot);
    this.details = new VesselDetails('mahogany_launch', this.group, dash);
  }

  public updateVisuals(
    dt: number,
    forwardSpeedMs: number,
    throttle: number,
    rudder: number,
    sunElevationDeg: number
  ): void {
    const clampedDt = Math.min(0.05, dt);
    this.details.update(clampedDt, forwardSpeedMs, throttle);

    const targetRudder = THREE.MathUtils.clamp(-rudder * 0.52, -0.55, 0.55);
    this.rudderPivot.rotation.y = THREE.MathUtils.damp(
      this.rudderPivot.rotation.y,
      targetRudder,
      7.5,
      clampedDt
    );

    const targetWheel = -rudder * 1.75;
    this.steeringWheelPivot.rotation.z = THREE.MathUtils.damp(
      this.steeringWheelPivot.rotation.z,
      targetWheel,
      8.0,
      clampedDt
    );

    const targetLever = throttle * 0.62;
    this.throttleLeverPivot.rotation.x = THREE.MathUtils.damp(
      this.throttleLeverPivot.rotation.x,
      targetLever,
      7.5,
      clampedDt
    );

    const rpm = Math.abs(throttle) * 26.0 + Math.abs(forwardSpeedMs) * 2.0 + 1.5;
    const spinDir = throttle < -0.05 ? -1 : 1;
    this.propellerPivot.rotation.z += clampedDt * rpm * spinDir;

    const nightGlow = THREE.MathUtils.smoothstep(sunElevationDeg, 15, -4);
    this.sternNavLightMat.emissiveIntensity = THREE.MathUtils.lerp(0.35, 2.5, nightGlow);
    this.portNavLightMat.emissiveIntensity = THREE.MathUtils.lerp(0.45, 2.8, nightGlow);
    this.stbdNavLightMat.emissiveIntensity = THREE.MathUtils.lerp(0.45, 2.8, nightGlow);
  }

  public getWheelRotation(): number {
    return this.steeringWheelPivot.rotation.z;
  }

  public getThrottlePitch(): number {
    return this.throttleLeverPivot.rotation.x;
  }

  public dispose(): void {
    this.details.dispose();
    this.textures.forEach((t) => t.dispose());
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
