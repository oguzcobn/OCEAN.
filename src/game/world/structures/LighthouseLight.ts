import * as THREE from 'three';
import { LighthousePlan } from './types';

const BEAM_LENGTH = 320;

const BEAM_VERT = /* glsl */ `
  varying float vT;
  varying float vFacing;
  void main() {
    vT = clamp(position.x / ${BEAM_LENGTH.toFixed(1)}, 0.0, 1.0);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal);
    vFacing = abs(dot(n, normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
  }
`;
const BEAM_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColor;
  varying float vT;
  varying float vFacing;
  void main() {
    float a = pow(1.0 - vT, 1.8) * pow(vFacing, 1.3) * uOpacity;
    if (a < 0.002) discard;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

/**
 * Fener ışığı: fener odası camı (gece yanan), dönen iki ışın (Fl(2) W 10s karakterini
 * geometrik olarak üretir: 54° aralıklı iki ışın, 10 s'de tam tur → 1,5 s arayla iki çakış)
 * ve gözlemciye dönük ışın hizasına göre hesaplanan parlama yoğunluğu (NavLightField'e verilir).
 */
export class LighthouseLight {
  readonly group = new THREE.Group();
  readonly lanternPosition: THREE.Vector3;
  /** 0..1 — gözlemci yönünde ışın çakması (gündüz de hesaplanır, gece çarpanı dışarıda). */
  flash = 0;
  private readonly beams = new THREE.Group();
  private readonly lanternMat: THREE.MeshStandardMaterial;
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(private readonly plan: LighthousePlan) {
    this.lanternPosition = new THREE.Vector3(plan.x, plan.lanternY, plan.z);
    this.group.name = 'lighthouse-light';
    this.group.position.copy(this.lanternPosition);

    const glassGeo = new THREE.CylinderGeometry(1.25, 1.25, 2.0, 16);
    this.geometries.push(glassGeo);
    this.lanternMat = new THREE.MeshStandardMaterial({
      color: 0x1d2228,
      roughness: 0.15,
      metalness: 0.3,
      emissive: new THREE.Color(1.0, 0.92, 0.72),
      emissiveIntensity: 0,
    });
    const glass = new THREE.Mesh(glassGeo, this.lanternMat);
    this.group.add(glass);

    const beamGeo = new THREE.CylinderGeometry(0.45, 24, BEAM_LENGTH, 20, 1, true)
      .translate(0, -BEAM_LENGTH / 2, 0)
      .rotateZ(Math.PI / 2);
    this.geometries.push(beamGeo);
    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: { uOpacity: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.93, 0.78) } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    for (let i = 0; i < 2; i++) {
      const beam = new THREE.Mesh(beamGeo, this.beamMat);
      beam.rotation.y = i * plan.beamSeparationRad;
      beam.frustumCulled = false;
      beam.renderOrder = 9;
      this.beams.add(beam);
    }
    this.group.add(this.beams);
  }

  update(time: number, night: number, cameraPos: THREE.Vector3): void {
    const angle = ((time % this.plan.rotationPeriod) / this.plan.rotationPeriod) * Math.PI * 2;
    this.beams.rotation.y = angle;

    // Gözlemci yönüyle ışın hizası → çakma (ışın yarı açısı ≈ 4,3°)
    const dx = cameraPos.x - this.plan.x;
    const dz = cameraPos.z - this.plan.z;
    const len = Math.hypot(dx, dz) || 1;
    let best = 0;
    for (let i = 0; i < 2; i++) {
      const th = angle + i * this.plan.beamSeparationRad;
      // rotation.y = θ yerel +x'i (cos θ, -sin θ) yönüne çevirir
      const align = (Math.cos(th) * dx - Math.sin(th) * dz) / len;
      if (align > best) best = align;
    }
    this.flash = Math.pow(best, 240);

    this.beamMat.uniforms.uOpacity.value = night * 0.55;
    this.beams.visible = night > 0.02;
    this.lanternMat.emissiveIntensity = night * (1.2 + 5 * this.flash) + (1 - night) * 0.05;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.lanternMat.dispose();
    this.beamMat.dispose();
  }
}
