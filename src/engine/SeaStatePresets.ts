import { lerpCircular } from './WeatherDynamics';
import {
  QualityLevel,
  QualityProfile,
  SeaStateParameters,
  WaterClarityOptics,
  WaterOpticalProfile,
  WaterOpticalType,
} from './types';

/**
 * Jerlov-inspired seawater optical profiles.
 * Absorption coefficients (R=650nm, G=530nm, B=460nm) are physically informed in m^-1.
 */
export const WATER_OPTICAL_PROFILES: Record<WaterOpticalType, WaterOpticalProfile> = {
  tropical: {
    id: 'tropical',
    label: 'Crystal-Clear Tropical',
    jerlovClass: 'Jerlov I',
    absorption: [0.34, 0.052, 0.019],
    scattering: [0.008, 0.036, 0.058],
    subsurfaceColor: [0.04, 0.56, 0.62],
    ior: 1.339,
    defaultTurbidity: 0.06,
    defaultClarity: 0.94,
  },
  mediterranean: {
    id: 'mediterranean',
    label: 'Mediterranean Blue',
    jerlovClass: 'Jerlov IA',
    absorption: [0.38, 0.068, 0.028],
    scattering: [0.006, 0.025, 0.048],
    subsurfaceColor: [0.03, 0.34, 0.44],
    ior: 1.341,
    defaultTurbidity: 0.14,
    defaultClarity: 0.76,
  },
  deep_atlantic: {
    id: 'deep_atlantic',
    label: 'Deep Atlantic Ocean',
    jerlovClass: 'Jerlov IB / II',
    absorption: [0.46, 0.115, 0.068],
    scattering: [0.005, 0.017, 0.028],
    subsurfaceColor: [0.02, 0.22, 0.27],
    ior: 1.342,
    defaultTurbidity: 0.22,
    defaultClarity: 0.62,
  },
  coastal_green: {
    id: 'coastal_green',
    label: 'Green Coastal Water',
    jerlovClass: 'Jerlov 1C / 3C',
    absorption: [0.48, 0.135, 0.22],
    scattering: [0.018, 0.046, 0.026],
    subsurfaceColor: [0.07, 0.34, 0.22],
    ior: 1.34,
    defaultTurbidity: 0.44,
    defaultClarity: 0.36,
  },
  turbid_harbor: {
    id: 'turbid_harbor',
    label: 'Turbid Harbor Water',
    jerlovClass: 'Jerlov 5C / 7C',
    absorption: [0.62, 0.34, 0.52],
    scattering: [0.052, 0.064, 0.038],
    subsurfaceColor: [0.14, 0.24, 0.17],
    ior: 1.343,
    defaultTurbidity: 0.76,
    defaultClarity: 0.14,
  },
};

/** Maps water clarity [0 = murky coastal .. 1 = crystal clear tropical] to Beer-Lambert absorption length (m) */
export function absorptionLengthFromClarity(clarity: number): number {
  const c = Math.min(1, Math.max(0, clarity));
  return 2.2 * Math.pow(36.0 / 2.2, c);
}

/** Maps water clarity [0..1] to physically paired suspended-particulate turbidity [0.03..0.92] */
export function turbidityFromClarity(clarity: number): number {
  const c = Math.min(1, Math.max(0, clarity));
  return Math.round((0.03 + 0.89 * Math.pow(1 - c, 1.18)) * 100) / 100;
}

/** Inverse approximation used when loading legacy presets that only stored turbidity */
export function clarityFromTurbidity(turbidity: number): number {
  const t = Math.min(1, Math.max(0, turbidity));
  const norm = Math.min(1, Math.max(0, (t - 0.03) / 0.89));
  return Math.min(1, Math.max(0, 1 - Math.pow(norm, 1 / 1.18)));
}

function lerpTriple(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
  out: [number, number, number]
): void {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
}

/**
 * Resolves effective underwater & surface optical coefficients from SeaStateParameters.
 * Smoothly transitions between murky coastal water (clarity=0, absorption length ~2.2m)
 * and crystal-clear tropical water (clarity=1, absorption length ~36m) while preserving
 * each Jerlov profile's curated look at its default clarity.
 */
