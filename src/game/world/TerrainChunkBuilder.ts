import * as THREE from 'three';
import { regionPaletteIndex } from './RegionAppearance';
import { hash2 } from './rng';
import { TerrainField } from './TerrainField';
import { TerrainSample } from './types';

export const CHUNK_SIZE = 500;
/** LOD seviyesi başına kenar başına hücre sayısı (500 m / n). */
export const LOD_SEGMENTS = [100, 50, 25, 12];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

// Akdeniz paleti (sRGB → doğrusal çalışma uzayı)
const toLin = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const C_SAND = toLin(0.8, 0.73, 0.58);
const C_WET = toLin(0.6, 0.54, 0.42);
const C_SEABED = toLin(0.5, 0.47, 0.38);
const C_LIMESTONE = toLin(0.6, 0.58, 0.53);
const C_ROCK = toLin(0.36, 0.33, 0.3);
const C_MAQUIS = toLin(0.2, 0.27, 0.12);
const C_DRY = toLin(0.5, 0.44, 0.27);
const C_PEAK = toLin(0.5, 0.48, 0.44);
// Regional art direction, linear working color space. No new textures or materials.
const C_CEDAR = toLin(0.22, 0.34, 0.16);
const C_RED_ROCK = toLin(0.59, 0.32, 0.20);
const C_PEARL_SAND = toLin(0.91, 0.85, 0.69);

const _c = new THREE.Color();
const _c2 = new THREE.Color();

/** Bir köşe için yüzey rengi (yükseklik, eğim, kayalık, bitki eğilimi). */
export function terrainColor(
  out: THREE.Color,
  h: number,
  ny: number,
  cliff: number,
  veg: number,
  jitter: number,
  region = 0
): THREE.Color {
  const slope = 1 - ny;
  if (h < -1.2) {
    out.copy(C_SEABED).lerp(C_ROCK, smoothstep(0.25, 0.55, slope) * 0.7);
    if (region === 3) out.lerp(C_PEARL_SAND, smoothstep(-12,-1.2,h)*0.32);
    return out;
  }
  // Bitki tabanı: kuru ot ↔ maki
  out.copy(C_DRY).lerp(C_MAQUIS, smoothstep(0.15, 0.6, veg));
  // Kaya: dik eğim, yar kıyıları, yüksek zirveler
  const rockW = clamp01(
    Math.max(
      smoothstep(0.38, 0.66, slope),
      cliff * (1 - smoothstep(3, 28, h)) * 0.85,
      smoothstep(250, 380, h) * 0.75
    )
  );
  _c.copy(C_ROCK).lerp(C_LIMESTONE, clamp01(0.2 + jitter * 3 + cliff * 0.3));
  if (h > 250) _c.lerp(C_PEAK, smoothstep(250, 400, h) * 0.5);
  out.lerp(_c, rockW);
  // Kumsal: alçak, düz, yar olmayan kıyı
  const sandW =
    (1 - smoothstep(1.4, 3.4, h)) * (1 - smoothstep(0.22, 0.48, slope)) * (1 - cliff * 0.75);
  _c2.copy(C_SAND).lerp(C_WET, 1 - smoothstep(-0.8, 0.9, h));
  out.lerp(_c2, clamp01(sandW));
  if (region === 1) out.lerp(C_CEDAR, (1-rockW)*(1-sandW)*smoothstep(2,12,h)*0.32);
  else if (region === 2) out.lerp(C_RED_ROCK, rockW*0.48);
  else if (region === 3) out.lerp(C_PEARL_SAND, clamp01(sandW)*0.42);
  out.multiplyScalar(1 + jitter);
  return out;
}

export interface ChunkGeometryResult {
  geometry: THREE.BufferGeometry;
  minHeight: number;
  maxHeight: number;
}

