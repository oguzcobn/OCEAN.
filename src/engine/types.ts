import type { DamenVesselId } from './DamenFleet';
import * as THREE from 'three';

export type WaterOpticalType =
  | 'tropical'
  | 'mediterranean'
  | 'deep_atlantic'
  | 'coastal_green'
  | 'turbid_harbor';

export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';

export type CameraMode =
  | 'water-level'
  | 'drone'
  | 'free-flight'
  | 'cinematic'
  | 'underwater';

export type RenderingBackend =
  | 'WebGPU Compute + WebGL2 Render'
  | 'WebGL2 GPU-FFT (Float32)'
  | 'WebGL2 GPU-FFT (HalfFloat16)'
  | 'WebGL2 Gerstner Fallback';

export interface WaterOpticalProfile {
  id: WaterOpticalType;
  label: string;
  jerlovClass: string;
  /** Wavelength-dependent absorption coefficients (R, G, B) in m^-1 (Beer-Lambert) */
  absorption: [number, number, number];
  /** Volume backscattering coefficients (R, G, B) in m^-1 */
  scattering: [number, number, number];
  /** Subsurface crest transmission tint (linear RGB) */
  subsurfaceColor: [number, number, number];
  /** Default refractive index (seawater ~1.34) */
  ior: number;
  /** Default turbidity multiplier [0..1] */
  defaultTurbidity: number;
  /** Default water clarity [0 = murky coastal, 1 = crystal clear tropical] */
  defaultClarity: number;
}

export interface WaterClarityOptics {
  clarity: number;
  /** Characteristic Beer-Lambert absorption length in meters (2.2 m murky .. 36.0 m crystal tropical) */
  absorptionLength: number;
  /** Effective suspended-particulate turbidity [0.03 .. 0.94] */
  effectiveTurbidity: number;
  /** Effective RGB absorption coefficients in m^-1 */
  absorption: [number, number, number];
  /** Effective RGB volume scattering coefficients in m^-1 */
  scattering: [number, number, number];
  /** Effective subsurface crest transmission tint (linear RGB) */
  subsurfaceColor: [number, number, number];
}

export interface SeaStateParameters {
  presetId: string;
  name: string;
  // Wind & Spectrum
  windSpeed: number; // m/s (0.2 - 36)
  windDirection: number; // degrees (0 - 360)
  significantWaveHeight: number; // Hs target in meters (0.04 - 11.0)
  peakWavePeriod: number; // Tp in seconds (2.0 - 18.0)
  fetch: number; // km (2 - 600)
  waterDepth: number; // meters (2 - 2000)
  choppiness: number; // lambda horizontal displacement factor (0.0 - 2.0)
  // Independent Swell System
  swellHeight: number; // meters (0 - 4.0)
  swellPeriod: number; // seconds (6 - 18)
  swellDirection: number; // degrees (0 - 360)
  // Foam & Breaking
  foamIntensity: number; // 0 - 2.0
  foamPersistence: number; // 0.1 - 0.98
  foamThreshold: number; // Jacobian threshold (0.2 - 1.2)
  // Optics
  waterType: WaterOpticalType;
  /** Water clarity [0 = murky coastal water, 1 = crystal clear tropical water] */
  waterClarity: number;
  turbidity: number; // 0 - 1
  ior: number; // ~1.34
  seabedEnabled: boolean;
  // Sky & Atmosphere
  sunElevation: number; // degrees (-12 to 85)
  sunAzimuth: number; // degrees (0 to 360)
  timeOfDay: number; // hours (0 - 24)
  cloudCoverage: number; // 0 - 1
  rainIntensity: number; // 0 - 1
  seaMist: number; // 0 - 1
  // Photographic & Simulation
  exposure: number; // 0.4 - 2.2
  simulationSpeed: number; // 0 - 2.5
  seed: number;
}

export interface QualityProfile {
  level: QualityLevel;
  label: string;
  fftSize: 128 | 256 | 512;
  clipmapGridSize: number;
  clipmapRings: number;
  renderScale: number;
  maxParticles: number;
  causticsEnabled: boolean;
  godRaysEnabled: boolean;
  reflectionQuality: 'low' | 'medium' | 'high';
}

export interface CameraSettings {
  mode: CameraMode;
  height: number; // target meters above/below mean sea level
  fov: number; // degrees (24 - 85)
  subtleMotion: boolean;
  depthOfField: number; // 0 - 1 restrained focus cue
}

