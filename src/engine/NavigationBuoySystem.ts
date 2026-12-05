import * as THREE from 'three';

export type BuoyKind = 'port' | 'starboard' | 'safe-water' | 'special';

export interface NavigationBuoyRecord {
  id: string;
  label: string;
  kind: BuoyKind;
  x: number;
  z: number;
  /** Flashing light period in seconds */
  flashPeriod: number;
  /** Phase offset in seconds so buoys do not blink in robotic unison */
  flashOffset: number;
  /** Number of flashes per period (1 = Fl, 2 = Fl(2)) */
  flashCount: 1 | 2;
  /** Subtle scale variation (0.92 - 1.08) */
  scale: number;
}

export type WaterHeightQueryFn = (x: number, z: number, time?: number) => number;
export type WaterNormalQueryFn = (
  x: number,
  z: number,
  time?: number,
  out?: THREE.Vector3
) => THREE.Vector3;

interface BuoyRuntime {
  record: NavigationBuoyRecord;
  root: THREE.Group;
  lanternMat: THREE.MeshStandardMaterial;
  haloSprite: THREE.Sprite;
  haloMat: THREE.SpriteMaterial;
  beaconColor: THREE.Color;
  // Smoothed physical buoyancy state
  currentY: number;
  velY: number;
  currentQuat: THREE.Quaternion;
  baseYaw: number;
  initialized: boolean;
}

const STORAGE_VISIBLE_KEY = 'ocean_nav_buoys_visible_v1';
const STORAGE_LAYOUT_KEY = 'ocean_nav_buoys_layout_v1';

// Module-scope scratch math helpers (zero per-frame GC allocations)
const _worldUp = new THREE.Vector3(0, 1, 0);
const _sampledNormal = new THREE.Vector3(0, 1, 0);
const _blendedNormal = new THREE.Vector3(0, 1, 0);
const _tiltQuat = new THREE.Quaternion();
const _yawQuat = new THREE.Quaternion();
const _targetQuat = new THREE.Quaternion();

/**
 * Default persistent coastal sea-lane channel aligned gently with the Zodiac's
 * golden-hour heading (244 deg, WSW) so moored port/starboard & fairway buoys
 * greet the user naturally without obstructing the starting boat.
 */
const DEFAULT_BUOY_RECORDS: NavigationBuoyRecord[] = [
  // Pair 1 — Inner fairway entrance (~42 m ahead on port & starboard flanks)
  {
    id: 'buoy-p1',
    label: '2',
    kind: 'port',
    x: -31,
    z: -33,
    flashPeriod: 3.2,
    flashOffset: 0.0,
    flashCount: 1,
    scale: 1.0,
  },
  {
    id: 'buoy-s1',
    label: '1',
    kind: 'starboard',
    x: -44,
    z: -5,
    flashPeriod: 3.2,
    flashOffset: 1.1,
    flashCount: 1,
    scale: 1.02,
  },
  // Pair 2 — Mid-channel gate (~105 m ahead)
  {
    id: 'buoy-p2',
    label: '4',
    kind: 'port',
    x: -88,
    z: -62,
    flashPeriod: 4.0,
    flashOffset: 0.6,
    flashCount: 2,
    scale: 0.98,
  },
  {
    id: 'buoy-s2',
    label: '3',
    kind: 'starboard',
    x: -102,
    z: -30,
    flashPeriod: 4.0,
    flashOffset: 2.0,
    flashCount: 2,
    scale: 1.04,
  },
  // Pair 3 — Outer channel markers (~185 m ahead)
  {
    id: 'buoy-p3',
    label: '6',
    kind: 'port',
    x: -158,
    z: -98,
    flashPeriod: 3.5,
    flashOffset: 1.4,
    flashCount: 1,
    scale: 1.01,
  },
  {
    id: 'buoy-s3',
    label: '5',
    kind: 'starboard',
    x: -174,
    z: -64,
    flashPeriod: 3.5,
    flashOffset: 2.6,
    flashCount: 1,
    scale: 0.97,
  },
  // Fairway Safe-Water Center Mark further offshore
  {
    id: 'buoy-sw1',
    label: 'A',
    kind: 'safe-water',
    x: -248,
    z: -116,
    flashPeriod: 5.0,
    flashOffset: 0.3,
    flashCount: 1,
    scale: 1.08,
  },
  // Special Oceanographic Weather Marker off starboard quarter
  {
    id: 'buoy-sp1',
    label: 'W',
    kind: 'special',
    x: 26,
    z: -48,
    flashPeriod: 4.6,
    flashOffset: 1.9,
    flashCount: 2,
    scale: 0.96,
  },
];

function createSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates weathered marine-enamel steel hull CanvasTexture & matching bump map
 * with subtle waterline salt/algae staining, weld rivets, and crisp stenciled buoy ID.
 */
function createBuoyHullTextures(
  kind: BuoyKind,
  label: string,
  maxAnisotropy: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const rand = createSeededRand(label.charCodeAt(0) * 9187 + kind.length * 131);

  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 256;
  b.height = 256;
  const bCtx = b.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  // Base marine paint color
  if (kind === 'safe-water') {
    // Classic IALA vertical red & white stripes
    const stripes = 8;
    const sw = 512 / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#b63128' : '#e5e9ee';
      ctx.fillRect(i * sw, 0, sw + 1, 512);
    }
  } else {
    const baseHex =
      kind === 'port'
        ? '#b83228'
        : kind === 'starboard'
          ? '#1e6e48'
          : '#d19822';
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);
  }

  // Subtle horizontal retro-reflective white safety band near upper collar
  ctx.fillStyle = 'rgba(238, 243, 248, 0.88)';
  ctx.fillRect(0, 128, 512, 26);

  // Darkened waterline anti-fouling & marine salt/barnacle band at bottom
  const waterGrad = ctx.createLinearGradient(0, 340, 0, 512);
  waterGrad.addColorStop(0.0, 'rgba(22, 34, 28, 0.0)');
  waterGrad.addColorStop(0.35, 'rgba(28, 42, 34, 0.42)');
  waterGrad.addColorStop(0.75, 'rgba(20, 28, 24, 0.78)');
  waterGrad.addColorStop(1.0, 'rgba(14, 18, 20, 0.92)');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, 340, 512, 172);

  // Subtle salt-spray speckles, paint micro-wear & vertical rain streaks
  for (let i = 0; i < 1600; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const isSalt = rand() > 0.55;
    ctx.fillStyle = isSalt
      ? `rgba(232, 238, 244, ${(0.03 + rand() * 0.07).toFixed(3)})`
      : `rgba(24, 28, 32, ${(0.04 + rand() * 0.08).toFixed(3)})`;
    ctx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 5);

    const bv = Math.round(112 + rand() * 32);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x * 0.5, y * 0.5, 2, 2);
  }

  // Steel plate horizontal weld seams & rivets
  for (const seamY of [118, 336]) {
    ctx.fillStyle = 'rgba(12, 16, 20, 0.35)';
    ctx.fillRect(0, seamY, 512, 4);
    bCtx.fillStyle = '#c4c4c4';
    bCtx.fillRect(0, seamY * 0.5, 256, 2);
  }

  // Stenciled buoy identifier repeated twice around hull circumference
  ctx.save();
  ctx.font = '800 84px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const textColor = kind === 'special' ? '#161b22' : '#f2f6fa';
  ctx.fillStyle = textColor;
  ctx.fillText(label, 128, 244);
  ctx.fillText(label, 384, 244);
  ctx.restore();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;
  map.wrapS = THREE.RepeatWrapping;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.anisotropy = maxAnisotropy;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

/**
 * Generates a soft radial additive glow sprite for nighttime & sunset beacon visibility.
 */
function createBeaconHaloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.65)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.16)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Evaluates an authentic maritime IALA flashing beacon light curve in [0, 1].
 */
function evalBeaconFlash(timeSec: number, period: number, offset: number, count: 1 | 2): number {
  const phase = (((timeSec + offset) % period) + period) % period;
  if (count === 1) {
    // Crisp 0.42 s flash with smooth incandescent/LED rise & decay
    if (phase < 0.44) {
      return Math.sin((phase / 0.44) * Math.PI);
    }
    return 0;
  }
  // Double flash Fl(2): two crisp 0.30 s pulses separated by 0.25 s
  if (phase < 0.30) {
    return Math.sin((phase / 0.30) * Math.PI);
  }
  if (phase >= 0.55 && phase < 0.85) {
    return Math.sin(((phase - 0.55) / 0.30) * Math.PI);
  }
  return 0;
}

function loadStoredVisibility(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_VISIBLE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // Ignore storage quota/privacy errors
  }
  return true;
}

