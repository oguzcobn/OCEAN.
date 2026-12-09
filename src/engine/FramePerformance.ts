/** Stage 02: allocation-free frame recording; never clamp away visible stalls. */
export class FrameHistory {
  private readonly values: Float64Array;
  private readonly scratch: Float64Array;
  private cursor = 0;
  private count = 0;
  private sum = 0;
  constructor(capacity = 120) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError('Invalid frame history capacity');
    this.values = new Float64Array(capacity);
    this.scratch = new Float64Array(capacity);
  }
  record(ms: number): boolean {
    if (!Number.isFinite(ms) || ms <= 0) return false;
    if (this.count === this.values.length) this.sum -= this.values[this.cursor];
    else this.count++;
    this.values[this.cursor] = ms;
    this.sum += ms;
    this.cursor = (this.cursor + 1) % this.values.length;
    return true;
  }
  reset(): void { this.count = this.cursor = this.sum = 0; }
  average(): number | null { return this.count ? this.sum / this.count : null; }
  snapshot() {
    const n = this.count, avg = this.average();
    if (avg === null) return { samples: 0, avgFrameTimeMs: null, fps: null, p95FrameTimeMs: null, p99FrameTimeMs: null, low1Fps: null, maxFrameTimeMs: null };
    this.scratch.set(this.values.subarray(0, n), 0);
    const sorted = this.scratch.subarray(0, n);
    sorted.sort();
    const quantile = (q: number) => sorted[Math.max(0, Math.ceil(n * q) - 1)];
    const tail = Math.max(1, Math.ceil(n * 0.01));
    let slow = 0;
    for (let i = n - tail; i < n; i++) slow += sorted[i];
    return { samples: n, avgFrameTimeMs: avg, fps: 1000 / avg, p95FrameTimeMs: quantile(.95), p99FrameTimeMs: quantile(.99), low1Fps: 1000 / (slow / tail), maxFrameTimeMs: sorted[n - 1] };
  }
}

/** Opt-in, render-only quality governor. No changes to FFT, gameplay or physics. */
export class AdaptiveRenderScale {
  private enabled = false;
  private scale = 1;
  private elapsed = 0;
  private frames = 0;
  private slowMs = 0;
  private fastMs = 0;
  private cooldownMs = 0;
  constructor(private readonly softwareGl: boolean) {}
  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.reset(true);
  }
  reset(resetScale = false): void {
    this.elapsed = this.frames = this.slowMs = this.fastMs = this.cooldownMs = 0;
    if (resetScale) this.scale = 1;
  }
  getScale(profileScale: number): number {
    const base = Number.isFinite(profileScale) ? profileScale : 1;
    return this.softwareGl ? Math.max(.5, Math.min(.85, base)) : Math.max(.5, Math.min(1, base * this.scale));
  }
  record(ms: number): boolean {
    if (!this.enabled || this.softwareGl || !Number.isFinite(ms) || ms <= 0) return false;
    if (this.cooldownMs > 0) { this.cooldownMs = Math.max(0, this.cooldownMs - ms); return false; }
    this.elapsed += ms;
    this.frames++;
    if (this.elapsed < 500) return false;
    const avg = this.elapsed / this.frames;
    this.slowMs = avg > 20 ? this.slowMs + this.elapsed : 0;
    this.fastMs = avg < 14 ? this.fastMs + this.elapsed : 0;
    this.elapsed = this.frames = 0;
    const before = this.scale;
    if (this.slowMs >= 1000) this.scale = Math.max(.65, Math.round((this.scale - .05) * 1000) / 1000);
    else if (this.fastMs >= 4000) this.scale = Math.min(1, Math.round((this.scale + .025) * 1000) / 1000);
    if (this.scale !== before) {
      this.reset();
      this.cooldownMs = 1000;
      return true;
    }
    return false;
  }
}
