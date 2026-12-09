/** Stage 08: deterministic, world-anchored cosmetic wildlife. No physics or save coupling. */
export type HabitatKind = 'school' | 'whale';
export interface Habitat { x: number; z: number; phase: number; id: string; }
export interface AnimalPose { x: number; y: number; z: number; yaw: number; pitch: number; tail: number; size: number; }
export const FISH_PER_SCHOOL = 12;
export const MAX_SCHOOLS = 2;
export const MAX_FISH = FISH_PER_SCHOOL * MAX_SCHOOLS;
export const MAX_WHALES = 1;
const TAU = Math.PI * 2;
export function hash01(seed: number, x: number, z: number, channel: number): number {
  let h = (seed >>> 0) ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77) ^ Math.imul(channel, 0xc2b2ae3d);
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function habitatAt(seed: number, ix: number, iz: number, kind: HabitatKind): Habitat | null {
  const size = kind === 'school' ? 48 : 240;
  const salt = kind === 'school' ? 10 : 40;
  if (hash01(seed, ix, iz, salt) >= (kind === 'school' ? .85 : .30)) return null;
  const x = (ix + .2 + .6 * hash01(seed, ix, iz, salt + 1)) * size;
  const z = (iz + .2 + .6 * hash01(seed, ix, iz, salt + 2)) * size;
  // Keep the opening surface panorama unchanged; whales are offshore encounters.
  if (kind === 'whale' && Math.hypot(x, z) < 220) return null;
  return { x, z, phase: TAU * hash01(seed, ix, iz, salt + 3), id: `${kind}:${ix}:${iz}` };
}
export function nearbyHabitats(seed: number, x: number, z: number, kind: HabitatKind, out: Habitat[]): void {
  out.length = 0;
  if (![seed, x, z].every(Number.isFinite) || Math.abs(x)>1e7 || Math.abs(z)>1e7) return;
  const size = kind === 'school' ? 48 : 240;
  const radius = kind === 'school' ? 68 : 175;
  const ix = Math.floor(x / size), iz = Math.floor(z / size);
  const cells = Math.ceil(radius / size);
  for (let a = ix - cells; a <= ix + cells; a++) for (let b = iz - cells; b <= iz + cells; b++) {
    const h = habitatAt(seed, a, b, kind);
    if (h && Math.hypot(h.x-x, h.z-z) <= radius) out.push(h);
  }
  out.sort((a,b) => (a.x-x)**2+(a.z-z)**2 - ((b.x-x)**2+(b.z-z)**2) || a.id.localeCompare(b.id));
}
export function fishPose(h: Habitat, i: number, t: number, out: AnimalPose): AnimalPose {
  const a = h.phase + t * .17;
  const heading = Math.atan2(-Math.sin(a), .72*Math.cos(a));
  const lateral = (i%4 - 1.5)*.85 + .20*Math.sin(t*1.3+i*2.4);
  const behind = (Math.floor(i/4)-1)*1.1 + .12*Math.sin(t*1.7+i);
  out.x = h.x + 8*Math.cos(a) + lateral*Math.cos(heading) + behind*Math.sin(heading);
  out.z = h.z + 5.76*Math.sin(a) - lateral*Math.sin(heading) + behind*Math.cos(heading);
  out.y = -3.8 - .44*(i%3) + .42*Math.sin(t*.56+h.phase+i*.66);
  out.yaw = heading + .12*Math.sin(t*1.3+i*2.4);
  out.pitch = .06*Math.cos(t*.56+h.phase+i*.66);
  out.tail = .34*Math.sin(t*9+i*1.8);
  out.size = .68 + .36*((i*7)%11)/10;
  return out;
}
export function whalePose(h: Habitat, t: number, out: AnimalPose): AnimalPose {
  const a = h.phase+t*.038;
  const breathing = Math.pow(.5+.5*Math.cos(t*TAU/64+h.phase), 9);
  out.x = h.x+31*Math.cos(a); out.z = h.z+23*Math.sin(a);
  out.y = -6.5+6.25*breathing;
  out.yaw = Math.atan2(-31*Math.sin(a),23*Math.cos(a));
  out.pitch = -.16*Math.sin(t*TAU/64+h.phase)*breathing;
  out.tail = .16*Math.sin(t*2.3+h.phase); out.size = 1;
  return out;
}
/** Require safe clearance below the surface and above the terrain; no clamping onto land. */
export function hasWaterClearance(y: number, bottom: number, surface: number, below: number, above: number): boolean {
  return Number.isFinite(y) && Number.isFinite(bottom) && Number.isFinite(surface) && y-below>bottom+.45 && y+above<surface+.02;
}
