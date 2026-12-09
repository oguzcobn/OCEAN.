// Playwright gerektirir (repo bağımlılığı değil). Önce: npm run build && npx vite preview --port 4173
// Kullanım: node world-views.mjs <seed> <çıktı-öneki> [görünüm1,görünüm2] [saat]
import { chromium } from 'playwright';

const url = 'http://localhost:4173/';
const seed = Number(process.argv[2] ?? 42);
const out = process.argv[3] ?? '/tmp/view';
const only = process.argv[4] ?? '';
const errors = [];

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.addInitScript((s) => {
  localStorage.setItem('ocean.save.v1', JSON.stringify({ schemaVersion: 1, worldSeed: s, mode: 'zen', createdAt: 0, updatedAt: 0 }));
}, seed);
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(3000);
await page.getByText('Devam Et', { exact: true }).click();
await page.waitForTimeout(1500);

const hours = process.argv[5] ? Number(process.argv[5]) : null;
await page.evaluate((hours) => {
  const e = window.__OCEAN_ENGINE__;
  if (hours !== null) e.setManualTimeOfDay(hours, true);
  e.updateVesselControls({ chaseCamera: false, drivingVessel: false });
  e.setCameraMode('free-flight');
}, hours);

const views = await page.evaluate(() => {
  const l = window.__OCEAN_WORLD__.getLayout();
  const P = (k) => l.pois.find((p) => p.kind === k);
  const main = l.islands[0];
  const v = [];
  const m = P('marina');
  if (m) v.push({ name: 'marina', cx: m.x + Math.cos(m.facing) * 750, cz: m.z + Math.sin(m.facing) * 750, cy: 45, tx: m.x, tz: m.z, ty: 0 });
  const h = P('hidden_bay');
  if (h) v.push({ name: 'hidden-bay', cx: h.x + Math.cos(h.facing) * 420, cz: h.z + Math.sin(h.facing) * 420, cy: 260, tx: h.x, tz: h.z, ty: 0 });
  const c = P('cove');
  if (c) v.push({ name: 'cove', cx: c.x + Math.cos(c.facing) * 330, cz: c.z + Math.sin(c.facing) * 330, cy: 16, tx: c.x - Math.cos(c.facing) * 150, tz: c.z - Math.sin(c.facing) * 150, ty: 10 });
  const lh = P('lighthouse');
  if (lh) v.push({ name: 'lighthouse', cx: lh.x + Math.cos(lh.facing) * 500, cz: lh.z + Math.sin(lh.facing) * 500, cy: 30, tx: lh.x, tz: lh.z, ty: 20 });
  if (m) {
    const ang = m.facing + 0.6;
    v.push({ name: 'marina-close', cx: m.x + Math.cos(ang) * 330, cz: m.z + Math.sin(ang) * 330, cy: 22, tx: m.x - Math.cos(m.facing) * 120, tz: m.z - Math.sin(m.facing) * 120, ty: 2 });
    v.push({ name: 'marina-aerial', cx: m.x + Math.cos(m.facing) * 380, cz: m.z + Math.sin(m.facing) * 380, cy: 230, tx: m.x - Math.cos(m.facing) * 60, tz: m.z - Math.sin(m.facing) * 60, ty: 0 });
    v.push({ name: 'marina-night', hours: 23.25, cx: m.x + Math.cos(m.facing) * 900, cz: m.z + Math.sin(m.facing) * 900, cy: 30, tx: m.x, tz: m.z, ty: 5 });
  }
  const marks = window.__OCEAN_WORLD__.getNavMarks();
  const card = marks.find((k) => k.kind.startsWith('cardinal'));
  if (card) v.push({ name: 'cardinal', hours: 13, cx: card.x + 28, cz: card.z + 18, cy: 5, tx: card.x, tz: card.z, ty: 2.5 });
  if (lh) v.push({ name: 'lighthouse-night', hours: 23.3, cx: lh.x + Math.cos(lh.facing) * 600, cz: lh.z + Math.sin(lh.facing) * 600, cy: 25, tx: lh.x, tz: lh.z, ty: 30 });
  v.push({ name: 'overview', hours: 13, cx: main.x * 0.15, cz: main.z * 0.15, cy: 1900, tx: main.x, tz: main.z, ty: 0 });
  return v;
});

const results = [];
for (const v of views) {
  if (only && !only.split(',').includes(v.name)) continue;
  await page.evaluate((v) => {
    const e = window.__OCEAN_ENGINE__;
    if (v.hours !== undefined) e.setManualTimeOfDay(v.hours, true);
    const cc = e.cameraController;
    const dx = v.tx - v.cx, dy = v.ty - v.cy, dz = v.tz - v.cz;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    cc.settings.height = v.cy;
    cc.targetPos.set(v.cx, v.cy, v.cz);
    cc.camera.position.set(v.cx, v.cy, v.cz);
    cc.yaw = cc.targetYaw = yaw;
    cc.pitch = cc.targetPitch = pitch;
  }, v);
  for (let i = 0; i < 160; i++) {
    await page.waitForTimeout(250);
    const s = await page.evaluate(() => window.__OCEAN_WORLD__.getStats());
    if (s.pendingJobs === 0 && i > 8) break;
  }
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => {
    const cc = window.__OCEAN_ENGINE__.cameraController;
    return { cam: cc.camera.position.toArray().map((n) => +n.toFixed(0)), stats: window.__OCEAN_WORLD__.getStats() };
  });
  await page.screenshot({ path: `${out}-${v.name}.png` });
  results.push({ view: v.name, ...info });
}
console.log(JSON.stringify({ results, errors }, null, 1));
await browser.close();
