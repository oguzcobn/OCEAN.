import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyHaze, HazeUniforms } from './hazeMaterial';
import { hash2, mulberry32 } from './rng';
import { CHUNK_SIZE } from './TerrainChunkBuilder';
import { TerrainField } from './TerrainField';
import { TerrainSample } from './types';

/**
 * Prosedürel Akdeniz bitki örtüsü ve kıyı kayaları — GPU instancing (parça başına tür başına
 * tek InstancedMesh). Yerleşim deterministiktir: dünya metresine sabit bir hash kafesinden
 * türetilir, LOD'dan bağımsızdır; yükseklik doğrudan analitik alandan okunur.
 */

export type VegKind = 'cypress' | 'pine' | 'bush' | 'rock';
export const VEG_KINDS: VegKind[] = ['cypress', 'pine', 'bush', 'rock'];

const SPACING = 9;

function colored(geo: THREE.BufferGeometry, r: number, g: number, b: number): THREE.BufferGeometry {
  const g2 = geo.index ? geo.toNonIndexed() : geo;
  const count = g2.getAttribute('position').count;
  const c = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g2.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g2.deleteAttribute('uv');
  return g2;
}

export class VegetationAssets {
  readonly geometries: Record<VegKind, THREE.BufferGeometry>;
  readonly materials: Record<VegKind, THREE.Material>;

  constructor(haze: HazeUniforms) {
    // Servi (İtalyan selvisi): ince, uzun koni — taban y=0, birim yükseklik
    const cypress = colored(new THREE.ConeGeometry(0.5, 1, 8, 3).translate(0, 0.5, 0), 0.15, 0.23, 0.11);
    // Fıstık çamı: gövde + yassı şemsiye taç
    const trunk = colored(new THREE.CylinderGeometry(0.05, 0.08, 0.62, 6).translate(0, 0.31, 0), 0.36, 0.27, 0.19);
    const crown = colored(
      new THREE.SphereGeometry(0.5, 8, 4).scale(1, 0.42, 1).translate(0, 0.72, 0),
      0.2,
      0.29,
      0.13
    );
    const pine = mergeGeometries([trunk, crown])!;
    // Maki / zeytin çalısı
    const bush = colored(new THREE.IcosahedronGeometry(0.5, 0).scale(1, 0.62, 1).translate(0, 0.22, 0), 0.24, 0.31, 0.15);
    // Kaya: deterministik pürüzlü onikiyüzlü
    const rockGeo = new THREE.DodecahedronGeometry(0.5, 0);
    const pos = rockGeo.getAttribute('position');
    const rr = mulberry32(7331);
    const jitterByKey = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
      const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
      let j = jitterByKey.get(key);
      if (j === undefined) {
        j = 0.78 + rr() * 0.4;
        jitterByKey.set(key, j);
      }
      pos.setXYZ(i, pos.getX(i) * j, pos.getY(i) * j * 0.7, pos.getZ(i) * j);
    }
    rockGeo.computeVertexNormals();
    const rock = colored(rockGeo, 0.44, 0.42, 0.39);

    this.geometries = { cypress, pine, bush, rock };

    const mk = (key: string, flat: boolean) =>
      applyHaze(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, flatShading: flat }), haze, key);
    this.materials = {
      cypress: mk('veg', false),
      pine: mk('veg', false),
      bush: mk('veg', false),
      rock: mk('rock', true),
    };
  }

  dispose(): void {
    for (const g of Object.values(this.geometries)) g.dispose();
    const seen = new Set<THREE.Material>();
    for (const m of Object.values(this.materials)) {
      if (!seen.has(m)) m.dispose();
      seen.add(m);
    }
  }
}

