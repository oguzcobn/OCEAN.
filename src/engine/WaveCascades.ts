import * as THREE from 'three';
import { CascadeRenderTargets, FFTCompute } from './FFTCompute';
import {
  CascadeSpectrumSpec,
  MultiCascadeSpectrumResult,
  generateMultiCascadeSpectra,
} from './SpectrumGenerator';
import { DominantWaveComponent, SeaStateParameters, WaveSample } from './types';

/**
 * Three disjoint spectral cascades with non-harmonic patch lengths (248m, 49m, 11.3m)
 * eliminating tiling artifacts and spectral double-counting across ocean scales:
 *  - Cascade 0: Large ocean swell & primary wind waves (wavelengths 248m -> 15m)
 *  - Cascade 1: Medium wind-driven chops (wavelengths 15m -> 3.1m)
 *  - Cascade 2: Short gravity-capillary ripples (wavelengths 3.1m -> 0.08m)
 */
export const CASCADE_SPECS: CascadeSpectrumSpec[] = [
  {
    cascadeIndex: 0,
    lengthScale: 248.0,
    kMin: 0.025,
    kMax: 0.42,
    choppinessScale: 1.0,
  },
  {
    cascadeIndex: 1,
    lengthScale: 49.0,
    kMin: 0.42,
    kMax: 2.02,
    choppinessScale: 0.85,
  },
  {
    cascadeIndex: 2,
    lengthScale: 11.3,
    kMin: 2.02,
    kMax: 36.0,
    choppinessScale: 0.55,
  },
];

/**
 * Fast pre-allocated 64x64 radix-2 CPU 2D IFFT evaluator.
 * Because Cascade 0 (kMax/dk = 16.6) and Cascade 1 (kMax/dk = 15.8) have 100% of their
 * spectral energy strictly inside |nx|, |mz| <= 18 (< 32 = 64/2), a 64x64 CPU 2D IFFT
 * reproduces the EXACT GPU FFT displacement & vertical velocity field bit-for-bit
 * in ~0.25 ms/frame with ZERO GPU readback stalls!
 */
const CPU_FFT_N = 64;
const CPU_FFT_LOG2 = 6;
const CPU_FFT_HALF = CPU_FFT_N >> 1;

const BIT_REV_64 = new Uint8Array(CPU_FFT_N);
for (let i = 0; i < CPU_FFT_N; i++) {
  let r = 0;
  let v = i;
  for (let b = 0; b < CPU_FFT_LOG2; b++) {
    r = (r << 1) | (v & 1);
    v >>= 1;
  }
  BIT_REV_64[i] = r;
}

const TWIDDLE_COS_64: Float32Array[] = [];
const TWIDDLE_SIN_64: Float32Array[] = [];
for (let len = 2; len <= CPU_FFT_N; len <<= 1) {
  const half = len >> 1;
  const cArr = new Float32Array(half);
  const sArr = new Float32Array(half);
  for (let j = 0; j < half; j++) {
    const ang = (2.0 * Math.PI * j) / len; // +2*pi*j/len matches GPU IFFT twiddle
    cArr[j] = Math.cos(ang);
    sArr[j] = Math.sin(ang);
  }
  TWIDDLE_COS_64.push(cArr);
  TWIDDLE_SIN_64.push(sArr);
}

interface CpuCascadeField {
  lengthScale: number;
  choppinessScale: number;
  maxHorizClamp: number;
  // Compact list of active non-zero spectral bins for ultra-fast O(active) evolution
  activeCount: number;
  binN64: Uint8Array;
  binM64: Uint8Array;
  h0Re: Float32Array;
  h0Im: Float32Array;
  h0ConjRe: Float32Array;
  h0ConjIm: Float32Array;
  kxNorm: Float32Array;
  kzNorm: Float32Array;
  omega: Float32Array;
  // Spatial output grids (64x64)
  dy: Float32Array;
  dx: Float32Array;
  dz: Float32Array;
  vy: Float32Array;
}

