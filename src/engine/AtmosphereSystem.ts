import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SeaStateParameters, TimeOfDayClockState, TimeOfDayPhase } from './types';

/**
 * Shared physically informed Rayleigh + Mie atmospheric scattering & cloud GLSL library.
 * Used identically by both AtmosphereSystem (visible sky dome) and WaterMaterial (reflections)
 * so reflected sky, clouds, sun, moon, and horizon haze remain 100% visually consistent.
 */
export const SKY_EVALUATION_GLSL = /* glsl */ `
  float skyHash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float skyNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = skyHash(i);
    float b = skyHash(i + vec2(1.0, 0.0));
    float c = skyHash(i + vec2(0.0, 1.0));
    float d = skyHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float cloudFbm(vec2 p) {
    float val = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      val += amp * skyNoise(p);
      p = rot * p * 2.03 + vec2(17.1, 31.7);
      amp *= 0.5;
    }
    return val;
  }

  vec3 computeAtmosphereSky(
    vec3 dir,
    vec3 sunDir,
    vec3 moonDir,
    float cloudCoverage,
    float seaMist,
    float rainIntensity,
    float time,
    bool includeDisc
  ) {
    vec3 d = normalize(dir);
    float elev = clamp(d.y, 0.0, 1.0);
    float sunElev = sunDir.y;

    // Day / Golden Hour / Twilight / Night weights
    float dayFactor = smoothstep(-0.08, 0.28, sunElev);
    float goldenOffset = (sunElev - 0.11) / 0.16;
    float goldenFactor = exp(-goldenOffset * goldenOffset) * smoothstep(-0.12, 0.02, sunElev);
    float nightFactor = (1.0 - smoothstep(-0.10, 0.06, sunElev));
    float stormDarken = clamp(cloudCoverage * 0.62 + rainIntensity * 0.36, 0.0, 0.90);

    // Rayleigh zenith-to-horizon scattering gradient
    vec3 dayZenith = vec3(0.085, 0.24, 0.58);
    vec3 dayHorizon = vec3(0.56, 0.72, 0.88);

    vec3 goldenZenith = vec3(0.11, 0.20, 0.42);
    vec3 goldenHorizon = vec3(0.96, 0.54, 0.24);

    vec3 nightZenith = vec3(0.008, 0.015, 0.036);
    vec3 nightHorizon = vec3(0.028, 0.046, 0.085);

    vec3 zenithCol = mix(nightZenith, dayZenith, dayFactor);
    zenithCol = mix(zenithCol, goldenZenith, goldenFactor * 0.72);

    vec3 horizonCol = mix(nightHorizon, dayHorizon, dayFactor);
    horizonCol = mix(horizonCol, goldenHorizon, goldenFactor * 0.88);

    // Overcast & storm desaturation
    vec3 overcastZenith = mix(vec3(0.03, 0.036, 0.046), vec3(0.16, 0.19, 0.22), dayFactor);
    vec3 overcastHorizon = mix(vec3(0.05, 0.058, 0.072), vec3(0.30, 0.33, 0.37), dayFactor);
    zenithCol = mix(zenithCol, overcastZenith, stormDarken * 0.86);
    horizonCol = mix(horizonCol, overcastHorizon, stormDarken * 0.82);

    // Optical air mass curve (stronger scattering near horizon)
    float horizonCurve = pow(1.0 - elev, 3.6);
    vec3 sky = mix(zenithCol, horizonCol, horizonCurve);

    // Mie forward scattering halo around the sun
    float sunCos = max(dot(d, sunDir), 0.0);
    float mieG = 0.76;
    float miePhase = (1.0 - mieG * mieG) / (4.0 * 3.14159 * pow(max(0.02, 1.0 + mieG * mieG - 2.0 * mieG * sunCos), 1.5));
    vec3 sunTint = mix(vec3(1.0, 0.38, 0.12), vec3(1.0, 0.92, 0.82), smoothstep(0.0, 0.35, sunElev));
    float mieStrength = (0.28 + goldenFactor * 0.65) * (1.0 - stormDarken * 0.75) * smoothstep(-0.08, 0.05, sunElev);
    sky += sunTint * miePhase * mieStrength * 0.45;
    sky += sunTint * pow(sunCos, 10.0) * (0.25 + goldenFactor * 0.55) * (1.0 - stormDarken * 0.75) * smoothstep(-0.08, 0.04, sunElev);

    // Soft horizon glow band along solar azimuth at golden hour / sunset
    vec3 horizD = normalize(vec3(d.x, 0.0, d.z) + vec3(1e-5, 0.0, 0.0));
    vec3 horizSun = normalize(vec3(sunDir.x, 0.0, sunDir.z) + vec3(1e-5, 0.0, 0.0));
    float sunAzimuthGlow = pow(max(dot(horizD, horizSun), 0.0), 4.0) * (1.0 - smoothstep(0.25, 0.98, elev));
    sky += vec3(1.0, 0.46, 0.16) * goldenFactor * sunAzimuthGlow * pow(1.0 - elev, 5.0) * 0.65 * (1.0 - stormDarken * 0.65);

    // Moonlit atmospheric glow at night
    float moonCos = max(dot(d, moonDir), 0.0);
    float moonVis = nightFactor * smoothstep(-0.05, 0.15, moonDir.y) * (1.0 - stormDarken * 0.7);
    sky += vec3(0.45, 0.58, 0.78) * pow(moonCos, 16.0) * 0.32 * moonVis;

    // Dynamic layered cloud deck (projected onto curved sky plane)
    if (cloudCoverage > 0.02 && elev > 0.008) {
      vec2 cloudUv = d.xz / (elev + 0.14) * 0.36;
      vec2 drift = vec2(time * 0.008, time * 0.003);
      float n1 = cloudFbm(cloudUv + drift);
      float n2 = cloudFbm(cloudUv * 2.15 - drift * 1.4);
      float density = n1 * 0.68 + n2 * 0.32;

      float threshold = mix(0.84, 0.26, cloudCoverage);
      float cloudMask = smoothstep(threshold, threshold + 0.34, density);
      // Fade clouds gently into distant horizon haze
      cloudMask *= smoothstep(0.008, 0.16, elev);

      // Cloud shading: warm sunlit silver/amber rim, cool shaded underside
      float cloudLight = smoothstep(0.32, 0.82, n2) * 0.65 + pow(sunCos, 5.0) * 0.65;
      vec3 litCloud = mix(vec3(0.14, 0.18, 0.26), vec3(1.08, 0.96, 0.86), dayFactor);
      litCloud = mix(litCloud, vec3(1.25, 0.68, 0.38), goldenFactor * 0.85);
      litCloud = mix(litCloud, vec3(0.42, 0.46, 0.52), rainIntensity * 0.65);

      vec3 darkCloud = mix(vec3(0.02, 0.03, 0.05), vec3(0.28, 0.34, 0.44), dayFactor);
      darkCloud = mix(darkCloud, vec3(0.26, 0.20, 0.26), goldenFactor * 0.7);
      darkCloud = mix(darkCloud, vec3(0.11, 0.13, 0.16), stormDarken * 0.8);

      vec3 cloudCol = mix(darkCloud, litCloud, clamp(cloudLight, 0.0, 1.0));
      // Silver lining near sun
      cloudCol += sunTint * pow(sunCos, 14.0) * (1.0 - cloudMask * 0.45) * 0.55 * smoothstep(-0.04, 0.12, sunElev);
      // Moonlit cloud edge
      cloudCol += vec3(0.35, 0.46, 0.65) * pow(moonCos, 10.0) * 0.35 * moonVis;

      sky = mix(sky, cloudCol, cloudMask * 0.92);
    }

    // Crisp sun disc & moon disc
    if (includeDisc) {
      float sunDisc = smoothstep(0.99945, 0.99982, dot(d, sunDir));
      float sunVis = smoothstep(-0.02, 0.03, sunElev) * (1.0 - stormDarken * 0.88);
      sky += sunTint * sunDisc * 18.0 * sunVis;

      float moonDisc = smoothstep(0.99955, 0.99985, dot(d, moonDir));
      sky += vec3(0.85, 0.92, 1.05) * moonDisc * 4.5 * moonVis;

      // Subtle starfield on clear nights
      if (nightFactor > 0.2 && elev > 0.08 && stormDarken < 0.5) {
        vec2 starGrid = floor(d.xz / (elev + 0.35) * 190.0);
        float sVal = skyHash(starGrid);
        float star = smoothstep(0.9965, 0.9995, sVal) * nightFactor * (1.0 - stormDarken * 1.8) * smoothstep(0.08, 0.35, elev);
        sky += vec3(0.82, 0.88, 1.0) * star * 0.75;
      }
    }

    // Atmospheric horizon haze & distant sea mist blend
    float mistBand = pow(1.0 - elev, mix(7.5, 2.8, seaMist)) * (0.28 + seaMist * 0.62);
    vec3 hazeCol = mix(horizonCol, vec3(0.75, 0.58, 0.46), goldenFactor * 0.45);
    hazeCol = mix(hazeCol, overcastHorizon, stormDarken * 0.75);
    sky = mix(sky, hazeCol, clamp(mistBand, 0.0, 0.92));

    return max(sky, vec3(0.0));
  }
`;