function saveStoredVisibility(visible: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_VISIBLE_KEY, String(visible));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

function loadStoredRecords(): NavigationBuoyRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_LAYOUT_KEY);
    if (!raw) return DEFAULT_BUOY_RECORDS.map((r) => ({ ...r }));
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          typeof item.label === 'string' &&
          typeof item.x === 'number' &&
          typeof item.z === 'number'
      )
    ) {
      return parsed as NavigationBuoyRecord[];
    }
  } catch {
    // Ignore malformed storage
  }
  return DEFAULT_BUOY_RECORDS.map((r) => ({ ...r }));
}

function saveStoredRecords(records: NavigationBuoyRecord[]): void {
  try {
    window.localStorage.setItem(STORAGE_LAYOUT_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Persistent Procedural Navigation Buoy System.
 * Floats naturally on the live ocean surface by querying the ocean engine's
 * `getWaterHeight(x, z)` and `getWaterNormal(x, z)` with damped heave &
 * weighted keel-ballast surface-normal inclination.
 */
export class NavigationBuoySystem {
  public readonly group: THREE.Group;

  private buoys: BuoyRuntime[] = [];
  private visible: boolean;
  private sharedGeometries: THREE.BufferGeometry[] = [];
  private sharedMaterials: THREE.Material[] = [];
  private sharedTextures: THREE.Texture[] = [];

  constructor(scene: THREE.Scene, maxAnisotropy = 8) {
    this.group = new THREE.Group();
    this.group.name = 'NavigationBuoySystem';
    this.visible = loadStoredVisibility();
    this.group.visible = this.visible;
    scene.add(this.group);

    const records = loadStoredRecords();
    saveStoredRecords(records);

    // Shared geometries across all navigation buoys (clean low draw-call footprint)
    // 1. Sculpted steel floatation hull + submerged keel skirt via LatheGeometry
    const hullProfile = [
      new THREE.Vector2(0.0, -1.22), // Bottom ballast weight center
      new THREE.Vector2(0.28, -1.22), // Cast-iron counterweight bottom
      new THREE.Vector2(0.32, -0.78), // Submerged stabilizing tube
      new THREE.Vector2(0.36, -0.42), // Transition into main float drum
      new THREE.Vector2(0.92, -0.28), // Underwater drum lower chine
      new THREE.Vector2(0.98, 0.05), // Waterline widest cylindrical belly
      new THREE.Vector2(0.96, 0.56), // Upper freeboard cylinder
      new THREE.Vector2(0.84, 0.68), // Beveled top shoulder
      new THREE.Vector2(0.0, 0.72), // Deck plate center
    ];
    const hullGeo = new THREE.LatheGeometry(hullProfile, 24);
    const fenderGeo = new THREE.TorusGeometry(0.99, 0.068, 10, 28);
    fenderGeo.rotateX(Math.PI / 2);

    const strutGeo = new THREE.CylinderGeometry(0.032, 0.042, 2.25, 8);
    const ringGeo = new THREE.TorusGeometry(0.42, 0.024, 8, 20);
    ringGeo.rotateX(Math.PI / 2);
    const upperDeckGeo = new THREE.CylinderGeometry(0.44, 0.48, 0.08, 16);
    const solarPanelGeo = new THREE.BoxGeometry(0.46, 0.035, 0.34);
    const radarGeo = new THREE.OctahedronGeometry(0.24, 0);
    const lanternBaseGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.14, 14);
    const lanternLensGeo = new THREE.CylinderGeometry(0.11, 0.125, 0.24, 14);
    const lanternCapGeo = new THREE.ConeGeometry(0.135, 0.10, 14);

    // Distinct IALA topmarks
    const portCanGeo = new THREE.CylinderGeometry(0.20, 0.20, 0.36, 16);
    const stbdConeGeo = new THREE.ConeGeometry(0.23, 0.40, 16);
    const safeSphereGeo = new THREE.SphereGeometry(0.22, 16, 12);
    const specialArmGeo = new THREE.BoxGeometry(0.46, 0.08, 0.08);

    this.sharedGeometries.push(
      hullGeo,
      fenderGeo,
      strutGeo,
      ringGeo,
      upperDeckGeo,
      solarPanelGeo,
      radarGeo,
      lanternBaseGeo,
      lanternLensGeo,
      lanternCapGeo,
      portCanGeo,
      stbdConeGeo,
      safeSphereGeo,
      specialArmGeo
    );

    // Shared PBR secondary materials (contrasting roughness/metalness per Three.js skill)
    const rubberFenderMat = new THREE.MeshStandardMaterial({
      color: 0x161a1f,
      roughness: 0.88,
      metalness: 0.04,
    });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x26303a,
      roughness: 0.56,
      metalness: 0.42,
    });
    const radarSteelMat = new THREE.MeshStandardMaterial({
      color: 0xd9e2ec,
      roughness: 0.18,
      metalness: 0.92,
    });
    const solarMat = new THREE.MeshStandardMaterial({
      color: 0x13243a,
      roughness: 0.16,
      metalness: 0.48,
    });
    const redPaintMat = new THREE.MeshStandardMaterial({
      color: 0xb83228,
      roughness: 0.52,
      metalness: 0.22,
    });
    const greenPaintMat = new THREE.MeshStandardMaterial({
      color: 0x1e6e48,
      roughness: 0.52,
      metalness: 0.22,
    });
    const yellowPaintMat = new THREE.MeshStandardMaterial({
      color: 0xd19822,
      roughness: 0.48,
      metalness: 0.22,
    });
    const whitePaintMat = new THREE.MeshStandardMaterial({
      color: 0xe6ecf2,
      roughness: 0.46,
      metalness: 0.18,
    });

    const haloTex = createBeaconHaloTexture();
    this.sharedTextures.push(haloTex);

    this.sharedMaterials.push(
      rubberFenderMat,
      darkSteelMat,
      radarSteelMat,
      solarMat,
      redPaintMat,
      greenPaintMat,
      yellowPaintMat,
      whitePaintMat
    );

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      const root = new THREE.Group();
      root.name = `NavBuoy_${rec.id}`;
      root.position.set(rec.x, 0, rec.z);
      root.scale.setScalar(rec.scale);

      // Per-buoy stenciled weathered steel texture
      const hullTex = createBuoyHullTextures(rec.kind, rec.label, maxAnisotropy);
      this.sharedTextures.push(hullTex.map, hullTex.bumpMap);

      const hullMat = new THREE.MeshStandardMaterial({
        map: hullTex.map,
        bumpMap: hullTex.bumpMap,
        bumpScale: 0.015,
        roughness: 0.58,
        metalness: 0.26,
      });
      this.sharedMaterials.push(hullMat);

      const towerPaintMat =
        rec.kind === 'port'
          ? redPaintMat
          : rec.kind === 'starboard'
            ? greenPaintMat
            : rec.kind === 'safe-water'
              ? whitePaintMat
              : yellowPaintMat;

      // 1. Primary Floatation Drum & Submerged Ballast Keel
      const hullMesh = new THREE.Mesh(hullGeo, hullMat);
      hullMesh.castShadow = true;
      hullMesh.receiveShadow = true;
      root.add(hullMesh);

      // 2. Heavy Rubber Fendering Bumper Ring around freeboard shoulder
      const fenderMesh = new THREE.Mesh(fenderGeo, rubberFenderMat);
      fenderMesh.position.y = 0.46;
      fenderMesh.castShadow = true;
      root.add(fenderMesh);

      // 3. Four-Leg Tapered Steel Lattice Tower
      const strutRadiusBottom = 0.64;
      const strutRadiusTop = 0.34;
      const strutTilt = Math.atan2(strutRadiusBottom - strutRadiusTop, 2.15);
      for (let leg = 0; leg < 4; leg++) {
        const ang = (leg / 4) * Math.PI * 2 + Math.PI * 0.25;
        const midR = (strutRadiusBottom + strutRadiusTop) * 0.5;
        const strut = new THREE.Mesh(strutGeo, towerPaintMat);
        strut.position.set(Math.cos(ang) * midR, 1.72, Math.sin(ang) * midR);
        // Lean inward toward vertical tower axis
        strut.rotation.order = 'YXZ';
        strut.rotation.y = -ang + Math.PI * 0.5;
        strut.rotation.x = -strutTilt;
        strut.castShadow = true;
        root.add(strut);
      }

      // 4. Mid-Tower Structural Brace Ring & Upper Lantern Deck
      const midRing = new THREE.Mesh(ringGeo, darkSteelMat);
      midRing.position.y = 1.85;
      midRing.scale.setScalar(1.16);
      root.add(midRing);

      const upperDeck = new THREE.Mesh(upperDeckGeo, darkSteelMat);
      upperDeck.position.y = 2.80;
      upperDeck.castShadow = true;
      root.add(upperDeck);

      // 5. Metallic Octahedral Radar Reflector inside Lattice Tower
      const radarMesh = new THREE.Mesh(radarGeo, radarSteelMat);
      radarMesh.position.y = 2.24;
      root.add(radarMesh);

      // 6. Angled Photovoltaic Solar Charging Panel
      const solarMesh = new THREE.Mesh(solarPanelGeo, solarMat);
      solarMesh.position.set(0.36, 2.66, 0);
      solarMesh.rotation.z = -0.52;
      root.add(solarMesh);

      // 7. Distinct IALA Maritime Topmark
      if (rec.kind === 'port') {
        const can = new THREE.Mesh(portCanGeo, redPaintMat);
        can.position.y = 3.55;
        root.add(can);
      } else if (rec.kind === 'starboard') {
        const cone = new THREE.Mesh(stbdConeGeo, greenPaintMat);
        cone.position.y = 3.58;
        root.add(cone);
      } else if (rec.kind === 'safe-water') {
        const sphere = new THREE.Mesh(safeSphereGeo, redPaintMat);
        sphere.position.y = 3.55;
        root.add(sphere);
      } else {
        const crossGroup = new THREE.Group();
        crossGroup.position.y = 3.56;
        const armA = new THREE.Mesh(specialArmGeo, yellowPaintMat);
        armA.rotation.z = Math.PI * 0.25;
        const armB = new THREE.Mesh(specialArmGeo, yellowPaintMat);
        armB.rotation.z = -Math.PI * 0.25;
        crossGroup.add(armA, armB);
        root.add(crossGroup);
      }

      // 8. Flashing Optical Fresnel Beacon Lantern + Additive Night Halo
      const beaconHex =
        rec.kind === 'port'
          ? 0xff3b30
          : rec.kind === 'starboard'
            ? 0x26e878
            : rec.kind === 'safe-water'
              ? 0xf7fbff
              : 0xffc633;
      const beaconColor = new THREE.Color(beaconHex);

      const lanternBase = new THREE.Mesh(lanternBaseGeo, darkSteelMat);
      lanternBase.position.y = 2.91;
      root.add(lanternBase);

      const lanternMat = new THREE.MeshStandardMaterial({
        color: beaconHex,
        emissive: beaconHex,
        emissiveIntensity: 0.25,
        roughness: 0.14,
        metalness: 0.08,
      });
      this.sharedMaterials.push(lanternMat);

      const lanternLens = new THREE.Mesh(lanternLensGeo, lanternMat);
      lanternLens.position.y = 3.10;
      root.add(lanternLens);

      const lanternCap = new THREE.Mesh(lanternCapGeo, darkSteelMat);
      lanternCap.position.y = 3.27;
      root.add(lanternCap);

      const haloMat = new THREE.SpriteMaterial({
        map: haloTex,
        color: beaconColor,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.sharedMaterials.push(haloMat);

      const haloSprite = new THREE.Sprite(haloMat);
      haloSprite.position.y = 3.10;
      haloSprite.scale.set(1.4, 1.4, 1.0);
      root.add(haloSprite);

      this.group.add(root);

      this.buoys.push({
        record: rec,
        root,
        lanternMat,
        haloSprite,
        haloMat,
        beaconColor,
        currentY: 0,
        velY: 0,
        currentQuat: new THREE.Quaternion(),
        baseYaw: (i * 1.17) % (Math.PI * 2),
        initialized: false,
      });
    }
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public getBuoyCount(): number {
    return this.buoys.length;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.group.visible = visible;
    saveStoredVisibility(visible);
  }

  /**
   * Returns the closest moored navigation buoy's label, compass bearing (0..360 deg),
   * and horizontal distance from the given world coordinates.
   */
  public getNearestBuoyInfo(
    fromX: number,
    fromZ: number
  ): { label: string; bearingDeg: number; distanceMeters: number } | null {
    if (!this.visible || this.buoys.length === 0) return null;
    let bestIdx = -1;
    let bestDistSq = Infinity;
    for (let i = 0; i < this.buoys.length; i++) {
      const rec = this.buoys[i].record;
      const dx = rec.x - fromX;
      const dz = rec.z - fromZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;
    const rec = this.buoys[bestIdx].record;
    const dx = rec.x - fromX;
    const dz = rec.z - fromZ;
    const bearingDeg = ((THREE.MathUtils.radToDeg(Math.atan2(dx, dz)) % 360) + 360) % 360;
    return {
      label: rec.label,
      bearingDeg,
      distanceMeters: Math.sqrt(bestDistSq),
    };
  }

  /**
   * Updates every moored navigation buoy using the OceanEngine's
   * `getWaterHeight(x, z)` and `getWaterNormal(x, z)` methods with smooth
   * spring-damped heave and counterweight-stabilized surface normal alignment.
   */
  public update(
    dt: number,
    simTime: number,
    sunElevationDeg: number,
    getWaterHeight: WaterHeightQueryFn,
    getWaterNormal: WaterNormalQueryFn
  ): void {
    if (!this.visible) return;

    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    // Night & golden-hour visibility boost for optical beacon lanterns
    const duskGlow = THREE.MathUtils.smoothstep(sunElevationDeg, 16, -4);

    for (let i = 0; i < this.buoys.length; i++) {
      const b = this.buoys[i];
      const rec = b.record;

      // Subtle moored anchor-chain surge sway around fixed persistent world coordinates
      const swayX = Math.sin(simTime * 0.42 + rec.flashOffset * 2.1) * 0.22;
      const swayZ = Math.cos(simTime * 0.36 + rec.flashOffset * 1.7) * 0.22;
      const wx = rec.x + swayX;
      const wz = rec.z + swayZ;

      // Query ocean engine's live wave elevation and surface normal
      const waveH = getWaterHeight(wx, wz);
      const normal = getWaterNormal(wx, wz, undefined, _sampledNormal);

      // Buoy rests with waterline slightly above the float drum belly (y = 0.05)
      const targetY = waveH - 0.06;

      // Weighted blend between vertical keel pendulum restoring axis and wave slope normal
      // (a heavy bottom-weighted buoy tracks ~68% of wave slope smoothly without capsizing)
      _blendedNormal.set(normal.x * 0.68, Math.max(0.42, normal.y), normal.z * 0.68).normalize();
      _tiltQuat.setFromUnitVectors(_worldUp, _blendedNormal);

      // Gentle moored yaw oscillation
      const slowYaw = b.baseYaw + Math.sin(simTime * 0.22 + rec.flashOffset) * 0.14;
      _yawQuat.setFromAxisAngle(_worldUp, slowYaw);
      _targetQuat.multiplyQuaternions(_tiltQuat, _yawQuat);

      if (!b.initialized) {
        b.currentY = targetY;
        b.velY = 0;
        b.currentQuat.copy(_targetQuat);
        b.initialized = true;
      } else {
        // Spring-damped vertical heave (buoy mass + waterplane stiffness & hydrodynamic damping)
        const heaveStiffness = 18.0;
        const heaveDamping = 5.4;
        const accelY = (targetY - b.currentY) * heaveStiffness - b.velY * heaveDamping;
        b.velY += accelY * clampedDt;
        b.currentY += b.velY * clampedDt;

        // Smooth inertial angular alignment toward wave surface normal
        const slerpAlpha = 1.0 - Math.exp(-4.6 * clampedDt);
        b.currentQuat.slerp(_targetQuat, slerpAlpha);
      }

      b.root.position.set(wx, b.currentY, wz);
      b.root.quaternion.copy(b.currentQuat);

      // Animate authentic maritime IALA flashing beacon light
      const flash = evalBeaconFlash(simTime, rec.flashPeriod, rec.flashOffset, rec.flashCount);
      const dayIntensity = 0.28 + flash * 2.4;
      const nightIntensity = 0.45 + flash * 7.5;
      b.lanternMat.emissiveIntensity = THREE.MathUtils.lerp(dayIntensity, nightIntensity, duskGlow);

      const haloAlpha = flash * THREE.MathUtils.lerp(0.24, 0.88, duskGlow);
      b.haloMat.opacity = haloAlpha;
      const haloSize = 1.15 + flash * THREE.MathUtils.lerp(0.75, 2.2, duskGlow);
      b.haloSprite.scale.set(haloSize, haloSize, 1.0);
    }
  }

  public dispose(): void {
    this.sharedGeometries.forEach((g) => g.dispose());
    this.sharedMaterials.forEach((m) => m.dispose());
    this.sharedTextures.forEach((t) => t.dispose());
    this.buoys = [];
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
