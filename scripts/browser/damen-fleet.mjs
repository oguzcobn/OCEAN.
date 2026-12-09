/** Local-preview only: each Damen vessel is selected, rendered in the real scene and sea-trialled in the live engine. */
import {chromium} from 'playwright';import assert from 'node:assert/strict';import {mkdir,writeFile} from 'node:fs/promises';
const url=new URL(process.env.OCEAN_QA_URL||'http://127.0.0.1:4173/');assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const ids=['damen_hwb1003','damen_sar1605','damen_fcs2710','damen_csd450','damen_asd3313','damen_ll5814','damen_ost120','damen_psv5000','damen_ct5800','damen_cf8200'];
const report={scope:'Actual local Three.js scene (software WebGL), live engine physics; gameplay check, not naval certification or hardware FPS',results:[],errors:[]};
await mkdir('qa-results/damen-fleet',{recursive:true});const browser=await chromium.launch({headless:true});const timeout=300000;
const vp=process.env.DAMEN_MOBILE?{width:390,height:844}:{width:1280,height:720};
try{const page=await browser.newPage({viewport:vp});
page.on('pageerror',e=>report.errors.push(String(e)));page.on('console',m=>{if(m.type()==='error'&&/shader|WebGL|GL_INVALID|glb|GLTF/i.test(m.text()))report.errors.push(m.text());});
await page.addInitScript(()=>localStorage.setItem('ocean.save.v1',JSON.stringify({schemaVersion:2,worldSeed:42,mode:'zen',createdAt:0,updatedAt:0,journal:{discoveries:['marina'],mission:'available'}})));
await page.goto(url.href,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__OCEAN_ENGINE__&&!!window.__OCEAN_WORLD__,undefined,{timeout});await page.getByText('Devam Et',{exact:true}).click({timeout});await page.waitForFunction(()=>window.__OCEAN_WORLD__?.getStats()?.initialCoverage,undefined,{timeout});
const pose=await page.evaluate(ids=>{const e=window.__OCEAN_ENGINE__,w=window.__OCEAN_WORLD__,nav=e.harbor?.();let best=null;for(let x=-600;x<=600&&!best;x+=20)for(let z=-600;z<=600;z+=20){const depth=-w.heightAt(x,z);if(depth>=14&&ids.every(id=>!nav.blocked(x,z,0,id))){best={x,z};break;}}if(!best)throw Error('no clear deep water');return best;},ids);
// Real UI path: vessel panel lists the Damen fleet and selects one by click.
await page.getByRole('button',{name:'Zodyak Bot',exact:true}).click({timeout});await page.getByRole('button',{name:/Damen HWB 1003.*10 m/}).click({timeout});await page.waitForFunction(()=>window.__OCEAN_ENGINE__?.getVesselControls().selectedVesselId==='damen_hwb1003',undefined,{timeout});
const listed=await page.evaluate(ids=>ids.filter(id=>[...document.querySelectorAll('button')].some(b=>b.textContent.includes(window.__DAMEN_PROFILE__(id).spec.name))),ids);assert.equal(listed.length,10,'panel lists '+listed);
await page.getByRole('button',{name:'Paneli Kapat',exact:true}).click({timeout});console.log('PASS UI panel lists 10 Damen vessels and selects by click');
for(const id of ids){
 const info=await page.evaluate(([id,pose])=>{const e=window.__OCEAN_ENGINE__,b=e.buoyancy;e.setSeaState({simulationSpeed:1,significantWaveHeight:.5,swellHeight:.3,windSpeed:4},false);b.placeZodiac(b.zodiac.position.clone().set(pose.x,0,pose.z),0,e.getWaterHeight(pose.x,pose.z));const ok=e.selectVessel(id);e.updateVesselControls({vesselVisible:true,drivingVessel:true,chaseCamera:true,throttle:0,rudder:0,cruiseEnabled:false});return {ok,sel:e.getVesselControls().selectedVesselId,name:b.zodiac.name,mass:b.zodiac.mass,points:b.zodiac.points.length,model:!!b.damenModels.get(id)?.group.visible};},[id,pose]);
 assert.equal(info.sel,id,id+' not selected');assert.ok(info.model,id+' model hidden');
 if(id==='damen_csd450')await page.waitForFunction(()=>window.__OCEAN_ENGINE__.buoyancy.damenModels.get('damen_csd450')?.getDebugState().glbLoaded,undefined,{timeout:120000});
 await page.waitForTimeout(2500);
 const settle=await page.evaluate(()=>{const b=window.__OCEAN_ENGINE__.buoyancy.zodiac;return {y:b.position.y,vy:b.linearVelocity.y};});
 await page.screenshot({path:`qa-results/damen-fleet/${id}${process.env.DAMEN_MOBILE?'-mobile':''}.jpg`,type:'jpeg',quality:70});
 await page.evaluate(()=>window.__OCEAN_ENGINE__.cameraController.resetChaseOrbit(1.3,.1,.8));await page.waitForTimeout(1500);
 await page.screenshot({path:`qa-results/damen-fleet/${id}-side${process.env.DAMEN_MOBILE?'-mobile':''}.jpg`,type:'jpeg',quality:70});
 await page.evaluate(()=>window.__OCEAN_ENGINE__.cameraController.resetChaseOrbit(.2,.08,1));
 if(process.env.DAMEN_MOBILE||process.env.DAMEN_SHOTS){report.results.push({id,...info,settle});continue;}
 const {run,turn}=await page.evaluate(id=>{const e=window.__OCEAN_ENGINE__,b=e.buoyancy,p=b.zodiac,d=b.damenModels.get(id).spec;
  const trial=(thr,rud,secs,A)=>{const body={...p,position:p.position.clone().set(0,.09,0),quaternion:p.quaternion.clone().identity(),linearVelocity:p.linearVelocity.clone().set(0,0,0),angularVelocity:p.angularVelocity.clone().set(0,0,0),emaState:undefined};let t=0,finite=true,maxP=0,maxR=0;const dt=1/120;const sampler=(x,z,out)=>{const ph=.12*z-1.1*t,h=A*Math.sin(ph);out.height=h;out.normal.set(0,1,-A*.12*Math.cos(ph)).normalize();out.displacement.set(0,h,0);out.velocity.set(0,-A*1.1*Math.cos(ph),0);out.jacobian=1;return out;};
   const prof=window.__DAMEN_PROFILE__?.(id);for(let i=0;i<secs*120;i++){t+=dt;b.integrateBody(body,dt,sampler,1025,thr,rud,prof.thrust,prof.yawTorque,undefined,t,id);const q=body.quaternion;maxP=Math.max(maxP,Math.abs(Math.asin(Math.max(-1,Math.min(1,2*(q.w*q.x-q.y*q.z))))*57.3));maxR=Math.max(maxR,Math.abs(Math.asin(Math.max(-1,Math.min(1,2*(q.w*q.z+q.x*q.y))))*57.3));finite&&=[...body.position.toArray(),...body.quaternion.toArray(),...body.linearVelocity.toArray()].every(Number.isFinite);if(!finite)break;}
   return {speedKn:body.linearVelocity.length()/.5144,y:body.position.y,finite,maxP,maxR,yawRate:body.angularVelocity.y*57.3,target:d.knots};};
  return {run:trial(1,0,120,.4),turn:trial(.6,1,60,.4)};},id);
 report.results.push({id,...info,settle,run,turn});
 const fails=[];const soft=(c,m)=>{if(!c)fails.push(m)};soft(run.finite&&turn.finite,id+' non-finite state');soft(run.speedKn>run.target*.6&&run.speedKn<run.target*1.15,id+' speed '+run.speedKn+' vs '+run.target);soft(run.maxP<25&&run.maxR<30&&turn.maxR<35,id+' unstable');soft(Math.abs(turn.yawRate)>.3,id+' no turn');
 report.fails=(report.fails||[]).concat(fails);console.log(fails.length?'FAIL':'PASS',id,JSON.stringify({kn:+run.speedKn.toFixed(1),target:run.target,y:+run.y.toFixed(2),pitch:+run.maxP.toFixed(1),roll:+turn.maxR.toFixed(1),yaw:+turn.yawRate.toFixed(1)}));
}
await page.close();}finally{await browser.close();await writeFile('qa-results/damen-fleet/report'+(process.env.DAMEN_MOBILE?'-mobile':'')+'.json',JSON.stringify(report,null,2));}
assert.deepEqual(report.errors,[]);assert.deepEqual(report.fails||[],[]);console.log(report.results.length+'/10 Damen vessels selected, rendered and driven');