export function resolveWaterClarityOptics(
  params: SeaStateParameters,
  out?: WaterClarityOptics
): WaterClarityOptics {
  const target: WaterClarityOptics = out ?? {
    clarity: 0.76,
    absorptionLength: 18,
    effectiveTurbidity: 0.14,
    absorption: [0.38, 0.068, 0.028],
    scattering: [0.006, 0.025, 0.048],
    subsurfaceColor: [0.03, 0.34, 0.44],
  };

  const clarity = Math.min(1, Math.max(0, params.waterClarity));
  const baseOpt = WATER_OPTICAL_PROFILES[params.waterType];
  const tropicalOpt = WATER_OPTICAL_PROFILES.tropical;
  const coastalOpt = WATER_OPTICAL_PROFILES.coastal_green;
  const murkyOpt = WATER_OPTICAL_PROFILES.turbid_harbor;

  const absLen = absorptionLengthFromClarity(clarity);
  const baseAbsLen = absorptionLengthFromClarity(baseOpt.defaultClarity);

  if (clarity >= baseOpt.defaultClarity) {
    const span = Math.max(0.001, 1.0 - baseOpt.defaultClarity);
    const t = Math.min(1, Math.max(0, (clarity - baseOpt.defaultClarity) / span));
    lerpTriple(baseOpt.absorption, tropicalOpt.absorption, t, target.absorption);
    lerpTriple(baseOpt.scattering, tropicalOpt.scattering, t, target.scattering);
    lerpTriple(baseOpt.subsurfaceColor, tropicalOpt.subsurfaceColor, t, target.subsurfaceColor);
  } else {
    const span = Math.max(0.001, baseOpt.defaultClarity);
    const u = Math.min(1, Math.max(0, (baseOpt.defaultClarity - clarity) / span));
    if (params.waterType === 'turbid_harbor' || u >= 0.55) {
      const mT =
        params.waterType === 'turbid_harbor'
          ? u
          : Math.min(1, Math.max(0, (u - 0.55) / 0.45));
      const fromOpt = params.waterType === 'turbid_harbor' ? baseOpt : coastalOpt;
      lerpTriple(fromOpt.absorption, murkyOpt.absorption, mT, target.absorption);
      lerpTriple(fromOpt.scattering, murkyOpt.scattering, mT, target.scattering);
      lerpTriple(fromOpt.subsurfaceColor, murkyOpt.subsurfaceColor, mT, target.subsurfaceColor);
    } else {
      const cT = u / 0.55;
      lerpTriple(baseOpt.absorption, coastalOpt.absorption, cT, target.absorption);
      lerpTriple(baseOpt.scattering, coastalOpt.scattering, cT, target.scattering);
      lerpTriple(baseOpt.subsurfaceColor, coastalOpt.subsurfaceColor, cT, target.subsurfaceColor);
    }
  }

  // Modulate absorption coefficients cleanly by inverse absorption length ratio
  const lengthRatio = Math.min(2.6, Math.max(0.45, Math.pow(baseAbsLen / absLen, 0.38)));
  target.absorption[0] *= lengthRatio;
  target.absorption[1] *= lengthRatio;
  target.absorption[2] *= lengthRatio;

  const clarityTurb = 0.03 + 0.89 * Math.pow(1 - clarity, 1.18);
  target.clarity = clarity;
  target.absorptionLength = absLen;
  target.effectiveTurbidity = Math.min(
    0.96,
    Math.max(0.02, params.turbidity * 0.45 + clarityTurb * 0.55)
  );
  return target;
}

