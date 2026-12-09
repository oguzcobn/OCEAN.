import * as THREE from 'three';
import { SeaStateParameters } from './types';
import { WaveCascades } from './WaveCascades';

const WAKE_FIELD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * GPU Ping-Pong 2D Shallow-Water Wave & Wake-Turbulence Fluid PDE Solver.
 *
 * State packed in RGBA render target:
 *   R = current wave elevation h(x, z, t)
 *   G = previous wave elevation h(x, z, t - dt)
 *   B = turbulent vorticity / prop-wash eddy energy [0..1]
 *   A = turbulent aerated micro-foam / vortex shimmer [0..1]
 *
 * Physics:
 * - Isotropic 9-point Laplacian wave equation (Verlet time integration) radiates smaller waves
 *   smoothly outward from the moving hull in all directions based on vessel velocity.
 * - Couples directly with the live 3-cascade ocean FFT displacement & slope grids so ambient
 *   ocean orbital currents advect, shear, and refract the wake turbulence and outward ripples.
 * - Snapped world-space scrolling shifts the grid in exact integer texels for zero advection blur.
 */
const WAKE_FIELD_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uPrevField;
  uniform sampler2D uDisp0;
  uniform sampler2D uDisp1;
  uniform sampler2D uSlope0;
  uniform sampler2D uSlope1;
  uniform vec3 uPatchScales;
  uniform float uUseFFT;

  uniform vec2 uTexelSize;
  uniform vec2 uShiftUv;         // exact integer-texel UV shift when vessel-centered grid scrolls
  uniform vec4 uOriginAndSize;   // xy = world center XZ, z = worldSize (m), w = 1.0 / worldSize
  uniform float uSignedMode;     // 1.0 = HalfFloat signed directly, 0.0 = UnsignedByte packed around 0.5
  uniform float uDt;
  uniform float uTime;

  // Active vessel kinematics in world XZ
  uniform vec4 uVesselPosDir;    // xy = vessel center XZ, zw = unit forward XZ
  uniform vec4 uVesselKinematics;// xy = vessel planar velocity XZ (m/s), z = speed (m/s), w = heaveVel (m/s)
  uniform vec4 uVesselHull;      // x = halfLength, y = halfBeam, z = throttle [0..1], w = rudder [-1..1]
  uniform float uVesselActive;
  uniform float uSeaRoughness;   // [0..1] increases ambient wave dispersion / turbulent decay

  // Live dolphin-water interaction impulses (plunge craters, emergence mounds, dorsal skims & fluke slaps)
  uniform vec4 uDolphinPosRadius[8]; // xy = worldXZ, z = radius (m), w = active (>0.5)
  uniform vec4 uDolphinForce[8];     // x = signed height impulse, y = foam [0..1], z = turbulence [0..1], w = ringMix [0..1]

  varying vec2 vUv;

  vec2 unpackH(vec2 raw) {
    return mix((raw - 0.5) * 0.90, raw, uSignedMode);
  }

  vec2 packH(vec2 h) {
    return mix(clamp(h / 0.90 + 0.5, 0.0, 1.0), clamp(h, -0.45, 0.45), uSignedMode);
  }

  vec4 sampleState(vec2 uv) {
    if (uv.x < 0.002 || uv.x > 0.998 || uv.y < 0.002 || uv.y > 0.998) {
      return vec4(0.0);
    }
    vec4 raw = texture2D(uPrevField, uv);
    vec2 hh = unpackH(raw.rg);
    return vec4(hh.x, hh.y, raw.b, raw.a);
  }

  void main() {
    // 1. Exact world XZ position of this fluid cell
    vec2 worldXZ = uOriginAndSize.xy + (vUv - 0.5) * uOriginAndSize.z;

    // 2. Sample ambient ocean FFT wave grid at this cell's world position
    //    Allows FFT ocean swells & orbital drift to advect, refract, and scatter wake turbulence
    vec2 fftSlope = vec2(0.0);
    float fftHeight = 0.0;
    float fftOrbitalBoost = 0.0;
    if (uUseFFT > 0.5) {
      vec3 d0 = texture2D(uDisp0, worldXZ / uPatchScales.x).xyz;
      vec3 d1 = texture2D(uDisp1, worldXZ / uPatchScales.y).xyz;
      vec2 s0 = texture2D(uSlope0, worldXZ / uPatchScales.x).xy;
      vec2 s1 = texture2D(uSlope1, worldXZ / uPatchScales.y).xy;
      fftSlope = s0 * 0.72 + s1 * 0.45;
      fftHeight = d0.y + d1.y * 0.65;
      fftOrbitalBoost = clamp(length(fftSlope), 0.0, 1.2);
    }

    // Gentle orbital wave-drift advection of wake turbulence along FFT wave slopes
    vec2 fftAdvectUv = fftSlope * (0.28 * uDt * uOriginAndSize.w);
    vec2 baseUv = vUv + uShiftUv;
    vec2 advUv = baseUv - fftAdvectUv;

    // 3. 9-point isotropic Laplacian on heightfield h(x, z, t) for circular/V outward wave radiation
    vec2 tx = vec2(uTexelSize.x, 0.0);
    vec2 ty = vec2(0.0, uTexelSize.y);

    vec4 cState = sampleState(baseUv);
    float hC = cState.x;
    float hPrev = cState.y;

    float hL  = sampleState(baseUv - tx).x;
    float hR  = sampleState(baseUv + tx).x;
    float hD  = sampleState(baseUv - ty).x;
    float hU  = sampleState(baseUv + ty).x;

    float hLD = sampleState(baseUv - tx - ty).x;
    float hRD = sampleState(baseUv + tx - ty).x;
    float hLU = sampleState(baseUv - tx + ty).x;
    float hRU = sampleState(baseUv + tx + ty).x;

    float laplacian =
      0.20 * (hL + hR + hD + hU) +
      0.05 * (hLD + hRD + hLU + hRU) -
      hC;

    // Shallow-water wave speed modulated slightly by FFT local elevation (deeper crests travel slightly faster)
    // Courant stability: cSq <= 0.42 guarantees rock-solid integration without high-freq blowup
    float cSq = clamp(0.28 + fftHeight * 0.018, 0.22, 0.36);

    // Physical viscous + sea-roughness damping so ripples travel ~12-26 m cleanly before dispersing
    float damping = mix(0.986, 0.974, uSeaRoughness);
    float hNext = hC + (hC - hPrev) * damping + laplacian * (cSq * 2.0);

    // Advect turbulent vorticity & aerated micro-foam smoothly with FFT orbital drift + gentle diffusion
    vec4 advState = sampleState(advUv);
    float tBlur =
      advState.z * 0.56 +
      0.11 * (
        sampleState(advUv - tx).z +
        sampleState(advUv + tx).z +
        sampleState(advUv - ty).z +
        sampleState(advUv + ty).z
      );
    float fBlur =
      advState.w * 0.60 +
      0.10 * (
        sampleState(advUv - tx).w +
        sampleState(advUv + tx).w +
        sampleState(advUv - ty).w +
        sampleState(advUv + ty).w
      );

    float turbDecay = exp(-uDt * (0.24 + uSeaRoughness * 0.16 + fftOrbitalBoost * 0.08));
    float foamDecay = exp(-uDt * (0.34 + uSeaRoughness * 0.20));
    float turbNext = tBlur * turbDecay;
    float foamNext = fBlur * foamDecay;

    // 4. Velocity-Driven Hull Forcing, Outward Bow/Chine Ripples & Stern Vortex Turbulence
    if (uVesselActive > 0.5) {
      vec2 fwd = normalize(uVesselPosDir.zw + vec2(1e-5, 0.0));
      vec2 right = vec2(-fwd.y, fwd.x);
      vec2 rel = worldXZ - uVesselPosDir.xy;

      // Vessel local frame: zLocal > 0 = bow, zLocal < 0 = stern; xLocal = lateral beam distance
      float zLocal = dot(rel, fwd);
      float xLocal = dot(rel, right);
      float absX = abs(xLocal);

      float halfL = max(1.6, uVesselHull.x);
      float halfB = max(0.7, uVesselHull.y);
      float throttle = uVesselHull.z;
      float rudder = uVesselHull.w;
      float spd = uVesselKinematics.z;
      float heaveVel = uVesselKinematics.w;

      // Normalized velocity scale (smoothly ramps ripples from idle crawl up to planing speed)
      float speedNorm = clamp(spd / 8.5, 0.0, 1.35);
      float velEnergy = clamp(speedNorm * 0.88 + throttle * 0.25, 0.0, 1.45);

      // A. Bow Stem Displacement Ridge + Outer-Beam Chine Wavelet Emitter
      //    Pushes water outward outside the hull beam without hollowing a trough under the midship keel!
      float hullNormR = length(vec2(zLocal / (halfL * 1.05), xLocal / (halfB * 1.15)));
      float outsideHullMask = smoothstep(0.85, 1.38, hullNormR);

      float bowDistZ = (zLocal - halfL * 0.88) / (halfL * 0.34);
      float bowDistX = xLocal / (halfB * 0.85);
      float bowGauss = exp(-(bowDistZ * bowDistZ + bowDistX * bowDistX));

      // Gentle outer-beam chine wavelets strictly outside the hull sides (never carves air gap under midship)
      float midDistZ = (zLocal - halfL * 0.05) / (halfL * 0.56);
      float midDistX = (absX - halfB * 1.48) / (halfB * 0.52);
      float shoulderBand = exp(-(midDistZ * midDistZ + midDistX * midDistX)) * outsideHullMask;

      // High-frequency oscillatory hull-chine wavelet shedder proportional to vessel speed
      float shedPhase = zLocal * 2.4 - uTime * (3.6 + spd * 1.15);
      float chineShed = sin(shedPhase) * shoulderBand * smoothstep(1.2, 5.2, spd);

      float bowImpulse =
        (bowGauss * 0.046 - shoulderBand * 0.011 + chineShed * 0.016) *
        speedNorm *
        (0.88 + 0.25 * clamp(1.0 + fftHeight * 0.16, 0.65, 1.35));

      // B. Gentle Circular Heave Ripples ONLY on genuine relative hull-vs-water plunge (> 0.35 m/s)
      //    Riding smoothly up & down with ambient waves produces zero false pulsating rings!
      float absHeave = abs(heaveVel);
      float effHeave = sign(heaveVel) * max(0.0, absHeave - 0.35);
      float hullRing = exp(-pow((hullNormR - 1.05) / 0.38, 2.0)) * outsideHullMask;
      float heaveImpulse = clamp(-effHeave * 0.009, -0.014, 0.014) * hullRing;

      // C. Dynamic Fluid Wake-Turbulence Zone & Alternating Karman Vortices Behind Transom
      float aftDist = -zLocal - halfL * 0.82; // 0 right at transom, positive behind stern
      if (aftDist > -0.6 && aftDist < 7.5 && absX < halfB * 2.8) {
        // Rudder deflects the propeller slipstream laterally
        float jetCenterX = -rudder * aftDist * 0.24;
        float jetWidth = halfB * (0.48 + max(0.0, aftDist) * 0.14);
        float dJet = (xLocal - jetCenterX) / jetWidth;
        float jetEnv =
          smoothstep(-0.55, 0.35, aftDist) *
          exp(-max(0.0, aftDist) * 0.42) *
          exp(-(dJet * dJet));

        // Alternating Karman vortex street behind stern quarters & churning prop-wash eddies
        float strouhalFreq = 3.8 + spd * 1.15 + throttle * 4.5;
        float vortexWave =
          sin(aftDist * 2.4 - uTime * strouhalFreq + (xLocal >= jetCenterX ? 0.0 : 3.14159)) *
          cos(xLocal * 3.1 + uTime * 2.1);

        // Twin stern corner wavelets peeling outward into the fluid grid
        float cornerMask =
          smoothstep(-0.35, 0.45, aftDist) *
          exp(-max(0.0, aftDist) * 0.65) *
          exp(-pow((absX - halfB * 0.88) / 0.45, 2.0));

        float propTurbulence = clamp(velEnergy * 0.72 + throttle * 0.68, 0.0, 1.45);
        float sternRipple =
          (vortexWave * 0.036 * jetEnv + cornerMask * 0.044 * speedNorm) *
          propTurbulence;

        hNext += sternRipple;
        turbNext = max(turbNext, clamp(jetEnv * propTurbulence * 0.92, 0.0, 1.0));
        foamNext = max(
          foamNext,
          clamp(
            (jetEnv * 0.78 + cornerMask * 0.42) *
              propTurbulence *
              (0.55 + 0.45 * max(0.0, vortexWave)),
            0.0,
            1.0
          )
        );
      }

      hNext += bowImpulse + heaveImpulse;

      // Subtle bow-wave turbulence along flared shoulders at speed
      turbNext = max(turbNext, clamp(shoulderBand * speedNorm * 0.42, 0.0, 1.0));
    }

    // 4b. Dolphin-Water Surface Impulses (real shallow-water concentric ripples, entry craters & foam boils)
    for (int i = 0; i < 8; i++) {
      vec4 dpr = uDolphinPosRadius[i];
      if (dpr.w > 0.5) {
        vec2 dRel = worldXZ - dpr.xy;
        float rad = max(0.35, dpr.z);
        float r2 = dot(dRel, dRel) / (rad * rad);
        if (r2 < 7.5) {
          vec4 df = uDolphinForce[i];
          float coreGauss = exp(-r2);
          float rNorm = sqrt(r2);
          // Mexican-hat / concentric ring profile excites crisp outward-propagating circular ripples
          float ringWave = (1.0 - 1.35 * r2) * exp(-r2 * 0.85);
          float heightShape = mix(coreGauss, ringWave, df.w);
          hNext += df.x * heightShape;

          float dRing = rNorm - 1.15;
          float foamShape = exp(-r2 * 0.92) + smoothstep(0.65, 1.15, rNorm) * exp(-(dRing * dRing) * 3.8) * 0.48 * df.w;
          foamNext = max(foamNext, clamp(df.y * foamShape, 0.0, 1.0));
          turbNext = max(turbNext, clamp(df.z * exp(-r2 * 0.72), 0.0, 1.0));
        }
      }
    }

    // 5. Wave-Wave Scattering: wake turbulence interacting with steep FFT crests excites micro-ripples
    if (turbNext > 0.04 && fftOrbitalBoost > 0.12) {
      float scatterWave =
        sin(worldXZ.x * 2.3 + worldXZ.y * 1.9 - uTime * 5.2) *
        turbNext *
        fftOrbitalBoost *
        0.014;
      hNext += scatterWave;
    }

    // 6. Smooth Absorbing Sponge Boundary (eliminates edge reflection artifacts completely)
    float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    float sponge = smoothstep(0.0, 0.13, edgeDist);
    hNext *= mix(0.82, 1.0, sponge);
    turbNext *= sponge;
    foamNext *= sponge;

    // Final stability clamp
    hNext = clamp(hNext, -0.36, 0.36);

    vec2 packedH = packH(vec2(hNext, hC));
    gl_FragColor = vec4(packedH.x, packedH.y, clamp(turbNext, 0.0, 1.0), clamp(foamNext, 0.0, 1.0));
  }
