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
 * Generates procedural Hypalon/Neoprene marine fabric albedo + bump textures
 * with subtle woven micro-grain, panel weld lines, and clean ZODIAC side lettering.
 */
function createHypalonTubeTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const rand = createSeededRand(77419);

  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Matte marine graphite-slate Hypalon base with subtle vertical shading
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#3e4a56');
  grad.addColorStop(0.45, '#333e49');
  grad.addColorStop(0.75, '#2b353f');
  grad.addColorStop(1.0, '#222b34');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Subtle woven Hypalon rubber fabric grain
  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 256;
  const bCtx = b.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 256);

  for (let i = 0; i < 4500; i++) {
    const x = rand() * 1024;
    const y = rand() * 512;
    const v = Math.round(48 + rand() * 34);
    ctx.fillStyle = `rgba(${v},${v + 6},${v + 12},0.09)`;
    ctx.fillRect(x, y, 2.5, 2.5);

    const bv = Math.round(114 + rand() * 28);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x * 0.5, y * 0.5, 1.5, 1.5);
  }

  // Subtle diagonal fabric weave pattern in bump map
  bCtx.strokeStyle = 'rgba(155,155,155,0.16)';
  bCtx.lineWidth = 1;
  for (let i = -256; i < 768; i += 6) {
    bCtx.beginPath();
    bCtx.moveTo(i, 0);
    bCtx.lineTo(i + 256, 256);
    bCtx.stroke();
  }

  // Transverse chamber heat-weld seams along tube length (u axis)
  const seamUs = [0.16, 0.34, 0.66, 0.84];
  for (const su of seamUs) {
    const sx = su * 1024;
    ctx.fillStyle = 'rgba(16, 20, 26, 0.55)';
    ctx.fillRect(sx - 5, 0, 10, 512);
    ctx.fillStyle = 'rgba(210, 224, 238, 0.10)';
    ctx.fillRect(sx - 6, 0, 1.5, 512);
    ctx.fillRect(sx + 5, 0, 1.5, 512);

    bCtx.fillStyle = '#b4b4b4';
    bCtx.fillRect(sx * 0.5 - 2.5, 0, 5, 256);
  }

  // Crisp subtle maritime ZODIAC side lettering on port & starboard outer flanks
  const drawSideMark = (cx: number, flip: boolean) => {
    ctx.save();
    ctx.translate(cx, 178);
    if (flip) ctx.scale(-1, 1);
    ctx.font = '700 30px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(235, 241, 246, 0.84)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ZODIAC', 0, 0);
    // Warm maritime accent bar under logo
    ctx.fillStyle = '#d96b38';
    ctx.fillRect(-58, 22, 116, 4.5);
    ctx.restore();
  };
  drawSideMark(250, false);
  drawSideMark(774, true);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.anisotropy = maxAnisotropy;
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

/**
 * Generates procedural anodized marine anti-slip aluminum floorboard texture & bump map.
 */
function createDeckFloorTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#525b65';
  ctx.fillRect(0, 0, 512, 512);

  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 512;
  const bCtx = b.getContext('2d')!;
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, 512, 512);

  // Longitudinal anti-slip ribs & panel joints
  for (let x = 0; x < 512; x += 16) {
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, 0, 4, 512);
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(x + 4, 0, 2, 512);

    bCtx.fillStyle = '#b8b8b8';
    bCtx.fillRect(x, 0, 4, 512);
    bCtx.fillStyle = '#4a4a4a';
    bCtx.fillRect(x + 4, 0, 2, 512);
  }

  // Transverse floorboard interlocking aluminum seam strips
  for (let y = 128; y < 512; y += 128) {
    ctx.fillStyle = '#2b323a';
    ctx.fillRect(0, y - 3, 512, 6);
    ctx.fillStyle = 'rgba(220,232,244,0.16)';
    ctx.fillRect(0, y + 3, 512, 2);

    bCtx.fillStyle = '#2c2c2c';
    bCtx.fillRect(0, y - 3, 512, 6);
  }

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
 * Evaluates the centerline curve & radius of the U-shaped Zodiac inflatable pontoon.
 * t in [0, 1]: 0 = port stern end-cone base -> 0.5 = upturned rounded bow apex -> 1 = starboard stern end-cone base.
 * Bow points toward +Z, Stern toward -Z.
 */