export const QUALITY_PROFILES: Record<QualityLevel, QualityProfile> = {
  low: {
    level: 'low',
    label: 'Low',
    fftSize: 128,
    clipmapGridSize: 48,
    clipmapRings: 5,
    renderScale: 0.75,
    maxParticles: 400,
    causticsEnabled: false,
    godRaysEnabled: false,
    reflectionQuality: 'low',
  },
  medium: {
    level: 'medium',
    label: 'Medium',
    fftSize: 128,
    clipmapGridSize: 64,
    clipmapRings: 6,
    renderScale: 0.9,
    maxParticles: 1000,
    causticsEnabled: true,
    godRaysEnabled: false,
    reflectionQuality: 'medium',
  },
  high: {
    level: 'high',
    label: 'High',
    fftSize: 256,
    clipmapGridSize: 80,
    clipmapRings: 7,
    renderScale: 1.0,
    maxParticles: 2200,
    causticsEnabled: true,
    godRaysEnabled: true,
    reflectionQuality: 'high',
  },
  ultra: {
    level: 'ultra',
    label: 'Ultra',
    fftSize: 256,
    clipmapGridSize: 112,
    clipmapRings: 8,
    renderScale: 1.0,
    maxParticles: 4000,
    causticsEnabled: true,
    godRaysEnabled: true,
    reflectionQuality: 'high',
  },
  cinematic: {
    level: 'cinematic',
    label: 'Cinematic',
    fftSize: 512,
    clipmapGridSize: 128,
    clipmapRings: 8,
    renderScale: 1.0,
    maxParticles: 6000,
    causticsEnabled: true,
    godRaysEnabled: true,
    reflectionQuality: 'high',
  },
};

/**
 * Original 14 sea-state presets plus two visual weather profiles.
 * Default launch preset: Calm Mediterranean at Golden Hour (index 1: 'calm_mediterranean').
 */
