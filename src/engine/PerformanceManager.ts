import * as THREE from 'three';
import { DiagnosticsSnapshot, QualityLevel, RenderingBackend } from './types';
import { AdaptiveRenderScale, FrameHistory } from './FramePerformance';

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
 * dynamic render scaling. GPU time remains null until genuinely measured.
 */
export class PerformanceManager {
  public readonly isSoftwareGl: boolean;
  private readonly history = new FrameHistory(120);
  private readonly adaptive: AdaptiveRenderScale;
  private readonly bufferSize = new THREE.Vector2();

  constructor(isSoftwareGl: boolean) {
    this.isSoftwareGl = isSoftwareGl;
    this.adaptive = new AdaptiveRenderScale(isSoftwareGl);
  }

  /** Returns true only when the actual render resolution needs updating. */
  public recordFrame(frameTimeMs: number): boolean {
    return this.history.record(frameTimeMs) && this.adaptive.record(frameTimeMs);
  }

  public resetFrameHistory(resetScale = false): void {
    this.history.reset();
    this.adaptive.reset(resetScale);
  }

  public setDynamicScaleEnabled(enabled: boolean): void {
    this.adaptive.setEnabled(enabled);
  }

  public getEffectiveRenderScale(profileScale: number): number {
    return this.adaptive.getScale(profileScale);
  }

  public getFrameMetrics() { return this.history.snapshot(); }

  public getRecommendedDefaultQuality(): QualityLevel {
    if (this.isSoftwareGl) return 'low';
    const dpr = window.devicePixelRatio || 1;
    const isMobile = /Mobi|Android/i.test(navigator.userAgent);
    if (isMobile) return 'medium';
    return dpr > 1.5 ? 'high' : 'high';
  }

  public getAverageFrameTime(): number { return this.history.average() ?? 0; }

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
    const metrics = this.history.snapshot();
    const size = renderer.getDrawingBufferSize(this.bufferSize);

    return {
      fps: metrics.fps ?? 0,
      avgFrameTimeMs: metrics.avgFrameTimeMs ?? 0,
      p95FrameTimeMs: metrics.p95FrameTimeMs ?? 0,
      p99FrameTimeMs: metrics.p99FrameTimeMs ?? 0,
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
      gpuTimeMs: null,
      cameraAltitude,
      isUnderwater,
    };
  }
}
