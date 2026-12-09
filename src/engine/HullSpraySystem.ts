import * as THREE from 'three';
import { SeaStateParameters } from './types';

export type WaterHeightQueryFn = (x: number, z: number, time?: number) => number;

export interface VesselSplashProbe {
  id: string;
  vesselType: 'zodiac';
  sideSign: -1 | 0 | 1; // 0 = bow nose V-fan, -1 = port tube shoulder, +1 = starboard tube shoulder
  active: boolean;
  worldPos: THREE.Vector3;
  forwardDir: THREE.Vector3;
  rightDir: THREE.Vector3;
  speedMs: number;
  pointVerticalVel: number;
  waveHeight: number;
  waveVertVel: number;
  waveSteepness: number;
  waveJacobian: number;
  beamWidth: number;
}

const SEA_SPRAY_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aOrigin;
  attribute vec3 aVelocity;
  attribute vec4 aParams; // x = spawnTime, y = life, z = baseScale, w = kind (0 = crisp droplets, 1 = airy spray veil)
  attribute vec4 aMeta;   // x = seed, y = spinRate, z = impactIntensity, w = opacityScale

  uniform float uTime;
  uniform vec3 uWindVec;
  uniform float uGravity;

  varying vec2 vUv;
  varying float vAgeNorm;
  varying float vKind;
  varying float vSeed;
  varying float vOpacity;
  varying vec3 vWorldPos;

  void main() {
    float spawnTime = aParams.x;
    float life = max(0.05, aParams.y);
    float age = uTime - spawnTime;

    if (age < 0.0 || age >= life || aParams.z <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAgeNorm = 1.0;
      vKind = 0.0;
      vSeed = 0.0;
      vOpacity = 0.0;
      vUv = uv;
      vWorldPos = vec3(0.0);
      return;
    }

    float t = age / life;
    float kind = aParams.w;

    // Realistic ballistic water arc:
    //   kind = 0 -> heavy water droplets: low air drag, full gravity, tight crisp arc back to ocean
    //   kind = 1 -> fine spray mist veil: moderate drag & wind drift, still settles back toward waterline
    float dragK = mix(0.62, 1.85, kind);
    float expTerm = exp(-dragK * age);
    float invK = 1.0 / dragK;
    float dragIntegral = (1.0 - expTerm) * invK;

    vec3 wind = uWindVec * mix(0.22, 0.56, kind);
    vec3 relVel = aVelocity - wind;
    vec3 pos = aOrigin + wind * age + relVel * dragIntegral;

    float grav = uGravity * mix(1.0, 0.66, kind);
    pos.y -= grav * invK * (age - dragIntegral);

    // Subtle localized dispersion for airborne spray veils
    if (kind > 0.5) {
      float turbPhase = aMeta.x * 6.2831 + age * 3.1;
      pos.x += sin(turbPhase) * 0.11 * t;
      pos.z += cos(turbPhase * 1.17) * 0.11 * t;
    }

    // Controlled physical scale envelope (prevents giant smoke-cloud inflation)
    float appearEnv = smoothstep(0.0, 0.08, t);
    float shrinkTail = pow(max(0.0, 1.0 - t), mix(0.35, 0.20, kind));
    float growth = mix(0.78 + t * 0.48, 0.72 + t * 0.92, kind);
    float scale = aParams.z * growth * mix(0.35, 1.0, appearEnv) * max(0.25, shrinkTail);

    // Rotate quad organically in billboard plane
    float angle = aMeta.x * 6.283185 + aMeta.y * age;
    float c = cos(angle);
    float s = sin(angle);
    vec2 localQuad = vec2(
      position.x * c - position.y * s,
      position.x * s + position.y * c
    );

    // Slight streak elongation on crisp ballistic droplet clusters
    localQuad.y *= mix(1.22, 0.88, kind);
    localQuad *= scale;

    // Camera-aligned billboard basis directly from viewMatrix
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 worldPos = pos + camRight * localQuad.x + camUp * localQuad.y;

    vUv = uv;
    vAgeNorm = t;
    vKind = kind;
    vSeed = aMeta.x;
    vOpacity = aMeta.w;
    vWorldPos = worldPos;

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const SEA_SPRAY_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyAmbient;
  uniform float uSeaMistBoost;

  varying vec2 vUv;
  varying float vAgeNorm;
  varying float vKind;
  varying float vSeed;
  varying float vOpacity;
  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    float n = sin(dot(p, vec2(41.0, 289.0)));
    return fract(vec2(262144.0, 32768.0) * n);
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

  // Cellular speckled water-droplet cluster field (renders crisp individual spray drops)
  float dropletSpeckle(vec2 uv, float seed) {
    vec2 g = uv * 4.6 + vec2(seed * 13.7, seed * 7.9);
    vec2 i = floor(g);
    vec2 f = fract(g);
    float minDist = 1.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 neighbor = vec2(float(x), float(y));
        vec2 pt = hash22(i + neighbor);
        float d = length(neighbor + pt - f);
        minDist = min(minDist, d);
      }
    }
    return smoothstep(0.36, 0.09, minDist);
  }

  void main() {
    if (vOpacity <= 0.001 || vAgeNorm >= 1.0) discard;

    vec2 centered = vUv * 2.0 - 1.0;
    float r = length(centered);
    if (r > 1.0) discard;

    float radialMask = smoothstep(1.0, 0.28, r);

    // High-frequency fragmented spray texture:
    //   kind = 0 -> crisp individual water droplets & frothy foam lace (never a solid blob)
    //   kind = 1 -> wispy, broken, low-opacity wet spray veil (never thick white steam/smoke)
    vec2 nUv = vUv * mix(6.8, 4.4, vKind) + vec2(vSeed * 19.1, vSeed * 11.3);
    float n1 = noise2(nUv);
    float n2 = noise2(nUv * 2.4 + vec2(4.1, 2.3));
    float fbm = n1 * 0.58 + n2 * 0.42;

    float drops = dropletSpeckle(vUv, vSeed) * smoothstep(0.95, 0.18, r);
    float foamLace = smoothstep(0.58, 0.86, fbm * radialMask + 0.16 * (1.0 - r));
    float dropletMask = clamp(drops * 0.92 + foamLace * 0.52, 0.0, 1.0);

    float mistBreakup = smoothstep(0.32, 0.88, fbm);
    float mistMask = pow(max(0.0, 1.0 - r * r), 2.15) * (0.28 + mistBreakup * 0.72);

    float shapeAlpha = mix(dropletMask, mistMask, vKind);

    float lifeFade =
      smoothstep(0.0, 0.07, vAgeNorm) *
      pow(max(0.0, 1.0 - vAgeNorm), mix(1.45, 1.95, vKind));

    // Keep mist translucent and airy so overlapping particles look like wet sea spray, not smoke
    float kindAlphaCap = mix(0.68, 0.17 * uSeaMistBoost, vKind);
    float alpha = shapeAlpha * lifeFade * vOpacity * kindAlphaCap;
    if (alpha < 0.015) discard;

    // Physically inspired spray illumination with crisp specular glint & backlit forward scatter
    vec3 V = normalize(cameraPosition - vWorldPos);
    float sunVis = smoothstep(-0.06, 0.14, uSunDir.y);
    float forwardDot = max(0.0, dot(-V, uSunDir));
    float forwardScatter = pow(forwardDot, 5.0) * 0.75 * sunVis;
    float dropGlint = (1.0 - vKind) * drops * (0.18 + forwardScatter * 0.5) * sunVis;

    // Natural wet seawater-tinted shadow + clean sunlit foam highlight (less chalky white)
    vec3 shadowTint = uSkyAmbient * vec3(0.74, 0.84, 0.90);
    vec3 litSpray = shadowTint + uSunColor * (0.50 * sunVis + forwardScatter * 0.65 + dropGlint);
    vec3 finalCol = mix(litSpray, litSpray * vec3(0.96, 1.00, 1.04), vKind * 0.45);

    gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, mix(0.74, 0.28, vKind)));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const _spawnPos = new THREE.Vector3();
