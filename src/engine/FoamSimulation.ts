import * as THREE from 'three';
import { WaveCascades } from './WaveCascades';
import { SeaStateParameters } from './types';

const FOAM_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Persistent GPU Foam Simulation:
 * - Advects prior frame's foam field along wind/surface drift vector
 * - Accumulates fresh whitecap foam wherever 3-cascade Jacobian compression crosses threshold
 * - Decays older foam exponentially based on foamPersistence
 * - Scales by Monahan whitecap coverage law (W ~ U^3.41) so calm seas remain clean
 */
const FOAM_UPDATE_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uPrevFoam;
  uniform sampler2D uDisp0;
  uniform sampler2D uDisp1;
  uniform sampler2D uDisp2;
  uniform sampler2D uSlope0;
  uniform sampler2D uSlope1;
  uniform vec2 uAdvectUv;
  uniform float uDecay;
  uniform float uThreshold;
  uniform float uWindFactor;
  uniform float uDt;

  varying vec2 vUv;

  void main() {
    // Semi-Lagrangian advection along wind + orbital drift
    vec2 prevUv = fract(vUv - uAdvectUv);
    float prevFoam = texture2D(uPrevFoam, prevUv).r;
    float prevStreak = texture2D(uPrevFoam, fract(vUv - uAdvectUv * 1.8)).g;

    // Sample Jacobian determinants across cascades (mapped to patch 1 scale ~49m)
    float j0 = texture2D(uDisp0, fract(vUv * (49.0 / 248.0))).w;
    float j1 = texture2D(uDisp1, vUv).w;
    float j2 = texture2D(uDisp2, fract(vUv * (49.0 / 11.3))).w;

    // Combined surface compression indicator (folding occurs when J < threshold)
    float minJ = min(j0 * 0.72 + 0.28, min(j1, j2 * 0.8 + 0.2));
    float folding = clamp((uThreshold - minJ) * 2.2, 0.0, 1.0);

    // Crest slope acceleration boost
    vec4 s0 = texture2D(uSlope0, fract(vUv * (49.0 / 248.0)));
    vec4 s1 = texture2D(uSlope1, vUv);
    float steepness = length(s0.xy + s1.xy);
    float crestBoost = smoothstep(0.42, 1.15, steepness);

    float freshFoam = clamp((folding * 0.85 + crestBoost * 0.35) * uWindFactor, 0.0, 1.0);

    // Exponential decay & accumulation
    float decayed = prevFoam * pow(uDecay, uDt * 4.5);
    float nextFoam = clamp(max(decayed, freshFoam) + freshFoam * uDt * 0.9, 0.0, 1.0);

    // Lingering wind-streaked foam layer (slower decay for Langmuir/bubble trails)
    float nextStreak = clamp(prevStreak * pow(min(0.992, uDecay + 0.06), uDt * 2.5) + freshFoam * uDt * 0.55, 0.0, 1.0);

    gl_FragColor = vec4(nextFoam, nextStreak, freshFoam, 1.0);
  }
