import { regionalVegetation } from './RegionAppearance';
import type { RegionKind } from './types';
import { Noise2D } from './noise';
import { deriveSeed } from './rng';
import { BaySpec, Clearing, IslandSpec, TerrainPad, TerrainSample } from './types';

export const SEAFLOOR_DEPTH = -70;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Polinom yumuşak maksimum — ada parçalarını dikişsiz birleştirir. */
function smax(a: number, b: number, k: number): number {
  const h = clamp01(0.5 + (0.5 * (a - b)) / k);
  return mix(b, a, h) + k * h * (1 - h);
}

function smin(a: number, b: number, k: number): number {
  const h = clamp01(0.5 + (0.5 * (b - a)) / k);
  return mix(b, a, h) - k * h * (1 - h);
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const t = clamp01(((px - ax) * abx + (pz - az) * abz) / Math.max(1e-6, abx * abx + abz * abz));
  const cx = ax + abx * t - px;
  const cz = az + abz * t - pz;
  return Math.sqrt(cx * cx + cz * cz);
}

/**
 * Deterministik, analitik arazi yükseklik alanı. Adalar (birleşik elips "blob"lar +
 * domain warp + sırt gürültüsü) ve koylar (oyma) burada tanımlanır. Saf fonksiyon:
 * aynı (seed, ada, koy) girdisi her zaman aynı yüksekliği verir → streaming ve
 * LOD seviyeleri arasında tutarlılık.
 */
export class TerrainField {
  private readonly warp: Noise2D;
  private readonly cliffNoise: Noise2D;
  private readonly ridge: Noise2D;
  private readonly detail: Noise2D;
  private readonly veg: Noise2D;

  constructor(
    seed: number,
    public readonly islands: IslandSpec[],
    public bays: BaySpec[] = [],
    public pads: TerrainPad[] = [],
    public clearings: Clearing[] = []
  ) {
    this.warp = new Noise2D(deriveSeed(seed, 101));
    this.cliffNoise = new Noise2D(deriveSeed(seed, 102));
    this.ridge = new Noise2D(deriveSeed(seed, 103));
    this.detail = new Noise2D(deriveSeed(seed, 104));
    this.veg = new Noise2D(deriveSeed(seed, 105));
  }

  height(x: number, z: number): number {
    return this.sample(x, z, _scratch).height;
  }

  sample(x: number, z: number, out: TerrainSample, includeBays = true): TerrainSample {
    let h = SEAFLOOR_DEPTH;
    let cliffOut = 0;
    let landness = 0;
    let peakScale = 0;
    let region: RegionKind | undefined;

    let warped = false;
    let wx = 0;
    let wz = 0;
    let cliffN = 0;

    for (let i = 0; i < this.islands.length; i++) {
      const island = this.islands[i];
      if (x < island.minX || x > island.maxX || z < island.minZ || z > island.maxZ) continue;

      if (!warped) {
        wx = this.warp.fbm(x * 0.0011, z * 0.0011, 2);
        wz = this.warp.fbm(x * 0.0011 + 71.3, z * 0.0011 - 12.9, 2);
        cliffN = this.cliffNoise.fbm(x / 700, z / 700, 2);
        warped = true;
      }

      const warpAmp = Math.min(island.radius * 0.28, 280);
      const px = x + wx * warpAmp;
      const pz = z + wz * warpAmp;
      const cliff = clamp01(0.5 + cliffN * 1.15 + island.cliffBias);

      let hIsland = SEAFLOOR_DEPTH;
      let tMax = -10;
      for (let b = 0; b < island.blobs.length; b++) {
        const blob = island.blobs[b];
        const dx = px - blob.x;
        const dz = pz - blob.z;
        const lx = dx * blob.cosA + dz * blob.sinA;
        const lz = (-dx * blob.sinA + dz * blob.cosA) * blob.stretch;
        const t = 1 - Math.sqrt(lx * lx + lz * lz) / blob.radius;
        if (t > tMax) tMax = t;

        let hb: number;
        if (t > 0) {
          const shape = Math.pow(t, 1.3 - 0.55 * cliff);
          const cliffH = Math.min(blob.peak * 0.18, 26) * cliff;
          hb = blob.peak * shape + cliffH * smoothstep(0, 0.09, t);
        } else {
          hb = t * blob.radius * mix(0.1, 0.42, cliff);
          if (hb < SEAFLOOR_DEPTH) hb = SEAFLOOR_DEPTH;
        }
        hIsland = smax(hIsland, hb, 24);
      }

      if (hIsland > h) {
        h = hIsland;
        cliffOut = cliff;
        landness = clamp01(tMax * 3);
        peakScale = island.peak;
        region = island.region;
      }
    }

    // Dağ sırtları ve ince yüzey detayı (yalnızca kara ve kıyı yakınında)
    if (h > -12) {
      const r = this.ridge.ridged(x / 420, z / 420, 4);
      h += peakScale * 0.36 * (r - 0.32) * landness;
      // Vadi/yarık ölçeğinde engebe + ince yüzey detayı
      h += this.detail.fbm(x / 140, z / 140, 3) * 9 * landness;
      h += this.detail.fbm(x / 45, z / 45, 2) * 2.4 * smoothstep(-6, 8, h);
    }

    if (includeBays && this.bays.length > 0) {
      h = this.applyBays(x, z, h);
    }
    if (includeBays && this.pads.length > 0) {
      h = this.applyPads(x, z, h);
    }

    out.region = region;
    out.height = h;
    out.cliff = cliffOut;
    out.vegetation = regionalVegetation(region, clamp01(0.55 + this.veg.fbm(x / 260, z / 260, 3) * 1.3));
    return out;
  }

