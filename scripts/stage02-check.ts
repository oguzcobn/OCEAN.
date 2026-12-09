/** Deterministic CPU checks; no browser/GPU measurements. */
import { FrameHistory, AdaptiveRenderScale } from '../src/engine/FramePerformance';
let passed = 0, total = 0;
function ok(v: unknown) { if (!v) throw new Error('Assertion failed'); }
function equal(a: unknown,b: unknown) { if (a !== b) throw new Error(`${a} !== ${b}`); }
function near(a: number | null,b: number) { ok(a !== null && Math.abs(a-b) < 1e-8); }
function test(name: string, fn: () => void) { total++; try { fn(); passed++; console.log(`PASS ${name}`); } catch(e) { console.error(`FAIL ${name}: ${e}`); } }
function feed(c: AdaptiveRenderScale, ms:number, duration:number) { let changes=0; for(let t=0;t<duration;t+=ms) if(c.record(ms)) changes++; return changes; }
test('unmeasured history returns null (no synthetic 60 FPS)',()=>{const h=new FrameHistory();equal(h.snapshot().fps,null);equal(h.snapshot().samples,0);});
test('invalid/non-positive samples are ignored',()=>{const h=new FrameHistory();for(const v of [NaN,Infinity,-1,0])equal(h.record(v),false);equal(h.snapshot().samples,0);});
test('rolling sum replaces oldest sample exactly',()=>{const h=new FrameHistory(3);[10,20,30,40].forEach(v=>h.record(v));near(h.average(),30);equal(h.snapshot().maxFrameTimeMs,40);});
test('actual 2-second stall is not clamped',()=>{const h=new FrameHistory(2);h.record(20);h.record(2000);near(h.average(),1010);equal(h.snapshot().maxFrameTimeMs,2000);near(h.snapshot().low1Fps,.5);});
test('nearest-rank percentiles and slowest 1% mean',()=>{const h=new FrameHistory(120);for(let i=0;i<118;i++)h.record(10);h.record(40);h.record(60);equal(h.snapshot().p95FrameTimeMs,10);equal(h.snapshot().p99FrameTimeMs,40);near(h.snapshot().low1Fps,20);});
test('resume reset clears stale intervals',()=>{const h=new FrameHistory();h.record(2000);h.reset();h.record(16);equal(h.snapshot().samples,1);near(h.average(),16);});
test('manual and software profiles remain unchanged',()=>{const a=new AdaptiveRenderScale(false), b=new AdaptiveRenderScale(true);b.setEnabled(true);equal(feed(a,40,20000),0);equal(feed(b,40,20000),0);near(a.getScale(.9),.9);near(b.getScale(1),.85);});
test('short isolated slow interval does not trigger resolution change',()=>{const c=new AdaptiveRenderScale(false);c.setEnabled(true);equal(feed(c,30,500),0);feed(c,16,2500);near(c.getScale(1),1);});
test('sustained load lowers scale with bound and spaced updates',()=>{const c=new AdaptiveRenderScale(false);c.setEnabled(true);ok(feed(c,30,2500)>0);ok(c.getScale(1)<1);feed(c,30,60000);near(c.getScale(1),.65);near(c.getScale(.75),.5);});
test('recovery requires sustained headroom, disable restores original scale',()=>{const c=new AdaptiveRenderScale(false);c.setEnabled(true);feed(c,30,10000);const low=c.getScale(1);feed(c,10,1000);near(c.getScale(1),low);feed(c,10,10000);ok(c.getScale(1)>low);c.setEnabled(false);near(c.getScale(1),1);});
test('resume resets pressure without changing selected scale',()=>{const c=new AdaptiveRenderScale(false);c.setEnabled(true);feed(c,30,8000);const low=c.getScale(1);c.reset();equal(feed(c,30,500),0);near(c.getScale(1),low);c.reset(true);near(c.getScale(1),1);});
console.log(`${passed}/${total} Stage 02 CPU checks passed`);if(passed!==total) throw new Error('Stage 02 regression failed');