function evalPontoonCenter(t: number, outPos: THREE.Vector3): number {
  const halfBeam = 0.86;
  const sternZ = -2.02;
  const bowCurveStartZ = 0.72;
  const bowApexZ = 2.28;

  // Map t in [0, 1] symmetrically: s = |t - 0.5| * 2 in [0 (bow), 1 (stern)]
  const side = t < 0.5 ? -1 : 1; // -1 = port (-X), +1 = starboard (+X)
  const s = Math.abs(t - 0.5) * 2.0;

  // First 38% from bow apex is a smooth rounded parabolic/elliptical bow curve
  const bowSpan = 0.38;
  let x = 0;
  let z = 0;
  let y = 0.24;
  let radius = 0.285;

  if (s < bowSpan) {
    const u = s / bowSpan; // 0 at bow apex -> 1 at tangent shoulder
    const angle = u * Math.PI * 0.5;
    x = side * halfBeam * Math.sin(angle);
    z = bowCurveStartZ + (bowApexZ - bowCurveStartZ) * Math.cos(angle);
    // Graceful upward bow sheer lift so the Zodiac rides over waves realistically
    const bowLift = Math.pow(1.0 - u, 1.85);
    y = 0.24 + bowLift * 0.24;
    // Slight authentic taper toward the nose of the inflatable tube
    radius = 0.285 - bowLift * 0.048;
  } else {
    const u = (s - bowSpan) / (1.0 - bowSpan); // 0 at shoulder -> 1 at stern
    // Slight gentle broadening amidships then parallel to stern
    const slightTaper = 1.0 - 0.03 * u;
    x = side * halfBeam * slightTaper;
    z = THREE.MathUtils.lerp(bowCurveStartZ, sternZ, u);
    y = 0.24 - 0.02 * u;
    radius = 0.285 + 0.006 * Math.sin(u * Math.PI);
  }

  outPos.set(x, y, z);
  return radius;
}

/**
 * Builds the continuous variable-radius U-shaped Hypalon inflatable pontoon BufferGeometry,
 * plus the outer circumferential rub-strake fender strip geometry.
 */
