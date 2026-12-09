/* Actual extracted step() with mocked model/vector/force integrator; not a hydrodynamic sea trial. */
const fs=require('node:fs'), assert=require('node:assert/strict');
const ts=require(process.env.OCEAN_TYPESCRIPT_PATH||'typescript');
const source=fs.readFileSync('src/engine/BuoyancyPhysics.ts','utf8');
const a=ts.createSourceFile('BuoyancyPhysics.ts',source,ts.ScriptTarget.Latest,true);
const c=a.statements.find(x=>ts.isClassDeclaration(x)&&x.name.text==='BuoyancyPhysics');
const method=c.members.find(x=>x.name?.getText(a)==='step').getText(a);
const compiled=ts.transpileModule('class Step { '+method+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const dynamicsSource=fs.readFileSync('src/engine/MaritimeDynamics.ts','utf8');
const dynamicsCode=ts.transpileModule(dynamicsSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const dynamics={};new Function('exports',dynamicsCode)(dynamics);
const vec={set(){return this},applyQuaternion(){return this},copy(){return this}};
const Step=new Function(...Object.keys(dynamics),'_forward',compiled+'\nreturn Step;')(...Object.values(dynamics),vec);
function make(){let o=new Step(),calls=[],visuals=[];Object.assign(o,{selectedVesselId:'cargo_ship',fixedDt:1/60,helm:new dynamics.HelmActuators(),tugActuators:{reset(){}},lastEffectiveThrottle:0,zodiac:{active:true,position:{},quaternion:{},linearVelocity:{x:1,z:1,dot(){return 0}},angularVelocity:{y:1},mesh:{position:vec,quaternion:vec}},prevRenderPos:vec,prevRenderQuat:vec,cargoShipModel:{updateVisuals(...a){visuals.push(a)}},integrateBody(...a){calls.push(a)}});return {o,calls,visuals};}
const input={throttle:1,rudder:1,cruiseEnabled:true,cruiseThrottle:.4,drivingVessel:true,seawaterDensity:1025};
let {o,calls,visuals}=make();o.step(.05,()=>{},input);assert.equal(calls.length,3);assert.ok(calls.every(a=>a[1]<=1/60));assert.ok(calls[0][4]<calls[2][4]);assert.equal(visuals[0][2],calls[2][4]);assert.equal(o.lastEffectiveThrottle,calls[2][4]);console.log('PASS actual step: bounded substeps and shared applied throttle');
calls.length=0;o.step(.016,()=>{},input,undefined,true);assert.equal(o.lastEffectiveThrottle,0);assert.equal(calls[0][4],0);assert.equal(calls[0][5],0);assert.ok(o.zodiac.linearVelocity.x<1);console.log('PASS actual step: immediate neutral and brake damping');
o.step(.016,()=>{},input);o.zodiac.active=false;assert.equal(o.step(.016,()=>{},input),0);assert.equal(o.helm.throttle,0);assert.equal(o.helm.rudder,0);console.log('PASS actual step: hidden vessel clears actuator state');
({o,calls,visuals}=make());o.step(NaN,()=>{},input);assert.equal(calls.length,0);assert.equal(visuals.length,0);o.step(1,()=>{}, {...input,throttle:NaN,rudder:Infinity,seawaterDensity:NaN,cruiseEnabled:false});assert.equal(calls.length,3);assert.ok(calls.every(a=>a[3]===1025&&a[4]===0&&a[5]===0));assert.equal(visuals[0][0],.05);console.log('PASS actual step: invalid inputs and long frame guarded');
({o,calls}=make());o.step(.016,()=>{}, {...input,throttle:0});assert.ok(calls[0][4]>0&&calls[0][4]<.4);console.log('PASS actual step: cruise remains available');
console.log('5/5 mocked step integration checks passed');
