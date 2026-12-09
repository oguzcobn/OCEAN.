/** Local, isolated visual review. Capture a baseline by running this same script
 * with OCEAN_QA_URL pointing to a local 2.2.1 preview and OCEAN_QA_OUT set
 * to qa-results/stage03-baseline. No automatic visual pass or hardware FPS claim. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const url=new URL(process.env.OCEAN_QA_URL||'http://127.0.0.1:4173/');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname),'Only local preview');
const out=resolve(process.env.OCEAN_QA_OUT||'qa-results/stage03-visual');
const version=JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).version;
await mkdir(out,{recursive:true});
const scenes=[
 {id:'clear-day',hour:12,camera:'water-level',patch:{waterType:'mediterranean',waterDepth:200,seabedEnabled:false,cloudCoverage:.15,rainIntensity:0,seaMist:.05,windSpeed:5,significantWaveHeight:.45}},
 {id:'golden-hour',hour:18,camera:'water-level',patch:{waterType:'deep_atlantic',waterDepth:500,seabedEnabled:false,cloudCoverage:.2,rainIntensity:0,seaMist:.12,windSpeed:7,significantWaveHeight:.7}},
 {id:'shallow-tropical',hour:11,camera:'water-level',patch:{waterType:'tropical',waterDepth:4,seabedEnabled:true,waterClarity:.95,turbidity:.05,cloudCoverage:.05,rainIntensity:0,seaMist:.02,windSpeed:3,significantWaveHeight:.22}},
 {id:'storm',hour:14,camera:'water-level',patch:{waterType:'deep_atlantic',waterDepth:500,seabedEnabled:false,cloudCoverage:.95,rainIntensity:.8,seaMist:.4,windSpeed:20,significantWaveHeight:3.5}},
 {id:'moonlight',hour:1,camera:'water-level',patch:{waterType:'mediterranean',waterDepth:200,seabedEnabled:false,cloudCoverage:.1,rainIntensity:0,seaMist:.1,windSpeed:4,significantWaveHeight:.4}},
 {id:'underwater',hour:12,camera:'underwater',patch:{waterType:'tropical',waterDepth:8,seabedEnabled:true,waterClarity:.95,turbidity:.05,cloudCoverage:.05,rainIntensity:0,seaMist:.02,windSpeed:3,significantWaveHeight:.22}}
];
const report={version,url:url.href,startedAt:new Date().toISOString(),results:[],errors:[],visualApproved:false,fpsVerified:false,note:'Local software or hardware preview captures; no automatic visual equivalence verdict. Use identical device, quality, viewport and scene for baseline comparison.'};
const browser=await chromium.launch({headless:process.env.OCEAN_HEADLESS!=='0'});
try{
 for(const viewport of [{width:1280,height:720},{width:390,height:844}]){
  const page=await browser.newPage({viewport});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  try{
   await page.goto(url.href,{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.__OCEAN_ENGINE__?.getPerformanceReport()?.renderedFrames>0,undefined,{timeout:90000});
   await page.getByText('Okyanus Laboratuvarı',{exact:true}).click({timeout:60000});
   await page.evaluate(()=>{const e=window.__OCEAN_ENGINE__; e.setQualityLevel('low');e.setDynamicRenderScale(false);e.updateVesselControls({drivingVessel:false,chaseCamera:false});});
   const base=await page.evaluate(()=>window.__OCEAN_ENGINE__.getSeaState());
   for(const scene of scenes){
    const before=await page.evaluate(({base,scene})=>{const e=window.__OCEAN_ENGINE__;e.setSeaState({...base,...scene.patch,seed:42},false);e.setManualTimeOfDay(scene.hour,true);e.setCameraMode(scene.camera);return e.getPerformanceReport().renderedFrames;},{base,scene});
    await page.waitForFunction(n=>window.__OCEAN_ENGINE__.getPerformanceReport().renderedFrames>=n+12,before,{timeout:90000,polling:400});
    const file=`${viewport.width}x${viewport.height}-${scene.id}.png`;
    await page.screenshot({path:join(out,file)});
    const metrics=await page.evaluate(()=>window.__OCEAN_ENGINE__.getPerformanceReport());
    report.results.push({viewport,scene:scene.id,settings:scene,metrics,file});
   }
  }catch(e){errors.push(String(e))}finally{report.errors.push(...errors.map(error=>({viewport,error})));await page.close()}
 }
}finally{await browser.close();report.finishedAt=new Date().toISOString();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n')}
console.log(JSON.stringify(report,null,2));if(report.errors.length||report.results.length!==12)process.exitCode=1;