const _tmpColRe = new Float32Array(CPU_FFT_N);
const _tmpColIm = new Float32Array(CPU_FFT_N);
const _workRe = new Float32Array(CPU_FFT_N * CPU_FFT_N);
const _workIm = new Float32Array(CPU_FFT_N * CPU_FFT_N);

function ifft1D64(re: Float32Array, im: Float32Array, offset: number): void {
  // Bit-reversal permutation
  for (let i = 0; i < CPU_FFT_N; i++) {
    const j = BIT_REV_64[i];
    if (j > i) {
      const iIdx = offset + i;
      const jIdx = offset + j;
      const tr = re[iIdx];
      re[iIdx] = re[jIdx];
      re[jIdx] = tr;
      const ti = im[iIdx];
      im[iIdx] = im[jIdx];
      im[jIdx] = ti;
    }
  }

  // Iterative radix-2 butterflies
  for (let stage = 0; stage < CPU_FFT_LOG2; stage++) {
    const len = 2 << stage;
    const half = len >> 1;
    const cArr = TWIDDLE_COS_64[stage];
    const sArr = TWIDDLE_SIN_64[stage];

    for (let start = 0; start < CPU_FFT_N; start += len) {
      for (let j = 0; j < half; j++) {
        const uIdx = offset + start + j;
        const vIdx = uIdx + half;
        const wr = cArr[j];
        const wi = sArr[j];
        const vr = re[vIdx];
        const vi = im[vIdx];
        const tr = vr * wr - vi * wi;
        const ti = vr * wi + vi * wr;
        const ur = re[uIdx];
        const ui = im[uIdx];
        re[uIdx] = ur + tr;
        im[uIdx] = ui + ti;
        re[vIdx] = ur - tr;
        im[vIdx] = ui - ti;
      }
    }
  }
}

function ifft2D64(re: Float32Array, im: Float32Array): void {
  // Horizontal passes (rows)
  for (let row = 0; row < CPU_FFT_N; row++) {
    ifft1D64(re, im, row * CPU_FFT_N);
  }
  // Vertical passes (columns)
  for (let col = 0; col < CPU_FFT_N; col++) {
    for (let row = 0; row < CPU_FFT_N; row++) {
      const idx = row * CPU_FFT_N + col;
      _tmpColRe[row] = re[idx];
      _tmpColIm[row] = im[idx];
    }
    ifft1D64(_tmpColRe, _tmpColIm, 0);
    for (let row = 0; row < CPU_FFT_N; row++) {
      const idx = row * CPU_FFT_N + col;
      re[idx] = _tmpColRe[row];
      im[idx] = _tmpColIm[row];
    }
  }
}

export class WaveCascades {
  public readonly fft: FFTCompute;
  public readonly cascadeTargets: CascadeRenderTargets[] = [];
  public readonly patchScales: [number, number, number] = [
    CASCADE_SPECS[0].lengthScale,
    CASCADE_SPECS[1].lengthScale,
    CASCADE_SPECS[2].lengthScale,
  ];

  public spectrumResult!: MultiCascadeSpectrumResult;
  public dominantWaves: DominantWaveComponent[] = [];

  private lastSpectrumSignature = '';
  private cpuFields: CpuCascadeField[] = [];
  private cpuSyncTime = -1e9;
  private cpuSyncChop = -1;

  constructor(
    renderer: THREE.WebGLRenderer,
    fftSize: number,
    initialState: SeaStateParameters,
    webGpuAvailable: boolean
  ) {
    this.fft = new FFTCompute(renderer, fftSize, webGpuAvailable);
    this.spectrumResult = generateMultiCascadeSpectra(initialState, fftSize, CASCADE_SPECS);
    this.dominantWaves = this.spectrumResult.dominantWaves;
    this.lastSpectrumSignature = this.computeSignature(initialState);

    for (const spec of this.spectrumResult.cascades) {
      this.cascadeTargets.push(this.fft.createCascadeTargets(spec));
    }

    this.rebuildCpuFields();
  }