`;

export interface WakeFieldOriginUniform {
  originX: number;
  originZ: number;
  worldSize: number;
  invWorldSize: number;
  texelSize: number;
  signedMode: number;
}

export interface DolphinFluidImpulse {
  x: number;
  z: number;
  radius: number;
  heightImpulse: number;
  foam: number;
  turbulence: number;
  ringMix: number;
}

const MAX_DOLPHIN_IMPULSES = 8;

/**
 * Dynamic GPU Shallow-Water Wake-Turbulence Field centered around the active vessel.
 *
 * Solves a 2D isotropic wave equation + turbulent vorticity advection PDE on a scrolling
 * 64m x 64m world-locked grid (0.25m/texel), directly coupled to the ocean's 3-cascade FFT
 * displacement & slope textures so smaller ripples radiate outward from the moving hull
 * and interact organically with ambient ocean swells.
 */
export class WakeTurbulenceField {
  private renderer: THREE.WebGLRenderer;
  private readonly gridSize: number;
  private readonly worldSize: number;
  private readonly cellSize: number;
  private readonly signedMode: number;

  private rtA: THREE.WebGLRenderTarget;
  private rtB: THREE.WebGLRenderTarget;
  private quadScene: THREE.Scene;
  private quadCamera: THREE.OrthographicCamera;
  private quadMesh: THREE.Mesh;
  private simMat: THREE.ShaderMaterial;

  private originX = 0;
  private originZ = 0;
  private initialized = false;
  private accumulator = 0;
  private readonly fixedDt = 1 / 60;
  private readonly dolphinPosRadiusArr: THREE.Vector4[];
  private readonly dolphinForceArr: THREE.Vector4[];

  constructor(renderer: THREE.WebGLRenderer, gridSize = 256, worldSize = 64.0) {
    this.renderer = renderer;
    this.gridSize = Math.max(128, Math.min(256, gridSize));
    this.worldSize = worldSize;
    this.cellSize = this.worldSize / this.gridSize;

    const gl = renderer.getContext();
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    const supportsHalfFloatRT =
      isWebGL2 &&
      Boolean(
        gl.getExtension('EXT_color_buffer_float') ||
          gl.getExtension('EXT_color_buffer_half_float')
      );

    this.signedMode = supportsHalfFloatRT ? 1.0 : 0.0;

    const rtOpts: THREE.RenderTargetOptions = {
      type: supportsHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    };

    this.rtA = new THREE.WebGLRenderTarget(this.gridSize, this.gridSize, rtOpts);
    this.rtB = new THREE.WebGLRenderTarget(this.gridSize, this.gridSize, rtOpts);

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.dolphinPosRadiusArr = Array.from(
      { length: MAX_DOLPHIN_IMPULSES },
      () => new THREE.Vector4(0, 0, 1, 0)
    );
    this.dolphinForceArr = Array.from(
      { length: MAX_DOLPHIN_IMPULSES },
      () => new THREE.Vector4(0, 0, 0, 0)
    );

    this.simMat = new THREE.ShaderMaterial({
      uniforms: {
        uPrevField: { value: this.rtA.texture },
        uDisp0: { value: null },
        uDisp1: { value: null },
        uSlope0: { value: null },
        uSlope1: { value: null },
        uPatchScales: { value: new THREE.Vector3(248.0, 49.0, 11.3) },
        uUseFFT: { value: 1.0 },
        uTexelSize: { value: new THREE.Vector2(1 / this.gridSize, 1 / this.gridSize) },
        uShiftUv: { value: new THREE.Vector2(0, 0) },
        uOriginAndSize: {
          value: new THREE.Vector4(0, 0, this.worldSize, 1 / this.worldSize),
        },
        uSignedMode: { value: this.signedMode },
        uDt: { value: this.fixedDt },
        uTime: { value: 0 },
        uVesselPosDir: { value: new THREE.Vector4(0, 0, 0, 1) },
        uVesselKinematics: { value: new THREE.Vector4(0, 0, 0, 0) },
        uVesselHull: { value: new THREE.Vector4(2.4, 0.95, 0, 0) },
        uVesselActive: { value: 1.0 },
        uSeaRoughness: { value: 0.2 },
        uDolphinPosRadius: { value: this.dolphinPosRadiusArr },
        uDolphinForce: { value: this.dolphinForceArr },
      },
      vertexShader: WAKE_FIELD_VERT,
      fragmentShader: WAKE_FIELD_FRAG,
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.simMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);

    this.clear();
  }

  public clear(): void {
    const prevTarget = this.renderer.getRenderTarget();
    const prevClear = this.renderer.getClearColor(new THREE.Color());
    const prevAlpha = this.renderer.getClearAlpha();

    // Neutral zero state: (0,0,0,0) in HalfFloat signed mode, or (0.5, 0.5, 0, 0) in UnsignedByte mode
    if (this.signedMode > 0.5) {
      this.renderer.setClearColor(new THREE.Color(0, 0, 0), 0);
    } else {
      this.renderer.setClearColor(new THREE.Color(0.5, 0.5, 0), 0);
    }
    this.renderer.setRenderTarget(this.rtA);
    this.renderer.clear();
    this.renderer.setRenderTarget(this.rtB);
    this.renderer.clear();

    this.renderer.setClearColor(prevClear, prevAlpha);
    this.renderer.setRenderTarget(prevTarget);
  }

  public update(
    dt: number,
    simTime: number,
    cascades: WaveCascades,
    seaState: SeaStateParameters,
    vesselActive: boolean,
    vesselPos: THREE.Vector3,
    vesselFwd: THREE.Vector3,
    vesselVel: THREE.Vector3,
    halfLength: number,
    halfBeam: number,
    throttle: number,
    rudder: number,
    relativeHeaveVel = 0,
    dolphinImpulses?: readonly DolphinFluidImpulse[]
  ): void {
    const clampedDt = Math.min(0.05, Math.max(0, dt));
    if (clampedDt <= 0) return;

    // Snap scrolling fluid-domain center to exact integer texel boundaries around the active vessel
    const targetOriginX = Math.round(vesselPos.x / this.cellSize) * this.cellSize;
    const targetOriginZ = Math.round(vesselPos.z / this.cellSize) * this.cellSize;

    if (!this.initialized) {
      this.originX = targetOriginX;
      this.originZ = targetOriginZ;
      this.initialized = true;
    }

    // If vessel teleported far away (e.g. respawn), cleanly reset the fluid grid
    if (Math.hypot(targetOriginX - this.originX, targetOriginZ - this.originZ) > this.worldSize * 0.45) {
      this.originX = targetOriginX;
      this.originZ = targetOriginZ;
      this.clear();
    }

    const u = this.simMat.uniforms;
    u.uUseFFT.value = cascades.fft.supported ? 1.0 : 0.0;
    u.uDisp0.value = cascades.getDisplacementTexture(0);
    u.uDisp1.value = cascades.getDisplacementTexture(1);
    u.uSlope0.value = cascades.getSlopeTexture(0);
    u.uSlope1.value = cascades.getSlopeTexture(1);
    (u.uPatchScales.value as THREE.Vector3).set(
      cascades.patchScales[0],
      cascades.patchScales[1],
      cascades.patchScales[2]
    );

    const fwdLen = Math.hypot(vesselFwd.x, vesselFwd.z);
    const fx = fwdLen > 1e-4 ? vesselFwd.x / fwdLen : 0;
    const fz = fwdLen > 1e-4 ? vesselFwd.z / fwdLen : 1;
    const planarSpeed = Math.hypot(vesselVel.x, vesselVel.z);

    (u.uVesselPosDir.value as THREE.Vector4).set(vesselPos.x, vesselPos.z, fx, fz);
    (u.uVesselKinematics.value as THREE.Vector4).set(
      vesselVel.x,
      vesselVel.z,
      planarSpeed,
      relativeHeaveVel
    );
    (u.uVesselHull.value as THREE.Vector4).set(
      halfLength,
      halfBeam,
      Math.abs(throttle),
      THREE.MathUtils.clamp(rudder, -1, 1)
    );
    u.uVesselActive.value = vesselActive ? 1.0 : 0.0;
    u.uSeaRoughness.value = THREE.MathUtils.smoothstep(
      seaState.significantWaveHeight + seaState.swellHeight * 0.35,
      0.25,
      3.5
    );

    // Fixed-timestep wave PDE substeps (max 2 substeps per frame for deterministic wave speed & stability)
    this.accumulator += clampedDt;
    const substeps = Math.min(2, Math.max(1, Math.floor(this.accumulator / this.fixedDt)));
    this.accumulator = Math.min(this.fixedDt, Math.max(0, this.accumulator - substeps * this.fixedDt));

    // Populate dolphin surface-interaction impulse uniforms (scaled by 1/substeps so impulses are framerate-independent)
    const impCount = dolphinImpulses ? Math.min(MAX_DOLPHIN_IMPULSES, dolphinImpulses.length) : 0;
    const invSub = 1.0 / substeps;
    for (let i = 0; i < MAX_DOLPHIN_IMPULSES; i++) {
      if (i < impCount && dolphinImpulses) {
        const imp = dolphinImpulses[i];
        this.dolphinPosRadiusArr[i].set(imp.x, imp.z, imp.radius, 1.0);
        this.dolphinForceArr[i].set(
          imp.heightImpulse * invSub,
          imp.foam,
          imp.turbulence,
          imp.ringMix
        );
      } else {
        this.dolphinPosRadiusArr[i].w = 0.0;
        this.dolphinForceArr[i].set(0, 0, 0, 0);
      }
    }

    const prevTarget = this.renderer.getRenderTarget();
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;

    for (let s = 0; s < substeps; s++) {
      // Apply any integer-texel domain shift on the first substep only
      const shiftX = s === 0 ? (targetOriginX - this.originX) / this.worldSize : 0;
      const shiftZ = s === 0 ? (targetOriginZ - this.originZ) / this.worldSize : 0;
      if (s === 0) {
        this.originX = targetOriginX;
        this.originZ = targetOriginZ;
      }

      u.uPrevField.value = this.rtA.texture;
      (u.uShiftUv.value as THREE.Vector2).set(shiftX, shiftZ);
      (u.uOriginAndSize.value as THREE.Vector4).set(
        this.originX,
        this.originZ,
        this.worldSize,
        1.0 / this.worldSize
      );
      u.uDt.value = this.fixedDt;
      u.uTime.value = simTime + s * this.fixedDt;

      this.renderer.setRenderTarget(this.rtB);
      this.renderer.render(this.quadScene, this.quadCamera);

      // Ping-pong swap
      const tmp = this.rtA;
      this.rtA = this.rtB;
      this.rtB = tmp;
    }

    this.renderer.autoClear = prevAutoClear;
    this.renderer.setRenderTarget(prevTarget);
  }

  public getTexture(): THREE.Texture {
    return this.rtA.texture;
  }

  public getUniformMeta(out: WakeFieldOriginUniform): WakeFieldOriginUniform {
    out.originX = this.originX;
    out.originZ = this.originZ;
    out.worldSize = this.worldSize;
    out.invWorldSize = 1.0 / this.worldSize;
    out.texelSize = 1.0 / this.gridSize;
    out.signedMode = this.signedMode;
    return out;
  }

  public dispose(): void {
    this.rtA.dispose();
    this.rtB.dispose();
    this.simMat.dispose();
    this.quadMesh.geometry.dispose();
  }
}