const _spawnVel = new THREE.Vector3();

/**
 * GPU-Instanced Sea Spray, Bow-Splash & Hull-Crest Impact Particle Engine.
 *
 * Uses hydrodynamic v^2 speed scaling and genuine wave-slam thresholds so vessels produce
 * crisp, realistic, waterline-hugging droplets at low/cruising speeds and clean outward-peeling
 * bow spray wings at planing speeds—never opaque smoke clouds.
 */
export class HullSpraySystem {
  public readonly mesh: THREE.Mesh;

  private readonly maxParticles: number;
  private geometry: THREE.InstancedBufferGeometry;
  private material: THREE.ShaderMaterial;

  private originArr: Float32Array;
  private velocityArr: Float32Array;
  private paramsArr: Float32Array;
  private metaArr: Float32Array;

  private originAttr: THREE.InstancedBufferAttribute;
  private velocityAttr: THREE.InstancedBufferAttribute;
  private paramsAttr: THREE.InstancedBufferAttribute;
  private metaAttr: THREE.InstancedBufferAttribute;

  private cursor = 0;
  private currentTime = 0;
  private dirty = false;
  private emitTimers = new Map<string, number>();
  private transomSprayAccum = 0;
  private transomChineAccum = 0;
  private splashAudioCooldown = 0;

