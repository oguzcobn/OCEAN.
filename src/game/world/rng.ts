/**
 * Deterministik rastgelelik yardımcıları. Dünya üretimindeki her şey bu fonksiyonlardan,
 * global worldSeed'den türetilir — aynı seed her zaman aynı dünyayı üretir.
 */

/** Mulberry32 — küçük, hızlı, 32-bit seed'li PRNG. [0, 1) döner. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bir seed'den, alt sistemlere özgü bağımsız alt-seed türetir. */
export function deriveSeed(seed: number, salt: number): number {
  let h = (seed ^ Math.imul((salt + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Tamsayı ızgara noktasının deterministik hash'i → [0, 1). */
export function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ (seed | 0);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export function rangeOf(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}
