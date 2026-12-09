import * as THREE from 'three';
import { SeaStateParameters } from './types';
import { advancePhase, PHASE_PERIOD } from './WeatherDynamics';

// Module-scope scratch vectors & colors (strictly zero per-frame GC allocations)
const _windWorld = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _tintScratch = new THREE.Color();
const _stormSlateRain = new THREE.Color(0x9fb2c4);
const _clearRainTint = new THREE.Color(0xd2e4f2);
const _stormSlateFog = new THREE.Color(0x6e8090);
const _clearFogTint = new THREE.Color(0xcbdbe8);

const SCREEN_RAIN_VERT = /* glsl */ `
  precision highp float;

  attribute vec4 aSeed; // x0 in [0,1], y0 in [0,1], depthLayer in [0,1], speedJitter in [0.75, 1.35]

  uniform float uPhaseY;
  uniform float uPhaseX;
  uniform vec2 uVelocityDir;   // Screen-space normalized streak direction (aspect-corrected)
  uniform float uStreakLength; // Base NDC length
  uniform float uStreakWidth;  // Base NDC width
  uniform float uAspect;
  uniform float uStormFactor;

  varying vec2 vUv;
  varying float vDepth;
  varying float vAlphaSeed;

  void main() {
    vUv = uv;
    float depth = aSeed.z;
    float jitter = aSeed.w;
    vDepth = depth;
    vAlphaSeed = fract(aSeed.x * 37.17 + aSeed.y * 19.31);

    // Parallax speed & scale: near-lens drops whip faster and stretch longer
    float parallax = floor(mix(0.55, 1.45, depth) * jitter * 256.0 + 0.5) / 256.0;

    // Seamless toroidal wrapping in expanded screen space [-1.18, 1.18]
    float px = fract(aSeed.x + uPhaseX * parallax) * 2.36 - 1.18;
    float py = fract(aSeed.y - uPhaseY * parallax) * 2.36 - 1.18;

    // Velocity-aligned rain streak quad in screen space
    float len = uStreakLength * mix(0.62, 1.55, depth) * (0.85 + 0.35 * jitter);
    float wid = uStreakWidth * mix(0.75, 1.45, depth) * (1.0 + uStormFactor * 0.22);

    vec2 dir = normalize(uVelocityDir + vec2(1e-5, -1e-5));
    vec2 perp = vec2(-dir.y, dir.x);

    // position.xy comes from unit PlaneGeometry(1, 1) centered at (0, 0)
    vec2 localOffset = dir * (position.y * len) + perp * (position.x * wid);
    // Correct X by inverse viewport aspect so streak thickness & slant stay uniform across aspect ratios
    localOffset.x /= max(0.5, uAspect);

    vec2 ndc = vec2(px, py) + localOffset;
    gl_Position = vec4(ndc, 0.0, 1.0);
  }
`;

const SCREEN_RAIN_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uStormFactor;

  varying vec2 vUv;
  varying float vDepth;
  varying float vAlphaSeed;

  void main() {
    // Soft Gaussian filament cross-section across width (vUv.x)
    float dx = abs(vUv.x - 0.5) * 2.0;
    float radial = exp(-dx * dx * mix(6.5, 4.2, vDepth));

    // Tapered motion-blur rain streak profile (brighter leading tip at bottom vUv.y -> 0, wispy tail at top)
    float headFade = smoothstep(0.0, 0.14, vUv.y);
    float tailFade = (1.0 - smoothstep(0.18, 1.0, vUv.y));
    float filament = radial * headFade * tailFade;

    // Subtle specular glint along leading edge of raindrop streak
    float glint = pow(max(0.0, 1.0 - vUv.y), 3.0) * radial * (0.35 + 0.35 * uStormFactor);

    float depthAlpha = mix(0.45, 1.0, vDepth) * (0.7 + 0.3 * vAlphaSeed);
    float alpha = filament * uOpacity * depthAlpha;
    if (alpha < 0.004) discard;

    vec3 col = uColor * (1.0 + glint * 0.55);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
  }
