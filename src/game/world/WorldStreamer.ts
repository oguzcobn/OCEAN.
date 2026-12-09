import * as THREE from 'three';
import { collectChunkSites, extensionVisible } from './ChunkIndex';
import { buildChunkGeometry, CHUNK_SIZE, ChunkGeometryResult } from './TerrainChunkBuilder';
import { TerrainField } from './TerrainField';
import { buildChunkVegetation, disposeVegetationGroup, VegetationAssets } from './Vegetation';
import { WorldLayout } from './types';

/** LOD eşikleri (kameradan parçanın en yakın noktasına yatay mesafe, m). */
const LOD_DIST = [650, 1700, 3900];
const UNLOAD_DIST = 15000;
const VEG_LOAD_DIST = 1500;
const VEG_KEEP_DIST = 1750;
const HYSTERESIS = 1.12;

interface Chunk {
  ix: number;
  extensionOnly: boolean;
  iz: number;
  x0: number;
  z0: number;
  dist: number;
  mesh: THREE.Mesh | null;
  lod: number;
  desiredLod: number;
  veg: THREE.Group | null;
  vegBuilt: boolean;
  wantVeg: boolean;
}

interface Job {
  chunk: Chunk;
  kind: 'terrain' | 'veg';
  lod: number;
  gen: Generator<void, ChunkGeometryResult | THREE.Group | null, void>;
}

export interface WorldStreamStats {
  chunks: number;
  loaded: number;
  extensionChunks: number;
  extensionLoaded: number;
  lodCounts: number[];
  vegChunks: number;
  vegInstances: number;
  triangles: number;
  pendingJobs: number;
  initialCoverage: boolean;
}

/**
 * Uzaklığa göre arazi yükleme (spatial streaming): bölgedeki kara içeren 500 m parçalar
 * kameraya uzaklığa göre 4 LOD seviyesinde, histerezisle ve kare başına zaman bütçesiyle
 * (zaman dilimli generator işleri) üretilir; uzaklaşınca serbest bırakılır. Bitki örtüsü
 * yalnızca yakın parçalarda yüklenir. Yeni LOD hazır olana kadar eski görünür kalır (boşluk yok).
 */
export class WorldStreamer {
  private readonly chunks: Chunk[] = [];
  private job: Job | null = null;
  private lastCamX = Infinity;
  private lastCamZ = Infinity;
  private refreshTimer = 0;
  private coverageReached = false;

  constructor(
    private readonly field: TerrainField,
    layout: WorldLayout,
    private readonly root: THREE.Group,
    private readonly terrainMaterial: THREE.Material,
    private readonly vegAssets: VegetationAssets,
    private readonly seed: number
  ) {
    // Kara içerebilecek parçaları seç: ada sınır kutularıyla kesişen + kaba örneklemede
    // yüzeye 20 m'den yakın olanlar. Yalnızca derin su olan parçalar hiç oluşturulmaz.
    for (const {ix,iz,extensionOnly} of collectChunkSites(layout.islands,CHUNK_SIZE)) {
        const x0 = ix * CHUNK_SIZE;
        const z0 = iz * CHUNK_SIZE;
        let maxH = -Infinity;
        for (let sj = 0; sj <= 8 && maxH < -20; sj++) {
          for (let si = 0; si <= 8; si++) {
            const h = field.height(x0 + (si / 8) * CHUNK_SIZE, z0 + (sj / 8) * CHUNK_SIZE);
            if (h > maxH) maxH = h;
          }
        }
        if (maxH < -20) continue;
        this.chunks.push({
          ix,
          iz,
          extensionOnly,
          x0,
          z0,
          dist: Infinity,
          mesh: null,
          lod: -1,
          desiredLod: -1,
          veg: null,
          vegBuilt: false,
          wantVeg: false,
        });
    }
  }

  get hasInitialCoverage(): boolean {
    return this.coverageReached;
  }

  update(camX: number, camZ: number, dt: number, budgetMs: number): void {
    this.refreshTimer -= dt;
    const moved = Math.hypot(camX - this.lastCamX, camZ - this.lastCamZ);
    if (moved > 15 || this.refreshTimer <= 0) {
      this.refreshTimer = 0.25;
      this.lastCamX = camX;
      this.lastCamZ = camZ;
      this.refreshDesired(camX, camZ);
    }

    const start = performance.now();
    while (performance.now() - start < budgetMs) {
      if (!this.job) {
        this.job = this.pickJob();
        if (!this.job) break;
      }
      const job = this.job;
      // Hedef artık gerekmiyorsa işi bırak
      if (
        (job.kind === 'terrain' && job.chunk.desiredLod !== job.lod) ||
        (job.kind === 'veg' && (!job.chunk.wantVeg || !job.chunk.mesh))
      ) {
        this.job = null;
        continue;
      }
      const step = job.gen.next();
      if (step.done) {
        this.apply(job, step.value);
        this.job = null;
      }
    }

    if (!this.coverageReached && this.chunks.every((c) => c.desiredLod === -1 || c.mesh)) {
      this.coverageReached = true;
    }
  }