/** Extensible Zen fleet vessel identifier */
export type VesselId = 'zodiac' | 'mahogany_launch' | 'cargo_ship' | 'motor_yacht' | 'sloop' | 'fishing_vessel' | 'tugboat' | 'superyacht' | 'mega_yacht' | 'patrol_vessel' | 'container_feeder' | DamenVesselId;

export interface VesselCatalogItem {
  id: VesselId;
  name: string;
  subtitle: string;
  lengthMeters: number;
  maxSpeedKnots: number;
}

export const VESSEL_CATALOG: VesselCatalogItem[] = [
  {
    id: 'zodiac',
    name: 'Zodyak Bot',
    subtitle: '4.8 m Şişme RIB · 40 HP Dıştan Takma',
    lengthMeters: 4.8,
    maxSpeedKnots: 18,
  },
  {
    id: 'mahogany_launch',
    name: 'Ahşap Gezi Teknesi',
    subtitle: '6.2 m Klasik Maun Runabout · 95 HP İçten Takma',
    lengthMeters: 6.2,
    maxSpeedKnots: 22,
  },
  {
    id: 'cargo_ship',
    name: 'Konteyner Yük Gemisi',
    subtitle: '36 m Okyanus Yük Gemisi · Dizel Şaft',
    lengthMeters: 36.0,
    maxSpeedKnots: 16,
  },
  { id: 'motor_yacht', name: 'Motor Yat', subtitle: '12 m Kabinli Gezi Yatı · Çift Şaft', lengthMeters: 12, maxSpeedKnots: 21 },
  { id: 'sloop', name: 'Yelkenli', subtitle: '15 m Sloop · Rüzgâr ve yardımcı motor', lengthMeters: 15, maxSpeedKnots: 14 },
  { id: 'fishing_vessel', name: 'Balıkçı Teknesi', subtitle: '18 m Balıkçı · Dizel şaft', lengthMeters: 18, maxSpeedKnots: 12 },
  { id: 'tugboat', name: 'ASD Römorkör', subtitle: '28 m Liman Römorkörü · Çift azimut', lengthMeters: 28, maxSpeedKnots: 13 },
  { id: 'superyacht', name: 'Süper Yat', subtitle: '35 m Süper Yat · Çift şaft', lengthMeters: 35, maxSpeedKnots: 16 },
  { id: 'mega_yacht', name: 'Mega Yat', subtitle: '80 m Mega Yat · Çift şaft', lengthMeters: 80, maxSpeedKnots: 18 },
  { id: 'patrol_vessel', name: 'Offshore Patrol 50', subtitle: '50 m Açık Deniz Devriye · Üç şaft', lengthMeters: 50, maxSpeedKnots: 30 },
  { id: 'container_feeder', name: 'Container Feeder 150', subtitle: '150 m Konteyner Gemisi · Tek şaft', lengthMeters: 150, maxSpeedKnots: 20 },
  { id: 'damen_hwb1003', name: 'Damen HWB 1003', subtitle: '10 m HDPE İş Botu · Çift dıştan takma', lengthMeters: 10, maxSpeedKnots: 32 },
  { id: 'damen_sar1605', name: 'Damen SAR 1605 FRP', subtitle: '16 m Arama Kurtarma · Su jeti', lengthMeters: 16, maxSpeedKnots: 30 },
  { id: 'damen_fcs2710', name: 'Damen FCS 2710 SAR', subtitle: '27 m Twin-Axe Katamaran · Arama kurtarma', lengthMeters: 27, maxSpeedKnots: 26 },
  { id: 'damen_csd450', name: 'Damen CSD450', subtitle: '30 m Kesici Emişli Tarak · Yardımcı itici (oyun)', lengthMeters: 30, maxSpeedKnots: 4 },
  { id: 'damen_asd3313', name: 'Damen ASD Tug 3313 FF', subtitle: '33 m ASD Römorkör · Yangın söndürme', lengthMeters: 33, maxSpeedKnots: 13 },
  { id: 'damen_ll5814', name: 'Damen LL 5814', subtitle: '58 m Destek ve Lojistik Gemisi · Çift şaft', lengthMeters: 58, maxSpeedKnots: 16 },
  { id: 'damen_ost120', name: 'Damen OST 120', subtitle: '60 m Açık Deniz Destek Römorkörü · Vinçli', lengthMeters: 60, maxSpeedKnots: 15 },
  { id: 'damen_psv5000', name: 'Damen PSV 5000', subtitle: '89 m Platform İkmal Gemisi · Dizel-elektrik', lengthMeters: 89, maxSpeedKnots: 14 },
  { id: 'damen_ct5800', name: 'Damen Combi Tanker 5800', subtitle: '~105 m Ürün Tankeri · Tek şaft', lengthMeters: 105, maxSpeedKnots: 13 },
  { id: 'damen_cf8200', name: 'Damen Combi Freighter 8200', subtitle: '~120 m Genel Kargo · Güverte vinçleri', lengthMeters: 120, maxSpeedKnots: 13 },
];