export const SEA_STATE_PRESETS: SeaStateParameters[] = [
  {
    presetId: 'mirror_sea',
    name: 'Mirror Sea',
    windSpeed: 1.1,
    windDirection: 215,
    significantWaveHeight: 0.08,
    peakWavePeriod: 3.4,
    fetch: 12,
    waterDepth: 140,
    choppiness: 0.25,
    swellHeight: 0.06,
    swellPeriod: 9.5,
    swellDirection: 245,
    foamIntensity: 0.05,
    foamPersistence: 0.3,
    foamThreshold: 0.95,
    waterType: 'mediterranean',
    waterClarity: 0.8,
    turbidity: 0.1,
    ior: 1.34,
    seabedEnabled: false,
    sunElevation: 24,
    sunAzimuth: 145,
    timeOfDay: 9.2,
    cloudCoverage: 0.12,
    rainIntensity: 0.0,
    seaMist: 0.1,
    exposure: 1.05,
    simulationSpeed: 1.0,
    seed: 1337,
  },
  {
    presetId: 'calm_mediterranean',
    name: 'Calm Mediterranean',
    windSpeed: 5.4,
    windDirection: 238,
    significantWaveHeight: 0.58,
    peakWavePeriod: 5.8,
    fetch: 85,
    waterDepth: 260,
    choppiness: 0.92,
    swellHeight: 0.28,
    swellPeriod: 8.6,
    swellDirection: 262,
    foamIntensity: 0.42,
    foamPersistence: 0.62,
    foamThreshold: 0.72,
    waterType: 'mediterranean',
    waterClarity: 0.76,
    turbidity: 0.14,
    ior: 1.341,
    seabedEnabled: false,
    sunElevation: 9.5,
    sunAzimuth: 244,
    timeOfDay: 18.6,
    cloudCoverage: 0.26,
    rainIntensity: 0.0,
    seaMist: 0.14,
    exposure: 1.12,
    simulationSpeed: 1.0,
    seed: 4207,
  },
  {
    presetId: 'tropical_paradise',
    name: 'Tropical Paradise',
    windSpeed: 4.8,
    windDirection: 112,
    significantWaveHeight: 0.42,
    peakWavePeriod: 5.2,
    fetch: 48,
    waterDepth: 9.5,
    choppiness: 0.78,
    swellHeight: 0.22,
    swellPeriod: 8.0,
    swellDirection: 130,
    foamIntensity: 0.45,
    foamPersistence: 0.58,
    foamThreshold: 0.75,
    waterType: 'tropical',
    waterClarity: 0.94,
    turbidity: 0.08,
    ior: 1.339,
    seabedEnabled: true,
    sunElevation: 56,
    sunAzimuth: 162,
    timeOfDay: 12.8,
    cloudCoverage: 0.22,
    rainIntensity: 0.0,
    seaMist: 0.05,
    exposure: 1.02,
    simulationSpeed: 1.0,
    seed: 2049,
  },
  {
    presetId: 'light_breeze',
    name: 'Light Breeze',
    windSpeed: 6.8,
    windDirection: 195,
    significantWaveHeight: 0.82,
    peakWavePeriod: 6.4,
    fetch: 120,
    waterDepth: 450,
    choppiness: 1.08,
    swellHeight: 0.35,
    swellPeriod: 9.4,
    swellDirection: 220,
    foamIntensity: 0.62,
    foamPersistence: 0.68,
    foamThreshold: 0.66,
    waterType: 'mediterranean',
    waterClarity: 0.72,
    turbidity: 0.16,
    ior: 1.341,
    seabedEnabled: false,
    sunElevation: 38,
    sunAzimuth: 190,
    timeOfDay: 14.5,
    cloudCoverage: 0.34,
    rainIntensity: 0.0,
    seaMist: 0.12,
    exposure: 1.04,
    simulationSpeed: 1.0,
    seed: 5120,
  },
  {
    presetId: 'deep_atlantic',
    name: 'Deep Atlantic Ocean',
    windSpeed: 11.8,
    windDirection: 270,
    significantWaveHeight: 2.35,
    peakWavePeriod: 9.8,
    fetch: 340,
    waterDepth: 1800,
    choppiness: 1.34,
    swellHeight: 1.15,
    swellPeriod: 12.8,
    swellDirection: 292,
    foamIntensity: 1.05,
    foamPersistence: 0.78,
    foamThreshold: 0.56,
    waterType: 'deep_atlantic',
    waterClarity: 0.62,
    turbidity: 0.22,
    ior: 1.342,
    seabedEnabled: false,
    sunElevation: 28,
    sunAzimuth: 215,
    timeOfDay: 15.8,
    cloudCoverage: 0.48,
    rainIntensity: 0.0,
    seaMist: 0.24,
    exposure: 1.05,
    simulationSpeed: 1.0,
    seed: 7811,
  },
  {
    presetId: 'rough_sea',
    name: 'Rough Sea',
    windSpeed: 16.5,
    windDirection: 255,
    significantWaveHeight: 3.9,
    peakWavePeriod: 11.2,
    fetch: 420,
    waterDepth: 1400,
    choppiness: 1.52,
    swellHeight: 1.6,
    swellPeriod: 13.5,
    swellDirection: 278,
    foamIntensity: 1.32,
    foamPersistence: 0.84,
    foamThreshold: 0.46,
    waterType: 'deep_atlantic',
    waterClarity: 0.5,
    turbidity: 0.3,
    ior: 1.342,
    seabedEnabled: false,
    sunElevation: 18,
    sunAzimuth: 228,
    timeOfDay: 16.6,
    cloudCoverage: 0.74,
    rainIntensity: 0.15,
    seaMist: 0.42,
    exposure: 1.08,
    simulationSpeed: 1.0,
    seed: 8821,
  },
  {
    presetId: 'storm',
    name: 'Storm',
    windSpeed: 21.0,
    windDirection: 248,
    significantWaveHeight: 5.4,
    peakWavePeriod: 12.6,
    fetch: 480,
    waterDepth: 1500,
    choppiness: 1.66,
    swellHeight: 2.2,
    swellPeriod: 14.6,
    swellDirection: 270,
    foamIntensity: 1.82,
    foamPersistence: 0.92,
    foamThreshold: 0.34,
    waterType: 'deep_atlantic',
    waterClarity: 0.36,
    turbidity: 0.42,
    ior: 1.343,
    seabedEnabled: false,
    sunElevation: 14,
    sunAzimuth: 218,
    timeOfDay: 16.9,
    cloudCoverage: 0.95,
    rainIntensity: 0.72,
    seaMist: 0.68,
    exposure: 0.86,
    simulationSpeed: 1.0,
    seed: 9041,
  },
  {
    presetId: 'heavy_storm',
    name: 'Heavy Storm',
    windSpeed: 23.5,
    windDirection: 240,
    significantWaveHeight: 6.4,
    peakWavePeriod: 13.4,
    fetch: 520,
    waterDepth: 1600,
    choppiness: 1.68,
    swellHeight: 2.4,
    swellPeriod: 15.2,
    swellDirection: 265,
    foamIntensity: 1.65,
    foamPersistence: 0.9,
    foamThreshold: 0.36,
    waterType: 'deep_atlantic',
    waterClarity: 0.34,
    turbidity: 0.44,
    ior: 1.343,
    seabedEnabled: false,
    sunElevation: 12,
    sunAzimuth: 210,
    timeOfDay: 17.2,
    cloudCoverage: 0.92,
    rainIntensity: 0.78,
    seaMist: 0.72,
    exposure: 1.15,
    simulationSpeed: 1.0,
    seed: 9103,
  },
  {
    presetId: 'extreme_ocean',
    name: 'Extreme Ocean',
    windSpeed: 31.0,
    windDirection: 262,
    significantWaveHeight: 9.2,
    peakWavePeriod: 15.6,
    fetch: 600,
    waterDepth: 2000,
    choppiness: 1.82,
    swellHeight: 3.4,
    swellPeriod: 16.8,
    swellDirection: 280,
    foamIntensity: 1.9,
    foamPersistence: 0.94,
    foamThreshold: 0.28,
    waterType: 'deep_atlantic',
    waterClarity: 0.28,
    turbidity: 0.52,
    ior: 1.343,
    seabedEnabled: false,
    sunElevation: 8,
    sunAzimuth: 220,
    timeOfDay: 17.6,
    cloudCoverage: 0.98,
    rainIntensity: 0.95,
    seaMist: 0.88,
    exposure: 1.18,
    simulationSpeed: 1.0,
    seed: 9973,
  },
  {
    presetId: 'golden_sunset',
    name: 'Golden Sunset',
    windSpeed: 6.2,
    windDirection: 252,
    significantWaveHeight: 0.74,
    peakWavePeriod: 6.6,
    fetch: 110,
    waterDepth: 320,
    choppiness: 1.02,
    swellHeight: 0.42,
    swellPeriod: 10.2,
    swellDirection: 274,
    foamIntensity: 0.56,
    foamPersistence: 0.66,
    foamThreshold: 0.68,
    waterType: 'mediterranean',
    waterClarity: 0.74,
    turbidity: 0.16,
    ior: 1.341,
    seabedEnabled: false,
    sunElevation: 3.6,
    sunAzimuth: 258,
    timeOfDay: 19.3,
    cloudCoverage: 0.36,
    rainIntensity: 0.0,
    seaMist: 0.2,
    exposure: 1.22,
    simulationSpeed: 1.0,
    seed: 6011,
  },
  {
    presetId: 'moonlit_ocean',
    name: 'Moonlit Ocean',
    windSpeed: 7.4,
    windDirection: 225,
    significantWaveHeight: 1.05,
    peakWavePeriod: 7.4,
    fetch: 180,
    waterDepth: 720,
    choppiness: 1.12,
    swellHeight: 0.52,
    swellPeriod: 10.8,
    swellDirection: 250,
    foamIntensity: 0.68,
    foamPersistence: 0.72,
    foamThreshold: 0.62,
    waterType: 'deep_atlantic',
    waterClarity: 0.66,
    turbidity: 0.18,
    ior: 1.341,
    seabedEnabled: false,
    sunElevation: -8.5,
    sunAzimuth: 225,
    timeOfDay: 22.8,
    cloudCoverage: 0.24,
    rainIntensity: 0.0,
    seaMist: 0.18,
    exposure: 1.38,
    simulationSpeed: 1.0,
    seed: 3119,
  },
  {
    presetId: 'rainy_ocean',
    name: 'Rainy Ocean',
    windSpeed: 10.2,
    windDirection: 205,
    significantWaveHeight: 1.65,
    peakWavePeriod: 7.8,
    fetch: 210,
    waterDepth: 360,
    choppiness: 1.24,
    swellHeight: 0.65,
    swellPeriod: 10.5,
    swellDirection: 235,
    foamIntensity: 0.92,
    foamPersistence: 0.76,
    foamThreshold: 0.58,
    waterType: 'coastal_green',
    waterClarity: 0.38,
    turbidity: 0.38,
    ior: 1.341,
    seabedEnabled: false,
    sunElevation: 22,
    sunAzimuth: 185,
    timeOfDay: 15.2,
    cloudCoverage: 0.88,
    rainIntensity: 0.86,
    seaMist: 0.56,
    exposure: 1.12,
    simulationSpeed: 1.0,
    seed: 4412,
  },
  {
    presetId: 'coastal_harbor',
    name: 'Coastal Harbor',
    windSpeed: 4.5,
    windDirection: 165,
    significantWaveHeight: 0.36,
    peakWavePeriod: 4.4,
    fetch: 18,
    waterDepth: 7.5,
    choppiness: 0.74,
    swellHeight: 0.14,
    swellPeriod: 7.2,
    swellDirection: 188,
    foamIntensity: 0.52,
    foamPersistence: 0.68,
    foamThreshold: 0.72,
    waterType: 'turbid_harbor',
    waterClarity: 0.14,
    turbidity: 0.68,
    ior: 1.343,
    seabedEnabled: true,
    sunElevation: 31,
    sunAzimuth: 132,
    timeOfDay: 10.4,
    cloudCoverage: 0.42,
    rainIntensity: 0.0,
    seaMist: 0.18,
    exposure: 1.04,
    simulationSpeed: 1.0,
    seed: 1907,
  },
  {
    presetId: 'underwater_exploration',
    name: 'Underwater Exploration',
    windSpeed: 4.2,
    windDirection: 140,
    significantWaveHeight: 0.38,
    peakWavePeriod: 5.0,
    fetch: 42,
    waterDepth: 11.0,
    choppiness: 0.76,
    swellHeight: 0.18,
    swellPeriod: 8.4,
    swellDirection: 160,
    foamIntensity: 0.38,
    foamPersistence: 0.54,
    foamThreshold: 0.78,
    waterType: 'tropical',
    waterClarity: 0.92,
    turbidity: 0.1,
    ior: 1.339,
    seabedEnabled: true,
    sunElevation: 62,
    sunAzimuth: 170,
    timeOfDay: 12.2,
    cloudCoverage: 0.16,
    rainIntensity: 0.0,
    seaMist: 0.04,
    exposure: 1.08,
    simulationSpeed: 1.0,
    seed: 2771,
  },
];