`;

const SCREEN_FOG_VERT = /* glsl */ `
  precision highp float;

  attribute vec4 aSeed; // x0 in [0,1], yBias in [0,1], sizeSeed in [0,1], phaseSeed in [0, 6.28]

  uniform float uPhaseX;
  uniform float uTime;
  uniform float uAspect;
  uniform float uCoverageLift; // Raises fog ceiling higher on screen during storms
  uniform float uScaleBoost;

  varying vec2 vUv;
  varying float vPhase;
  varying float vHeightBand;

  void main() {
    vUv = uv;
    vPhase = aSeed.w;
    vHeightBand = aSeed.y;

    float depthSpeed = floor(mix(0.48, 1.38, aSeed.z) * 256.0 + 0.5) / 256.0;
    // Wide seamless wrap [-1.55, 1.55] so large fog puffs never pop at screen borders
    float px = fract(aSeed.x + uPhaseX * depthSpeed) * 3.10 - 1.55;

    // Concentrate fog wisps across lower horizon & mid-frame, lifting higher during Storm squalls
    float yMin = -1.05;
    float yMax = mix(0.28, 0.92, uCoverageLift);
    float py = mix(yMin, yMax, aSeed.y) + sin(uTime * 0.32 + aSeed.w) * 0.07;

    float baseH = mix(0.42, 0.92, aSeed.z) * uScaleBoost;
    float baseW = baseH * mix(1.45, 2.25, fract(aSeed.x * 13.7));

    vec2 offset = vec2(position.x * baseW / max(0.6, uAspect * 0.72), position.y * baseH);
    vec2 ndc = vec2(px, py) + offset;
    gl_Position = vec4(ndc, 0.0, 1.0);
  }
`;

const SCREEN_FOG_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;

  varying vec2 vUv;
  varying float vPhase;
  varying float vHeightBand;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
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

  void main() {
    vec2 centered = (vUv - 0.5) * 2.0;
    float r = length(centered);
    if (r >= 1.0) discard;

    // Ultra-soft radial cloud mask with organic 2-octave fBM wisp modulation
    float radial = (1.0 - smoothstep(0.08, 1.0, r));
    radial = radial * radial;

    vec2 nUv = vUv * 2.6 + vec2(vPhase * 0.37 + uTime * 0.04, vPhase * 0.19 - uTime * 0.025);
    float n1 = vnoise(nUv);
    float n2 = vnoise(nUv * 2.15 + vec2(4.2, -2.7));
    float wisp = 0.52 + 0.48 * (n1 * 0.65 + n2 * 0.35);

    // Lower screen mist puffs stay slightly denser than upper atmospheric haze
    float bandWeight = mix(1.0, 0.58, vHeightBand);
    float alpha = radial * wisp * uOpacity * bandWeight;
    if (alpha < 0.002) discard;

    gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.38));
  }
`;

/**
 * Pure GPU Screen-Space Rain & Fog Particle System.
 * Renders directly in NDC clip-space with zero CPU per-particle loops and zero depth writes:
 *  - Wind-coupled screen-space rain streaks with parallax depth layers & motion stretch
 *  - Drifting procedural screen-space fog/squall wisps
 *  - Smoothly ramps particle density, streak velocity, and fog drift in response to
 *    SeaStateParameters, surging dramatically during the 'Storm' preset.
 */
export class ScreenSpaceWeatherSystem {
  public readonly group: THREE.Group;

  private rainMesh: THREE.Mesh;
  private rainGeo: THREE.InstancedBufferGeometry;
  private rainMat: THREE.ShaderMaterial;
  private maxRainCount: number;

  private fogMesh: THREE.Mesh;
  private fogGeo: THREE.InstancedBufferGeometry;
  private fogMat: THREE.ShaderMaterial;
  private maxFogCount: number;

  // Smoothly accumulated continuous motion phases (zero teleporting when velocity changes!)
  private rainPhaseY = 0;
  private rainPhaseX = 0;
  private fogPhaseX = 0;

  // Smoothly damped atmospheric response state
  private smoothStormFactor = 0;
  private smoothRainDensity = 0;
  private smoothFogDensity = 0;

