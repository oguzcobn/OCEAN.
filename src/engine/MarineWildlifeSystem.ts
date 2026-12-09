import * as THREE from 'three';
import { DolphinFluidImpulse } from './WakeTurbulenceField';

export type WildlifeWaterHeightFn = (x: number, z: number, time?: number) => number;
export type WildlifeWaterNormalFn = (
  x: number,
  z: number,
  time?: number,
  out?: THREE.Vector3
) => THREE.Vector3;
export type WildlifeSplashCallback = (x: number, y: number, z: number, intensity: number) => void;

export type DolphinWaterEventKind =
  | 'nose_emerge'
  | 'plunge_entry'
  | 'tail_exit'
  | 'tail_slap'
  | 'surface_skim'
  | 'air_drip'
  | 'subsurface_bubble';

export interface DolphinWaterEvent {
  kind: DolphinWaterEventKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  intensity: number;
}

export type WildlifeWaterEventCallback = (event: DolphinWaterEvent) => void;

const DOLPHIN_RIPPLE_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aCenter;    // world xyz (y tracked live on wave heightmap)
  attribute vec3 aSurfNorm;  // live wave surface normal
  attribute vec4 aParams;    // x = spawnTime, y = life, z = startRadius, w = endRadius
  attribute vec4 aStyle;     // x = intensity, y = kind (0=breach/plunge, 1=tail slap, 2=foam boil), z = seed, w = yaw

  uniform float uTime;

  varying vec2 vLocalUv;
  varying float vAgeNorm;
  varying float vIntensity;
  varying float vKind;
  varying float vSeed;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    float spawnTime = aParams.x;
    float life = max(0.05, aParams.y);
    float age = uTime - spawnTime;

    if (age < 0.0 || age >= life || aStyle.x <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vLocalUv = uv;
      vAgeNorm = 1.0;
      vIntensity = 0.0;
      vKind = 0.0;
      vSeed = 0.0;
      vWorldPos = vec3(0.0);
      vNormal = vec3(0.0, 1.0, 0.0);
      return;
    }

    float t = age / life;
    // Fast initial radial expansion that decelerates physically like a gravity-capillary ring wave
    float expandCurve = pow(t, 0.62);
    float radius = mix(aParams.z, aParams.w, expandCurve);

    // Orthonormal tangent basis aligned to the live FFT wave normal
    vec3 N = normalize(aSurfNorm);
    vec3 refAxis = abs(N.y) < 0.98 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(refAxis, N));
    vec3 B = normalize(cross(N, T));

    float c = cos(aStyle.w);
    float s = sin(aStyle.w);
    vec2 rotPos = vec2(
      position.x * c - position.y * s,
      position.x * s + position.y * c
    ) * radius;

    // Slight elongation for trailing wake foam patches (kind == 2)
    if (aStyle.y > 1.5) {
      rotPos.y *= 1.38;
    }

    vec3 worldPos = aCenter + N * 0.04 + T * rotPos.x + B * rotPos.y;

    vLocalUv = uv;
    vAgeNorm = t;
    vIntensity = aStyle.x;
    vKind = aStyle.y;
    vSeed = aStyle.z;
    vWorldPos = worldPos;
    vNormal = N;

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const DOLPHIN_RIPPLE_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyAmbient;
  uniform float uTime;

  varying vec2 vLocalUv;
  varying float vAgeNorm;
  varying float vIntensity;
  varying float vKind;
  varying float vSeed;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.53);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  void main() {
    if (vIntensity <= 0.001 || vAgeNorm >= 1.0) discard;

    vec2 centered = vLocalUv * 2.0 - 1.0;
    float r = length(centered);
    if (r > 1.0) discard;

    float ang = atan(centered.y, centered.x);
    vec2 nUv = centered * 4.2 + vec2(vSeed * 17.3, vSeed * 9.7);
    float n1 = noise2(nUv + vec2(uTime * 0.25, -uTime * 0.18));
    float n2 = noise2(nUv * 2.5 - vec2(vAgeNorm * 1.4, vSeed * 5.1));
    float fbm = n1 * 0.62 + n2 * 0.38;

    // Slight organic angular wobble on ring radius so ripples never look like synthetic circles
    float rWarp = r + (fbm - 0.5) * 0.095 + sin(ang * 5.0 + vSeed * 12.0) * 0.025;

    float pattern = 0.0;
    float glintBoost = 0.0;

    if (vKind < 0.5) {
      // Kind 0: Plunge / Breach impact — lacy whitewater boil core + 2 expanding concentric capillary rings
      float outerRingPos = mix(0.32, 0.88, pow(max(0.0, vAgeNorm), 0.72));
      float innerRingPos = mix(0.14, 0.64, pow(max(0.0, vAgeNorm), 0.78));
      float ringWidth = mix(0.14, 0.075, vAgeNorm);

      float dOuter = (rWarp - outerRingPos) / ringWidth;
      float dInner = (rWarp - innerRingPos) / (ringWidth * 0.85);
      float outerRing = exp(-(dOuter * dOuter));
      float innerRing = exp(-(dInner * dInner)) * 0.68;

      // Aerated foam core breaks up into lacy marine foam as the boil settles
      float coreFade = pow(max(0.0, 1.0 - vAgeNorm), 1.35);
      float coreMask = smoothstep(0.62, 0.08, rWarp) * smoothstep(0.28 + vAgeNorm * 0.36, 0.82, fbm) * coreFade;

      float ringFoam = (outerRing + innerRing) * (0.48 + 0.52 * fbm);
      pattern = clamp(ringFoam * 0.92 + coreMask * 0.95, 0.0, 1.0);
      glintBoost = outerRing * 0.45 + innerRing * 0.25;
    } else if (vKind < 1.5) {
      // Kind 1: Tail-slap crisp double ripple ring
      float r1 = mix(0.26, 0.88, pow(max(0.0, vAgeNorm), 0.68));
      float r2 = mix(0.12, 0.60, pow(max(0.0, vAgeNorm), 0.75));
      float w = mix(0.11, 0.06, vAgeNorm);
      float d1 = (rWarp - r1) / w;
      float d2 = (rWarp - r2) / (w * 0.85);
      float ring1 = exp(-(d1 * d1));
      float ring2 = exp(-(d2 * d2)) * 0.65;
      float splashDot = smoothstep(0.38, 0.0, rWarp) * smoothstep(0.35, 0.80, fbm) * (1.0 - vAgeNorm);
      pattern = clamp((ring1 + ring2) * (0.52 + 0.48 * fbm) + splashDot * 0.7, 0.0, 1.0);
      glintBoost = ring1 * 0.55;
    } else {
      // Kind 2: Dorsal surface-skim / shallow subsurface aerated bubble boil patch
      float boilEnv = smoothstep(0.95, 0.16, rWarp);
      float lacyFoam = smoothstep(0.30 + vAgeNorm * 0.34, 0.84, fbm * 0.88 + boilEnv * 0.32);
      float dRim = (rWarp - mix(0.38, 0.82, vAgeNorm)) / 0.11;
      float rimRipple = exp(-(dRim * dRim)) * 0.42;
      pattern = clamp(boilEnv * lacyFoam * 0.85 + rimRipple * (0.45 + 0.55 * fbm), 0.0, 1.0);
      glintBoost = rimRipple * 0.3;
    }

    float edgeFade = smoothstep(1.0, 0.84, r);
    float lifeEnv = smoothstep(0.0, 0.07, vAgeNorm) * pow(max(0.0, 1.0 - vAgeNorm), 1.28);
    float alpha = pattern * edgeFade * lifeEnv * vIntensity * 0.78;
    if (alpha < 0.015) discard;

    // Physically inspired marine foam & capillary glint lighting matching WaterMaterial
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 N = normalize(vNormal);
    vec3 H = normalize(V + uSunDir);
    float sunVis = smoothstep(-0.06, 0.16, uSunDir.y);
    float ndl = max(0.0, dot(N, uSunDir));
    float spec = pow(max(0.0, dot(N, H)), 48.0) * glintBoost * sunVis;

    // Turquoise-tinted wet aerated foam shadow + crisp sunlit whitewater highlight
    vec3 aeratedShadow = mix(uSkyAmbient * vec3(0.68, 0.88, 0.94), vec3(0.18, 0.46, 0.52), 0.25);
    vec3 foamCol = aeratedShadow + uSunColor * (0.54 * sunVis * (0.45 + 0.55 * ndl) + spec * 0.95);
    foamCol = mix(foamCol, foamCol * vec3(0.90, 0.98, 1.02), clamp(vKind * 0.25, 0.0, 0.5));

    gl_FragColor = vec4(foamCol, clamp(alpha, 0.0, 0.82));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface RippleRingSlot {
  active: boolean;
  x: number;
  z: number;
  spawnTime: number;
  life: number;
  startRadius: number;
  endRadius: number;
  intensity: number;
  kind: 0 | 1 | 2;
  seed: number;
  yaw: number;
}

const MAX_RIPPLE_RINGS = 72;
const MAX_FLUID_IMPULSES = 8;

interface GullAgent {
  root: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  baseAltitude: number;
  altitudePhase: number;
  flapPhase: number;
  flapRate: number;
  glideOffset: number;
  centerOffsetX: number;
  centerOffsetZ: number;
}

/** Pre-allocated C1-continuous 3D Cubic Hermite spline segment */
interface HermiteSegment {
  p0: THREE.Vector3;
  m0: THREE.Vector3;
  p1: THREE.Vector3;
  m1: THREE.Vector3;
  /** Segment travel duration in seconds */
  duration: number;
  /** Elapsed time along current segment in seconds */
  elapsed: number;
}

type DolphinPhase = 'submerged_flock' | 'trough_approach' | 'surfacing_arc' | 'dive_recovery';

interface DolphinAgent {
  root: THREE.Group;
  rearBodyPivot: THREE.Group;
  tailPivot: THREE.Group;
  /** Active C1-continuous Cubic Hermite spline segment */
  spline: HermiteSegment;
  /** Current evaluated world position */
  pos: THREE.Vector3;
  /** Current evaluated analytic spline velocity (m/s) */
  vel: THREE.Vector3;
  /** Current evaluated analytic spline acceleration (m/s^2) */
  acc: THREE.Vector3;
  /** Smoothed heading (rad) */
  heading: number;
  /** Smoothed pitch angle (rad, positive nose up) */
  pitch: number;
  /** Smoothed bank/roll angle (rad) */
  roll: number;
  /** Current behavioral AI phase */
  phase: DolphinPhase;
  /** Seconds remaining before dolphin looks for next trough to surface/breach */
  surfaceCooldown: number;
  /** Whether current/upcoming surfacing arc is a full ballistic breach vs low dorsal breathing roll */
  isBreachArc: boolean;
  /** Pre-planned vertical launch speed out of trough for strict C1 Hermite continuity (m/s) */
  plannedLaunchVy: number;
  /** Subtle playful roll bias during breach arcs */
  arcRollBias: number;
  /** Preferred cruise depth below wave surface (meters) */
  cruiseDepth: number;
  /** Individual deterministic variation seed */
  seed: number;
  /** Individual body scale multiplier */
  scale: number;
  /** Travelling spine & fluke oscillation phase (rad) */
  swimPhase: number;
  /** Three-point anatomical water-surface clearance state (rostrum, mid-body, fluke) */
  wasNoseAbove: boolean;
  wasAboveWater: boolean;
  wasTailAbove: boolean;
  /** Minimum delays between distinct anatomical splashes */
  splashCooldown: number;
  noseSplashCooldown: number;
  tailSplashCooldown: number;
  /** Accumulators for continuous airborne water shedding, dorsal skimming & subsurface bubbles */
  dripAccum: number;
  skimAccum: number;
  bubbleAccum: number;
  /** Surface wetness [0..1] modulating airborne drip shedding */
  wetness: number;
}

const STORAGE_VISIBLE_KEY = 'ocean_marine_wildlife_visible_v1';
const GRAVITY = 9.81;

// Boids flocking AI constants (tuned for realistic 6-dolphin coastal pod)
const BOID_NEIGHBOR_RADIUS = 20.0;
const BOID_SEPARATION_RADIUS = 3.6;
const BOID_SEPARATION_WEIGHT = 2.85;
const BOID_ALIGNMENT_WEIGHT = 1.35;
const BOID_COHESION_WEIGHT = 0.78;
const BOID_CORRIDOR_WEIGHT = 1.05;
const BOID_HULL_AVOID_RADIUS = 9.2;

// Module-scope scratch math helpers (strictly zero per-frame GC allocations)
const _up = new THREE.Vector3(0, 1, 0);
const _podFwd = new THREE.Vector3();
const _podRight = new THREE.Vector3();
const _anchorCenter = new THREE.Vector3();
const _focusVel = new THREE.Vector3();
const _sepForce = new THREE.Vector3();
const _alignForce = new THREE.Vector3();
const _cohesionPos = new THREE.Vector3();
const _steerDir = new THREE.Vector3();
const _rightVec = new THREE.Vector3();
const _nextP1 = new THREE.Vector3();
const _nextM1 = new THREE.Vector3();
const _exitVel = new THREE.Vector3();
const _surfNormal = new THREE.Vector3(0, 1, 0);
const _waterEventScratch: DolphinWaterEvent = {
  kind: 'nose_emerge',
  x: 0,
  y: 0,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  intensity: 1,
};

function loadStoredVisibility(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_VISIBLE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // Ignore storage errors
  }
  return true;
}