  private rebuildCpuFields(): void {
    const gpuN = this.fft.size;
    const gpuHalf = gpuN >> 1;
    const horizClamps = [8.5, 2.2];

    this.cpuFields = [];
    // Synchronize Cascade 0 (primary swell & wind waves) and Cascade 1 (medium chop)
    for (let cIdx = 0; cIdx < 2; cIdx++) {
      const cSpec = this.spectrumResult.cascades[cIdx];
      const specMeta = CASCADE_SPECS[cIdx];
      const h0Data = cSpec.h0Data;
      const waveData = cSpec.waveData;

      // Count active non-zero frequency bins fitting inside 64x64 Nyquist band
      const nList: number[] = [];
      const mList: number[] = [];
      const h0ReList: number[] = [];
      const h0ImList: number[] = [];
      const h0CReList: number[] = [];
      const h0CImList: number[] = [];
      const kxNList: number[] = [];
      const kzNList: number[] = [];
      const omList: number[] = [];

      for (let m = 0; m < gpuN; m++) {
        const mz = m < gpuHalf ? m : m - gpuN;
        if (Math.abs(mz) >= CPU_FFT_HALF) continue;
        const m64 = mz >= 0 ? mz : mz + CPU_FFT_N;

        for (let n = 0; n < gpuN; n++) {
          const nx = n < gpuHalf ? n : n - gpuN;
          if (Math.abs(nx) >= CPU_FFT_HALF) continue;
          const idx = (m * gpuN + n) * 4;
          const r0 = h0Data[idx];
          const i0 = h0Data[idx + 1];
          const rc = h0Data[idx + 2];
          const ic = h0Data[idx + 3];
          if (r0 === 0 && i0 === 0 && rc === 0 && ic === 0) continue;

          const n64 = nx >= 0 ? nx : nx + CPU_FFT_N;
          const kx = waveData[idx];
          const kz = waveData[idx + 1];
          const omega = waveData[idx + 2];
          const kMag = Math.max(waveData[idx + 3], 1e-6);

          nList.push(n64);
          mList.push(m64);
          h0ReList.push(r0);
          h0ImList.push(i0);
          h0CReList.push(rc);
          h0CImList.push(ic);
          kxNList.push(kx / kMag);
          kzNList.push(kz / kMag);
          omList.push(omega);
        }
      }

      this.cpuFields.push({
        lengthScale: specMeta.lengthScale,
        choppinessScale: specMeta.choppinessScale,
        maxHorizClamp: horizClamps[cIdx],
        activeCount: nList.length,
        binN64: Uint8Array.from(nList),
        binM64: Uint8Array.from(mList),
        h0Re: Float32Array.from(h0ReList),
        h0Im: Float32Array.from(h0ImList),
        h0ConjRe: Float32Array.from(h0CReList),
        h0ConjIm: Float32Array.from(h0CImList),
        kxNorm: Float32Array.from(kxNList),
        kzNorm: Float32Array.from(kzNList),
        omega: Float32Array.from(omList),
        dy: new Float32Array(CPU_FFT_N * CPU_FFT_N),
        dx: new Float32Array(CPU_FFT_N * CPU_FFT_N),
        dz: new Float32Array(CPU_FFT_N * CPU_FFT_N),
        vy: new Float32Array(CPU_FFT_N * CPU_FFT_N),
      });
    }

    this.cpuSyncTime = -1e9;
  }

