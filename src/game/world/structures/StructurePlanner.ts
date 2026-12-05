import { deriveSeed, mulberry32, rangeOf } from '../rng';
import { TerrainField } from '../TerrainField';
import { Clearing, TerrainPad, WorldLayout } from '../types';
import { Berth, BoxPrim, LightCharacter, LighthousePlan, NavMark, NavMarkKind, RubbleStone, StructurePlan, WarmLight } from './types';

/**
 * Adım 2b: yapı planlayıcısı. Dünya düzeninin POI'lerinden deterministik olarak marina
 * (rıhtım, iskeleler, dalgakıran, köy), deniz feneri, ikmal iskelesi ve IALA A seyir
 * işaretlerini planlar. Saf veri üretir; geometri `StructureMeshes`, ışıklar `NavLights`,
 * yüzen şamandıralar `BuoySystem` tarafından oluşturulur.
 *
 * Açı sözleşmesi: düzen açıları atan2(dz, dx); pusula kerterizi atan2(dx, dz) (0 = +z kuzey, 90 = +x doğu).
 */

const WHITE: [number, number, number] = [1.0, 0.95, 0.85];
const RED: [number, number, number] = [1.0, 0.16, 0.1];
const GREEN: [number, number, number] = [0.18, 1.0, 0.4];

const quick = (n: number, start = 0): Array<[number, number]> =>
  Array.from({ length: n }, (_, i) => [start + i, start + i + 0.35] as [number, number]);

export const LIGHTS = {
  cardinal_n: { code: 'Q W', period: 1, on: quick(1), color: WHITE },
  cardinal_e: { code: 'Q(3) W 10s', period: 10, on: quick(3), color: WHITE },
  cardinal_s: { code: 'Q(6)+LFl W 15s', period: 15, on: [...quick(6), [6.5, 8.5]], color: WHITE },
  cardinal_w: { code: 'Q(9) W 15s', period: 15, on: quick(9), color: WHITE },
  port: { code: 'Fl R 4s', period: 4, on: [[0, 0.6]], color: RED },
  starboard: { code: 'Fl G 4s', period: 4, on: [[0, 0.6]], color: GREEN },
  safe_water: { code: 'LFl W 10s', period: 10, on: [[0, 2]], color: WHITE },
  breakwater_green: { code: 'Fl G 5s', period: 5, on: [[0, 0.8]], color: GREEN },
  breakwater_red: { code: 'Fl R 5s', period: 5, on: [[0, 0.8]], color: RED },
  pier: { code: 'Fl G 3s', period: 3, on: [[0, 0.6]], color: GREEN },
  lighthouse: { code: 'Fl(2) W 10s', period: 10, on: [[0, 0.4], [1.5, 1.9]], color: WHITE },
} satisfies Record<string, LightCharacter>;

const CONCRETE: [number, number, number] = [0.72, 0.7, 0.66];
const CONCRETE_DARK: [number, number, number] = [0.52, 0.5, 0.47];
const WOOD: [number, number, number] = [0.55, 0.42, 0.3];
const PILE: [number, number, number] = [0.33, 0.27, 0.2];
const IRON: [number, number, number] = [0.18, 0.18, 0.2];
const WALL_WHITE: [number, number, number] = [0.94, 0.92, 0.87];
const WALL_CREAM: [number, number, number] = [0.9, 0.82, 0.66];
const WALL_OCHRE: [number, number, number] = [0.86, 0.7, 0.5];
const TERRACOTTA: [number, number, number] = [0.72, 0.36, 0.24];
const SHUTTER: [number, number, number] = [0.17, 0.33, 0.55];
const WINDOW_DARK: [number, number, number] = [0.12, 0.13, 0.15];

const dir = (a: number) => ({ x: Math.cos(a), z: Math.sin(a) });
/** Düzen açısını (atan2(dz,dx)) three.js rotation.y'ye çevir: yerel +x bu yöne bakar. */
const yawFor = (a: number) => -a;
const bearingOf = (dx: number, dz: number) => ((Math.atan2(dx, dz) * 180) / Math.PI + 360) % 360;

