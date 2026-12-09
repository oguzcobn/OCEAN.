import type { DamenSpec } from './DamenFleet';
import * as THREE from 'three';
import { WATER_OPTICS_GLSL } from './WaterOpticsGLSL';
import { SKY_EVALUATION_GLSL } from './AtmosphereSystem';
import { WATER_OPTICAL_PROFILES, resolveWaterClarityOptics } from './SeaStatePresets';
import { SeaStateParameters, TransomWakeState, WakePoint, WaterClarityOptics } from './types';
import { CausticsSyncState } from './UnderwaterRenderer';
import { WakeFieldOriginUniform } from './WakeTurbulenceField';
import { WaveCascades } from './WaveCascades';

export const MAX_WAKE_POINTS = 32;

const _clarityOptics: WaterClarityOptics = {
  clarity: 0.76,
  absorptionLength: 18.0,
  effectiveTurbidity: 0.14,
  absorption: [0.38, 0.068, 0.028],
  scattering: [0.006, 0.025, 0.048],
  subsurfaceColor: [0.03, 0.34, 0.44],
};

const KELVIN_WAKE_GLSL = /* glsl */ `
  // Local vessel wake trail nodes: (pos.xz, dir.xz) & (age, intensity, speed, waveHeightMod)
  uniform vec4 uWakePosDir[${MAX_WAKE_POINTS}];
  uniform vec4 uWakeParams[${MAX_WAKE_POINTS}];
  uniform int uWakeCount;

  // Live continuous Zodiac transom anchor: (pos.xz, dir.xz) & (speed, throttle, waveHeight, active)
  uniform vec4 uZodiacTransom;
  uniform vec4 uZodiacWakeState;

  /**
   * Procedural Kelvin V-Wake & Transom White-Foam Field.
   * Computes:
   *   - outHeight : vertical displacement (divergent V-cusp waves + transverse stern waves)
   *   - outSlope  : analytic dH/dx, dH/dz gradient for crisp per-pixel Fresnel & sun glitter
   *   - outFoam   : aerated transom prop-wash ribbon + breaking Kelvin V-arm foam crests
   * Modulated physically by boat speed, propeller throttle, and live wave height.
   */
  void evaluateKelvinWake(
    vec2 xz,
    float simTime,
    float sigWaveH,
    out float outHeight,
    out vec2 outSlope,
    out float outFoam
  ) {
    outHeight = 0.0;
    outSlope = vec2(0.0);
    outFoam = 0.0;

    // 1. Seamless Continuous Near-Transom Kelvin Apex & Outboard Prop-Wash Boil
    if (uZodiacWakeState.w > 0.5) {
      float spd = uZodiacWakeState.x;
      float thr = uZodiacWakeState.y;
      float waveH = uZodiacWakeState.z;
      float speedNorm = clamp((spd - 0.15) / 7.5, 0.0, 1.35);
      float propEnergy = clamp(max(speedNorm, thr * 0.72), 0.0, 1.45);

      vec2 fwd = normalize(uZodiacTransom.zw + vec2(1e-5, 0.0));
      vec2 right = vec2(-fwd.y, fwd.x);
      vec2 rel = xz - uZodiacTransom.xy;

      float aft = -dot(rel, fwd); // positive aft of transom
      float latSigned = dot(rel, right);
      float lat = abs(latSigned);

      if (aft > -0.35 && aft < 16.5 && lat < 11.5) {
        // Smooth entry directly behind outboard lower unit -> smooth handoff into trailing nodes
        float entryMask = smoothstep(-0.28, 0.42, aft);
        float exitMask = 1.0 - smoothstep(5.5, 16.0, aft);
        float nearEnv = entryMask * exitMask;

        // Kelvin cusp half-angle: classic 19.47 deg (tan=0.3535) narrowing slightly while planing
        float kelvinTan = mix(0.355, 0.275, smoothstep(3.2, 10.0, spd));
        float armOffset = 0.78 + max(0.0, aft) * kelvinTan;
        float dArm = lat - armOffset;
        float armSign = (latSigned >= 0.0 ? 1.0 : -1.0);

        // Wave-height modulation: calm water preserves crisp tall Kelvin ridges; rough waves boost foam aeration
        float waveCalmDamp = 1.0 / (1.0 + max(0.0, waveH - 0.35) * 0.32);
        float waveFoamBoost = 1.0 + clamp(waveH * 0.28, 0.0, 0.78);

        // Divergent V-arm crest + echelon wavelets
        float armWidth = 0.52 + max(0.0, aft) * 0.085;
        float armEnv = exp(-(dArm * dArm) / (armWidth * armWidth));
        float kDiv = mix(4.6, 2.9, clamp(spd / 9.5, 0.0, 1.0));
        float divPhase = dArm * kDiv - max(0.0, aft) * 0.55 - simTime * (2.2 + spd * 0.42);
        float divWave = (cos(divPhase) * 0.72 + 0.28) * armEnv;
        float divAmp = (0.045 + 0.145 * speedNorm) * waveCalmDamp * nearEnv;

        outHeight += divWave * divAmp;

        // Analytic lateral + longitudinal slope of the divergent Kelvin V-arms
        float dDiv_dLat = (-sin(divPhase) * kDiv * 0.72 - (2.0 * dArm / (armWidth * armWidth)) * (cos(divPhase) * 0.72 + 0.28)) * armEnv * divAmp;
        vec2 armNormalDir = right * armSign - fwd * kelvinTan;
        outSlope += armNormalDir * dDiv_dLat * 0.85;

        // Transverse stern waves spanning inside the Kelvin V-wedge (lat < armOffset)
        float insideWedge = 1.0 - smoothstep(armOffset - 0.35, armOffset + 0.55, lat);
        float kTrans = clamp(9.81 / max(3.6, spd * spd * 0.65), 0.75, 2.8);
        float transPhase = max(0.0, aft) * kTrans - simTime * (1.8 + spd * 0.35);
        float transAmp = (0.025 + 0.065 * speedNorm) * waveCalmDamp * insideWedge * nearEnv;
        outHeight += cos(transPhase) * transAmp;
        outSlope += (-fwd) * (-sin(transPhase) * kTrans * transAmp) * 0.75;

        // Turbulent transom outboard prop-wash depression + aerated whitewater ribbon
        float propWidth = 0.46 + max(0.0, aft) * 0.135;
        float propCore = exp(-(lat * lat) / (propWidth * propWidth));
        float propFade = exp(-max(0.0, aft) * (0.14 + waveH * 0.045));
        float boilRipple = sin(aft * 3.8 - simTime * 7.5) * cos(lat * 5.2 + simTime * 4.2);

        // Twin stern corner aerated foam rails + prop-wash centerline
        float twinRail = exp(-pow(lat - (0.64 + max(0.0, aft) * 0.17), 2.0) / (0.16 + max(0.0, aft) * 0.05));
        float cuspFoam = armEnv * smoothstep(0.15, 0.95, speedNorm) * (0.42 + 0.32 * max(0.0, cos(divPhase)));
        float propFoam = (propCore * 1.05 + twinRail * 0.52) * propFade * (0.35 + 0.82 * propEnergy);

        outFoam += (propFoam + cuspFoam * 0.72) * nearEnv * waveFoamBoost;
        outSlope += (right * armSign + fwd * 0.4) * boilRipple * 0.055 * propCore * propEnergy * nearEnv;
      }
    }

    // 2. Curved Multi-Node Trailing Kelvin Wake Field (persists cleanly around sweeping turns)
    float trailHeight = 0.0;
    vec2 trailSlope = vec2(0.0);
    float trailFoam = 0.0;

    for (int i = 0; i < ${MAX_WAKE_POINTS}; i++) {
      if (i >= uWakeCount) break;
      vec4 pd = uWakePosDir[i];
      vec4 wp = uWakeParams[i];
      float age = wp.x;
      float intensity = wp.y;
      float spd = wp.z;
      float nodeWaveH = wp.w;
      if (intensity <= 0.001) continue;

      vec2 rel = xz - pd.xy;
      float distSq = dot(rel, rel);

      // Early-out spatial culling per wake node for smooth high FPS
      float maxR = 2.6 + age * (0.95 + spd * 0.38);
      if (distSq > maxR * maxR) continue;

      vec2 fwd = normalize(pd.zw + vec2(1e-5, 0.0));
      vec2 right = vec2(-fwd.y, fwd.x);

      float along = dot(rel, fwd);
      float latSigned = dot(rel, right);
      float lat = abs(latSigned);
      float sideSign = latSigned >= 0.0 ? 1.0 : -1.0;

      // Smooth fade-in after transom so near-stern continuous cone & trail blend seamlessly
      float ageIn = smoothstep(0.02, 0.55, age);
      float waveDecay = 0.16 + clamp(max(sigWaveH, nodeWaveH) * 0.085, 0.0, 0.22);
      float decay = exp(-age * waveDecay) * intensity * ageIn;
      if (decay <= 0.004) continue;

      // Kelvin half-angle propagation outward from each trail node
      float kelvinTan = mix(0.355, 0.275, smoothstep(3.2, 10.0, spd));
      float armRadius = 0.78 + age * max(0.75, spd * kelvinTan);
      float alongWidth = 1.65 + age * 0.38 + spd * 0.16;
      float alongEnv = exp(-(along * along) / (alongWidth * alongWidth));

      // Divergent V-arm envelope centered symmetrically on port & starboard arms
      float dArm = lat - armRadius;
      float armBand = 0.72 + age * 0.24;
      float armEnv = exp(-(dArm * dArm) / (armBand * armBand)) * alongEnv;

      float waveCalmDamp = 1.0 / (1.0 + max(0.0, nodeWaveH - 0.35) * 0.34);
      float waveFoamBoost = 1.0 + clamp(nodeWaveH * 0.24, 0.0, 0.65);

      float kArm = mix(3.4, 2.1, clamp(age * 0.12, 0.0, 1.0));
      float armPhase = dArm * kArm - age * 2.8;
      float armOsc = cos(armPhase);
      float hNode = armOsc * armEnv * 0.135 * decay * waveCalmDamp;

      trailHeight += hNode;

      // Analytic gradient perpendicular to the V-arm crest for specular highlights
      float dH_dLat = (-sin(armPhase) * kArm - (2.0 * dArm / (armBand * armBand)) * armOsc) * armEnv * 0.135 * decay * waveCalmDamp;
      trailSlope += (right * sideSign - fwd * kelvinTan) * dH_dLat * 0.62;

      // Centerline widening white prop-wash foam trail + crisp V-arm crest lace
      float sternWidth = 0.82 + age * 0.36;
      float sternMask = exp(-(lat * lat) / (sternWidth * sternWidth)) * alongEnv;
      float armFoamMask = armEnv * smoothstep(1.2, 5.2, spd) * (0.34 + 0.26 * max(0.0, armOsc));

      float nodeFoam = (sternMask * 0.56 + armFoamMask * 0.42) * decay * waveFoamBoost;
      trailFoam = max(trailFoam, nodeFoam * 1.15) + nodeFoam * 0.18;
    }

    outHeight += clamp(trailHeight, -0.32, 0.36);
    outSlope += clamp(trailSlope, vec2(-0.55), vec2(0.55));
    outFoam = clamp(outFoam + trailFoam, 0.0, 1.35);
  }
`;

