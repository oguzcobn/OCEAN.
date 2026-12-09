/** Local browser QA: test-only repositioning, never part of normal player controls. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
const url=new URL(process.env.OCEAN_QA_URL||'http://127.0.0.1:4173/');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname),'Local preview only');
const report={version:JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).version,startedAt:new Date().toISOString(),scope:'Local browser world streaming and discovery, debug reposition; no hardware FPS certification',results:[],errors:[]};
const browser=await chromium.launch({headless:process.env.OCEAN_HEADLESS!=='0'});
const timeout=180000;
await mkdir('qa-results/stage05-world',{recursive:true});
try {
  for(const viewport of [{width:1280,height:720},{width:390,height:844}]) {
    const page=await browser.newPage({viewport});
    try {
      page.on('pageerror',e=>report.errors.push(String(e)));
      page.on('console',m=>{if(m.type()==='error'&&/shader|WebGL|GL_INVALID/i.test(m.text()))report.errors.push(m.text());});
      await page.addInitScript(()=>{if(!localStorage.getItem('ocean.save.v1'))localStorage.setItem('ocean.save.v1',JSON.stringify({schemaVersion:2,worldSeed:42,mode:'zen',createdAt:0,updatedAt:0,journal:{discoveries:['marina'],mission:'available'}}));});
      await page.goto(url.href,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>!!window.__OCEAN_ENGINE__&&!!window.__OCEAN_WORLD__,undefined,{timeout});
      await page.getByText('Devam Et',{exact:true}).click({timeout});
      await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getStats()?.initialCoverage,undefined,{timeout});
      const initial=await page.evaluate(()=>{const w=window.__OCEAN_WORLD__,l=w.getLayout();return {stats:w.getStats(),regions:l.islands.filter(i=>i.region),coves:l.pois.filter(p=>p.id.startsWith('cove_region_'))};});
      assert.equal(initial.regions.length,3);assert.equal(initial.coves.length,3);assert.equal(initial.stats.extensionLoaded,0);
      const snapshots=[];
      const reposition=async p=>page.evaluate(({x,z,facing})=>{const e=window.__OCEAN_ENGINE__;e.selectVessel('zodiac');e.updateVesselControls({throttle:0,rudder:0,cruiseEnabled:false});const b=e.buoyancy;b.placeZodiac(b.zodiac.position.clone().set(x,0,z),Math.PI/2-facing,e.getWaterHeight(x,z));},p);
      for(const p of initial.coves) {
        await reposition(p);
        await page.waitForFunction(id=>JSON.parse(localStorage.getItem('ocean.save.v1')).journal.discoveries.includes(id),p.id,{timeout});
        await page.waitForFunction(({x,z})=>{const s=window.__OCEAN_WORLD__?.getStats();let nearby=false;window.__OCEAN_ENGINE__.getRenderContext().scene.traverse(o=>{if(o.name.startsWith('terrain-')&&Math.hypot(o.position.x+250-x,o.position.z+250-z)<1200)nearby=true;});return s?.extensionLoaded>0&&nearby&&s.pendingJobs===0;},p,{timeout});
        const stats=await page.evaluate(({x,z})=>{const w=window.__OCEAN_WORLD__, e=window.__OCEAN_ENGINE__, b=e.getActiveBoatPosition();return {stats:w.getStats(),depth:w.heightAt(x,z),boatDistance:Math.hypot(b.x-x,b.z-z)};},p);
        assert.ok(stats.depth<=-3.5);assert.ok(stats.boatDistance<140);assert.ok(stats.stats.extensionLoaded>0);
        await page.screenshot({path:`qa-results/stage05-world/${viewport.width}-${p.id}.png`});
        snapshots.push({id:p.id,...stats});
      }
      // Debug-only distant position to cross the full hysteresis radius.
      await reposition({x:30000,z:0,facing:0});
      await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getStats()?.extensionLoaded===0,undefined,{timeout});
      const afterUnload=await page.evaluate(()=>window.__OCEAN_WORLD__.getStats());
      await reposition({x:0,z:0,facing:0});
      await page.getByTitle('Ana Menü').click({timeout});
      await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getSeed()==null&&window.__OCEAN_WORLD__?.getStats()==null,undefined,{timeout});
      const save=await page.evaluate(()=>JSON.parse(localStorage.getItem('ocean.save.v1')));
      assert.equal(save.worldSeed,42);assert.ok(save.journal.discoveries.includes('marina'));assert.equal(save.journal.mission,'available');
      for(const p of initial.coves)assert.equal(save.journal.discoveries.filter(id=>id===p.id).length,1);
      await page.getByText('Devam Et',{exact:true}).click({timeout});
      await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getStats()?.initialCoverage,undefined,{timeout});
      const persisted=await page.evaluate(()=>JSON.parse(localStorage.getItem('ocean.save.v1')));
      assert.deepEqual(persisted.journal,save.journal);
      report.results.push({viewport,ok:true,initial:initial.stats,snapshots,afterUnload,savePreserved:true,menuDisposed:true});
    } catch(e){report.results.push({viewport,ok:false,error:String(e)});}
    finally {await page.close();}
  }
} finally {
  await browser.close();report.finishedAt=new Date().toISOString();
  await writeFile('qa-results/stage05-world.json',JSON.stringify(report,null,2));
}
console.log(JSON.stringify(report,null,2));if(report.errors.length||report.results.length!==2||report.results.some(r=>!r.ok))process.exitCode=1;
