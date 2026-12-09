/** Dependency-free on purpose (imported by dynamics registries): reference class constants are copied from the
 * MotorYacht/SuperYacht/Tugboat/Patrol/MegaYacht/ContainerFeeder profiles. */
function yachtCellFactor(depth: number, r: number) { const u = Math.max(0, Math.min(1, (depth + r) / (2 * r))); const f = u * u * (3 - 2 * u), ex = Math.max(0, (f - .42) / .58), over = Math.max(0, depth - r); return f * (1 + .85 * ex * Math.sqrt(ex) + Math.min(2.6, over * 2.65 + over * over * 2.2)); }
const MOTOR_YACHT = {length: 12, beam: 3.8, mass: 9200, inertia: [112000, 122000, 19000], thrust: 36000, yawTorque: 28000, speedLimit: 11, dragScale: 3.4, yawScale: 9, linearDamping: .19, angularDamping: 1.05, throttleTau: .48, rudderTau: .34} as const;
const SUPERYACHT = {length: 35, beam: 7.6, mass: 180000, inertia: [19000000, 19600000, 1450000], thrust: 230000, yawTorque: 1250000, speedLimit: 8.25, dragScale: 24, yawScale: 110, linearDamping: .10, angularDamping: .75, throttleTau: 1.0, rudderTau: .62} as const;
const TUGBOAT = {length: 28, beam: 13, mass: 480000, inertia: [34000000, 39500000, 8800000], thrust: 760000, yawTorque: 3200000, speedLimit: 6.7, dragScale: 115, yawScale: 145, linearDamping: .12, angularDamping: .48, throttleTau: .66, rudderTau: .40} as const;
const PATROL = {length: 50, beam: 9, mass: 320000, inertia: [69000000, 72000000, 3100000], thrust: 800000, yawTorque: 6200000, speedLimit: 15.43, dragScale: 15, yawScale: 130, linearDamping: .075, angularDamping: .72, throttleTau: 1.15, rudderTau: .65} as const;
const MEGAYACHT = {length: 80, beam: 13.8, mass: 1650000, inertia: [920000000, 940000000, 32000000], thrust: 1650000, yawTorque: 18000000, speedLimit: 9.25, dragScale: 39, yawScale: 370, linearDamping: .085, angularDamping: .65, throttleTau: 1.8, rudderTau: 1.1} as const;
const FEEDER = {length: 150, beam: 24, mass: 16500000, inertia: [3.2e10, 3.3e10, 1.0e9], thrust: 8900000, yawTorque: 440000000, speedLimit: 10.29, dragScale: 180, yawScale: 1600, linearDamping: .035, angularDamping: .35, throttleTau: 3.4, rudderTau: 1.9} as const;

/**
 * Damen fleet (user-supplied reference renders, Dec 2026). Each entry is a playable vessel built from the
 * same procedural hull/superstructure generator; dimensions follow Damen type naming (LLBB) or are estimated.
 * Gameplay parameters, not certified naval architecture.
 */
export type DamenVesselId = 'damen_hwb1003' | 'damen_sar1605' | 'damen_fcs2710' | 'damen_asd3313' | 'damen_ll5814' |
  'damen_ost120' | 'damen_psv5000' | 'damen_ct5800' | 'damen_cf8200' | 'damen_csd450';

type Like = 'yacht' | 'super' | 'tug' | 'patrol' | 'mega' | 'feeder';
export type Part = 'outboards' | 'fenders' | 'sarStripes' | 'mast' | 'radarMast' | 'funnel' | 'knuckleCrane' | 'cargoCranes' |
  'hatches' | 'tankDeck' | 'rescueBoat' | 'aftDeckRail' | 'fireMonitors' | 'helideck' | 'towWinch' | 'bulwark' | 'openDeck' |
  'aFrame' | 'sideStripe' | 'wheelhouseTop' | 'davitCrane';