function saveStoredVisibility(visible: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_VISIBLE_KEY, String(visible));
  } catch {
    // Ignore storage errors
  }
}

/** Deterministic pseudo-random helper in [0, 1) */
function hashRand(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Shortest signed angular delta in [-PI, PI] */
function wrapAngleDelta(delta: number): number {
  let d = (delta + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

/**
 * Evaluates a 3D Cubic Hermite spline segment at normalized parameter u in [0, 1],
 * writing exact position, analytic velocity (dP/dt), and analytic acceleration (d^2P/dt^2).
 */
function evaluateHermiteSegment(
  seg: HermiteSegment,
  uRaw: number,
  outPos: THREE.Vector3,
  outVel: THREE.Vector3,
  outAcc: THREE.Vector3
): void {
  const u = Math.min(1, Math.max(0, uRaw));
  const u2 = u * u;
  const u3 = u2 * u;

  // Cubic Hermite position basis functions
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;

  outPos.set(
    h00 * seg.p0.x + h10 * seg.m0.x + h01 * seg.p1.x + h11 * seg.m1.x,
    h00 * seg.p0.y + h10 * seg.m0.y + h01 * seg.p1.y + h11 * seg.m1.y,
    h00 * seg.p0.z + h10 * seg.m0.z + h01 * seg.p1.z + h11 * seg.m1.z
  );

  // First derivative basis functions (scaled by 1 / T for true world velocity in m/s)
  const invT = 1.0 / Math.max(0.05, seg.duration);
  const dh00 = 6 * u2 - 6 * u;
  const dh10 = 3 * u2 - 4 * u + 1;
  const dh01 = -6 * u2 + 6 * u;
  const dh11 = 3 * u2 - 2 * u;

  outVel.set(
    (dh00 * seg.p0.x + dh10 * seg.m0.x + dh01 * seg.p1.x + dh11 * seg.m1.x) * invT,
    (dh00 * seg.p0.y + dh10 * seg.m0.y + dh01 * seg.p1.y + dh11 * seg.m1.y) * invT,
    (dh00 * seg.p0.z + dh10 * seg.m0.z + dh01 * seg.p1.z + dh11 * seg.m1.z) * invT
  );

  // Second derivative basis functions (scaled by 1 / T^2 for true curvature & banking acceleration)
  const invT2 = invT * invT;
  const d2h00 = 12 * u - 6;
  const d2h10 = 6 * u - 4;
  const d2h01 = -12 * u + 6;
  const d2h11 = 6 * u - 2;

  outAcc.set(
    (d2h00 * seg.p0.x + d2h10 * seg.m0.x + d2h01 * seg.p1.x + d2h11 * seg.m1.x) * invT2,
    (d2h00 * seg.p0.y + d2h10 * seg.m0.y + d2h01 * seg.p1.y + d2h11 * seg.m1.y) * invT2,
    (d2h00 * seg.p0.z + d2h10 * seg.m0.z + d2h01 * seg.p1.z + d2h11 * seg.m1.z) * invT2
  );
}

/**
 * Assigns a new C1-continuous Hermite segment starting from the current position and velocity.
 */
function commitHermiteSegment(
  seg: HermiteSegment,
  startPos: THREE.Vector3,
  startVel: THREE.Vector3,
  endPos: THREE.Vector3,
  endVel: THREE.Vector3,
  duration: number
): void {
  const safeDur = Math.max(0.25, duration);
  seg.p0.copy(startPos);
  seg.m0.copy(startVel).multiplyScalar(safeDur);
  seg.p1.copy(endPos);
  seg.m1.copy(endVel).multiplyScalar(safeDur);
  seg.duration = safeDur;
  seg.elapsed = 0;
}

/**
 * Builds the streamlined front & mid torso of a dolphin (local z: -0.36 to +1.18).
 */
function createDolphinFrontTorsoGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.0, -0.36),
    new THREE.Vector2(0.165, -0.31),
    new THREE.Vector2(0.228, -0.16),
    new THREE.Vector2(0.252, 0.08),
    new THREE.Vector2(0.246, 0.34),
    new THREE.Vector2(0.205, 0.62),
    new THREE.Vector2(0.115, 0.84),
    new THREE.Vector2(0.056, 1.07),
    new THREE.Vector2(0.0, 1.18),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Builds the articulated rear trunk & tapering tail peduncle (local z: -0.78 to +0.12).
 */
function createDolphinRearPeduncleGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.0, -0.78),
    new THREE.Vector2(0.048, -0.70),
    new THREE.Vector2(0.082, -0.50),
    new THREE.Vector2(0.138, -0.26),
    new THREE.Vector2(0.195, -0.04),
    new THREE.Vector2(0.205, 0.06),
    new THREE.Vector2(0.0, 0.12),
  ];
  const geo = new THREE.LatheGeometry(pts, 16);
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Builds a swept curved falcate dorsal fin via ExtrudeGeometry.
 */
function createDolphinDorsalGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.06, 0.22, -0.15, 0.30);
  s.quadraticCurveTo(-0.08, 0.14, -0.24, 0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.011,
    bevelSize: 0.009,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.016);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/**
 * Builds a hydrofoil swept pectoral flipper (pivoted at shoulder root x = 0).
 */
