/** Local browser UI and storage. Debug boat/camera setup, actual engine ticks and UI actions. */
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const url=new URL(process.env.OCEAN_QA_URL||'http://127.0.0.1:4173/');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const report={version:JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).version,scope:'Browser UI + actual simulation ticks; debug positioning; not real-time long voyage or hardware FPS certification',startedAt:new Date().toISOString(),results:[],errors:[]};
const timeout=300000,out='qa-results/stage11-activities';
await mkdir(out,{recursive:true});const browser=await chromium.launch({headless:process.env.OCEAN_HEADLESS!=='0'});
try{for(const viewport of [{width:1280,height:720},{width:390,height:844}]){
 const mode=viewport.width===1280?'career':'zen',page=await browser.newPage({viewport}),checks=[];
 try{
  page.on('pageerror',e=>report.errors.push({viewport,error:String(e)}));page.on('console',m=>{if(m.type()==='error'&&/shader|WebGL|GL_INVALID/i.test(m.text()))report.errors.push({viewport,error:m.text()});});
  await page.addInitScript(mode=>{if(!localStorage.getItem('ocean.save.v1'))localStorage.setItem('ocean.save.v1',JSON.stringify({schemaVersion:2,worldSeed:42,mode,createdAt:0,updatedAt:0,...(mode==='career'?{career:{xp:250,level:2}}:{}),journal:{discoveries:['marina'],mission:'available',expedition:{active:null,visited:[],loaded:false,completed:['lighthouse_photo']}}}));},mode);
  const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('ocean.save.v1')));
  const journal=page.getByRole('button',{name:/Seyir defteri ·/}),panel=page.getByRole('button',{name:'Balıkçılık ve dalış',exact:true});
  const open=async()=>{if(await journal.getAttribute('aria-expanded')!=='true')await journal.click({timeout});if(await panel.getAttribute('aria-expanded')!=='true')await panel.click({timeout});};
  const continueGame=async()=>{await page.getByText('Devam Et',{exact:true}).click({timeout});await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getStats()?.initialCoverage,undefined,{timeout});};
  await page.goto(url.href,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__OCEAN_ENGINE__&&!!window.__OCEAN_WORLD__,undefined,{timeout});await continueGame();
  const cove=await page.evaluate(()=>{const w=window.__OCEAN_WORLD__,l=w.getLayout();return l.pois.find(p=>p.id==='cove_region_cedar');});assert.ok(cove);
  await page.evaluate(p=>{const e=window.__OCEAN_ENGINE__;e.setSeaState({simulationSpeed:2.5,significantWaveHeight:.12,swellHeight:0,windSpeed:1.5},false);e.selectVessel('zodiac');e.updateVesselControls({throttle:0,rudder:0,cruiseEnabled:false});const b=e.buoyancy;b.placeZodiac(b.zodiac.position.clone().set(p.x,0,p.z),Math.PI/2-p.facing,e.getWaterHeight(p.x,p.z));},cove);
  await open();await page.getByTestId('fish-cast').click({timeout});assert.equal((await save()).journal.marine,undefined);
  await page.evaluate(()=>window.__OCEAN_ENGINE__.setSeaState({simulationSpeed:0},false));
  await page.getByTestId('fish-status').filter({hasText:'Duraklatıldı'}).waitFor({timeout});
  const bar=page.getByRole('progressbar',{name:'Balıkçılık ilerlemesi'}),elapsed=await bar.getAttribute('value');await page.waitForTimeout(1500);assert.equal(await bar.getAttribute('value'),elapsed);checks.push({name:'explicit cast and paused timer',ok:true});
  await page.evaluate(()=>window.__OCEAN_ENGINE__.setSeaState({simulationSpeed:2.5},false));
  await page.getByTestId('fish-reel').click({timeout});await page.waitForFunction(()=>Object.values(JSON.parse(localStorage.getItem('ocean.save.v1')).journal.marine?.catches??{}).reduce((a,b)=>a+b,0)===1,undefined,{timeout});
  assert.equal((await save()).career?.xp,mode==='career'?250:undefined);checks.push({name:'simulation-timed catch, one record, no XP',ok:true});await page.screenshot({path:`${out}/${viewport.width}-fishing.png`});
  await page.evaluate(p=>{const e=window.__OCEAN_ENGINE__;e.setCameraMode('underwater');e.setCameraHeight(-3);e.setSubtleCameraMotion(false);const c=e.cameraController;c.camera.position.set(p.x,-3,p.z);c.targetPos.set(p.x,-3,p.z);},cove);
  // UI camera settings are updated via explicit button, not by private test camera mode alone.
  await page.getByRole('button',{name:'Dalış kamerası',exact:true}).click({timeout});
  await page.getByTestId('dive-survey').click({timeout});await page.waitForFunction(id=>JSON.parse(localStorage.getItem('ocean.save.v1')).journal.marine?.surveyed.includes(id),cove.id,{timeout});
  assert.equal((await save()).journal.marine.surveyed.length,1);assert.equal(await page.getByTestId('dive-survey').isDisabled(),true);checks.push({name:'underwater survey via actual camera + no duplicate',ok:true});
  await page.getByTestId('marine-activities').getByRole('button',{name:'İleri',exact:true}).click({timeout});await page.screenshot({path:`${out}/${viewport.width}-dive.png`});
  const logged=await save();await page.getByTitle('Ana Menü').click({timeout});await continueGame();assert.deepEqual((await save()).journal.marine,logged.journal.marine);assert.deepEqual((await save()).journal.expedition,logged.journal.expedition);assert.equal((await save()).journal.mission,'available');checks.push({name:'marine log, previous mission and expedition persisted',ok:true});
  report.results.push({viewport,mode,ok:true,checks});
 }catch(e){report.results.push({viewport,mode,ok:false,checks,error:String(e)});}finally{await page.close();}
}}finally{await browser.close();report.finishedAt=new Date().toISOString();await writeFile('qa-results/stage11-activities.json',JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report,null,2));if(report.errors.length||report.results.length!==2||report.results.some(r=>!r.ok))process.exitCode=1;