export interface Tier { z0: number; z1: number; w: number; h: number; color: string; glass?: number; rake?: number; band?: string }
export interface DamenSpec {
  id: DamenVesselId; name: string; subtitle: string; like: Like;
  length: number; beam: number; draft: number; mass: number; knots: number;
  /** half-beam shape: stern width ratio, bow taper start (fraction of half length), bow exponent */
  stern: number; bowStart: number; bowPow: number; sternStart?: number;
  /** freeboard above waterline (m), forward sheer rise (m), aft sheer drop (m) */
  freeboard: number; sheerFwd: number; sheerAft?: number;
  form: 'planing' | 'displacement' | 'barge'; cat?: { offset: number; demi: number };
  hull: string; bottom: string; boot?: string; topBand?: string; deck: string;
  tiers: Tier[]; parts: Part[]; accent?: string;
  /** thrust calibration from live-integrator sea trials (multiplies similarity-scaled thrust) */
  trim?: number;
  price: number; level: number; reward: number; fuel: number; burn: number; maintenanceClass: number;
  glb?: { url: string; yaw: number; offset: [number, number, number]; scale: number };
}

export const DAMEN_SPECS: DamenSpec[] = [
  { id: 'damen_hwb1003', name: 'Damen HWB 1003', subtitle: '10 m HDPE İş Botu · Çift dıştan takma', like: 'yacht',
    length: 10, beam: 3.1, draft: .6, mass: 5200, knots: 32, stern: .92, bowStart: .35, bowPow: 1.8, freeboard: 1.05, sheerFwd: .35,
    form: 'planing', hull: '#2b2f33', bottom: '#202326', topBand: '#f37021', deck: '#3b4046',
    tiers: [{ z0: -.12, z1: .34, w: .78, h: 1.75, color: '#f1f3f5', glass: .6, rake: .5 }], parts: ['outboards', 'radarMast', 'aftDeckRail', 'sideStripe'], accent: '#f37021',
    price: 22000, level: 1, reward: 9000, fuel: 600, burn: 70, maintenanceClass: 1 },
  { id: 'damen_sar1605', name: 'Damen SAR 1605 FRP', subtitle: '16 m Arama Kurtarma · Su jeti', like: 'yacht',
    length: 16, beam: 5.2, draft: 1, mass: 19000, knots: 30, stern: .9, bowStart: .3, bowPow: 1.7, freeboard: 1.6, sheerFwd: .55,
    form: 'planing', hull: '#f26a1b', bottom: '#1d1f22', boot: '#1d1f22', topBand: '#e9ecef', deck: '#5b6470',
    tiers: [{ z0: -.18, z1: .32, w: .8, h: 2.1, color: '#f3f5f7', glass: .45, rake: .55, band: '#f26a1b' }], parts: ['fenders', 'sarStripes', 'radarMast', 'aftDeckRail', 'aFrame'], accent: '#f26a1b',
    trim: 1.47, price: 52000, level: 2, reward: 15000, fuel: 2400, burn: 160, maintenanceClass: 2 },
  { id: 'damen_fcs2710', name: 'Damen FCS 2710 SAR', subtitle: '27 m Twin-Axe Katamaran · Arama kurtarma', like: 'super',
    length: 27, beam: 10.2, draft: 2, mass: 110000, knots: 26, stern: .95, bowStart: .45, bowPow: 1.3, freeboard: 3.2, sheerFwd: .9,
    form: 'displacement', cat: { offset: 3.6, demi: 1.5 }, hull: '#c81e25', bottom: '#c81e25', boot: '#1d1f22', topBand: '#f1f3f5', deck: '#8b9097',
    tiers: [{ z0: .02, z1: .42, w: .86, h: 2.6, color: '#f3f5f7', glass: .42, rake: .45 }, { z0: .12, z1: .36, w: .62, h: 1.5, color: '#f3f5f7', glass: .7, rake: .7, band: '#f37021' }],
    parts: ['sarStripes', 'radarMast', 'knuckleCrane', 'rescueBoat', 'aftDeckRail', 'fenders'], accent: '#f37021',
    price: 260000, level: 5, reward: 60000, fuel: 30000, burn: 420, maintenanceClass: 4 },
  { id: 'damen_asd3313', name: 'Damen ASD Tug 3313 FF', subtitle: '33 m ASD Römorkör · Yangın söndürme', like: 'tug',
    length: 33, beam: 13, draft: 5, mass: 650000, knots: 13, stern: .78, bowStart: .2, bowPow: 1.9, sternStart: .55, freeboard: 2.6, sheerFwd: 1.4, sheerAft: .1,
    form: 'displacement', hull: '#1c1d1f', bottom: '#8d2430', boot: '#e8e9ea', topBand: '#f3f5f7', deck: '#2f6e4a',
    tiers: [{ z0: -.02, z1: .44, w: .62, h: 2.7, color: '#f3f5f7', glass: .2 }, { z0: .14, z1: .4, w: .5, h: 2.4, color: '#f3f5f7', glass: .78, rake: .3 }],
    parts: ['fenders', 'mast', 'fireMonitors', 'towWinch', 'bulwark', 'funnel'], accent: '#f37021',
    trim: 1.46, price: 420000, level: 6, reward: 85000, fuel: 110000, burn: 320, maintenanceClass: 5 },
  { id: 'damen_ll5814', name: 'Damen LL 5814', subtitle: '58 m Destek ve Lojistik Gemisi · Çift şaft', like: 'patrol',
    length: 58, beam: 14, draft: 3.6, mass: 1200000, knots: 16, stern: .9, bowStart: .42, bowPow: 1.25, freeboard: 3.4, sheerFwd: 1.3,
    form: 'displacement', hull: '#6b88c9', bottom: '#3b3f45', boot: '#f1f3f5', deck: '#9aa3ad',
    tiers: [{ z0: -.62, z1: .42, w: .84, h: 3, color: '#6b88c9', glass: .3 }, { z0: -.2, z1: .34, w: .74, h: 2.6, color: '#f3f5f7', glass: .45, rake: .4 }, { z0: 0, z1: .26, w: .5, h: 2.3, color: '#f3f5f7', glass: .75, rake: .6 }],
    parts: ['radarMast', 'davitCrane', 'aftDeckRail', 'mast'], accent: '#f3f5f7',
    trim: 4.32, price: 900000, level: 8, reward: 190000, fuel: 210000, burn: 620, maintenanceClass: 6 },
  { id: 'damen_ost120', name: 'Damen OST 120', subtitle: '60 m Açık Deniz Destek Römorkörü · Vinçli', like: 'patrol',
    length: 60, beam: 16, draft: 5.2, mass: 2200000, knots: 15, stern: .86, bowStart: .36, bowPow: 1.4, freeboard: 3.2, sheerFwd: 1.6,
    form: 'displacement', hull: '#16181b', bottom: '#a3232c', boot: '#f1f3f5', deck: '#4a4f55',
    tiers: [{ z0: .06, z1: .56, w: .78, h: 3.2, color: '#f3f5f7', glass: .25 }, { z0: .16, z1: .5, w: .64, h: 2.8, color: '#f3f5f7', glass: .45 }, { z0: .24, z1: .46, w: .5, h: 2.4, color: '#f3f5f7', glass: .78, rake: .35 }],
    parts: ['knuckleCrane', 'rescueBoat', 'fenders', 'radarMast', 'towWinch', 'bulwark'], accent: '#f2b705',
    trim: 4.32, price: 1150000, level: 8, reward: 240000, fuel: 420000, burn: 900, maintenanceClass: 7 },
  { id: 'damen_psv5000', name: 'Damen PSV 5000', subtitle: '89 m Platform İkmal Gemisi · Dizel-elektrik', like: 'mega',
    length: 89, beam: 19, draft: 6.5, mass: 7000000, knots: 14, stern: .97, bowStart: .44, bowPow: 1.6, freeboard: 3.4, sheerFwd: 2.6,
    form: 'displacement', hull: '#f2c418', bottom: '#1b1c1e', boot: '#1b1c1e', deck: '#b9a890',
    tiers: [{ z0: .5, z1: .9, w: .96, h: 3.4, color: '#f2c418', glass: .25 }, { z0: .54, z1: .86, w: .88, h: 3, color: '#f2c418', glass: .35 }, { z0: .6, z1: .84, w: .72, h: 2.8, color: '#5b6066', glass: .8, rake: .4 }],
    parts: ['openDeck', 'radarMast', 'bulwark', 'mast'], accent: '#f2c418',
    trim: 4.32, price: 1500000, level: 9, reward: 300000, fuel: 900000, burn: 1100, maintenanceClass: 8 },
  { id: 'damen_ct5800', name: 'Damen Combi Tanker 5800', subtitle: '~105 m Kimyasal/Ürün Tankeri · Tek şaft', like: 'feeder',
    length: 105, beam: 16.5, draft: 6.8, mass: 8200000, knots: 13, stern: .9, bowStart: .5, bowPow: 1.8, freeboard: 3.2, sheerFwd: 1.6,
    form: 'displacement', hull: '#1f5fc4', bottom: '#4d5157', boot: '#f1f3f5', deck: '#8a9096',
    tiers: [{ z0: -.98, z1: -.7, w: .96, h: 2.9, color: '#f3f5f7', glass: .2 }, { z0: -.96, z1: -.74, w: .86, h: 2.7, color: '#f3f5f7', glass: .3 }, { z0: -.94, z1: -.76, w: .72, h: 2.6, color: '#f3f5f7', glass: .25 }, { z0: -.92, z1: -.78, w: .62, h: 2.4, color: '#1f5fc4', glass: .8 }],
    parts: ['tankDeck', 'funnel', 'radarMast', 'rescueBoat', 'mast'], accent: '#1f5fc4',
    trim: 3.16, price: 1650000, level: 10, reward: 320000, fuel: 700000, burn: 1150, maintenanceClass: 8 },
  { id: 'damen_cf8200', name: 'Damen Combi Freighter 8200', subtitle: '~120 m Genel Kargo · Çift güverte vinci', like: 'feeder',
    length: 120, beam: 16.5, draft: 7.2, mass: 11000000, knots: 13, stern: .88, bowStart: .55, bowPow: 1.9, freeboard: 3.6, sheerFwd: 1.8,
    form: 'displacement', hull: '#173c7a', bottom: '#4d5157', boot: '#f1f3f5', deck: '#5f656c',
    tiers: [{ z0: -.98, z1: -.72, w: .96, h: 3, color: '#f3f5f7', glass: .2 }, { z0: -.96, z1: -.76, w: .88, h: 2.8, color: '#f3f5f7', glass: .3 }, { z0: -.94, z1: -.78, w: .76, h: 2.7, color: '#f3f5f7', glass: .25 }, { z0: -.92, z1: -.8, w: .66, h: 2.5, color: '#f3f5f7', glass: .8 }],
    parts: ['hatches', 'cargoCranes', 'funnel', 'radarMast', 'rescueBoat', 'mast'], accent: '#173c7a',
    trim: 3.72, price: 1750000, level: 10, reward: 340000, fuel: 750000, burn: 1250, maintenanceClass: 9 },
  { id: 'damen_csd450', name: 'Damen CSD450', subtitle: '30 m Kesici Emişli Tarak · Yardımcı itici (oyun)', like: 'tug',
    length: 30, beam: 7, draft: 1.3, mass: 190000, knots: 4, stern: 1, bowStart: .96, bowPow: 1, sternStart: .97, freeboard: .75, sheerFwd: 0,
    form: 'barge', hull: '#1d2c66', bottom: '#1b1c1e', deck: '#9aa0a6', tiers: [], parts: [],
    trim: 3.92, price: 300000, level: 6, reward: 70000, fuel: 20000, burn: 120, maintenanceClass: 4,
    glb: { url: 'models/csd450.glb', yaw: -Math.PI / 2, offset: [-14.2, -1.2, 0], scale: 1 } },
];

