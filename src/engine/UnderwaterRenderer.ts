import * as THREE from 'three';
import { WATER_OPTICAL_PROFILES, resolveWaterClarityOptics } from './SeaStatePresets';
import { SeaStateParameters, WaterClarityOptics } from './types';
import { WaveCascades } from './WaveCascades';

export interface CausticsSyncState {
  /** Accumulated glitch-free animation phase driven by sea-state wave frequency */
  phase: number;
  /** Instantaneous effective wave frequency (rad/s) combining peak gravity waves & wind capillaries */
  waveFreq: number;
  /** Normalized caustic spatial scale multiplier (higher frequency / choppier waves -> finer cells) */
  spatialScale: number;
  /** Synchronized caustic focusing intensity governed by wave energy, sun angle & absorption */
  intensity: number;
  /** Filament sharpness exponent (high in crisp low-absorption water, softer in turbid/deep water) */
  sharpness: number;
  /** Horizontal wind/wave propagation unit vector */
  dirX: number;
  dirZ: number;
}

/**
 * Derives physically synchronized underwater caustics parameters from live sea-state
 * wave frequency (Tp, wind speed, choppiness) and Beer-Lambert light absorption.
 */
export function computeCausticsSync(
  params: SeaStateParameters,
  opt: WaterClarityOptics,
  sunElevationSin: number,
  out: CausticsSyncState
): CausticsSyncState {
  // 1. Dominant gravity-wave angular frequency: omega_p = 2*pi / Tp (rad/s)
  //    Tp = 2.2 s (steep wind chop) -> ~2.85 rad/s; Tp = 16 s (long swell) -> ~0.39 rad/s
  const tp = Math.max(2.0, params.peakWavePeriod);
  const peakOmega = (Math.PI * 2.0) / tp;

  // High-frequency wind/capillary surface ripples accelerate caustic shimmer
  const capillaryBoost = THREE.MathUtils.clamp(
    params.windSpeed * 0.085 + params.choppiness * 0.35,
    0.05,
    2.4
  );
  const effectiveFreq = THREE.MathUtils.clamp(
    peakOmega * 0.58 + capillaryBoost * 0.52,
    0.32,
    3.6
  );

  // Higher frequency waves create denser, tighter caustic lens webs; long swells create broad ribbons
  const spatialScale = THREE.MathUtils.clamp(
    0.72 + (effectiveFreq - 0.5) * 0.34 + params.choppiness * 0.14,
    0.65,
    1.85
  );

  // 2. Wave lens-focusing power: glassy flat water has weak lensing; moderate ripples focus crisply;
  //    violent foam-covered storm seas scatter & diffuse direct sunlight lensing
  const waveEnergy = THREE.MathUtils.clamp(
    params.significantWaveHeight * 0.85 + params.choppiness * 0.45 + params.windSpeed * 0.05,
    0.06,
    3.5
  );
  const waveFocusing =
    THREE.MathUtils.smoothstep(waveEnergy, 0.04, 0.65) *
    (1.0 - THREE.MathUtils.smoothstep(waveEnergy, 1.9, 3.8) * 0.32);

  // 3. Light absorption & atmospheric clarity coupling:
  //    Mean RGB absorption coefficient (m^-1) + Beer-Lambert absorption length
  const meanAbs = (opt.absorption[0] + opt.absorption[1] + opt.absorption[2]) / 3.0;
  const absorptionClarity = Math.exp(-meanAbs * 1.15) * THREE.MathUtils.clamp(opt.absorptionLength / 16.0, 0.18, 1.45);
  const directSunVis =
    THREE.MathUtils.smoothstep(sunElevationSin, -0.02, 0.18) *
    (1.0 - params.cloudCoverage * 0.68) *
    (1.0 - params.rainIntensity * 0.42);

  const intensity = THREE.MathUtils.clamp(
    (0.32 + 1.15 * waveFocusing) *
      THREE.MathUtils.clamp(absorptionClarity, 0.12, 1.45) *
      (1.0 - opt.effectiveTurbidity * 0.58) *
      directSunVis,
    0.0,
    2.1
  );

  // Sharp crisp caustic webs in low-absorption crystal water; soft diffused caustics in murky water
  const sharpness = THREE.MathUtils.lerp(1.85, 3.85, opt.clarity * (1.0 - opt.effectiveTurbidity * 0.55));

  const windRad = (params.windDirection * Math.PI) / 180.0;
  out.waveFreq = effectiveFreq;
  out.spatialScale = spatialScale;
  out.intensity = intensity;
  out.sharpness = sharpness;
  out.dirX = Math.cos(windRad);
  out.dirZ = Math.sin(windRad);
  return out;
}

