/**
 * Dünya üreteci için tarayıcısız doğrulama: determinizm, ilgi noktaları,
 * başlangıç alanının boş olması ve yükseklik örnekleme maliyeti.
 * Kullanım: npx tsx scripts/world-check.ts [seed...]
 */
import { TerrainField } from '../src/game/world/TerrainField';
import { generateWorldLayout } from '../src/game/world/WorldLayout';

const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n));
if (seeds.length === 0) seeds.push(1, 42, 123456, 987654321, 2026);

let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.log(`  ✗ ${msg}`);
};

for (const seed of seeds) {
  const a = generateWorldLayout(seed);
  const b = generateWorldLayout(seed);
  console.log(`seed ${seed}: ${a.islands.length} ada, ${a.bays.length} koy, ${a.pois.length} POI`);

  if (JSON.stringify(a) !== JSON.stringify(b)) fail('aynı seed farklı düzen üretti');

  const field = new TerrainField(seed, a.islands, a.bays);
  const field2 = new TerrainField(seed, b.islands, b.bays);
  for (let i = 0; i < 200; i++) {
    const x = Math.sin(i * 12.9898) * 6000;
    const z = Math.cos(i * 78.233) * 6000;
    if (field.height(x, z) !== field2.height(x, z)) {
      fail('yükseklik alanı deterministik değil');
      break;
    }
  }

  for (const kind of ['marina', 'hidden_bay', 'lighthouse', 'supply_landing'] as const) {
    const p = a.pois.find((q) => q.kind === kind);
    if (!p) {
      fail(`${kind} POI yok`);
      continue;
    }
    const h = field.height(p.x, p.z);
    const dist = Math.hypot(p.x, p.z);
    console.log(`  ${kind.padEnd(15)} ${p.name.padEnd(18)} (${p.x.toFixed(0)}, ${p.z.toFixed(0)}) h=${h.toFixed(1)} m, merkeze ${dist.toFixed(0)} m`);
    if ((kind === 'marina' || kind === 'hidden_bay' || kind === 'supply_landing') && h > -1) fail(`${kind} suyun içinde değil (h=${h.toFixed(1)})`);
    if (kind === 'lighthouse' && h < 2) fail(`fener karada değil (h=${h.toFixed(1)})`);
    const owner = a.islands.find((i) => i.id === p.islandId);
    if (owner && Math.hypot(p.x - owner.x, p.z - owner.z) > owner.radius * 2.2) fail(`${kind} kendi adasından uzak`);
  }

  // Gizli koy dışarıdan kapalı mı: havuz çevresinde karanın oranı
  const hb = a.bays.find((q) => q.kind === 'hidden');
  if (hb) {
    let land = 0;
    for (let s = 0; s < 32; s++) {
      const ang = (s / 32) * Math.PI * 2;
      if (field.height(hb.x + Math.cos(ang) * (hb.radius + 40), hb.z + Math.sin(ang) * (hb.radius + 40)) > 3) land++;
    }
    console.log(`  gizli koy çevresi kara oranı: ${((land / 32) * 100).toFixed(0)}%`);
    if (land < 24) fail('gizli koy yeterince kapalı değil');
  }

  let maxSpawn = -Infinity;
  for (let r = 0; r <= a.spawnClearRadius; r += 50) {
    for (let s = 0; s < 64; s++) {
      const ang = (s / 64) * Math.PI * 2;
      maxSpawn = Math.max(maxSpawn, field.height(Math.cos(ang) * r, Math.sin(ang) * r));
    }
  }
  console.log(`  başlangıç alanı (r ≤ ${a.spawnClearRadius} m) en yüksek zemin: ${maxSpawn.toFixed(1)} m`);
  if (maxSpawn > -3) fail('başlangıç alanında kara/sığlık var');

  const main = a.islands[0];
  let peak = -Infinity;
  for (let i = 0; i < 4000; i++) {
    const ang = i * 2.399;
    const rr = Math.sqrt(i / 4000) * main.radius * 1.3;
    peak = Math.max(peak, field.height(main.x + Math.cos(ang) * rr, main.z + Math.sin(ang) * rr));
  }
  console.log(`  ana ada ${main.name}: yarıçap ~${main.radius.toFixed(0)} m, ölçülen zirve ${peak.toFixed(0)} m`);

  const t0 = performance.now();
  let acc = 0;
  const N = 50000;
  for (let i = 0; i < N; i++) acc += field.height(main.x + (i % 250) * 8 - 1000, main.z + Math.floor(i / 250) * 8 - 800);
  const us = ((performance.now() - t0) * 1000) / N;
  console.log(`  örnekleme maliyeti: ${us.toFixed(2)} µs/nokta (ada üzerinde) ${acc > 0 ? '' : ''}`);
}

console.log(failures === 0 ? '\nTÜM KONTROLLER GEÇTİ' : `\n${failures} KONTROL BAŞARISIZ`);
process.exit(failures === 0 ? 0 : 1);
