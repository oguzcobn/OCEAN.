import { BoatTraffic } from './BoatTraffic';
import { HarborNavigation } from './HarborNavigation';
import { CoastalDepth } from './CoastalDepth';
import * as THREE from 'three';
import { EngineGameSystem, EngineRenderContext, SeaStateParameters, VesselControlsState } from '../../engine/types';
import { applyHaze, createHazeUniforms } from './hazeMaterial';
import { TerrainField } from './TerrainField';
import { VegetationAssets } from './Vegetation';
import { generateWorldLayout } from './WorldLayout';
import { WorldStreamer, WorldStreamStats } from './WorldStreamer';
import { WorldLayout } from './types';
import { OceanQuery } from './structures/BuoySystem';
import { StructureManager } from './structures/StructureManager';
import { planStructures } from './structures/StructurePlanner';
import { Berth, NavMark, StructurePlan } from './structures/types';

/** Okyanus shader'ının ufuk rengine yakın görünmesi için pus rengi çarpanı (görsel olarak ayarlandı). */
const HAZE_GAIN = 1.0;

/**
 * Adım 2a: dünya yöneticisi. Global worldSeed'den deterministik ada bölgesini kurar,
 * araziyi ve bitki örtüsünü uzaklığa göre akıtır. `engine.addSystem` ile tick döngüsüne
 * bağlanır; sahneye yalnızca kendi grubunu ekler, okyanus motorunun hiçbir sistemine dokunmaz.
 */
export class WorldManager implements EngineGameSystem {
  private readonly coast = new CoastalDepth();
  private readonly root = new THREE.Group();
  private readonly haze = createHazeUniforms();
  private readonly terrainMaterial: THREE.MeshStandardMaterial;
  private readonly swash = { value: 0 };
  private readonly vegAssets: VegetationAssets;

  private traffic: BoatTraffic | null = null;
  navigation: HarborNavigation | null = null;
  private seed: number | null = null;
  private layout: WorldLayout | null = null;
  private field: TerrainField | null = null;
  private streamer: WorldStreamer | null = null;
  private structures: StructureManager | null = null;
  private plan: StructurePlan | null = null;
  private hazeTimer = 0;