// Additional atmosphere profiles preserve the original calm-water spectrum parameters.
// These are artistic weather presets, not measured meteorological scenarios.
SEA_STATE_PRESETS.push(
  { ...SEA_STATE_PRESETS[1], presetId:'morning_mist', name:'Morning Mist', timeOfDay:6,
    sunElevation:7.5, sunAzimuth:88, cloudCoverage:.36, rainIntensity:0, seaMist:.78, exposure:1.09 },
  { ...SEA_STATE_PRESETS[1], presetId:'passing_shower', name:'Passing Shower', timeOfDay:12.5,
    sunElevation:62, sunAzimuth:176, cloudCoverage:.76, rainIntensity:.52, seaMist:.38, exposure:.877084 }
);

export const DEFAULT_SEA_STATE: SeaStateParameters = {
  ...SEA_STATE_PRESETS[1], // Calm Mediterranean at Golden Hour
};

const STORAGE_KEY = 'ocean_engine_custom_presets_v1';

export function getPresetById(id: string): SeaStateParameters | undefined {
  return SEA_STATE_PRESETS.find((p) => p.presetId === id);
}

export function loadSavedPresets(): SeaStateParameters[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidSeaState).map(sanitizeSeaState);
  } catch {
    return [];
  }
}

export function saveCustomPreset(preset: SeaStateParameters): SeaStateParameters[] {
  const existing = loadSavedPresets().filter((p) => p.presetId !== preset.presetId);
  const next = [sanitizeSeaState(preset), ...existing].slice(0, 20);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors cleanly
  }
  return next;
}

