import { DominantWaveComponent, SeaStateParameters } from './types';

export const GRAVITY = 9.81; // m/s^2
export const SURFACE_TENSION = 0.0728; // N/m (air-seawater)
export const SEAWATER_DENSITY = 1025.0; // kg/m^3

/** Deterministic Mulberry32 PRNG */
export function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded standard normal Gaussian pair via Box-Muller transform */
export function gaussianPair(rng: () => number): [number, number] {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  const mag = Math.sqrt(-2.0 * Math.log(u1));
  const ang = 2.0 * Math.PI * u2;
  return [mag * Math.cos(ang), mag * Math.sin(ang)];
}

/**
 * Gravity-capillary dispersion relation with finite-depth tanh(k*h):
 *   omega(k) = sqrt((g * k + (sigma / rho) * k^3) * tanh(k * h))
 */
export function dispersionOmega(k: number, depth: number): number {
  if (k <= 1e-8) return 0;
  const kh = Math.min(k * Math.max(depth, 0.5), 40.0);
  const tanhKh = Math.tanh(kh);
  const capillary = (SURFACE_TENSION / SEAWATER_DENSITY) * k * k * k;
  return Math.sqrt((GRAVITY * k + capillary) * tanhKh);
}

/**
 * Derivative d(omega)/dk for exact Jacobian transformation S(omega) -> S(k)
 */
export function dispersionDerivative(k: number, depth: number): number {
  if (k <= 1e-8) return 0;
  const h = Math.max(depth, 0.5);
  const kh = Math.min(k * h, 40.0);
  const th = Math.tanh(kh);
  const ch = Math.cosh(kh);
  const sech2 = 1.0 / (ch * ch);
  const capCoeff = SURFACE_TENSION / SEAWATER_DENSITY;
  const term = GRAVITY * k + capCoeff * k * k * k;
  const dTerm = GRAVITY + 3.0 * capCoeff * k * k;
  const omega = Math.sqrt(Math.max(1e-12, term * th));
  return (dTerm * th + term * h * sech2) / (2.0 * omega);
}

/**
 * TMA finite-depth attenuation factor (Kitaigorodskii / Bouws et al., 1985)
 */
export function tmaAttenuation(omega: number, depth: number): number {
  const omegaH = omega * Math.sqrt(Math.max(depth, 0.5) / GRAVITY);
  if (omegaH <= 1.0) {
    return 0.5 * omegaH * omegaH;
  }
  if (omegaH < 2.0) {
    const t = 2.0 - omegaH;
    return 1.0 - 0.5 * t * t;
  }
  return 1.0;
}

/**
 * JONSWAP 1D frequency spectrum S(omega) with fetch-limited wave growth,
 * Pierson-Moskowitz base, Hasselmann peak enhancement gamma = 3.3, and TMA depth factor.
 */
export function jonswapSpectrum(
  omega: number,
  windSpeed: number,
  fetchKm: number,
  depth: number,
  targetPeakPeriod?: number
): number {
  if (omega <= 1e-4) return 0;
  const U = Math.max(0.4, windSpeed);
  const F = Math.max(1000, fetchKm * 1000.0); // meters

  // Fetch-limited dimensionless alpha & peak frequency (Hasselmann et al. 1973)
  const gF_U2 = (GRAVITY * F) / (U * U);
  const alpha = Math.min(0.081, Math.max(0.004, 0.076 * Math.pow(gF_U2, -0.22)));
  const omegaP_fetch = 22.0 * Math.pow((GRAVITY * GRAVITY) / (U * F), 1.0 / 3.0);

  // Blend fetch-predicted peak frequency with explicit user Peak Period Tp when specified
  const omegaP_user = targetPeakPeriod ? (2.0 * Math.PI) / Math.max(1.5, targetPeakPeriod) : omegaP_fetch;
  const omegaP = 0.65 * omegaP_user + 0.35 * omegaP_fetch;

  const sigma = omega <= omegaP ? 0.07 : 0.09;
  const r = Math.exp(-0.5 * Math.pow((omega - omegaP) / (sigma * omegaP), 2.0));
  const gamma = 3.3;

  // Pierson-Moskowitz core
  const pm =
    (alpha * GRAVITY * GRAVITY) / Math.pow(omega, 5.0) *
    Math.exp(-1.25 * Math.pow(omegaP / omega, 4.0));

  // Peak enhancement * TMA finite-depth factor
  const tma = tmaAttenuation(omega, depth);
  return pm * Math.pow(gamma, r) * tma;
}

