import * as THREE from 'three';
import { EngineGameSystem, EngineRenderContext, SeaStateParameters } from '../../engine/types';
import { applyHaze, createHazeUniforms } from './hazeMaterial';
import { TerrainField } from './TerrainField';
import { VegetationAssets } from './Vegetation';
import { generateWorldLayout } from './WorldLayout';
import { WorldStreamer, WorldStreamStats } from './WorldStreamer';
import { WorldLayout } from './types';

/** Okyanus shader'ının ufuk rengine yakın görünmesi için pus rengi çarpanı (görsel olarak ayarlandı). */
const HAZE_GAIN = 1.0;

/**
 * Adım 2a: dünya yöneticisi. Global worldSeed'den deterministik ada bölgesini kurar,
 * araziyi ve bitki örtüsünü uzaklığa göre akıtır. `engine.addSystem` ile tick döngüsüne
 * bağlanır; sahneye yalnızca kendi grubunu ekler, okyanus motorunun hiçbir sistemine dokunmaz.
 */
export class WorldManager implements EngineGameSystem {
  private readonly root = new THREE.Group();
  private readonly haze = createHazeUniforms();
  private readonly terrainMaterial: THREE.MeshStandardMaterial;
  private readonly vegAssets: VegetationAssets;

  private seed: number | null = null;
  private layout: WorldLayout | null = null;
  private field: TerrainField | null = null;
  private streamer: WorldStreamer | null = null;
  private hazeTimer = 0;

  constructor(
    private readonly ctx: EngineRenderContext,
    private readonly getSeaState: () => SeaStateParameters
  ) {
    this.root.name = 'ocean-world';
    ctx.scene.add(this.root);
    this.terrainMaterial = applyHaze(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 }),
      this.haze,
      'terrain'
    );
    this.vegAssets = new VegetationAssets(this.haze);
  }

  /** null → dünya yok (menü / Okyanus Laboratuvarı: saf okyanus). */
  setSeed(seed: number | null): void {
    if (seed === this.seed) return;
    this.streamer?.dispose();
    this.streamer = null;
    this.layout = null;
    this.field = null;
    this.seed = seed;
    if (seed === null) return;

    this.layout = generateWorldLayout(seed);
    this.field = new TerrainField(seed, this.layout.islands, this.layout.bays);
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

  getStats(): WorldStreamStats | null {
    return this.streamer?.getStats() ?? null;
  }

  update(realDt: number): void {
    if (!this.streamer) return;

    this.haze.uHazeColor.value.copy(this.ctx.horizonColor).multiplyScalar(HAZE_GAIN);
    this.hazeTimer -= realDt;
    if (this.hazeTimer <= 0) {
      this.hazeTimer = 0.25;
      const s = this.getSeaState();
      const mist = Math.min(1, Math.max(0, s.seaMist + s.rainIntensity * 0.45));
      this.haze.uHazeDensity.value = 0.00013 + (0.00062 - 0.00013) * mist;
    }

    const cam = this.ctx.camera.position;
    // İlk yüklemede kaba kapsama için daha geniş bütçe, sonra kare başına 3 ms
    const budget = this.streamer.hasInitialCoverage ? 3 : 12;
    this.streamer.update(cam.x, cam.z, realDt, budget);
  }

  dispose(): void {
    this.streamer?.dispose();
    this.ctx.scene.remove(this.root);
    this.terrainMaterial.dispose();
    this.vegAssets.dispose();
  }
}
