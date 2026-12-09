import * as THREE from 'three';
import { LightCharacter } from './types';

/** Işık karakteri zamanın fonksiyonu olarak yanıyor mu? (seyir kitabı desenleri) */
export function lightOn(light: LightCharacter, t: number, phase: number): boolean {
  const local = (((t + phase) % light.period) + light.period) % light.period;
  for (const [a, b] of light.on) if (local >= a && local < b) return true;
  return false;
}

export interface LightSource {
  position: THREE.Vector3;
  color: THREE.Color;
  /** 0..1 — çağıran her karede ayarlar. */
  intensity: number;
  /** Ekrandaki en küçük parlama boyutu (piksel, yoğunluk 1'de). */
  minPixels: number;
  /** Fiziksel parlama yarıçapı (m). */
  radius: number;
}

const VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aIntensity;
  attribute vec2 aSize;
  uniform float uProjScale;
  varying vec3 vColor;
  varying float vIntensity;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = max(0.1, -mv.z);
    float physPx = aSize.y * uProjScale / dist;
    gl_PointSize = max(physPx, aSize.x) * (0.35 + 0.65 * aIntensity);
    vColor = aColor;
    vIntensity = aIntensity;
  }
`;

const FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vIntensity;
  void main() {
    if (vIntensity < 0.01) discard;
    vec2 d = gl_PointCoord - 0.5;
    float r2 = dot(d, d) * 4.0;
    float core = exp(-r2 * 18.0);
    float halo = exp(-r2 * 3.5) * 0.45;
    float a = (core + halo) * vIntensity;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor * a * 2.2, a);
  }
`;

/**
 * Tüm seyir/sokak ışıklarının parlamaları tek bir THREE.Points ve tek draw call'da.
 * Gerçek ışık kaynağı (PointLight) kullanılmaz → sahne ışıklandırma maliyeti yok.
 */
export class NavLightField {
  readonly points: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly positions: Float32Array;
  private readonly intensities: Float32Array;

  constructor(private readonly sources: LightSource[]) {
    const n = sources.length;
    this.positions = new Float32Array(n * 3);
    this.intensities = new Float32Array(n);
    const colors = new Float32Array(n * 3);
    const sizes = new Float32Array(n * 2);
    sources.forEach((s, i) => {
      colors.set([s.color.r, s.color.g, s.color.b], i * 3);
      sizes.set([s.minPixels, s.radius * 2], i * 2);
    });
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aIntensity', new THREE.BufferAttribute(this.intensities, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 2));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uProjScale: { value: 500 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'nav-lights';
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  update(camera: THREE.PerspectiveCamera, viewportHeightPx: number): void {
    this.material.uniforms.uProjScale.value =
      viewportHeightPx / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    for (let i = 0; i < this.sources.length; i++) {
      const s = this.sources[i];
      this.positions[i * 3] = s.position.x;
      this.positions[i * 3 + 1] = s.position.y;
      this.positions[i * 3 + 2] = s.position.z;
      this.intensities[i] = s.intensity;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aIntensity.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