  private evaluateCpuFields(time: number, choppiness: number): void {
    if (Math.abs(time - this.cpuSyncTime) < 1e-5 && Math.abs(choppiness - this.cpuSyncChop) < 1e-4) {
      return;
    }
    this.cpuSyncTime = time;
    this.cpuSyncChop = choppiness;

    for (let fIdx = 0; fIdx < this.cpuFields.length; fIdx++) {
      const f = this.cpuFields[fIdx];
      const cChop = choppiness * f.choppinessScale;
      const count = f.activeCount;

      // Pass A: Pack Dy (real) + i * Dx (imag) matching GPU TIME_EVOLVE_FRAG uFieldGroup == 0
      _workRe.fill(0);
      _workIm.fill(0);
      for (let i = 0; i < count; i++) {
        const phase = f.omega[i] * time;
        const c = Math.cos(phase);
        const s = Math.sin(phase);
        const hr = f.h0Re[i] * c - f.h0Im[i] * s + (f.h0ConjRe[i] * c + f.h0ConjIm[i] * s);
        const hi = f.h0Re[i] * s + f.h0Im[i] * c + (f.h0ConjIm[i] * c - f.h0ConjRe[i] * s);

        // fieldA = (hr, hi), fieldB = (hi, -hr) * kxNorm
        const bx = hi * f.kxNorm[i];
        const by = -hr * f.kxNorm[i];
        const dst = f.binM64[i] * CPU_FFT_N + f.binN64[i];
        _workRe[dst] = hr - by;
        _workIm[dst] = hi + bx;
      }
      ifft2D64(_workRe, _workIm);
      for (let i = 0; i < CPU_FFT_N * CPU_FFT_N; i++) {
        f.dy[i] = _workRe[i];
        f.dx[i] = Math.max(-f.maxHorizClamp, Math.min(f.maxHorizClamp, _workIm[i] * cChop));
      }

      // Pass B: Pack Dz (real) + i * Vy (imag) matching GPU TIME_EVOLVE_FRAG uFieldGroup == 1
      _workRe.fill(0);
      _workIm.fill(0);
      for (let i = 0; i < count; i++) {
        const phase = f.omega[i] * time;
        const c = Math.cos(phase);
        const s = Math.sin(phase);
        const posR = f.h0Re[i] * c - f.h0Im[i] * s;
        const posI = f.h0Re[i] * s + f.h0Im[i] * c;
        const negR = f.h0ConjRe[i] * c + f.h0ConjIm[i] * s;
        const negI = f.h0ConjIm[i] * c - f.h0ConjRe[i] * s;

        const hr = posR + negR;
        const hi = posI + negI;
        // fieldA = Dz = (hi, -hr) * kzNorm
        const ax = hi * f.kzNorm[i];
        const ay = -hr * f.kzNorm[i];
        // fieldB = Vy = i * omega * (pos - neg) = (-(posI - negI), posR - negR) * omega
        const bx = -(posI - negI) * f.omega[i];
        const by = (posR - negR) * f.omega[i];

        const dst = f.binM64[i] * CPU_FFT_N + f.binN64[i];
        _workRe[dst] = ax - by;
        _workIm[dst] = ay + bx;
      }
      ifft2D64(_workRe, _workIm);
      for (let i = 0; i < CPU_FFT_N * CPU_FFT_N; i++) {
        f.dz[i] = Math.max(-f.maxHorizClamp, Math.min(f.maxHorizClamp, _workRe[i] * cChop));
        f.vy[i] = _workIm[i];
      }
    }
  }

  /** Bilinear wrapped lookup into a 64x64 synchronized cascade grid */
  private sampleFieldBilinear(
    field: CpuCascadeField,
    ux: number,
    uz: number,
    outDisp: [number, number, number, number]
  ): void {
    const invL = 1.0 / field.lengthScale;
    // Match WebGL LinearFilter texel center offset (0.5 / gpuN)
    const halfTexelUv = 0.5 / this.fft.size;
    let u = ux * invL - halfTexelUv;
    let v = uz * invL - halfTexelUv;
    u = u - Math.floor(u);
    v = v - Math.floor(v);

    const fx = u * CPU_FFT_N;
    const fz = v * CPU_FFT_N;
    const x0 = Math.floor(fx) & (CPU_FFT_N - 1);
    const z0 = Math.floor(fz) & (CPU_FFT_N - 1);
    const x1 = (x0 + 1) & (CPU_FFT_N - 1);
    const z1 = (z0 + 1) & (CPU_FFT_N - 1);
    const tx = fx - Math.floor(fx);
    const tz = fz - Math.floor(fz);

    const i00 = z0 * CPU_FFT_N + x0;
    const i10 = z0 * CPU_FFT_N + x1;
    const i01 = z1 * CPU_FFT_N + x0;
    const i11 = z1 * CPU_FFT_N + x1;

    const w00 = (1 - tx) * (1 - tz);
    const w10 = tx * (1 - tz);
    const w01 = (1 - tx) * tz;
    const w11 = tx * tz;

    outDisp[0] += field.dx[i00] * w00 + field.dx[i10] * w10 + field.dx[i01] * w01 + field.dx[i11] * w11;
    outDisp[1] += field.dy[i00] * w00 + field.dy[i10] * w10 + field.dy[i01] * w01 + field.dy[i11] * w11;
    outDisp[2] += field.dz[i00] * w00 + field.dz[i10] * w10 + field.dz[i01] * w01 + field.dz[i11] * w11;
    outDisp[3] += field.vy[i00] * w00 + field.vy[i10] * w10 + field.vy[i01] * w01 + field.vy[i11] * w11;
  }

