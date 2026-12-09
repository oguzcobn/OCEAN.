import * as assert from 'node:assert/strict';
import { deckFittings, helmFittings, helmGauges, gaugeTarget, smoothGauge, fittingTriangles, DETAIL_TRIANGLE_BUDGET, type DetailVessel } from '../src/engine/VesselDetailLayout';
const ids: DetailVessel[]=['zodiac','mahogany_launch','cargo_ship'];
let passed=0;
function check(name:string, fn:()=>void){fn();passed++;console.log('PASS',name);}
check('deterministic fittings on all three original hulls',()=>{for(const id of ids)assert.deepEqual(deckFittings(id),deckFittings(id));});
check('all fittings finite and positive, valid PBR instance colors',()=>{for(const id of ids)for(const f of [...deckFittings(id),...helmFittings(helmGauges(id))]){assert.ok([...f.position,...f.rotation,...f.size].every(Number.isFinite));assert.ok(f.size.every(n=>n>0));assert.ok(Number.isInteger(f.color)&&f.color>=0&&f.color<=0xffffff);}});
check('bounded triangle and draw-call budget',()=>{for(const id of ids){const g=helmGauges(id),d=deckFittings(id),h=helmFittings(g);const triangles=[...d,...h].reduce((s,f)=>s+fittingTriangles(f),0)+g.length*12;const batches=[d,h].reduce((s,f)=>s+new Set(f.map(x=>x.primitive+x.finish)).size,0)+(g.length?1:0);assert.ok(triangles<=DETAIL_TRIANGLE_BUDGET);assert.ok(batches<=8);console.log(id,{instances:d.length+h.length+g.length,triangles,batches});}});
check('two gauges per small vessel, none on solid cargo bridge',()=>{assert.equal(helmGauges('zodiac').length,2);assert.equal(helmGauges('mahogany_launch').length,2);assert.equal(helmGauges('cargo_ship').length,0);});
check('dials fit original dashboard rear-face dimensions',()=>{for(const [id,w,h,depth] of [['zodiac',.56,.28,.16],['mahogany_launch',1.56,.28,.26]] as const)for(const g of helmGauges(id)){assert.ok(Math.abs(g.x)+g.radius<w/2);assert.ok(Math.abs(g.y)+g.radius<h/2);assert.equal(g.z,-depth/2);}});
check('gauge targets reflect actual speed magnitude and throttle magnitude',()=>{assert.equal(gaugeTarget('speed',0,1,'zodiac'),0);assert.ok(Math.abs(gaugeTarget('speed',6,0,'zodiac')-6*1.943844/12)<1e-10);assert.equal(gaugeTarget('throttle',0,-.5,'mahogany_launch'),.5);assert.equal(gaugeTarget('throttle',0,2,'zodiac'),1);});
check('invalid controls never inject NaN and invalid dt cannot advance',()=>{assert.equal(gaugeTarget('speed',NaN,0,'zodiac'),0);assert.equal(gaugeTarget('throttle',0,Infinity,'zodiac'),0);assert.equal(smoothGauge(.4,1,NaN),.4);assert.equal(smoothGauge(.4,1,-1),.4);assert.ok(Number.isFinite(smoothGauge(NaN,Infinity,1)));});
check('gauge response independent of 30/60/120 Hz',()=>{for(const hz of [30,60,120]){let s=0;for(let i=0;i<hz;i++)s=smoothGauge(s,1,1/hz);assert.ok(Math.abs(s-(1-Math.exp(-1/.16)))<1e-10);}});
check('large frame clamp and return to zero',()=>{assert.equal(smoothGauge(0,1,10),smoothGauge(0,1,.1));let s=1;for(let i=0;i<120;i++)s=smoothGauge(s,0,1/60);assert.ok(s<.00001);});
console.log(`${passed}/9 Stage 06 layout and gauge CPU checks passed`);