export const DAMEN_BY_ID = Object.fromEntries(DAMEN_SPECS.map(s => [s.id, s])) as Record<DamenVesselId, DamenSpec>;
export const isDamenId = (id: unknown): id is DamenVesselId => typeof id === 'string' && Object.hasOwn(DAMEN_BY_ID, id);

const LIKE = {
  yacht: { p: MOTOR_YACHT, base: 'launch', brake: 1.85, yawDecay: 2.2, latVisc: 3.4, alignLimit: 5600, latGrip: 440, steer: .3, deflect: .32, torqueGain: .78, bowDepth: .55, bowUpMax: 2.4, bowUpGain: 3.4, angMax: 1.1, maxPitch: 19, maxRoll: 24, minSafeY: -.24, ema: [.10, .12, .11, .89, 1.0, .95] },
  super: { p: SUPERYACHT, base: 'cargo', brake: 1.2, yawDecay: 1.6, latVisc: 1.4, alignLimit: 65000, latGrip: 7000, steer: .24, deflect: .22, torqueGain: .5, bowDepth: 1.45, bowUpMax: 1.6, bowUpGain: 2.1, angMax: .7, maxPitch: 17, maxRoll: 23, minSafeY: -.38, ema: [.13, .16, .13, .95, 1.05, .96] },
  tug: { p: TUGBOAT, base: 'cargo', brake: 1.1, yawDecay: 1.5, latVisc: .8, alignLimit: 90000, latGrip: 8500, steer: .3, deflect: .2, torqueGain: .48, bowDepth: 1.4, bowUpMax: 1.5, bowUpGain: 2.0, angMax: .65, maxPitch: 16, maxRoll: 24, minSafeY: -.4, ema: [.13, .16, .13, .95, 1.08, .93] },
  patrol: { p: PATROL, base: 'cargo', brake: 1.05, yawDecay: 1.4, latVisc: 1.45, alignLimit: 120000, latGrip: 11500, steer: .23, deflect: .23, torqueGain: .55, bowDepth: 1.8, bowUpMax: 1.8, bowUpGain: 2.2, angMax: .65, maxPitch: 18, maxRoll: 24, minSafeY: -.4, ema: [.12, .16, .13, .92, 1.04, .95] },
  mega: { p: MEGAYACHT, base: 'cargo', brake: .72, yawDecay: 1.0, latVisc: 1.3, alignLimit: 220000, latGrip: 21000, steer: .19, deflect: .18, torqueGain: .45, bowDepth: 2.4, bowUpMax: 1.1, bowUpGain: 1.5, angMax: .42, maxPitch: 13, maxRoll: 19, minSafeY: -.55, ema: [.18, .23, .18, .95, 1.05, .96] },
  feeder: { p: FEEDER, base: 'cargo', brake: .42, yawDecay: .65, latVisc: 1.15, alignLimit: 1200000, latGrip: 140000, steer: .17, deflect: .09, torqueGain: .38, bowDepth: 3.1, bowUpMax: .85, bowUpGain: 1.2, angMax: .26, maxPitch: 10, maxRoll: 15, minSafeY: -.8, ema: [.22, .30, .24, 1.0, 1.08, 1.0] },
} as const;