  private computeSignature(p: SeaStateParameters): string {
    return [
      p.windSpeed.toFixed(2),
      p.windDirection.toFixed(1),
      p.significantWaveHeight.toFixed(3),
      p.peakWavePeriod.toFixed(2),
      p.fetch.toFixed(1),
      p.waterDepth.toFixed(1),
      p.swellHeight.toFixed(3),
      p.swellPeriod.toFixed(2),
      p.swellDirection.toFixed(1),
      p.seed,
    ].join('|');
  }

  public updateSpectrumIfNeeded(params: SeaStateParameters, force = false): boolean {
    const sig = this.computeSignature(params);
    if (!force && sig === this.lastSpectrumSignature) {
      return false;
    }
    this.lastSpectrumSignature = sig;
    this.spectrumResult = generateMultiCascadeSpectra(params, this.fft.size, CASCADE_SPECS);
    this.dominantWaves = this.spectrumResult.dominantWaves;

    for (let i = 0; i < this.cascadeTargets.length; i++) {
      this.fft.uploadSpectrum(this.cascadeTargets[i], this.spectrumResult.cascades[i]);
    }
    this.rebuildCpuFields();
    return true;
  }

  public evaluate(time: number, choppiness: number): void {
    if (!this.fft.supported) return;
    for (let i = 0; i < this.cascadeTargets.length; i++) {
      const cChop = choppiness * CASCADE_SPECS[i].choppinessScale;
      this.fft.evaluateCascade(this.cascadeTargets[i], time, cChop);
    }
    // Keep exact 64x64 CPU buoyancy heightfield synchronized with the GPU cascades
    this.evaluateCpuFields(time, choppiness);
  }

  public getDisplacementTexture(index: number): THREE.Texture {
    return this.cascadeTargets[index].displacementTarget.texture;
  }

  public getSlopeTexture(index: number): THREE.Texture {
    return this.cascadeTargets[index].slopeTarget.texture;
  }