function createDolphinFlipperGeometry(side: -1 | 1): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0.08);
  s.quadraticCurveTo(side * 0.18, 0.06, side * 0.38, -0.16);
  s.quadraticCurveTo(side * 0.20, -0.16, 0, -0.07);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.02,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.007,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Builds a sculpted crescent dolphin tail fluke pair.
 */
function createDolphinFlukeGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0.08);
  s.quadraticCurveTo(0.25, 0.02, 0.44, -0.22);
  s.quadraticCurveTo(0.18, -0.14, 0.02, -0.06);
  s.lineTo(-0.02, -0.06);
  s.quadraticCurveTo(-0.18, -0.14, -0.44, -0.22);
  s.quadraticCurveTo(-0.25, 0.02, 0, 0.08);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Builds a single swept seabird wing (pivoted cleanly at the shoulder root x = 0).
 */
function createGullWingGeometry(side: -1 | 1): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.11);
  shape.quadraticCurveTo(side * 0.34, 0.15, side * 0.72, -0.06);
  shape.lineTo(side * 0.62, -0.15);
  shape.quadraticCurveTo(side * 0.28, -0.06, 0, -0.10);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.018,
    bevelEnabled: false,
  });
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Serene Living Marine & Sky Wildlife System:
 *  - A circling flock of 14 coastal gulls soaring & banking naturally on sea thermals
 *  - A 6-dolphin coastal pod driven by Boids flocking AI (separation, alignment, cohesion)
 *    with C1-continuous Cubic Hermite spline pathing integrated with the live ocean wave heightmap
 *    so dolphins naturally emerge from wave troughs and dive cleanly back into upcoming wave peaks.
 */
export class MarineWildlifeSystem {
  public readonly group: THREE.Group;

  private gulls: GullAgent[] = [];
  private dolphins: DolphinAgent[] = [];
  private sharedGeometries: THREE.BufferGeometry[] = [];
  private sharedMaterials: THREE.Material[] = [];
  private visible: boolean;

  // Sweeping pod sea-corridor attractor state (keeps pod naturally near the vessel's bow quarter)
  private podOrbitAngle = 0.48;
  private podCorridorCenter = new THREE.Vector3(-18, 0, -14);
  private prevFocusPos = new THREE.Vector3();
  private podInitialized = false;
  private randCounter = 1;

  // Dedicated GPU-instanced wave-conforming surface ripple & foam ring layer
  private rippleMesh: THREE.Mesh;
  private rippleGeo: THREE.InstancedBufferGeometry;
  private rippleMat: THREE.ShaderMaterial;
  private rippleSlots: RippleRingSlot[] = [];
  private rippleCursor = 0;
  private rippleCenterArr: Float32Array;
  private rippleNormArr: Float32Array;
  private rippleParamsArr: Float32Array;
  private rippleStyleArr: Float32Array;
  private rippleCenterAttr: THREE.InstancedBufferAttribute;
  private rippleNormAttr: THREE.InstancedBufferAttribute;
  private rippleParamsAttr: THREE.InstancedBufferAttribute;
  private rippleStyleAttr: THREE.InstancedBufferAttribute;

  // Per-frame fluid impulse buffer fed directly into WakeTurbulenceField shallow-water PDE
  private fluidImpulsePool: DolphinFluidImpulse[] = [];
  private activeFluidImpulses: DolphinFluidImpulse[] = [];
  private activeFluidImpulseCount = 0;

  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    this.group.name = 'MarineWildlifeSystem';
    this.visible = loadStoredVisibility();
    this.group.visible = this.visible;
    scene.add(this.group);

    // -------------------------------------------------------------------------
    // 1. Coastal Seabirds (Gulls) — Shared Composite Geometries & PBR Materials
    // -------------------------------------------------------------------------
    const gullBodyGeo = new THREE.CapsuleGeometry(0.065, 0.28, 5, 10);
    gullBodyGeo.rotateX(Math.PI / 2);
    const gullBeakGeo = new THREE.ConeGeometry(0.022, 0.10, 6);
    gullBeakGeo.rotateX(Math.PI / 2);
    const gullTailGeo = new THREE.BoxGeometry(0.14, 0.014, 0.16);
    const leftWingGeo = createGullWingGeometry(-1);
    const rightWingGeo = createGullWingGeometry(1);