const SEABED_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying float vDist;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    // Gentle organic seabed undulation
    float dune = sin(wp.x * 0.08) * cos(wp.z * 0.06) * 0.42 + sin(wp.x * 0.24 + wp.z * 0.19) * 0.16;
    wp.y += dune;
    vWorldPos = wp.xyz;
    vDist = length(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SEABED_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uSlope0;
  uniform sampler2D uSlope1;
  uniform sampler2D uSlope2;
  uniform vec3 uPatchScales;
  uniform float uUseFFT;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uAbsorption;
  uniform vec3 uScattering;
  uniform float uIOR;
  uniform float uTurbidity;
  uniform float uAbsorptionLength;
  uniform float uCausticsEnabled;
  uniform float uCloudCoverage;

  // Synchronized wave-frequency & absorption caustics uniforms
  uniform float uCausticPhase;
  uniform float uWaveFreq;
  uniform float uCausticScale;
  uniform float uCausticIntensity;
  uniform float uCausticSharpness;
  uniform vec2 uWindDirVec;

  varying vec3 vWorldPos;
  varying float vDist;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  // Dual-layer wave-advected caustic filament network synced to sea-state frequency & drift
  float sampleCausticWeb(vec2 coord, float phase, vec2 driftDir, float sharpness) {
    vec2 perpDir = vec2(-driftDir.y, driftDir.x);
    float nA = vnoise(coord + driftDir * (phase * 0.42) + perpDir * (phase * 0.14));
    float nB = vnoise(coord * 1.62 - driftDir * (phase * 0.34) + perpDir * (phase * 0.28));
    float nC = vnoise(coord * 2.45 + perpDir * (phase * 0.52) - driftDir * (phase * 0.18));
    float ridge1 = clamp(1.0 - abs(nA - nB) * 3.35, 0.0, 1.0);
    float ridge2 = clamp(1.0 - abs(nB - nC) * 3.10, 0.0, 1.0);
    return pow(ridge1, sharpness) * 0.72 + pow(ridge2, sharpness * 0.92) * 0.42;
  }

  void main() {
    float depthBelowSurface = max(0.2, -vWorldPos.y);
    float dayFactor = smoothstep(-0.08, 0.25, uSunDir.y);
    float lightVis = smoothstep(-0.02, 0.1, uSunDir.y) * (1.0 - uCloudCoverage * 0.55);

    // Procedural fine rippled seabed sand
    float ripple1 = sin(vWorldPos.x * 2.2 + vnoise(vWorldPos.xz * 0.4) * 3.5) * 0.5 + 0.5;
    float grain = vnoise(vWorldPos.xz * 4.5);
    vec3 sandBase = mix(vec3(0.58, 0.51, 0.37), vec3(0.78, 0.70, 0.52), ripple1 * 0.65 + grain * 0.35);

    // Exact Snell's-law refracted ray vertical cosine for underwater optical path length
    float sinThetaAir = sqrt(max(0.0, 1.0 - uSunDir.y * uSunDir.y));
    float sinThetaWater = sinThetaAir / max(1.05, uIOR);
    float cosThetaWater = sqrt(max(0.16, 1.0 - sinThetaWater * sinThetaWater));
    float opticalPath = depthBelowSurface / cosThetaWater;

    float invAbsLen = 1.0 / max(1.8, uAbsorptionLength);
    vec3 extCoeff = (uAbsorption + uScattering) * (0.76 + uTurbidity * 2.0) + vec3(invAbsLen * 0.42);
    // Spectral Beer-Lambert sunlight downwelling attenuation through water column
    vec3 downwelling = exp(-extCoeff * opticalPath);

    // Synchronized wave-frequency & light-absorption underwater caustics with chromatic dispersion
    vec3 causticRgb = vec3(0.0);
    if (uCausticsEnabled > 0.5 && uCausticIntensity > 0.005) {
      // Refracted sunlight footprint projected up to the undulating air-water surface
      vec2 refractShift = (uSunDir.xz / max(0.22, uSunDir.y)) * (depthBelowSurface / max(1.1, uIOR));
      vec2 surfXZ = vWorldPos.xz - refractShift;

      vec2 waveSlope = vec2(0.0);
      float lensFocus = 1.0;
      if (uUseFFT > 0.5) {
        vec2 s0 = texture2D(uSlope0, surfXZ / uPatchScales.x).xy;
        vec2 s1 = texture2D(uSlope1, surfXZ / uPatchScales.y).xy;
        vec2 s2 = texture2D(uSlope2, surfXZ / uPatchScales.z).xy;
        waveSlope = s0 * 0.78 + s1 * 0.92 + s2 * 0.55;

        // Estimate local wave convergence (curvature focusing) via neighboring FFT slopes
        vec2 eps = vec2(0.85, 0.0);
        float dSx = texture2D(uSlope1, (surfXZ + eps.xy) / uPatchScales.y).x -
                    texture2D(uSlope1, (surfXZ - eps.xy) / uPatchScales.y).x;
        float dSz = texture2D(uSlope1, (surfXZ + eps.yx) / uPatchScales.y).y -
                    texture2D(uSlope1, (surfXZ - eps.yx) / uPatchScales.y).y;
        float convergence = clamp(-(dSx + dSz) * 0.55, -0.45, 1.35);
        lensFocus = clamp(0.75 + convergence * 0.72, 0.35, 1.95);
      }

      // Depth-dependent caustic focusing envelope (peaks at natural focal depth ~2–8 m, softens deeper)
      float focalEnv = smoothstep(0.15, 1.35, depthBelowSurface) *
                       exp(-opticalPath / max(2.2, uAbsorptionLength * 0.92));
      // Multiple scattering in turbid/deeper water blurs sharpness
      float depthBlur = exp(-opticalPath * (0.04 + uTurbidity * 0.14));
      float effSharpness = mix(1.55, uCausticSharpness, depthBlur);

      vec2 baseCoord = (surfXZ + waveSlope * min(depthBelowSurface, 12.0) * 0.44) * (0.36 * uCausticScale);

      // Subtle Snell chromatic dispersion (R/G/B slightly shifted along wave slope & sun vector)
      vec2 dispOffset = (waveSlope * 0.35 + normalize(uSunDir.xz + vec2(1e-4))) *
                        clamp(depthBelowSurface * 0.014, 0.01, 0.11) * depthBlur;

      float cR = sampleCausticWeb(baseCoord - dispOffset, uCausticPhase, uWindDirVec, effSharpness);
      float cG = sampleCausticWeb(baseCoord,              uCausticPhase, uWindDirVec, effSharpness);
      float cB = sampleCausticWeb(baseCoord + dispOffset, uCausticPhase, uWindDirVec, effSharpness);

      // Wavelength-selective Beer-Lambert absorption on the refracted caustic rays themselves
      vec3 causticSpectral = exp(-uAbsorption * opticalPath * (0.65 + uTurbidity * 1.15));
      causticRgb = vec3(cR, cG, cB) * causticSpectral * lensFocus * focalEnv * uCausticIntensity;
    }

    vec3 litSand =
      sandBase * (0.16 + 0.84 * dayFactor) * downwelling * (0.65 + lightVis * 0.6) +
      uSunColor * causticRgb * downwelling * 1.75;

    // Beer-Lambert fog along camera-to-seabed viewing path
    vec3 deepWaterCol =
      (uScattering / max(uAbsorption + uScattering, vec3(0.006))) *
      (0.14 + 0.86 * dayFactor) *
      (1.0 - uCloudCoverage * 0.4);
    vec3 viewTrans = exp(-extCoeff * vDist);
    vec3 finalCol = litSand * viewTrans + deepWaterCol * (1.0 - viewTrans);

    gl_FragColor = vec4(finalCol, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const GODRAY_VERT = /* glsl */ `
  varying vec2 vUv;
  varying float vDepth;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vDepth = max(0.0, -wp.y);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GODRAY_FRAG = /* glsl */ `
  precision highp float;

  uniform float uCausticPhase;
  uniform float uWaveFreq;
  uniform vec3 uShaftColor;
  uniform vec3 uAbsorption;
  uniform float uIntensity;
  uniform float uAbsorptionLength;

  varying vec2 vUv;
  varying float vDepth;

  void main() {
    // Soft horizontal beam envelope & vertical depth fade governed by spectral light absorption
    float edgeFade = sin(vUv.x * 3.14159265);
    float vertFade = smoothstep(0.0, 0.14, 1.0 - vUv.y) * smoothstep(0.0, 0.65, vUv.y);
    // Shimmer ripples in lockstep with surface wave frequency & accumulated caustic phase
    float freqBands = mix(11.0, 22.0, clamp((uWaveFreq - 0.35) / 2.6, 0.0, 1.0));
    float shimmer =
      0.58 +
      0.42 *
        sin(vUv.x * freqBands + uCausticPhase * 1.15) *
        cos(vUv.y * 4.5 - uCausticPhase * 0.65);

    vec3 spectralDecay = exp(-uAbsorption * vDepth * 0.85);
    float depthDecay = exp(-vDepth / max(2.0, uAbsorptionLength * 0.72));
    float alpha = edgeFade * edgeFade * vertFade * shimmer * uIntensity * depthDecay;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(uShaftColor * spectralDecay, alpha);
  }
`;

const _dummyMat = new THREE.Matrix4();
const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3();
const _clearParticleColor = new THREE.Color(0xd6f4ff);
const _murkyParticleColor = new THREE.Color(0x8a9976);
const _underClarityOptics: WaterClarityOptics = {
  clarity: 0.76,
  absorptionLength: 18.0,
  effectiveTurbidity: 0.14,
  absorption: [0.38, 0.068, 0.028],
  scattering: [0.006, 0.025, 0.048],
  subsurfaceColor: [0.03, 0.34, 0.44],
};

/**
 * Manages all underwater spatial phenomena:
 * - Procedural rippled sandy seabed with wave-frequency & absorption-synchronized chromatic caustics
 * - Volumetric refracted sunlight shafts (god rays) synchronized with surface wave frequency
 * - GPU-instanced suspended marine particulates / micro-bubbles
 * - Seamless underwater Beer-Lambert fog & backdrop transition
 */
export class UnderwaterRenderer {
  public readonly group: THREE.Group;
  public isUnderwater = false;
  public underwaterBlend = 0;

  private seabedMesh: THREE.Mesh;
  private seabedMat: THREE.ShaderMaterial;

  private shaftGroup: THREE.Group;
  private shaftMat: THREE.ShaderMaterial;
  private shaftMeshes: THREE.Mesh[] = [];

  private particleMesh: THREE.InstancedMesh;
  private particleCount: number;
  private particleOffsets: Float32Array;
  private particlePhases: Float32Array;

  private fogColor = new THREE.Color();
  private lastSimTime = 0;
  private causticsSync: CausticsSyncState = {
    phase: 0,
    waveFreq: 1.0,
    spatialScale: 1.0,
    intensity: 1.0,
    sharpness: 3.2,
    dirX: 1,
    dirZ: 0,
  };

  constructor(scene: THREE.Scene, maxParticles = 600) {
    this.group = new THREE.Group();
    this.group.name = 'UnderwaterGroup';
    scene.add(this.group);

    // 1. Procedural Sandy Seabed
    const bedGeo = new THREE.PlaneGeometry(520, 520, 72, 72);
    bedGeo.rotateX(-Math.PI / 2);
    const med = WATER_OPTICAL_PROFILES.mediterranean;

    this.seabedMat = new THREE.ShaderMaterial({
      uniforms: {
        uSlope0: { value: null },
        uSlope1: { value: null },
        uSlope2: { value: null },
        uPatchScales: { value: new THREE.Vector3(248.0, 49.0, 11.3) },
        uUseFFT: { value: 1.0 },
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.4) },
        uSunColor: { value: new THREE.Color(0xffffff) },
        uAbsorption: { value: new THREE.Vector3(...med.absorption) },
        uScattering: { value: new THREE.Vector3(...med.scattering) },
        uIOR: { value: 1.341 },
        uTurbidity: { value: 0.14 },
        uAbsorptionLength: { value: 18.0 },
        uCausticsEnabled: { value: 1.0 },
        uCloudCoverage: { value: 0.25 },
        uCausticPhase: { value: 0 },
        uWaveFreq: { value: 1.0 },
        uCausticScale: { value: 1.0 },
        uCausticIntensity: { value: 1.0 },
        uCausticSharpness: { value: 3.2 },
        uWindDirVec: { value: new THREE.Vector2(1, 0) },
      },
      vertexShader: SEABED_VERT,
      fragmentShader: SEABED_FRAG,
    });

    this.seabedMesh = new THREE.Mesh(bedGeo, this.seabedMat);
    this.seabedMesh.visible = false;
    this.seabedMesh.frustumCulled = false;
    this.group.add(this.seabedMesh);

    // 2. Volumetric Sunlight Shafts (God Rays)
    this.shaftGroup = new THREE.Group();
    this.shaftMat = new THREE.ShaderMaterial({
      uniforms: {
        uCausticPhase: { value: 0 },
        uWaveFreq: { value: 1.0 },
        uShaftColor: { value: new THREE.Color(0x52c4d8) },
        uAbsorption: { value: new THREE.Vector3(...med.absorption) },
        uIntensity: { value: 0.16 },
        uAbsorptionLength: { value: 18.0 },
      },
      vertexShader: GODRAY_VERT,
      fragmentShader: GODRAY_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const shaftGeo = new THREE.PlaneGeometry(4.5, 28, 1, 1);
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(shaftGeo, this.shaftMat);
      const ang = (i / 14) * Math.PI * 2.0 + (i % 3) * 0.3;
      const rad = 3.5 + (i % 5) * 4.2;
      m.position.set(Math.cos(ang) * rad, -13, Math.sin(ang) * rad);
      m.rotation.y = ang + Math.PI * 0.25;
      m.frustumCulled = false;
      this.shaftGroup.add(m);
      this.shaftMeshes.push(m);
    }
    this.shaftGroup.visible = false;
    this.group.add(this.shaftGroup);

    // 3. Suspended Marine Particulates & Micro-Bubbles (InstancedMesh)
    this.particleCount = Math.min(500, Math.max(120, Math.floor(maxParticles * 0.25)));
    const partGeo = new THREE.IcosahedronGeometry(0.032, 0);
    const partMat = new THREE.MeshBasicMaterial({
      color: 0xc8eef8,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(partGeo, partMat, this.particleCount);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.visible = false;
    this.group.add(this.particleMesh);

    this.particleOffsets = new Float32Array(this.particleCount * 3);
    this.particlePhases = new Float32Array(this.particleCount);
    let seed = 48271;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < this.particleCount; i++) {
      this.particleOffsets[i * 3 + 0] = (rand() - 0.5) * 28;
      this.particleOffsets[i * 3 + 1] = -0.3 - rand() * 14;
      this.particleOffsets[i * 3 + 2] = (rand() - 0.5) * 28;
      this.particlePhases[i] = rand() * Math.PI * 2;
    }
  }

  public getCausticsSync(): CausticsSyncState {
    return this.causticsSync;
  }

  public update(
    scene: THREE.Scene,
    cameraPos: THREE.Vector3,
    surfaceHeightAtCam: number,
    cascades: WaveCascades,
    params: SeaStateParameters,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    causticsEnabled: boolean,
    godRaysEnabled: boolean,
    time: number
  ): void {
    const submergence = surfaceHeightAtCam - cameraPos.y;
    this.isUnderwater = submergence > 0.04;
    this.underwaterBlend = THREE.MathUtils.clamp(submergence * 2.4, 0, 1);

    const opt = resolveWaterClarityOptics(params, _underClarityOptics);
    const invAbsLen = 1.0 / Math.max(1.8, opt.absorptionLength);
    const dayFactor = THREE.MathUtils.smoothstep(sunDir.y, -0.08, 0.28);
    const stormDamp = 1.0 - Math.min(0.65, params.cloudCoverage * 0.45 + params.rainIntensity * 0.25);

    // Advance smooth wave-frequency-synchronized caustic phase (zero glitches on preset/slider edits)
    const dtSim = Math.max(0, Math.min(0.12, time - this.lastSimTime));
    this.lastSimTime = time;
    computeCausticsSync(params, opt, sunDir.y, this.causticsSync);
    this.causticsSync.phase += dtSim * this.causticsSync.waveFreq;

    // 1. Seabed visibility & wave-frequency/absorption-synchronized caustics uniforms
    const showBed = params.seabedEnabled && params.waterDepth <= 42;
    this.seabedMesh.visible = showBed;
    if (showBed) {
      this.seabedMesh.position.set(
        Math.round(cameraPos.x / 8) * 8,
        -params.waterDepth,
        Math.round(cameraPos.z / 8) * 8
      );
      const u = this.seabedMat.uniforms;
      u.uSlope0.value = cascades.getSlopeTexture(0);
      u.uSlope1.value = cascades.getSlopeTexture(1);
      u.uSlope2.value = cascades.getSlopeTexture(2);
      (u.uPatchScales.value as THREE.Vector3).set(
        cascades.patchScales[0],
        cascades.patchScales[1],
        cascades.patchScales[2]
      );
      u.uUseFFT.value = cascades.fft.supported ? 1.0 : 0.0;
      u.uTime.value = time;
      u.uSunDir.value.copy(sunDir);
      u.uSunColor.value.copy(sunColor);
      u.uAbsorption.value.set(opt.absorption[0], opt.absorption[1], opt.absorption[2]);
      u.uScattering.value.set(opt.scattering[0], opt.scattering[1], opt.scattering[2]);
      u.uIOR.value = params.ior;
      u.uTurbidity.value = opt.effectiveTurbidity;
      u.uAbsorptionLength.value = opt.absorptionLength;
      u.uCausticsEnabled.value = causticsEnabled ? 1.0 : 0.0;
      u.uCloudCoverage.value = params.cloudCoverage;

      u.uCausticPhase.value = this.causticsSync.phase;
      u.uWaveFreq.value = this.causticsSync.waveFreq;
      u.uCausticScale.value = this.causticsSync.spatialScale;
      u.uCausticIntensity.value = this.causticsSync.intensity;
      u.uCausticSharpness.value = this.causticsSync.sharpness;
      (u.uWindDirVec.value as THREE.Vector2).set(this.causticsSync.dirX, this.causticsSync.dirZ);
    }

    // 2. Underwater Fog, Wave-Synced God Rays, and Suspended Particulates
    if (this.underwaterBlend > 0.01) {
      const depthBelow = Math.max(0, submergence);
      const depthAtten = Math.exp(-depthBelow * (invAbsLen * 0.55 + opt.effectiveTurbidity * 0.06));

      const r =
        (opt.scattering[0] / Math.max(0.005, opt.absorption[0] + opt.scattering[0])) *
        (0.15 + 0.85 * dayFactor) *
        stormDamp *
        depthAtten;
      const g =
        (opt.scattering[1] / Math.max(0.005, opt.absorption[1] + opt.scattering[1])) *
        (0.15 + 0.85 * dayFactor) *
        stormDamp *
        depthAtten;
      const b =
        (opt.scattering[2] / Math.max(0.005, opt.absorption[2] + opt.scattering[2])) *
        (0.15 + 0.85 * dayFactor) *
        stormDamp *
        depthAtten;
      this.fogColor.setRGB(r, g, b);

      const fogDensity = (invAbsLen * 0.34 + opt.effectiveTurbidity * 0.085) * this.underwaterBlend;
      if (!(scene.fog instanceof THREE.FogExp2)) {
        scene.fog = new THREE.FogExp2(this.fogColor, fogDensity);
      } else {
        scene.fog.color.copy(this.fogColor);
        scene.fog.density = fogDensity;
      }
      scene.background = this.fogColor;

      // Refracted God Rays synced to wave frequency & spectral absorption
      const showRays = godRaysEnabled && sunDir.y > 0.04 && this.underwaterBlend > 0.25;
      this.shaftGroup.visible = showRays;
      if (showRays) {
        this.shaftGroup.position.set(cameraPos.x, surfaceHeightAtCam, cameraPos.z);
        // Tilt shafts along Snell-refracted sunlight vector
        const tiltX = -sunDir.z * (0.45 / Math.max(1.1, params.ior / 1.34));
        const tiltZ = sunDir.x * (0.45 / Math.max(1.1, params.ior / 1.34));
        this.shaftGroup.rotation.set(tiltX, 0, tiltZ);

        this.shaftMat.uniforms.uCausticPhase.value = this.causticsSync.phase;
        this.shaftMat.uniforms.uWaveFreq.value = this.causticsSync.waveFreq;
        this.shaftMat.uniforms.uAbsorption.value.set(
          opt.absorption[0],
          opt.absorption[1],
          opt.absorption[2]
        );
        this.shaftMat.uniforms.uAbsorptionLength.value = opt.absorptionLength;
        this.shaftMat.uniforms.uShaftColor.value.setRGB(
          opt.subsurfaceColor[0] * 0.7 + sunColor.r * 0.45,
          opt.subsurfaceColor[1] * 0.9 + sunColor.g * 0.45,
          opt.subsurfaceColor[2] * 0.9 + sunColor.b * 0.45
        );
        const clarityRayBoost = 0.28 + 1.05 * opt.clarity;
        this.shaftMat.uniforms.uIntensity.value =
          0.17 *
          this.underwaterBlend *
          stormDamp *
          clarityRayBoost *
          (0.65 + 0.35 * Math.min(1.4, this.causticsSync.intensity)) *
          (1.0 - opt.effectiveTurbidity * 0.62) *
          Math.min(1, sunDir.y * 2.4);
      }

      // Update suspended marine snow & silt particulates around submerged camera
      this.particleMesh.visible = true;
      const partMat = this.particleMesh.material as THREE.MeshBasicMaterial;
      partMat.opacity = THREE.MathUtils.lerp(0.68, 0.18, opt.clarity) * this.underwaterBlend;
      partMat.color.copy(_murkyParticleColor).lerp(_clearParticleColor, opt.clarity);
      const turbidityScale = THREE.MathUtils.lerp(1.38, 0.68, opt.clarity);

      for (let i = 0; i < this.particleCount; i++) {
        const ph = this.particlePhases[i];
        const ox = this.particleOffsets[i * 3 + 0];
        const oy = this.particleOffsets[i * 3 + 1];
        const oz = this.particleOffsets[i * 3 + 2];

        // Wrap smoothly around camera in 28m cube
        const px = cameraPos.x + ((((ox + time * 0.14 - cameraPos.x) % 28) + 42) % 28 - 14);
        const pz = cameraPos.z + ((((oz + Math.sin(time * 0.3 + ph) * 0.6 - cameraPos.z) % 28) + 42) % 28 - 14);
        const py = Math.min(
          surfaceHeightAtCam - 0.25,
          cameraPos.y + ((((oy + Math.cos(time * 0.4 + ph) * 0.4 - cameraPos.y) % 14) + 21) % 14 - 7)
        );
        const s = (0.6 + 0.7 * ((i % 7) / 6)) * turbidityScale;
        _dummyPos.set(px, py, pz);
        _dummyScale.set(s, s, s);
        _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
        this.particleMesh.setMatrixAt(i, _dummyMat);
      }
      this.particleMesh.instanceMatrix.needsUpdate = true;
    } else {
      if (scene.fog) scene.fog = null;
      scene.background = null;
      this.shaftGroup.visible = false;
      this.particleMesh.visible = false;
    }
  }

  public dispose(): void {
    this.seabedMesh.geometry.dispose();
    this.seabedMat.dispose();
    if (this.shaftMeshes.length > 0) {
      this.shaftMeshes[0].geometry.dispose();
    }
    this.shaftMat.dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
  }
}