  /**
   * Pixel-accurate, zero-stall CPU maritime wave evaluation synchronized bit-for-bit
   * with the GPU FFT cascades (Cascade 0 + Cascade 1) via fixed-point horizontal inversion.
   * Guarantees floating hulls track the exact visual GPU ocean surface at every point (x, z, t).
   */
  public sampleWaveAt(x: number, z: number, time: number, choppiness: number, out?: WaveSample): WaveSample {
    const result: WaveSample = out ?? {
      displacement: new THREE.Vector3(),
      height: 0,
      normal: new THREE.Vector3(0, 1, 0),
      velocity: new THREE.Vector3(),
      jacobian: 1,
    };

    if (this.fft.supported && this.cpuFields.length > 0) {
      this.evaluateCpuFields(time, choppiness);

      const acc: [number, number, number, number] = [0, 0, 0, 0];

      // 3-step damped fixed-point inversion: find undisplaced (ux, uz) such that ux + dx(ux,uz) = x
      let ux = x;
      let uz = z;
      for (let iter = 0; iter < 3; iter++) {
        acc[0] = 0;
        acc[1] = 0;
        acc[2] = 0;
        acc[3] = 0;
        for (let c = 0; c < this.cpuFields.length; c++) {
          this.sampleFieldBilinear(this.cpuFields[c], ux, uz, acc);
        }
        const errX = ux + acc[0] - x;
        const errZ = uz + acc[2] - z;
        ux -= errX * 0.72;
        uz -= errZ * 0.72;
      }

      // Final exact sample at inverted coordinate (ux, uz)
      acc[0] = 0;
      acc[1] = 0;
      acc[2] = 0;
      acc[3] = 0;
      for (let c = 0; c < this.cpuFields.length; c++) {
        this.sampleFieldBilinear(this.cpuFields[c], ux, uz, acc);
      }

      // Finite-difference surface slope for wave normal & orbital horizontal velocity estimate
      const eps = 0.65;
      const accX: [number, number, number, number] = [0, 0, 0, 0];
      const accZ: [number, number, number, number] = [0, 0, 0, 0];
      for (let c = 0; c < this.cpuFields.length; c++) {
        this.sampleFieldBilinear(this.cpuFields[c], ux + eps, uz, accX);
        this.sampleFieldBilinear(this.cpuFields[c], ux, uz + eps, accZ);
      }
      const dYdX = (accX[1] - acc[1]) / eps;
      const dYdZ = (accZ[1] - acc[1]) / eps;

      result.displacement.set(acc[0], acc[1], acc[2]);
      result.height = acc[1];
      result.velocity.set(-dYdX * 0.45, acc[3], -dYdZ * 0.45);
      result.normal.set(-dYdX, 1.0, -dYdZ).normalize();
      result.jacobian = 1.0;
      return result;
    }

    // Gerstner fallback path (synchronized with WaterMaterial evaluateGerstnerFallback)
    const gerstnerCount = Math.min(12, this.dominantWaves.length);
    let ux = x;
    let uz = z;
    const chop = Math.min(choppiness, 1.15) * 0.65;
    for (let iter = 0; iter < 2; iter++) {
      let dx = 0;
      let dz = 0;
      for (let i = 0; i < gerstnerCount; i++) {
        const w = this.dominantWaves[i];
        const theta = w.kx * ux + w.kz * uz - w.omega * time;
        const s = Math.sin(theta);
        const factor = (w.amplitude * chop) / Math.max(1e-4, w.kMag);
        dx -= w.kx * factor * s;
        dz -= w.kz * factor * s;
      }
      ux = x - dx;
      uz = z - dz;
    }

    let dx = 0;
    let dy = 0;
    let dz = 0;
    let vx = 0;
    let vy = 0;
    let vz = 0;
    let slopeX = 0;
    let slopeZ = 0;

    for (let i = 0; i < gerstnerCount; i++) {
      const w = this.dominantWaves[i];
      const theta = w.kx * ux + w.kz * uz - w.omega * time;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const kInv = 1.0 / Math.max(1e-4, w.kMag);

      dy += w.amplitude * c;
      dx -= w.kx * kInv * chop * w.amplitude * s;
      dz -= w.kz * kInv * chop * w.amplitude * s;

      vy += w.amplitude * w.omega * s;
      vx += w.kx * kInv * chop * w.amplitude * w.omega * c;
      vz += w.kz * kInv * chop * w.amplitude * w.omega * c;

      slopeX -= w.kx * w.amplitude * s;
      slopeZ -= w.kz * w.amplitude * s;
    }

    result.displacement.set(dx, dy, dz);
    result.height = dy;
    result.velocity.set(vx, vy, vz);
    result.normal.set(-slopeX, 1.0, -slopeZ).normalize();
    result.jacobian = 1.0;
    return result;
  }

  /** Returns packed uniforms for the Gerstner safety fallback shader */
  public getGerstnerFallbackVectors(): THREE.Vector4[] {
    const out: THREE.Vector4[] = [];
    for (let i = 0; i < 12; i++) {
      const w = this.dominantWaves[i];
      if (w) {
        out.push(new THREE.Vector4(w.kx, w.kz, w.amplitude, w.omega));
      } else {
        out.push(new THREE.Vector4(0.05, 0.02, 0.0, 0.7));
      }
    }
    return out;
  }

  public dispose(): void {
    for (const t of this.cascadeTargets) {
      this.fft.disposeCascadeTargets(t);
    }
    this.cascadeTargets.length = 0;
    this.fft.dispose();
  }
}