export function damenHalfBeam(s: DamenSpec, z: number) {
  const h = s.length / 2, B = s.beam / 2;
  if (!Number.isFinite(z) || z < -h || z > h) return 0;
  const u = z / h, ss = s.sternStart ?? .6;
  if (u > s.bowStart) { const t = (u - s.bowStart) / (1 - s.bowStart); return Math.max(.02 * B, B * (1 - Math.pow(t, s.bowPow))); }
  if (u < -ss) { const t = (-u - ss) / (1 - ss); return B * (1 - (1 - s.stern) * t * t); }
  return B;
}
export function damenDeckY(s: DamenSpec, z: number) {
  const u = Math.max(-1, Math.min(1, z / (s.length / 2)));
  return s.freeboard + s.sheerFwd * Math.max(0, u) ** 2 + (s.sheerAft ?? 0) * Math.max(0, -u) ** 2;
}
export function damenKeel(s: DamenSpec, z: number) {
  const u = Math.max(-1, Math.min(1, z / (s.length / 2)));
  if (s.form === 'barge') return s.draft * (u > .9 ? 1 - (u - .9) * 4 : 1);
  const fore = u > .75 ? 1 - .55 * ((u - .75) / .25) ** 2 : 1;
  const aft = s.form === 'planing' ? 1 - .25 * Math.max(0, -u) : u < -.7 ? 1 - .45 * ((-u - .7) / .3) : 1;
  return s.draft * fore * aft;
}

