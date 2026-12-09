/** Isolated local preview benchmark. Rolling last 120 engine intervals, not synthetic rAF FPS.
 * OCEAN_HEADLESS=0 uses a visible Chromium window; hardware acceleration is not guaranteed.
 * No deployment, no user save writes outside the isolated browser context. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const url = new URL(process.env.OCEAN_QA_URL || 'http://127.0.0.1:4173/');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname), 'Use local preview only');
const report = { version:JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).version, startedAt:new Date().toISOString(), url:url.href, results:[], errors:[], fpsVerified:false, note:'120 most recent completed frame intervals; software/unknown renderer is not hardware validation; not a physical mobile-device test.' };
const browser=await chromium.launch({headless:process.env.OCEAN_HEADLESS !== '0'});
try {
  for(const viewport of [{width:1280,height:720},{width:390,height:844}]) {
    const page=await browser.newPage({viewport});
    const entry={viewport,measurements:[],errors:[]};report.results.push(entry);
    page.on('pageerror',e=>entry.errors.push(String(e)));
    try {
      await page.addInitScript(()=>localStorage.setItem('ocean.save.v1',JSON.stringify({schemaVersion:1,worldSeed:42,mode:'zen',createdAt:0,updatedAt:0})));
      const started=Date.now();await page.goto(url.href,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>window.__OCEAN_ENGINE__?.getPerformanceReport()?.renderedFrames>0,undefined,{timeout:90000});
      entry.navigationToFirstFrameObservedMs=Date.now()-started;
      entry.renderer=await page.evaluate(()=>{const gl=document.querySelector('canvas')?.getContext('webgl2');const ext=gl?.getExtension('WEBGL_debug_renderer_info');return ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):null;});
      await page.getByText('Devam Et',{exact:true}).click({timeout:60000});
      await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getStats()?.initialCoverage===true,undefined,{timeout:90000});
      const metrics=()=>page.evaluate(()=>window.__OCEAN_ENGINE__.getPerformanceReport());
      for(const adaptive of [false,true]) {
        await page.evaluate(v=>window.__OCEAN_ENGINE__.setDynamicRenderScale(v),adaptive);
        const before=await metrics();const t=Date.now();let full=true;
        try{await page.waitForFunction(n=>window.__OCEAN_ENGINE__.getPerformanceReport().renderedFrames>=n+121,before.renderedFrames,{timeout:90000,polling:500});}catch{full=false;}
        const after=await metrics();entry.measurements.push({adaptive,elapsedMs:Date.now()-t,framesRendered:after.renderedFrames-before.renderedFrames,completeWindow:full&&after.samples===120,metrics:after,world:await page.evaluate(()=>window.__OCEAN_WORLD__.getStats())});
      }
      // Explicitly synthetic visibility event, exercising the real scheduling path.
      entry.visibility=await page.evaluate(async()=>{
        const original=Object.getOwnPropertyDescriptor(document,'hidden');const e=window.__OCEAN_ENGINE__;
        const sleep=ms=>new Promise(r=>setTimeout(r,ms));
        let paused=false,resumed=false;
        try{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));const n=e.getPerformanceReport().renderedFrames;await sleep(300);paused=e.getPerformanceReport().renderedFrames===n;}
        finally{if(original)Object.defineProperty(document,'hidden',original);else delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));}
        const n=e.getPerformanceReport().renderedFrames;const deadline=performance.now()+15000;while(performance.now()<deadline&&e.getPerformanceReport().renderedFrames===n)await sleep(100);resumed=e.getPerformanceReport().renderedFrames>n;return {synthetic:true,paused,resumed};
      });
      assert.ok(entry.visibility.paused&&entry.visibility.resumed,'Frame loop did not pause/resume');
      await page.getByTitle('Ana Menü').click({timeout:30000});
      await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getSeed()==null,undefined,{timeout:30000});
    }catch(e){entry.errors.push(String(e));}
    finally{await page.close();}
  }
}finally{await browser.close();report.finishedAt=new Date().toISOString();await mkdir('qa-results',{recursive:true});await writeFile('qa-results/stage02-performance.json',JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));if(report.results.some(r=>r.errors.length||r.measurements.length!==2||r.measurements.some(m=>!m.completeWindow)))process.exitCode=1;
