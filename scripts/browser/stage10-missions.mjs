/** Local preview integration; debug teleport and real UI actions, not real-duration voyages. */
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const url=new URL(process.env.OCEAN_QA_URL||'http://127.0.0.1:4173/');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const report={version:JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).version,scope:'Local browser UI and storage; debug reposition, no hardware FPS certification',results:[],errors:[],startedAt:new Date().toISOString()};
const out='qa-results/stage10-missions',timeout=180000;
await mkdir(out,{recursive:true});const browser=await chromium.launch({headless:process.env.OCEAN_HEADLESS!=='0'});
try {for(const viewport of [{width:1280,height:720},{width:390,height:844}]){
 const mode=viewport.width===1280?'career':'zen',page=await browser.newPage({viewport,acceptDownloads:true}),checks=[];
 try {
  page.on('pageerror',e=>report.errors.push({viewport,error:String(e)}));page.on('console',m=>{if(m.type()==='error'&&/shader|WebGL|GL_INVALID/i.test(m.text()))report.errors.push({viewport,error:m.text()});});
  await page.addInitScript(mode=>{if(!localStorage.getItem('ocean.save.v1'))localStorage.setItem('ocean.save.v1',JSON.stringify({schemaVersion:2,worldSeed:42,mode,createdAt:0,updatedAt:0,...(mode==='career'?{career:{xp:250,level:2}}:{}),journal:{discoveries:['marina'],mission:'available'}}));},mode);
  const waitWorld=()=>page.waitForFunction(()=>window.__OCEAN_WORLD__?.getStats()?.initialCoverage,undefined,{timeout});
  const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('ocean.save.v1')));
  const journal=page.getByRole('button',{name:/Seyir defteri ·/});
  const tasks=page.getByRole('button',{name:/İsteğe bağlı görevler ·/});
  const openJournal=async()=>{if(await journal.getAttribute('aria-expanded')!=='true')await journal.click({timeout});if(await tasks.getAttribute('aria-expanded')!=='true')await tasks.click({timeout});};
  const accept=id=>page.getByTestId(`expedition-${id}`).click({timeout});
  const place=async p=>page.evaluate(({x,z,yaw})=>{const e=window.__OCEAN_ENGINE__,b=e.buoyancy;e.selectVessel('zodiac');e.updateVesselControls({throttle:0,rudder:0,cruiseEnabled:false});b.placeZodiac(b.zodiac.position.clone().set(x,0,z),yaw,e.getWaterHeight(x,z));},p);
  const poi=id=>page.evaluate(id=>window.__OCEAN_WORLD__.getLayout().pois.find(p=>p.id===id),id);
  const complete=id=>page.waitForFunction(id=>JSON.parse(localStorage.getItem('ocean.save.v1')).journal.expedition?.completed.includes(id),id,{timeout});
  const continueGame=async()=>{await page.getByText('Devam Et',{exact:true}).click({timeout});await waitWorld();};
  await page.goto(url.href,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__OCEAN_ENGINE__&&!!window.__OCEAN_WORLD__,undefined,{timeout});await continueGame();await openJournal();
  assert.equal((await save()).journal.expedition,undefined);await accept('island_hopping');
  const ids=['cove_region_cedar','cove_region_red_cliffs','cove_region_pearl'];
  await place({...await poi(ids[0]),yaw:0});await page.waitForFunction(id=>JSON.parse(localStorage.getItem('ocean.save.v1')).journal.expedition?.visited.includes(id),ids[0],{timeout});
  await page.getByTitle('Ana Menü').click({timeout});await continueGame();await openJournal();assert.deepEqual((await save()).journal.expedition.visited,[ids[0]]);checks.push({name:'explicit acceptance, partial progress survives menu',ok:true});
  for(const id of ids.slice(1)){await place({...await poi(id),yaw:0});await page.waitForFunction(id=>{const p=JSON.parse(localStorage.getItem('ocean.save.v1')).journal.expedition;return p.visited.includes(id)||p.completed.includes('island_hopping');},id,{timeout});}
  await complete('island_hopping');assert.equal((await save()).career?.xp,mode==='career'?430:undefined);checks.push({name:'three coves completed, mode-specific XP',ok:true});
  await accept('lighthouse_photo');const safe=await page.evaluate(()=>{const w=window.__OCEAN_WORLD__,p=w.getLayout().pois.find(p=>p.kind==='lighthouse');for(let r=100;r<=330;r+=20)for(let i=0;i<32;i++){const a=i*Math.PI/16,x=p.x+Math.cos(a)*r,z=p.z+Math.sin(a)*r;if(w.heightAt(x,z)<-3&&!w.navigation.blocked(x,z,0,'zodiac'))return {x,z,yaw:0};}return null;});assert.ok(safe,'No navigable point within photo radius');await place(safe);
  const photo=page.getByRole('button',{name:'Fotoğraf çek',exact:true});await photo.waitFor({timeout});const downloadEvent=page.waitForEvent('download',{timeout});await photo.click({timeout});const download=await downloadEvent;await download.saveAs(`${out}/${viewport.width}-lighthouse.png`);const png=await readFile(`${out}/${viewport.width}-lighthouse.png`);assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');await complete('lighthouse_photo');checks.push({name:'real canvas PNG capture and proximity completion',ok:true});
  await accept('return_cargo');const berth=site=>page.evaluate(site=>{const w=window.__OCEAN_WORLD__;return w.getBerths().find(b=>b.site===site&&!w.navigation.blocked(b.x,b.z,b.headingDeg*Math.PI/180,'zodiac'));},site);
  const dock=async(site,label)=>{const b=await berth(site);assert.ok(b,`No safe berth at ${site}`);await place({...b,yaw:b.headingDeg*Math.PI/180});await page.getByRole('button',{name:label,exact:true}).click({timeout});await page.waitForFunction(site=>window.__OCEAN_WORLD__.navigation.mooredSite===site,site,{timeout});};
  await dock('supply','İkmal iskelesine bağlan');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('ocean.save.v1')).journal.expedition?.loaded,undefined,{timeout});await page.getByRole('button',{name:'Palamarı çöz',exact:true}).click({timeout});await dock('marina','Marinaya bağlan');await complete('return_cargo');const final=await save();assert.equal(final.career?.xp,mode==='career'?630:undefined);assert.equal(final.journal.mission,'available');assert.equal(final.journal.expedition.completed.length,3);checks.push({name:'real mooring UI, return delivery and one-time rewards',ok:true});
  await page.screenshot({path:`${out}/${viewport.width}-journal.png`});await page.getByTitle('Ana Menü').click({timeout});await continueGame();assert.deepEqual((await save()).journal.expedition,final.journal.expedition);checks.push({name:'final progress persisted; original mission untouched',ok:true});report.results.push({viewport,mode,ok:true,checks});
 }catch(e){report.results.push({viewport,mode,ok:false,checks,error:String(e)});}finally{await page.close();}
}}finally{await browser.close();report.finishedAt=new Date().toISOString();await writeFile('qa-results/stage10-missions.json',JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report,null,2));if(report.errors.length||report.results.length!==2||report.results.some(r=>!r.ok))process.exitCode=1;
