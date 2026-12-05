import * as THREE from 'three';
import { EngineRenderContext } from '../../../engine/types';
import { applyHaze, HazeUniforms } from '../hazeMaterial';
import { BuoySystem, OceanQuery } from './BuoySystem';
import { LighthouseLight } from './LighthouseLight';
import { LightSource, lightOn, NavLightField } from './NavLights';
import { buildPrimMeshes } from './StructureMeshes';
import { NavMark, StructurePlan } from './types';

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

interface MarkLight {
  mark: NavMark;
  source: LightSource;
  phase: number;
  buoyIndex: number;
}

/**
 * Adım 2b: yapılar ve seyir işaretleri. Planı sahneye dönüştürür ve her karede
 * şamandıraları dalgaya senkronlar, ışık karakterlerini (Q, Fl, LFl, Fl(2)…) oynatır,
 * fener ışınlarını döndürür. Gece faktörü güneş yüksekliğinden gelir.
 */
export class StructureManager {
  readonly root = new THREE.Group();
  private readonly material: THREE.MeshStandardMaterial;
  private readonly rubbleMaterial: THREE.MeshStandardMaterial;
  private readonly meshes: THREE.Mesh[];
  private readonly rubble: THREE.InstancedMesh | null = null;
  private readonly buoys: BuoySystem;
  private readonly lighthouse: LighthouseLight | null = null;
  private readonly lights: NavLightField;
  private readonly markLights: MarkLight[] = [];
  private readonly warmSources: LightSource[] = [];
  private lighthouseSource: LightSource | null = null;
  private time = 0;
  private night = 0;

  constructor(
    private readonly ctx: EngineRenderContext,
    ocean: OceanQuery,
    haze: HazeUniforms,
    rockGeometry: THREE.BufferGeometry,
    readonly plan: StructurePlan
  ) {
    this.root.name = 'world-structures';
    this.material = applyHaze(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 }),
      haze,
      'structure'
    );
    this.meshes = buildPrimMeshes(plan.prims, this.material);
    for (const m of this.meshes) this.root.add(m);

    this.rubbleMaterial = applyHaze(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true }),
      haze,
      'rubble'
    );
    if (plan.rubble.length > 0) {
      const mesh = new THREE.InstancedMesh(rockGeometry, this.rubbleMaterial, plan.rubble.length);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const tint = new THREE.Color();
      plan.rubble.forEach((r, i) => {
        e.set((r.yaw % 0.5) - 0.25, r.yaw, 0);
        q.setFromEuler(e);
        m.compose(new THREE.Vector3(r.x, r.y, r.z), q, new THREE.Vector3(r.scale, r.scale * 0.8, r.scale));
        mesh.setMatrixAt(i, m);
        tint.setScalar(0.95 + (i % 7) * 0.035);
        mesh.setColorAt(i, tint);
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'breakwater-rubble';
      this.rubble = mesh;
      this.root.add(mesh);
    }

    this.buoys = new BuoySystem(plan.marks, haze, ocean);
    this.root.add(this.buoys.group);

    if (plan.lighthouse) {
      this.lighthouse = new LighthouseLight(plan.lighthouse);
      this.root.add(this.lighthouse.group);
    }

    // Işık kaynakları: seyir işaretleri (yüzen/sabit), sokak/ev lambaları, fener parlaması
    const sources: LightSource[] = [];
    for (const mark of plan.marks) {
      if (mark.kind === 'lighthouse') continue;
      let h = 0;
      for (let k = 0; k < mark.id.length; k++) h = (h * 33 + mark.id.charCodeAt(k)) >>> 0;
      const source: LightSource = {
        position: new THREE.Vector3(mark.x, mark.lightHeight, mark.z),
        color: new THREE.Color(...mark.light.color),
        intensity: 0,
        minPixels: 15,
        radius: 0.9,
      };
      sources.push(source);
      this.markLights.push({
        mark,
        source,
        phase: (h % 1000) / 1000 * mark.light.period,
        buoyIndex: this.buoys.buoys.findIndex((b) => b.mark === mark),
      });
    }
    for (const w of plan.warmLights) {
      const source: LightSource = {
        position: new THREE.Vector3(w.x, w.y, w.z),
        color: new THREE.Color(1.0, 0.68, 0.32),
        intensity: 0,
        minPixels: 8,
        radius: 1.2,
      };
      sources.push(source);
      this.warmSources.push(source);
    }
    if (this.lighthouse) {
      this.lighthouseSource = {
        position: this.lighthouse.lanternPosition.clone(),
        color: new THREE.Color(1.0, 0.94, 0.8),
        intensity: 0,
        minPixels: 44,
        radius: 3.5,
      };
      sources.push(this.lighthouseSource);
    }
    this.lights = new NavLightField(sources);
    this.root.add(this.lights.points);
  }

  getNightFactor(): number {
    return this.night;
  }

  update(dt: number): void {
    this.time += dt;
    const cam = this.ctx.camera;
    // Gece: güneş ufkun ~7° üstünden itibaren ışıklar yanmaya başlar
    this.night = 1 - smoothstep(-0.04, 0.12, this.ctx.sunDirection.y);

    this.buoys.update(dt, cam);
    const dayVis = 0.1 + 0.9 * this.night;
    for (const ml of this.markLights) {
      if (ml.buoyIndex >= 0) ml.source.position.copy(this.buoys.buoys[ml.buoyIndex].lightPos);
      ml.source.intensity = lightOn(ml.mark.light, this.time, ml.phase) ? dayVis : 0;
    }
    for (const s of this.warmSources) s.intensity = this.night * 0.85;

    if (this.lighthouse && this.lighthouseSource) {
      this.lighthouse.update(this.time, this.night, cam.position);
      this.lighthouseSource.intensity = this.night * (0.35 + 0.65 * this.lighthouse.flash) + (1 - this.night) * this.lighthouse.flash * 0.15;
    }

    const viewportH = (typeof window !== 'undefined' ? window.innerHeight : 1080) * Math.min(window.devicePixelRatio || 1, 2);
    this.lights.update(cam, viewportH);
  }

  dispose(): void {
    for (const m of this.meshes) m.geometry.dispose();
    this.material.dispose();
    this.rubble?.dispose();
    this.rubbleMaterial.dispose();
    this.buoys.dispose();
    this.lighthouse?.dispose();
    this.lights.dispose();
  }
}
