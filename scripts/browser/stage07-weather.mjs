/** Real local browser checks. No hardware FPS or visual approval implied. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const url=new URL(process.env.OCEAN_QA_URL||'http://127.0.0.1:4173/');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname),'Only local preview');
const out=resolve(process.env.OCEAN_QA_OUT||'qa-results/stage07-weather');await mkdir(out,{recursive:true});
const report={version:'2.7.0-rc.1',scope:'Real local browser weather preset transitions and captures; no GPU certification or automatic visual approval',startedAt:new Date().toISOString(),results:[],errors:[]};
const browser=await chromium.launch({headless:process.env.OCEAN_HEADLESS!=='0'});
try{
 for(const viewport of [{width:1280,height:720},{width:390,height:844}]){
  const page=await browser.newPage({viewport}); const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error'&&!/fonts\.googleapis|fonts\.gstatic/.test(m.text()))errors.push(m.text())});
  try{
   await page.goto(url.href,{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.__OCEAN_ENGINE__?.getPerformanceReport()?.renderedFrames>0,undefined,{timeout:90000});
   await page.getByText('Okyanus Laboratuvarı',{exact:true}).click({timeout:60000});
   await page.evaluate(()=>{const e=window.__OCEAN_ENGINE__;e.setQualityLevel('low');e.setDynamicRenderScale(false);e.updateVesselControls({drivingVessel:false,chaseCamera:false});e.setAutoTimeOfDay(false);e.setCameraMode('water-level');e.setSeaState({cloudCoverage:.15,rainIntensity:0,seaMist:.05},false);e.setManualTimeOfDay(23,true);});
   const baseline=await page.evaluate(()=>window.__OCEAN_ENGINE__.getWeatherTransition().current);
   const cases=[{id:'midnight-mist',patch:{timeOfDay:1,seaMist:.78,cloudCoverage:.36,rainIntensity:0}},{id:'passing-shower',patch:{cloudCoverage:.76,rainIntensity:.52,seaMist:.38}},{id:'wind-shift',patch:{windDirection:20,windSpeed:10,rainIntensity:.52}},{id:'clear-recovery',patch:{windSpeed:baseline.windSpeed,windDirection:baseline.windDirection,cloudCoverage:.15,rainIntensity:0,seaMist:.05}}];
   for(const c of cases){
    const start=await page.evaluate(p=>{const e=window.__OCEAN_ENGINE__;const before=e.getWeatherTransition().current;e.setSeaState(p,true);return {before,frame:e.getPerformanceReport().renderedFrames,active:e.getWeatherTransition().active};},c.patch);
    assert.equal(start.active,true);
    await page.waitForFunction(n=>window.__OCEAN_ENGINE__.getPerformanceReport().renderedFrames>n,start.frame,{timeout:90000});
    const during=await page.evaluate(()=>window.__OCEAN_ENGINE__.getWeatherTransition());
    assert.equal(during.active,true,'transition must not snap on first render');
    if(c.id==='midnight-mist')assert.ok(during.current.timeOfDay>22||during.current.timeOfDay<2,'midnight must not traverse midday');
    await page.waitForFunction(()=>!window.__OCEAN_ENGINE__.getWeatherTransition().active,undefined,{timeout:240000,polling:500});
    const after=await page.evaluate(()=>window.__OCEAN_ENGINE__.getWeatherTransition());
    for(const k of ['seaMist','cloudCoverage','rainIntensity','windSpeed','windDirection']) if(k in c.patch)assert.ok(Math.abs(after.current[k]-c.patch[k])<.001,k);
    const file=`${viewport.width}x${viewport.height}-${c.id}.png`;await page.screenshot({path:join(out,file)});
    report.results.push({viewport,id:c.id,ok:true,before:start.before,during:during.current,after:after.current,file});
   }
  }catch(e){errors.push(String(e))}finally{report.errors.push(...errors.map(error=>({viewport,error})));await page.close()}
 }
}finally{await browser.close();report.finishedAt=new Date().toISOString();await writeFile(join(out,'stage07-weather.json'),JSON.stringify(report,null,2)+'\n')}
console.log(JSON.stringify(report,null,2));if(report.errors.length||report.results.length!==8)process.exitCode=1;