/**
 * Horvath / Hasselmann directional spreading function D(theta, omega)
 * Normalized so integral over [-pi, pi] equals ~1.
 */
export function directionalSpreading(thetaDiff: number, omega: number, omegaP: number, swellTightness = 0): number {
  const halfAngle = thetaDiff * 0.5;
  const cosHalf = Math.cos(halfAngle);
  // Hasselmann frequency-dependent spreading exponent s
  const ratio = omega / Math.max(0.05, omegaP);
  const sBase = ratio <= 1.0 ? 6.97 * Math.pow(ratio, 4.06) : 9.77 * Math.pow(ratio, -2.33);
  const s = Math.min(24.0, Math.max(1.5, sBase + swellTightness));

  // Normalization constant for cos^(2s)(theta/2)
  // Using Stirling-accurate closed-form approximation for 2^(2s-1)/pi * Gamma(s+1)^2 / Gamma(2s+1)
  const norm = Math.sqrt(s / Math.PI) * (1.0 + 0.125 / Math.max(1.0, s));
  const directional = norm * Math.pow(Math.max(0.0, cosHalf), 2.0 * s);

  // Small counter-wind reflection term (~4% energy) to avoid overly sterile unidirectional ridges
  const backScatter = 0.04 / (2.0 * Math.PI);
  return directional * 0.96 + backScatter;
}

export interface CascadeSpectrumSpec {
  cascadeIndex: number;
  lengthScale: number; // L in meters
  kMin: number; // rad/m
  kMax: number; // rad/m
  choppinessScale: number;
}

export interface GeneratedCascadeSpectrum {
  size: number;
  lengthScale: number;
  /** Packed RGBA Float32Array: (h0.re, h0.im, h0_conj.re, h0_conj.im) */
  h0Data: Float32Array;
  /** Packed RGBA Float32Array: (kx, kz, omega, kMag) */
  waveData: Float32Array;
  /** Computed spectral variance m0 for this cascade before final Hs normalization */
  varianceM0: number;
  /** Top energy wave modes for zero-stall CPU buoyancy queries */
  dominantModes: DominantWaveComponent[];
}

export interface MultiCascadeSpectrumResult {
  cascades: GeneratedCascadeSpectrum[];
  /** Unnormalized total significant wave height 4 * sqrt(sum m0) */
  rawHs: number;
  /** Normalization scale applied to h0 amplitudes to match target Hs */
  normalizationScale: number;
  /** Final achieved Hs from integrated spectrum */
  normalizedHs: number;
  /** Combined top dominant waves across cascades for CPU buoyancy queries */
  dominantWaves: DominantWaveComponent[];
}

/**
 * Generates initial Fourier amplitudes h0(k) and Hermitian-conjugate pairs h0*(-k)
 * across 3 disjoint wavenumber cascades, normalizing total spectral energy to target Hs.
 */