interface VegBuffers {
  matrices: number[];
  colors: number[];
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _col = new THREE.Color();

function push(buf: VegBuffers, x: number, y: number, z: number, yaw: number, tilt: number, sx: number, sy: number, sz: number, tint: number) {
  _e.set(tilt, yaw, tilt * 0.6);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  _m.compose(_p, _q, _s);
  for (let i = 0; i < 16; i++) buf.matrices.push(_m.elements[i]);
  _col.setScalar(tint);
  buf.colors.push(_col.r, _col.g, _col.b);
}

/** Bir parçanın bitki/kaya örneklerini zaman dilimli üretir; sonuç tür başına InstancedMesh grubu. */
export function* buildChunkVegetation(
  field: TerrainField,
  assets: VegetationAssets,
  x0: number,
  z0: number,
  seed: number
): Generator<void, THREE.Group | null, void> {
  const buffers: Record<VegKind, VegBuffers> = {
    cypress: { matrices: [], colors: [] },
    pine: { matrices: [], colors: [] },
    bush: { matrices: [], colors: [] },
    rock: { matrices: [], colors: [] },
  };
  const s: TerrainSample = { height: 0, cliff: 0, vegetation: 0 };
  const gx0 = Math.floor(x0 / SPACING);
  const gz0 = Math.floor(z0 / SPACING);
  const gx1 = Math.floor((x0 + CHUNK_SIZE) / SPACING);
  const gz1 = Math.floor((z0 + CHUNK_SIZE) / SPACING);

  for (let gz = gz0; gz < gz1; gz++) {
    for (let gx = gx0; gx < gx1; gx++) {
      const r0 = hash2(gx, gz, seed);
      const r1 = hash2(gx, gz, seed + 1);
      const r2 = hash2(gx, gz, seed + 2);
      const x = (gx + r1) * SPACING;
      const z = (gz + r2) * SPACING;
      if (x < x0 || x >= x0 + CHUNK_SIZE || z < z0 || z >= z0 + CHUNK_SIZE) continue;

      if (field.isCleared(x, z)) continue;
      field.sample(x, z, s);
      const h = s.height;
      if (h < -2.5 || h > 420) continue;
      const hx = field.height(x + 2, z);
      const hz = field.height(x, z + 2);
      const slope = Math.min(1, Math.hypot(hx - h, hz - h) / 2);
      const yaw = r0 * Math.PI * 2;
      const r3 = hash2(gx, gz, seed + 3);
      const tint = 0.82 + r3 * 0.36;

      // Kıyı kayaları: yar kıyıları ve dalga çizgisi
      if (h < 3.5) {
        if (s.cliff > 0.45 && r0 < 0.3 * s.cliff) {
          const sc = 1.6 + r3 * 4.5;
          push(buffers.rock, x, h - sc * 0.18, z, yaw, (r1 - 0.5) * 0.5, sc, sc * (0.7 + r2 * 0.5), sc * (0.8 + r1 * 0.4), tint);
        }
        continue;
      }
      // Dik yamaçlar: dağınık kayalar
      if (slope > 0.62) {
        if (r0 < 0.035) {
          const sc = 2 + r3 * 5;
          push(buffers.rock, x, h - sc * 0.2, z, yaw, (r1 - 0.5) * 0.6, sc, sc * 0.8, sc, tint);
        }
        continue;
      }
      // Bitki yoğunluğu: gürültü yamaları, yükseklikle azalan, kumsalda yok
      const altFade = 1 - smooth(230, 360, h);
      const beachFade = smooth(3.5, 9, h);
      const density = s.vegetation * altFade * beachFade * (1 - smooth(0.4, 0.62, slope));
      if (r0 > density * 0.95) continue;

      const pick = hash2(gx, gz, seed + 4);
      if (pick < 0.62) {
        const sc = 2.2 + r3 * 3.2;
        push(buffers.bush, x, h - 0.15, z, yaw, 0, sc, sc * (0.8 + r1 * 0.5), sc, tint);
      } else if (pick < 0.85 && h < 210) {
        const sc = 6 + r3 * 6;
        push(buffers.pine, x, h - 0.4, z, yaw, (r1 - 0.5) * 0.08, sc * 1.1, sc, sc * 1.1, tint);
      } else {
        const hgt = 8 + r3 * 8;
        push(buffers.cypress, x, h - 0.4, z, yaw, 0, 1.4 + r1 * 0.9, hgt, 1.4 + r1 * 0.9, tint);
      }
    }
    yield;
  }

  const group = new THREE.Group();
  for (const kind of ['cypress', 'pine', 'bush', 'rock'] as VegKind[]) {
    const buf = buffers[kind];
    const count = buf.matrices.length / 16;
    if (count === 0) continue;
    const mesh = new THREE.InstancedMesh(assets.geometries[kind], assets.materials[kind], count);
    mesh.instanceMatrix.array.set(buf.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(buf.colors), 3);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    mesh.name = `veg-${kind}`;
    group.add(mesh);
  }
  return group.children.length > 0 ? group : null;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export function disposeVegetationGroup(group: THREE.Group): void {
  for (const child of group.children) {
    const mesh = child as THREE.InstancedMesh;
    mesh.dispose(); // paylaşılan geometri/malzeme değil, yalnızca örnek tamponları
  }
}