export function deleteCustomPreset(presetId: string): SeaStateParameters[] {
  const next = loadSavedPresets().filter((p) => p.presetId !== presetId);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function isValidSeaState(obj: unknown): obj is Partial<SeaStateParameters> {
  return typeof obj === 'object' && obj !== null && typeof (obj as SeaStateParameters).windSpeed === 'number';
}

export function sanitizeSeaState(input: Partial<SeaStateParameters>): SeaStateParameters {
  const clamp = (v: number | undefined, lo: number, hi: number, fallback: number) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
    return Math.min(hi, Math.max(lo, v));
  };
  const validTypes: WaterOpticalType[] = [
    'tropical',
    'mediterranean',
    'deep_atlantic',
    'coastal_green',
    'turbid_harbor',
  ];
  const waterType = validTypes.includes(input.waterType as WaterOpticalType)
    ? (input.waterType as WaterOpticalType)
    : DEFAULT_SEA_STATE.waterType;

  return {
    presetId: typeof input.presetId === 'string' && input.presetId.trim() ? input.presetId.trim() : `custom_${Date.now()}`,
    name: typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 48) : 'Custom Sea State',
    windSpeed: clamp(input.windSpeed, 0.2, 36, DEFAULT_SEA_STATE.windSpeed),
    windDirection: ((clamp(input.windDirection, -360, 720, DEFAULT_SEA_STATE.windDirection) % 360) + 360) % 360,
    significantWaveHeight: clamp(input.significantWaveHeight, 0.04, 12, DEFAULT_SEA_STATE.significantWaveHeight),
    peakWavePeriod: clamp(input.peakWavePeriod, 2.0, 20, DEFAULT_SEA_STATE.peakWavePeriod),
    fetch: clamp(input.fetch, 2, 600, DEFAULT_SEA_STATE.fetch),
    waterDepth: clamp(input.waterDepth, 2, 2000, DEFAULT_SEA_STATE.waterDepth),
    choppiness: clamp(input.choppiness, 0, 2.2, DEFAULT_SEA_STATE.choppiness),
    swellHeight: clamp(input.swellHeight, 0, 4.5, DEFAULT_SEA_STATE.swellHeight),
    swellPeriod: clamp(input.swellPeriod, 5, 20, DEFAULT_SEA_STATE.swellPeriod),
    swellDirection: ((clamp(input.swellDirection, -360, 720, DEFAULT_SEA_STATE.swellDirection) % 360) + 360) % 360,
    foamIntensity: clamp(input.foamIntensity, 0, 2.2, DEFAULT_SEA_STATE.foamIntensity),
    foamPersistence: clamp(input.foamPersistence, 0.1, 0.98, DEFAULT_SEA_STATE.foamPersistence),
    foamThreshold: clamp(input.foamThreshold, 0.15, 1.2, DEFAULT_SEA_STATE.foamThreshold),
    waterType,
    waterClarity: clamp(
      input.waterClarity,
      0,
      1,
      typeof input.turbidity === 'number' && Number.isFinite(input.turbidity)
        ? clarityFromTurbidity(input.turbidity)
        : WATER_OPTICAL_PROFILES[waterType].defaultClarity
    ),
    turbidity: clamp(input.turbidity, 0, 1, DEFAULT_SEA_STATE.turbidity),
    ior: clamp(input.ior, 1.25, 1.45, 1.341),
    seabedEnabled: typeof input.seabedEnabled === 'boolean' ? input.seabedEnabled : DEFAULT_SEA_STATE.seabedEnabled,
    sunElevation: clamp(input.sunElevation, -15, 85, DEFAULT_SEA_STATE.sunElevation),
    sunAzimuth: ((clamp(input.sunAzimuth, -360, 720, DEFAULT_SEA_STATE.sunAzimuth) % 360) + 360) % 360,
    timeOfDay: clamp(input.timeOfDay, 0, 24, DEFAULT_SEA_STATE.timeOfDay),
    cloudCoverage: clamp(input.cloudCoverage, 0, 1, DEFAULT_SEA_STATE.cloudCoverage),
    rainIntensity: clamp(input.rainIntensity, 0, 1, DEFAULT_SEA_STATE.rainIntensity),
    seaMist: clamp(input.seaMist, 0, 1, DEFAULT_SEA_STATE.seaMist),
    exposure: clamp(input.exposure, 0.4, 2.2, DEFAULT_SEA_STATE.exposure),
    simulationSpeed: clamp(input.simulationSpeed, 0, 2.5, DEFAULT_SEA_STATE.simulationSpeed),
    seed: Math.floor(clamp(input.seed, 1, 999999, DEFAULT_SEA_STATE.seed)),
  };
}