  constructor(scene: THREE.Scene, maxParticles = 2200) {
    this.maxParticles = Math.max(900, Math.min(3000, maxParticles));

    const baseQuad = new THREE.PlaneGeometry(1, 1);
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.index = baseQuad.index;
    this.geometry.attributes.position = baseQuad.attributes.position;
    this.geometry.attributes.uv = baseQuad.attributes.uv;
    this.geometry.instanceCount = this.maxParticles;

    this.originArr = new Float32Array(this.maxParticles * 3);
    this.velocityArr = new Float32Array(this.maxParticles * 3);
    this.paramsArr = new Float32Array(this.maxParticles * 4);
    this.metaArr = new Float32Array(this.maxParticles * 4);

    // Initialize all instances expired so zero artifacts appear before emission
    for (let i = 0; i < this.maxParticles; i++) {
      this.paramsArr[i * 4 + 0] = -1000;
      this.paramsArr[i * 4 + 1] = 0.1;
      this.paramsArr[i * 4 + 2] = 0;
      this.paramsArr[i * 4 + 3] = 0;
    }

    this.originAttr = new THREE.InstancedBufferAttribute(this.originArr, 3);
    this.velocityAttr = new THREE.InstancedBufferAttribute(this.velocityArr, 3);
    this.paramsAttr = new THREE.InstancedBufferAttribute(this.paramsArr, 4);
    this.metaAttr = new THREE.InstancedBufferAttribute(this.metaArr, 4);

    this.originAttr.setUsage(THREE.DynamicDrawUsage);
    this.velocityAttr.setUsage(THREE.DynamicDrawUsage);
    this.paramsAttr.setUsage(THREE.DynamicDrawUsage);
    this.metaAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('aOrigin', this.originAttr);
    this.geometry.setAttribute('aVelocity', this.velocityAttr);
    this.geometry.setAttribute('aParams', this.paramsAttr);
    this.geometry.setAttribute('aMeta', this.metaAttr);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uWindVec: { value: new THREE.Vector3(4, 0, 0) },
        uGravity: { value: 9.81 },
        uSunDir: { value: new THREE.Vector3(0.4, 0.3, 0.8) },
        uSunColor: { value: new THREE.Color(0xffdfa8) },
        uSkyAmbient: { value: new THREE.Color(0x526b84) },
        uSeaMistBoost: { value: 1.0 },
      },
      vertexShader: SEA_SPRAY_VERT,
      fragmentShader: SEA_SPRAY_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'GPUInstancedSeaSpray';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    scene.add(this.mesh);
  }

  private emitInstance(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    life: number,
    baseScale: number,
    kind: 0 | 1,
    impactIntensity: number,
    opacityScale: number
  ): void {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxParticles;

    const i3 = idx * 3;
    const i4 = idx * 4;

    this.originArr[i3 + 0] = pos.x;
    this.originArr[i3 + 1] = pos.y;
    this.originArr[i3 + 2] = pos.z;

    this.velocityArr[i3 + 0] = vel.x;
    this.velocityArr[i3 + 1] = vel.y;
    this.velocityArr[i3 + 2] = vel.z;

    this.paramsArr[i4 + 0] = this.currentTime;
    this.paramsArr[i4 + 1] = life;
    this.paramsArr[i4 + 2] = baseScale;
    this.paramsArr[i4 + 3] = kind;

    this.metaArr[i4 + 0] = Math.random();
    this.metaArr[i4 + 1] = (Math.random() - 0.5) * (kind === 1 ? 1.1 : 3.0);
    this.metaArr[i4 + 2] = impactIntensity;
    this.metaArr[i4 + 3] = opacityScale;

    this.dirty = true;
  }

  /** On-demand omnidirectional water splash burst */
  public emitBurst(
    origin: THREE.Vector3,
    count: number,
    upSpeed = 2.6,
    spread = 1.3,
    scale = 0.42
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.55;
      const rSpd = spread * (0.42 + Math.random() * 0.72);
      const isMist = i % 4 === 0 ? 1 : 0;

      _spawnPos.set(
        origin.x + Math.cos(ang) * 0.12,
        origin.y + 0.04,
        origin.z + Math.sin(ang) * 0.12
      );
      _spawnVel.set(
        Math.cos(ang) * rSpd,
        upSpeed * (0.52 + Math.random() * 0.62),
        Math.sin(ang) * rSpd
      );

      this.emitInstance(
        _spawnPos,
        _spawnVel,
        (isMist ? 0.62 : 0.44) + Math.random() * 0.30,
        scale * (isMist ? 1.15 : 0.58) * (0.65 + Math.random() * 0.55),
        isMist as 0 | 1,
        0.75,
        isMist ? 0.55 : 0.85
      );
    }
  }

  /**
   * Emits realistic, speed-proportional white foam & droplet spray behind the vessel transom:
   *  - At slow idle/displacement speeds (< 3.5 kt), produces only subtle waterline prop froth
   *  - At cruising & planing speeds (> 6–10 kt), builds a crisp rooster-tail and low chine fans
   */
  public emitTransomWakeSpray(
    dt: number,
    simTime: number,
    transomPos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    rightDir: THREE.Vector3,
    speedMs: number,
    throttle: number,
    rudder: number,
    localWaveHeight: number,
    waveSteepness: number,
    seaState: SeaStateParameters
  ): void {
    const clampedDt = Math.min(0.05, Math.max(0, dt));
    this.currentTime = simTime;

    const absThrottle = Math.abs(throttle);
    // Virtually silent when drifting slowly with minimal throttle
    if (speedMs < 1.1 && absThrottle < 0.16) return;

    // Quadratic speed-energy curve (hydrodynamic spray scales with v^2, not linearly at slow crawl)
    const speedLinear = THREE.MathUtils.clamp((speedMs - 0.85) / 8.8, 0, 1.25);
    const speedQuad = speedLinear * speedLinear;
    const throttleWash = Math.max(0, absThrottle - 0.12) * 0.42;
    const propEnergy = THREE.MathUtils.clamp(speedQuad * 0.95 + speedLinear * 0.24 + throttleWash, 0, 1.35);

    // Restrained wave-height modulation so storm waves don't blow up transom foam into clouds
    const waveHeightMod = THREE.MathUtils.clamp(
      0.78 + Math.min(0.45, seaState.significantWaveHeight * 0.08) + Math.min(0.22, waveSteepness * 0.25),
      0.75,
      1.38
    );

    const totalEnergy = propEnergy * waveHeightMod;
    if (totalEnergy < 0.09) return;

    // 1. Central Outboard/Propeller Aerated Froth & Rooster-Tail Droplets
    const propRate = 4 + totalEnergy * 34;
    this.transomSprayAccum += clampedDt * propRate;
    const propCount = Math.min(12, Math.floor(this.transomSprayAccum));
    this.transomSprayAccum -= propCount;

    const thrustLateralBias = THREE.MathUtils.clamp(rudder * 0.36, -0.42, 0.42);
    const foamMod = THREE.MathUtils.clamp(0.75 + seaState.foamIntensity * 0.22, 0.75, 1.25);

    for (let i = 0; i < propCount; i++) {
      // Mostly crisp aerated droplets (72%), light translucent mist only (28%)
      const isMist: 0 | 1 = Math.random() < 0.28 ? 1 : 0;
      const latSpread = (Math.random() - 0.5) * (0.36 + speedLinear * 0.22);
      const aftOffset = 0.20 + Math.random() * 0.48;

      _spawnPos
        .copy(transomPos)
        .addScaledVector(forwardDir, -aftOffset)
        .addScaledVector(rightDir, latSpread);
      _spawnPos.y = Math.max(localWaveHeight + 0.02, transomPos.y + 0.02 + Math.random() * 0.08);

      const aftSpd = (0.75 + propEnergy * 2.1 + speedMs * 0.16) * (0.65 + Math.random() * 0.55);
      const sideSpd =
        latSpread * 1.4 +
        thrustLateralBias * aftSpd * 0.55 +
        (Math.random() - 0.5) * (0.38 + totalEnergy * 0.35);
      // Low, realistic waterline rooster-tail arc (0.3–1.6 m/s upward, never sky-high)
      const upSpd =
        (0.28 + propEnergy * 1.15) *
        (isMist ? 0.72 : 1.05) *
        (0.58 + Math.random() * 0.58);

      _spawnVel
        .set(0, upSpd, 0)
        .addScaledVector(forwardDir, -aftSpd)
        .addScaledVector(rightDir, sideSpd);

      const life =
        (isMist ? 0.48 : 0.34) +
        Math.random() * (isMist ? 0.32 : 0.24) +
        Math.min(0.18, totalEnergy * 0.10);
      const baseScale =
        (isMist ? 0.32 : 0.17) *
        (0.68 + Math.min(0.65, totalEnergy * 0.38)) *
        (0.72 + Math.random() * 0.48);
      const opacity = THREE.MathUtils.clamp(
        (0.32 + propEnergy * 0.34) * foamMod * (isMist ? 0.72 : 1.0),
        0.22,
        0.82
      );

      this.emitInstance(_spawnPos, _spawnVel, life, baseScale, isMist, totalEnergy, opacity);
    }

    // 2. Twin Transom Chine Spray Peels (only appear once hull builds genuine headway > 3.2 m/s / ~6.2 kt)
    if (speedMs > 3.2) {
      const chineNorm = THREE.MathUtils.clamp((speedMs - 3.2) / 6.5, 0, 1.15);
      const chineEnergy = chineNorm * chineNorm * waveHeightMod;
      const chineRate = 3 + chineEnergy * 22;
      this.transomChineAccum += clampedDt * chineRate;
      const chineCount = Math.min(8, Math.floor(this.transomChineAccum));
      this.transomChineAccum -= chineCount;

      for (let k = 0; k < chineCount; k++) {
        const side = (k & 1) === 0 ? 1 : -1;
        const isMist: 0 | 1 = Math.random() < 0.22 ? 1 : 0;

        _spawnPos
          .copy(transomPos)
          .addScaledVector(rightDir, side * (0.76 + Math.random() * 0.12))
          .addScaledVector(forwardDir, -(0.05 + Math.random() * 0.36));
        _spawnPos.y = Math.max(localWaveHeight + 0.02, transomPos.y + 0.03 + Math.random() * 0.07);

        const outSpd = (0.75 + chineEnergy * 1.35) * (0.70 + Math.random() * 0.48);
        const aftSpd = (0.55 + speedMs * 0.16) * (0.65 + Math.random() * 0.42);
        const upSpd = (0.36 + chineEnergy * 0.85) * (0.65 + Math.random() * 0.50);

        _spawnVel
          .set(0, upSpd, 0)
          .addScaledVector(rightDir, side * outSpd)
          .addScaledVector(forwardDir, -aftSpd);

        const life = (isMist ? 0.44 : 0.34) + Math.random() * 0.26;
        const baseScale =
          (isMist ? 0.28 : 0.15) *
          (0.75 + chineEnergy * 0.34) *
          (0.75 + Math.random() * 0.42);
        const opacity = THREE.MathUtils.clamp(
          (0.28 + chineEnergy * 0.32) * foamMod * (isMist ? 0.65 : 1.0),
          0.20,
          0.76
        );

        this.emitInstance(_spawnPos, _spawnVel, life, baseScale, isMist, chineEnergy, opacity);
      }
    }
  }

  /**
   * Evaluates wave-crest bow impacts using live `getWaterHeight` queries and `seaState`
   * parameters instead of speed alone:
   * - Calm / flat seas produce only minimal, low waterline micro-spray even at cruising speed.
   * - Slicing or slamming into rising wave crests (detected via local wave elevation, crest
   *   convexity, oncoming wave-face slope, and vertical closing speed from `getWaterHeight`)
   *   triggers distinct, larger, energetic bow-spray arcs.
   */
  public update(
    dt: number,
    simTime: number,
    seaState: SeaStateParameters,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    isUnderwater: boolean,
    probes: VesselSplashProbe[],
    getWaterHeight?: WaterHeightQueryFn
  ): number {
    const clampedDt = Math.min(0.05, dt);
    this.currentTime = simTime;
    this.splashAudioCooldown = Math.max(0, this.splashAudioCooldown - clampedDt);

    // 1. Capped wind advection (prevents storm gusts from smearing spray into huge clouds)
    const windRad = THREE.MathUtils.degToRad(seaState.windDirection);
    const windSpeed = seaState.windSpeed;
    const advectedWind = Math.min(9.5, windSpeed * 0.42);
    const windX = Math.cos(windRad) * advectedWind;
    const windZ = Math.sin(windRad) * advectedWind;

    // Sea-state roughness regime [0 = glassy/calm water .. 1 = heavy swell / storm]
    const effectiveHs = seaState.significantWaveHeight + seaState.swellHeight * 0.42;
    const hsRoughness = THREE.MathUtils.smoothstep(effectiveHs, 0.22, 2.85);
    const chopRoughness = THREE.MathUtils.smoothstep(seaState.choppiness, 0.35, 1.45);
    const windRoughness = THREE.MathUtils.smoothstep(windSpeed, 2.5, 18.0);
    const seaRoughness = THREE.MathUtils.clamp(
      hsRoughness * 0.62 + chopRoughness * 0.22 + windRoughness * 0.16,
      0,
      1
    );

    const windMod = THREE.MathUtils.clamp(windSpeed / 14.0, 0.15, 1.35);
    const foamMod = THREE.MathUtils.clamp(0.70 + seaState.foamIntensity * 0.26, 0.68, 1.28);

    // Calm water suppresses baseline emission strongly (~0.32x); rough seas amplify crest slams (~1.55x)
    const seaStateMod = THREE.MathUtils.lerp(0.32, 1.55, seaRoughness);

    let audioSlamIntensity = 0;

    // 2. Evaluate Live Wave-Crest Collisions via getWaterHeight + SeaState
    const sampleStep = 1.35; // meters fore/aft for local oncoming slope & crest peak curvature
    const dtDeriv = 0.04;

    for (let i = 0; i < probes.length; i++) {
      const pr = probes[i];
      if (!pr.active) continue;

      const px = pr.worldPos.x;
      const pz = pr.worldPos.z;

      // Sample live ocean surface topology directly via getWaterHeight when available
      let localWaveH = pr.waveHeight;
      let surfaceRiseVel = pr.waveVertVel;
      let oncomingSlope = 0;
      let crestCurvature = 0;

      if (getWaterHeight) {
        localWaveH = getWaterHeight(px, pz, simTime);
        const hPrev = getWaterHeight(px, pz, Math.max(0, simTime - dtDeriv));
        surfaceRiseVel = (localWaveH - hPrev) / dtDeriv;

        const hAhead = getWaterHeight(
          px + pr.forwardDir.x * sampleStep,
          pz + pr.forwardDir.z * sampleStep,
          simTime
        );
        const hBack = getWaterHeight(
          px - pr.forwardDir.x * sampleStep,
          pz - pr.forwardDir.z * sampleStep,
          simTime
        );

        // Positive when bow is heading straight into a rising oncoming wave face
        oncomingSlope = Math.max(0, (hAhead - localWaveH) / sampleStep);
        // Positive on convex wave crest peaks, negative inside troughs
        crestCurvature = Math.max(0, localWaveH - 0.5 * (hAhead + hBack));
      }

      // Waterline impact zone: bow/chine must actually intersect the surface skin
      const immersion = localWaveH - pr.worldPos.y;
      const inSurfaceContact = immersion > -0.16 && immersion < 1.35;
      if (!inSurfaceContact) continue;

      // Normalized crest prominence: near 0 in troughs or flat calm sea, rises sharply on wave peaks
      const crestRefH = Math.max(0.28, effectiveHs * 0.42);
      const crestElevation = THREE.MathUtils.clamp(
        (localWaveH - effectiveHs * 0.08) / crestRefH,
        0,
        1.45
      );
      const curvatureBoost = THREE.MathUtils.clamp(crestCurvature / 0.16, 0, 1.1);
      const breakingBoost =
        THREE.MathUtils.clamp(pr.waveSteepness * 0.75, 0, 0.7) +
        THREE.MathUtils.clamp(1.0 - pr.waveJacobian, 0, 0.85) * 0.55;

      // Combined crest-presence score [0 in calm/trough .. ~1.5 on steep breaking crest]
      const crestPresence = THREE.MathUtils.clamp(
        (crestElevation * 0.65 + curvatureBoost * 0.35 + oncomingSlope * 0.85) *
          (0.35 + 0.65 * seaRoughness) +
          breakingBoost * 0.25 * seaRoughness,
        0,
        1.55
      );

      // Material-derivative closing speed into the oncoming wave face: Dh/Dt - v_hull_y
      const faceClosingVel = Math.max(
        0,
        surfaceRiseVel - pr.pointVerticalVel + oncomingSlope * pr.speedMs * 0.85
      );

      // A. Wave-Crest Impact Energy (primary driver of big bow-spray bursts)
      //    Requires genuine crest contact + closing impact velocity (scaled by headway & sea state)
      const motionGate = THREE.MathUtils.clamp(0.25 + pr.speedMs / 4.8, 0.25, 1.35);
      const slamThreshold = THREE.MathUtils.lerp(1.25, 0.78, seaRoughness);
      const crestImpactEnergy =
        Math.max(0, faceClosingVel - slamThreshold) *
        (0.45 + crestPresence * 0.92) *
        motionGate;

      // B. Steady Bow-Slicing Spray (strictly minimal in calm water, scales up when cutting choppy crests)
      const speedAboveThresh = Math.max(0, pr.speedMs - 2.4);
      const speedNorm = THREE.MathUtils.clamp(speedAboveThresh / 7.8, 0, 1.3);
      const immersionWeight = THREE.MathUtils.clamp((immersion + 0.16) / 0.52, 0.2, 1.0);
      // In glassy/calm water (seaRoughness ~0, crestPresence ~0), steady slice factor is only ~0.16!
      const calmVsCrestFactor = 0.16 + 0.34 * seaRoughness + 0.72 * crestPresence;
      const steadySliceEnergy = speedNorm * speedNorm * calmVsCrestFactor * immersionWeight;

      const totalEnergy = Math.min(2.1, (crestImpactEnergy + steadySliceEnergy) * seaStateMod);
      const crestBurstRatio = THREE.MathUtils.clamp(
        crestImpactEnergy / Math.max(0.18, crestImpactEnergy + steadySliceEnergy),
        0,
        1
      );

      if (totalEnergy > 0.055) {
        const prevTimer = this.emitTimers.get(pr.id) ?? 0;
        const stationGain = pr.sideSign === 0 ? 1.05 : 0.68;

        // Emission rate stays sparse in calm water (~2-6/s) and surges cleanly on wave-crest slams
        const rate =
          (totalEnergy * (14 + 18 * crestBurstRatio) +
            totalEnergy * totalEnergy * (8 + 14 * crestBurstRatio)) *
          stationGain;
        let accum = prevTimer + clampedDt * rate;
        const maxBurstPerStep = Math.round(THREE.MathUtils.lerp(4, 13, crestBurstRatio));
        const emitCount = Math.min(maxBurstPerStep, Math.floor(accum));
        accum -= emitCount;
        this.emitTimers.set(pr.id, accum);

        if (crestImpactEnergy * seaStateMod > 0.62 && this.splashAudioCooldown <= 0) {
          audioSlamIntensity = Math.max(
            audioSlamIntensity,
            Math.min(1.0, crestImpactEnergy * seaStateMod * 0.55)
          );
          this.splashAudioCooldown = 0.58;
        }

        for (let k = 0; k < emitCount; k++) {
          const side = pr.sideSign !== 0 ? pr.sideSign : (k & 1) === 0 ? 1 : -1;
          const jitter = Math.random();

          // Mostly crisp water droplets; light translucent spray veils appear slightly more on crest impacts
          const mistChance = THREE.MathUtils.clamp(
            0.12 + windMod * 0.08 + crestBurstRatio * 0.12,
            0.10,
            0.32
          );
          const isMist: 0 | 1 = Math.random() < mistChance ? 1 : 0;

          // Spawn tightly along the bow stem & flared chine waterline
          const lateralOff =
            pr.sideSign === 0
              ? side * pr.beamWidth * (0.14 + jitter * 0.22)
              : side * (0.04 + jitter * 0.16);
          const foreOff = (jitter - 0.5) * (0.36 + crestBurstRatio * 0.22);

          _spawnPos
            .copy(pr.worldPos)
            .addScaledVector(pr.rightDir, lateralOff)
            .addScaledVector(pr.forwardDir, foreOff);
          _spawnPos.y = Math.max(localWaveH + 0.02, pr.worldPos.y + 0.02 + jitter * 0.08);

          // Calm water: low, compact waterline peel. Wave crest impact: taller, wider energetic spray arc.
          const crestEnergyBoost = 1.0 + crestBurstRatio * 0.58;
          const outSpd =
            (0.68 + totalEnergy * 1.38) * crestEnergyBoost * (0.68 + Math.random() * 0.52);
          const upSpd =
            (0.36 + totalEnergy * 1.22 + Math.min(1.35, Math.max(0, faceClosingVel - 0.85) * 0.42)) *
            (0.75 + crestBurstRatio * 0.55) *
            (isMist ? 0.78 : 1.05) *
            (0.62 + Math.random() * 0.54);
          const fwdCarry = pr.speedMs * (0.10 + Math.random() * 0.16) - 0.30;

          _spawnVel
            .set(0, upSpd, 0)
            .addScaledVector(pr.rightDir, side * outSpd)
            .addScaledVector(pr.forwardDir, fwdCarry);

          // Calm water droplets settle quickly; crest-impact arcs linger slightly longer before falling back
          const life =
            (isMist ? 0.44 : 0.32) +
            crestBurstRatio * 0.16 +
            Math.random() * (isMist ? 0.28 : 0.22) +
            Math.min(0.18, totalEnergy * 0.08);

          // Compact fine droplets in calm water; noticeably fuller spray sheets on crest impacts (never giant clouds)
          const baseScale =
            (isMist ? 0.24 : 0.13) *
            (0.72 + crestBurstRatio * 0.34 + Math.min(0.55, totalEnergy * 0.30)) *
            (0.74 + Math.random() * 0.46);

          const opacityScale = THREE.MathUtils.clamp(
            (0.24 + totalEnergy * 0.34 + crestBurstRatio * 0.14) *
              foamMod *
              (isMist ? 0.65 : 1.0),
            0.18,
            0.86
          );

          this.emitInstance(_spawnPos, _spawnVel, life, baseScale, isMist, totalEnergy, opacityScale);
        }
      }
    }

    // 3. Upload Dirty GPU Instance Buffers Only When Particles Were Spawned
    if (this.dirty) {
      this.originAttr.needsUpdate = true;
      this.velocityAttr.needsUpdate = true;
      this.paramsAttr.needsUpdate = true;
      this.metaAttr.needsUpdate = true;
      this.dirty = false;
    }

    // 4. Sync GPU Shader Uniforms (Time, Horizontal Wind Drift, Lighting)
    const u = this.material.uniforms;
    u.uTime.value = simTime;
    // Zero artificial upward wind lift so sea spray falls back into the ocean naturally
    (u.uWindVec.value as THREE.Vector3).set(windX, 0.0, windZ);
    (u.uSunDir.value as THREE.Vector3).copy(sunDir);
    (u.uSunColor.value as THREE.Color).copy(sunColor);

    const dayFactor = THREE.MathUtils.smoothstep(sunDir.y, -0.08, 0.22);
    const skyLit = 0.18 + 0.82 * dayFactor * (1.0 - seaState.cloudCoverage * 0.38);
    (u.uSkyAmbient.value as THREE.Color).setRGB(0.42 * skyLit, 0.56 * skyLit, 0.70 * skyLit);
    u.uSeaMistBoost.value = THREE.MathUtils.clamp(0.80 + seaState.foamIntensity * 0.20, 0.75, 1.18);

    this.mesh.visible = !isUnderwater;
    return audioSlamIntensity;
  }

  /**
   * Emits a localized omnidirectional splash crown (used for breaching dolphins & sea wildlife).
   */
  public emitPointSplash(x: number, y: number, z: number, intensity = 0.9): void {
    const count = Math.min(18, Math.max(7, Math.round(11 * intensity)));
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const rad = 0.10 + Math.random() * 0.34;
      const isMist: 0 | 1 = i % 4 === 0 ? 1 : 0;
      _spawnPos.set(x + Math.cos(ang) * rad, y + Math.random() * 0.10, z + Math.sin(ang) * rad);
      const outSpd = (0.85 + Math.random() * 1.25) * intensity;
      const upSpd = (1.45 + Math.random() * 1.85) * intensity;
      _spawnVel.set(Math.cos(ang) * outSpd, upSpd, Math.sin(ang) * outSpd);

      const life = (isMist ? 0.58 : 0.44) + Math.random() * 0.28;
      const scale = (isMist ? 0.36 : 0.20) * (0.75 + Math.random() * 0.48) * Math.min(1.2, intensity);
      this.emitInstance(_spawnPos, _spawnVel, life, scale, isMist, intensity * 0.9, isMist ? 0.58 : 0.82);
    }
  }

  /**
   * High-fidelity directional dolphin-water interaction particle bursts:
   * - 'nose_emerge': forward-swept water sheet bursting off rostrum & flanks as dolphin launches
   * - 'plunge_entry': two-stage splash crown + taller central cavity-collapse rebound plume
   * - 'tail_exit': whipping droplet fan flung off exiting crescent tail flukes
   * - 'tail_slap': crisp flat-water slap burst radiating outward from fluke impact
   * - 'surface_skim': low lateral foam curls as dorsal fin & back slice the wave surface
   * - 'air_drip': glistening water droplets & light mist shedding off wet body mid-breach
   * - 'subsurface_bubble': rising aerated whitewater bubble boil behind shallow diving dolphin
   */
  public emitDolphinInteraction(
    kind:
      | 'nose_emerge'
      | 'plunge_entry'
      | 'tail_exit'
      | 'tail_slap'
      | 'surface_skim'
      | 'air_drip'
      | 'subsurface_bubble',
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    intensity: number,
    simTime?: number
  ): void {
    if (simTime !== undefined) {
      this.currentTime = simTime;
    }

    const clampedInt = THREE.MathUtils.clamp(intensity, 0.2, 1.85);
    const hSpd = Math.hypot(vx, vz);
    const fx = hSpd > 0.1 ? vx / hSpd : 0;
    const fz = hSpd > 0.1 ? vz / hSpd : 1;
    // Right vector in XZ plane
    const rx = -fz;
    const rz = fx;

    if (kind === 'nose_emerge') {
      // Forward-peeling water veil & upward droplet fan carried by emergence momentum
      const count = Math.min(28, Math.max(10, Math.round(16 * clampedInt)));
      for (let i = 0; i < count; i++) {
        const isMist: 0 | 1 = i % 4 === 0 ? 1 : 0;
        const side = (i & 1) === 0 ? 1 : -1;
        const fanAng = (Math.random() - 0.5) * 1.45;
        const lateral = side * (0.14 + Math.random() * 0.34);
        const fore = (Math.random() - 0.3) * 0.45;

        _spawnPos.set(
          x + rx * lateral + fx * fore,
          y + 0.03 + Math.random() * 0.14,
          z + rz * lateral + fz * fore
        );

        const outSpd = (0.75 + Math.random() * 1.35) * clampedInt;
        const fwdCarry = hSpd * (0.28 + Math.random() * 0.24) + Math.cos(fanAng) * 0.65 * clampedInt;
        const upSpd =
          (1.45 + Math.max(0, vy) * 0.42 + Math.random() * 1.55) *
          clampedInt *
          (isMist ? 0.78 : 1.05);

        _spawnVel.set(
          fx * fwdCarry + rx * side * outSpd,
          upSpd,
          fz * fwdCarry + rz * side * outSpd
        );

        const life = (isMist ? 0.62 : 0.46) + Math.random() * 0.28;
        const scale = (isMist ? 0.36 : 0.18) * (0.72 + Math.random() * 0.48) * Math.min(1.25, clampedInt);
        this.emitInstance(
          _spawnPos,
          _spawnVel,
          life,
          scale,
          isMist,
          clampedInt,
          isMist ? 0.52 : 0.88
        );
      }
      return;
    }

    if (kind === 'plunge_entry') {
      // Stage A: Expanding angled splash crown around the entry crater
      const crownCount = Math.min(34, Math.max(14, Math.round(22 * clampedInt)));
      for (let i = 0; i < crownCount; i++) {
        const ang = (i / crownCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.32;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const isMist: 0 | 1 = i % 4 === 0 ? 1 : 0;
        const rad = 0.16 + Math.random() * 0.38;

        _spawnPos.set(x + cosA * rad, y + 0.03 + Math.random() * 0.10, z + sinA * rad);

        const outSpd = (1.15 + Math.random() * 1.65) * clampedInt;
        const upSpd =
          (1.65 + Math.abs(vy) * 0.34 + Math.random() * 1.95) *
          clampedInt *
          (isMist ? 0.80 : 1.08);
        const fwdBias = hSpd * 0.14;

        _spawnVel.set(
          cosA * outSpd + fx * fwdBias,
          upSpd,
          sinA * outSpd + fz * fwdBias
        );

        const life = (isMist ? 0.72 : 0.54) + Math.random() * 0.34;
        const scale = (isMist ? 0.44 : 0.22) * (0.76 + Math.random() * 0.52) * Math.min(1.35, clampedInt);
        this.emitInstance(
          _spawnPos,
          _spawnVel,
          life,
          scale,
          isMist,
          clampedInt * 1.15,
          isMist ? 0.62 : 0.90
        );
      }

      // Stage B: Tall central Worley/cavity-collapse rebound geyser shooting straight up
      const plumeCount = Math.min(14, Math.max(5, Math.round(8 * clampedInt)));
      for (let j = 0; j < plumeCount; j++) {
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.random() * 0.18;
        const isMist: 0 | 1 = j % 3 === 0 ? 1 : 0;

        _spawnPos.set(x + Math.cos(ang) * rad, y + 0.06 + Math.random() * 0.14, z + Math.sin(ang) * rad);
        const outSpd = (0.22 + Math.random() * 0.55) * clampedInt;
        const upSpd = (2.6 + Math.abs(vy) * 0.44 + Math.random() * 1.95) * clampedInt;

        _spawnVel.set(
          Math.cos(ang) * outSpd + fx * hSpd * 0.08,
          upSpd,
          Math.sin(ang) * outSpd + fz * hSpd * 0.08
        );

        const life = (isMist ? 0.78 : 0.60) + Math.random() * 0.28;
        const scale = (isMist ? 0.42 : 0.20) * (0.8 + Math.random() * 0.45) * Math.min(1.3, clampedInt);
        this.emitInstance(
          _spawnPos,
          _spawnVel,
          life,
          scale,
          isMist,
          clampedInt * 1.2,
          isMist ? 0.56 : 0.88
        );
      }
      return;
    }

    if (kind === 'tail_exit' || kind === 'tail_slap') {
      const isSlap = kind === 'tail_slap';
      const count = Math.min(20, Math.max(7, Math.round((isSlap ? 15 : 11) * clampedInt)));
      for (let i = 0; i < count; i++) {
        const isMist: 0 | 1 = i % 4 === 0 ? 1 : 0;
        const side = (Math.random() - 0.5) * 2.0;
        _spawnPos.set(
          x + rx * side * 0.34,
          y + 0.03 + Math.random() * 0.08,
          z + rz * side * 0.34
        );
        const latSpd = side * (isSlap ? 1.55 : 0.95) * (0.65 + Math.random() * 0.55) * clampedInt;
        const aftSpd = (isSlap ? -0.45 : -1.15) * (0.55 + Math.random() * 0.65) * clampedInt;
        const upSpd = (isSlap ? 1.55 : 1.95) * (0.62 + Math.random() * 0.65) * clampedInt;

        _spawnVel.set(
          rx * latSpd + fx * (aftSpd + hSpd * 0.18),
          upSpd,
          rz * latSpd + fz * (aftSpd + hSpd * 0.18)
        );

        const life = (isMist ? 0.52 : 0.38) + Math.random() * 0.24;
        const scale = (isMist ? 0.32 : 0.16) * (0.72 + Math.random() * 0.45) * Math.min(1.2, clampedInt);
        this.emitInstance(
          _spawnPos,
          _spawnVel,
          life,
          scale,
          isMist,
          clampedInt,
          isMist ? 0.48 : 0.84
        );
      }
      return;
    }

    if (kind === 'air_drip') {
      // Fine silver water droplets & light mist streaming off the wet dolphin in mid-air
      const count = Math.min(4, Math.max(1, Math.round(2.4 * clampedInt)));
      for (let i = 0; i < count; i++) {
        const isMist: 0 | 1 = i === 0 && Math.random() < 0.32 ? 1 : 0;
        const jitterLat = (Math.random() - 0.5) * 0.34;
        const jitterLon = (Math.random() - 0.5) * 0.95;
        _spawnPos.set(
          x + rx * jitterLat + fx * jitterLon,
          y - 0.04 + (Math.random() - 0.5) * 0.18,
          z + rz * jitterLat + fz * jitterLon
        );
        _spawnVel.set(
          vx * (0.36 + Math.random() * 0.22) + (Math.random() - 0.5) * 0.55,
          vy * 0.32 - 0.35 + (Math.random() - 0.5) * 0.45,
          vz * (0.36 + Math.random() * 0.22) + (Math.random() - 0.5) * 0.55
        );

        const life = (isMist ? 0.44 : 0.34) + Math.random() * 0.20;
        const scale = (isMist ? 0.24 : 0.115) * (0.72 + Math.random() * 0.45);
        this.emitInstance(
          _spawnPos,
          _spawnVel,
          life,
          scale,
          isMist,
          clampedInt * 0.65,
          isMist ? 0.34 : 0.78
        );
      }
      return;
    }

    if (kind === 'surface_skim') {
      // Crisp lateral waterline curls peeling off the dolphin's back/dorsal fin
      const count = Math.min(5, Math.max(2, Math.round(3.2 * clampedInt)));
      for (let i = 0; i < count; i++) {
        const side = (i & 1) === 0 ? 1 : -1;
        const isMist: 0 | 1 = Math.random() < 0.25 ? 1 : 0;
        _spawnPos.set(
          x + rx * side * (0.16 + Math.random() * 0.16),
          y + 0.02 + Math.random() * 0.06,
          z + rz * side * (0.16 + Math.random() * 0.16)
        );
        const outSpd = (0.55 + Math.random() * 0.75) * clampedInt;
        const upSpd = (0.48 + Math.random() * 0.65) * clampedInt;
        _spawnVel.set(
          rx * side * outSpd + fx * hSpd * 0.18,
          upSpd,
          rz * side * outSpd + fz * hSpd * 0.18
        );

        const life = (isMist ? 0.42 : 0.30) + Math.random() * 0.18;
        const scale = (isMist ? 0.26 : 0.13) * (0.75 + Math.random() * 0.4);
        this.emitInstance(
          _spawnPos,
          _spawnVel,
          life,
          scale,
          isMist,
          clampedInt * 0.7,
          isMist ? 0.38 : 0.74
        );
      }
      return;
    }

    // 'subsurface_bubble': gentle whitewater froth/bubble boil rising to surface behind shallow swimmer
    const bCount = Math.min(4, Math.max(1, Math.round(2.2 * clampedInt)));
    for (let i = 0; i < bCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.random() * 0.28;
      const isMist: 0 | 1 = i % 2 === 0 ? 1 : 0;
      _spawnPos.set(x + Math.cos(ang) * rad, y + 0.015 + Math.random() * 0.04, z + Math.sin(ang) * rad);
      _spawnVel.set(
        Math.cos(ang) * 0.26 + fx * hSpd * 0.08,
        0.24 + Math.random() * 0.36,
        Math.sin(ang) * 0.26 + fz * hSpd * 0.08
      );
      const life = (isMist ? 0.56 : 0.36) + Math.random() * 0.24;
      const scale = (isMist ? 0.30 : 0.13) * (0.7 + Math.random() * 0.42);
      this.emitInstance(
        _spawnPos,
        _spawnVel,
        life,
        scale,
        isMist,
        clampedInt * 0.55,
        isMist ? 0.32 : 0.62
      );
    }
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