const WATER_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aMorphTarget;
  attribute vec4 aLodStitch;

  uniform sampler2D uDisp0;
  uniform sampler2D uDisp1;
  uniform sampler2D uDisp2;
  uniform vec3 uPatchScales;
  uniform float uUseFFT;
  uniform sampler2D uCoast;
  uniform float uCoastSpan;
  uniform vec2 uCoastOrigin;
  float coastDepth(vec2 pos) {
    if (uCoastSpan <= 0.0) return 32.0;
    vec2 uv = (pos - uCoastOrigin) / uCoastSpan;
    vec2 edge = min(uv, 1.0-uv);
    return mix(32.0, texture2D(uCoast, uv).r * 32.0, smoothstep(0.0,0.12,min(edge.x,edge.y)));
  }
  uniform float uTime;
  uniform float uChoppiness;
  uniform float uSignificantWaveHeight;
  uniform vec4 uGerstnerWaves[12];

  // Dynamic GPU fluid wake-turbulence PDE field (interacts with FFT wave grid)
  uniform sampler2D uWakeFieldTex;
  uniform vec4 uWakeFieldOrigin; // xy = world center XZ, z = worldSize, w = 1/worldSize
  uniform vec4 uWakeFieldParams; // x = texelSize, y = signedMode, z = active, w = cellSize

  ${KELVIN_WAKE_GLSL}

  varying vec3 vWorldPos;
  varying vec2 vUndisplacedXZ;
  varying float vWaveHeight;
  varying float vCameraDist;
  varying float vWakeHeight;
  varying float vWakeFoam;
  varying vec4 vLodStitch;

  vec3 evaluateGerstnerFallback(vec2 xz) {
    vec3 disp = vec3(0.0);
    for (int i = 0; i < 12; i++) {
      vec4 w = uGerstnerWaves[i];
      float kMag = max(length(w.xy), 1e-4);
      float phase = dot(w.xy, xz) - w.w * uTime;
      float c = cos(phase);
      float s = sin(phase);
      disp.y += w.z * c;
      disp.x -= (w.x / kMag) * min(uChoppiness, 1.15) * 0.65 * w.z * s;
      disp.z -= (w.y / kMag) * min(uChoppiness, 1.15) * 0.65 * w.z * s;
    }
    return disp;
  }

  void main() {
    // Geomorph odd fine-LOD vertices onto exact coarse-LOD chord midpoints across the overlap zone
    vec3 morphedLocal = mix(position, aMorphTarget, aLodStitch.w);
    vec4 worldBase = modelMatrix * vec4(morphedLocal, 1.0);
    vec2 xz = worldBase.xz;
    vUndisplacedXZ = xz;
    vLodStitch = aLodStitch;

    float distToCam = length(cameraPosition.xz - xz);
    vCameraDist = distToCam;

    // Smooth distance attenuation of geometric displacement to prevent distant horizon aliasing
    float fade0 = 1.0 - smoothstep(1600.0, 7500.0, distToCam);
    float fade1 = 1.0 - smoothstep(220.0, 1200.0, distToCam);
    float fade2 = 1.0 - smoothstep(32.0, 160.0, distToCam);

    vec3 disp = vec3(0.0);
    if (uUseFFT > 0.5) {
      vec3 d0 = texture2D(uDisp0, xz / uPatchScales.x).xyz;
      vec3 d1 = texture2D(uDisp1, xz / uPatchScales.y).xyz;
      vec3 d2 = texture2D(uDisp2, xz / uPatchScales.z).xyz;
      // Softly bound horizontal choppiness to prevent violent crest self-folding/mesh inversion
      d0.xz = clamp(d0.xz, vec2(-8.5), vec2(8.5));
      d1.xz = clamp(d1.xz, vec2(-2.2), vec2(2.2));
      d2.xz = clamp(d2.xz, vec2(-0.45), vec2(0.45));
      disp = d0 * fade0 + d1 * fade1 + d2 * fade2;
    } else {
      disp = evaluateGerstnerFallback(xz) * fade0;
    }

    float bedDepth = coastDepth(xz);
    disp *= mix(0.18, 1.0, smoothstep(0.0, max(2.0, 3.0*uSignificantWaveHeight), bedDepth));
    vec2 displacedXZ = vec2(xz.x + disp.x, xz.y + disp.z);

    float wakeH = 0.0;
    vec2 wakeS = vec2(0.0);
    float wakeF = 0.0;
    if ((uWakeCount > 0 || uZodiacWakeState.w > 0.5) && distToCam < 420.0) {
      evaluateKelvinWake(displacedXZ, uTime, uSignificantWaveHeight, wakeH, wakeS, wakeF);
      disp.y += wakeH;
    }

    // Dynamic fluid wake-turbulence PDE heightfield coupling (smaller waves rippling outward from hull)
    if (uWakeFieldParams.z > 0.5 && distToCam < 220.0) {
      vec2 wfUv = (displacedXZ - uWakeFieldOrigin.xy) * uWakeFieldOrigin.w + 0.5;
      if (wfUv.x > 0.01 && wfUv.x < 0.99 && wfUv.y > 0.01 && wfUv.y < 0.99) {
        float edgeDist = min(min(wfUv.x, 1.0 - wfUv.x), min(wfUv.y, 1.0 - wfUv.y));
        float edgeFade = smoothstep(0.01, 0.14, edgeDist);
        vec4 wf = texture2D(uWakeFieldTex, wfUv);
        float fluidH = mix((wf.r - 0.5) * 0.90, wf.r, uWakeFieldParams.y);
        // Nonlinear crest-trough coupling with ambient FFT ocean wave height
        float fftCouple = 1.0 + clamp(disp.y * 0.14, -0.22, 0.30);
        float rippleH = fluidH * edgeFade * fftCouple * 1.15;
        disp.y += rippleH;
        wakeH += rippleH;
        wakeF = clamp(wakeF + wf.a * edgeFade * 0.48, 0.0, 1.35);
      }
    }

    vec3 finalWorld = vec3(displacedXZ.x, disp.y, displacedXZ.y);
    vWorldPos = finalWorld;
    vWaveHeight = disp.y;
    vWakeHeight = wakeH;
    vWakeFoam = wakeF;

    gl_Position = projectionMatrix * viewMatrix * vec4(finalWorld, 1.0);
  }
