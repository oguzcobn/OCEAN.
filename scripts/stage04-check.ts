import { HelmActuators, HELM_RESPONSE, finiteClamp, physicsFrameDt, referenceAlpha, referenceRetention, signedRudderAuthority } from '../src/engine/MaritimeDynamics';
import type { VesselId } from '../src/engine/types';
let total = 0, passed = 0;
function check(name: string, f: () => void) { total++; try { f(); passed++; console.log('PASS', name); } catch(e) { console.error('FAIL', name, e); } }
function ok(v: unknown) { if (!v) throw Error('assertion failed'); }
function near(a: number, b: number) { ok(Math.abs(a-b)<1e-9); }
const ids = Object.keys(HELM_RESPONSE) as VesselId[];
check('reference coefficients preserved at 60 Hz',()=>{near(referenceAlpha(.14,1/60),.14);near(referenceRetention(.92,1/60),.92);near(referenceAlpha(.38,1/60),.38);});
check('elapsed-time damping identical at 30/60/120/144 Hz',()=>{for (const hz of [30,60,120,144]) {let v=1;for(let i=0;i<hz;i++)v*=referenceRetention(.92,1/hz);near(v,.92**60);}});
check('elapsed-time smoothing identical at 30/60/120/144 Hz',()=>{for (const hz of [30,60,120,144]) {let v=0;for(let i=0;i<hz;i++)v+=(1-v)*referenceAlpha(.14,1/hz);near(v,1-.86**60);}});
check('nonfinite input and dt are bounded',()=>{for (const v of [NaN,Infinity,-Infinity]){near(finiteClamp(v,-1,1),0);near(physicsFrameDt(v),0);}near(physicsFrameDt(-1),0);near(physicsFrameDt(5),.05);});
check('all hull actuators frame-rate independent',()=>{for(const id of ids)for(const hz of [30,60,120,144]) {const h=new HelmActuators();for(let i=0;i<hz;i++)h.advance(id,1,-1,1/hz,false);near(h.throttle,1-Math.exp(-1/HELM_RESPONSE[id].throttleTau));near(h.rudder,-(1-Math.exp(-1/HELM_RESPONSE[id].rudderTau)));}});
check('cargo reacts slower than wooden launch and RIB',()=>{const a=ids.map(id=>{const h=new HelmActuators();h.advance(id,1,1,.05,false);return h.throttle;});ok(a[0]>a[1]&&a[1]>a[2]);});
check('brake and reset immediately neutralize actuators',()=>{const h=new HelmActuators();h.advance('cargo_ship',1,1,.05,false);h.advance('cargo_ship',1,1,0,true);near(h.throttle,0);near(h.rudder,0);h.advance('zodiac',1,1,.05,false);h.reset();near(h.throttle,0);near(h.rudder,0);});
check('reverse command stays within original limits',()=>{const h=new HelmActuators();for(let i=0;i<500;i++)h.advance('zodiac',-999,999,.016,false);near(h.throttle,-.5);near(h.rudder,1);});
check('stationary unpowered rudder has zero authority',()=>{for(const c of [false,true])near(signedRudderAuthority(0,0,c),0);});
check('powered low-speed and full-flow forward/reverse steering',()=>{for(const c of [false,true]){ok(signedRudderAuthority(0,1,c)>0);ok(signedRudderAuthority(0,-.5,c)<0);near(signedRudderAuthority(8,0,c),1.16);near(signedRudderAuthority(-8,0,c),-1.16);}});
check('continuous bounded steering through zero speed',()=>{for(const c of [false,true])for(const t of [-.5,0,1]){let prev=signedRudderAuthority(-1,t,c);for(let i=1;i<=2000;i++){const n=signedRudderAuthority(-1+i/1000,t,c);ok(Number.isFinite(n)&&Math.abs(n)<=1.160001&&Math.abs(n-prev)<.02);prev=n;}}});
check('steering continuous across neutral throttle',()=>{for(const c of [false,true])for(const v of [-.1,0,.1]){let prev=signedRudderAuthority(v,-.1,c);for(let i=1;i<=200;i++){const n=signedRudderAuthority(v,-.1+i/1000,c);ok(Math.abs(n-prev)<.03);prev=n;}}});
console.log(`${passed}/${total} Stage 04 CPU checks passed`);if(passed!==total)throw Error('Stage 04 regression failed');
