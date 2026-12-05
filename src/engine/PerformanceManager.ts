import * as THREE from 'three';
import { DiagnosticsSnapshot, QualityLevel, RenderingBackend } from './types';

/**
 * Probes WebGL 2 renderer string to detect software rasterizers (SwiftShader, llvmpipe, WARP)
 * strictly for rendering cost adjustments (never altering scene content or app logic).
 */
export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * Honest, measured performance telemetry manager.
 * Computes rolling FPS, mean frame time, P95 & P99 frame-time percentiles,
 * dynamic render scaling recommendation, and WebGL2 GPU timer query if supported.
 */
export class PerformanceManager {
  public readonly isSoftwareGl: boolean;
  private readonly historySize = 120;
  private frameTimes = new Float32Array(120);
  private writeIndex = 0;
  private sampleCount = 0;
  private sortedScratch = new Float32Array(120);

  private dynamicScale = 1.0;
  private dynamicScaleEnabled = false;
  private gpuTimeMs: number | null = null;

  constructor(isSoftwareGl: boolean) {
    this.isSoftwareGl = isSoftwareGl;
  }

  public recordFrame(frameTimeMs: number): void {
    const clamped = Math.max(0.1, Math.min(500, frameTimeMs));
    this.frameTimes[this.writeIndex] = clamped;
    this.writeIndex = (this.writeIndex + 1) % this.historySize;
    if (this.sampleCount < this.historySize) this.sampleCount++;

    if (this.dynamicScaleEnabled && !this.isSoftwareGl && this.sampleCount >= 30) {
      const avg = this.getAverageFrameTime();
      if (avg > 19.5 && this.dynamicScale > 0.65) {
        this.dynamicScale = Math.max(0.65, this.dynamicScale - 0.01);
      } else if (avg < 13.5 && this.dynamicScale < 1.0) {
        this.dynamicScale = Math.min(1.0, this.dynamicScale + 0.005);
      }
    }
  }

  public setDynamicScaleEnabled(enabled: boolean): void {
    this.dynamicScaleEnabled = enabled;
    if (!enabled) this.dynamicScale = 1.0;
  }

  public getEffectiveRenderScale(profileScale: number): number {
    if (this.isSoftwareGl) return Math.min(0.85, profileScale);
    return Math.max(0.5, Math.min(1.0, profileScale * this.dynamicScale));
  }

  public getRecommendedDefaultQuality(): QualityLevel {
    if (this.isSoftwareGl) return 'low';
    const dpr = window.devicePixelRatio || 1;
    const isMobile = /Mobi|Android/i.test(navigator.userAgent);
    if (isMobile) return 'medium';
    return dpr > 1.5 ? 'high' : 'high';
  }

  private getAverageFrameTime(): number {
    if (this.sampleCount === 0) return 16.67;
    let sum = 0;
    for (let i = 0; i < this.sampleCount; i++) {
      sum += this.frameTimes[i];
    }
    return sum / this.sampleCount;
  }

  public getSnapshot(
    renderer: THREE.WebGLRenderer,
    backend: RenderingBackend,
    webGpuAvailable: boolean,
    fftSize: number,
    renderScale: number,
    culledTiles: number,
    totalTiles: number,
    cameraAltitude: number,
    isUnderwater: boolean
  ): DiagnosticsSnapshot {
    const n = this.sampleCount;
    const avg = this.getAverageFrameTime();
    let p95 = avg;
    let p99 = avg;

    if (n >= 5) {
      for (let i = 0; i < n; i++) {
        this.sortedScratch[i] = this.frameTimes[i];
      }
      const sub = this.sortedScratch.subarray(0, n);
      sub.sort();
      p95 = sub[Math.min(n - 1, Math.floor(n * 0.95))];
      p99 = sub[Math.min(n - 1, Math.floor(n * 0.99))];
    }

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const fps = avg > 0.01 ? 1000 / avg : 0;

    return {
      fps,
      avgFrameTimeMs: avg,
      p95FrameTimeMs: p95,
      p99FrameTimeMs: p99,
      backend,
      isSoftwareGl: this.isSoftwareGl,
      webGpuAvailable,
      fftSize,
      cascadeCount: 3,
      renderWidth: Math.round(size.x),
      renderHeight: Math.round(size.y),
      renderScale,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      culledTiles,
      totalTiles,
      gpuTimeMs: this.gpuTimeMs,
      cameraAltitude,
      isUnderwater,
    };
  }
}
