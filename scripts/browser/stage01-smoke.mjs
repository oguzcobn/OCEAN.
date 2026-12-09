/** Browser smoke: run against local Vite preview. Never use the production URL.
 * Install Playwright locally if absent; npx playwright install chromium.
 * Start: npm run preview -- --host 127.0.0.1 --port 4173
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const url = new URL(process.env.OCEAN_QA_URL || 'http://127.0.0.1:4173/');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname), 'Use a local preview only');
const report = { version: JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).version, startedAt: new Date().toISOString(), url: url.href, results: [], errors: [], graphics: null, fpsVerified: false };
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of [{width:1280,height:720},{width:390,height:844}]) {
    const page = await browser.newPage({viewport});
    try {
      page.on('pageerror', e => report.errors.push(String(e)));
      await page.addInitScript(() => localStorage.setItem('ocean.save.v1',JSON.stringify({schemaVersion:1,worldSeed:42,mode:'zen',createdAt:0,updatedAt:0})));
      await page.goto(url.href, {waitUntil:'domcontentloaded'});
      await page.waitForFunction(() => !!window.__OCEAN_ENGINE__ && !!window.__OCEAN_WORLD__, undefined, {timeout:60000});
      await page.getByText('Devam Et', {exact:true}).click({timeout:60000});
      await page.waitForFunction(() => window.__OCEAN_WORLD__?.getStats()?.initialCoverage === true, undefined, {timeout:60000});
      const stats = await page.evaluate(() => {
        const w=window.__OCEAN_WORLD__, e=window.__OCEAN_ENGINE__, l=w.getLayout();
        const canvas = document.querySelector('canvas');
        const gl = canvas?.getContext('webgl2');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        return {seed:l?.seed, pois:l?.pois?.map(p=>p.kind), stats:w.getStats(), modules:{coast:typeof e.setCoast==='function',boat:typeof e.getActiveBoatPosition==='function',navigation:!!w.navigation}, glRenderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null};
      });
      assert.equal(stats.seed,42);
      for (const kind of ['marina','lighthouse','supply_landing','hidden_bay']) assert.ok(stats.pois.includes(kind), `missing ${kind}`);
      assert.ok(Object.values(stats.modules).every(Boolean));
      report.graphics = stats.glRenderer;
      await page.getByTitle('Ana Menü').click({timeout:30000});
      await page.waitForFunction(() => window.__OCEAN_WORLD__?.getSeed() == null, undefined, {timeout:30000});
      report.results.push({viewport,ok:true,stats});
    } catch(e) { report.results.push({viewport,ok:false,error:String(e)}); }
    finally { await page.close(); }
  }
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  await mkdir('qa-results',{recursive:true});
  await writeFile('qa-results/stage01-browser.json',JSON.stringify(report,null,2));
}
console.log(JSON.stringify(report,null,2));
if (report.errors.length || report.results.some(r=>!r.ok) || report.results.length!==2) process.exitCode=1;