  constructor(scene: THREE.Scene, maxParticles = 2000) {
    this.group = new THREE.Group();
    this.group.name = 'ScreenSpaceWeatherSystem';
    scene.add(this.group);

    this.maxRainCount = Math.min(950, Math.max(260, Math.floor(maxParticles * 0.42)));
    this.maxFogCount = Math.min(54, Math.max(24, Math.floor(maxParticles * 0.024)));

    let seed = 918273;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // -------------------------------------------------------------------------
    // 1. Screen-Space Rain Streak Particles (InstancedBufferGeometry)
    // -------------------------------------------------------------------------
    const baseRainQuad = new THREE.PlaneGeometry(1, 1);
    this.rainGeo = new THREE.InstancedBufferGeometry();
    this.rainGeo.index = baseRainQuad.index;
    this.rainGeo.attributes.position = baseRainQuad.attributes.position;
    this.rainGeo.attributes.uv = baseRainQuad.attributes.uv;

    const rainSeeds = new Float32Array(this.maxRainCount * 4);
    for (let i = 0; i < this.maxRainCount; i++) {
      rainSeeds[i * 4 + 0] = rand(); // x0
      rainSeeds[i * 4 + 1] = rand(); // y0
      rainSeeds[i * 4 + 2] = Math.pow(rand(), 1.35); // depthLayer (more mid/far, fewer close bokeh drops)
      rainSeeds[i * 4 + 3] = 0.78 + rand() * 0.56; // speed jitter
    }
    this.rainGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rainSeeds, 4));
    this.rainGeo.instanceCount = 0;

    this.rainMat = new THREE.ShaderMaterial({
      uniforms: {
        uPhaseY: { value: 0 },
        uPhaseX: { value: 0 },
        uVelocityDir: { value: new THREE.Vector2(0.12, -1.0) },
        uStreakLength: { value: 0.09 },
        uStreakWidth: { value: 0.0042 },
        uAspect: { value: 16 / 9 },
        uStormFactor: { value: 0 },
        uColor: { value: new THREE.Color(0xc8dae8) },
        uOpacity: { value: 0.0 },
      },
      vertexShader: SCREEN_RAIN_VERT,
      fragmentShader: SCREEN_RAIN_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.rainMesh = new THREE.Mesh(this.rainGeo, this.rainMat);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.renderOrder = 960;
    this.rainMesh.visible = false;
    this.group.add(this.rainMesh);

    // -------------------------------------------------------------------------
    // 2. Screen-Space Drifting Fog & Sea-Mist Wisp Particles
    // -------------------------------------------------------------------------
    const baseFogQuad = new THREE.PlaneGeometry(1, 1);
    this.fogGeo = new THREE.InstancedBufferGeometry();
    this.fogGeo.index = baseFogQuad.index;
    this.fogGeo.attributes.position = baseFogQuad.attributes.position;
    this.fogGeo.attributes.uv = baseFogQuad.attributes.uv;

    const fogSeeds = new Float32Array(this.maxFogCount * 4);
    for (let i = 0; i < this.maxFogCount; i++) {
      fogSeeds[i * 4 + 0] = rand(); // x0
      fogSeeds[i * 4 + 1] = Math.pow(rand(), 1.25); // vertical band bias (denser low/horizon)
      fogSeeds[i * 4 + 2] = rand(); // size/parallax layer
      fogSeeds[i * 4 + 3] = rand() * Math.PI * 2; // oscillation phase
    }
    this.fogGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(fogSeeds, 4));
    this.fogGeo.instanceCount = 0;

    this.fogMat = new THREE.ShaderMaterial({
      uniforms: {
        uPhaseX: { value: 0 },
        uTime: { value: 0 },
        uAspect: { value: 16 / 9 },
        uCoverageLift: { value: 0.2 },
        uScaleBoost: { value: 1.0 },
        uColor: { value: new THREE.Color(0xb8c8d6) },
        uOpacity: { value: 0.0 },
      },
      vertexShader: SCREEN_FOG_VERT,
      fragmentShader: SCREEN_FOG_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.fogMesh = new THREE.Mesh(this.fogGeo, this.fogMat);
    this.fogMesh.frustumCulled = false;
    this.fogMesh.renderOrder = 950;
    this.fogMesh.visible = false;
    this.group.add(this.fogMesh);
  }

  public update(
    dt: number,
    simTime: number,
    camera: THREE.PerspectiveCamera,
    params: SeaStateParameters,
    sunColor: THREE.Color,
    isUnderwater: boolean
  ): void {
    const clampedDt = Number.isFinite(dt) ? Math.min(0.05, Math.max(0, dt)) : 0;

    if (isUnderwater) {
      this.rainMesh.visible = false;
      this.fogMesh.visible = false;
      return;
    }

    // 1. Evaluate dynamic storm intensity from SeaStateParameters & explicit 'Storm' preset boost
    const isStormPreset =
      params.presetId === 'storm' ||
      params.presetId === 'heavy_storm' ||
      params.presetId === 'extreme_ocean';
    const windNorm = THREE.MathUtils.clamp((params.windSpeed - 4.0) / 22.0, 0, 1);
    const waveNorm = THREE.MathUtils.clamp((params.significantWaveHeight - 2.0) / 5.5, 0, 1);
    const continuousStorm = THREE.MathUtils.clamp(
      windNorm * 0.45 + params.rainIntensity * 0.35 + params.cloudCoverage * 0.25 + waveNorm * 0.2 - 0.35,
      0,
      1
    );
    const targetStormFactor = isStormPreset
      ? Math.max(0.78, continuousStorm)
      : continuousStorm;

    this.smoothStormFactor = THREE.MathUtils.damp(
      this.smoothStormFactor,
      targetStormFactor,
      3.0,
      clampedDt
    );

    // 2. Project world wind direction into camera screen-space X/Y for authentic crosswind rain slant & fog drift
    const windRad = (params.windDirection * Math.PI) / 180.0;
    _windWorld.set(Math.cos(windRad), 0, Math.sin(windRad));
    _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _camFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);

    const windScreenX = _windWorld.dot(_camRight);
    const headwindFactor = -_windWorld.dot(_camFwd); // > 0 when looking into the wind
    const camAspect = Math.max(0.5, camera.aspect || 1.77);

    // Ambient daylight/storm luminance (preserves dark moody Storm contrast without glowing white at night)
    const dayLum = THREE.MathUtils.clamp(
      THREE.MathUtils.smoothstep(params.sunElevation, -9, 26),
      0.16,
      1.0
    );
    const stormDarken = 1.0 - this.smoothStormFactor * 0.34;

    // -------------------------------------------------------------------------
    // 3. Screen-Space Rain Particle Layer
    // -------------------------------------------------------------------------
    const rawRainDensity = THREE.MathUtils.clamp(
      params.rainIntensity * (1.0 + this.smoothStormFactor * 0.38),
      0,
      1
    );
    this.smoothRainDensity = THREE.MathUtils.damp(
      this.smoothRainDensity,
      rawRainDensity,
      4.0,
      clampedDt
    );

    const rainActive = this.smoothRainDensity > 0.015;
    this.rainMesh.visible = rainActive;
    if (rainActive) {
      // Dynamic density: scales smoothly with rainIntensity and surges during Storm
      const activeRainCount = Math.max(
        18,
        Math.min(this.maxRainCount, Math.floor(this.maxRainCount * Math.pow(this.smoothRainDensity, 0.85)))
      );
      this.rainGeo.instanceCount = activeRainCount;

      // Dynamic velocity: accelerates markedly with windSpeed, rainIntensity & Storm preset
      const fallVelNdc =
        (1.35 + params.rainIntensity * 1.15 + windNorm * 0.85 + this.smoothStormFactor * 1.15) *
        (1.0 + Math.max(0, headwindFactor) * 0.25);
      const lateralVelNdc =
        windScreenX * (0.28 + windNorm * 1.05 + this.smoothStormFactor * 0.72);

      // Integrate continuous screen-space phases so speed changes glide without particle teleporting
      const simScale = Math.max(0, params.simulationSpeed);
      this.rainPhaseY = advancePhase(this.rainPhaseY, fallVelNdc * 0.44 * simScale, clampedDt, PHASE_PERIOD);
      this.rainPhaseX = advancePhase(this.rainPhaseX, lateralVelNdc * 0.44 * simScale, clampedDt, PHASE_PERIOD);

      const u = this.rainMat.uniforms;
      u.uPhaseY.value = this.rainPhaseY;
      u.uPhaseX.value = this.rainPhaseX;
      (u.uVelocityDir.value as THREE.Vector2).set(lateralVelNdc, -fallVelNdc).normalize();
      u.uStreakLength.value =
        0.072 + params.rainIntensity * 0.048 + windNorm * 0.036 + this.smoothStormFactor * 0.048;
      u.uStreakWidth.value = 0.0034 + this.smoothStormFactor * 0.0014;
      u.uAspect.value = camAspect;
      u.uStormFactor.value = this.smoothStormFactor;

      // Desaturated steel-slate rain tint in Storm, crisp silver-white in sunlit showers
      _tintScratch
        .copy(sunColor)
        .lerp(_clearRainTint, 0.68)
        .lerp(_stormSlateRain, this.smoothStormFactor * 0.58)
        .multiplyScalar(dayLum * stormDarken);
      (u.uColor.value as THREE.Color).copy(_tintScratch);
      u.uOpacity.value =
        THREE.MathUtils.clamp(0.14 + this.smoothRainDensity * 0.34 + this.smoothStormFactor * 0.14, 0, 0.62) *
        (0.45 + 0.55 * dayLum);
    }

    // -------------------------------------------------------------------------
    // 4. Screen-Space Drifting Fog & Sea-Mist Wisp Layer
    // -------------------------------------------------------------------------
    // Kept completely clear in calm low-mist weather; ramps up smoothly in misty/rainy/Storm conditions
    const rawFogDensity = THREE.MathUtils.clamp(
      Math.max(0, params.seaMist - 0.16) * 1.15 +
        this.smoothStormFactor * 0.42 +
        params.rainIntensity * 0.18,
      0,
      1
    );
    this.smoothFogDensity = THREE.MathUtils.damp(
      this.smoothFogDensity,
      rawFogDensity,
      2.6,
      clampedDt
    );

    const fogActive = this.smoothFogDensity > 0.02;
    this.fogMesh.visible = fogActive;
    if (fogActive) {
      const activeFogCount = Math.max(
        6,
        Math.min(this.maxFogCount, Math.floor(this.maxFogCount * (0.28 + 0.72 * this.smoothFogDensity)))
      );
      this.fogGeo.instanceCount = activeFogCount;

      // Fog wisps drift visibly faster across screen in high winds & Storm squalls
      const driftSign = Math.abs(windScreenX) > 0.14 ? Math.sign(windScreenX) : 1.0;
      const driftMag = Math.max(0.28, Math.abs(windScreenX));
      const fogDriftVel =
        driftSign *
        driftMag *
        (0.025 + windNorm * 0.085 + this.smoothStormFactor * 0.075);

      const simScale = Math.max(0, params.simulationSpeed);
      this.fogPhaseX = advancePhase(this.fogPhaseX, fogDriftVel * simScale, clampedDt, PHASE_PERIOD);

      const u = this.fogMat.uniforms;
      u.uPhaseX.value = this.fogPhaseX;
      u.uTime.value = simTime;
      u.uAspect.value = camAspect;
      u.uCoverageLift.value = THREE.MathUtils.clamp(
        params.seaMist * 0.55 + this.smoothStormFactor * 0.52,
        0,
        1
      );
      u.uScaleBoost.value = 0.88 + this.smoothFogDensity * 0.34 + this.smoothStormFactor * 0.18;

      _tintScratch
        .copy(sunColor)
        .lerp(_clearFogTint, 0.72)
        .lerp(_stormSlateFog, this.smoothStormFactor * 0.72)
        .multiplyScalar(dayLum * stormDarken);
      (u.uColor.value as THREE.Color).copy(_tintScratch);

      // Subtle atmospheric layering per puff so overlapping fog builds moody depth without washing out the ocean
      u.uOpacity.value =
        THREE.MathUtils.clamp(
          0.022 + this.smoothFogDensity * 0.068 + this.smoothStormFactor * 0.036,
          0,
          0.135
        ) *
        (0.42 + 0.58 * dayLum);
    }
  }

  public dispose(): void {
    this.rainGeo.dispose();
    this.rainMat.dispose();
    this.fogGeo.dispose();
    this.fogMat.dispose();
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