  constructor(
    private readonly ctx: EngineRenderContext,
    private readonly getSeaState: () => SeaStateParameters,
    private readonly ocean: OceanQuery & { getActiveBoatPosition(): Readonly<THREE.Vector3> | null; getVesselControls(): VesselControlsState; getSimulationSpeed(): number; setCoast(texture: THREE.Texture | null, origin: THREE.Vector2, span: number): void }
  ) {
    this.root.name = 'ocean-world';
    ctx.scene.add(this.root);
    this.terrainMaterial = applyHaze(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 }),
      this.haze,
      'terrain'
    );
    const applyTerrainHaze = this.terrainMaterial.onBeforeCompile.bind(this.terrainMaterial);
    this.terrainMaterial.onBeforeCompile = (shader, renderer) => {
      applyTerrainHaze(shader, renderer);
      shader.uniforms.uSwashTime = this.swash;
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSwashTime;')
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float wet = (1.0-smoothstep(-.15,.95+.28*sin(uSwashTime*1.5+sin(vHazeWorldPos.x*.16)+cos(vHazeWorldPos.z*.13)),vHazeWorldPos.y));
          diffuseColor.rgb *= 1.0-.22*wet;
          roughnessFactor = mix(roughnessFactor,.36,wet);`);
    };
    this.vegAssets = new VegetationAssets(this.haze);
  }

  /** null → dünya yok (menü / Okyanus Laboratuvarı: saf okyanus). */
  setSeed(seed: number | null): void {
    if (seed === this.seed) return;
    this.streamer?.dispose();
    this.streamer = null;
    if (this.structures) {
      this.root.remove(this.structures.root);
      this.structures.dispose();
    }
    this.structures = null;
    this.traffic?.dispose();
    this.traffic = null;
    this.navigation = null;
    this.plan = null;
    this.layout = null;
    this.field = null;
    this.ocean.setCoast(null, this.coast.origin, this.coast.span);
    this.coast.origin.set(Infinity, Infinity);
    this.seed = seed;
    if (seed === null) return;

    this.layout = generateWorldLayout(seed);
    this.field = new TerrainField(seed, this.layout.islands, this.layout.bays);
    // 2b: yapılar planlanır; zemin düzenlemeleri (dolgu/tarama) ve bitki yasak alanları
    // arazi üretilmeden önce alana eklenir → arazi ve yapılar tutarlı.
    this.plan = planStructures(this.layout, this.field, seed);
    this.field.pads = this.plan.pads;
    this.field.clearings = this.plan.clearings;
    this.navigation = new HarborNavigation(this.plan, (x,z) => this.heightAt(x,z));
    this.structures = new StructureManager(this.ctx, this.ocean, this.haze, this.vegAssets.geometries.rock, this.plan);
    this.root.add(this.structures.root);
    const navigation = this.navigation;
    this.traffic = new BoatTraffic(this.layout,this.ocean,this.haze,() => { const p=this.ocean.getActiveBoatPosition(); return p ? {x:p.x,z:p.z,vessel:this.ocean.getVesselControls().selectedVesselId} : null; },
      (x,z,yaw) => !navigation.blocked(x,z,yaw,'cargo_ship'));
    navigation.trafficAt = (x,z,r) => this.traffic?.occupies(x,z,r) ?? false;
    this.root.add(this.traffic.root);
    this.streamer = new WorldStreamer(this.field, this.layout, this.root, this.terrainMaterial, this.vegAssets, seed);
    this.hazeTimer = 0;
  }

  getSeed(): number | null {
    return this.seed;
  }

  getLayout(): WorldLayout | null {
    return this.layout;
  }

  /** Arazi yüksekliği (m); dünya yoksa derin deniz tabanı. Sonraki adımlar (çarpışma, kıyı) için. */
  heightAt(x: number, z: number): number {
    return this.field ? this.field.height(x, z) : -1000;
  }

  /** Seyir işaretleri (şamandıralar, mendirek/iskele ışıkları, fener). */
  getNavMarks(): NavMark[] {
    return this.plan?.marks ?? [];
  }

  /** Marina ve ikmal iskelesindeki bağlama yerleri (Adım 4 yanaşma için). */
  getBerths(): Berth[] {
    return this.plan?.berths ?? [];
  }

  getStructurePlan(): StructurePlan | null {
    return this.plan;
  }

  getNightFactor(): number {
    return this.structures?.getNightFactor() ?? 0;
  }

  getTrafficStats() { return this.traffic?.getStats() ?? null; }

  getStats(): WorldStreamStats | null {
    return this.streamer?.getStats() ?? null;
  }

  update(realDt: number): void {
    if (!this.streamer) return;
    this.swash.value += realDt;

    this.haze.uHazeColor.value.copy(this.ctx.horizonColor).multiplyScalar(HAZE_GAIN);
    this.hazeTimer -= realDt;
    if (this.hazeTimer <= 0) {
      this.hazeTimer = 0.25;
      const s = this.getSeaState();
      const mist = Math.min(1, Math.max(0, s.seaMist + s.rainIntensity * 0.45));
      this.haze.uHazeDensity.value = 0.00013 + (0.00062 - 0.00013) * mist;
    }

    const cam = this.ctx.camera.position;
    this.coast.update(this.field!, cam.x, cam.z);
    this.ocean.setCoast(this.coast.texture, this.coast.origin, this.coast.span);
    // İlk yüklemede kaba kapsama için daha geniş bütçe, sonra kare başına 3 ms
    const budget = this.streamer.hasInitialCoverage ? 3 : 12;
    this.streamer.update(cam.x, cam.z, realDt, budget);
    this.structures?.update(realDt);
    this.traffic?.update(realDt * this.ocean.getSimulationSpeed());
  }

  dispose(): void {
    this.ocean.setCoast(null, this.coast.origin, this.coast.span);
    this.traffic?.dispose();
    this.coast.texture.dispose();
    this.streamer?.dispose();
    this.structures?.dispose();
    this.ctx.scene.remove(this.root);
    this.terrainMaterial.dispose();
    this.vegAssets.dispose();
  }
}
