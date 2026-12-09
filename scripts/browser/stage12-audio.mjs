/** Real browser gesture, Web Audio graph, sound targets and lifecycle. Debug positioning is not real sailing or listening. */
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const url=new URL(process.env.OCEAN_QA_URL||'http://127.0.0.1:4173/');assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const report={version:JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).version,scope:'Real browser Web Audio graph and synthetic debug controls; no physical speaker/headphone or GPU certification',startedAt:new Date().toISOString(),results:[],errors:[]};
const timeout=180000,browser=await chromium.launch({headless:process.env.OCEAN_HEADLESS!=='0'});
try{for(const viewport of [{width:1280,height:720},{width:390,height:844}]){
 const page=await browser.newPage({viewport}),checks=[];
 try{
  page.on('pageerror',e=>report.errors.push({viewport,error:String(e)}));
  await page.addInitScript(()=>localStorage.setItem('ocean.save.v1',JSON.stringify({schemaVersion:2,worldSeed:42,mode:'zen',createdAt:0,updatedAt:0,journal:{discoveries:['marina'],mission:'available'}})));
  await page.goto(url.href,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__OCEAN_ENGINE__,undefined,{timeout});
  const stat=()=>page.evaluate(()=>window.__OCEAN_ENGINE__.audio.getStats());
  assert.equal((await stat()).contextState,'none');checks.push({name:'no autoplay graph',ok:true});
  await page.getByText('Devam Et',{exact:true}).click({timeout});await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getStats()?.initialCoverage,undefined,{timeout});
  const button=page.getByTitle('Deniz Sesi',{exact:true});await button.click({timeout});await page.waitForFunction(()=>window.__OCEAN_ENGINE__.audio.getStats().contextState==='running',undefined,{timeout});
  await page.waitForFunction(()=>!!window.__OCEAN_ENGINE__.audio.getStats().target,undefined,{timeout});
  let s=await stat();assert.equal(s.loops,6);assert.equal(s.oscillators,2);assert.ok(s.enabled);checks.push({name:'explicit gesture starts actual context',ok:true});
  // Debug graph controls exercise actual AudioNodes, independent of slow software renderer.
  const data=await page.evaluate(async()=>{const e=window.__OCEAN_ENGINE__,a=e.audio;
    // Attach an analyser to the actual master, without changing the destination.
    const ctx=a.ctx,analyser=ctx.createAnalyser();analyser.fftSize=2048;a.master.connect(analyser);
    const samples=new Float32Array(analyser.fftSize);const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const rms=()=>{analyser.getFloatTimeDomainData(samples);return Math.sqrt(samples.reduce((sum,x)=>sum+x*x,0)/samples.length);};
    await wait(750);const audibleRms=rms();a.setMuted(true);await wait(1000);const mutedRms=rms();a.setMuted(false);a.master.disconnect(analyser);analyser.disconnect();return {audibleRms,mutedRms};});
  assert.ok(Number.isFinite(data.audibleRms)&&data.audibleRms>1e-6);assert.ok(data.mutedRms<data.audibleRms*.1);checks.push({name:'actual master signal and mute RMS',ok:true,...data});
  await page.evaluate(()=>{const e=window.__OCEAN_ENGINE__;e.setSeaState({simulationSpeed:0},false);});
  await page.waitForFunction(()=>window.__OCEAN_ENGINE__.audio.getStats().paused,undefined,{timeout});assert.equal((await stat()).masterTarget,0);
  await page.evaluate(()=>window.__OCEAN_ENGINE__.setSeaState({simulationSpeed:1},false));await page.waitForFunction(()=>!window.__OCEAN_ENGINE__.audio.getStats().paused,undefined,{timeout});checks.push({name:'simulation pause and recovery',ok:true});
  const targets=await page.evaluate(async()=>{const e=window.__OCEAN_ENGINE__,a=e.audio;const sea={...e.getSeaState(),windSpeed:15,significantWaveHeight:2,rainIntensity:.8};const wait=()=>new Promise(r=>setTimeout(r,100));const t=[];for(const vessel of ['zodiac','mahogany_launch','cargo_ship','motor_yacht','sloop','fishing_vessel','tugboat','superyacht','mega_yacht','patrol_vessel','container_feeder']){await wait();a.lastUpdate=-Infinity;a.update(.016,sea,2,false,.8,5,{vessel,boatActive:true,boatPan:-.6,harborDistance:30,harborPan:.7,paused:false});t.push(a.getStats().target);}await wait();a.lastUpdate=-Infinity;a.update(.016,sea,-3,true,.8,5,{vessel:'zodiac',boatActive:true,boatPan:0,harborDistance:30,harborPan:0,paused:false});return {motors:t,under:a.getStats().target};});
  assert.ok(targets.motors[0].motorHz>targets.motors[1].motorHz&&targets.motors[1].motorHz>targets.motors[2].motorHz);assert.ok(targets.motors.every(t=>t.harbor>0&&t.motorPan===-.6&&Number.isFinite(t.motor)&&t.motor>0));assert.equal(targets.under.busHz,850);assert.equal(targets.under.rain,0);checks.push({name:'debug vessel, harbor and underwater targets',ok:true,targets});
  await page.evaluate(()=>{const a=window.__OCEAN_ENGINE__.audio;for(let i=0;i<50;i++)a.playSplash(.8);});assert.ok((await stat()).voices<=4);checks.push({name:'splash voice bound',ok:true});
  await button.click({timeout});assert.equal((await stat()).masterTarget,0);await button.click({timeout});assert.equal((await stat()).enabled,true);checks.push({name:'UI mute and unmute',ok:true});
  await page.evaluate(()=>{const e=window.__OCEAN_ENGINE__,a=e.audio;a.setRenderBlocked(true);});assert.equal((await stat()).masterTarget,0);await page.evaluate(()=>window.__OCEAN_ENGINE__.audio.setRenderBlocked(false));checks.push({name:'render block gate',ok:true});
  await page.evaluate(()=>{const a=window.__OCEAN_ENGINE__.audio;a.dispose();a.dispose();});s=await stat();assert.equal(s.contextState,'none');assert.equal(s.loops+s.oscillators+s.voices,0);assert.equal(s.disposed,true);checks.push({name:'idempotent graph disposal',ok:true});
  report.results.push({viewport,ok:true,checks});
 }catch(e){report.results.push({viewport,ok:false,checks,error:String(e)});}finally{await page.close();}
}}finally{await browser.close();report.finishedAt=new Date().toISOString();await writeFile('qa-results/stage12-audio.json',JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report,null,2));if(report.errors.length||report.results.length!==2||report.results.some(r=>!r.ok))process.exitCode=1;
