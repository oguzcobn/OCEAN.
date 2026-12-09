/** Real in-browser isolated gameplay physics trials, not real vessel certification. */
import { chromium } from 'playwright';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const url = new URL(process.env.OCEAN_QA_URL || 'http://127.0.0.1:4173/');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname),'Local preview only');
const report={version:JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).version,results:[],errors:[],scope:'Isolated actual in-browser hull integrator, synthetic water, not measured sea trials or FPS validation'};
const browser=await chromium.launch({headless:process.env.OCEAN_HEADLESS!=='0'});
try {
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 page.on('pageerror',e=>report.errors.push(String(e)));
 await page.goto(url.href,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>!!window.__OCEAN_ENGINE__,undefined,{timeout:60000});
 report.results=await page.evaluate(()=>{
  const b=window.__OCEAN_ENGINE__.buoyancy, results=[];
  if(!b||typeof b.integrateBody!=='function')throw Error('BuoyancyPhysics missing');
  for(const id of ['zodiac','mahogany_launch','cargo_ship']){
   b.setSelectedVessel(id); const p=b.zodiac;
   for(const hz of [30,60,120])for(const scenario of ['calm','turn','swell']){
    const body={...p,position:p.position.clone().set(0,.09,0),quaternion:p.quaternion.clone().identity(),linearVelocity:p.linearVelocity.clone().set(0,0,0),angularVelocity:p.angularVelocity.clone().set(0,0,0),emaState:undefined};
    let t=0,maxSpeed=0,maxHeave=0,maxTilt=0,finite=true,maxNormError=0;
    const sampler=(x,z,out)=>{const k=.18,w=1.3,A=scenario==='swell'?.5:0,phase=k*z-w*t,h=A*Math.sin(phase);out.height=h;out.normal.set(0,1,-A*k*Math.cos(phase)).normalize();out.displacement.set(0,h,0);out.velocity.set(0,-A*w*Math.cos(phase),0);out.jacobian=1;return out;};
    const n=Math.ceil((1/hz)*60),dt=1/hz/n;
    for(let i=0;i<8*hz*n;i++){
      t+=dt; const throttle=scenario==='calm'?0: .6,rudder=scenario==='turn'&&t>2?.5:0;
      b.integrateBody(body,dt,sampler,1025,throttle,rudder,id==='cargo_ship'?340000:id==='mahogany_launch'?8400:3450,id==='cargo_ship'?2450000:id==='mahogany_launch'?2650:1220,undefined,t,id);
      finite&&=[...body.position.toArray(),...body.quaternion.toArray(),...body.linearVelocity.toArray(),...body.angularVelocity.toArray()].every(Number.isFinite);
      if(!finite)break;
      maxSpeed=Math.max(maxSpeed,body.linearVelocity.length());maxHeave=Math.max(maxHeave,Math.abs(body.position.y));maxTilt=Math.max(maxTilt,body.angularVelocity.length());maxNormError=Math.max(maxNormError,Math.abs(body.quaternion.length()-1));
    }
    results.push({id,hz,scenario,ok:finite&&maxNormError<1e-5&&maxSpeed<=(id==='cargo_ship'?8.6:13.5)+1e-6,maxSpeed,maxHeave,maxAngularRate:maxTilt,maxNormError,position:body.position.toArray(),finalSpeed:body.linearVelocity.length()});
   }
  }
  return results;
 });
} catch(e){report.errors.push(String(e));}
finally {await browser.close();await mkdir('qa-results',{recursive:true});await writeFile('qa-results/stage04-maritime.json',JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));if(report.errors.length||report.results.length!==27||report.results.some(r=>!r.ok))process.exitCode=1;