const SKY_DOME_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = position;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_DOME_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform float uCloudCoverage;
  uniform float uSeaMist;
  uniform float uRainIntensity;
  uniform float uTime;

  varying vec3 vWorldDir;

  ${SKY_EVALUATION_GLSL}

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 skyCol = computeAtmosphereSky(
      dir,
      uSunDir,
      uMoonDir,
      uCloudCoverage,
      uSeaMist,
      uRainIntensity,
      uTime,
      true
    );
    gl_FragColor = vec4(skyCol, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface AtmosphericLightingPreset {
  id: TimeOfDayPhase;
  label: string;
  hours: number; // 0..24 keyframe anchor
  sunElevation: number; // deg
  sunAzimuth: number; // deg
  moonElevation: number; // deg
  moonAzimuth: number; // deg
  keyColor: [number, number, number];
  keyIntensity: number;
  skyFillColor: [number, number, number];
  groundFillColor: [number, number, number];
  fillIntensity: number;
  horizonColor: [number, number, number];
  exposure: number;
  environmentIntensity: number;
}

/**
 * Four physically tuned diurnal lighting presets interpolated smoothly across the 24-hour clock.
 * Ordered ascending in hour-of-day for cyclic wrap-around interpolation.
 */
export const ATMOSPHERE_LIGHTING_PRESETS: readonly AtmosphericLightingPreset[] = [
  {
    id: 'night',
    label: 'Moonlit Night',
    hours: 0.5,
    sunElevation: -12.0,
    sunAzimuth: 352,
    moonElevation: 38.0,
    moonAzimuth: 208,
    keyColor: [0.56, 0.70, 0.94],
    keyIntensity: 0.86,
    skyFillColor: [0.08, 0.14, 0.25],
    groundFillColor: [0.015, 0.04, 0.08],
    fillIntensity: 0.40,
    horizonColor: [0.045, 0.085, 0.165],
    exposure: 1.18,
    environmentIntensity: 0.32,
  },
  {
    id: 'sunrise',
    label: 'Sunrise',
    hours: 6.0,
    sunElevation: 7.5,
    sunAzimuth: 88,
    moonElevation: -12.0,
    moonAzimuth: 268,
    keyColor: [1.0, 0.62, 0.36],
    keyIntensity: 2.25,
    skyFillColor: [0.78, 0.54, 0.44],
    groundFillColor: [0.04, 0.09, 0.14],
    fillIntensity: 0.76,
    horizonColor: [0.92, 0.58, 0.36],
    exposure: 1.09,
    environmentIntensity: 0.58,
  },
  {
    id: 'midday',
    label: 'Midday',
    hours: 12.5,
    sunElevation: 62.0,
    sunAzimuth: 176,
    moonElevation: -38.0,
    moonAzimuth: 356,
    keyColor: [1.0, 0.95, 0.88],
    keyIntensity: 3.45,
    skyFillColor: [0.62, 0.78, 0.94],
    groundFillColor: [0.03, 0.10, 0.16],
    fillIntensity: 1.08,
    horizonColor: [0.56, 0.72, 0.88],
    exposure: 1.01,
    environmentIntensity: 0.74,
  },
  {
    id: 'sunset',
    label: 'Sunset',
    hours: 18.6,
    sunElevation: 9.5,
    sunAzimuth: 244,
    moonElevation: 12.0,
    moonAzimuth: 76,
    keyColor: [1.0, 0.52, 0.25],
    keyIntensity: 2.45,
    skyFillColor: [0.76, 0.49, 0.38],
    groundFillColor: [0.04, 0.07, 0.12],
    fillIntensity: 0.74,
    horizonColor: [0.91, 0.48, 0.24],
    exposure: 1.12,
    environmentIntensity: 0.56,
  },
];

function lerpAngleDeg(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return (((a + diff * t) % 360) + 360) % 360;
}

export function getLightingPhaseForHour(hours: number): { phase: TimeOfDayPhase; label: string } {
  const h = ((hours % 24) + 24) % 24;
  if (h >= 4.5 && h < 8.5) return { phase: 'sunrise', label: 'Sunrise' };
  if (h >= 8.5 && h < 16.5) return { phase: 'midday', label: 'Midday' };
  if (h >= 16.5 && h < 20.5) return { phase: 'sunset', label: 'Sunset' };
  return { phase: 'night', label: 'Moonlit Night' };
}

export function formatClockHours(hours: number): string {
  const h = ((hours % 24) + 24) % 24;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Smoothly interpolates all lighting preset parameters across the 24-hour cycle
 * (Night -> Sunrise -> Midday -> Sunset -> Night) using cosine easing.
 */
export function evaluateInterpolatedLightingPreset(hours: number): AtmosphericLightingPreset {
  const h = ((hours % 24) + 24) % 24;
  const presets = ATMOSPHERE_LIGHTING_PRESETS;
  const n = presets.length;

  let idxA = n - 1;
  let idxB = 0;
  for (let i = 0; i < n; i++) {
    const cur = presets[i].hours;
    const next = i + 1 < n ? presets[i + 1].hours : presets[0].hours + 24;
    const testH = h < presets[0].hours ? h + 24 : h;
    if (testH >= cur && testH <= next) {
      idxA = i;
      idxB = (i + 1) % n;
      break;
    }
  }

  const pA = presets[idxA];
  const pB = presets[idxB];
  const startH = pA.hours;
  const endH = idxB === 0 ? pB.hours + 24 : pB.hours;
  const relH = h < presets[0].hours && idxB === 0 ? h + 24 : h;
  const span = Math.max(0.001, endH - startH);
  const rawT = THREE.MathUtils.clamp((relH - startH) / span, 0, 1);
  // Smooth cosine S-curve prevents abrupt inflection points at keyframe hours
  const t = 0.5 - 0.5 * Math.cos(rawT * Math.PI);

  const l = (a: number, b: number) => a + (b - a) * t;
  const { phase, label } = getLightingPhaseForHour(h);

  return {
    id: phase,
    label,
    hours: h,
    sunElevation: l(pA.sunElevation, pB.sunElevation),
    sunAzimuth: lerpAngleDeg(pA.sunAzimuth, pB.sunAzimuth, t),
    moonElevation: l(pA.moonElevation, pB.moonElevation),
    moonAzimuth: lerpAngleDeg(pA.moonAzimuth, pB.moonAzimuth, t),
    keyColor: [
      l(pA.keyColor[0], pB.keyColor[0]),
      l(pA.keyColor[1], pB.keyColor[1]),
      l(pA.keyColor[2], pB.keyColor[2]),
    ],
    keyIntensity: l(pA.keyIntensity, pB.keyIntensity),
    skyFillColor: [
      l(pA.skyFillColor[0], pB.skyFillColor[0]),
      l(pA.skyFillColor[1], pB.skyFillColor[1]),
      l(pA.skyFillColor[2], pB.skyFillColor[2]),
    ],
    groundFillColor: [
      l(pA.groundFillColor[0], pB.groundFillColor[0]),
      l(pA.groundFillColor[1], pB.groundFillColor[1]),
      l(pA.groundFillColor[2], pB.groundFillColor[2]),
    ],
    fillIntensity: l(pA.fillIntensity, pB.fillIntensity),
    horizonColor: [
      l(pA.horizonColor[0], pB.horizonColor[0]),
      l(pA.horizonColor[1], pB.horizonColor[1]),
      l(pA.horizonColor[2], pB.horizonColor[2]),
    ],
    exposure: l(pA.exposure, pB.exposure),
    environmentIntensity: l(pA.environmentIntensity, pB.environmentIntensity),
  };
}

export class AtmosphereSystem {
  public readonly skyMesh: THREE.Mesh;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly fillLight: THREE.HemisphereLight;
  public readonly sunDirection = new THREE.Vector3();
  public readonly moonDirection = new THREE.Vector3();
  public readonly sunColor = new THREE.Color();
  public readonly horizonColor = new THREE.Color();

  private scene: THREE.Scene;
  private skyMaterial: THREE.ShaderMaterial;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private readonly _skyFillColor = new THREE.Color();
  private readonly _groundFillColor = new THREE.Color();
  private readonly _stormSlateKey = new THREE.Color(0x7c8691);
  private readonly _stormSlateSky = new THREE.Color(0x4a535d);
  private readonly _stormSlateGround = new THREE.Color(0x131920);
  private readonly _stormSlateHorizon = new THREE.Color(0x3a434d);

  // Automated 24-hour diurnal clock (default starts at Sunset 18.6h and gently cycles ~1 full day / 120s)
  private clockHours = 18.6;
  private autoCycleEnabled = true;
  private cycleSpeedMultiplier = 1.0;
  private readonly baseHoursPerRealSecond = 0.2;
  private usePresetSunOverride = false;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, isSoftwareGl: boolean) {
    this.scene = scene;

    // Procedural studio environment map (RoomEnvironment) for crisp metallic & painted vessel reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.envRenderTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = this.envRenderTarget.texture;
    scene.environmentIntensity = 0.62;
    pmremGenerator.dispose();

    // Sky dome
    const skyGeo = new THREE.SphereGeometry(28000, 48, 32);
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: this.sunDirection },
        uMoonDir: { value: this.moonDirection },
        uCloudCoverage: { value: 0.25 },
        uSeaMist: { value: 0.14 },
        uRainIntensity: { value: 0.0 },
        uTime: { value: 0 },
      },
      vertexShader: SKY_DOME_VERT,
      fragmentShader: SKY_DOME_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
    });

    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMaterial);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -10;
    scene.add(this.skyMesh);

    // Primary Directional Sun/Moon Key Light
    this.sunLight = new THREE.DirectionalLight(0xffdfb0, 2.8);
    this.sunLight.castShadow = !isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 200;
    const d = 45;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Cool sky / deep-ocean hemisphere fill light
    this.fillLight = new THREE.HemisphereLight(0x88b8e6, 0x0b2238, 0.9);
    scene.add(this.fillLight);
  }

  /**
   * Advances the automated 24-hour clock when active and returns the interpolated preset.
   * Writes interpolated timeOfDay, sunElevation, sunAzimuth, and exposure into params
   * so sky, water reflections, fog, caustics, and weather particles remain 100% synchronized.
   */
  public advanceClock(dt: number, params: SeaStateParameters): AtmosphericLightingPreset {
    if (this.autoCycleEnabled) {
      const rate = this.baseHoursPerRealSecond * this.cycleSpeedMultiplier;
      this.clockHours = (this.clockHours + dt * rate) % 24;
      if (this.clockHours < 0) this.clockHours += 24;
      this.usePresetSunOverride = false;
    }

    const interp = evaluateInterpolatedLightingPreset(this.clockHours);
    if (this.autoCycleEnabled || !this.usePresetSunOverride) {
      const stormExposureDamp =
        1.0 -
        THREE.MathUtils.clamp(
          Math.max(0, params.cloudCoverage - 0.55) * 0.28 + params.rainIntensity * 0.14,
          0,
          0.24
        );
      params.timeOfDay = this.clockHours;
      params.sunElevation = interp.sunElevation;
      params.sunAzimuth = interp.sunAzimuth;
      params.exposure = interp.exposure * stormExposureDamp;
    }
    return interp;
  }

  /** Sets a manual override hour (pauses auto-clock so user slider has full control). */
  public setManualTimeOfDay(hours: number, pauseAutoClock = true): AtmosphericLightingPreset {
    this.clockHours = ((hours % 24) + 24) % 24;
    if (pauseAutoClock) {
      this.autoCycleEnabled = false;
    }
    this.usePresetSunOverride = false;
    return evaluateInterpolatedLightingPreset(this.clockHours);
  }

  /** Synchronizes clock to a SeaState preset's timeOfDay without forcing auto-cycle off. */
  public syncFromSeaState(params: SeaStateParameters, manualSunAngles = false): void {
    this.clockHours = ((params.timeOfDay % 24) + 24) % 24;
    this.usePresetSunOverride = manualSunAngles;
  }

  public setAutoCycleEnabled(enabled: boolean): void {
    this.autoCycleEnabled = enabled;
    if (enabled) {
      this.usePresetSunOverride = false;
    }
  }

  public setCycleSpeedMultiplier(mult: number): void {
    this.cycleSpeedMultiplier = THREE.MathUtils.clamp(mult, 0.25, 16);
  }

  public getClockState(): TimeOfDayClockState {
    const { phase, label } = getLightingPhaseForHour(this.clockHours);
    return {
      hours: this.clockHours,
      phase,
      phaseLabel: label,
      autoCycleEnabled: this.autoCycleEnabled,
      cycleSpeedMultiplier: this.cycleSpeedMultiplier,
    };
  }

  public update(params: SeaStateParameters, cameraPos: THREE.Vector3, time: number): void {
    const preset = evaluateInterpolatedLightingPreset(this.clockHours);

    const elevRad = THREE.MathUtils.degToRad(params.sunElevation);
    const azimRad = THREE.MathUtils.degToRad(params.sunAzimuth);

    this.sunDirection.set(
      Math.cos(elevRad) * Math.sin(azimRad),
      Math.sin(elevRad),
      Math.cos(elevRad) * Math.cos(azimRad)
    ).normalize();

    // Smoothly interpolated moon trajectory from the 4 lighting presets
    const moonElevRad = THREE.MathUtils.degToRad(
      this.usePresetSunOverride ? Math.max(16, 36 - params.sunElevation * 0.5) : preset.moonElevation
    );
    const moonAzimRad = THREE.MathUtils.degToRad(
      this.usePresetSunOverride ? params.sunAzimuth + 27 : preset.moonAzimuth
    );
    this.moonDirection.set(
      Math.cos(moonElevRad) * Math.sin(moonAzimRad),
      Math.sin(moonElevRad),
      Math.cos(moonElevRad) * Math.cos(moonAzimRad)
    ).normalize();

    // Keep sky dome centered on camera
    this.skyMesh.position.copy(cameraPos);

    this.skyMaterial.uniforms.uCloudCoverage.value = params.cloudCoverage;
    this.skyMaterial.uniforms.uSeaMist.value = params.seaMist;
    this.skyMaterial.uniforms.uRainIntensity.value = params.rainIntensity;
    this.skyMaterial.uniforms.uTime.value = time;

    // Interpolated lighting preset colors & intensities damped and desaturated by storm cloud cover / rain
    const sunElev = this.sunDirection.y;
    const stormMood = THREE.MathUtils.clamp(
      Math.max(0, (params.cloudCoverage - 0.48) / 0.52) * 0.65 + params.rainIntensity * 0.52,
      0,
      1
    );
    const stormDamp = 1.0 - Math.min(0.80, params.cloudCoverage * 0.52 + params.rainIntensity * 0.34);

    this.sunColor.setRGB(preset.keyColor[0], preset.keyColor[1], preset.keyColor[2]);
    this.sunColor.lerp(this._stormSlateKey, stormMood * 0.72);
    this.sunLight.color.copy(this.sunColor);
    this.sunLight.intensity = preset.keyIntensity * stormDamp;

    // Seamlessly transition directional key shadow caster from sun to moon across twilight
    if (sunElev > -0.025) {
      this.sunLight.position.copy(cameraPos).addScaledVector(this.sunDirection, 80);
    } else {
      this.sunLight.position.copy(cameraPos).addScaledVector(this.moonDirection, 80);
    }
    this.sunLight.target.position.copy(cameraPos);

    // Synchronize hemisphere fill light, scene environment reflections, & horizon fog color
    this._skyFillColor.setRGB(preset.skyFillColor[0], preset.skyFillColor[1], preset.skyFillColor[2]);
    this._skyFillColor.lerp(this._stormSlateSky, stormMood * 0.78);
    this._groundFillColor.setRGB(
      preset.groundFillColor[0],
      preset.groundFillColor[1],
      preset.groundFillColor[2]
    );
    this._groundFillColor.lerp(this._stormSlateGround, stormMood * 0.75);
    this.fillLight.color.copy(this._skyFillColor);
    this.fillLight.groundColor.copy(this._groundFillColor);
    this.fillLight.intensity = preset.fillIntensity * (0.42 + 0.58 * stormDamp);

    this.scene.environmentIntensity = preset.environmentIntensity * (0.48 + 0.52 * stormDamp);

    this.horizonColor.setRGB(preset.horizonColor[0], preset.horizonColor[1], preset.horizonColor[2]);
    this.horizonColor.lerp(this._stormSlateHorizon, stormMood * 0.78);
  }

  public dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMaterial.dispose();
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
  }
}