  /** Yapı alanı mı (bitki/kaya yerleştirme yasak)? */
  isCleared(x: number, z: number): boolean {
    for (let i = 0; i < this.clearings.length; i++) {
      const c = this.clearings[i];
      const dx = x - c.x;
      const dz = z - c.z;
      if (dx * dx + dz * dz < c.r * c.r) return true;
    }
    return false;
  }

  private applyPads(x: number, z: number, hIn: number): number {
    let h = hIn;
    for (let i = 0; i < this.pads.length; i++) {
      const p = this.pads[i];
      if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
      const dx = x - p.x;
      const dz = z - p.z;
      const lx = Math.abs(dx * p.cosA + dz * p.sinA) - p.halfL;
      const lz = Math.abs(-dx * p.sinA + dz * p.cosA) - p.halfW;
      const d = Math.max(lx, lz, 0);
      if (d >= p.falloff) continue;
      h = mix(h, p.height, 1 - smoothstep(0, p.falloff, d));
    }
    return h;
  }

  private applyBays(x: number, z: number, hIn: number): number {
    let h = hIn;
    for (let i = 0; i < this.bays.length; i++) {
      const bay = this.bays[i];
      if (x < bay.minX || x > bay.maxX || z < bay.minZ || z > bay.maxZ) continue;

      const dx = x - bay.x;
      const dz = z - bay.z;
      let s = Math.sqrt(dx * dx + dz * dz) - bay.radius;
      if (bay.kind === 'hidden') {
        const ds =
          distToSegment(x, z, bay.x, bay.z, bay.entranceX, bay.entranceZ) - bay.channelHalfWidth;
        s = smin(s, ds, 18);
      }

      // Çevre bandı: koy çevresindeki araziyi alçalt (kumsal için ~0,1; gizli koy kenarı için ~0,35)
      if (bay.beachWidth > 0 && h > 0) {
        h *= mix(bay.rimLow, 1, smoothstep(0, bay.beachWidth, s));
      }

      if (s < 0) {
        const inner = smoothstep(0, bay.radius * 0.75, -s);
        const floorH = -bay.depth * (0.3 + 0.7 * inner);
        const blend = smoothstep(0, bay.edgeWidth, -s);
        h = mix(h, Math.min(h, floorH), blend);
      }
    }
    return h;
  }
}

const _scratch: TerrainSample = { height: 0, cliff: 0, vegetation: 0 };