  private refreshDesired(camX: number, camZ: number): void {
    for (const c of this.chunks) {
      const dx = Math.max(c.x0 - camX, 0, camX - (c.x0 + CHUNK_SIZE));
      const dz = Math.max(c.z0 - camZ, 0, camZ - (c.z0 + CHUNK_SIZE));
      const d = Math.hypot(dx, dz);
      c.dist = d;

      let desired = d < UNLOAD_DIST ? 3 : -1;
      for (let i = 0; i < LOD_DIST.length; i++) {
        const thr = LOD_DIST[i] * (c.lod !== -1 && c.lod <= i ? HYSTERESIS : 1);
        if (d < thr) {
          desired = i;
          break;
        }
      }
      if (c.extensionOnly && !extensionVisible(d, !!c.mesh)) desired = -1;
      c.desiredLod = desired;
      c.wantVeg = d < (c.veg || c.vegBuilt ? VEG_KEEP_DIST : VEG_LOAD_DIST);

      if (desired === -1 && c.mesh) this.disposeTerrain(c);
      if (!c.wantVeg && c.vegBuilt) this.disposeVeg(c);
    }
  }

  private pickJob(): Job | null {
    let best: Chunk | null = null;
    let bestKind: 'terrain' | 'veg' = 'terrain';
    let bestScore = Infinity;
    for (const c of this.chunks) {
      if (c.desiredLod !== -1 && c.desiredLod !== c.lod) {
        const score = (c.mesh ? 1e5 : 0) + c.dist;
        if (score < bestScore) {
          bestScore = score;
          best = c;
          bestKind = 'terrain';
        }
      } else if (c.wantVeg && !c.vegBuilt && c.mesh) {
        const score = 1e5 + c.dist + 150;
        if (score < bestScore) {
          bestScore = score;
          best = c;
          bestKind = 'veg';
        }
      }
    }
    if (!best) return null;
    if (bestKind === 'terrain') {
      return {
        chunk: best,
        kind: 'terrain',
        lod: best.desiredLod,
        gen: buildChunkGeometry(this.field, best.x0, best.z0, best.desiredLod, this.seed),
      };
    }
    return {
      chunk: best,
      kind: 'veg',
      lod: best.lod,
      gen: buildChunkVegetation(this.field, this.vegAssets, best.x0, best.z0, this.seed + 7919),
    };
  }

  private apply(job: Job, result: ChunkGeometryResult | THREE.Group | null): void {
    const c = job.chunk;
    if (job.kind === 'terrain') {
      const r = result as ChunkGeometryResult;
      if (c.mesh) {
        c.mesh.geometry.dispose();
        c.mesh.geometry = r.geometry;
      } else {
        c.mesh = new THREE.Mesh(r.geometry, this.terrainMaterial);
        c.mesh.position.set(c.x0, 0, c.z0);
        c.mesh.receiveShadow = true;
        c.mesh.castShadow = false;
        c.mesh.name = `terrain-${c.ix}-${c.iz}`;
        c.mesh.matrixAutoUpdate = false;
        c.mesh.updateMatrix();
        this.root.add(c.mesh);
      }
      c.lod = job.lod;
    } else {
      c.vegBuilt = true;
      c.veg = result as THREE.Group | null;
      if (c.veg) this.root.add(c.veg);
    }
  }

  private disposeTerrain(c: Chunk): void {
    if (c.mesh) {
      this.root.remove(c.mesh);
      c.mesh.geometry.dispose();
      c.mesh = null;
    }
    c.lod = -1;
    this.disposeVeg(c);
  }

  private disposeVeg(c: Chunk): void {
    if (c.veg) {
      this.root.remove(c.veg);
      disposeVegetationGroup(c.veg);
    }
    c.veg = null;
    c.vegBuilt = false;
  }

  getStats(): WorldStreamStats {
    const lodCounts = [0, 0, 0, 0];
    let loaded = 0;
    let extensionChunks = 0;
    let extensionLoaded = 0;
    let triangles = 0;
    let vegChunks = 0;
    let vegInstances = 0;
    let pending = 0;
    for (const c of this.chunks) {
      if(c.extensionOnly) extensionChunks++;
      if (c.mesh) {
        loaded++;
        if(c.extensionOnly) extensionLoaded++;
        lodCounts[c.lod]++;
        triangles += (c.mesh.geometry.index?.count ?? 0) / 3;
      }
      if (c.desiredLod !== -1 && c.desiredLod !== c.lod) pending++;
      if (c.veg) {
        vegChunks++;
        for (const m of c.veg.children) vegInstances += (m as THREE.InstancedMesh).count;
      }
    }
    return {
      chunks: this.chunks.length,
      loaded,
      extensionChunks,
      extensionLoaded,
      lodCounts,
      vegChunks,
      vegInstances,
      triangles,
      pendingJobs: pending,
      initialCoverage: this.coverageReached,
    };
  }

  dispose(): void {
    for (const c of this.chunks) this.disposeTerrain(c);
    this.chunks.length = 0;
    this.job = null;
  }
}
