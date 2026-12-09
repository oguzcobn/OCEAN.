import { expandWorldLayout } from './WorldRegions';
import { TerrainField } from './TerrainField';
import { deriveSeed, mulberry32, rangeOf } from './rng';
import { BayKind, BaySpec, IslandBlob, IslandKind, IslandSpec, PointOfInterest, WorldLayout } from './types';

/**
 * Akdeniz esintili, sınırlı ve deterministik ada bölgesi düzeni.
 * Aynı seed → aynı adalar, koylar ve ilgi noktaları (marina, gizli koy, fener, ikmal adası).
 * Bölge ~±6,5 km; başlangıç noktası (0,0) çevresi adasız tutulur.
 */

const SPAWN_CLEAR_RADIUS = 900;
/** Varsayılan tekne yönü 244° → başlangıç kamerasının baktığı yön (xz düzleminde açı). */
const SPAWN_FORWARD_ANGLE = Math.atan2(
  Math.cos((244 * Math.PI) / 180),
  Math.sin((244 * Math.PI) / 180)
);

const MAIN_NAMES = ['Selinos', 'Avra', 'Kymos', 'Levanta', 'Meltem'];
const SMALL_NAMES = ['Delfa', 'Mirsa', 'Kumru', 'Poyraz', 'Lodos', 'Yakamoz', 'Kalkan', 'Kayra', 'Martı', 'Ilgın'];
const HIDDEN_BAY_NAMES = ['Sessiz Koy', 'Gizli Liman', 'Kuytu Koy', 'Mağara Koyu'];
const COVE_NAMES = ['Kumlu Koy', 'Zeytin Koyu', 'Çam Koyu', 'Mavi Koy', 'İncir Koyu'];