`;

/**
 * Generates a tileable procedural cellular foam & bubble microstructure DataTexture (256x256)
 * so foam exhibits authentic lacy filaments and micro-bubbles rather than white noise.
 */
function createProceduralFoamTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#080808';
    ctx.fillRect(0, 0, size, size);

    // Deterministic seeded Voronoi/cellular bubble rings + lacy streaks
    let seed = 987654321;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // Soft cloudy sub-surface bubble layer
    for (let i = 0; i < 420; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 4 + rand() * 20;
      const alpha = 0.04 + rand() * 0.1;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const cx = x + ox * size;
          const cy = y + oy * size;
          const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
          grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
          grad.addColorStop(0.65, `rgba(210,225,235,${alpha * 0.65})`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Crisp cellular foam rings (thin bright walls, darker open water cells)
    for (let i = 0; i < 650; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1.5 + rand() * 7.5;
      const alpha = 0.14 + rand() * 0.34;
      ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
      ctx.lineWidth = 0.65 + rand() * 1.1;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          ctx.beginPath();
          ctx.arc(x + ox * size, y + oy * size, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }

    // Fine bright micro-bubble specular dots
    for (let i = 0; i < 1600; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 0.5 + rand() * 1.4;
      const alpha = 0.25 + rand() * 0.55;
      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class FoamSimulation {
  private renderer: THREE.WebGLRenderer;
  private size: number;
  private rtA: THREE.WebGLRenderTarget;
  private rtB: THREE.WebGLRenderTarget;
  private quadScene: THREE.Scene;
  private quadCamera: THREE.OrthographicCamera;
  private quadMesh: THREE.Mesh;
  private updateMat: THREE.ShaderMaterial;

  public readonly foamDetailTexture: THREE.CanvasTexture;

  constructor(renderer: THREE.WebGLRenderer, size = 256) {
    this.renderer = renderer;
    this.size = Math.min(256, size);
    const rtOpts: THREE.RenderTargetOptions = {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    };

    this.rtA = new THREE.WebGLRenderTarget(this.size, this.size, rtOpts);
    this.rtB = new THREE.WebGLRenderTarget(this.size, this.size, rtOpts);

    this.foamDetailTexture = createProceduralFoamTexture(256);
    this.foamDetailTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.updateMat = new THREE.ShaderMaterial({
      uniforms: {
        uPrevFoam: { value: this.rtA.texture },
        uDisp0: { value: null },
        uDisp1: { value: null },
        uDisp2: { value: null },
        uSlope0: { value: null },
        uSlope1: { value: null },
        uAdvectUv: { value: new THREE.Vector2() },
        uDecay: { value: 0.72 },
        uThreshold: { value: 0.72 },
        uWindFactor: { value: 0.5 },
        uDt: { value: 0.016 },
      },
      vertexShader: FOAM_VERT,
      fragmentShader: FOAM_UPDATE_FRAG,
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.updateMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);

    // Clear initial foam targets cleanly to black
    const prev = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(this.rtA);
    renderer.clear();
    renderer.setRenderTarget(this.rtB);
    renderer.clear();
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.setRenderTarget(prev);
  }

  public update(cascades: WaveCascades, params: SeaStateParameters, dt: number): void {
    if (!cascades.fft.supported || dt <= 0) return;

    const clampedDt = Math.min(0.05, dt);
    const windRad = (params.windDirection * Math.PI) / 180.0;
    // Surface drift velocity ~3% of wind speed across 49m foam domain
    const driftSpeed = (params.windSpeed * 0.032) / 49.0;
    this.updateMat.uniforms.uAdvectUv.value.set(
      Math.cos(windRad) * driftSpeed * clampedDt,
      Math.sin(windRad) * driftSpeed * clampedDt
    );

    // Monahan & O'Muircheartaigh (1980) whitecap coverage scaling W ~ 2.95e-6 * U^3.52
    // Mapped smoothly to [0..1] foam spawn gain so calm seas stay realistic and un-foamed
    const monahanCoverage = Math.min(1.0, 2.95e-6 * Math.pow(Math.max(0, params.windSpeed), 3.41) * 14.0);
    const windFactor = Math.min(1.4, Math.max(0.0, monahanCoverage + Math.max(0, (params.windSpeed - 3.5) * 0.045)));

    this.updateMat.uniforms.uPrevFoam.value = this.rtA.texture;
    this.updateMat.uniforms.uDisp0.value = cascades.getDisplacementTexture(0);
    this.updateMat.uniforms.uDisp1.value = cascades.getDisplacementTexture(1);
    this.updateMat.uniforms.uDisp2.value = cascades.getDisplacementTexture(2);
    this.updateMat.uniforms.uSlope0.value = cascades.getSlopeTexture(0);
    this.updateMat.uniforms.uSlope1.value = cascades.getSlopeTexture(1);
    this.updateMat.uniforms.uDecay.value = params.foamPersistence;
    this.updateMat.uniforms.uThreshold.value = params.foamThreshold;
    this.updateMat.uniforms.uWindFactor.value = windFactor;
    this.updateMat.uniforms.uDt.value = clampedDt;

    const prevTarget = this.renderer.getRenderTarget();
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setRenderTarget(this.rtB);
    this.renderer.render(this.quadScene, this.quadCamera);
    this.renderer.autoClear = prevAutoClear;
    this.renderer.setRenderTarget(prevTarget);

    // Swap ping-pong buffers
    const tmp = this.rtA;
    this.rtA = this.rtB;
    this.rtB = tmp;
  }

  public getFoamTexture(): THREE.Texture {
    return this.rtA.texture;
  }

  public dispose(): void {
    this.rtA.dispose();
    this.rtB.dispose();
    this.foamDetailTexture.dispose();
    this.updateMat.dispose();
    this.quadMesh.geometry.dispose();
  }
}
