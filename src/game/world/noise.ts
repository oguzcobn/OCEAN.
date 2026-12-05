import { mulberry32 } from './rng';

/**
 * Seed'li 2B gradyan (Perlin) gürültüsü + fBm / ridged türevleri.
 * Tamamen CPU tarafında, GPU okuması yok; arazi yüksekliği ve bitki yerleşimi için.
 */
export class Noise2D {
  private readonly perm = new Uint16Array(512);
  private readonly gradX = new Float32Array(256);
  private readonly gradZ = new Float32Array(256);

  constructor(seed: number) {
    const rng = mulberry32(seed);
    const p = new Uint16Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    for (let i = 0; i < 256; i++) {
      const a = rng() * Math.PI * 2;
      this.gradX[i] = Math.cos(a);
      this.gradZ[i] = Math.sin(a);
    }
  }

  /** Yaklaşık [-1, 1]. */
  noise(x: number, z: number): number {
    const xf0 = Math.floor(x);
    const zf0 = Math.floor(z);
    const xf = x - xf0;
    const zf = z - zf0;
    const xi = xf0 & 255;
    const zi = zf0 & 255;
    const perm = this.perm;

    const g00 = perm[xi + perm[zi]];
    const g10 = perm[xi + 1 + perm[zi]];
    const g01 = perm[xi + perm[zi + 1]];
    const g11 = perm[xi + 1 + perm[zi + 1]];

    const n00 = this.gradX[g00] * xf + this.gradZ[g00] * zf;
    const n10 = this.gradX[g10] * (xf - 1) + this.gradZ[g10] * zf;
    const n01 = this.gradX[g01] * xf + this.gradZ[g01] * (zf - 1);
    const n11 = this.gradX[g11] * (xf - 1) + this.gradZ[g11] * (zf - 1);

    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = zf * zf * zf * (zf * (zf * 6 - 15) + 10);
    const nx0 = n00 + u * (n10 - n00);
    const nx1 = n01 + u * (n11 - n01);
    return (nx0 + v * (nx1 - nx0)) * 1.41;
  }

  /** Normalize fBm, yaklaşık [-1, 1]. */
  fbm(x: number, z: number, octaves: number): number {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    let f = 1;
    for (let i = 0; i < octaves; i++) {
      sum += this.noise(x * f + i * 17.13, z * f - i * 9.71) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return sum / norm;
  }

  /** Sırt (ridge) fBm, [0, 1] — dağ sırtları için. */
  ridged(x: number, z: number, octaves: number): number {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let f = 1;
    let prev = 1;
    for (let i = 0; i < octaves; i++) {
      let n = 1 - Math.abs(this.noise(x * f + i * 31.7, z * f + i * 5.3));
      n *= n;
      sum += n * amp * prev;
      norm += amp;
      prev = n;
      amp *= 0.5;
      f *= 2.1;
    }
    return sum / norm;
  }
}