function lerpAngleDeg(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return (((a + diff * t) % 360) + 360) % 360;
}

/** Smoothly blend physical sea-state parameters for gradual weather transitions */
export function blendSeaState(
  current: SeaStateParameters,
  target: SeaStateParameters,
  alpha: number
): SeaStateParameters {
  const l = (a: number, b: number) => a + (b - a) * alpha;
  return {
    ...target,
    windSpeed: l(current.windSpeed, target.windSpeed),
    windDirection: lerpAngleDeg(current.windDirection, target.windDirection, alpha),
    significantWaveHeight: l(current.significantWaveHeight, target.significantWaveHeight),
    peakWavePeriod: l(current.peakWavePeriod, target.peakWavePeriod),
    fetch: l(current.fetch, target.fetch),
    waterDepth: l(current.waterDepth, target.waterDepth),
    choppiness: l(current.choppiness, target.choppiness),
    swellHeight: l(current.swellHeight, target.swellHeight),
    swellPeriod: l(current.swellPeriod, target.swellPeriod),
    swellDirection: lerpAngleDeg(current.swellDirection, target.swellDirection, alpha),
    foamIntensity: l(current.foamIntensity, target.foamIntensity),
    foamPersistence: l(current.foamPersistence, target.foamPersistence),
    foamThreshold: l(current.foamThreshold, target.foamThreshold),
    waterType: target.waterType,
    waterClarity: l(current.waterClarity, target.waterClarity),
    turbidity: l(current.turbidity, target.turbidity),
    ior: l(current.ior, target.ior),
    seabedEnabled: target.seabedEnabled,
    sunElevation: l(current.sunElevation, target.sunElevation),
    sunAzimuth: lerpAngleDeg(current.sunAzimuth, target.sunAzimuth, alpha),
    timeOfDay: lerpCircular(current.timeOfDay, target.timeOfDay, alpha, 24),
    cloudCoverage: l(current.cloudCoverage, target.cloudCoverage),
    rainIntensity: l(current.rainIntensity, target.rainIntensity),
    seaMist: l(current.seaMist, target.seaMist),
    exposure: l(current.exposure, target.exposure),
    simulationSpeed: l(current.simulationSpeed, target.simulationSpeed),
    seed: target.seed,
  };
}

/** Computes realistic sun elevation & azimuth from timeOfDay (hours 0..24) */
export function sunPositionFromTimeOfDay(timeOfDay: number): { elevation: number; azimuth: number } {
  const h = ((timeOfDay % 24) + 24) % 24;
  // Sunrise ~6:00, Solar noon ~12:30 (62 deg), Sunset ~19:00
  const dayAngle = ((h - 6.0) / 13.0) * Math.PI;
  let elevation: number;
  if (h >= 5.2 && h <= 19.8) {
    elevation = Math.sin(dayAngle) * 62.0;
  } else {
    // Night: keep sun below horizon, moon shines oppositely
    elevation = -9.5;
  }
  const azimuth = (82 + ((h - 6.0) / 13.0) * 184 + 360) % 360;
  return {
    elevation: Math.max(-14, Math.min(82, elevation)),
    azimuth,
  };
}