export interface VesselControlsState {
  selectedVesselId: VesselId;
  vesselVisible: boolean;
  drivingVessel: boolean;
  chaseCamera: boolean;
  cruiseEnabled: boolean;
  cruiseThrottle: number; // 0 to 1 gentle Zen auto-cruise speed
  throttle: number; // -0.5 to 1
  rudder: number; // -1 to 1
  tugManual?: boolean;
  tugPortAngle?: number; // degrees, -180..180
  tugStarboardAngle?: number;
  tugPortPower?: number; // 0..1
  tugStarboardPower?: number;
  seawaterDensity: number; // kg/m^3 default 1025
}

export interface NearestBuoyInfo {
  label: string;
  bearingDeg: number;
  distanceMeters: number;
}

export type PointOfSail =
  | 'in_irons'
  | 'close_hauled'
  | 'close_reach'
  | 'beam_reach'
  | 'broad_reach'
  | 'running';

export interface WindFieldConfig {
  /** Base 10 m reference wind speed in m/s (0.2 - 36) */
  speed: number;
  /** Wind propagation direction in degrees (0 - 360, matches SeaStateParameters.windDirection) */
  directionDeg: number;
  /** Coherent gust amplitude factor [0..1] */
  gustIntensity: number;
  /** Spatial & directional wind-shift turbulence [0..1] */
  turbulence: number;
  /** Couple surface wave crest & swell orientation directly to wind direction */
  alignWaveCrests: boolean;
  /** Interactive sloop sail physics mode (applies sloop rig thrust, leeway & heeling forces) */
  sailPhysicsEnabled: boolean;
  /** Dedicated sloop sails; independent of laboratory preview. */
  sloopSailsDeployed?: boolean;
  /** Mainsheet & jib sheet trim [0 = close-hauled tight (~8°), 1 = eased full run (~82°)] */
  sailSheetTrim: number;
  /** Auto-trim boom for optimal angle of attack (can be overridden by manual sheet trim) */
  autoTrimSail: boolean;
  /** Sloop reference sail area in m^2 (mainsail + jib combined, default 24 m^2) */
  sloopSailArea: number;
}

export interface WindSample {
  /** Instantaneous true wind velocity vector in world space (m/s) */
  velocity: THREE.Vector3;
  /** Instantaneous wind speed magnitude (m/s) */
  speed: number;
  /** Instantaneous horizontal direction in degrees (0 - 360) */
  directionDeg: number;
  /** Current gust multiplier around 1.0 */
  gustFactor: number;
}

export interface SailAerodynamicsState {
  /** Apparent wind speed at sail Center of Effort (m/s) */
  apparentWindSpeed: number;
  /** Apparent wind speed in knots */
  apparentWindKnots: number;
  /** Signed apparent wind angle relative to bow (-180..180 deg; + starboard, - port) */
  apparentWindAngleDeg: number;
  /** Instantaneous true wind speed at vessel deck (m/s) */
  trueWindSpeed: number;
  /** Instantaneous true wind direction (deg) */
  trueWindDirectionDeg: number;
  /** Current boom swing angle relative to centerline (-85..85 deg) */
  boomAngleDeg: number;
  /** Optimal boom angle for maximum drive at current AWA (deg) */
  optimalBoomAngleDeg: number;
  /** Aerodynamic angle of attack on the sail chord (deg) */
  angleOfAttackDeg: number;
  /** Lift coefficient C_L */
  liftCoeff: number;
  /** Drag coefficient C_D */
  dragCoeff: number;
  /** Forward driving thrust force along vessel bow (Newtons) */
  drivingForceN: number;
  /** Lateral leeway force pushing vessel sideways (Newtons) */
  leewayForceN: number;
  /** Aerodynamic heeling torque rolling the vessel leeward (N*m) */
  heelingMomentNm: number;
  /** Weather-helm yaw torque (N*m) */
  weatherHelmTorqueNm: number;
  /** Hull aerodynamic windage drag magnitude (Newtons) */
  hullWindDragN: number;
  /** Sail luffing / flutter intensity [0..1] (for cloth animation & trim feedback) */
  luffingIntensity: number;
  /** Sail drive efficiency [0..1] */
  sailEfficiency: number;
  /** Current nautical point of sail */
  pointOfSail: PointOfSail;
  /** Whether sloop sail forces are currently coupled to vessel physics */
  sailPhysicsActive: boolean;
}