    const gullWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xf1f4f8,
      roughness: 0.72,
      metalness: 0.02,
    });
    const gullSlateWingMat = new THREE.MeshStandardMaterial({
      color: 0xc2ccd6,
      roughness: 0.68,
      metalness: 0.04,
    });
    const gullBeakMat = new THREE.MeshStandardMaterial({
      color: 0xe6a628,
      roughness: 0.45,
      metalness: 0.06,
    });

    this.sharedGeometries.push(gullBodyGeo, gullBeakGeo, gullTailGeo, leftWingGeo, rightWingGeo);
    this.sharedMaterials.push(gullWhiteMat, gullSlateWingMat, gullBeakMat);

    const gullCount = 14;
    for (let i = 0; i < gullCount; i++) {
      const root = new THREE.Group();
      root.add(new THREE.Mesh(gullBodyGeo, gullWhiteMat));

      const beak = new THREE.Mesh(gullBeakGeo, gullBeakMat);
      beak.position.set(0, -0.005, 0.22);
      root.add(beak);

      const tail = new THREE.Mesh(gullTailGeo, gullWhiteMat);
      tail.position.set(0, 0.01, -0.24);
      root.add(tail);

      const leftWing = new THREE.Group();
      leftWing.position.set(-0.04, 0.02, 0.02);
      leftWing.add(new THREE.Mesh(leftWingGeo, gullSlateWingMat));
      root.add(leftWing);

      const rightWing = new THREE.Group();
      rightWing.position.set(0.04, 0.02, 0.02);
      rightWing.add(new THREE.Mesh(rightWingGeo, gullSlateWingMat));
      root.add(rightWing);

      const sc = 0.85 + (i % 4) * 0.12;
      root.scale.setScalar(sc);
      this.group.add(root);

      this.gulls.push({
        root,
        leftWing,
        rightWing,
        orbitRadius: 24 + (i % 5) * 14 + Math.sin(i * 1.7) * 6,
        orbitAngle: (i / gullCount) * Math.PI * 2,
        orbitSpeed: (0.14 + (i % 3) * 0.045) * (i % 2 === 0 ? 1 : -1),
        baseAltitude: 13 + (i % 6) * 4.2,
        altitudePhase: i * 1.13,
        flapPhase: i * 1.9,
        flapRate: 5.2 + (i % 4) * 0.65,
        glideOffset: i * 2.35,
        centerOffsetX: Math.cos(i * 2.4) * 26,
        centerOffsetZ: Math.sin(i * 2.4) * 26,
      });
    }

    // -------------------------------------------------------------------------
    // 2. Boids Flocking & Hermite-Spline Dolphin Pod (6 Articulated Dolphins)
    // -------------------------------------------------------------------------
    const dolphinTorsoGeo = createDolphinFrontTorsoGeometry();
    const dolphinRearGeo = createDolphinRearPeduncleGeometry();
    const dolphinBellyGeo = new THREE.SphereGeometry(0.195, 14, 10);
    const dolphinDorsalGeo = createDolphinDorsalGeometry();
    const dolphinFlukeGeo = createDolphinFlukeGeometry();
    const dolphinLeftFlipperGeo = createDolphinFlipperGeometry(-1);
    const dolphinRightFlipperGeo = createDolphinFlipperGeometry(1);

    const dolphinSkinMat = new THREE.MeshPhysicalMaterial({
      color: 0x36495c,
      roughness: 0.16,
      metalness: 0.06,
      clearcoat: 0.88,
      clearcoatRoughness: 0.1,
    });
    const dolphinBellyMat = new THREE.MeshPhysicalMaterial({
      color: 0xa4b3bf,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.62,
      clearcoatRoughness: 0.16,
    });

    this.sharedGeometries.push(
      dolphinTorsoGeo,
      dolphinRearGeo,
      dolphinBellyGeo,
      dolphinDorsalGeo,
      dolphinFlukeGeo,
      dolphinLeftFlipperGeo,
      dolphinRightFlipperGeo
    );
    this.sharedMaterials.push(dolphinSkinMat, dolphinBellyMat);

    const podSeeds: { scale: number; initCooldown: number; cruiseDepth: number; seed: number }[] = [
      { scale: 1.08, initCooldown: 1.0, cruiseDepth: 0.86, seed: 11.3 },
      { scale: 0.98, initCooldown: 2.1, cruiseDepth: 0.96, seed: 23.7 },
      { scale: 1.04, initCooldown: 3.3, cruiseDepth: 0.82, seed: 37.1 },
      { scale: 0.92, initCooldown: 4.4, cruiseDepth: 1.04, seed: 51.9 },
      { scale: 1.01, initCooldown: 5.5, cruiseDepth: 0.90, seed: 67.4 },
      { scale: 0.88, initCooldown: 6.3, cruiseDepth: 1.08, seed: 83.2 },
    ];

    for (let i = 0; i < podSeeds.length; i++) {
      const cfg = podSeeds[i];
      const root = new THREE.Group();
      root.scale.setScalar(cfg.scale);

      const torso = new THREE.Mesh(dolphinTorsoGeo, dolphinSkinMat);
      torso.castShadow = true;
      root.add(torso);

      const belly = new THREE.Mesh(dolphinBellyGeo, dolphinBellyMat);
      belly.scale.set(0.88, 0.58, 2.35);
      belly.position.set(0, -0.078, 0.2);
      root.add(belly);

      const dorsal = new THREE.Mesh(dolphinDorsalGeo, dolphinSkinMat);
      dorsal.position.set(0, 0.2, 0.04);
      root.add(dorsal);

      const leftFlipper = new THREE.Mesh(dolphinLeftFlipperGeo, dolphinSkinMat);
      leftFlipper.position.set(-0.2, -0.075, 0.28);
      leftFlipper.rotation.z = 0.28;
      root.add(leftFlipper);

      const rightFlipper = new THREE.Mesh(dolphinRightFlipperGeo, dolphinSkinMat);
      rightFlipper.position.set(0.2, -0.075, 0.28);
      rightFlipper.rotation.z = -0.28;
      root.add(rightFlipper);

      const rearBodyPivot = new THREE.Group();
      rearBodyPivot.position.set(0, 0, -0.26);
      const rearMesh = new THREE.Mesh(dolphinRearGeo, dolphinSkinMat);
      rearMesh.castShadow = true;
      rearBodyPivot.add(rearMesh);

      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0, -0.72);
      const fluke = new THREE.Mesh(dolphinFlukeGeo, dolphinSkinMat);
      fluke.position.set(0, 0, -0.08);
      tailPivot.add(fluke);
      rearBodyPivot.add(tailPivot);

      root.add(rearBodyPivot);
      this.group.add(root);

      this.dolphins.push({
        root,
        rearBodyPivot,
        tailPivot,
        spline: {
          p0: new THREE.Vector3(),
          m0: new THREE.Vector3(0, 0, 6),
          p1: new THREE.Vector3(0, -1, 6),
          m1: new THREE.Vector3(0, 0, 6),
          duration: 1.0,
          elapsed: 0,
        },
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(0, 0, 6.0),
        acc: new THREE.Vector3(),
        heading: 0,
        pitch: 0,
        roll: 0,
        phase: 'submerged_flock',
        surfaceCooldown: cfg.initCooldown,
        isBreachArc: false,
        plannedLaunchVy: 4.1,
        arcRollBias: 0,
        cruiseDepth: cfg.cruiseDepth,
        seed: cfg.seed,
        scale: cfg.scale,
        swimPhase: i * 1.45,
        wasNoseAbove: false,
        wasAboveWater: false,
        wasTailAbove: false,
        splashCooldown: 0,
        noseSplashCooldown: 0,
        tailSplashCooldown: 0,
        dripAccum: 0,
        skimAccum: 0,
        bubbleAccum: 0,
        wetness: 1.0,
      });
    }

    // -------------------------------------------------------------------------
    // 3. GPU-Instanced Ocean-Conforming Dolphin Surface Ripple & Foam Ring Layer
    // -------------------------------------------------------------------------
    const baseRingQuad = new THREE.PlaneGeometry(2, 2);
    this.rippleGeo = new THREE.InstancedBufferGeometry();
    this.rippleGeo.index = baseRingQuad.index;
    this.rippleGeo.attributes.position = baseRingQuad.attributes.position;
    this.rippleGeo.attributes.uv = baseRingQuad.attributes.uv;
    this.rippleGeo.instanceCount = MAX_RIPPLE_RINGS;

    this.rippleCenterArr = new Float32Array(MAX_RIPPLE_RINGS * 3);
    this.rippleNormArr = new Float32Array(MAX_RIPPLE_RINGS * 3);
    this.rippleParamsArr = new Float32Array(MAX_RIPPLE_RINGS * 4);
    this.rippleStyleArr = new Float32Array(MAX_RIPPLE_RINGS * 4);

    for (let i = 0; i < MAX_RIPPLE_RINGS; i++) {
      this.rippleParamsArr[i * 4 + 0] = -1000;
      this.rippleParamsArr[i * 4 + 1] = 0.1;
      this.rippleParamsArr[i * 4 + 2] = 0.4;
      this.rippleParamsArr[i * 4 + 3] = 2.0;
      this.rippleNormArr[i * 3 + 1] = 1.0;

      this.rippleSlots.push({
        active: false,
        x: 0,
        z: 0,
        spawnTime: -1000,
        life: 0.1,
        startRadius: 0.4,
        endRadius: 2.0,
        intensity: 0,
        kind: 0,
        seed: 0,
        yaw: 0,
      });
    }

    this.rippleCenterAttr = new THREE.InstancedBufferAttribute(this.rippleCenterArr, 3);
    this.rippleNormAttr = new THREE.InstancedBufferAttribute(this.rippleNormArr, 3);
    this.rippleParamsAttr = new THREE.InstancedBufferAttribute(this.rippleParamsArr, 4);
    this.rippleStyleAttr = new THREE.InstancedBufferAttribute(this.rippleStyleArr, 4);

    this.rippleCenterAttr.setUsage(THREE.DynamicDrawUsage);
    this.rippleNormAttr.setUsage(THREE.DynamicDrawUsage);
    this.rippleParamsAttr.setUsage(THREE.DynamicDrawUsage);
    this.rippleStyleAttr.setUsage(THREE.DynamicDrawUsage);

    this.rippleGeo.setAttribute('aCenter', this.rippleCenterAttr);
    this.rippleGeo.setAttribute('aSurfNorm', this.rippleNormAttr);
    this.rippleGeo.setAttribute('aParams', this.rippleParamsAttr);
    this.rippleGeo.setAttribute('aStyle', this.rippleStyleAttr);

    this.rippleMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.4, 0.3, 0.8) },
        uSunColor: { value: new THREE.Color(0xffdfa8) },
        uSkyAmbient: { value: new THREE.Color(0x526b84) },
      },
      vertexShader: DOLPHIN_RIPPLE_VERT,
      fragmentShader: DOLPHIN_RIPPLE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.rippleMesh = new THREE.Mesh(this.rippleGeo, this.rippleMat);
    this.rippleMesh.name = 'DolphinSurfaceRipples';
    this.rippleMesh.frustumCulled = false;
    this.rippleMesh.renderOrder = 8;
    this.group.add(this.rippleMesh);

    for (let i = 0; i < MAX_FLUID_IMPULSES; i++) {
      this.fluidImpulsePool.push({
        x: 0,
        z: 0,
        radius: 1.0,
        heightImpulse: 0,
        foam: 0,
        turbulence: 0,
        ringMix: 0,
      });
    }
  }

  private pushFluidImpulse(
    x: number,
    z: number,
    radius: number,
    heightImpulse: number,
    foam: number,
    turbulence: number,
    ringMix: number
  ): void {
    if (this.activeFluidImpulseCount >= MAX_FLUID_IMPULSES) return;
    const slot = this.fluidImpulsePool[this.activeFluidImpulseCount++];
    slot.x = x;
    slot.z = z;
    slot.radius = radius;
    slot.heightImpulse = heightImpulse;
    slot.foam = foam;
    slot.turbulence = turbulence;
    slot.ringMix = ringMix;
    this.activeFluidImpulses.push(slot);
  }

  private spawnRippleRing(
    x: number,
    z: number,
    simTime: number,
    life: number,
    startRadius: number,
    endRadius: number,
    intensity: number,
    kind: 0 | 1 | 2,
    yaw = 0
  ): void {
    const idx = this.rippleCursor;
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLE_RINGS;

    const slot = this.rippleSlots[idx];
    slot.active = true;
    slot.x = x;
    slot.z = z;
    slot.spawnTime = simTime;
    slot.life = life;
    slot.startRadius = startRadius;
    slot.endRadius = endRadius;
    slot.intensity = intensity;
    slot.kind = kind;
    slot.seed = this.nextRand(idx * 1.93 + simTime * 0.7);
    slot.yaw = yaw;

    const i4 = idx * 4;
    this.rippleParamsArr[i4 + 0] = simTime;
    this.rippleParamsArr[i4 + 1] = life;
    this.rippleParamsArr[i4 + 2] = startRadius;
    this.rippleParamsArr[i4 + 3] = endRadius;

    this.rippleStyleArr[i4 + 0] = intensity;
    this.rippleStyleArr[i4 + 1] = kind;
    this.rippleStyleArr[i4 + 2] = slot.seed;
    this.rippleStyleArr[i4 + 3] = yaw;
  }

  /** Returns live dolphin fluid impulses generated during the current frame for WakeTurbulenceField */
  public getFluidImpulses(): readonly DolphinFluidImpulse[] {
    return this.activeFluidImpulses;
  }

  private nextRand(seed: number): number {
    this.randCounter += 1;
    return hashRand(seed + this.randCounter * 0.731);
  }

  /**
   * Computes Boids flocking horizontal steering unit vector for dolphin `index`:
   * combines Separation, Alignment, Cohesion, corridor sweeping attraction, and hull avoidance.
   */
  private computeBoidsSteeringDir(
    index: number,
    focusPos: THREE.Vector3,
    outDir: THREE.Vector3
  ): void {
    const self = this.dolphins[index];
    _sepForce.set(0, 0, 0);
    _alignForce.set(0, 0, 0);
    _cohesionPos.set(0, 0, 0);
    let neighborCount = 0;

    for (let j = 0; j < this.dolphins.length; j++) {
      if (j === index) continue;
      const other = this.dolphins[j];
      const dx = self.pos.x - other.pos.x;
      const dz = self.pos.z - other.pos.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > BOID_NEIGHBOR_RADIUS * BOID_NEIGHBOR_RADIUS || distSq < 1e-5) continue;

      const dist = Math.sqrt(distSq);
      neighborCount++;

      // 1. Separation (smooth inverse-linear push inside personal swimming bubble)
      if (dist < BOID_SEPARATION_RADIUS) {
        const push = (BOID_SEPARATION_RADIUS - dist) / BOID_SEPARATION_RADIUS;
        _sepForce.x += (dx / dist) * push * push;
        _sepForce.z += (dz / dist) * push * push;
      }

      // 2. Alignment (average planar velocity of pod neighbors)
      const oSpd = Math.hypot(other.vel.x, other.vel.z);
      if (oSpd > 0.2) {
        _alignForce.x += other.vel.x / oSpd;
        _alignForce.z += other.vel.z / oSpd;
      }

      // 3. Cohesion (centroid of nearby podmates)
      _cohesionPos.x += other.pos.x;
      _cohesionPos.z += other.pos.z;
    }

    // Start from current planar heading for smooth natural momentum
    const curSpd = Math.hypot(self.vel.x, self.vel.z);
    if (curSpd > 0.2) {
      outDir.set(self.vel.x / curSpd, 0, self.vel.z / curSpd).multiplyScalar(1.35);
    } else {
      outDir.copy(_podFwd).multiplyScalar(1.35);
    }

    if (neighborCount > 0) {
      // Apply Separation
      outDir.x += _sepForce.x * BOID_SEPARATION_WEIGHT;
      outDir.z += _sepForce.z * BOID_SEPARATION_WEIGHT;

      // Apply Alignment
      _alignForce.divideScalar(neighborCount);
      outDir.x += _alignForce.x * BOID_ALIGNMENT_WEIGHT;
      outDir.z += _alignForce.z * BOID_ALIGNMENT_WEIGHT;

      // Apply Cohesion (only pulls gently when outside comfortable pod spread)
      _cohesionPos.divideScalar(neighborCount);
      const cx = _cohesionPos.x - self.pos.x;
      const cz = _cohesionPos.z - self.pos.z;
      const cDist = Math.hypot(cx, cz);
      if (cDist > 5.5) {
        const cWeight = Math.min(1.0, (cDist - 5.5) / 14.0) * BOID_COHESION_WEIGHT;
        outDir.x += (cx / cDist) * cWeight;
        outDir.z += (cz / cDist) * cWeight;
      }
    }

    // 4. Sweeping sea-corridor attraction off the vessel's bow quarter
    const gx = this.podCorridorCenter.x - self.pos.x;
    const gz = this.podCorridorCenter.z - self.pos.z;
    const gDist = Math.hypot(gx, gz);
    if (gDist > 4.0) {
      const pull = Math.min(1.8, (gDist - 4.0) / 18.0) * BOID_CORRIDOR_WEIGHT;
      outDir.x += (gx / gDist) * pull;
      outDir.z += (gz / gDist) * pull;
    }
    // Blend gentle corridor flow direction
    outDir.x += _podFwd.x * 0.55;
    outDir.z += _podFwd.z * 0.55;

    // 5. Vessel hull avoidance so pod curves gracefully around the boat
    const bx = self.pos.x - focusPos.x;
    const bz = self.pos.z - focusPos.z;
    const bDist = Math.hypot(bx, bz);
    if (bDist < BOID_HULL_AVOID_RADIUS && bDist > 0.01) {
      const avoid = ((BOID_HULL_AVOID_RADIUS - bDist) / BOID_HULL_AVOID_RADIUS) * 3.2;
      outDir.x += (bx / bDist) * avoid;
      outDir.z += (bz / bDist) * avoid;
    }

    outDir.y = 0;
    if (outDir.lengthSq() > 1e-4) {
      outDir.normalize();
    } else {
      outDir.copy(_podFwd);
    }

    // Enforce smooth physical turn-rate limit per Hermite spline step (max ~42 deg bend)
    const curHeading = Math.atan2(self.vel.x, self.vel.z);
    const desiredHeading = Math.atan2(outDir.x, outDir.z);
    const deltaH = THREE.MathUtils.clamp(wrapAngleDelta(desiredHeading - curHeading), -0.72, 0.72);
    const clampedHeading = curHeading + deltaH;
    outDir.set(Math.sin(clampedHeading), 0, Math.cos(clampedHeading));
  }

  /**
   * Scans the live spatiotemporal ocean heightmap forward along `dir` to locate:
   *  - Mode 'trough': the lowest wave trough along [minDist, maxDist] at arrival time `simTime + d/speed`
   *  - Mode 'peak':   the highest wave crest/peak along [minDist, maxDist] at arrival time `simTime + d/speed`
   */
  private scanWaveExtremumAlongPath(
    originX: number,
    originZ: number,
    dirX: number,
    dirZ: number,
    speed: number,
    simTime: number,
    minDist: number,
    maxDist: number,
    mode: 'trough' | 'peak',
    getWaterHeight: WildlifeWaterHeightFn
  ): { dist: number; x: number; z: number; waveH: number; arrivalTime: number } {
    const steps = 9;
    let bestDist = (minDist + maxDist) * 0.5;
    let bestX = originX + dirX * bestDist;
    let bestZ = originZ + dirZ * bestDist;
    let bestTime = simTime + bestDist / Math.max(2.0, speed);
    let bestH = getWaterHeight(bestX, bestZ, bestTime);

    for (let s = 0; s < steps; s++) {
      const frac = s / (steps - 1);
      const dist = minDist + (maxDist - minDist) * frac;
      const sx = originX + dirX * dist;
      const sz = originZ + dirZ * dist;
      const tArr = simTime + dist / Math.max(2.0, speed);
      const h = getWaterHeight(sx, sz, tArr);
      const better = mode === 'trough' ? h < bestH : h > bestH;
      if (better) {
        bestH = h;
        bestDist = dist;
        bestX = sx;
        bestZ = sz;
        bestTime = tArr;
      }
    }

    return { dist: bestDist, x: bestX, z: bestZ, waveH: bestH, arrivalTime: bestTime };
  }

  /**
   * Plans the next C1-continuous Cubic Hermite spline segment when a dolphin reaches u = 1.
   * Integrates Boids flocking steering with ocean wave trough-to-peak surfacing physics.
   */
  private planNextHermiteSegment(
    index: number,
    simTime: number,
    boatSpeed: number,
    focusPos: THREE.Vector3,
    getWaterHeight: WildlifeWaterHeightFn
  ): void {
    const d = this.dolphins[index];
    this.computeBoidsSteeringDir(index, focusPos, _steerDir);

    // Ensure exact C1 continuity from previous segment endpoint
    const baseCruiseSpeed = THREE.MathUtils.clamp(
      6.0 + boatSpeed * 0.5 + (this.nextRand(d.seed + simTime) - 0.5) * 0.8,
      5.5,
      9.4
    );

    if (d.phase === 'surfacing_arc') {
      // Just dove head-first into a wave peak -> commit smooth C1 underwater dive-recovery Hermite spline
      d.phase = 'dive_recovery';
      d.isBreachArc = false;
      const recDist = 5.4 + this.nextRand(d.seed + 1.9) * 1.6;
      const recDur = recDist / Math.max(5.5, baseCruiseSpeed);
      const endX = d.pos.x + _steerDir.x * recDist;
      const endZ = d.pos.z + _steerDir.z * recDist;
      const endWaveH = getWaterHeight(endX, endZ, simTime + recDur);

      _nextP1.set(endX, endWaveH - d.cruiseDepth, endZ);
      _nextM1.set(_steerDir.x * baseCruiseSpeed, 0.15, _steerDir.z * baseCruiseSpeed);

      commitHermiteSegment(d.spline, d.pos, d.vel, _nextP1, _nextM1, recDur);
      return;
    }

    if (d.phase === 'dive_recovery') {
      d.phase = 'submerged_flock';
      d.surfaceCooldown = 1.8 + this.nextRand(d.seed + simTime * 0.6) * 2.5;
    }

    if (d.phase === 'trough_approach') {
      // Arrived cleanly at the scanned ocean wave trough -> launch strictly C1-continuous Hermite surfacing arc into upcoming wave peak!
      d.phase = 'surfacing_arc';
      const doFullBreach = d.isBreachArc;
      d.arcRollBias = doFullBreach ? (this.nextRand(d.seed + 9.2) - 0.5) * 0.36 : 0;

      const arcSpeed = Math.max(5.8, Math.hypot(d.vel.x, d.vel.z));

      // Scan ahead along the wave heightmap for the highest upcoming wave crest/peak to dive back into!
      const minArcDist = doFullBreach ? 6.2 : 6.8;
      const maxArcDist = doFullBreach ? 9.4 : 10.6;
      const peak = this.scanWaveExtremumAlongPath(
        d.pos.x,
        d.pos.z,
        _steerDir.x,
        _steerDir.z,
        arcSpeed,
        simTime,
        minArcDist,
        maxArcDist,
        'peak',
        getWaterHeight
      );

      // Gravity-calibrated segment duration keeps breach arcs snappy & grounded (0.84..1.16 s, never floating!)
      const duration = doFullBreach
        ? THREE.MathUtils.clamp(peak.dist / arcSpeed, 0.84, 1.16)
        : THREE.MathUtils.clamp(peak.dist / arcSpeed, 1.10, 1.48);

      // Re-entry endpoint anchored directly into the scanned wave peak
      const entryDepth = doFullBreach ? 0.24 : 0.42;
      _nextP1.set(peak.x, peak.waveH - entryDepth, peak.z);

      const diveVy = doFullBreach
        ? -THREE.MathUtils.clamp(0.49 * GRAVITY * duration, 3.8, 5.1)
        : -THREE.MathUtils.clamp(1.85, 1.45, 2.35);

      // Preserve exact C1 velocity continuity directly from trough_approach exit velocity `d.vel`
      _exitVel.copy(d.vel);
      _exitVel.y = Math.max(d.plannedLaunchVy * 0.9, _exitVel.y);
      _nextM1.set(_steerDir.x * (arcSpeed * 0.94), diveVy, _steerDir.z * (arcSpeed * 0.94));

      commitHermiteSegment(d.spline, d.pos, _exitVel, _nextP1, _nextM1, duration);
      return;
    }

    // Default phase: 'submerged_flock'
    // Check if dolphin is ready to seek a wave trough and surface
    if (d.surfaceCooldown <= 0) {
      const doFullBreach = this.nextRand(d.seed + simTime * 1.13) < 0.56;
      d.isBreachArc = doFullBreach;
      d.plannedLaunchVy = doFullBreach
        ? 3.95 + this.nextRand(d.seed + 7.4) * 1.05
        : 1.72 + this.nextRand(d.seed + 4.1) * 0.55;

      const approachSpeed = doFullBreach
        ? THREE.MathUtils.clamp(7.5 + boatSpeed * 0.42, 7.2, 10.2)
        : THREE.MathUtils.clamp(6.3 + boatSpeed * 0.45, 6.0, 9.2);

      // Scan the live wave heightmap ahead along our Boids flocking heading for the deepest nearby trough
      const trough = this.scanWaveExtremumAlongPath(
        d.pos.x,
        d.pos.z,
        _steerDir.x,
        _steerDir.z,
        approachSpeed,
        simTime,
        3.4,
        10.8,
        'trough',
        getWaterHeight
      );

      d.phase = 'trough_approach';
      const duration = THREE.MathUtils.clamp(trough.dist / approachSpeed, 0.55, 1.42);

      // Arrive smoothly beneath the wave trough already pitched upward at exact C1 launch velocity
      _nextP1.set(trough.x, trough.waveH - 0.16, trough.z);
      _nextM1.set(_steerDir.x * approachSpeed, d.plannedLaunchVy, _steerDir.z * approachSpeed);

      commitHermiteSegment(d.spline, d.pos, d.vel, _nextP1, _nextM1, duration);
      return;
    }

    // Standard smooth submerged Boids flocking Hermite segment (~0.85..1.25 s each for responsive flocking)
    const segDist = 5.2 + this.nextRand(d.seed + simTime * 0.4) * 2.4;
    const duration = THREE.MathUtils.clamp(segDist / baseCruiseSpeed, 0.78, 1.25);
    const endX = d.pos.x + _steerDir.x * segDist;
    const endZ = d.pos.z + _steerDir.z * segDist;
    const endWaveH = getWaterHeight(endX, endZ, simTime + duration);

    // Subtle organic depth undulation while cruising underwater below wave surface
    const depthBob = Math.sin(simTime * 0.9 + d.seed) * 0.18;
    _nextP1.set(endX, endWaveH - d.cruiseDepth + depthBob, endZ);
    _nextM1.set(_steerDir.x * baseCruiseSpeed, 0, _steerDir.z * baseCruiseSpeed);

    commitHermiteSegment(d.spline, d.pos, d.vel, _nextP1, _nextM1, duration);
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.group.visible = visible;
    saveStoredVisibility(visible);
  }

  public update(
    dt: number,
    simTime: number,
    focusPos: THREE.Vector3,
    boatFwd: THREE.Vector3 | null,
    getWaterHeight: WildlifeWaterHeightFn,
    onSplash?: WildlifeSplashCallback,
    onWaterEvent?: WildlifeWaterEventCallback,
    getWaterNormal?: WildlifeWaterNormalFn,
    sunDir?: THREE.Vector3,
    sunColor?: THREE.Color,
    isUnderwater = false
  ): void {
    this.activeFluidImpulseCount = 0;
    this.activeFluidImpulses.length = 0;
    if (!this.visible) return;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));

    // -------------------------------------------------------------------------
    // 1. Update Soaring Coastal Seabirds
    // -------------------------------------------------------------------------
    for (let i = 0; i < this.gulls.length; i++) {
      const g = this.gulls[i];
      g.orbitAngle += g.orbitSpeed * clampedDt;

      const cx = focusPos.x + g.centerOffsetX;
      const cz = focusPos.z + g.centerOffsetZ;
      const x = cx + Math.cos(g.orbitAngle) * g.orbitRadius;
      const z = cz + Math.sin(g.orbitAngle) * g.orbitRadius;

      const thermalY = Math.sin(simTime * 0.35 + g.altitudePhase) * 2.4;
      const y = g.baseAltitude + thermalY;

      const dirSign = g.orbitSpeed >= 0 ? 1 : -1;
      const vx = -Math.sin(g.orbitAngle) * dirSign;
      const vz = Math.cos(g.orbitAngle) * dirSign;
      const heading = Math.atan2(vx, vz);

      g.root.position.set(x, y, z);
      g.root.rotation.order = 'YXZ';
      g.root.rotation.y = heading;
      g.root.rotation.z = -dirSign * 0.24;
      g.root.rotation.x = -Math.cos(simTime * 0.35 + g.altitudePhase) * 0.08;

      const glideCycle = Math.sin(simTime * 0.48 + g.glideOffset);
      const flapWeight = THREE.MathUtils.smoothstep(glideCycle, -0.1, 0.45);
      g.flapPhase += clampedDt * g.flapRate;
      const wingAngle = Math.sin(g.flapPhase) * 0.48 * flapWeight + 0.08 * (1 - flapWeight);

      g.leftWing.rotation.z = -wingAngle;
      g.rightWing.rotation.z = wingAngle;
    }

    // -------------------------------------------------------------------------
    // 2. Update Boids Flocking & Cubic Hermite Spline Dolphin Pod
    // -------------------------------------------------------------------------
    if (!this.podInitialized) {
      this.prevFocusPos.copy(focusPos);
    }
    _focusVel.subVectors(focusPos, this.prevFocusPos).divideScalar(clampedDt);
    _focusVel.y = 0;
    const boatSpeed = Math.min(14, _focusVel.length());
    this.prevFocusPos.copy(focusPos);

    // Gently sweeping sea corridor off the vessel's forward bow quarter (keeps pod close enough for crisp ripples & splashes)
    const orbitR = 19.5;
    const guideSpeed = Math.max(6.2, boatSpeed + 1.4);
    this.podOrbitAngle += (guideSpeed / orbitR) * 0.78 * clampedDt;

    if (boatFwd && boatFwd.lengthSq() > 0.1) {
      _anchorCenter.copy(focusPos).addScaledVector(boatFwd, 18.0);
    } else {
      _anchorCenter.copy(focusPos);
    }

    const targetCorridorX = _anchorCenter.x + Math.cos(this.podOrbitAngle) * orbitR;
    const targetCorridorZ = _anchorCenter.z + Math.sin(this.podOrbitAngle) * orbitR;

    if (!this.podInitialized) {
      this.podCorridorCenter.set(targetCorridorX, 0, targetCorridorZ);
      _podFwd.set(-Math.sin(this.podOrbitAngle), 0, Math.cos(this.podOrbitAngle)).normalize();
      _podRight.crossVectors(_podFwd, _up).normalize();
      const initHeading = Math.atan2(_podFwd.x, _podFwd.z);

      // Seed organic initial pod spread and commit initial Hermite spline segments
      const spreadPattern: [number, number][] = [
        [-4.5, 3.2],
        [2.8, 1.4],
        [-1.6, -2.2],
        [4.8, -1.8],
        [-3.8, -5.0],
        [1.2, -5.8],
      ];

      for (let i = 0; i < this.dolphins.length; i++) {
        const d = this.dolphins[i];
        const [lat, lon] = spreadPattern[i % spreadPattern.length];
        const ix = this.podCorridorCenter.x + _podRight.x * lat + _podFwd.x * lon;
        const iz = this.podCorridorCenter.z + _podRight.z * lat + _podFwd.z * lon;
        const w0 = getWaterHeight(ix, iz, simTime);
        d.pos.set(ix, w0 - d.cruiseDepth, iz);
        d.vel.set(_podFwd.x * 6.2, 0, _podFwd.z * 6.2);
        d.heading = initHeading;
        d.pitch = 0;
        d.roll = 0;

        const ex = ix + _podFwd.x * 6.2;
        const ez = iz + _podFwd.z * 6.2;
        const w1 = getWaterHeight(ex, ez, simTime + 1.0);
        _nextP1.set(ex, w1 - d.cruiseDepth, ez);
        _nextM1.copy(d.vel);
        commitHermiteSegment(d.spline, d.pos, d.vel, _nextP1, _nextM1, 1.0);
      }
      this.podInitialized = true;
    } else {
      const followAlpha = 1.0 - Math.exp(-1.2 * clampedDt);
      this.podCorridorCenter.x += (targetCorridorX - this.podCorridorCenter.x) * followAlpha;
      this.podCorridorCenter.z += (targetCorridorZ - this.podCorridorCenter.z) * followAlpha;
    }

    _podFwd.set(-Math.sin(this.podOrbitAngle), 0, Math.cos(this.podOrbitAngle)).normalize();
    _podRight.crossVectors(_podFwd, _up).normalize();

    const emitWaterEvent = (
      kind: DolphinWaterEventKind,
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      intensity: number
    ) => {
      if (onWaterEvent) {
        _waterEventScratch.kind = kind;
        _waterEventScratch.x = x;
        _waterEventScratch.y = y;
        _waterEventScratch.z = z;
        _waterEventScratch.vx = vx;
        _waterEventScratch.vy = vy;
        _waterEventScratch.vz = vz;
        _waterEventScratch.intensity = intensity;
        onWaterEvent(_waterEventScratch);
      } else if (onSplash && (kind === 'nose_emerge' || kind === 'plunge_entry')) {
        onSplash(x, y, z, intensity);
      }
    };

    for (let i = 0; i < this.dolphins.length; i++) {
      const d = this.dolphins[i];
      d.splashCooldown = Math.max(0, d.splashCooldown - clampedDt);
      d.noseSplashCooldown = Math.max(0, d.noseSplashCooldown - clampedDt);
      d.tailSplashCooldown = Math.max(0, d.tailSplashCooldown - clampedDt);
      if (d.phase === 'submerged_flock') {
        d.surfaceCooldown = Math.max(0, d.surfaceCooldown - clampedDt);
      }

      // Advance along current C1-continuous Cubic Hermite spline segment
      d.spline.elapsed += clampedDt;
      if (d.spline.elapsed >= d.spline.duration) {
        const overshoot = Math.min(d.spline.elapsed - d.spline.duration, clampedDt);
        // Evaluate exact endpoint state (u = 1) for C1 continuity
        evaluateHermiteSegment(d.spline, 1.0, d.pos, d.vel, d.acc);

        // If camera/vessel teleported far away, cleanly relocate submerged inside pod corridor
        const dCorridorSq =
          (d.pos.x - this.podCorridorCenter.x) * (d.pos.x - this.podCorridorCenter.x) +
          (d.pos.z - this.podCorridorCenter.z) * (d.pos.z - this.podCorridorCenter.z);
        if (dCorridorSq > 145 * 145) {
          const rx = this.podCorridorCenter.x + (this.nextRand(d.seed) - 0.5) * 10;
          const rz = this.podCorridorCenter.z + (this.nextRand(d.seed + 5.1) - 0.5) * 10;
          const rw = getWaterHeight(rx, rz, simTime);
          d.pos.set(rx, rw - d.cruiseDepth, rz);
          d.vel.set(_podFwd.x * 6.2, 0, _podFwd.z * 6.2);
          d.phase = 'submerged_flock';
          d.surfaceCooldown = 1.5 + this.nextRand(d.seed + 2.3) * 2.5;
          d.wasNoseAbove = false;
          d.wasAboveWater = false;
          d.wasTailAbove = false;
        }

        this.planNextHermiteSegment(i, simTime, boatSpeed, focusPos, getWaterHeight);
        d.spline.elapsed = Math.min(overshoot, d.spline.duration * 0.5);
      }

      const u = d.spline.elapsed / Math.max(0.05, d.spline.duration);
      evaluateHermiteSegment(d.spline, u, d.pos, d.vel, d.acc);

      // -----------------------------------------------------------------------
      // Multi-Point Anatomical Water-Surface Interaction (Rostrum, Mid-Body, Fluke)
      // -----------------------------------------------------------------------
      const cosP = Math.cos(d.pitch);
      const fwdX = Math.sin(d.heading) * cosP;
      const fwdY = Math.sin(d.pitch);
      const fwdZ = Math.cos(d.heading) * cosP;
      const horizSpeed = Math.max(0.4, Math.hypot(d.vel.x, d.vel.z));

      const noseLen = 1.05 * d.scale;
      const tailLen = 1.08 * d.scale;

      const noseX = d.pos.x + fwdX * noseLen;
      const noseY = d.pos.y + fwdY * noseLen;
      const noseZ = d.pos.z + fwdZ * noseLen;

      const tailX = d.pos.x - fwdX * tailLen;
      const tailY = d.pos.y - fwdY * tailLen;
      const tailZ = d.pos.z - fwdZ * tailLen;

      const liveWaveH = getWaterHeight(d.pos.x, d.pos.z, simTime);
      const noseWaveH = getWaterHeight(noseX, noseZ, simTime);
      const tailWaveH = getWaterHeight(tailX, tailZ, simTime);

      const noseAbove = noseY > noseWaveH - 0.02;
      const isAbove = d.pos.y > liveWaveH - 0.02;
      const tailAbove = tailY > tailWaveH - 0.02;

      // 1) Rostrum emergence (bursting out of wave trough) & head-first plunge re-entry into wave peak
      if (d.noseSplashCooldown <= 0) {
        if (noseAbove && !d.wasNoseAbove) {
          const emergeEnergy = THREE.MathUtils.clamp(
            (d.isBreachArc ? 0.85 : 0.45) + Math.max(0, d.vel.y) * 0.10,
            0.42,
            1.35
          );
          emitWaterEvent(
            'nose_emerge',
            noseX,
            noseWaveH + 0.04,
            noseZ,
            d.vel.x,
            d.vel.y,
            d.vel.z,
            emergeEnergy
          );
          this.spawnRippleRing(
            noseX,
            noseZ,
            simTime,
            d.isBreachArc ? 2.8 : 2.1,
            0.55 * d.scale,
            (d.isBreachArc ? 4.8 : 3.2) * d.scale,
            emergeEnergy * 0.85,
            0,
            d.heading
          );
          this.pushFluidImpulse(
            noseX,
            noseZ,
            1.15 * d.scale,
            0.13 * emergeEnergy,
            0.78 * emergeEnergy,
            0.72 * emergeEnergy,
            0.75
          );
          d.noseSplashCooldown = 0.28;
          d.wetness = 1.0;
        } else if (!noseAbove && d.wasNoseAbove) {
          const impactVy = Math.abs(d.vel.y);
          const plungeEnergy = THREE.MathUtils.clamp(
            (d.isBreachArc ? 1.02 : 0.52) + impactVy * 0.11,
            0.48,
            1.58
          );
          emitWaterEvent(
            'plunge_entry',
            noseX,
            noseWaveH + 0.05,
            noseZ,
            d.vel.x,
            d.vel.y,
            d.vel.z,
            plungeEnergy
          );
          // Primary entry crater + aerated whitewater boil
          this.spawnRippleRing(
            noseX,
            noseZ,
            simTime,
            d.isBreachArc ? 3.6 : 2.5,
            0.65 * d.scale,
            (d.isBreachArc ? 6.4 : 4.0) * d.scale,
            Math.min(1.15, plungeEnergy * 0.95),
            0,
            d.heading
          );
          // Secondary delayed wide capillary ripple wave
          if (d.isBreachArc) {
            this.spawnRippleRing(
              noseX,
              noseZ,
              simTime + 0.16,
              3.2,
              0.9 * d.scale,
              7.2 * d.scale,
              0.72,
              1,
              d.heading + 0.8
            );
          }
          // Deep negative entry crater + outer splash ring directly into GPU shallow-water wake PDE
          this.pushFluidImpulse(
            noseX,
            noseZ,
            1.45 * d.scale,
            -0.18 * plungeEnergy,
            Math.min(1.0, 0.88 * plungeEnergy),
            Math.min(1.0, 0.90 * plungeEnergy),
            1.0
          );
          d.noseSplashCooldown = 0.30;
          d.wetness = 1.0;
        }
      }

      // 2) Tail fluke water-exit whip & re-entry tail-slap burst
      if (d.tailSplashCooldown <= 0) {
        if (tailAbove && !d.wasTailAbove) {
          const tailEnergy = d.isBreachArc ? 0.92 : 0.44;
          emitWaterEvent(
            'tail_exit',
            tailX,
            tailWaveH + 0.04,
            tailZ,
            d.vel.x,
            d.vel.y,
            d.vel.z,
            tailEnergy
          );
          this.spawnRippleRing(
            tailX,
            tailZ,
            simTime,
            2.1,
            0.42 * d.scale,
            3.3 * d.scale,
            tailEnergy * 0.72,
            1,
            d.heading
          );
          this.pushFluidImpulse(
            tailX,
            tailZ,
            0.95 * d.scale,
            0.095 * tailEnergy,
            0.62 * tailEnergy,
            0.65 * tailEnergy,
            0.85
          );
          d.tailSplashCooldown = 0.28;
        } else if (!tailAbove && d.wasTailAbove) {
          const slapEnergy = d.isBreachArc ? 1.05 : 0.55;
          emitWaterEvent(
            'tail_slap',
            tailX,
            tailWaveH + 0.04,
            tailZ,
            d.vel.x,
            d.vel.y,
            d.vel.z,
            slapEnergy
          );
          this.spawnRippleRing(
            tailX,
            tailZ,
            simTime,
            2.6,
            0.50 * d.scale,
            4.5 * d.scale,
            slapEnergy * 0.84,
            1,
            d.heading + 0.4
          );
          this.pushFluidImpulse(
            tailX,
            tailZ,
            1.15 * d.scale,
            -0.13 * slapEnergy,
            0.76 * slapEnergy,
            0.80 * slapEnergy,
            0.95
          );
          d.tailSplashCooldown = 0.30;
        }
      }

      // 3) Airborne wet-body droplet shedding trail during breach arcs
      const clearance = d.pos.y - liveWaveH;
      if (isAbove && clearance > 0.14) {
        d.wetness = Math.max(0.28, d.wetness - clampedDt * 0.55);
        const dripRate = (12.0 + horizSpeed * 1.4) * d.wetness;
        d.dripAccum += clampedDt * dripRate;
        if (d.dripAccum >= 1.0) {
          d.dripAccum -= Math.floor(d.dripAccum);
          emitWaterEvent(
            'air_drip',
            d.pos.x,
            d.pos.y,
            d.pos.z,
            d.vel.x,
            d.vel.y,
            d.vel.z,
            0.55 + d.wetness * 0.55
          );
        }
      } else {
        d.wetness = 1.0;
        d.dripAccum = 0;
      }

      // 4) Dorsal surface-skimming wake ripples, lateral spray & trailing foam streak
      if (Math.abs(clearance) < 0.34 && horizSpeed > 2.4) {
        const skimIntensity = THREE.MathUtils.clamp((1.0 - Math.abs(clearance) / 0.34) * (horizSpeed / 7.2), 0.25, 1.0);
        d.skimAccum += clampedDt * (8.5 + horizSpeed * 0.7);
        if (d.skimAccum >= 1.0) {
          d.skimAccum -= Math.floor(d.skimAccum);
          emitWaterEvent(
            'surface_skim',
            d.pos.x,
            liveWaveH + 0.03,
            d.pos.z,
            d.vel.x,
            d.vel.y,
            d.vel.z,
            skimIntensity
          );
          this.spawnRippleRing(
            d.pos.x,
            d.pos.z,
            simTime,
            1.75,
            0.35 * d.scale,
            2.15 * d.scale,
            skimIntensity * 0.56,
            2,
            d.heading
          );
        }
        // Continuous low-amplitude surface wake groove into GPU shallow-water PDE
        this.pushFluidImpulse(
          d.pos.x,
          d.pos.z,
          0.78 * d.scale,
          0.038 * skimIntensity,
          0.42 * skimIntensity,
          0.48 * skimIntensity,
          0.45
        );
      } else {
        d.skimAccum = 0;
      }

      // 5) Shallow subsurface aerated bubble & vortex boil trail (right before breach & right after dive)
      const subDepth = liveWaveH - d.pos.y;
      if (
        subDepth > 0.16 &&
        subDepth < 1.12 &&
        (d.phase === 'dive_recovery' || d.phase === 'trough_approach')
      ) {
        const depthFade = 1.0 - THREE.MathUtils.smoothstep(subDepth, 0.22, 1.12);
        d.bubbleAccum += clampedDt * (6.5 + depthFade * 5.0);
        if (d.bubbleAccum >= 1.0) {
          d.bubbleAccum -= Math.floor(d.bubbleAccum);
          const boilX = tailX;
          const boilZ = tailZ;
          const boilWaveH = tailWaveH;
          emitWaterEvent(
            'subsurface_bubble',
            boilX,
            boilWaveH + 0.02,
            boilZ,
            d.vel.x,
            0.35,
            d.vel.z,
            0.45 + depthFade * 0.5
          );
          this.spawnRippleRing(
            boilX,
            boilZ,
            simTime,
            2.2,
            0.32 * d.scale,
            1.95 * d.scale,
            0.42 * depthFade,
            2,
            d.heading
          );
        }
      } else {
        d.bubbleAccum = 0;
      }

      d.wasNoseAbove = noseAbove;
      d.wasAboveWater = isAbove;
      d.wasTailAbove = tailAbove;

      // -----------------------------------------------------------------------
      // Exact Spline-Tangent Orientation & Curvature-Driven Banking / Spine Arch
      // -----------------------------------------------------------------------
      const splineYaw = Math.atan2(d.vel.x, d.vel.z);
      const splinePitch = Math.atan2(d.vel.y, horizSpeed);

      const yawDelta = wrapAngleDelta(splineYaw - d.heading);
      d.heading += yawDelta * (1.0 - Math.exp(-15.0 * clampedDt));
      d.pitch = THREE.MathUtils.damp(
        d.pitch,
        THREE.MathUtils.clamp(splinePitch, -0.95, 0.88),
        14.0,
        clampedDt
      );

      // Compute signed lateral acceleration (Up x Forward = local +X port vector) for inward turn banking
      _rightVec.set(d.vel.z / horizSpeed, 0, -d.vel.x / horizSpeed);
      const lateralAcc = d.acc.x * _rightVec.x + d.acc.z * _rightVec.z;
      const bankFromTurn = THREE.MathUtils.clamp(-lateralAcc * 0.065, -0.42, 0.42);
      const targetRoll =
        d.phase === 'surfacing_arc' && d.isBreachArc
          ? d.arcRollBias + bankFromTurn * 0.4
          : bankFromTurn;
      d.roll = THREE.MathUtils.damp(d.roll, targetRoll, 6.5, clampedDt);

      d.root.position.copy(d.pos);
      d.root.rotation.order = 'YXZ';
      d.root.rotation.y = d.heading;
      d.root.rotation.x = -d.pitch;
      d.root.rotation.z = d.roll;

      // Vertical spline curvature bends the articulated spine smoothly into troughs & over breach arcs
      // Negative vertical acceleration (d.acc.y < 0, convex arc apex) -> positive archBias -> negative rot.x bends -Z tail down!
      const archFromCurvature = THREE.MathUtils.clamp(-d.acc.y * 0.032, -0.22, 0.34);

      let tailFreq = 2.15 + horizSpeed * 0.14;
      let tailAmp = 0.23;
      if (d.phase === 'trough_approach') {
        // Powerful acceleration strokes approaching the wave trough for launch
        tailFreq = 3.9;
        tailAmp = 0.31;
      } else if (d.phase === 'surfacing_arc' && isAbove && d.isBreachArc) {
        // Streamlined mid-air glide along the parabolic spline (no artificial flapping in the air)
        tailFreq = 1.25;
        tailAmp = 0.06;
      }

      d.swimPhase += clampedDt * tailFreq * Math.PI * 2;
      const rearWave = Math.sin(d.swimPhase) * (tailAmp * 0.56);
      const flukeWave = Math.sin(d.swimPhase - 0.95) * tailAmp;

      // Negative local X rotation bends -Z tail downward along convex surfacing arcs
      d.rearBodyPivot.rotation.x = rearWave - archFromCurvature * 0.72;
      d.tailPivot.rotation.x = flukeWave - archFromCurvature * 0.48;
      // Lateral peduncle flex following horizontal Hermite spline curvature
      d.rearBodyPivot.rotation.y = THREE.MathUtils.clamp(lateralAcc * 0.028, -0.22, 0.22);
    }

    // -------------------------------------------------------------------------
    // 3. Conform Active Surface Ripple & Foam Rings to Live Rolling Ocean Waves
    // -------------------------------------------------------------------------
    let anyActiveRing = false;
    for (let i = 0; i < MAX_RIPPLE_RINGS; i++) {
      const slot = this.rippleSlots[i];
      if (!slot.active) continue;
      const age = simTime - slot.spawnTime;
      if (age >= slot.life) {
        slot.active = false;
        this.rippleStyleArr[i * 4 + 0] = 0;
        anyActiveRing = true;
        continue;
      }
      anyActiveRing = true;
      const h = getWaterHeight(slot.x, slot.z, simTime);
      const i3 = i * 3;
      this.rippleCenterArr[i3 + 0] = slot.x;
      this.rippleCenterArr[i3 + 1] = h;
      this.rippleCenterArr[i3 + 2] = slot.z;

      if (getWaterNormal) {
        getWaterNormal(slot.x, slot.z, simTime, _surfNormal);
        this.rippleNormArr[i3 + 0] = _surfNormal.x;
        this.rippleNormArr[i3 + 1] = _surfNormal.y;
        this.rippleNormArr[i3 + 2] = _surfNormal.z;
      } else {
        this.rippleNormArr[i3 + 0] = 0;
        this.rippleNormArr[i3 + 1] = 1;
        this.rippleNormArr[i3 + 2] = 0;
      }
    }

    if (anyActiveRing) {
      this.rippleCenterAttr.needsUpdate = true;
      this.rippleNormAttr.needsUpdate = true;
      this.rippleParamsAttr.needsUpdate = true;
      this.rippleStyleAttr.needsUpdate = true;
    }

    const ru = this.rippleMat.uniforms;
    ru.uTime.value = simTime;
    if (sunDir) {
      (ru.uSunDir.value as THREE.Vector3).copy(sunDir);
      const dayFactor = THREE.MathUtils.smoothstep(sunDir.y, -0.08, 0.22);
      const skyLit = 0.22 + 0.78 * dayFactor;
      (ru.uSkyAmbient.value as THREE.Color).setRGB(0.36 * skyLit, 0.56 * skyLit, 0.68 * skyLit);
    }
    if (sunColor) {
      (ru.uSunColor.value as THREE.Color).copy(sunColor);
    }
    this.rippleMesh.visible = !isUnderwater;
  }

  public dispose(): void {
    this.sharedGeometries.forEach((g) => g.dispose());
    this.sharedMaterials.forEach((m) => m.dispose());
    this.rippleGeo.dispose();
    this.rippleMat.dispose();
    this.gulls = [];
    this.dolphins = [];
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
