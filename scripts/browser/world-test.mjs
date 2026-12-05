// Playwright gerektirir (repo bağımlılığı değil). Önce: npm run build && npx vite preview --port 4173
// Kullanım: node world-test.mjs <seed> <çıktı-öneki>
import { chromium } from 'playwright';

const url = 'http://localhost:4173/';
const seed = Number(process.argv[2] ?? 42);
const outPrefix = process.argv[3] ?? '/tmp/world';
const errors = [];

const fpsOf = (page) =>
  page.evaluate(() => {
    const e = window.__OCEAN_ENGINE__;
    const pm = e && e.performanceManager;
    const avg = pm ? pm.getAverageFrameTime() : 0;
    return avg > 0 ? +(1000 / avg).toFixed(1) : 0;
  });

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.addInitScript((s) => {
  localStorage.setItem('ocean.save.v1', JSON.stringify({ schemaVersion: 1, worldSeed: s, mode: 'zen', createdAt: 0, updatedAt: 0 }));
}, seed);

await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(6000);
const fpsMenu = await fpsOf(page);

await page.getByText('Devam Et', { exact: true }).click();
const t0 = Date.now();
let stats = null;
for (let i = 0; i < 240; i++) {
  stats = await page.evaluate(() => window.__OCEAN_WORLD__?.getStats());
  if (stats && stats.initialCoverage) break;
  await page.waitForTimeout(250);
}
const coverageMs = Date.now() - t0;
await page.waitForTimeout(8000);
stats = await page.evaluate(() => window.__OCEAN_WORLD__?.getStats());
const fpsWorld = await fpsOf(page);
await page.screenshot({ path: `${outPrefix}-default.png` });

const layout = await page.evaluate(() => {
  const l = window.__OCEAN_WORLD__?.getLayout();
  return l ? { islands: l.islands.length, pois: l.pois.map((p) => `${p.kind}:${p.name}@${p.x.toFixed(0)},${p.z.toFixed(0)}`) } : null;
});

await page.evaluate(() => window.__OCEAN_ENGINE__.setCameraMode('drone'));
await page.waitForTimeout(5000);
await page.screenshot({ path: `${outPrefix}-drone.png` });

// Menüye dönünce dünya kaldırılmalı
await page.getByTitle('Ana Menü').click();
await page.waitForTimeout(1500);
const afterMenu = await page.evaluate(() => ({ seed: window.__OCEAN_WORLD__?.getSeed(), stats: window.__OCEAN_WORLD__?.getStats() }));

console.log(JSON.stringify({ seed, fpsMenu, fpsWorld, coverageMs, stats, layout, afterMenu, errors }, null, 2));
await browser.close();