export function generateMultiCascadeSpectra(
  params: SeaStateParameters,
  size: number,
  cascadeSpecs: CascadeSpectrumSpec[]
): MultiCascadeSpectrumResult {
  const windRad = (params.windDirection * Math.PI) / 180.0;
  const swellRad = (params.swellDirection * Math.PI) / 180.0;
  const omegaPWind = (2.0 * Math.PI) / Math.max(1.8, params.peakWavePeriod);
  const omegaPSwell = (2.0 * Math.PI) / Math.max(5.0, params.swellPeriod);

  // Target total variance m0 = (Hs / 4)^2 + (Hswell / 4)^2
  const windM0Target = Math.pow(params.significantWaveHeight / 4.0, 2.0);
  const swellM0Target = Math.pow(params.swellHeight / 4.0, 2.0);

  const generated: GeneratedCascadeSpectrum[] = [];
  let totalRawM0 = 0;

  for (const spec of cascadeSpecs) {
    const rng = createSeededRng(params.seed + spec.cascadeIndex * 7919 + 17);
    const L = spec.lengthScale;
    const dk = (2.0 * Math.PI) / L;
    const dk2 = dk * dk;

    // Temporary complex grid for h0(kx, kz) before packing conjugates
    const h0Re = new Float32Array(size * size);
    const h0Im = new Float32Array(size * size);
    const waveData = new Float32Array(size * size * 4);
    const candidates: DominantWaveComponent[] = [];

    let cascadeM0 = 0;
    const half = size / 2;

    for (let m = 0; m < size; m++) {
      const mz = m < half ? m : m - size;
      const kz = mz * dk;
      for (let n = 0; n < size; n++) {
        const nx = n < half ? n : n - size;
        const kx = nx * dk;
        const idx = m * size + n;
        const kMag = Math.hypot(kx, kz);
        const omega = dispersionOmega(kMag, params.waterDepth);

        waveData[idx * 4 + 0] = kx;
        waveData[idx * 4 + 1] = kz;
        waveData[idx * 4 + 2] = omega;
        waveData[idx * 4 + 3] = kMag;

        // Disjoint wavenumber bandpass prevents spectral double-counting across cascades
        if (kMag < spec.kMin || kMag > spec.kMax || kMag < 1e-5) {
          continue;
        }

        // Smooth cosine rolloff at band edges (3% band width) to avoid ringing artifacts
        const bandSpan = Math.max(1e-4, spec.kMax - spec.kMin);
        const edge = Math.min(0.06 * bandSpan, 0.12 * spec.kMin + 0.01);
        let windowFactor = 1.0;
        if (spec.cascadeIndex > 0 && kMag < spec.kMin + edge) {
          const t = (kMag - spec.kMin) / Math.max(1e-5, edge);
          windowFactor *= 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, t)));
        }
        if (spec.cascadeIndex < cascadeSpecs.length - 1 && kMag > spec.kMax - edge) {
          const t = (spec.kMax - kMag) / Math.max(1e-5, edge);
          windowFactor *= 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, t)));
        }

        const theta = Math.atan2(kz, kx);
        const dOmegaDk = dispersionDerivative(kMag, params.waterDepth);
        const jacobianW2K = dOmegaDk / kMag; // |d omega / dk| / k

        // 1. Wind-sea JONSWAP/TMA energy density
        const sWind = jonswapSpectrum(
          omega,
          params.windSpeed,
          params.fetch,
          params.waterDepth,
          params.peakWavePeriod
        );
        const dirWind = directionalSpreading(theta - windRad, omega, omegaPWind, 0);
        let energyDensity = sWind * dirWind * jacobianW2K;

        // 2. Independent narrow-band ocean swell system
        if (params.swellHeight > 0.01 && spec.cascadeIndex <= 1) {
          const swellBandwidth = 0.14 * omegaPSwell;
          const swellGauss = Math.exp(
            -0.5 * Math.pow((omega - omegaPSwell) / Math.max(0.02, swellBandwidth), 2.0)
          );
          const dirSwell = directionalSpreading(theta - swellRad, omega, omegaPSwell, 10.0);
          // Scale swell spectral energy proportionally to swellM0Target
          const swellEnergy =
            (swellM0Target / Math.max(0.05, swellBandwidth * Math.sqrt(2 * Math.PI))) *
            swellGauss *
            dirSwell *
            jacobianW2K *
            1.45;
          energyDensity += swellEnergy;
        }

        // High-frequency capillary boost on Cascade 2 so small ripples stay crisp even in mild winds
        if (spec.cascadeIndex === 2) {
          const capBoost = 1.0 + 0.35 * Math.min(1.0, params.windSpeed / 8.0);
          energyDensity *= capBoost;
        }

        const variance = Math.max(0, 2.0 * energyDensity * dk2 * windowFactor);
        if (variance <= 1e-16) continue;

        const [gr, gi] = gaussianPair(rng);
        // Tessendorf factor 1/sqrt(2) * (xi_r + i xi_i) * sqrt(P(k))
        const ampScale = Math.sqrt(variance * 0.5);
        const re = gr * ampScale;
        const im = gi * ampScale;

        h0Re[idx] = re;
        h0Im[idx] = im;

        // Expected variance contribution: E[|h0|^2] = variance
        cascadeM0 += (re * re + im * im) * 0.5;

        // Track high-energy long/medium modes for phase-locked CPU buoyancy queries
        const amp = Math.hypot(re, im);
        if (spec.cascadeIndex <= 1 && amp > 0.002) {
          candidates.push({
            kx,
            kz,
            kMag,
            omega,
            amplitude: amp,
            phase: Math.atan2(im, re),
            choppiness: params.choppiness * spec.choppinessScale,
          });
        }
      }
    }

    totalRawM0 += cascadeM0;

    // Pack h0(k) and Hermitian pair h0*(-k) into RGBA float texture
    const h0Data = new Float32Array(size * size * 4);
    for (let m = 0; m < size; m++) {
      const mNeg = (size - m) % size;
      for (let n = 0; n < size; n++) {
        const nNeg = (size - n) % size;
        const idx = m * size + n;
        const negIdx = mNeg * size + nNeg;
        h0Data[idx * 4 + 0] = h0Re[idx];
        h0Data[idx * 4 + 1] = h0Im[idx];
        // Conjugate of h0(-k) = (re, -im)
        h0Data[idx * 4 + 2] = h0Re[negIdx];
        h0Data[idx * 4 + 3] = -h0Im[negIdx];
      }
    }

    candidates.sort((a, b) => b.amplitude - a.amplitude);

    generated.push({
      size,
      lengthScale: L,
      h0Data,
      waveData,
      varianceM0: cascadeM0,
      dominantModes: candidates.slice(0, 14),
    });
  }

  // Normalize total spectral energy against target combined significant wave height
  const targetCombinedM0 = Math.max(1e-6, windM0Target + swellM0Target);
  const rawHs = 4.0 * Math.sqrt(Math.max(1e-12, totalRawM0));
  const targetCombinedHs = 4.0 * Math.sqrt(targetCombinedM0);
  const normalizationScale =
    totalRawM0 > 1e-12 ? Math.min(8.0, Math.max(0.08, targetCombinedHs / rawHs)) : 1.0;

  let finalM0 = 0;
  const allDominant: DominantWaveComponent[] = [];

  for (const c of generated) {
    const data = c.h0Data;
    for (let i = 0; i < data.length; i++) {
      data[i] *= normalizationScale;
    }
    c.varianceM0 *= normalizationScale * normalizationScale;
    finalM0 += c.varianceM0;

    for (const mode of c.dominantModes) {
      mode.amplitude *= normalizationScale;
      allDominant.push(mode);
    }
  }

  // Keep top 24 highest-energy wave modes for fast O(24) buoyancy & velocity sampling
  allDominant.sort((a, b) => b.amplitude - a.amplitude);
  const dominantWaves = allDominant.slice(0, 24);

  // Re-calibrate CPU proxy RMS to match full FFT cascade variance so floating hulls experience full Hs
  let proxyM0 = 0;
  for (const w of dominantWaves) {
    proxyM0 += 0.5 * w.amplitude * w.amplitude;
  }
  if (proxyM0 > 1e-8 && finalM0 > 1e-8) {
    const proxyGain = Math.min(2.6, Math.sqrt(finalM0 / proxyM0) * 0.72);
    for (const w of dominantWaves) {
      w.amplitude *= proxyGain;
    }
  }

  return {
    cascades: generated,
    rawHs,
    normalizationScale,
    normalizedHs: 4.0 * Math.sqrt(Math.max(1e-12, finalM0)),
    dominantWaves,
  };
}
