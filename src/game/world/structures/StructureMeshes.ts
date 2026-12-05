import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BoxPrim } from './types';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function unitGeometry(prim: BoxPrim): THREE.BufferGeometry {
  switch (prim.shape) {
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5 * (prim.taper ?? 1), 0.5, 1, 12, 1);
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, 12, 1);
    case 'coneDown':
      return new THREE.ConeGeometry(0.5, 1, 12, 1).rotateX(Math.PI);
    case 'sphere':
      return new THREE.SphereGeometry(0.5, 12, 8);
    case 'roof':
      // Dört eğimli kırma çatı: kenarları kutu yüzlerine hizalı piramit
      return new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4);
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

export function paint(geo: THREE.BufferGeometry, rgb: [number, number, number]): THREE.BufferGeometry {
  const c = new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
  const count = geo.getAttribute('position').count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  return geo;
}

/**
 * Yapı primitiflerini ~600 m'lik kümelere ayırıp her kümeyi tek (köşe renkli) geometride
 * birleştirir → küme başına tek draw call, kümeler ayrı ayrı frustum-cull edilir.
 */
/** Tek primitifin dünya (veya yerel) uzayına dönüştürülmüş, köşe renkli geometrisi. */
export function primGeometry(prim: BoxPrim): THREE.BufferGeometry {
  const geo = paint(unitGeometry(prim).toNonIndexed(), prim.color);
  _q.setFromAxisAngle(_up, prim.yaw);
  _p.set(prim.x, prim.y, prim.z);
  _s.set(prim.sx, prim.sy, prim.sz);
  _m.compose(_p, _q, _s);
  return geo.applyMatrix4(_m);
}

export function buildPrimMeshes(prims: BoxPrim[], material: THREE.Material): THREE.Mesh[] {
  const buckets = new Map<string, THREE.BufferGeometry[]>();
  for (const prim of prims) {
    const geo = primGeometry(prim);
    const key = `${Math.floor(prim.x / 600)},${Math.floor(prim.z / 600)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(geo);
  }
  const meshes: THREE.Mesh[] = [];
  for (const [key, list] of buckets) {
    const merged = mergeGeometries(list);
    for (const g of list) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `structures-${key}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    meshes.push(mesh);
  }
  return meshes;
}