function cellsFor(s: DamenSpec) {
  const cells: { x: number; y: number; z: number; volume: number; radius: number; dragCoeff: number }[] = [];
  const n = s.length > 60 ? 14 : 10, h = s.length / 2, T = s.draft;
  const r = Math.max(.32, Math.min(4.5, T * .57)), y = -T * .27;
  for (let i = 0; i < n; i++) {
    const z = h * .92 - (i / (n - 1)) * h * 1.84; // bow first: integrator reads index 1 as the bow probe
    const w = damenHalfBeam(s, z), d = damenKeel(s, z), weight = Math.max(.05, w * d);
    if (s.cat) { for (const sign of [-1, 1]) cells.push({ x: s.cat.offset * sign, y, z, volume: weight, radius: r, dragCoeff: .34 }); continue; }
    for (const sign of [-1, 1]) cells.push({ x: w * .72 * sign, y, z, volume: weight, radius: r, dragCoeff: s.form === 'barge' ? .5 : .36 });
  }
  const scale = s.mass / (1025 * cells.reduce((a, c) => a + c.volume * yachtCellFactor(-c.y - .09, c.radius), 0));
  for (const c of cells) c.volume *= scale;
  return cells;
}

/** Gameplay profile derived from the closest existing class by similarity scaling. */
function profileFor(s: DamenSpec) {
  const L = LIKE[s.like], P = L.p, m = s.mass / P.mass, l = s.length / P.length, b = s.beam / P.beam;
  const v = s.knots * .5144, ds = P.dragScale * m ** (2 / 3), thrust = P.thrust * (ds / P.dragScale) * (v / P.speedLimit) ** 2 * (s.trim ?? 1);
  const cells = cellsFor(s), vol = cells.reduce((a, c) => a + c.volume, 0);
  return {
    length: s.length, beam: s.beam, draft: s.draft, mass: s.mass,
    inertia: [P.inertia[0] * m * l * l, P.inertia[1] * m * l * l, P.inertia[2] * m * b * b] as [number, number, number],
    thrust, yawTorque: P.yawTorque * m * l, speedLimit: v, dragScale: ds, yawScale: P.yawScale * m * l * l,
    linearDamping: P.linearDamping, angularDamping: P.angularDamping, transom: -s.length / 2 + .05,
    throttleTau: P.throttleTau as number, rudderTau: P.rudderTau as number,
    fuelCapacityLiters: s.fuel, cruiseFuelLitersPerHour: s.burn, maintenanceClass: s.maintenanceClass,
    chase: { back: Math.max(16, s.length * 1.5), side: Math.max(4, s.length * .4), height: Math.max(5, s.length * .36 + s.freeboard), lookAhead: Math.max(7, s.length * .22), lookY: s.freeboard + 1 },
    navigation: { half: s.length / 2 + 1.5, radius: s.beam / 2 + .4, draft: s.draft + .2 },
    cells, com: [0, -s.draft * .33, cells.reduce((a, c) => a + c.volume * c.z, 0) / vol] as [number, number, number],
    // Long displacement hulls: less bow-wave lift so they run near level trim.
    t: {...L, deflect: L.deflect * Math.max(.3, Math.min(1, 40 / s.length)), torqueGain: L.torqueGain * Math.max(.3, Math.min(1, 40 / s.length))},
  };
}

export type DamenProfile = ReturnType<typeof profileFor> & { spec: DamenSpec };
const cache = new Map<string, DamenProfile>();
export function damenProfile(id: unknown): DamenProfile | null {
  if (!isDamenId(id)) return null;
  let p = cache.get(id);
  if (!p) { p = { ...profileFor(DAMEN_BY_ID[id]), spec: DAMEN_BY_ID[id] }; cache.set(id, p); }
  return p;
}
export const DAMEN_PROFILES = Object.fromEntries(DAMEN_SPECS.map(s => [s.id, damenProfile(s.id)!])) as Record<DamenVesselId, DamenProfile>;

/** Typed per-vessel table for Record<VesselId, T> registries. */
export function damenRecord<T>(f: (p: DamenProfile) => T): Record<DamenVesselId, T> {
  return Object.fromEntries(DAMEN_SPECS.map(s => [s.id, f(DAMEN_PROFILES[s.id])])) as Record<DamenVesselId, T>;
}