function shuffled<T>(arr: T[], rng: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function makeBlob(x: number, z: number, radius: number, peak: number, stretch: number, angle: number): IslandBlob {
  return { x, z, radius, peak, stretch, cosA: Math.cos(angle), sinA: Math.sin(angle) };
}

function finalizeIsland(
  id: string,
  name: string,
  kind: IslandKind,
  blobs: IslandBlob[],
  cliffBias: number
): IslandSpec {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let peak = 0;
  let cx = 0;
  let cz = 0;
  for (const b of blobs) {
    const pad = b.radius * 1.6 + Math.min(b.radius * 0.28, 280);
    minX = Math.min(minX, b.x - pad);
    maxX = Math.max(maxX, b.x + pad);
    minZ = Math.min(minZ, b.z - pad);
    maxZ = Math.max(maxZ, b.z + pad);
    peak = Math.max(peak, b.peak);
    cx += b.x;
    cz += b.z;
  }
  const main = blobs[0];
  return {
    id,
    name,
    kind,
    x: main.x,
    z: main.z,
    radius: main.radius,
    peak,
    blobs,
    cliffBias,
    minX,
    maxX,
    minZ,
    maxZ,
  };
}

function makeBay(
  id: string,
  kind: BayKind,
  islandId: string,
  x: number,
  z: number,
  radius: number,
  depth: number,
  opts: {
    entranceX?: number;
    entranceZ?: number;
    channelHalfWidth?: number;
    edgeWidth: number;
    beachWidth: number;
    rimLow?: number;
  }
): BaySpec {
  const ex = opts.entranceX ?? x;
  const ez = opts.entranceZ ?? z;
  const pad = radius + opts.beachWidth + 20;
  return {
    id,
    kind,
    islandId,
    x,
    z,
    radius,
    depth,
    entranceX: ex,
    entranceZ: ez,
    channelHalfWidth: opts.channelHalfWidth ?? 0,
    edgeWidth: opts.edgeWidth,
    beachWidth: opts.beachWidth,
    rimLow: opts.rimLow ?? 0.1,
    minX: Math.min(x, ex) - pad,
    maxX: Math.max(x, ex) + pad,
    minZ: Math.min(z, ez) - pad,
    maxZ: Math.max(z, ez) + pad,
  };
}

/** Ada merkezinden verilen açıda dışarı yürüyüp son kara→deniz geçişini bulur. */
function findCoast(
  field: TerrainField,
  island: IslandSpec,
  angle: number
): { x: number; z: number; dist: number } | null {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const maxR = island.radius * 2.3;
  let prevLand = false;
  let crossing = -1;
  for (let r = 0; r <= maxR; r += 8) {
    const land = field.height(island.x + dx * r, island.z + dz * r) > 0;
    if (prevLand && !land) crossing = r - 4;
    prevLand = land;
  }
  if (crossing < 0) return null;
  return { x: island.x + dx * crossing, z: island.z + dz * crossing, dist: crossing };
}

function angleDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

export function generateLegacyWorldLayout(seed: number): WorldLayout {
  const rng = mulberry32(deriveSeed(seed, 1));
  const smallNames = shuffled(SMALL_NAMES, rng);
  const mainName = MAIN_NAMES[Math.floor(rng() * MAIN_NAMES.length)];

  // 1. Ana ada — başlangıç kamerasının görüş alanına, güneş yolunun bir yanına
  const side = rng() < 0.5 ? -1 : 1;
  const mainAngle = SPAWN_FORWARD_ANGLE + side * rangeOf(rng, 0.45, 0.95);
  const mainDist = rangeOf(rng, 2800, 3300);
  const R = rangeOf(rng, 1150, 1420);
  const mainPeak = rangeOf(rng, 300, 430);
  const mx = Math.cos(mainAngle) * mainDist;
  const mz = Math.sin(mainAngle) * mainDist;
  const ridgeAngle = rng() * Math.PI;

  const mainBlobs: IslandBlob[] = [makeBlob(mx, mz, R, mainPeak, rangeOf(rng, 1.15, 1.45), ridgeAngle)];
  const extraBlobs = 3 + Math.floor(rng() * 2);
  for (let i = 0; i < extraBlobs; i++) {
    const along = (i % 2 === 0 ? 1 : -1) * rangeOf(rng, 0.35, 0.75) * R;
    const across = rangeOf(rng, -0.22, 0.22) * R;
    const bx = mx + Math.cos(ridgeAngle) * along - Math.sin(ridgeAngle) * across;
    const bz = mz + Math.sin(ridgeAngle) * along + Math.cos(ridgeAngle) * across;
    mainBlobs.push(
      makeBlob(
        bx,
        bz,
        rangeOf(rng, 0.42, 0.66) * R,
        rangeOf(rng, 0.35, 0.85) * mainPeak,
        rangeOf(rng, 1.0, 1.6),
        rng() * Math.PI
      )
    );
  }
  const islands: IslandSpec[] = [finalizeIsland('main', mainName, 'main', mainBlobs, 0)];

  // 2. Küçük adalar
  const smallCount = 4 + Math.floor(rng() * 2);
  for (let attempt = 0, made = 0; attempt < 300 && made < smallCount; attempt++) {
    const a = rng() * Math.PI * 2;
    const d = rangeOf(rng, 1900, 5600);
    const r = rangeOf(rng, 170, 480);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (d - r * 1.6 < SPAWN_CLEAR_RADIUS) continue;
    const clash = islands.some((o) => Math.hypot(o.x - x, o.z - z) < (r + o.radius) * 1.35 + 250);
    if (clash) continue;

    const peak = rangeOf(rng, 22, 150) * (0.4 + r / 600);
    const blobs = [makeBlob(x, z, r, peak, rangeOf(rng, 1.0, 1.7), rng() * Math.PI)];
    const n = Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const ba = rng() * Math.PI * 2;
      const bd = rangeOf(rng, 0.3, 0.7) * r;
      blobs.push(
        makeBlob(
          x + Math.cos(ba) * bd,
          z + Math.sin(ba) * bd,
          rangeOf(rng, 0.4, 0.7) * r,
          peak * rangeOf(rng, 0.4, 0.9),
          rangeOf(rng, 1.0, 1.5),
          rng() * Math.PI
        )
      );
    }
    islands.push(finalizeIsland(`small_${made}`, smallNames[made], 'small', blobs, rangeOf(rng, -0.3, 0.35)));
    made++;
  }

  const baseField = new TerrainField(seed, islands);
  const main = islands[0];
  // Kıyı aramaları yalnızca ilgili adanın kendi alanında yapılır (komşu adaların kıyısı karışmasın)
  const mainField = new TerrainField(seed, [main]);
  const bays: BaySpec[] = [];
  const pois: PointOfInterest[] = [];

  // 3. Marina koyu — ana adanın başlangıç noktasına bakan kıyısında
  const toOrigin = Math.atan2(-main.z, -main.x);
  let harborCoast = findCoast(mainField, main, toOrigin);
  let harborAngle = toOrigin;
  for (let k = 1; !harborCoast && k < 12; k++) {
    harborAngle = toOrigin + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.2;
    harborCoast = findCoast(mainField, main, harborAngle);
  }
  if (harborCoast) {
    const hr = rangeOf(rng, 220, 260);
    const inward = 0.1 * hr;
    const hx = harborCoast.x - Math.cos(harborAngle) * inward;
    const hz = harborCoast.z - Math.sin(harborAngle) * inward;
    bays.push(makeBay('bay_harbor', 'harbor', main.id, hx, hz, hr, 8, { edgeWidth: 70, beachWidth: 130 }));
    pois.push({
      id: 'marina',
      kind: 'marina',
      name: `${main.name} Marina`,
      x: hx,
      z: hz,
      facing: harborAngle,
      islandId: main.id,
    });
  }

  // 4. Gizli koy — marinanın karşı tarafında, dar kanallı, yarlarla çevrili iç havuz
  const hiddenPref = harborAngle + Math.PI + rangeOf(rng, -0.5, 0.5);
  const hiddenName = HIDDEN_BAY_NAMES[Math.floor(rng() * HIDDEN_BAY_NAMES.length)];
  let hiddenAngle = hiddenPref;
  for (let k = 0; k < 24; k++) {
    const a = hiddenPref + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.16;
    const coast = findCoast(mainField, main, a);
    if (!coast) continue;
    const pr = rangeOf(rng, 125, 165);
    const channelLen = rangeOf(rng, 90, 150);
    const inX = -Math.cos(a);
    const inZ = -Math.sin(a);
    const px = coast.x + inX * (pr + channelLen);
    const pz = coast.z + inZ * (pr + channelLen);
    // Havuzun etrafı kara olmalı (koy dışarıdan görünmesin)
    const poolBase = baseField.height(px, pz);
    if (poolBase < 18 || poolBase > 160) continue;
    let enclosed = 0;
    for (let s = 0; s < 16; s++) {
      const sa = (s / 16) * Math.PI * 2;
      if (baseField.height(px + Math.cos(sa) * (pr + 45), pz + Math.sin(sa) * (pr + 45)) > 20) enclosed++;
    }
    if (enclosed < 13) continue;
    hiddenAngle = a;
    bays.push(
      makeBay('bay_hidden', 'hidden', main.id, px, pz, pr, 7, {
        entranceX: coast.x - inX * 50,
        entranceZ: coast.z - inZ * 50,
        channelHalfWidth: rangeOf(rng, 22, 30),
        edgeWidth: 24,
        beachWidth: 220,
        rimLow: 0.35,
      })
    );
    pois.push({
      id: 'hidden_bay',
      kind: 'hidden_bay',
      name: hiddenName,
      x: px,
      z: pz,
      facing: a,
      islandId: main.id,
    });
    break;
  }

  // 5. Kumlu koylar (cove)
  const coveNames = shuffled(COVE_NAMES, rng);
  let coves = 0;
  for (let k = 0; k < 20 && coves < 2; k++) {
    const a = rng() * Math.PI * 2;
    if (angleDiff(a, harborAngle) < 1.0 || angleDiff(a, hiddenAngle) < 0.9) continue;
    if (bays.some((b) => b.kind === 'cove' && angleDiff(Math.atan2(b.z - main.z, b.x - main.x), a) < 0.9)) continue;
    const coast = findCoast(mainField, main, a);
    if (!coast) continue;
    const cr = rangeOf(rng, 150, 220);
    const cx = coast.x - Math.cos(a) * 0.15 * cr;
    const cz = coast.z - Math.sin(a) * 0.15 * cr;
    bays.push(makeBay(`bay_cove_${coves}`, 'cove', main.id, cx, cz, cr, 6, { edgeWidth: 60, beachWidth: 110 }));
    pois.push({ id: `cove_${coves}`, kind: 'cove', name: coveNames[coves], x: cx, z: cz, facing: a, islandId: main.id });
    coves++;
  }

  // 6. İkmal adası — marinaya ~2,6 km uzaklıktaki küçük ada, marinaya bakan kumsal iniş noktası
  const marina = pois.find((p) => p.kind === 'marina');
  const smalls = islands.filter((i) => i.kind === 'small');
  if (marina && smalls.length > 0) {
    let supply = smalls[0];
    let bestScore = Infinity;
    for (const s of smalls) {
      const score = Math.abs(Math.hypot(s.x - marina.x, s.z - marina.z) - 2600);
      if (score < bestScore) {
        bestScore = score;
        supply = s;
      }
    }
    const a = Math.atan2(marina.z - supply.z, marina.x - supply.x);
    const coast = findCoast(new TerrainField(seed, [supply]), supply, a);
    if (coast) {
      const lr = rangeOf(rng, 85, 115);
      const lx = coast.x - Math.cos(a) * 0.1 * lr;
      const lz = coast.z - Math.sin(a) * 0.1 * lr;
      bays.push(makeBay('bay_supply', 'cove', supply.id, lx, lz, lr, 5, { edgeWidth: 45, beachWidth: 80 }));
      pois.push({
        id: 'supply_landing',
        kind: 'supply_landing',
        name: `${supply.name} İskelesi`,
        x: lx,
        z: lz,
        facing: a,
        islandId: supply.id,
      });
    }
  }

  // 7. Kayalık adacıklar — yarısı ana adanın kıyısı açığında
  const isletCount = 8 + Math.floor(rng() * 3);
  for (let attempt = 0, made = 0; attempt < 200 && made < isletCount; attempt++) {
    let x: number;
    let z: number;
    if (made < isletCount / 2) {
      const a = rng() * Math.PI * 2;
      if (angleDiff(a, harborAngle) < 0.5 || angleDiff(a, hiddenAngle) < 0.4) continue;
      const coast = findCoast(mainField, main, a);
      if (!coast) continue;
      const off = rangeOf(rng, 90, 280);
      x = coast.x + Math.cos(a) * off;
      z = coast.z + Math.sin(a) * off;
    } else {
      const a = rng() * Math.PI * 2;
      const d = rangeOf(rng, 1500, 6000);
      x = Math.cos(a) * d;
      z = Math.sin(a) * d;
    }
    const r = rangeOf(rng, 22, 65);
    if (Math.hypot(x, z) - r * 2 < SPAWN_CLEAR_RADIUS) continue;
    if (baseField.height(x, z) > -4) continue;
    if (bays.some((b) => Math.hypot(b.x - x, b.z - z) < b.radius + 160)) continue;
    const blobs = [makeBlob(x, z, r, rangeOf(rng, 5, 22), rangeOf(rng, 1.0, 1.8), rng() * Math.PI)];
    islands.push(finalizeIsland(`islet_${made}`, `Kaya ${made + 1}`, 'islet', blobs, 0.45));
    made++;
  }

  const field = new TerrainField(seed, islands, bays);

  // 8. Deniz feneri — ana adanın en uç burnu (merkezden en uzak kıyı noktası)
  const mainFinal = new TerrainField(seed, [main], bays.filter((b) => b.islandId === main.id));
  let cape: { x: number; z: number; a: number; dist: number } | null = null;
  for (let s = 0; s < 72; s++) {
    const a = (s / 72) * Math.PI * 2;
    if (angleDiff(a, harborAngle) < 0.6 || angleDiff(a, hiddenAngle) < 0.5) continue;
    const c = findCoast(mainFinal, main, a);
    if (c && (!cape || c.dist > cape.dist)) cape = { x: c.x, z: c.z, a, dist: c.dist };
  }
  if (cape) {
    let lx = cape.x;
    let lz = cape.z;
    for (let inward = 30; inward <= 160; inward += 10) {
      lx = cape.x - Math.cos(cape.a) * inward;
      lz = cape.z - Math.sin(cape.a) * inward;
      if (field.height(lx, lz) > 4) break;
    }
    pois.push({ id: 'lighthouse', kind: 'lighthouse', name: `${main.name} Feneri`, x: lx, z: lz, facing: cape.a, islandId: main.id });
  }

  // 9. Ada POI'leri
  for (const island of islands) {
    if (island.kind === 'islet') continue;
    pois.push({ id: `island_${island.id}`, kind: 'island', name: island.name, x: island.x, z: island.z, facing: 0, islandId: island.id });
  }

  let minX = -SPAWN_CLEAR_RADIUS;
  let maxX = SPAWN_CLEAR_RADIUS;
  let minZ = -SPAWN_CLEAR_RADIUS;
  let maxZ = SPAWN_CLEAR_RADIUS;
  for (const i of islands) {
    minX = Math.min(minX, i.minX);
    maxX = Math.max(maxX, i.maxX);
    minZ = Math.min(minZ, i.minZ);
    maxZ = Math.max(maxZ, i.maxZ);
  }

  return { seed, islands, bays, pois, spawnClearRadius: SPAWN_CLEAR_RADIUS, minX, maxX, minZ, maxZ };
}

/** Stage 05: preserve every legacy coordinate, then add independent regions. */
export function generateWorldLayout(seed: number): WorldLayout {
  return expandWorldLayout(generateLegacyWorldLayout(seed));
}