export interface VesselTelemetry {
  speedKnots: number;
  headingDeg: number;
  heaveMeters: number;
  pitchDeg: number;
  rollDeg: number;
  throttleLevel: number;
  nearestBuoy?: NearestBuoyInfo | null;
  sailAero?: SailAerodynamicsState | null;
}

export type TimeOfDayPhase = 'sunrise' | 'midday' | 'sunset' | 'night';

export interface TimeOfDayClockState {
  hours: number; // 0..24
  phase: TimeOfDayPhase;
  phaseLabel: string;
  autoCycleEnabled: boolean;
  cycleSpeedMultiplier: number; // 0.5, 1, 3, 8
}

export interface AudioSettings {
  enabled: boolean;
  muted: boolean;
  volume: number; // 0 - 1
}

export interface DiagnosticsSnapshot {
  fps: number;
  avgFrameTimeMs: number;
  p95FrameTimeMs: number;
  p99FrameTimeMs: number;
  backend: RenderingBackend;
  isSoftwareGl: boolean;
  webGpuAvailable: boolean;
  fftSize: number;
  cascadeCount: number;
  renderWidth: number;
  renderHeight: number;
  renderScale: number;
  drawCalls: number;
  triangles: number;
  culledTiles: number;
  totalTiles: number;
  gpuTimeMs: number | null;
  cameraAltitude: number;
  isUnderwater: boolean;
}

export interface SeaConditionSample {
  /** Wall-clock timestamp (ms) for exact 10-minute (600,000 ms) rolling retention */
  timestampMs: number;
  /** Live 10m wind speed including gusts (m/s) */
  windSpeedMs: number;
  /** Combined significant wave height Hs (m, wind-sea + swell) */
  waveHeightM: number;
  /** Composite storm intensity index (0 - 100%) */
  stormIntensityPct: number;
}

export interface ValidationCheckResult {
  id: string;
  name: string;
  category: 'FFT' | 'Spectrum' | 'Physics' | 'Optics' | 'System';
  passed: boolean;
  measured: string;
  expected: string;
  errorValue: number;
  unit: string;
  details: string;
}

export interface ValidationReport {
  timestamp: string;
  seed: number;
  passedCount: number;
  totalCount: number;
  durationMs: number;
  checks: ValidationCheckResult[];
}

export interface WaveSample {
  displacement: THREE.Vector3;
  height: number;
  normal: THREE.Vector3;
  velocity: THREE.Vector3;
  jacobian: number;
}

export interface DominantWaveComponent {
  kx: number;
  kz: number;
  kMag: number;
  omega: number;
  amplitude: number;
  phase: number;
  choppiness: number;
}

export interface WakePoint {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  age: number;
  intensity: number;
  speed: number;
  /** Ambient + local wave height modulation factor recorded at emission */
  waveHeight: number;
}

export interface TransomWakeState {
  active: boolean;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  throttle: number;
  waveHeight: number;
}

/**
 * Adım 1 kancası: oyun katmanının (src/game) engine tick döngüsüne eklediği sistem.
 * `update` her kare, stepSimulation'ın sonunda, gerçek (duvar saati) dt ile çağrılır.
 */
export interface EngineGameSystem {
  update(realDt: number): void;
}

/**
 * Adım 2: oyun katmanının (adalar, yapılar) sahneye kendi nesnelerini eklemesi için
 * salt-okunur render bağlamı. Renk/vektör nesneleri canlıdır (atmosfer her karede günceller).
 */
export interface EngineRenderContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  horizonColor: THREE.Color;
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
}
