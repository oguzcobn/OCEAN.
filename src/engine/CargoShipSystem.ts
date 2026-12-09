import * as THREE from 'three';
import { VesselDetails } from './VesselDetails';

/**
 * Evaluates the lofted steel cargo ship hull cross-section at normalized longitudinal station u in [0, 1]
 * (u = 0 at stern transom z = -18.0 m, u = 1 at stem bow z = +18.0 m).
 * Returns exact half-beam, flat-bottom half-width, sheer deck height, and keel Y so hull mesh,
 * weather deck, bulwarks, and WaterMaterial hull cutout remain 100% aligned.
 */
export function evalCargoSection(u: number): {
  z: number;
  halfBeam: number;
  flatBottomHalf: number;
  keelY: number;
  bilgeY: number;
  sheerY: number;
} {
  const uc = THREE.MathUtils.clamp(u, 0, 1);
  const z = -18.0 + uc * 36.0;

  // Parallel midbody from u = 0.24 to u = 0.74 (classic feeder container vessel hullform)
  let beamFactor = 1.0;
  if (uc > 0.72) {
    // Smooth fine bow entry narrowing cleanly toward stemhead
    const t = (uc - 0.72) / 0.28;
    beamFactor = Math.pow(Math.max(0.0, 1.0 - Math.pow(t, 1.62)), 0.72);
  } else if (uc < 0.22) {
    // Slightly tapered transom stern run
    const t = (0.22 - uc) / 0.22;
    beamFactor = 1.0 - 0.22 * t * t;
  }

  const halfBeam = 4.2 * Math.max(0.015, beamFactor);

  // Flat bottom narrows earlier at bow and stern for clean hydrodynamic flow to propeller
  let bottomFactor = 0.80;
  if (uc > 0.68) {
    const t = (uc - 0.68) / 0.32;
    bottomFactor = 0.80 * Math.max(0.0, 1.0 - t * 1.12);
  } else if (uc < 0.26) {
    const t = (0.26 - uc) / 0.26;
    bottomFactor = 0.80 * Math.max(0.08, 1.0 - t * 0.92);
  }
  const flatBottomHalf = halfBeam * bottomFactor;

  // Keel stays deep & flat midships, rising gently into stern propeller skeg aperture and bow forefoot
  let keelY = -2.20;
  if (uc > 0.90) {
    const t = (uc - 0.90) / 0.10;
    keelY = -2.20 + t * t * 1.35;
  } else if (uc < 0.14) {
    const t = (0.14 - uc) / 0.14;
    keelY = -2.20 + t * t * 1.45;
  }

  const bilgeY = keelY + 0.68;

  // Classic maritime sheer: steady weather deck at +2.35 m, sweeping up to +3.35 m at forecastle bow
  let sheerY = 2.35;
  if (uc > 0.74) {
    const t = (uc - 0.74) / 0.26;
    sheerY += t * t * 1.02;
  } else if (uc < 0.16) {
    const t = (0.16 - uc) / 0.16;
    sheerY += t * t * 0.32;
  }

  return { z, halfBeam, flatBottomHalf, keelY, bilgeY, sheerY };
}

/**
 * Generates weathered marine hull plate albedo & bump textures:
 * - Lower anti-fouling red oxide boot-top below waterline
 * - Crisp white waterline stripe
 * - Deep navy/charcoal welded steel topsides with vertical weld seams, subtle rust streaks,
 *   draft marks, and white vessel name stenciling.
 */
function createHullSteelTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const width = 1024;
  const height = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bCtx = bumpCanvas.getContext('2d');

  if (ctx && bCtx) {
    // V mapping in buildCargoHullGeometry:
    //   v = 0.0 -> keel bottom
    //   v = 0.44 -> waterline / boot-top boundary (~y = +0.28 m)
    //   v = 0.48 -> white boot-top stripe top (~y = +0.44 m)
    //   v = 1.0 -> sheer gunwale top
    // Canvas y = 0 is v = 1 (top sheer), canvas y = height is v = 0 (keel)
    const bootTopY = Math.round(height * 0.56);
    const whiteStripeTopY = Math.round(height * 0.525);

    // 1. Dark maritime slate-navy steel topsides
    const topGrad = ctx.createLinearGradient(0, 0, 0, whiteStripeTopY);
    topGrad.addColorStop(0, '#162536');
    topGrad.addColorStop(0.65, '#13202f');
    topGrad.addColorStop(1, '#101b28');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, width, whiteStripeTopY);

    // 2. Crisp white waterline boot-top stripe
    ctx.fillStyle = '#dfe5eb';
    ctx.fillRect(0, whiteStripeTopY, width, bootTopY - whiteStripeTopY);

    // 3. Red-oxide marine anti-fouling lower hull
    const redGrad = ctx.createLinearGradient(0, bootTopY, 0, height);
    redGrad.addColorStop(0, '#8d2b22');
    redGrad.addColorStop(0.55, '#77211a');
    redGrad.addColorStop(1, '#581712');
    ctx.fillStyle = redGrad;
    ctx.fillRect(0, bootTopY, width, height - bootTopY);

    // Base bump mid-grey
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, width, height);

    // Welded steel hull plate grid (horizontal strakes + staggered vertical weld seams)
    const strakeCount = 9;
    const strakeH = height / strakeCount;
    for (let s = 0; s < strakeCount; s++) {
      const y = s * strakeH;
      // Subtle per-plate tonal variation
      const cols = 16;
      const colW = width / cols;
      const stagger = (s % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * colW + stagger;
        const hash = Math.sin(s * 17.3 + c * 31.7) * 0.5 + 0.5;
        ctx.fillStyle = hash > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
        ctx.fillRect(x, y, colW, strakeH);

        // Vertical weld seam
        ctx.fillStyle = 'rgba(8,12,18,0.22)';
        ctx.fillRect(x, y, 1.5, strakeH);
        bCtx.fillStyle = '#a4a4a4';
        bCtx.fillRect(x, y, 2, strakeH);
      }

      // Horizontal strake weld seam
      ctx.fillStyle = 'rgba(6,10,16,0.28)';
      ctx.fillRect(0, y, width, 1.6);
      bCtx.fillStyle = '#9c9c9c';
      bCtx.fillRect(0, y, width, 2);
    }

    // Subtle salt-spray & scupper rust streaks along upper hull
    for (let i = 0; i < 42; i++) {
      const sx = ((i * 73.1 + 19) % 100) * 0.01 * width;
      const sy = 14 + ((i * 37) % 90);
      const streakH = 38 + ((i * 53) % 130);
      const streakW = 2 + (i % 4);
      const g = ctx.createLinearGradient(0, sy, 0, sy + streakH);
      if (i % 3 === 0) {
        g.addColorStop(0, 'rgba(138, 66, 36, 0.30)');
        g.addColorStop(1, 'rgba(138, 66, 36, 0.0)');
      } else {
        g.addColorStop(0, 'rgba(215, 224, 232, 0.12)');
        g.addColorStop(1, 'rgba(215, 224, 232, 0.0)');
      }
      ctx.fillStyle = g;
      ctx.fillRect(sx, sy, streakW, streakH);
    }

    // Subtle waterline algae/salt scum right at boot-top
    const scumGrad = ctx.createLinearGradient(0, bootTopY - 8, 0, bootTopY + 18);
    scumGrad.addColorStop(0, 'rgba(30, 48, 36, 0.0)');
    scumGrad.addColorStop(0.5, 'rgba(28, 46, 34, 0.28)');
    scumGrad.addColorStop(1, 'rgba(28, 46, 34, 0.0)');
    ctx.fillStyle = scumGrad;
    ctx.fillRect(0, bootTopY - 8, width, 26);

    // Crisp white Plimsoll load-line mark midships (u ≈ 0.5)
    const plimX = width * 0.5;
    const plimY = whiteStripeTopY - 18;
    ctx.strokeStyle = 'rgba(235, 240, 246, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(plimX, plimY, 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(plimX - 18, plimY);
    ctx.lineTo(plimX + 18, plimY);
    ctx.stroke();

    // Vertical white draft depth marks near bow (u ≈ 0.86) and stern (u ≈ 0.12)
    ctx.fillStyle = 'rgba(235, 240, 246, 0.78)';
    for (const dx of [width * 0.12, width * 0.86]) {
      for (let m = 0; m < 7; m++) {
        ctx.fillRect(dx, bootTopY - 30 + m * 14, 9, 2.2);
      }
    }

    // Bold clean vessel lettering near bow topside (u ≈ 0.78)
    ctx.save();
    ctx.font = 'bold 26px sans-serif';
    ctx.fillStyle = 'rgba(236, 241, 248, 0.88)';
    ctx.textAlign = 'center';
    ctx.fillText('ANADOLU CARGO', width * 0.79, 64);
    ctx.font = 'bold 14px monospace';
    ctx.fillStyle = 'rgba(220, 228, 238, 0.72)';
    ctx.fillText('IMO 9482107', width * 0.24, 58);
    ctx.restore();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = Math.min(8, maxAnisotropy);

  return { map, bumpMap };
}

/**
 * Generates corrugated ISO shipping container surface textures (neutral white/grey base
 * so InstancedMesh per-instance colors tint each container cleanly into shipping-line liveries).
 */
function createContainerCorrugationTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const width = 512;
  const height = 256;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bCtx = bumpCanvas.getContext('2d');

  if (ctx && bCtx) {
    ctx.fillStyle = '#e8ecf0';
    ctx.fillRect(0, 0, width, height);

    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, width, height);

    // Top & bottom structural steel rail frames
    ctx.fillStyle = '#d4dae0';
    ctx.fillRect(0, 0, width, 18);
    ctx.fillRect(0, height - 20, width, 20);
    bCtx.fillStyle = '#bcbcbc';
    bCtx.fillRect(0, 0, width, 16);
    bCtx.fillRect(0, height - 18, width, 18);

    // Vertical corrugated steel trapezoid ribs
    const ribCount = 26;
    const ribW = (width - 36) / ribCount;
    for (let i = 0; i < ribCount; i++) {
      const rx = 18 + i * ribW;
      // Highlight ridge + shadow valley
      const g = ctx.createLinearGradient(rx, 0, rx + ribW, 0);
      g.addColorStop(0.0, '#c2c8cf');
      g.addColorStop(0.22, '#f2f5f8');
      g.addColorStop(0.55, '#e8edf2');
      g.addColorStop(0.80, '#aeb6bf');
      g.addColorStop(1.0, '#c2c8cf');
      ctx.fillStyle = g;
      ctx.fillRect(rx, 18, ribW, height - 38);

      const bg = bCtx.createLinearGradient(rx, 0, rx + ribW, 0);
      bg.addColorStop(0.0, '#464646');
      bg.addColorStop(0.28, '#e6e6e6');
      bg.addColorStop(0.65, '#dadada');
      bg.addColorStop(0.90, '#3a3a3a');
      bg.addColorStop(1.0, '#464646');
      bCtx.fillStyle = bg;
      bCtx.fillRect(rx, 18, ribW, height - 38);
    }

    // End corner posts
    ctx.fillStyle = '#cfd6dd';
    ctx.fillRect(0, 0, 18, height);
    ctx.fillRect(width - 18, 0, 18, height);
    bCtx.fillStyle = '#d0d0d0';
    bCtx.fillRect(0, 0, 18, height);
    bCtx.fillRect(width - 18, 0, 18, height);

    // Subtle ISO stencil & logo band
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.fillRect(46, 86, 178, 30);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(width - 122, 42, 76, 12);
    ctx.fillRect(width - 122, 60, 52, 8);

    // Light maritime weathering scuffs along lower rail
    for (let i = 0; i < 18; i++) {
      const sx = ((i * 59 + 13) % 100) * 0.01 * width;
      ctx.fillStyle = 'rgba(65, 52, 42, 0.10)';
      ctx.fillRect(sx, height - 42, 16 + (i % 14), 24);
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = Math.min(8, maxAnisotropy);

  return { map, bumpMap };
}