function createZodiacPontoonGeometries(): {
  tubeGeo: THREE.BufferGeometry;
  rubStrakeGeo: THREE.BufferGeometry;
} {
  const lengthSegs = 72;
  const radialSegs = 24;

  const pPrev = new THREE.Vector3();
  const pCurr = new THREE.Vector3();
  const pNext = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const outward = new THREE.Vector3();
  const binormal = new THREE.Vector3();

  const tubeVerts: number[] = [];
  const tubeUvs: number[] = [];
  const tubeIndices: number[] = [];

  const strakeVerts: number[] = [];
  const strakeUvs: number[] = [];
  const strakeIndices: number[] = [];
  const strakeProfileSegs = 6;

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const r = evalPontoonCenter(t, pCurr);

    const eps = 0.004;
    evalPontoonCenter(Math.max(0, t - eps), pPrev);
    evalPontoonCenter(Math.min(1, t + eps), pNext);
    tangent.subVectors(pNext, pPrev).normalize();

    // Outward normal always points horizontally away from boat interior centerline
    outward.crossVectors(tangent, up).normalize();
    // Flip if pointing inward toward (0, y, 0)
    const radialCheck = pCurr.x * outward.x + (pCurr.z - 0.4) * outward.z;
    if (radialCheck < 0) outward.negate();
    binormal.crossVectors(outward, tangent).normalize();
    if (binormal.y < 0) binormal.negate();

    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs;
      const theta = v * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const vx = pCurr.x + (outward.x * cosT + binormal.x * sinT) * r;
      const vy = pCurr.y + (outward.y * cosT + binormal.y * sinT) * r;
      const vz = pCurr.z + (outward.z * cosT + binormal.z * sinT) * r;
      tubeVerts.push(vx, vy, vz);
      tubeUvs.push(t, v);
    }

    // Heavy-duty black rubber rub-strake molding along outer equator (theta in [-0.24, +0.24] rad)
    for (let k = 0; k <= strakeProfileSegs; k++) {
      const vk = k / strakeProfileSegs;
      const ang = (vk - 0.5) * 0.46;
      const ridge = 1.0 - Math.abs(vk - 0.5) * 1.4;
      const sr = r + 0.012 + Math.max(0, ridge) * 0.022;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      strakeVerts.push(
        pCurr.x + (outward.x * cosA + binormal.x * sinA) * sr,
        pCurr.y + (outward.y * cosA + binormal.y * sinA) * sr,
        pCurr.z + (outward.z * cosA + binormal.z * sinA) * sr
      );
      strakeUvs.push(t * 4, vk);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      tubeIndices.push(a, c, b, b, c, d);
    }
  }

  const sStride = strakeProfileSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let k = 0; k < strakeProfileSegs; k++) {
      const a = i * sStride + k;
      const b = a + 1;
      const c = (i + 1) * sStride + k;
      const d = c + 1;
      strakeIndices.push(a, c, b, b, c, d);
    }
  }

  const tubeGeo = new THREE.BufferGeometry();
  tubeGeo.setAttribute('position', new THREE.Float32BufferAttribute(tubeVerts, 3));
  tubeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tubeUvs, 2));
  tubeGeo.setIndex(tubeIndices);
  tubeGeo.computeVertexNormals();

  const rubStrakeGeo = new THREE.BufferGeometry();
  rubStrakeGeo.setAttribute('position', new THREE.Float32BufferAttribute(strakeVerts, 3));
  rubStrakeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(strakeUvs, 2));
  rubStrakeGeo.setIndex(strakeIndices);
  rubStrakeGeo.computeVertexNormals();

  return { tubeGeo, rubStrakeGeo };
}

/**
 * Builds the watertight rigid deep-V fiberglass RIB lower hull under the inflatable tubes.
 */