`;

const WATER_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uDisp0;
  uniform sampler2D uDisp1;
  uniform sampler2D uDisp2;
  uniform sampler2D uSlope0;
  uniform sampler2D uSlope1;
  uniform sampler2D uSlope2;
  uniform sampler2D uFoamMap;
  uniform sampler2D uFoamDetailTex;

  uniform vec3 uPatchScales;
  uniform float uUseFFT;
  uniform sampler2D uCoast;
  uniform float uCoastSpan;
  uniform vec2 uCoastOrigin;
  float coastDepth(vec2 pos) {
    if (uCoastSpan <= 0.0) return 32.0;
    vec2 uv = (pos - uCoastOrigin) / uCoastSpan;
    vec2 edge = min(uv, 1.0-uv);
    return mix(32.0, texture2D(uCoast, uv).r * 32.0, smoothstep(0.0,0.12,min(edge.x,edge.y)));
  }
  uniform float uTime;
  uniform float uChoppiness;
  uniform vec4 uGerstnerWaves[12];
  uniform float uCameraUnderwater;

  // Physical Optics (Beer-Lambert & Jerlov)
  uniform vec3 uAbsorption;
  uniform vec3 uScattering;
  uniform vec3 uSubsurfaceColor;
  uniform float uIOR;
  uniform float uTurbidity;
  uniform float uAbsorptionLength;
  uniform float uWaterDepth;
  uniform float uSeabedEnabled;
  uniform vec4 uCausticsSync; // x = phase, y = spatialScale, z = intensity, w = sharpness

  // Foam & Breaking
  uniform float uFoamIntensity;
  uniform float uFoamThreshold;
  uniform float uWindSpeed;
  uniform vec2 uWindDirVec;

  // Atmosphere & Lighting
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform vec3 uSunColor;
  uniform float uCloudCoverage;
  uniform float uSeaMist;
  uniform float uRainIntensity;
  uniform float uSignificantWaveHeight;

  // Analytical 3D floating Zodiac RIB cockpit interior water cutout (keeps floorboards completely dry)
  uniform mat4 uZodiacInvMatrix;
  uniform float uZodiacActive;
  uniform vec4 uDamenHull;
  uniform vec4 uDamenHull2;
  uniform vec4 uDamenHull3;

  // Dynamic GPU fluid wake-turbulence PDE field
  uniform sampler2D uWakeFieldTex;
  uniform vec4 uWakeFieldOrigin;
  uniform vec4 uWakeFieldParams;

  ${KELVIN_WAKE_GLSL}

  // Radial LOD overlap transition zones (r01Start, r01End, r12Start, r12End) for Bayer dither stitching
  uniform vec4 uLodOverlapRanges;

  varying vec3 vWorldPos;
  varying vec2 vUndisplacedXZ;
  varying float vWaveHeight;
  varying float vCameraDist;
  varying float vWakeHeight;
  varying float vWakeFoam;
  varying vec4 vLodStitch;

  /** Branchless 4x4 ordered Bayer dither threshold in (0, 1) for gap-free LOD overlap stitching */
  float bayer4x4(vec2 fc) {
    vec2 c = floor(mod(fc, 4.0));
    vec2 b0 = mod(c, 2.0);
    vec2 b1 = floor(c * 0.5);
    float x0 = mod(b0.x + b0.y, 2.0);
    float x1 = mod(b1.x + b1.y, 2.0);
    float rank = x0 * 8.0 + b0.y * 4.0 + x1 * 2.0 + b1.y;
    return (rank + 0.5) / 16.0;
  }

  ${SKY_EVALUATION_GLSL}

  ${WATER_OPTICS_GLSL}

  /** Procedural micro-capillary ripple normal perturbation for close-up photographic crispness */
  vec2 capillaryMicroSlope(vec2 xz, float dist) {
    float detailFade = 1.0 - smoothstep(10.0, 85.0, dist);
    if (detailFade <= 0.001) return vec2(0.0);
    vec2 p1 = xz * 1.9 + uWindDirVec * uTime * 0.85;
    vec2 p2 = xz * 3.9 - uWindDirVec.yx * uTime * 1.1;
    float n1 = skyNoise(p1);
    float n2 = skyNoise(p1 + vec2(0.14, 0.0));
    float n3 = skyNoise(p1 + vec2(0.0, 0.14));
    float m1 = skyNoise(p2);
    float m2 = skyNoise(p2 + vec2(0.16, 0.0));
    float m3 = skyNoise(p2 + vec2(0.0, 0.16));

    float windGain = clamp(0.025 + uWindSpeed * 0.0055, 0.02, 0.11);
    vec2 s = (vec2(n2 - n1, n3 - n1) * 0.6 + vec2(m2 - m1, m3 - m1) * 0.4) * windGain * detailFade;

    // Raindrop expanding capillary rings when raining
    if (uRainIntensity > 0.03 && dist < 50.0) {
      vec2 rGrid = xz * 2.4;
      vec2 cell = floor(rGrid);
      vec2 f = fract(rGrid) - 0.5;
      float tOffset = skyHash(cell);
      float cycle = fract(uTime * 1.35 + tOffset);
      float ringR = cycle * 0.48;
      float ring = sin((length(f) - ringR) * 34.0) * exp(-abs(length(f) - ringR) * 14.0) * (1.0 - cycle);
      s += normalize(f + 1e-4) * ring * 0.22 * uRainIntensity * (1.0 - smoothstep(15.0, 50.0, dist));
    }
    return s;
  }

  void main() {
    // Complementary 4x4 Bayer screen-space alpha-dithering across LOD overlap stitching zones
    // Guarantees zero cracks/pinholes and zero Z-fighting during rapid camera movement
    float lodLevel = vLodStitch.x;
    float rDist = length(vUndisplacedXZ - cameraPosition.xz);
    if (lodLevel < 0.5) {
      if (rDist > uLodOverlapRanges.x) {
        float fadeOut = 1.0 - smoothstep(uLodOverlapRanges.x, uLodOverlapRanges.y, rDist);
        if (bayer4x4(gl_FragCoord.xy) >= fadeOut + 0.015) discard;
      }
    } else if (lodLevel < 1.5) {
      if (rDist < uLodOverlapRanges.y) {
        float fadeOut0 = 1.0 - smoothstep(uLodOverlapRanges.x, uLodOverlapRanges.y, rDist);
        if (bayer4x4(gl_FragCoord.xy) < fadeOut0 - 0.015) discard;
      } else if (rDist > uLodOverlapRanges.z) {
        float fadeOut1 = 1.0 - smoothstep(uLodOverlapRanges.z, uLodOverlapRanges.w, rDist);
        if (bayer4x4(gl_FragCoord.xy) >= fadeOut1 + 0.015) discard;
      }
    } else {
      if (rDist < uLodOverlapRanges.w) {
        float fadeOut1 = 1.0 - smoothstep(uLodOverlapRanges.z, uLodOverlapRanges.w, rDist);
        if (bayer4x4(gl_FragCoord.xy) < fadeOut1 - 0.015) discard;
      }
    }

    // Discard water fragments strictly inside the active vessel's dry interior cockpit / steel hull
    // uZodiacActive: 1.0 = Zodiac RIB, 2.0 = Classic Wooden Mahogany Launch, 3.0 = 36m Container Cargo Ship
    if (uZodiacActive > 0.5) {
      vec3 lp = (uZodiacInvMatrix * vec4(vWorldPos, 1.0)).xyz;
      if (uZodiacActive < 1.5) {
        float maxCutY = mix(0.46, 0.68, smoothstep(0.5, 1.95, lp.z));
        if (lp.z > -1.78 && lp.z < 2.12 && lp.y > -0.05 && lp.y < maxCutY) {
          float halfW = 0.0;
          if (lp.z > 0.66) {
            float cosA = clamp((lp.z - 0.66) / 1.46, 0.0, 1.0);
            float sinA = sqrt(max(0.0, 1.0 - cosA * cosA));
            halfW = 0.74 * sinA;
          } else {
            float u = clamp((0.66 - lp.z) / 2.44, 0.0, 1.0);
            halfW = 0.74 * (1.0 - 0.02 * u);
          }
          if (abs(lp.x) < halfW) {
            discard;
          }
        }
      } else if (uZodiacActive < 2.5) {
        // Classic 6.2m Mahogany Launch recessed teak cockpit (strictly above floorboards & inside hull walls)
        if (lp.z > -2.86 && lp.z < 2.85 && lp.y > 0.06 && lp.y < 0.58) {
          float uL = clamp((lp.z + 2.95) / 6.20, 0.0, 1.0);
          float bowT = max(0.0, (uL - 0.52) / 0.48);
          float sternT = max(0.0, (0.28 - uL) / 0.28);
          float halfW =
            0.88 *
            pow(max(0.004, 1.0 - pow(bowT, 1.65)), 0.62) *
            (1.0 - 0.18 * sternT * sternT);
          if (abs(lp.x) < halfW) {
            discard;
          }
        }
      } else if (uZodiacActive < 3.5) {
        // 36m Ocean Container Cargo Ship watertight steel hull interior cutout
        if (lp.z > -17.85 && lp.z < 17.75 && lp.y > -2.15 && lp.y < 2.28) {
          float uC = clamp((lp.z + 18.0) / 36.0, 0.0, 1.0);
          float beamF = 1.0;
          if (uC > 0.72) {
            float bowT = clamp((uC - 0.72) / 0.28, 0.0, 1.0);
            beamF = pow(max(0.001, 1.0 - pow(bowT, 1.62)), 0.72);
          } else if (uC < 0.22) {
            float sternT = clamp((0.22 - uC) / 0.22, 0.0, 1.0);
            beamF = 1.0 - 0.22 * sternT * sternT;
          }
          float wlPinch = 1.0 - smoothstep(0.70, 0.96, uC) * 0.20;
          float halfW = 4.06 * beamF * wlPinch;
          if (abs(lp.x) < halfW) {
            discard;
          }
        }
      } else if (uZodiacActive < 4.5) {
        // Closed 12 m motor yacht: conservative interior only, matched to cross sections.
        if(lp.z > -5.95 && lp.z < 5.95 && lp.y > 0.02 && lp.y < 0.94) {
          float w;
          if(lp.z < -4.5) w=mix(1.60,1.88,(lp.z+6.0)/1.5);
          else if(lp.z < -2.0) w=mix(1.88,1.90,(lp.z+4.5)/2.5);
          else if(lp.z < 0.5) w=mix(1.90,1.86,(lp.z+2.0)/2.5);
          else if(lp.z < 2.8) w=mix(1.86,1.54,(lp.z-0.5)/2.3);
          else if(lp.z < 4.5) w=mix(1.54,0.95,(lp.z-2.8)/1.7);
          else w=mix(0.95,0.04,(lp.z-4.5)/1.5);
          if(abs(lp.x)<w*0.89) discard;
        }
      } else if (uZodiacActive < 5.5) {
        // 15 m sloop closed hull; conservative interior derived from its stations.
        if(lp.z > -7.45 && lp.z < 7.45 && lp.y > 0.02 && lp.y < 0.99) {
          float w;
          if(lp.z < -5.6) w=mix(1.35,1.95,(lp.z+7.5)/1.9);
          else if(lp.z < -3.0) w=mix(1.95,2.17,(lp.z+5.6)/2.6);
          else if(lp.z < 0.0) w=mix(2.17,2.2,(lp.z+3.0)/3.0);
          else if(lp.z < 2.8) w=mix(2.2,1.79,lp.z/2.8);
          else if(lp.z < 5.2) w=mix(1.79,.94,(lp.z-2.8)/2.4);
          else w=mix(.94,.025,(lp.z-5.2)/2.3);
          if(abs(lp.x)<w*.90) discard;
        }
      } else if (uZodiacActive < 6.5) {
        // 18 m fishing vessel: matching closed section interior, conservative edge.
        if(lp.z > -8.95 && lp.z < 8.95 && lp.y > 0.02 && lp.y < 1.34) {
          float w;
          if(lp.z < -7.0) w=mix(2.25,2.56,(lp.z+9.0)/2.0);
          else if(lp.z < -4.0) w=mix(2.56,2.70,(lp.z+7.0)/3.0);
          else if(lp.z < -1.0) w=2.70;
          else if(lp.z < 2.5) w=mix(2.70,2.52,(lp.z+1.0)/3.5);
          else if(lp.z < 5.5) w=mix(2.52,1.85,(lp.z-2.5)/3.0);
          else if(lp.z < 7.6) w=mix(1.85,.85,(lp.z-5.5)/2.1);
          else w=mix(.85,.06,(lp.z-7.6)/1.4);
          if(abs(lp.x)<w*.92) discard;
        }
      } else if (uZodiacActive < 7.5) {
        // 28 m ASD tug: broad hull, conservative inboard mask.
        if(lp.z > -13.95 && lp.z < 13.95 && lp.y > .02 && lp.y < 2.04) {
          float w;
          if(lp.z < -12.0) w=mix(4.3,5.8,(lp.z+14.0)/2.0);
          else if(lp.z < -8.0) w=mix(5.8,6.5,(lp.z+12.0)/4.0);
          else if(lp.z < -3.0) w=6.5;
          else if(lp.z < 2.0) w=mix(6.5,6.4,(lp.z+3.0)/5.0);
          else if(lp.z < 7.0) w=mix(6.4,5.55,(lp.z-2.0)/5.0);
          else if(lp.z < 10.5) w=mix(5.55,3.65,(lp.z-7.0)/3.5);
          else if(lp.z < 13.0) w=mix(3.65,1.35,(lp.z-10.5)/2.5);
          else w=mix(1.35,.12,lp.z-13.0);
          if(abs(lp.x)<w*.92) discard;
        }
      } else if (uZodiacActive < 8.5) {
        // 35 m superyacht, conservative interior follows the new hull sections.
        if(lp.z > -17.45 && lp.z < 17.45 && lp.y > .02 && lp.y < 2.29) {
          float w;
          if(lp.z < -14.0) w=mix(3.05,3.58,(lp.z+17.5)/3.5);
          else if(lp.z < -9.0) w=mix(3.58,3.8,(lp.z+14.0)/5.0);
          else if(lp.z < -3.0) w=3.8;
          else if(lp.z < 3.0) w=mix(3.8,3.73,(lp.z+3.0)/6.0);
          else if(lp.z < 8.0) w=mix(3.73,3.25,(lp.z-3.0)/5.0);
          else if(lp.z < 12.5) w=mix(3.25,2.3,(lp.z-8.0)/4.5);
          else if(lp.z < 15.5) w=mix(2.3,1.05,(lp.z-12.5)/3.0);
          else w=mix(1.05,.075,(lp.z-15.5)/2.0);
          if(abs(lp.x)<w*.92) discard;
        }
      } else if (uZodiacActive < 9.5) {
        // 80 m mega yacht, inboard mask derived from independent hull stations.
        if(lp.z > -39.95 && lp.z < 39.95 && lp.y > .02 && lp.y < 4.49) {
          float w;
          if (lp.z < -35.000) w=mix(5.300,6.150,(lp.z-(-40.000))/5.000);
          else if (lp.z < -28.000) w=mix(6.150,6.650,(lp.z-(-35.000))/7.000);
          else if (lp.z < -19.000) w=mix(6.650,6.900,(lp.z-(-28.000))/9.000);
          else if (lp.z < -9.000) w=mix(6.900,6.900,(lp.z-(-19.000))/10.000);
          else if (lp.z < 1.000) w=mix(6.900,6.850,(lp.z-(-9.000))/10.000);
          else if (lp.z < 11.000) w=mix(6.850,6.650,(lp.z-(1.000))/10.000);
          else if (lp.z < 20.000) w=mix(6.650,5.800,(lp.z-(11.000))/9.000);
          else if (lp.z < 28.000) w=mix(5.800,4.450,(lp.z-(20.000))/8.000);
          else if (lp.z < 34.000) w=mix(4.450,2.650,(lp.z-(28.000))/6.000);
          else if (lp.z < 38.000) w=mix(2.650,1.000,(lp.z-(34.000))/4.000);
          else w=mix(1.000,0.090,(lp.z-(38.000))/2.000);
          if(abs(lp.x)<w*.92) discard;
        }
      } else if (uZodiacActive < 10.5) {
        // Original 50 m offshore hull; conservative interior cutout.
        if(lp.z > -24.95 && lp.z < 24.95 && lp.y > .02 && lp.y < 2.79) {
          float w;
          if (lp.z < -21.000) w=mix(3.650,4.150,(lp.z-(-25.000))/4.000);
          else if (lp.z < -15.000) w=mix(4.150,4.500,(lp.z-(-21.000))/6.000);
          else if (lp.z < -8.000) w=mix(4.500,4.500,(lp.z-(-15.000))/7.000);
          else if (lp.z < 0.000) w=mix(4.500,4.420,(lp.z-(-8.000))/8.000);
          else if (lp.z < 7.000) w=mix(4.420,4.120,(lp.z-(0.000))/7.000);
          else if (lp.z < 13.000) w=mix(4.120,3.400,(lp.z-(7.000))/6.000);
          else if (lp.z < 18.000) w=mix(3.400,2.300,(lp.z-(13.000))/5.000);
          else if (lp.z < 22.000) w=mix(2.300,1.150,(lp.z-(18.000))/4.000);
          else w=mix(1.150,0.080,(lp.z-(22.000))/3.000);
          if(abs(lp.x)<w*.89) discard;
        }
      } else if (uZodiacActive < 11.5) {
        // 150 m feeder: conservative inboard water mask from independent stations.
        if(lp.z > -74.95 && lp.z < 74.95 && lp.y > .02 && lp.y < 6.49) {
          float w;
          if (lp.z < -69.000) w=mix(8.000,9.900,(lp.z-(-75.000))/6.000);
          else if (lp.z < -60.000) w=mix(9.900,11.500,(lp.z-(-69.000))/9.000);
          else if (lp.z < -48.000) w=mix(11.500,12.000,(lp.z-(-60.000))/12.000);
          else if (lp.z < -32.000) w=mix(12.000,12.000,(lp.z-(-48.000))/16.000);
          else if (lp.z < -16.000) w=mix(12.000,12.000,(lp.z-(-32.000))/16.000);
          else if (lp.z < 0.000) w=mix(12.000,12.000,(lp.z-(-16.000))/16.000);
          else if (lp.z < 16.000) w=mix(12.000,12.000,(lp.z-(0.000))/16.000);
          else if (lp.z < 32.000) w=mix(12.000,11.800,(lp.z-(16.000))/16.000);
          else if (lp.z < 45.000) w=mix(11.800,10.800,(lp.z-(32.000))/13.000);
          else if (lp.z < 55.000) w=mix(10.800,8.500,(lp.z-(45.000))/10.000);
          else if (lp.z < 63.000) w=mix(8.500,5.700,(lp.z-(55.000))/8.000);
          else if (lp.z < 70.000) w=mix(5.700,2.700,(lp.z-(63.000))/7.000);
          else if (lp.z < 75.000) w=mix(2.700,0.140,(lp.z-(70.000))/5.000);
          else w=.14;
          if(abs(lp.x)<w*.94) discard;
        }
      } else {
        // Damen fleet: same parametric half-beam law as DamenFleet.damenHalfBeam.
        float hl = uDamenHull.x, hb = uDamenHull.y;
        if(lp.z > -hl + .05 && lp.z < hl - .05 && lp.y > .02 && lp.y < uDamenHull.z) {
          float u = lp.z / hl, w = hb;
          if (u > uDamenHull2.x) { float t = (u - uDamenHull2.x) / (1.0 - uDamenHull2.x); w = max(.02 * hb, hb * (1.0 - pow(t, uDamenHull2.y))); }
          else if (u < -uDamenHull2.z) { float t = (-u - uDamenHull2.z) / (1.0 - uDamenHull2.z); w = hb * (1.0 - (1.0 - uDamenHull.w) * t * t); }
          if (uDamenHull3.y > .5) { if (abs(abs(lp.x) - uDamenHull2.w) < uDamenHull3.x * w / hb * .85) discard; }
          else if (abs(lp.x) < w * .9) discard;
        }
      }
    }

    vec2 xz = vUndisplacedXZ;
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);

    // Explicit camera submergence flag prevents folded storm wave crests from ever flashing black/underwater!
    bool isUnderwaterView = (uCameraUnderwater > 0.5) && (!gl_FrontFacing);

    // Sample dynamic fluid wake-turbulence PDE field at displaced world XZ
    // Computes per-pixel outward wavelet slopes & turbulent slick damping of FFT cascade 2
    float fluidTurb = 0.0;
    float fluidFoam = 0.0;
    vec2 fluidSlope = vec2(0.0);
    if (uWakeFieldParams.z > 0.5 && dist < 210.0) {
      vec2 wfUv = (vWorldPos.xz - uWakeFieldOrigin.xy) * uWakeFieldOrigin.w + 0.5;
      if (wfUv.x > 0.01 && wfUv.x < 0.99 && wfUv.y > 0.01 && wfUv.y < 0.99) {
        float edgeDist = min(min(wfUv.x, 1.0 - wfUv.x), min(wfUv.y, 1.0 - wfUv.y));
        float edgeFade = smoothstep(0.01, 0.14, edgeDist) * (1.0 - smoothstep(130.0, 210.0, dist));
        float ts = uWakeFieldParams.x;
        float invTwoCell = 0.5 / max(0.05, uWakeFieldParams.w);

        vec4 wfC = texture2D(uWakeFieldTex, wfUv);
        float rL = texture2D(uWakeFieldTex, wfUv - vec2(ts, 0.0)).r;
        float rR = texture2D(uWakeFieldTex, wfUv + vec2(ts, 0.0)).r;
        float rD = texture2D(uWakeFieldTex, wfUv - vec2(0.0, ts)).r;
        float rU = texture2D(uWakeFieldTex, wfUv + vec2(0.0, ts)).r;

        float hL = mix((rL - 0.5) * 0.90, rL, uWakeFieldParams.y);
        float hR = mix((rR - 0.5) * 0.90, rR, uWakeFieldParams.y);
        float hD = mix((rD - 0.5) * 0.90, rD, uWakeFieldParams.y);
        float hU = mix((rU - 0.5) * 0.90, rU, uWakeFieldParams.y);

        // Crisp finite-difference normal perturbation for outward-radiating hull ripples
        fluidSlope = vec2((hR - hL) * invTwoCell, (hU - hD) * invTwoCell) * 2.15 * edgeFade;
        fluidTurb = wfC.b * edgeFade;
        fluidFoam = wfC.a * edgeFade;
      }
    }

    // 1. Evaluate analytic surface slopes & Jacobian across all 3 FFT cascades
    vec2 totalSlope = vec2(0.0);
    float minJacobian = 1.0;

    if (uUseFFT > 0.5) {
      float f1 = 1.0 - smoothstep(380.0, 2200.0, dist);
      float f2 = 1.0 - smoothstep(60.0, 380.0, dist);

      vec4 s0 = texture2D(uSlope0, xz / uPatchScales.x);
      vec4 s1 = texture2D(uSlope1, xz / uPatchScales.y);
      vec4 s2 = texture2D(uSlope2, xz / uPatchScales.z);

      // Authentic maritime wake-turbulence slick effect: churning prop turbulence damps ambient
      // micro-capillaries (cascade 2) while radiating outward fluid wavelets add crisp new slopes
      float slickDamp = mix(1.0, 0.42, clamp(fluidTurb * 0.85, 0.0, 1.0));
      totalSlope = s0.xy * 0.92 + s1.xy * (0.78 * f1 * mix(1.0, 0.82, fluidTurb)) + s2.xy * (0.58 * f2 * slickDamp);

      float j0 = texture2D(uDisp0, xz / uPatchScales.x).w;
      float j1 = texture2D(uDisp1, xz / uPatchScales.y).w;
      float j2 = texture2D(uDisp2, xz / uPatchScales.z).w;
      minJacobian = min(j0 * 0.72 + 0.28, min(j1, mix(1.0, j2, f2)));
    } else {
      for (int i = 0; i < 12; i++) {
        vec4 w = uGerstnerWaves[i];
        float phase = dot(w.xy, xz) - w.w * uTime;
        float s = sin(phase);
        totalSlope.x -= w.x * w.z * s;
        totalSlope.y -= w.y * w.z * s;
      }
      minJacobian = 1.0 - clamp(length(totalSlope) * 0.42, 0.0, 0.85);
    }

    // Add fine micro-capillary ripples & rain rings (also subtly damped in turbulent wake slick)
    totalSlope += capillaryMicroSlope(xz, dist) * mix(1.0, 0.55, fluidTurb);

    // Per-pixel analytic Kelvin V-wake slopes & high-resolution white-foam mask
    // Evaluated at actual displaced world XZ (vWorldPos.xz) so wake stays locked to the transom
    float fragWakeFoam = vWakeFoam;
    if ((uWakeCount > 0 || uZodiacWakeState.w > 0.5) && dist < 340.0) {
      float fWakeH = 0.0;
      vec2 fWakeSlope = vec2(0.0);
      float fWakeFoam = 0.0;
      evaluateKelvinWake(vWorldPos.xz, uTime, uSignificantWaveHeight, fWakeH, fWakeSlope, fWakeFoam);
      float wakeDistFade = 1.0 - smoothstep(140.0, 340.0, dist);
      totalSlope += fWakeSlope * wakeDistFade;
      fragWakeFoam = mix(vWakeFoam, fWakeFoam, wakeDistFade);
    }

    // Add dynamic fluid PDE outward hull ripple slopes & swirling turbulent micro-aeration
    totalSlope += fluidSlope;
    fragWakeFoam = clamp(fragWakeFoam + fluidFoam * 0.52 + fluidTurb * 0.16, 0.0, 1.35);

    // Physically bound extreme slope spikes (Michell wave steepness limit ~0.85) so normals stay smooth
    float slopeLen = length(totalSlope);
    if (slopeLen > 1.15) {
      totalSlope *= (1.15 / slopeLen);
    }

    // Horizon distance slope softening (Bruneton geometry-to-BRDF transition)
    float distFactor = smoothstep(30.0, 2400.0, dist);
    vec3 N = normalize(vec3(-totalSlope.x * (1.0 - distFactor * 0.68), 1.0, -totalSlope.y * (1.0 - distFactor * 0.68)));

    // Active primary light (Sun during day/golden hour, Moon at night)
    float dayFactor = smoothstep(-0.08, 0.22, uSunDir.y);
    float nightFactor = (1.0 - smoothstep(-0.09, 0.05, uSunDir.y));
    vec3 primaryLightDir = (uSunDir.y > -0.02) ? uSunDir : uMoonDir;
    float lightVis = (uSunDir.y > -0.02)
      ? smoothstep(-0.04, 0.08, uSunDir.y) * (1.0 - uCloudCoverage * 0.48 - uRainIntensity * 0.28)
      : nightFactor * smoothstep(-0.05, 0.15, uMoonDir.y) * (1.0 - uCloudCoverage * 0.65);

    // =========================================================================
    // UNDERWATER SURFACE VIEW (Snell's Window & Total Internal Reflection)
    // =========================================================================
    if (isUnderwaterView) {
      vec3 underN = -N;
      float cosThetaI = max(dot(underN, V), 0.0);
      float fresnelTIR = dielectricFresnel(cosThetaI, uIOR, 1.0);

      vec3 refractedSkyDir = refract(-V, underN, uIOR);
      vec3 skyThroughWindow = vec3(0.0);
      if (length(refractedSkyDir) > 0.01) {
        skyThroughWindow = computeAtmosphereSky(
          normalize(refractedSkyDir),
          uSunDir,
          uMoonDir,
          uCloudCoverage,
          uSeaMist,
          uRainIntensity,
          uTime,
          true
        );
      }

      vec3 deepWaterCol = uScattering / max(uAbsorption + uScattering, vec3(0.005));
      deepWaterCol *= (0.14 + 0.86 * dayFactor) * (1.0 - uCloudCoverage * 0.45);
      float rippleGlint = pow(max(0.0, dot(reflect(-V, underN), -primaryLightDir)), 12.0) * 0.4;
      vec3 internalReflect = deepWaterCol * 0.55 + uSubsurfaceColor * (0.12 + rippleGlint * 0.25);

      vec3 surfaceCol = mix(skyThroughWindow, internalReflect, fresnelTIR);

      float invAbsLen = 1.0 / max(1.8, uAbsorptionLength);
      vec3 extCoeff = (uAbsorption + uScattering) * (0.72 + uTurbidity * 1.95) + vec3(invAbsLen * 0.42);
      vec3 transmittance = exp(-extCoeff * dist);
      vec3 inScatter = deepWaterCol * (0.45 + 0.55 * max(0.0, uSunDir.y));
      vec3 finalUnder = surfaceCol * transmittance + inScatter * (1.0 - transmittance);

      gl_FragColor = vec4(finalUnder, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    // =========================================================================
    // ABOVE-WATER PHYSICALLY BASED OPTICS
    // =========================================================================
    // Clamp grazing NdotV slightly away from 0 to keep wave backs rich & physically grounded
    float NdotV = max(dot(N, V), 0.035);
    float F = dielectricFresnel(NdotV, 1.0, uIOR);
    // Slightly restrain grazing reflection saturation in overcast storms so deep water color reads through troughs
    F = mix(F, F * 0.84, uCloudCoverage * 0.45);

    // 2. Sky, Cloud & Horizon Reflection (100% synchronized with AtmosphereSystem)
    vec3 R = reflect(-V, N);
    R.y = max(R.y, 0.008);
    vec3 reflectedSky = computeAtmosphereSky(
      R,
      uSunDir,
      uMoonDir,
      uCloudCoverage,
      uSeaMist,
      uRainIntensity,
      uTime,
      false
    );

    // 3. GGX Microfacet Sun/Moon Specular Glitter with Distance Roughness Scaling (Bruneton)
    float slopeVariance = clamp(dot(totalSlope, totalSlope) * 0.22, 0.0, 0.35);
    float baseRoughness = clamp(0.020 + uWindSpeed * 0.004 + slopeVariance * 0.14, 0.018, 0.24);
    float effectiveRoughness = clamp(sqrt(baseRoughness * baseRoughness + distFactor * 0.05), 0.02, 0.44);

    float directGlint = oceanDirectGlint(N, V, primaryLightDir, effectiveRoughness, uIOR);
    float specEnergy = (uSunDir.y > -0.02) ? 3.5 : 0.78;
    vec3 specularCol = uSunColor * directGlint * specEnergy * lightVis;

    // 4. Water Volume Scattering, Beer-Lambert Absorption & Shallow Seabed Refraction
    float invAbsLen = 1.0 / max(1.8, uAbsorptionLength);
    vec3 extCoeff = (uAbsorption + uScattering) * (0.78 + uTurbidity * 1.85) + vec3(invAbsLen * 0.35);
    vec3 deepScatterAlbedo = uScattering / max(uAbsorption + uScattering * 1.35, vec3(0.006));
    float ambientIrradiance = (0.10 + 0.90 * dayFactor) * (1.0 - uCloudCoverage * 0.42 - uRainIntensity * 0.22);
    // Rich trough-to-crest depth modulation so wave troughs read deep oceanic indigo/teal
    float troughShade = mix(0.62, 1.15, smoothstep(-uSignificantWaveHeight * 0.6, uSignificantWaveHeight * 0.6, vWaveHeight));
    vec3 deepWaterCol = deepScatterAlbedo * (0.30 + 0.70 * max(0.0, primaryLightDir.y)) * ambientIrradiance * troughShade * 1.55;

    // Optional shallow sandy seabed visible through refracted Snell ray
    vec3 refractedCol = deepWaterCol;
    float shoreDepth = coastDepth(vUndisplacedXZ);
    float effectiveDepth = min(uWaterDepth, shoreDepth);
    if ((uSeabedEnabled > 0.5 || shoreDepth < 31.9) && effectiveDepth < 32.0) {
      vec3 refractedRay = refract(-V, N, 1.0 / uIOR);
      float rayDown = max(0.12, -refractedRay.y);
      float localDepth = max(0.35, effectiveDepth + vWaveHeight);
      float pathLen = localDepth / rayDown;
      vec2 seabedXZ = vWorldPos.xz + refractedRay.xz * (localDepth / rayDown);

      float sandRipple = sin(seabedXZ.x * 1.8 + skyNoise(seabedXZ * 0.35) * 4.0) * 0.5 + 0.5;
      vec3 sandCol = mix(vec3(0.62, 0.54, 0.38), vec3(0.76, 0.68, 0.50), sandRipple) * (0.35 + 0.65 * dayFactor);

      // Synchronized wave-frequency & spectral-absorption caustics on shallow refracted seabed
      float cPhase = uCausticsSync.x;
      float cScale = uCausticsSync.y;
      float cInt = uCausticsSync.z;
      float cSharp = uCausticsSync.w;
      vec2 perpWind = vec2(-uWindDirVec.y, uWindDirVec.x);
      vec2 causticUv = (seabedXZ + totalSlope * min(localDepth, 12.0) * 0.40) * (0.36 * cScale);
      vec2 dispShift = (totalSlope * 0.25 + uWindDirVec * 0.12) * clamp(localDepth * 0.012, 0.01, 0.09);

      float c1G = skyNoise(causticUv + uWindDirVec * (cPhase * 0.42) + perpWind * (cPhase * 0.14));
      float c2G = skyNoise(causticUv * 1.62 - uWindDirVec * (cPhase * 0.34) + perpWind * (cPhase * 0.28));
      float c1R = skyNoise(causticUv - dispShift + uWindDirVec * (cPhase * 0.42) + perpWind * (cPhase * 0.14));
      float c2R = skyNoise((causticUv - dispShift) * 1.62 - uWindDirVec * (cPhase * 0.34) + perpWind * (cPhase * 0.28));
      float c1B = skyNoise(causticUv + dispShift + uWindDirVec * (cPhase * 0.42) + perpWind * (cPhase * 0.14));
      float c2B = skyNoise((causticUv + dispShift) * 1.62 - uWindDirVec * (cPhase * 0.34) + perpWind * (cPhase * 0.28));

      float depthBlur = exp(-localDepth * (0.04 + uTurbidity * 0.14));
      float effSharp = mix(1.55, cSharp, depthBlur);
      vec3 causticRgb = vec3(
        pow(clamp(1.0 - abs(c1R - c2R) * 3.35, 0.0, 1.0), effSharp),
        pow(clamp(1.0 - abs(c1G - c2G) * 3.35, 0.0, 1.0), effSharp),
        pow(clamp(1.0 - abs(c1B - c2B) * 3.35, 0.0, 1.0), effSharp)
      );
      vec3 causticSpec = exp(-uAbsorption * localDepth * (0.65 + uTurbidity * 1.15));
      float causticDepthFade =
        smoothstep(0.15, 1.1, localDepth) *
        exp(-localDepth / max(1.8, uAbsorptionLength * 0.90));
      // Approximate incoming-light spectral loss for the diffuse seabed, using the
      // existing caustic absorption coefficient (no additional texture or exp).
      // Retain ambient illumination; the outgoing ray still uses bedTransmittance.
      sandCol *= mix(vec3(1.0), causticSpec, 0.40 * dayFactor * lightVis);
      sandCol += uSunColor * causticRgb * causticSpec * cInt * 1.25 * causticDepthFade;

      vec3 bedTransmittance = exp(-extCoeff * pathLen);
      refractedCol = mix(deepWaterCol, sandCol, bedTransmittance);
    }

    // 5. Subsurface Scattering (Henyey-Greenstein Forward Crest Translucency)
    float clarityFactor = clamp((uAbsorptionLength - 2.2) / 33.8, 0.0, 1.0);
    float crestHeightNorm = clamp((vWaveHeight + uSignificantWaveHeight * 0.12) / max(0.22, uSignificantWaveHeight * 0.85), 0.0, 1.5);
    float hgCos = clamp(dot(V, normalize(-primaryLightDir + N * 0.45)), 0.0, 1.0);
    float forwardScatter = pow(hgCos, 3.8) * (0.55 + 0.45 * smoothstep(0.0, 0.5, primaryLightDir.y));
    float grazingBoost = pow(1.0 - NdotV, 2.0);
    float sssIntensity =
      crestHeightNorm *
      (forwardScatter * 0.95 + grazingBoost * 0.28) *
      (0.3 + 0.7 * lightVis) *
      mix(0.42, 1.18, clarityFactor) *
      (1.0 - uTurbidity * 0.48);
    vec3 sssCol = uSubsurfaceColor * mix(vec3(0.6, 0.85, 0.95), uSunColor, 0.7) * sssIntensity * 1.25;

    vec3 waterBody = refractedCol + sssCol;
    vec3 oceanCol = mix(waterBody, reflectedSky, F) + specularCol;

    // 6. Selective Crest-Localized Foam, Advected Streaks & Vessel Wakes
    // Keeps troughs clean glossy dark seawater while breaking crests carry crisp whitecap lace!
    vec4 advFoam = texture2D(uFoamMap, xz / uPatchScales.y);
    float micro1 = texture2D(uFoamDetailTex, xz * 0.24 + uWindDirVec * uTime * 0.015).r;
    float micro2 = texture2D(uFoamDetailTex, xz * 0.78 - uWindDirVec * uTime * 0.025).r;
    float foamLace = clamp(micro1 * 0.65 + micro2 * 0.55, 0.0, 1.0);
    // Distant fine texture converges toward its mean, reducing sparkling aliasing
    // without removing foam coverage or modifying the simulation textures.
    foamLace = mix(foamLace, 0.60, smoothstep(80.0, 420.0, dist));

    // Crest elevation gating ensures foam concentrates along actual breaking crests & wind streaks
    float crestGate = smoothstep(-uSignificantWaveHeight * 0.05, uSignificantWaveHeight * 0.45, vWaveHeight);
    float instantBreak = (1.0 - smoothstep(uFoamThreshold - 0.65, uFoamThreshold - 0.12, minJacobian)) * (0.35 + 0.65 * crestGate);
    float monahanGate = smoothstep(3.0, 14.0, uWindSpeed);
    float openOceanFoam = (advFoam.r * 0.52 * (0.3 + 0.7 * crestGate) + advFoam.g * 0.22 + instantBreak * 0.75) * monahanGate * uFoamIntensity;

    // Shallow-water shoreline breaking foam approximation when depth < 3.8m
    float shallowFoam = (uSeabedEnabled > 0.5)
      ? (1.0 - smoothstep(1.2, 4.0, uWaterDepth)) * smoothstep(0.05, 0.35, vWaveHeight) * 0.55 * uFoamIntensity
      : 0.0;

    // Local vessel Kelvin wake & aerated transom prop-wash foam with lacy cellular breakup
    float wakeLace = clamp(micro1 * 0.52 + micro2 * 0.62, 0.0, 1.0);
    float wakeCore = smoothstep(0.10, 0.88, fragWakeFoam * (0.48 + wakeLace * 0.92));
    float wakeFoamMask = clamp(max(wakeCore, smoothstep(0.68, 1.18, fragWakeFoam) * 0.94), 0.0, 0.95);

    float rawFoam = clamp(openOceanFoam + shallowFoam, 0.0, 1.15);
    float foamCoverage = smoothstep(0.36, 0.82, rawFoam * (0.38 + foamLace * 0.92));
    foamCoverage = clamp(max(foamCoverage, wakeFoamMask), 0.0, 0.95);

    if (foamCoverage > 0.005) {
      float foamNdotL = max(dot(N, primaryLightDir), 0.0);
      vec3 foamLight = uSunColor * foamNdotL * lightVis * 0.96 + reflectedSky * 0.48 + vec3(0.03, 0.04, 0.05);
      // Fresh transom wake foam reads crisply bright white with subtle aerated turquoise subsurface edge
      vec3 oceanFoamTint = mix(vec3(0.76, 0.84, 0.89), vec3(0.96, 0.97, 0.98), foamLace);
      vec3 wakeFoamTint = mix(vec3(0.84, 0.93, 0.96), vec3(0.98, 0.99, 1.0), wakeLace);
      vec3 foamAlbedo = mix(oceanFoamTint, wakeFoamTint, clamp(wakeFoamMask * 1.1, 0.0, 1.0));
      vec3 foamLit = foamAlbedo * foamLight;
      oceanCol = mix(oceanCol, foamLit, foamCoverage);
    }

    float swash = 0.5 + 0.5*sin(shoreDepth*2.8 + uTime*1.5 + sin(vWorldPos.x*.16)+cos(vWorldPos.z*.13));
    float breakers = (1.0-smoothstep(.15,max(1.1,uSignificantWaveHeight*1.8),shoreDepth))*smoothstep(.48,.94,swash);
    oceanCol = mix(oceanCol, vec3(.82,.90,.89)*ambientIrradiance, breakers*.8);
    // 7. Atmospheric Aerial Perspective (seamless horizon blend matching Sky Dome)
    vec3 horizonDir = normalize(vec3(-V.x, 0.012, -V.z));
    vec3 horizonSky = computeAtmosphereSky(
      horizonDir,
      uSunDir,
      uMoonDir,
      uCloudCoverage,
      uSeaMist,
      uRainIntensity,
      uTime,
      false
    );
    float hazeDensity = mix(0.00013, 0.00062, clamp(uSeaMist + uRainIntensity * 0.45, 0.0, 1.0));
    float aerialFactor = 1.0 - exp(-dist * hazeDensity);
    aerialFactor = clamp(max(aerialFactor, smoothstep(8500.0, 23500.0, dist)), 0.0, 1.0);
    oceanCol = mix(oceanCol, horizonSky, aerialFactor);

    gl_FragColor = vec4(oceanCol, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class WaterMaterial {
  public readonly material: THREE.ShaderMaterial;

  private wakePosDirArray: THREE.Vector4[];
  private wakeParamsArray: THREE.Vector4[];
  private gerstnerArray: THREE.Vector4[];

  constructor() {
    this.wakePosDirArray = Array.from({ length: MAX_WAKE_POINTS }, () => new THREE.Vector4());
    this.wakeParamsArray = Array.from({ length: MAX_WAKE_POINTS }, () => new THREE.Vector4());
    this.gerstnerArray = Array.from({ length: 12 }, () => new THREE.Vector4(0.05, 0.02, 0.1, 0.7));

    const med = WATER_OPTICAL_PROFILES.mediterranean;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uCoast: {value:null}, uCoastSpan: {value:0}, uCoastOrigin: {value:new THREE.Vector2()},
        uDisp0: { value: null },
        uDisp1: { value: null },
        uDisp2: { value: null },
        uSlope0: { value: null },
        uSlope1: { value: null },
        uSlope2: { value: null },
        uFoamMap: { value: null },
        uFoamDetailTex: { value: null },
        uPatchScales: { value: new THREE.Vector3(248.0, 49.0, 11.3) },
        uUseFFT: { value: 1.0 },
        uTime: { value: 0 },
        uChoppiness: { value: 0.92 },
        uGerstnerWaves: { value: this.gerstnerArray },
        uCameraUnderwater: { value: 0.0 },
        uWakePosDir: { value: this.wakePosDirArray },
        uWakeParams: { value: this.wakeParamsArray },
        uWakeCount: { value: 0 },
        uZodiacTransom: { value: new THREE.Vector4(0, 0, 0, 1) },
        uZodiacWakeState: { value: new THREE.Vector4(0, 0, 0.58, 0) },
        uAbsorption: { value: new THREE.Vector3(...med.absorption) },
        uScattering: { value: new THREE.Vector3(...med.scattering) },
        uSubsurfaceColor: { value: new THREE.Vector3(...med.subsurfaceColor) },
        uIOR: { value: 1.341 },
        uTurbidity: { value: 0.14 },
        uAbsorptionLength: { value: 18.0 },
        uWaterDepth: { value: 260 },
        uSeabedEnabled: { value: 0 },
        uCausticsSync: { value: new THREE.Vector4(0, 1.0, 1.0, 3.2) },
        uFoamIntensity: { value: 0.42 },
        uFoamThreshold: { value: 0.72 },
        uWindSpeed: { value: 5.4 },
        uWindDirVec: { value: new THREE.Vector2(1, 0) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.2, 0.8) },
        uMoonDir: { value: new THREE.Vector3(-0.4, 0.4, -0.8) },
        uSunColor: { value: new THREE.Color(0xffdfa8) },
        uCloudCoverage: { value: 0.26 },
        uSeaMist: { value: 0.14 },
        uRainIntensity: { value: 0.0 },
        uSignificantWaveHeight: { value: 0.58 },
        uZodiacInvMatrix: { value: new THREE.Matrix4() },
        uDamenHull: { value: new THREE.Vector4() },
        uDamenHull2: { value: new THREE.Vector4() },
        uDamenHull3: { value: new THREE.Vector4() },
        uZodiacActive: { value: 0.0 },
        uWakeFieldTex: { value: null },
        uWakeFieldOrigin: { value: new THREE.Vector4(0, 0, 64.0, 1 / 64.0) },
        uWakeFieldParams: { value: new THREE.Vector4(1 / 256, 1.0, 0.0, 0.25) },
        uLodOverlapRanges: { value: new THREE.Vector4(215.0, 285.0, 1850.0, 2400.0) },
      },
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      side: THREE.DoubleSide,
      transparent: false,
      depthWrite: true,
      depthTest: true,
    });
  }

  public update(
    cascades: WaveCascades,
    foamTex: THREE.Texture,
    foamDetailTex: THREE.Texture,
    params: SeaStateParameters,
    sunDir: THREE.Vector3,
    moonDir: THREE.Vector3,
    sunColor: THREE.Color,
    wakePoints: WakePoint[],
    isCameraUnderwater: boolean,
    time: number,
    transomWake?: TransomWakeState
  ): void {
    const u = this.material.uniforms;
    u.uUseFFT.value = cascades.fft.supported ? 1.0 : 0.0;
    u.uDisp0.value = cascades.getDisplacementTexture(0);
    u.uDisp1.value = cascades.getDisplacementTexture(1);
    u.uDisp2.value = cascades.getDisplacementTexture(2);
    u.uSlope0.value = cascades.getSlopeTexture(0);
    u.uSlope1.value = cascades.getSlopeTexture(1);
    u.uSlope2.value = cascades.getSlopeTexture(2);
    u.uPatchScales.value.set(
      cascades.patchScales[0],
      cascades.patchScales[1],
      cascades.patchScales[2]
    );
    u.uFoamMap.value = foamTex;
    u.uFoamDetailTex.value = foamDetailTex;
    u.uCameraUnderwater.value = isCameraUnderwater ? 1.0 : 0.0;

    if (!cascades.fft.supported) {
      const vecs = cascades.getGerstnerFallbackVectors();
      for (let i = 0; i < 12; i++) {
        this.gerstnerArray[i].copy(vecs[i]);
      }
    }

    const opt = resolveWaterClarityOptics(params, _clarityOptics);
    u.uAbsorption.value.set(opt.absorption[0], opt.absorption[1], opt.absorption[2]);
    u.uScattering.value.set(opt.scattering[0], opt.scattering[1], opt.scattering[2]);
    u.uSubsurfaceColor.value.set(
      opt.subsurfaceColor[0],
      opt.subsurfaceColor[1],
      opt.subsurfaceColor[2]
    );
    u.uIOR.value = params.ior;
    u.uTurbidity.value = opt.effectiveTurbidity;
    u.uAbsorptionLength.value = opt.absorptionLength;
    u.uWaterDepth.value = params.waterDepth;
    u.uSeabedEnabled.value = params.seabedEnabled ? 1.0 : 0.0;

    u.uTime.value = time;
    u.uChoppiness.value = params.choppiness;
    u.uFoamIntensity.value = params.foamIntensity;
    u.uFoamThreshold.value = params.foamThreshold;
    u.uWindSpeed.value = params.windSpeed;
    const wRad = (params.windDirection * Math.PI) / 180.0;
    u.uWindDirVec.value.set(Math.cos(wRad), Math.sin(wRad));

    u.uSunDir.value.copy(sunDir);
    u.uMoonDir.value.copy(moonDir);
    u.uSunColor.value.copy(sunColor);
    u.uCloudCoverage.value = params.cloudCoverage;
    u.uSeaMist.value = params.seaMist;
    u.uRainIntensity.value = params.rainIntensity;
    u.uSignificantWaveHeight.value = params.significantWaveHeight;

    const count = Math.min(MAX_WAKE_POINTS, wakePoints.length);
    u.uWakeCount.value = count;
    for (let i = 0; i < count; i++) {
      const wp = wakePoints[i];
      this.wakePosDirArray[i].set(wp.x, wp.z, wp.dirX, wp.dirZ);
      this.wakeParamsArray[i].set(wp.age, wp.intensity, wp.speed, wp.waveHeight);
    }

    if (transomWake && transomWake.active) {
      (u.uZodiacTransom.value as THREE.Vector4).set(
        transomWake.x,
        transomWake.z,
        transomWake.dirX,
        transomWake.dirZ
      );
      (u.uZodiacWakeState.value as THREE.Vector4).set(
        transomWake.speed,
        transomWake.throttle,
        transomWake.waveHeight,
        1.0
      );
    } else {
      (u.uZodiacWakeState.value as THREE.Vector4).set(0, 0, params.significantWaveHeight, 0.0);
    }
  }

  public setHullCutouts(
    vesselActive: boolean,
    vesselMesh: THREE.Object3D,
    vesselMode: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 = 1,
    damen?: DamenSpec
  ): void {
    const u = this.material.uniforms;
    if (damen) {
      (u.uDamenHull.value as THREE.Vector4).set(damen.length / 2, damen.beam / 2, damen.freeboard - .05, damen.stern);
      (u.uDamenHull2.value as THREE.Vector4).set(damen.bowStart, damen.bowPow, damen.sternStart ?? .6, damen.cat?.offset ?? 0);
      (u.uDamenHull3.value as THREE.Vector4).set(damen.cat?.demi ?? 0, damen.cat ? 1 : 0, 0, 0);
    }
    u.uZodiacActive.value = vesselActive ? vesselMode : 0.0;
    if (vesselActive) {
      vesselMesh.updateMatrixWorld(true);
      (u.uZodiacInvMatrix.value as THREE.Matrix4).copy(vesselMesh.matrixWorld).invert();
    }
  }

  public setWakeTurbulenceField(
    tex: THREE.Texture | null,
    meta: WakeFieldOriginUniform,
    active: boolean
  ): void {
    const u = this.material.uniforms;
    u.uWakeFieldTex.value = tex;
    (u.uWakeFieldOrigin.value as THREE.Vector4).set(
      meta.originX,
      meta.originZ,
      meta.worldSize,
      meta.invWorldSize
    );
    const cellSize = meta.worldSize * meta.texelSize;
    (u.uWakeFieldParams.value as THREE.Vector4).set(
      meta.texelSize,
      meta.signedMode,
      active && tex ? 1.0 : 0.0,
      cellSize
    );
  }

  public setCausticsSync(sync: CausticsSyncState): void {
    (this.material.uniforms.uCausticsSync.value as THREE.Vector4).set(
      sync.phase,
      sync.spatialScale,
      sync.intensity,
      sync.sharpness
    );
  }

  public setLodOverlapRanges(ranges: THREE.Vector4): void {
    (this.material.uniforms.uLodOverlapRanges.value as THREE.Vector4).copy(ranges);
  }

  public dispose(): void {
    this.material.dispose();
  }
}
