import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyHaze, HazeUniforms } from '../hazeMaterial';
import { primGeometry } from './StructureMeshes';
import { BoxPrim, NavMark, NavMarkKind } from './types';

/** Motorun CPU tarafı dalga sorguları (GPU okuması yok). */
export interface OceanQuery {
  getWaterHeight(x: number, z: number): number;
  getWaterNormal(x: number, z: number, time?: number, out?: THREE.Vector3): THREE.Vector3;
}

type Rgb = [number, number, number];
const BLACK: Rgb = [0.07, 0.07, 0.08];
const YELLOW: Rgb = [0.95, 0.76, 0.08];
const RED: Rgb = [0.78, 0.1, 0.08];
const GREEN: Rgb = [0.08, 0.48, 0.24];
const WHITE: Rgb = [0.95, 0.95, 0.93];
const DARK: Rgb = [0.15, 0.15, 0.16];

const P = (shape: BoxPrim['shape'], y: number, sx: number, sy: number, color: Rgb, taper = 1): BoxPrim => ({
  x: 0,
  y,
  z: 0,
  sx,
  sy,
  sz: sx,
  yaw: 0,
  color,
  shape,
  taper,
});

/** Güvenli su işareti: kırmızı-beyaz dikey şeritli silindir (yüz başına renk). */
function stripedPillar(y: number, height: number, radius: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(radius * 0.7, radius, height, 8, 1, false).toNonIndexed();
  geo.translate(0, y, 0);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const red = new THREE.Color().setRGB(RED[0], RED[1], RED[2], THREE.SRGBColorSpace);
  const white = new THREE.Color().setRGB(WHITE[0], WHITE[1], WHITE[2], THREE.SRGBColorSpace);
  for (let t = 0; t < pos.count; t += 3) {
    const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
    const cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
    const seg = Math.floor(((Math.atan2(cz, cx) + Math.PI) / (Math.PI * 2)) * 8);
    const c = seg % 2 === 0 ? red : white;
    for (let k = 0; k < 3; k++) colors.set([c.r, c.g, c.b], (t + k) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.deleteAttribute('uv');
  return geo;
}

/** IALA A şamandıra geometrileri (yerel uzay, y = 0 su hattı). */
function buoyGeometry(kind: NavMarkKind): THREE.BufferGeometry {
  const parts: BoxPrim[] = [];
  const pillar = (lower: Rgb, upper: Rgb, middle?: Rgb) => {
    if (middle) {
      parts.push(P('cylinder', 1.35, 0.85, 0.7, lower, 0.92));
      parts.push(P('cylinder', 2.05, 0.78, 0.7, middle, 0.9));
      parts.push(P('cylinder', 2.75, 0.7, 0.7, upper, 0.88));
    } else {
      parts.push(P('cylinder', 1.6, 0.85, 1.2, lower, 0.9));
      parts.push(P('cylinder', 2.75, 0.76, 1.1, upper, 0.86));
    }
  };
  let floatColor: Rgb = RED;
  const extra: THREE.BufferGeometry[] = [];
  switch (kind) {
    case 'port':
      floatColor = RED;
      pillar(RED, RED);
      parts.push(P('cylinder', 3.65, 0.55, 0.6, RED)); // kutu (can) tepe işareti
      break;
    case 'starboard':
      floatColor = GREEN;
      pillar(GREEN, GREEN);
      parts.push(P('cone', 3.7, 0.7, 0.7, GREEN)); // koni tepe işareti
      break;
    case 'safe_water':
      floatColor = RED;
      extra.push(stripedPillar(2.1, 2.3, 0.45));
      parts.push(P('sphere', 3.7, 0.6, 0.6, RED)); // kırmızı küre
      break;
    case 'cardinal_n':
      floatColor = YELLOW;
      pillar(YELLOW, BLACK);
      parts.push(P('cone', 3.55, 0.6, 0.5, BLACK), P('cone', 4.15, 0.6, 0.5, BLACK));
      break;
    case 'cardinal_s':
      floatColor = BLACK;
      pillar(BLACK, YELLOW);
      parts.push(P('coneDown', 3.55, 0.6, 0.5, BLACK), P('coneDown', 4.15, 0.6, 0.5, BLACK));
      break;
    case 'cardinal_e':
      floatColor = BLACK;
      pillar(BLACK, BLACK, YELLOW);
      parts.push(P('coneDown', 3.55, 0.6, 0.5, BLACK), P('cone', 4.1, 0.6, 0.5, BLACK));
      break;
    case 'cardinal_w':
      floatColor = YELLOW;
      pillar(YELLOW, YELLOW, BLACK);
      parts.push(P('cone', 3.5, 0.6, 0.5, BLACK), P('coneDown', 4.05, 0.6, 0.5, BLACK));
      break;
    default:
      pillar(DARK, DARK);
  }
  parts.push(P('cylinder', 0.0, 2.1, 1.3, floatColor, 0.88)); // yüzer gövde (yarısı su altında)
  parts.push(P('cylinder', 0.7, 2.2, 0.12, DARK, 1)); // usturmaça bandı
  parts.push(P('cylinder', 3.2, 0.24, 0.3, DARK, 1)); // fener yuvası
  const geos = [...parts.map(primGeometry), ...extra];
  const merged = mergeGeometries(geos)!;
  for (const g of geos) g.dispose();
  return merged;
}

interface BuoyState {
  mark: NavMark;
  mesh: THREE.InstancedMesh;
  index: number;
  y: number;
  tilt: THREE.Quaternion;
  yaw: number;
  lightPos: THREE.Vector3;
  initialized: boolean;
}

const _n = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _qTarget = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _q = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3(1, 1, 1);
const _mat = new THREE.Matrix4();

/** Şamandıranın ışık yüksekliği (yerel y). */
export const BUOY_LIGHT_HEIGHT = 3.45;
const DRAFT = 0.35;

/**
 * Dalgayla yüzen seyir şamandıraları: tür başına tek InstancedMesh. Her şamandıra
 * motorun getWaterHeight/getWaterNormal sorgularıyla okyanus yüzeyine senkronlanır
 * (yükseklik + yüzey eğimine göre yatma); uzaktakiler daha seyrek güncellenir.
 */
export class BuoySystem {
  readonly group = new THREE.Group();
  readonly buoys: BuoyState[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly material: THREE.MeshStandardMaterial;
  private frame = 0;

  constructor(marks: NavMark[], haze: HazeUniforms, private readonly ocean: OceanQuery) {
    this.group.name = 'nav-buoys';
    this.material = applyHaze(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 }),
      haze,
      'buoy'
    );
    const byKind = new Map<NavMarkKind, NavMark[]>();
    for (const m of marks) {
      if (!m.floating) continue;
      const list = byKind.get(m.kind) ?? [];
      list.push(m);
      byKind.set(m.kind, list);
    }
    for (const [kind, list] of byKind) {
      const geo = buoyGeometry(kind);
      this.geometries.push(geo);
      const mesh = new THREE.InstancedMesh(geo, this.material, list.length);
      mesh.name = `buoy-${kind}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      this.group.add(mesh);
      list.forEach((mark, index) => {
        let h = 0;
        for (let k = 0; k < mark.id.length; k++) h = (h * 31 + mark.id.charCodeAt(k)) | 0;
        this.buoys.push({
          mark,
          mesh,
          index,
          y: 0,
          tilt: new THREE.Quaternion(),
          yaw: ((h >>> 0) % 628) / 100,
          lightPos: new THREE.Vector3(mark.x, BUOY_LIGHT_HEIGHT, mark.z),
          initialized: false,
        });
      });
    }
  }

  update(dt: number, camera: THREE.Camera): void {
    this.frame++;
    const touched = new Set<THREE.InstancedMesh>();
    for (let i = 0; i < this.buoys.length; i++) {
      const b = this.buoys[i];
      const dist = Math.hypot(b.mark.x - camera.position.x, b.mark.z - camera.position.z);
      // Mesafeye göre güncelleme seviyesi: <2,5 km her kare, <8 km 4 karede bir, ötesi 12 karede bir
      const every = dist < 2500 ? 1 : dist < 8000 ? 4 : 12;
      if (b.initialized && (this.frame + i) % every !== 0) continue;

      const h = this.ocean.getWaterHeight(b.mark.x, b.mark.z);
      this.ocean.getWaterNormal(b.mark.x, b.mark.z, undefined, _n);
      _n.lerp(_up, 0.2).normalize();
      _qTarget.setFromUnitVectors(_up, _n);
      const step = dt * every;
      if (!b.initialized) {
        b.y = h;
        b.tilt.copy(_qTarget);
        b.initialized = true;
      } else {
        b.y += (h - b.y) * (1 - Math.exp(-9 * step));
        b.tilt.slerp(_qTarget, 1 - Math.exp(-5 * step));
      }
      _qYaw.setFromAxisAngle(_up, b.yaw);
      _q.copy(b.tilt).multiply(_qYaw);
      _pos.set(b.mark.x, b.y - DRAFT, b.mark.z);
      _mat.compose(_pos, _q, _scale);
      b.mesh.setMatrixAt(b.index, _mat);
      b.lightPos.set(0, BUOY_LIGHT_HEIGHT, 0).applyMatrix4(_mat);
      touched.add(b.mesh);
    }
    for (const m of touched) m.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    for (const c of this.group.children) (c as THREE.InstancedMesh).dispose();
  }
}