function createZodiacDeepVHullGeometry(): THREE.BufferGeometry {
  const lenSegs = 28;
  const profSegs = 12;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= lenSegs; i++) {
    const uL = i / lenSegs; // 0 = stern flush with transom (-1.79) -> 1 = bow (+2.14)
    const z = THREE.MathUtils.lerp(-1.79, 2.14, uL);

    // Taper beam cleanly forward of z = 0.65 to tuck neatly under the curved bow pontoon
    const bowT = Math.max(0, (uL - 0.62) / 0.38);
    const halfW = 0.78 * Math.pow(Math.max(0.01, 1.0 - bowT * bowT), 0.56);

    // Deep-V keel rises gracefully into the bow entry
    const keelY = -0.26 + Math.pow(bowT, 1.75) * 0.44;
    const chineY = 0.04 + Math.pow(bowT, 1.65) * 0.26;

    for (let j = 0; j <= profSegs; j++) {
      const uP = j / profSegs; // 0 = port chine -> 0.5 = keel -> 1 = starboard chine
      const s = uP * 2 - 1; // -1..+1
      const absS = Math.abs(s);
      const x = s * halfW;
      // Crisp V-deadrise with subtle lifting strake inflection
      const y = THREE.MathUtils.lerp(keelY, chineY, Math.pow(absS, 0.88));
      verts.push(x, y, z);
      uvs.push(uL * 2, uP);
    }
  }

  const stride = profSegs + 1;
  for (let i = 0; i < lenSegs; i++) {
    for (let j = 0; j < profSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      // Downward-facing exterior winding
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
 * Museum-grade procedural 4.8m Zodiac Inflatable RIB ("ZODIAC MARK III")
 * with composite Hypalon sponsons, deep-V fiberglass hull, ribbed aluminum cockpit,
 * helm console, braided grab lines, and articulating 40 HP outboard motor with spinning propeller.
 * Bow faces +Z (local forward = (0, 0, 1)).
 */
export class ZodiacBoatModel {
  public readonly group: THREE.Group;
  public readonly details: VesselDetails;

  private motorPivot: THREE.Group;
  private propellerPivot: THREE.Group;
  private steeringWheelPivot: THREE.Group;
  private throttleLeverPivot: THREE.Group;
  private sternNavLightMat: THREE.MeshStandardMaterial;

  private textures: THREE.Texture[] = [];

  constructor(maxAnisotropy = 8) {
    this.group = new THREE.Group();
    this.group.name = 'ZodiacRIB';

    const tubeTex = createHypalonTubeTextures(maxAnisotropy);
    const floorTex = createDeckFloorTextures(maxAnisotropy);
    this.textures.push(tubeTex.map, tubeTex.bumpMap, floorTex.map, floorTex.bumpMap);

    // Calibrated PBR Materials (distinct roughness & metalness contrast across adjacent assemblies)
    const hypalonMat = new THREE.MeshStandardMaterial({
      map: tubeTex.map,
      bumpMap: tubeTex.bumpMap,
      bumpScale: 0.008,
      roughness: 0.68,
      metalness: 0.04,
    });
    const darkRubberMat = new THREE.MeshStandardMaterial({
      color: 0x161a1f,
      roughness: 0.84,
      metalness: 0.04,
    });
    const accentStripeMat = new THREE.MeshStandardMaterial({
      color: 0xd96b38,
      roughness: 0.42,
      metalness: 0.08,
    });
    const fiberglassHullMat = new THREE.MeshStandardMaterial({
      color: 0xe3e9ef,
      roughness: 0.22,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const aluminumDeckMat = new THREE.MeshStandardMaterial({
      map: floorTex.map,
      bumpMap: floorTex.bumpMap,
      bumpScale: 0.012,
      roughness: 0.56,
      metalness: 0.52,
    });
    const transomMat = new THREE.MeshStandardMaterial({
      color: 0x26303a,
      roughness: 0.48,
      metalness: 0.14,
    });
    const stainlessMat = new THREE.MeshStandardMaterial({
      color: 0xdbe3ec,
      roughness: 0.18,
      metalness: 0.94,
    });
    const cushionMat = new THREE.MeshStandardMaterial({
      color: 0x232a32,
      roughness: 0.78,
      metalness: 0.03,
    });
    const dryBagMat = new THREE.MeshStandardMaterial({
      color: 0x2d4a5e,
      roughness: 0.74,
      metalness: 0.05,
    });
    const ropeMat = new THREE.MeshStandardMaterial({
      color: 0xd2cbbd,
      roughness: 0.92,
      metalness: 0.0,
    });
    const motorCowlingMat = new THREE.MeshStandardMaterial({
      color: 0x1a2028,
      roughness: 0.20,
      metalness: 0.45,
    });
    const motorSilverMat = new THREE.MeshStandardMaterial({
      color: 0x8f9ba8,
      roughness: 0.28,
      metalness: 0.82,
    });
    const windscreenMat = new THREE.MeshPhysicalMaterial({
      color: 0x122230,
      roughness: 0.08,
      metalness: 0.12,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.sternNavLightMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffd28a,
      emissiveIntensity: 0.65,
      roughness: 0.14,
      metalness: 0.08,
    });

    // 1. Continuous U-shaped Hypalon Inflatable Pontoons + Heavy Rubber Rub-Strake
    const { tubeGeo, rubStrakeGeo } = createZodiacPontoonGeometries();
    const tubeMesh = new THREE.Mesh(tubeGeo, hypalonMat);
    tubeMesh.castShadow = true;
    tubeMesh.receiveShadow = true;
    this.group.add(tubeMesh);

    const strakeMesh = new THREE.Mesh(rubStrakeGeo, darkRubberMat);
    strakeMesh.castShadow = true;
    this.group.add(strakeMesh);

    // 2. Sculpted Tapered Rubber Stern End-Cones on Port & Starboard Sponsons
    for (const side of [-1, 1]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.282, 0.58, 20), darkRubberMat);
      cone.rotation.x = -Math.PI * 0.5;
      cone.position.set(side * 0.835, 0.22, -2.31);
      cone.castShadow = true;
      this.group.add(cone);

      // Small rounded tip cap on end-cone
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), darkRubberMat);
      tip.position.set(side * 0.835, 0.22, -2.58);
      this.group.add(tip);
    }

    // 3. Watertight Deep-V Fiberglass Lower Hull
    const hullGeo = createZodiacDeepVHullGeometry();
    const hullMesh = new THREE.Mesh(hullGeo, fiberglassHullMat);
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    this.group.add(hullMesh);

    // 4. Recessed Ribbed Aluminum Anti-Slip Cockpit Deck Floorboards (sealed flush into pontoon tubes & bow apex)
    const floorShape = new THREE.Shape();
    floorShape.moveTo(0, 2.14);
    floorShape.quadraticCurveTo(0.80, 1.66, 0.80, 0.66);
    floorShape.lineTo(0.78, -1.78);
    floorShape.lineTo(-0.78, -1.78);
    floorShape.lineTo(-0.80, 0.66);
    floorShape.quadraticCurveTo(-0.80, 1.66, 0, 2.14);

    const floorGeo = new THREE.ExtrudeGeometry(floorShape, {
      depth: 0.06,
      bevelEnabled: false,
    });
    floorGeo.rotateX(Math.PI / 2);
    const floorMesh = new THREE.Mesh(floorGeo, aluminumDeckMat);
    floorMesh.position.y = 0.095;
    floorMesh.receiveShadow = true;
    this.group.add(floorMesh);

    // 5. Sculpted Deep-V Marine Composite Transom Board & Aluminum Motor Clamp Plate
    const transomShape = new THREE.Shape();
    transomShape.moveTo(-0.74, 0.45);
    transomShape.lineTo(0.74, 0.45);
    transomShape.lineTo(0.76, 0.04);
    transomShape.lineTo(0, -0.26);
    transomShape.lineTo(-0.76, 0.04);
    transomShape.closePath();

    const transomGeo = new THREE.ExtrudeGeometry(transomShape, {
      depth: 0.09,
      bevelEnabled: false,
    });
    transomGeo.translate(0, 0, -0.045);
    const transom = new THREE.Mesh(transomGeo, transomMat);
    transom.position.set(0, 0, -1.79);
    transom.rotation.x = 0.08; // Authentic slight outward transom rake while sealing flush to hull
    transom.castShadow = true;
    transom.receiveShadow = true;
    this.group.add(transom);

    const clampPad = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.115), aluminumDeckMat);
    clampPad.position.set(0, 0.34, -1.81);
    clampPad.rotation.x = 0.08;
    this.group.add(clampPad);

    // 6. Molded Rubber Grab-Line D-Ring Patches + Braided Safety Grab-Lines along Both Tubes
    const patchZs = [-1.45, -0.58, 0.28, 1.12];
    const tmpP = new THREE.Vector3();
    for (const side of [-1, 1]) {
      const ropePts: THREE.Vector3[] = [];
      for (let i = 0; i < patchZs.length; i++) {
        const pz = patchZs[i];
        const px = side * (pz > 0.72 ? 0.78 : 0.85);
        const py = pz > 0.72 ? 0.55 : 0.525;

        const patch = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.062, 0.022, 12), darkRubberMat);
        patch.position.set(px, py, pz);
        this.group.add(patch);

        const dRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 8, 12), stainlessMat);
        dRing.rotation.y = Math.PI / 2;
        dRing.position.set(px, py + 0.024, pz);
        this.group.add(dRing);

        ropePts.push(new THREE.Vector3(px, py + 0.028, pz));
        if (i < patchZs.length - 1) {
          const midZ = (pz + patchZs[i + 1]) * 0.5;
          ropePts.push(new THREE.Vector3(px + side * 0.04, py - 0.015, midZ));
        }
      }
      const ropeCurve = new THREE.CatmullRomCurve3(ropePts);
      const ropeMesh = new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 32, 0.012, 6, false), ropeMat);
      this.group.add(ropeMesh);
    }

    // 7. Five Recessed Halkey-Roberts Air Inflation Valves on Inner Tube Tops
    const valveTs = [0.16, 0.34, 0.5, 0.66, 0.84];
    for (const vt of valveTs) {
      evalPontoonCenter(vt, tmpP);
      const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.024, 12), darkRubberMat);
      valve.position.set(tmpP.x * 0.82, tmpP.y + 0.25, tmpP.z);
      this.group.add(valve);
    }

    // 8. Bow Molded Anchor Pad, Grab Handle & Stainless Mooring Eye
    const bowPad = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.055, 0.26), darkRubberMat);
    bowPad.position.set(0, 0.69, 2.26);
    bowPad.rotation.x = -0.18;
    this.group.add(bowPad);

    const bowRing = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.012, 10, 16), stainlessMat);
    bowRing.position.set(0, 0.50, 2.52);
    this.group.add(bowRing);

    // 9. Bow Dry-Storage Bag & Forward Upholstered Bench Seat
    const dryBag = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.26, 0.54), dryBagMat);
    dryBag.position.set(0, 0.21, 1.32);
    dryBag.castShadow = true;
    this.group.add(dryBag);

    for (const sx of [-0.26, 0.26]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.275, 0.56), darkRubberMat);
      strap.position.set(sx, 0.21, 1.32);
      this.group.add(strap);
    }

    const fwdBench = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.075, 0.32), transomMat);
    fwdBench.position.set(0, 0.42, 0.58);
    fwdBench.castShadow = true;
    fwdBench.receiveShadow = true;
    this.group.add(fwdBench);

    const fwdCushion = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 0.29), cushionMat);
    fwdCushion.position.set(0, 0.48, 0.58);
    this.group.add(fwdCushion);

    // 10. Sculpted Helm Console, Stainless Grab Arch, Windscreen, Wheel & Throttle Lever
    const consoleBase = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.68, 0.50), fiberglassHullMat);
    consoleBase.position.set(0.14, 0.41, -0.34);
    consoleBase.castShadow = true;
    consoleBase.receiveShadow = true;
    this.group.add(consoleBase);

    const dashPanel = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.28, 0.16), darkRubberMat);
    dashPanel.position.set(0.14, 0.72, -0.44);
    dashPanel.rotation.x = -0.35;
    this.group.add(dashPanel);

    const windscreen = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.32, 0.025), windscreenMat);
    windscreen.position.set(0.14, 0.94, -0.22);
    windscreen.rotation.x = -0.34;
    this.group.add(windscreen);

    // Stainless steel console grab bar framing the windscreen
    const grabCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.17, 0.68, -0.18),
      new THREE.Vector3(-0.17, 1.12, -0.24),
      new THREE.Vector3(0.45, 1.12, -0.24),
      new THREE.Vector3(0.45, 0.68, -0.18),
    ]);
    const grabRail = new THREE.Mesh(new THREE.TubeGeometry(grabCurve, 24, 0.015, 8, false), stainlessMat);
    this.group.add(grabRail);

    // Rotating Stainless Steering Wheel (turns smoothly with rudder!)
    this.steeringWheelPivot = new THREE.Group();
    this.steeringWheelPivot.position.set(0.08, 0.72, -0.58);
    this.steeringWheelPivot.rotation.x = -0.32;
    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.016, 10, 24), darkRubberMat);
    this.steeringWheelPivot.add(wheelRim);
    const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 12), stainlessMat);
    wheelHub.rotation.x = Math.PI / 2;
    this.steeringWheelPivot.add(wheelHub);
    for (let sp = 0; sp < 3; sp++) {
      const a = (sp / 3) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.16, 8), stainlessMat);
      spoke.position.set(Math.sin(a) * 0.08, Math.cos(a) * 0.08, 0);
      spoke.rotation.z = -a;
      this.steeringWheelPivot.add(spoke);
    }
    this.group.add(this.steeringWheelPivot);

    // Side-Mount Chrome Throttle Lever (pitches forward/back with throttle!)
    this.throttleLeverPivot = new THREE.Group();
    this.throttleLeverPivot.position.set(0.46, 0.70, -0.45);
    const leverShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.012, 0.22, 8), stainlessMat);
    leverShaft.position.y = 0.10;
    this.throttleLeverPivot.add(leverShaft);
    const leverKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.09, 10), darkRubberMat);
    leverKnob.rotation.z = Math.PI / 2;
    leverKnob.position.set(0.03, 0.21, 0);
    this.throttleLeverPivot.add(leverKnob);
    this.group.add(this.throttleLeverPivot);

    // Aft Upholstered Helm Bench + Backrest Rail
    const helmSeatBox = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.36, 0.42), fiberglassHullMat);
    helmSeatBox.position.set(0, 0.26, -1.16);
    helmSeatBox.castShadow = true;
    this.group.add(helmSeatBox);

    const helmCushion = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.09, 0.44), cushionMat);
    helmCushion.position.set(0, 0.48, -1.16);
    this.group.add(helmCushion);

    const backrestCushion = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.14, 0.09), cushionMat);
    backrestCushion.position.set(0, 0.78, -1.38);
    this.group.add(backrestCushion);

    for (const bx of [-0.42, 0.42]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.36, 8), stainlessMat);
      post.position.set(bx, 0.62, -1.36);
      this.group.add(post);
    }

    // 11. Articulating 40 HP Long-Shaft Outboard Motor (lower unit & propeller submerged below waterline)
    this.motorPivot = new THREE.Group();
    this.motorPivot.position.set(0, 0.44, -1.89);

    // Transom clamp & tilt swivel bracket
    const clampBracket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.18), darkRubberMat);
    clampBracket.position.set(0, -0.06, 0.06);
    this.motorPivot.add(clampBracket);

    // Sculpted aerodynamic outboard powerhead cowling
    const cowlShape = new THREE.Shape();
    cowlShape.moveTo(-0.22, -0.18);
    cowlShape.lineTo(0.24, -0.18);
    cowlShape.quadraticCurveTo(0.30, 0.05, 0.22, 0.26);
    cowlShape.quadraticCurveTo(0.02, 0.34, -0.24, 0.24);
    cowlShape.quadraticCurveTo(-0.30, 0.02, -0.22, -0.18);

    const cowlGeo = new THREE.ExtrudeGeometry(cowlShape, {
      depth: 0.30,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 3,
    });
    cowlGeo.rotateY(Math.PI / 2);
    cowlGeo.center();
    const cowling = new THREE.Mesh(cowlGeo, motorCowlingMat);
    cowling.position.set(0, 0.20, -0.10);
    cowling.castShadow = true;
    this.motorPivot.add(cowling);

    // Warm accent marine stripe & silver trim bands on cowling sides
    for (const side of [-1, 1]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.045, 0.42), accentStripeMat);
      trim.position.set(side * 0.195, 0.21, -0.10);
      this.motorPivot.add(trim);
    }

    // Long-shaft midsection exhaust housing leg entering the water
    const midLeg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.78, 0.22), motorCowlingMat);
    midLeg.position.set(0, -0.39, -0.08);
    this.motorPivot.add(midLeg);

    // Anti-ventilation cavitation plate (submerged cleanly below deep-V keel)
    const cavPlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.30), motorSilverMat);
    cavPlate.position.set(0, -0.76, -0.11);
    this.motorPivot.add(cavPlate);

    // Streamlined gearcase torpedo & protective skeg fin (fully submerged)
    const torpedo = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.042, 0.34, 14), motorSilverMat);
    torpedo.rotation.x = Math.PI / 2;
    torpedo.position.set(0, -0.89, -0.11);
    this.motorPivot.add(torpedo);

    const skeg = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.20, 0.18), motorSilverMat);
    skeg.position.set(0, -1.02, -0.10);
    this.motorPivot.add(skeg);

    // 3-Blade Spinning Stainless Steel Propeller (submerged in water flow)
    this.propellerPivot = new THREE.Group();
    this.propellerPivot.position.set(0, -0.89, -0.30);
    const propHub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.028, 0.10, 12), stainlessMat);
    propHub.rotation.x = Math.PI / 2;
    this.propellerPivot.add(propHub);

    for (let b = 0; b < 3; b++) {
      const ang = (b / 3) * Math.PI * 2;
      const bladeWrap = new THREE.Group();
      bladeWrap.rotation.z = ang;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.125, 0.012), stainlessMat);
      blade.position.y = 0.075;
      blade.rotation.y = 0.48; // Hydrodynamic pitch angle
      bladeWrap.add(blade);
      this.propellerPivot.add(bladeWrap);
    }
    this.motorPivot.add(this.propellerPivot);
    this.group.add(this.motorPivot);

    // 12. All-Round White Stern Navigation Pole Light
    const lightPole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.82, 8), stainlessMat);
    lightPole.position.set(-0.56, 0.72, -1.72);
    this.group.add(lightPole);

    const lightLens = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.065, 12), this.sternNavLightMat);
    lightLens.position.set(-0.56, 1.15, -1.72);
    this.group.add(lightLens);
    this.details = new VesselDetails('zodiac', this.group, dashPanel);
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

    // Smooth outboard motor steering articulation (pivots opposite rudder for authentic stern thrust vectoring)
    const targetMotorYaw = THREE.MathUtils.clamp(-rudder * 0.44, -0.48, 0.48);
    this.motorPivot.rotation.y = THREE.MathUtils.damp(
      this.motorPivot.rotation.y,
      targetMotorYaw,
      8.5,
      clampedDt
    );

    // Steering wheel rotates smoothly with helm input
    const targetWheelRot = -rudder * 1.45;
    this.steeringWheelPivot.rotation.z = THREE.MathUtils.damp(
      this.steeringWheelPivot.rotation.z,
      targetWheelRot,
      9.0,
      clampedDt
    );

    // Throttle lever pitches forward/astern cleanly
    const targetLeverPitch = throttle * 0.65;
    this.throttleLeverPivot.rotation.x = THREE.MathUtils.damp(
      this.throttleLeverPivot.rotation.x,
      targetLeverPitch,
      8.0,
      clampedDt
    );

    // Spin 3-blade propeller smoothly proportional to throttle & headway speed
    const rpmSpeed = Math.abs(throttle) * 28.0 + Math.abs(forwardSpeedMs) * 2.2 + 1.8;
    const spinDir = throttle < -0.05 ? -1 : 1;
    this.propellerPivot.rotation.z += clampedDt * rpmSpeed * spinDir;

    // Auto-brighten warm stern navigation light at sunset & night
    const nightGlow = THREE.MathUtils.smoothstep(sunElevationDeg, 14, -4);
    this.sternNavLightMat.emissiveIntensity = THREE.MathUtils.lerp(0.35, 2.4, nightGlow);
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