function makePad(
  x: number,
  z: number,
  axisAngle: number,
  halfL: number,
  halfW: number,
  height: number,
  falloff: number
): TerrainPad {
  const r = Math.hypot(halfL, halfW) + falloff;
  return {
    x,
    z,
    cosA: Math.cos(axisAngle),
    sinA: Math.sin(axisAngle),
    halfL,
    halfW,
    height,
    falloff,
    minX: x - r,
    maxX: x + r,
    minZ: z - r,
    maxZ: z + r,
  };
}

/** (x,z)'den verilen açıda yürüyüp araziye (h > eşik) ulaşılan ilk noktayı bulur. */
function marchToShore(field: TerrainField, x: number, z: number, angle: number, maxDist: number, threshold = 0.4) {
  const d = dir(angle);
  for (let s = 0; s <= maxDist; s += 2) {
    if (field.height(x + d.x * s, z + d.z * s) > threshold) return { x: x + d.x * s, z: z + d.z * s, dist: s };
  }
  return null;
}

export function planStructures(layout: WorldLayout, field: TerrainField, seed: number): StructurePlan {
  const rng = mulberry32(deriveSeed(seed, 200));
  const pads: TerrainPad[] = [];
  const clearings: Clearing[] = [];
  const prims: BoxPrim[] = [];
  const rubble: RubbleStone[] = [];
  const warmLights: WarmLight[] = [];
  const marks: NavMark[] = [];
  const berths: Berth[] = [];
  let lighthouse: LighthousePlan | null = null;
  let marinaName: string | null = null;

  const box = (p: BoxPrim) => prims.push(p);

  // ───────────────────────── MARİNA ─────────────────────────
  const marinaPoi = layout.pois.find((p) => p.kind === 'marina');
  const harbor = layout.bays.find((b) => b.kind === 'harbor');
  if (marinaPoi && harbor) {
    const f = marinaPoi.facing; // denize doğru
    const inward = f + Math.PI;
    const tan = f + Math.PI / 2;
    const F = dir(f);
    const I = dir(inward);
    const T = dir(tan);
    const S = marchToShore(field, harbor.x, harbor.z, inward, harbor.radius * 1.8);

    if (S) {
      marinaName = marinaPoi.name;
      const L = Math.min(150, Math.max(90, harbor.radius * 0.6));
      const QW = 16;
      const at = (u: number, v: number) => ({ x: S.x + T.x * u + I.x * v, z: S.z + T.z * u + I.z * v });

      // Zemin: önce havuz taraması, sonra rıhtım dolgusu (dolgu taramanın üstüne yazar)
      const basin = at(0, -48);
      pads.push(makePad(basin.x, basin.z, tan, L / 2 + 4, 48, -4.5, 18));
      const fill = at(0, QW / 2 + 2);
      pads.push(makePad(fill.x, fill.z, tan, L / 2 + 3, QW / 2 + 2, 1.45, 5));

      // Rıhtım: önü kıyı çizgisinde düşey duvar, 16 m genişlik, üst +1,6 m
      const q = at(0, QW / 2);
      box({ x: q.x, y: -2.2, z: q.z, sx: L, sy: 7.6, sz: QW, yaw: yawFor(tan), color: CONCRETE });
      const curb = at(0, 0.3);
      box({ x: curb.x, y: 1.72, z: curb.z, sx: L, sy: 0.25, sz: 0.6, yaw: yawFor(tan), color: CONCRETE_DARK });
      for (let u = -L / 2 + 4; u <= L / 2 - 4; u += 8) {
        const b = at(u, 0.9);
        box({ x: b.x, y: 1.95, z: b.z, sx: 0.4, sy: 0.7, sz: 0.4, yaw: 0, color: IRON, shape: 'cylinder', taper: 0.8 });
      }
      // Rıhtım lambaları
      for (let u = -L / 2 + 6; u <= L / 2 - 6; u += 18) {
        const p = at(u, QW - 1.5);
        box({ x: p.x, y: 3.85, z: p.z, sx: 0.18, sy: 4.5, sz: 0.18, yaw: 0, color: IRON, shape: 'cylinder', taper: 0.7 });
        warmLights.push({ x: p.x, y: 6.2, z: p.z });
      }

      // İskeleler (ahşap, kazıklı) + bağlama yerleri
      const pierCount = L >= 130 ? 4 : 3;
      let maxPierLen = 0;
      for (let i = 0; i < pierCount; i++) {
        const u = ((i + 0.5) / pierCount - 0.5) * L * 0.86;
        const len = rangeOf(rng, 58, 74);
        maxPierLen = Math.max(maxPierLen, len);
        const mid = at(u, -len / 2);
        box({ x: mid.x, y: 1.05, z: mid.z, sx: len, sy: 0.35, sz: 3, yaw: yawFor(f), color: WOOD });
        for (let d = 3; d <= len; d += 6) {
          for (const side of [-1.35, 1.35]) {
            const p = at(u + side, -d);
            box({ x: p.x, y: -2.4, z: p.z, sx: 0.36, sy: 7, sz: 0.36, yaw: 0, color: PILE, shape: 'cylinder', taper: 1 });
          }
        }
        for (let d = 12, k = 0; d <= len - 6; d += 13, k++) {
          for (const side of [-1, 1]) {
            const p = at(u + side * 4.7, -d);
            berths.push({
              id: `marina_p${i}_${side > 0 ? 'r' : 'l'}${k}`,
              site: 'marina',
              x: p.x,
              z: p.z,
              headingDeg: bearingOf(I.x, I.z), // baş rıhtıma dönük
            });
          }
        }
        if (i === pierCount - 1) {
          const end = at(u, -len + 0.8);
          box({ x: end.x, y: 2.6, z: end.z, sx: 0.5, sy: 3, sz: 0.5, yaw: 0, color: [0.2, 0.6, 0.3], shape: 'cylinder', taper: 0.8 });
          marks.push({
            id: 'marina_pier_light',
            kind: 'pier_light',
            name: `${marinaName} iskele feneri`,
            x: end.x,
            z: end.z,
            floating: false,
            lightHeight: 4.3,
            light: LIGHTS.pier,
          });
        }
      }

      // Liman ofisi + bayrak direği
      const office = at(0, QW + 13);
      const officeBase = field.height(office.x, office.z);
      if (officeBase > 0.5 && officeBase < 40) {
        const top = officeBase + 7;
        const base = Math.min(officeBase, 1.4) - 1;
        box({ x: office.x, y: (top + base) / 2, z: office.z, sx: 14, sy: top - base, sz: 9, yaw: yawFor(tan), color: WALL_WHITE });
        box({ x: office.x, y: top + 0.25, z: office.z, sx: 14.4, sy: 0.5, sz: 9.4, yaw: yawFor(tan), color: WALL_WHITE });
        for (const u of [-4.5, -1.5, 1.5, 4.5]) {
          for (const lvl of [1.8, 4.9]) {
            const w = at(u, QW + 13 - 4.55);
            box({ x: w.x, y: officeBase + lvl, z: w.z, sx: 1.3, sy: 1.4, sz: 0.12, yaw: yawFor(tan), color: SHUTTER });
          }
        }
        const pole = at(6.5, QW + 7);
        box({ x: pole.x, y: officeBase + 5, z: pole.z, sx: 0.14, sy: 10, sz: 0.14, yaw: 0, color: [0.85, 0.85, 0.85], shape: 'cylinder', taper: 0.6 });
        const flag = at(7.6, QW + 7);
        box({ x: flag.x, y: officeBase + 9.2, z: flag.z, sx: 2.2, sy: 1.4, sz: 0.05, yaw: yawFor(tan), color: [0.82, 0.1, 0.12] });
      }

      // Köy: sıralı beyaz Ege evleri, yamaçta
      const placed: Array<{ x: number; z: number; r: number }> = [{ x: office.x, z: office.z, r: 9.5 }];
      let houses = 0;
      for (let v = 32; v <= 175 && houses < 42; v += 12.5) {
        for (let u = -L / 2 - 30; u <= L / 2 + 30 && houses < 42; u += 12.5) {
          if (rng() < 0.22) continue;
          const w = rangeOf(rng, 7, 11);
          const d = rangeOf(rng, 6, 9);
          const pu = u + rangeOf(rng, -2.5, 2.5);
          const pv = v + rangeOf(rng, -2.5, 2.5);
          const c = at(pu, pv);
          const r = Math.hypot(w, d) / 2 + 0.8;
          if (placed.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < p.r + r)) continue;
          let hmin = Infinity;
          let hmax = -Infinity;
          for (const [du, dv] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, 0]]) {
            const p = at(pu + du, pv + dv);
            const h = field.height(p.x, p.z);
            hmin = Math.min(hmin, h);
            hmax = Math.max(hmax, h);
          }
          if (hmin < 1.2 || hmax > 75 || hmax - hmin > 4.5) continue;
          placed.push({ x: c.x, z: c.z, r });
          houses++;
          const storeys = rng() < 0.45 ? 2 : 1;
          const base = hmin - 1.2;
          const top = hmax + storeys * 3.1;
          const pick = rng();
          const wall = pick < 0.68 ? WALL_WHITE : pick < 0.86 ? WALL_CREAM : WALL_OCHRE;
          box({ x: c.x, y: (base + top) / 2, z: c.z, sx: w, sy: top - base, sz: d, yaw: yawFor(tan), color: wall });
          if (rng() < 0.62) {
            box({ x: c.x, y: top + 0.2, z: c.z, sx: w + 0.3, sy: 0.4, sz: d + 0.3, yaw: yawFor(tan), color: wall });
          } else {
            box({ x: c.x, y: top + 1.2, z: c.z, sx: w + 0.8, sy: 2.4, sz: d + 0.8, yaw: yawFor(tan), color: TERRACOTTA, shape: 'roof' });
          }
          // Denize bakan cephede pencereler/kapı (mavi panjur)
          for (let s = 0; s < storeys; s++) {
            for (const ou of storeys === 1 && s === 0 ? [-w / 4, w / 4] : [-w / 4, w / 4]) {
              const p = at(pu + ou, pv - d / 2 - 0.06);
              box({ x: p.x, y: hmax + 1.7 + s * 3.1, z: p.z, sx: 1.1, sy: 1.3, sz: 0.12, yaw: yawFor(tan), color: rng() < 0.7 ? SHUTTER : WINDOW_DARK });
            }
          }
          const door = at(pu, pv - d / 2 - 0.06);
          box({ x: door.x, y: hmax + 1.05, z: door.z, sx: 1.0, sy: 2.1, sz: 0.12, yaw: yawFor(tan), color: SHUTTER });
          if (rng() < 0.65) warmLights.push({ x: door.x + I.x * -0.4, y: hmax + 2.5, z: door.z + I.z * -0.4 });
        }
      }
      const vc = at(0, 80);
      clearings.push({ x: vc.x, z: vc.z, r: L / 2 + 85 });

      // Dalgakıran: rıhtım merkezli, iskeleleri saran ~125°'lik kavisli taş mendirek.
      // Bir uçtan kıyıya bağlanır; giriş denize çaprazlama bakar.
      const Rb = maxPierLen + 42;
      const side = rng() < 0.5 ? 1 : -1;
      const aStart = f + side * (Math.PI / 2);
      const sweep = (125 * Math.PI) / 180;
      const arcLen = sweep * Rb;
      let tipX = S.x;
      let tipZ = S.z;
      for (let s2 = 0; s2 <= arcLen; s2 += 3.6) {
        const a = aStart - side * (s2 / Rb);
        const rad = dir(a);
        const cx = S.x + rad.x * Rb;
        const cz = S.z + rad.z * Rb;
        tipX = cx;
        tipZ = cz;
        if (field.height(cx, cz) > 1.2) continue; // kıyıya bağlanan kök karada
        for (const off of [-6.5, -3.2, 0, 3.2, 6.5]) {
          const jr = rng();
          rubble.push({
            x: S.x + rad.x * (Rb + off),
            z: S.z + rad.z * (Rb + off),
            y: 2.0 - Math.abs(off) * 0.78 + (jr - 0.5) * 0.6,
            scale: 2.0 + rng() * 1.5,
            yaw: rng() * Math.PI * 2,
          });
        }
      }
      for (let s2 = 0; s2 < arcLen - 6; s2 += 7) {
        const a = aStart - side * ((s2 + 3.5) / Rb);
        const rad = dir(a);
        const cx = S.x + rad.x * (Rb - 1.6);
        const cz = S.z + rad.z * (Rb - 1.6);
        if (field.height(cx, cz) > 2.5) continue;
        box({ x: cx, y: 1.7, z: cz, sx: 7.4, sy: 3.4, sz: 2.4, yaw: yawFor(a + Math.PI / 2), color: CONCRETE });
      }
      const rootDir = dir(aStart);
      clearings.push({ x: S.x + rootDir.x * Rb, z: S.z + rootDir.z * Rb, r: 30 });

      // IALA A: limana girerken sancak (sağ) = yeşil, iskele (sol) = kırmızı
      const enterX = -F.x;
      const enterZ = -F.z;
      const rightX = -enterZ;
      const rightZ = enterX;
      const mouthX = S.x + F.x * Rb;
      const mouthZ = S.z + F.z * Rb;
      const tipStarboard = (tipX - mouthX) * rightX + (tipZ - mouthZ) * rightZ > 0;
      box({ x: tipX, y: 4.2, z: tipZ, sx: 2, sy: 4.4, sz: 2, yaw: 0, color: tipStarboard ? [0.15, 0.55, 0.28] : [0.75, 0.14, 0.1], shape: 'cylinder', taper: 0.75 });
      box({ x: tipX, y: 1.9, z: tipZ, sx: 2.4, sy: 0.6, sz: 2.4, yaw: 0, color: [0.95, 0.95, 0.95], shape: 'cylinder', taper: 1 });
      marks.push({
        id: 'marina_breakwater_light',
        kind: 'breakwater_light',
        name: `${marinaName} mendirek feneri`,
        x: tipX,
        z: tipZ,
        floating: false,
        lightHeight: 6.8,
        light: tipStarboard ? LIGHTS.breakwater_green : LIGHTS.breakwater_red,
      });

      // Girişin karşı yakasında, doğal derin suda (≤ −3,5 m) karşıt renkli yanal şamandıra
      const lateralKind: NavMarkKind = tipStarboard ? 'port' : 'starboard';
      for (let k = 0; k < 40; k++) {
        const a = f - side * (((45 + (k % 5) * 5) * Math.PI) / 180);
        const r = Rb + 10 + Math.floor(k / 5) * 12;
        const p = dir(a);
        const x = S.x + p.x * r;
        const z = S.z + p.z * r;
        if (field.height(x, z) > -3.5) continue;
        marks.push({
          id: 'marina_entrance_lateral',
          kind: lateralKind,
          name: `${marinaName} giriş`,
          x,
          z,
          floating: true,
          lightHeight: 3.2,
          light: lateralKind === 'port' ? LIGHTS.port : LIGHTS.starboard,
        });
        break;
      }

      // Yaklaşma: güvenli su şamandırası — giriş tarafına hafif açıyla, açık denizde (≥10 m derinlik)
      for (let k = 0; k < 40; k++) {
        const a = f - side * (((25 - (k % 4) * 8) * Math.PI) / 180);
        const d = Rb + 300 + Math.floor(k / 4) * 80;
        const p = dir(a);
        const x = S.x + p.x * d;
        const z = S.z + p.z * d;
        if (field.height(x, z) > -10) continue;
        marks.push({
          id: 'marina_approach',
          kind: 'safe_water',
          name: `${marinaName} yaklaşma`,
          x,
          z,
          floating: true,
          lightHeight: 3.4,
          light: LIGHTS.safe_water,
        });
        break;
      }
    }
  }

  // ───────────────────────── DENİZ FENERİ ─────────────────────────
  const lhPoi = layout.pois.find((p) => p.kind === 'lighthouse');
  if (lhPoi) {
    const hb = field.height(lhPoi.x, lhPoi.z);
    if (hb > 1) {
      const baseY = hb + 0.2;
      pads.push(makePad(lhPoi.x, lhPoi.z, lhPoi.facing, 11, 11, baseY, 10));
      clearings.push({ x: lhPoi.x, z: lhPoi.z, r: 28 });
      const I = dir(lhPoi.facing + Math.PI);
      const hx = lhPoi.x + I.x * 9.5;
      const hz = lhPoi.z + I.z * 9.5;
      // Bekçi evi
      box({ x: hx, y: baseY + 1.6, z: hz, sx: 9, sy: 5.2, sz: 6.5, yaw: yawFor(lhPoi.facing), color: WALL_WHITE });
      box({ x: hx, y: baseY + 4.4, z: hz, sx: 9.8, sy: 0.6, sz: 7.3, yaw: yawFor(lhPoi.facing), color: [0.45, 0.47, 0.5] });
      // Kule, galeri, kubbe (fener odası camı ayrı, ışıklı malzemeyle)
      box({ x: lhPoi.x, y: baseY + 8.5, z: lhPoi.z, sx: 5.2, sy: 17, sz: 5.2, yaw: 0, color: [0.95, 0.95, 0.93], shape: 'cylinder', taper: 0.72 });
      box({ x: lhPoi.x, y: baseY + 1.2, z: lhPoi.z, sx: 5.4, sy: 2.4, sz: 5.4, yaw: 0, color: [0.62, 0.6, 0.56], shape: 'cylinder', taper: 0.98 });
      box({ x: lhPoi.x, y: baseY + 17.2, z: lhPoi.z, sx: 5.0, sy: 0.4, sz: 5.0, yaw: 0, color: IRON, shape: 'cylinder', taper: 1 });
      box({ x: lhPoi.x, y: baseY + 20.3, z: lhPoi.z, sx: 3.4, sy: 1.4, sz: 3.4, yaw: 0, color: [0.42, 0.07, 0.05], shape: 'cone' });
      lighthouse = {
        name: lhPoi.name,
        x: lhPoi.x,
        z: lhPoi.z,
        baseY,
        lanternY: baseY + 18.5,
        rotationPeriod: 10,
        beamSeparationRad: (54 * Math.PI) / 180,
        rangeM: 18 * 1852,
      };
      marks.push({
        id: 'lighthouse',
        kind: 'lighthouse',
        name: lhPoi.name,
        x: lhPoi.x,
        z: lhPoi.z,
        floating: false,
        lightHeight: baseY + 18.5,
        light: LIGHTS.lighthouse,
      });
    }
  }

  // ───────────────────────── İKMAL İSKELESİ ─────────────────────────
  const supply = layout.pois.find((p) => p.kind === 'supply_landing');
  if (supply) {
    const f = supply.facing;
    const F = dir(f);
    const I = dir(f + Math.PI);
    const T = dir(f + Math.PI / 2);
    const S2 = marchToShore(field, supply.x, supply.z, f + Math.PI, 220);
    if (S2) {
      const len = 40;
      pads.push(makePad(S2.x + F.x * 26, S2.z + F.z * 26, f, 16, 14, -3.2, 10));
      const mid = { x: S2.x + F.x * (len / 2 - 6), z: S2.z + F.z * (len / 2 - 6) };
      box({ x: mid.x, y: 1.0, z: mid.z, sx: len, sy: 0.32, sz: 2.6, yaw: yawFor(f), color: WOOD });
      for (let d = -4; d <= len - 6; d += 5) {
        for (const side of [-1.15, 1.15]) {
          box({
            x: S2.x + F.x * d + T.x * side,
            y: -2.4,
            z: S2.z + F.z * d + T.z * side,
            sx: 0.32,
            sy: 7,
            sz: 0.32,
            yaw: 0,
            color: PILE,
            shape: 'cylinder',
            taper: 1,
          });
        }
      }
      const endX = S2.x + F.x * (len - 6.5);
      const endZ = S2.z + F.z * (len - 6.5);
      box({ x: endX, y: 2.4, z: endZ, sx: 0.45, sy: 2.8, sz: 0.45, yaw: 0, color: [0.2, 0.6, 0.3], shape: 'cylinder', taper: 0.8 });
      marks.push({
        id: 'supply_pier_light',
        kind: 'pier_light',
        name: supply.name,
        x: endX,
        z: endZ,
        floating: false,
        lightHeight: 4.0,
        light: LIGHTS.pier,
      });
      berths.push({
        id: 'supply_0',
        site: 'supply',
        x: endX - F.x * 6 + T.x * 4.3,
        z: endZ - F.z * 6 + T.z * 4.3,
        headingDeg: bearingOf(I.x, I.z),
      });
      // Depo kulübesi + sandıklar (ikmal teslim noktası)
      const sx = S2.x + I.x * 11;
      const sz = S2.z + I.z * 11;
      const sh = field.height(sx, sz);
      if (sh > 0.3 && sh < 25) {
        box({ x: sx, y: sh + 1.1, z: sz, sx: 5.5, sy: 4.2, sz: 4.2, yaw: yawFor(f), color: WALL_WHITE });
        box({ x: sx, y: sh + 3.6, z: sz, sx: 6.2, sy: 1.6, sz: 4.9, yaw: yawFor(f), color: TERRACOTTA, shape: 'roof' });
        box({ x: sx + F.x * 2.15, y: sh + 1.0, z: sz + F.z * 2.15, sx: 1.2, sy: 2.0, sz: 0.1, yaw: yawFor(f + Math.PI / 2), color: SHUTTER });
      }
      for (let k = 0; k < 5; k++) {
        const cx = S2.x + I.x * (2 + (k % 3) * 1.3) + T.x * (2.5 + Math.floor(k / 3) * 1.3);
        const cz = S2.z + I.z * (2 + (k % 3) * 1.3) + T.z * (2.5 + Math.floor(k / 3) * 1.3);
        const ch = Math.max(field.height(cx, cz), 1.0);
        box({ x: cx, y: ch + 0.55, z: cz, sx: 1.1, sy: 1.1, sz: 1.1, yaw: yawFor(f) + rng() * 0.3, color: [0.58, 0.43, 0.26] });
      }
      clearings.push({ x: S2.x + I.x * 8, z: S2.z + I.z * 8, r: 30 });
    }
  }

  // ───────────────────────── KARDİNAL İŞARETLER ─────────────────────────
  const main = layout.islands[0];
  const islets = layout.islands
    .filter((i) => i.kind === 'islet')
    .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
    .slice(0, 7);
  const CARD: Array<{ kind: NavMarkKind; bearing: number; dx: number; dz: number; label: string }> = [
    { kind: 'cardinal_n', bearing: 0, dx: 0, dz: 1, label: 'Kuzey' },
    { kind: 'cardinal_e', bearing: 90, dx: 1, dz: 0, label: 'Doğu' },
    { kind: 'cardinal_s', bearing: 180, dx: 0, dz: -1, label: 'Güney' },
    { kind: 'cardinal_w', bearing: 270, dx: -1, dz: 0, label: 'Batı' },
  ];
  for (const islet of islets) {
    const nearMain = Math.hypot(islet.x - main.x, islet.z - main.z) < main.radius * 2.2;
    // Güvenli taraf: kıyı adacıklarında ana adadan uzak, açık denizdekilerde başlangıca doğru
    const sx = nearMain ? islet.x - main.x : -islet.x;
    const sz = nearMain ? islet.z - main.z : -islet.z;
    const b = bearingOf(sx, sz);
    const c = CARD[Math.round(b / 90) % 4];
    let placedMark = false;
    for (let extra = 0; extra < 4 && !placedMark; extra++) {
      const dist = islet.radius * 1.4 + 70 + extra * 40;
      const x = islet.x + c.dx * dist;
      const z = islet.z + c.dz * dist;
      if (field.height(x, z) > -5) continue;
      marks.push({
        id: `card_${islet.id}`,
        kind: c.kind,
        name: `${islet.name} ${c.label} kardinal`,
        x,
        z,
        floating: true,
        lightHeight: 4.2,
        light: LIGHTS[c.kind as 'cardinal_n' | 'cardinal_e' | 'cardinal_s' | 'cardinal_w'],
      });
      placedMark = true;
    }
  }

  return { pads, clearings, prims, rubble, warmLights, marks, berths, lighthouse, marinaName };
}