/**
 * Bir arazi parçası için ızgara geometrisini zaman dilimli üretir (generator: her satırdan
 * sonra yield eder, çağıran bütçe dolunca bırakır). Kenarlarda LOD dikişlerini gizleyen
 * aşağı sarkan "etek" halkası vardır. Normaller analitik alandan (komşu örneklerden) gelir,
 * böylece komşu parçalar ve LOD'lar arasında aydınlatma dikişi olmaz.
 */
export function* buildChunkGeometry(
  field: TerrainField,
  x0: number,
  z0: number,
  lod: number,
  seed: number
): Generator<void, ChunkGeometryResult, void> {
  const n = LOD_SEGMENTS[lod];
  const cell = CHUNK_SIZE / n;
  const side = n + 3; // gerçek (n+1) + iki yanda birer halka
  const heights = new Float32Array(side * side);
  const cliffs = new Float32Array(side * side);
  const vegs = new Float32Array(side * side);
  const regions = new Uint8Array(side * side);
  const sample: TerrainSample = { height: 0, cliff: 0, vegetation: 0 };

  let minH = Infinity;
  let maxH = -Infinity;
  for (let j = 0; j < side; j++) {
    const z = z0 + (j - 1) * cell;
    for (let i = 0; i < side; i++) {
      const x = x0 + (i - 1) * cell;
      field.sample(x, z, sample);
      const k = j * side + i;
      heights[k] = sample.height;
      cliffs[k] = sample.cliff;
      vegs[k] = sample.vegetation;
      regions[k] = regionPaletteIndex(sample.region);
      if (i > 0 && i < side - 1 && j > 0 && j < side - 1) {
        if (sample.height < minH) minH = sample.height;
        if (sample.height > maxH) maxH = sample.height;
      }
    }
    yield;
  }

  const vertCount = side * side;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const skirt = Math.max(6, cell * 2.5);
  const color = new THREE.Color();

  for (let j = 0; j < side; j++) {
    const jr = Math.min(Math.max(j, 1), side - 2); // etek halkası → kenar köşesine sıkıştır
    for (let i = 0; i < side; i++) {
      const ir = Math.min(Math.max(i, 1), side - 2);
      const k = j * side + i;
      const kr = jr * side + ir;
      const isSkirt = i !== ir || j !== jr;

      const hL = heights[kr - 1];
      const hR = heights[kr + 1];
      const hD = heights[kr - side];
      const hU = heights[kr + side];
      let nx = (hL - hR) / (2 * cell);
      let ny = 1;
      let nz = (hD - hU) / (2 * cell);
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;

      const h = heights[kr];
      positions[k * 3] = (ir - 1) * cell;
      positions[k * 3 + 1] = isSkirt ? h - skirt : h;
      positions[k * 3 + 2] = (jr - 1) * cell;
      normals[k * 3] = nx;
      normals[k * 3 + 1] = ny;
      normals[k * 3 + 2] = nz;

      const wx = Math.round((x0 + (ir - 1) * cell) / 5);
      const wz = Math.round((z0 + (jr - 1) * cell) / 5);
      const jitter = (hash2(wx, wz, seed) - 0.5) * 0.12;
      terrainColor(color, h, ny, cliffs[kr], vegs[kr], jitter, regions[kr]);
      colors[k * 3] = color.r;
      colors[k * 3 + 1] = color.g;
      colors[k * 3 + 2] = color.b;
    }
  }
  yield;

  const quads = (side - 1) * (side - 1);
  const indices = new Uint16Array(quads * 6);
  let p = 0;
  for (let j = 0; j < side - 1; j++) {
    for (let i = 0; i < side - 1; i++) {
      const a = j * side + i;
      const b = (j + 1) * side + i;
      const c = a + 1;
      const d = b + 1;
      indices[p++] = a;
      indices[p++] = b;
      indices[p++] = c;
      indices[p++] = c;
      indices[p++] = b;
      indices[p++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  return { geometry, minHeight: minH, maxHeight: maxH };
}
