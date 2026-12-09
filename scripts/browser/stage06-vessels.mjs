/** Local-preview only. Tests actual mounted detail meshes; screenshots for manual review. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
const url=new URL(process.env.OCEAN_QA_URL||'http://127.0.0.1:4173/');assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const report={version:JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).version,scope:'Real local browser, synthetic gauge input for visual verification; not hardware FPS certification',startedAt:new Date().toISOString(),results:[],errors:[]};
await mkdir('qa-results/stage06-vessels',{recursive:true});const browser=await chromium.launch({headless:process.env.OCEAN_HEADLESS!=='0'});const timeout=180000;
try{for(const viewport of [{width:1280,height:720},{width:390,height:844}]){
 const page=await browser.newPage({viewport});try{
 page.on('pageerror',e=>report.errors.push(String(e)));page.on('console',m=>{if(m.type()==='error'&&/shader|WebGL|GL_INVALID/i.test(m.text()))report.errors.push(m.text());});
 await page.addInitScript(()=>localStorage.setItem('ocean.save.v1',JSON.stringify({schemaVersion:2,worldSeed:42,mode:'zen',createdAt:0,updatedAt:0,journal:{discoveries:['marina'],mission:'available'}})));
 await page.goto(url.href,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__OCEAN_ENGINE__&&!!window.__OCEAN_WORLD__,undefined,{timeout});await page.getByText('Devam Et',{exact:true}).click({timeout});await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getStats()?.initialCoverage,undefined,{timeout});
 for(const id of ['zodiac','mahogany_launch','cargo_ship']){
  const result=await page.evaluate(id=>{const e=window.__OCEAN_ENGINE__,b=e.buoyancy; e.selectVessel(id);e.updateVesselControls({throttle:0,rudder:0,cruiseEnabled:false});const models={zodiac:b.zodiacModel,mahogany_launch:b.woodenLaunchModel,cargo_ship:b.cargoShipModel};const m=models[id];const before=m.details.getStats();for(let i=0;i<60;i++)m.updateVisuals(1/60,4,.6,.2,10);const after=m.details.getStats();return {before,after,active:Object.entries(models).filter(([,v])=>v.group.visible).map(([k])=>k),world:window.__OCEAN_WORLD__.getStats()};},id);
  assert.deepEqual(result.active,[id]);assert.ok(result.after.instances>0&&result.after.batches<=8&&result.after.triangles<=6500);assert.equal(result.after.disposed,false);
  if(id!=='cargo_ship')assert.ok(result.after.readings.every(n=>n>0&&n<=1));else assert.equal(result.after.gauges,0);
  await page.waitForTimeout(1000);await page.screenshot({path:`qa-results/stage06-vessels/${viewport.width}-${id}.png`});report.results.push({viewport,id,ok:true,...result});
 }
 await page.getByTitle('Ana Menü').click({timeout});await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getSeed()==null,undefined,{timeout});const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('ocean.save.v1')));assert.equal(saved.worldSeed,42);assert.ok(saved.journal.discoveries.includes('marina'));
 }catch(e){report.errors.push(`${viewport.width}: ${e}`);}finally{await page.close();}
}}finally{await browser.close();report.finishedAt=new Date().toISOString();await writeFile('qa-results/stage06-vessels.json',JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));if(report.errors.length||report.results.length!==6)process.exitCode=1;