/**
 * Generates an industrial non-skid weather deck texture (weathered dark oxide/olive steel plates).
 */
function createDeckSteelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#3b4a48';
    ctx.fillRect(0, 0, size, size);

    // Subtle steel plate grid & anti-skid grit
    const step = 64;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const v = Math.sin(x * 0.13 + y * 0.27) * 0.5 + 0.5;
        ctx.fillStyle = v > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
        ctx.fillRect(x, y, step, step);
        ctx.strokeStyle = 'rgba(12, 18, 20, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, y, step, step);
      }
    }
    for (let i = 0; i < 900; i++) {
      const px = ((i * 97) % size);
      const py = ((i * 151) % size);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(px, py, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 10);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

/**
 * Builds the watertight lofted 36 m steel cargo ship hull (port & starboard flanks, flat bottom,
 * flared forecastle bow, and transom stern).
 */
function buildCargoHullGeometry(): THREE.BufferGeometry {
  const uSegments = 48;
  // Cross-section from starboard sheer (+X) -> starboard bilge -> flat bottom -> keel -> port bilge -> port sheer (-X)
  const vProfile = [
    { t: 0.0, side: 1, yFrac: 1.0, xMode: 'sheer' as const },
    { t: 0.12, side: 1, yFrac: 0.72, xMode: 'midTop' as const },
    { t: 0.24, side: 1, yFrac: 0.42, xMode: 'waterline' as const },
    { t: 0.34, side: 1, yFrac: 0.18, xMode: 'bilge' as const },
    { t: 0.42, side: 1, yFrac: 0.04, xMode: 'bottomEdge' as const },
    { t: 0.50, side: 0, yFrac: 0.0, xMode: 'keel' as const },
    { t: 0.58, side: -1, yFrac: 0.04, xMode: 'bottomEdge' as const },
    { t: 0.66, side: -1, yFrac: 0.18, xMode: 'bilge' as const },
    { t: 0.76, side: -1, yFrac: 0.42, xMode: 'waterline' as const },
    { t: 0.88, side: -1, yFrac: 0.72, xMode: 'midTop' as const },
    { t: 1.0, side: -1, yFrac: 1.0, xMode: 'sheer' as const },
  ];
  const vCount = vProfile.length;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= uSegments; iu++) {
    const u = iu / uSegments;
    const sec = evalCargoSection(u);
    const bowFlare = THREE.MathUtils.smoothstep(u, 0.70, 0.96);

    for (let iv = 0; iv < vCount; iv++) {
      const vp = vProfile[iv];
      let x = 0;
      let y = sec.keelY;

      if (vp.xMode === 'keel') {
        x = 0;
        y = sec.keelY;
      } else if (vp.xMode === 'bottomEdge') {
        x = vp.side * sec.flatBottomHalf;
        y = sec.keelY + 0.06;
      } else if (vp.xMode === 'bilge') {
        x = vp.side * THREE.MathUtils.lerp(sec.flatBottomHalf, sec.halfBeam * 0.96, 0.76);
        y = sec.bilgeY;
      } else if (vp.xMode === 'waterline') {
        // Subtle waterline hollow at bow for sharp sea-cutting entry
        const wlScale = 1.0 - bowFlare * 0.24;
        x = vp.side * sec.halfBeam * wlScale;
        y = 0.0;
      } else if (vp.xMode === 'midTop') {
        const midScale = 1.0 - bowFlare * 0.08;
        x = vp.side * sec.halfBeam * midScale;
        y = THREE.MathUtils.lerp(0.0, sec.sheerY, 0.56);
      } else {
        // Sheer gunwale flares cleanly outward at bow to throw green water away
        const sheerScale = 1.0 + bowFlare * 0.10;
        x = vp.side * sec.halfBeam * sheerScale;
        y = sec.sheerY;
      }

      // Vertical UV aligned to physical height so boot-top paint & white waterline stripe stay level!
      // y = -2.20 -> v = 0.0, y = +0.28 -> v = 0.44, y = +0.44 -> v = 0.475, y = +3.35 -> v = 1.0
      const vTex = THREE.MathUtils.clamp((y + 2.20) / 5.55, 0.0, 1.0);
      positions.push(x, y, sec.z);
      uvs.push(u, vTex);
    }
  }

  for (let iu = 0; iu < uSegments; iu++) {
    for (let iv = 0; iv < vCount - 1; iv++) {
      const a = iu * vCount + iv;
      const b = (iu + 1) * vCount + iv;
      const c = (iu + 1) * vCount + (iv + 1);
      const d = iu * vCount + (iv + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // Close the flat stern transom plate (iu = 0) with a clean triangle fan
  const transomCenterIdx = positions.length / 3;
  const sternSec = evalCargoSection(0);
  positions.push(0, 0.4, sternSec.z);
  uvs.push(0.02, THREE.MathUtils.clamp((0.4 + 2.2) / 5.55, 0, 1));
  for (let iv = 0; iv < vCount - 1; iv++) {
    indices.push(transomCenterIdx, iv, iv + 1);
  }
  // Close top chord of stern transom
  indices.push(transomCenterIdx, vCount - 1, 0);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds the continuous weather deck plane matching the exact sheer & half-beam outline.
 */
function buildWeatherDeckGeometry(): THREE.BufferGeometry {
  const uSegments = 48;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= uSegments; iu++) {
    const u = iu / uSegments;
    const sec = evalCargoSection(u);
    const bowFlare = THREE.MathUtils.smoothstep(u, 0.70, 0.96);
    const deckHalfW = sec.halfBeam * (1.0 + bowFlare * 0.10) * 0.992;
    const deckY = sec.sheerY - 0.04;

    positions.push(-deckHalfW, deckY, sec.z);
    uvs.push(0, u);
    positions.push(deckHalfW, deckY, sec.z);
    uvs.push(1, u);
  }

  for (let iu = 0; iu < uSegments; iu++) {
    const a = iu * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b);
    indices.push(b, c, d);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Photorealistic 36.0 m Ocean Container Cargo Ship ("Konteyner Yük Gemisi" — MV ANADOLU CARGO)
 * featuring a lofted steel hull with bulbous bow, red anti-fouling boot-top, 3 cargo bays with
 * stacked corrugated ISO shipping containers (InstancedMesh), twin deck cranes, 4-tier winged
 * white navigation bridge superstructure, rotating marine radar scanner, livery smokestack,
 * davit lifeboats, night bridge/cabin lighting, navigation lights, bronze propeller & rudder.
 */
export class CargoShipModel {
  public readonly group: THREE.Group;
  public readonly details: VesselDetails;

  private readonly rudderPivot: THREE.Group;
  private readonly propellerPivot: THREE.Group;
  private readonly radarScanner: THREE.Group;
  private readonly navLightMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly windowGlowMaterial: THREE.MeshStandardMaterial;
  private readonly bridgeGlowMaterial: THREE.MeshStandardMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private smoothedRudder = 0;
  private propAngle = 0;
  private radarAngle = 0;

  constructor(maxAnisotropy = 8) {
    this.group = new THREE.Group();
    this.group.name = 'ContainerCargoShip36m';

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.materials.push(m);
      return m;
    };

    // Procedural Textures
    const hullTex = createHullSteelTextures(maxAnisotropy);
    this.textures.push(hullTex.map, hullTex.bumpMap);

    const containerTex = createContainerCorrugationTextures(maxAnisotropy);
    this.textures.push(containerTex.map, containerTex.bumpMap);

    const deckTex = createDeckSteelTexture(maxAnisotropy);
    this.textures.push(deckTex);

    // Core PBR Materials
    const hullMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: hullTex.map,
        bumpMap: hullTex.bumpMap,
        bumpScale: 0.035,
        roughness: 0.62,
        metalness: 0.28,
        side: THREE.DoubleSide,
      })
    );

    const antiFoulingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7c221b,
        roughness: 0.68,
        metalness: 0.14,
      })
    );

    const deckMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: deckTex,
        roughness: 0.82,
        metalness: 0.18,
      })
    );

    const superstructureWhiteMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xeaf0f5,
        roughness: 0.42,
        metalness: 0.08,
      })
    );

    const darkSteelMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e2731,
        roughness: 0.55,
        metalness: 0.58,
      })
    );

    const hatchCoamingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b2d2a,
        roughness: 0.72,
        metalness: 0.32,
      })
    );

    const craneYellowMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd99b26,
        roughness: 0.46,
        metalness: 0.34,
      })
    );

    const funnelCrimsonMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9b2420,
        roughness: 0.46,
        metalness: 0.18,
      })
    );

    const lifeboatOrangeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe85a1c,
        roughness: 0.36,
        metalness: 0.08,
      })
    );

    const bronzeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb68642,
        roughness: 0.30,
        metalness: 0.86,
      })
    );

    const bridgeGlassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x0b1a26,
        roughness: 0.08,
        metalness: 0.12,
        reflectivity: 0.95,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      })
    );

    this.windowGlowMaterial = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a2634,
        emissive: new THREE.Color(0xffca7a),
        emissiveIntensity: 0.12,
        roughness: 0.18,
        metalness: 0.25,
      })
    );

    this.bridgeGlowMaterial = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x15222e,
        emissive: new THREE.Color(0x9ce2ff),
        emissiveIntensity: 0.18,
        roughness: 0.22,
        metalness: 0.1,
      })
    );

    // =========================================================================
    // 1. LOFTED STEEL HULL, BULBOUS BOW & WEATHER DECK
    // =========================================================================
    const hullGeo = trackGeo(buildCargoHullGeometry());
    const hullMesh = new THREE.Mesh(hullGeo, hullMat);
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    this.group.add(hullMesh);

    const deckGeo = trackGeo(buildWeatherDeckGeometry());
    const deckMesh = new THREE.Mesh(deckGeo, deckMat);
    deckMesh.receiveShadow = true;
    this.group.add(deckMesh);

    // Bulbous bow fairing beneath the stem
    const bulbGeo = trackGeo(new THREE.SphereGeometry(0.92, 20, 14));
    bulbGeo.scale(0.86, 0.95, 2.35);
    const bulbMesh = new THREE.Mesh(bulbGeo, antiFoulingMat);
    bulbMesh.position.set(0, -1.18, 17.35);
    this.group.add(bulbMesh);

    // Forecastle raised bulwark wall & bow breakwater shield
    const bowBreakwaterGeo = trackGeo(new THREE.BoxGeometry(4.8, 1.05, 0.24));
    const bowBreakwater = new THREE.Mesh(bowBreakwaterGeo, superstructureWhiteMat);
    bowBreakwater.position.set(0, 3.35, 13.65);
    bowBreakwater.rotation.x = -0.22;
    bowBreakwater.castShadow = true;
    this.group.add(bowBreakwater);

    // Port & Starboard steel coaming gunwale rails along the cargo deck
    const sideWallGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.68, 22.8));
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(sideWallGeo, superstructureWhiteMat);
      wall.position.set(side * 4.12, 2.66, -1.2);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.group.add(wall);
    }

    // Bow anchors in recessed hawsepipes (port & starboard)
    const anchorFlukeGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.72, 0.42));
    const anchorShankGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.85, 0.14));
    for (const side of [-1, 1]) {
      const anchorGroup = new THREE.Group();
      const shank = new THREE.Mesh(anchorShankGeo, darkSteelMat);
      const fluke = new THREE.Mesh(anchorFlukeGeo, darkSteelMat);
      fluke.position.set(0, -0.28, 0.04);
      anchorGroup.add(shank, fluke);
      anchorGroup.position.set(side * 2.15, 2.02, 15.6);
      anchorGroup.rotation.y = side * 0.42;
      anchorGroup.rotation.z = side * 0.18;
      this.group.add(anchorGroup);
    }

    // Forecastle mooring winch drums & bollards
    const winchDrumGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 1.3, 12));
    winchDrumGeo.rotateZ(Math.PI * 0.5);
    const winchMesh = new THREE.Mesh(winchDrumGeo, darkSteelMat);
    winchMesh.position.set(0, 3.45, 15.1);
    this.group.add(winchMesh);

    const bollardGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.14, 0.42, 8));
    const bollardCoords: [number, number, number][] = [
      [-1.9, 3.35, 15.8],
      [1.9, 3.35, 15.8],
      [-3.85, 2.55, 9.5],
      [3.85, 2.55, 9.5],
      [-3.85, 2.55, -8.8],
      [3.85, 2.55, -8.8],
      [-3.2, 2.75, -16.8],
      [3.2, 2.75, -16.8],
    ];
    for (const [bx, by, bz] of bollardCoords) {
      const bol = new THREE.Mesh(bollardGeo, darkSteelMat);
      bol.position.set(bx, by, bz);
      this.group.add(bol);
    }

    // Forward jackstaff / bow mast
    const bowMastGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.10, 4.2, 10));
    const bowMast = new THREE.Mesh(bowMastGeo, superstructureWhiteMat);
    bowMast.position.set(0, 5.25, 16.95);
    bowMast.castShadow = true;
    this.group.add(bowMast);

    // =========================================================================
    // 2. CARGO HOLD HATCH COAMINGS & STACKED CORRUGATED ISO CONTAINERS
    // =========================================================================
    const bayCentersZ = [7.6, 1.2, -5.2];
    const hatchGeo = trackGeo(new THREE.BoxGeometry(7.25, 0.65, 5.75));
    for (const bz of bayCentersZ) {
      const hatch = new THREE.Mesh(hatchGeo, hatchCoamingMat);
      hatch.position.set(0, 2.64, bz);
      hatch.castShadow = true;
      hatch.receiveShadow = true;
      this.group.add(hatch);
    }

    // Single InstancedMesh for all stacked multi-color 20-ft corrugated ISO shipping containers
    const containerW = 2.22;
    const containerH = 2.18;
    const containerL = 5.52;
    const containerGeo = trackGeo(new THREE.BoxGeometry(containerW, containerH, containerL));
    const containerMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: containerTex.map,
        bumpMap: containerTex.bumpMap,
        bumpScale: 0.045,
        roughness: 0.56,
        metalness: 0.24,
      })
    );

    const shippingPalette = [
      0x1f6fa8, // Maersk oceanic blue
      0xc74229, // Hamburg Süd crimson red
      0xd97422, // Hapag-Lloyd maritime orange
      0x1f6b4b, // Evergreen deep emerald
      0x273647, // MSC slate navy
      0x8b3328, // Oxide weathered rust-red
      0xdce2e8, // Reefer off-white
      0x2b4f78, // CMA CGM royal navy
      0xb8892a, // Industrial ochre gold
    ];

    interface ContainerSlot {
      x: number;
      y: number;
      z: number;
      colorHex: number;
    }
    const slots: ContainerSlot[] = [];
    const colOffsetsX = [-2.36, 0.0, 2.36];
    // Stepped load profile: 2 tiers forward (clear bridge sightline), 3 midships, 3–4 aft
    const bayTierMatrix: number[][] = [
      [2, 2, 2], // Bay 1 (forward, z = +7.6)
      [3, 3, 2], // Bay 2 (midship, z = +1.2)
      [3, 4, 3], // Bay 3 (aft, z = -5.2)
    ];

    let colorSeed = 0;
    for (let b = 0; b < bayCentersZ.length; b++) {
      const bz = bayCentersZ[b];
      for (let col = 0; col < 3; col++) {
        const tiers = bayTierMatrix[b][col];
        for (let t = 0; t < tiers; t++) {
          const y = 2.96 + containerH * 0.5 + t * (containerH + 0.03);
          const colorIdx = (colorSeed * 5 + b * 3 + col * 2 + t) % shippingPalette.length;
          colorSeed++;
          slots.push({
            x: colOffsetsX[col],
            y,
            z: bz,
            colorHex: shippingPalette[colorIdx],
          });
        }
      }
    }

    const containerInstanced = new THREE.InstancedMesh(containerGeo, containerMat, slots.length);
    containerInstanced.castShadow = true;
    containerInstanced.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      containerInstanced.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(s.colorHex);
      containerInstanced.setColorAt(i, tmpColor);
    }
    containerInstanced.instanceMatrix.needsUpdate = true;
    if (containerInstanced.instanceColor) {
      containerInstanced.instanceColor.needsUpdate = true;
    }
    this.group.add(containerInstanced);

    // =========================================================================
    // 3. TWIN DECK CARGO CRANES (between Bay 1/2 and Bay 2/3)
    // =========================================================================
    const cranePedestalGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.54, 4.6, 12));
    const craneHouseGeo = trackGeo(new THREE.BoxGeometry(1.15, 1.55, 1.35));
    const craneBoomGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.36, 6.2));
    const craneCabGlassGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.55, 0.52));

    for (const cz of [4.4, -2.0]) {
      const craneGroup = new THREE.Group();
      craneGroup.position.set(0, 2.35, cz);

      const pedestal = new THREE.Mesh(cranePedestalGeo, craneYellowMat);
      pedestal.position.set(0, 2.3, 0);
      pedestal.castShadow = true;
      craneGroup.add(pedestal);

      const house = new THREE.Mesh(craneHouseGeo, craneYellowMat);
      house.position.set(0, 5.25, 0);
      house.castShadow = true;
      craneGroup.add(house);

      const cabGlass = new THREE.Mesh(craneCabGlassGeo, bridgeGlassMat);
      cabGlass.position.set(0.48, 5.35, 0.32);
      craneGroup.add(cabGlass);

      // Angled crane boom resting forward over the cargo stacks
      const boom = new THREE.Mesh(craneBoomGeo, craneYellowMat);
      boom.position.set(0, 6.85, 2.65);
      boom.rotation.x = -0.34;
      boom.castShadow = true;
      craneGroup.add(boom);

      // Steel wire stays from crane house top to boom tip
      const stayGeo = trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 5.5, 6));
      const stay = new THREE.Mesh(stayGeo, darkSteelMat);
      stay.position.set(0, 7.05, 2.55);
      stay.rotation.x = Math.PI * 0.5 - 0.14;
      craneGroup.add(stay);

      this.group.add(craneGroup);
    }

    // =========================================================================
    // 4. AFT WHITE ACCOMMODATION DECKHOUSE & WINGED NAVIGATION BRIDGE
    // =========================================================================
    const superGroup = new THREE.Group();
    superGroup.position.set(0, 2.35, -12.3);
    this.group.add(superGroup);

    // Tier 1: Main accommodation block (poop deck -> 2nd deck)
    const tier1 = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(7.2, 2.6, 5.4)),
      superstructureWhiteMat
    );
    tier1.position.set(0, 1.3, 0);
    tier1.castShadow = true;
    tier1.receiveShadow = true;
    superGroup.add(tier1);

    // Tier 2: Officer cabins deck
    const tier2 = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(6.6, 2.2, 4.7)),
      superstructureWhiteMat
    );
    tier2.position.set(0, 3.7, -0.1);
    tier2.castShadow = true;
    tier2.receiveShadow = true;
    superGroup.add(tier2);

    // Tier 3: Captain deck
    const tier3 = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(6.0, 2.0, 4.1)),
      superstructureWhiteMat
    );
    tier3.position.set(0, 5.8, -0.15);
    tier3.castShadow = true;
    tier3.receiveShadow = true;
    superGroup.add(tier3);

    // Cabin windows along forward, port, and starboard faces of Tiers 1–3
    const cabinWinGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.48, 0.08));
    const sideWinGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.48, 0.68));
    const tierConfigs = [
      { y: 1.55, w: 7.2, d: 5.4, zOff: 0 },
      { y: 3.85, w: 6.6, d: 4.7, zOff: -0.1 },
      { y: 5.9, w: 6.0, d: 4.1, zOff: -0.15 },
    ];
    for (const tc of tierConfigs) {
      // Front-facing windows
      for (const wx of [-2.1, -0.7, 0.7, 2.1]) {
        const wMesh = new THREE.Mesh(cabinWinGeo, this.windowGlowMaterial);
        wMesh.position.set(wx, tc.y, tc.zOff + tc.d * 0.5 + 0.02);
        superGroup.add(wMesh);
      }
      // Side-facing windows
      for (const side of [-1, 1]) {
        for (const wz of [-1.2, 0.0, 1.2]) {
          const sw = new THREE.Mesh(sideWinGeo, this.windowGlowMaterial);
          sw.position.set(side * (tc.w * 0.5 + 0.02), tc.y, tc.zOff + wz);
          superGroup.add(sw);
        }
      }
    }

    // Tier 4: Full-Width Winged Navigation Bridge (overhangs beam cleanly for docking sightlines!)
    const bridgeCore = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(6.2, 2.15, 3.6)),
      superstructureWhiteMat
    );
    bridgeCore.position.set(0, 7.88, 0.15);
    bridgeCore.castShadow = true;
    superGroup.add(bridgeCore);

    // Panoramic dark tinted wheelhouse window wrap
    const frontBridgeGlass = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(5.85, 0.92, 0.14)),
      bridgeGlassMat
    );
    frontBridgeGlass.position.set(0, 8.15, 1.98);
    frontBridgeGlass.rotation.x = -0.14;
    superGroup.add(frontBridgeGlass);

    // Subtle backlit bridge interior strip visible at dusk/night
    const bridgeGlowStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(5.55, 0.42, 0.06)),
      this.bridgeGlowMaterial
    );
    bridgeGlowStrip.position.set(0, 7.98, 1.91);
    superGroup.add(bridgeGlowStrip);

    // Port & Starboard cantilevered Bridge Wings (total bridge span = 10.0 m)
    const wingDeckGeo = trackGeo(new THREE.BoxGeometry(2.1, 0.24, 1.85));
    const wingDodgerGeo = trackGeo(new THREE.BoxGeometry(2.1, 0.95, 0.14));
    const wingSideDodgerGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.95, 1.85));
    for (const side of [-1, 1]) {
      const wingDeck = new THREE.Mesh(wingDeckGeo, superstructureWhiteMat);
      wingDeck.position.set(side * 4.05, 6.95, 0.85);
      wingDeck.castShadow = true;
      superGroup.add(wingDeck);

      const frontDodger = new THREE.Mesh(wingDodgerGeo, superstructureWhiteMat);
      frontDodger.position.set(side * 4.05, 7.48, 1.72);
      superGroup.add(frontDodger);

      const endDodger = new THREE.Mesh(wingSideDodgerGeo, superstructureWhiteMat);
      endDodger.position.set(side * 5.05, 7.48, 0.85);
      superGroup.add(endDodger);
    }

    // Bridge roof / compass deck overhang
    const bridgeRoof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(6.55, 0.22, 4.0)),
      superstructureWhiteMat
    );
    bridgeRoof.position.set(0, 9.05, 0.18);
    bridgeRoof.castShadow = true;
    superGroup.add(bridgeRoof);

    // Twin enclosed orange SOLAS lifeboats on port & starboard davits
    const lifeboatGeo = trackGeo(new THREE.CapsuleGeometry(0.46, 1.85, 8, 12));
    lifeboatGeo.rotateX(Math.PI * 0.5);
    const davitArmGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.95, 0.14));
    for (const side of [-1, 1]) {
      const boat = new THREE.Mesh(lifeboatGeo, lifeboatOrangeMat);
      boat.position.set(side * 3.72, 3.45, -0.35);
      boat.castShadow = true;
      superGroup.add(boat);

      for (const dz of [-1.25, 0.55]) {
        const davit = new THREE.Mesh(davitArmGeo, superstructureWhiteMat);
        davit.position.set(side * 3.48, 3.25, dz);
        davit.rotation.z = -side * 0.25;
        superGroup.add(davit);
      }
    }

    // =========================================================================
    // 5. RADAR MAST, SATCOM DOMES & ROTATING MARINE RADAR SCANNER
    // =========================================================================
    const mainMast = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.11, 0.24, 4.1, 12)),
      superstructureWhiteMat
    );
    mainMast.position.set(0, 11.15, 0.35);
    mainMast.castShadow = true;
    superGroup.add(mainMast);

    // Cross yardarms
    const yardarm = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 3.4, 8)),
      superstructureWhiteMat
    );
    yardarm.rotation.z = Math.PI * 0.5;
    yardarm.position.set(0, 12.1, 0.35);
    superGroup.add(yardarm);

    // Twin white VSAT satellite communication radomes
    const domeGeo = trackGeo(new THREE.SphereGeometry(0.42, 14, 10));
    for (const dx of [-1.85, 1.85]) {
      const dome = new THREE.Mesh(domeGeo, superstructureWhiteMat);
      dome.position.set(dx, 9.52, -0.45);
      superGroup.add(dome);
    }

    // Rotating X-band radar scanner bar atop bridge mast
    this.radarScanner = new THREE.Group();
    this.radarScanner.position.set(0, 11.55, 0.72);
    const radarPedestal = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.32, 10)),
      superstructureWhiteMat
    );
    const radarBar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.15, 0.14, 0.16)),
      superstructureWhiteMat
    );
    radarBar.position.set(0, 0.22, 0);
    this.radarScanner.add(radarPedestal, radarBar);
    superGroup.add(this.radarScanner);

    // =========================================================================
    // 6. ENGINE ROOM FUNNEL / SMOKESTACK WITH COMPANY LIVERY
    // =========================================================================
    const funnelGroup = new THREE.Group();
    funnelGroup.position.set(0, 5.2, -3.2);
    superGroup.add(funnelGroup);

    const funnelBody = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.25, 4.6, 2.75)),
      funnelCrimsonMat
    );
    funnelBody.position.set(0, 2.3, 0);
    funnelBody.castShadow = true;
    funnelGroup.add(funnelBody);

    // White livery stripe band around funnel
    const funnelStripe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.31, 0.62, 2.81)),
      superstructureWhiteMat
    );
    funnelStripe.position.set(0, 2.85, 0);
    funnelGroup.add(funnelStripe);

    // Black soot-resistant funnel crown cap + twin exhaust pipes
    const funnelCap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.3, 0.85, 2.8)),
      darkSteelMat
    );
    funnelCap.position.set(0, 4.85, 0);
    funnelGroup.add(funnelCap);

    const exhaustPipeGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.9, 12));
    for (const ex of [-0.45, 0.45]) {
      const pipe = new THREE.Mesh(exhaustPipeGeo, darkSteelMat);
      pipe.position.set(ex, 5.45, -0.15);
      funnelGroup.add(pipe);
    }

    // =========================================================================
    // 7. COLREG NAVIGATION LIGHTS (Port Red, Starboard Green, Masthead & Stern White)
    // =========================================================================
    const addNavLight = (
      x: number,
      y: number,
      z: number,
      colorHex: number,
      parent: THREE.Object3D = this.group
    ) => {
      const mat = trackMat(
        new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: new THREE.Color(colorHex),
          emissiveIntensity: 0.4,
          roughness: 0.25,
        })
      );
      this.navLightMaterials.push(mat);
      const bulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.14, 10, 8)), mat);
      bulb.position.set(x, y, z);
      parent.add(bulb);
    };

    // Port red (+X) and Starboard green (-X) on bridge wing tips
    addNavLight(5.05, 8.12, 1.65, 0xff2b2b, superGroup);
    addNavLight(-5.05, 8.12, 1.65, 0x22e86b, superGroup);
    // Forward masthead white light + aft main masthead white light + stern light
    addNavLight(0, 7.4, 16.95, 0xfff4d6, this.group);
    addNavLight(0, 13.25, 0.35, 0xfff4d6, superGroup);
    addNavLight(0, 3.15, -17.95, 0xfff4d6, this.group);

    // =========================================================================
    // 8. UNDERWATER 4-BLADE BRONZE PROPELLER & ARTICULATING STEEL RUDDER
    // =========================================================================
    // Skeg strut & propeller shaft bossing
    const skegMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.42, 1.65, 4.2)),
      antiFoulingMat
    );
    skegMesh.position.set(0, -1.42, -14.2);
    this.group.add(skegMesh);

    this.propellerPivot = new THREE.Group();
    this.propellerPivot.position.set(0, -1.45, -16.45);
    const hub = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.18, 0.26, 0.65, 12)).rotateX(Math.PI * 0.5),
      bronzeMat
    );
    this.propellerPivot.add(hub);

    const bladeGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.92, 0.07));
    for (let i = 0; i < 4; i++) {
      const bladeHolder = new THREE.Group();
      bladeHolder.rotation.z = (i * Math.PI) / 2;
      const blade = new THREE.Mesh(bladeGeo, bronzeMat);
      blade.position.set(0, 0.56, 0);
      blade.rotation.y = 0.42;
      bladeHolder.add(blade);
      this.propellerPivot.add(bladeHolder);
    }
    this.group.add(this.propellerPivot);

    // Articulating semi-balanced steel rudder blade directly aft of propeller
    this.rudderPivot = new THREE.Group();
    this.rudderPivot.position.set(0, -1.35, -17.35);
    const rudderBlade = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.22, 1.75, 1.15)),
      antiFoulingMat
    );
    rudderBlade.position.set(0, 0, -0.35);
    this.rudderPivot.add(rudderBlade);
    this.group.add(this.rudderPivot);
    this.details = new VesselDetails('cargo_ship', this.group);
  }

  public updateVisuals(
    dt: number,
    forwardSpeed: number,
    throttle: number,
    rudder: number,
    sunElevation: number
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));

    // Smooth rudder articulation (heavy hydraulic steering gear)
    const rudderAlpha = 1.0 - Math.exp(-safeDt * 4.5);
    this.smoothedRudder += (rudder - this.smoothedRudder) * rudderAlpha;
    this.rudderPivot.rotation.y = -this.smoothedRudder * 0.52;

    // Spin 4-blade marine propeller proportional to diesel shaft throttle + slipstream flow
    const shaftRpmRad = throttle * 11.5 + forwardSpeed * 1.1;
    this.propAngle += shaftRpmRad * safeDt;
    this.propellerPivot.rotation.z = this.propAngle;

    // Continuous 24 RPM X-band marine navigation radar sweep
    this.radarAngle += safeDt * 2.55;
    this.radarScanner.rotation.y = this.radarAngle;

    // Dusk/Night bridge, cabin & COLREG navigation lighting
    const nightFactor = THREE.MathUtils.clamp(1.0 - (sunElevation + 2.0) / 14.0, 0, 1);
    const navEmissive = 0.35 + nightFactor * 2.4;
    for (let i = 0; i < this.navLightMaterials.length; i++) {
      this.navLightMaterials[i].emissiveIntensity = navEmissive;
    }
    this.windowGlowMaterial.emissiveIntensity = 0.06 + nightFactor * 1.35;
    this.bridgeGlowMaterial.emissiveIntensity = 0.12 + nightFactor * 1.15;
  }

  public dispose(): void {
    this.details.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
