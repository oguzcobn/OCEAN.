import { GameModeManager } from '../src/game/GameModeManager';
import { SAVE_KEY } from '../src/game/SaveValidation';
import { generateLegacyWorldLayout, generateWorldLayout } from '../src/game/world/WorldLayout';
import { expandWorldLayout } from '../src/game/world/WorldRegions';
import { TerrainField } from '../src/game/world/TerrainField';
import { planStructures } from '../src/game/world/structures/StructurePlanner';
import { collectChunkSites, extensionVisible } from '../src/game/world/ChunkIndex';
import { regionalVegetation, regionPaletteIndex } from '../src/game/world/RegionAppearance';
import type { TerrainSample } from '../src/game/world/types';
const seeds=[0,1,42,123456,987654321,2026,0xffffffff,...Array.from({length:20},(_,i)=>200+i)];
let passed=0,total=0;
const ok=(v:unknown,msg='assertion failed')=>{if(!v)throw new Error(msg);};
const eq=(a:unknown,b:unknown,msg='values differ')=>ok(JSON.stringify(a)===JSON.stringify(b),msg);
function check(name:string,f:()=>void){total++;try{f();passed++;console.log('PASS',name);}catch(e){console.error('FAIL',name,e);}}
const cases=seeds.map(seed=>{const base=generateLegacyWorldLayout(seed), expanded=expandWorldLayout(base);return {seed,base,expanded,legacyField:new TerrainField(seed,base.islands,base.bays),field:new TerrainField(seed,expanded.islands,expanded.bays)};});
check('27 seeds: deterministic additive generation and no mutation',()=>{for(const {seed,base,expanded} of cases){eq(generateWorldLayout(seed),expanded);eq(expandWorldLayout(expanded),expanded);const before=JSON.stringify(base);expandWorldLayout(base);ok(JSON.stringify(base)===before);}});
check('27 seeds: exactly three islands, three coves and six new POIs',()=>{for(const {base,expanded} of cases){ok(expanded.islands.length===base.islands.length+3);ok(expanded.bays.length===base.bays.length+3);ok(expanded.pois.length===base.pois.length+6);ok(new Set(expanded.pois.map(p=>p.id)).size===expanded.pois.length);}});
check('27 seeds: legacy island, bay, POI IDs and all coordinates unchanged',()=>{for(const {base,expanded} of cases){eq(expanded.islands.slice(0,base.islands.length),base.islands);eq(expanded.bays.slice(0,base.bays.length),base.bays);eq(expanded.pois.slice(0,base.pois.length),base.pois);}});
check('27 seeds: legacy structure plans identical including berths and marks',()=>{for(const {seed,base,expanded,legacyField,field} of cases)eq(planStructures(base,legacyField,seed),planStructures(expanded,field,seed),`seed ${seed}`);});
check('27 seeds: terrain and vegetation unchanged at 900 legacy-bounds sample points each',()=>{const a:TerrainSample={height:0,cliff:0,vegetation:0},b={...a};for(const {seed,base,legacyField,field} of cases)for(let j=0;j<30;j++)for(let i=0;i<30;i++){const x=base.minX+(base.maxX-base.minX)*i/29,z=base.minZ+(base.maxZ-base.minZ)*j/29;legacyField.sample(x,z,a);field.sample(x,z,b);eq(a,b,`seed ${seed}, ${x}/${z}`);}});
check('27 seeds: each new cove has a sampled 20m-wide open-water approach',()=>{for(const {seed,expanded,field} of cases)for(const poi of expanded.pois.filter(p=>p.id.startsWith('cove_region_'))){const island=expanded.islands.find(i=>i.id===poi.islandId)!;const dx=Math.cos(poi.facing),dz=Math.sin(poi.facing);for(let d=-20;d<=island.radius*2.6;d+=4)for(const side of [-10,0,10])ok(field.height(poi.x+dx*d-dz*side,poi.z+dz*d+dx*side)<=-3.49,`seed ${seed}, ${poi.id}, ${d}`);}});
check('27 seeds: no new region at start, no duplicate chunk coordinates',()=>{for(const {expanded} of cases){const cells=collectChunkSites(expanded.islands,500);ok(new Set(cells.map(c=>`${c.ix}:${c.iz}`)).size===cells.length);for(const c of cells.filter(c=>c.extensionOnly)){const d=Math.hypot(Math.max(c.ix*500,0,-(c.ix+1)*500),Math.max(c.iz*500,0,-(c.iz+1)*500));ok(!extensionVisible(d,false));}}});
check('27 seeds: sparse chunk enumeration matches original rectangle algorithm',()=>{for(const {base} of cases){const expected:string[]=[];for(let z=Math.floor(base.minZ/500);z<=Math.floor(base.maxZ/500);z++)for(let x=Math.floor(base.minX/500);x<=Math.floor(base.maxX/500);x++)if(base.islands.some(i=>i.maxX>=x*500&&i.minX<=(x+1)*500&&i.maxZ>=z*500&&i.minZ<=(z+1)*500))expected.push(`${x}:${z}`);eq(collectChunkSites(base.islands,500).map(c=>`${c.ix}:${c.iz}`),expected);}});
check('region load/unload hysteresis and mixed chunk ownership',()=>{ok(extensionVisible(5999,false));ok(!extensionVisible(6000,false));ok(extensionVisible(7499,true));ok(!extensionVisible(7500,true));const {expanded}=cases[2];const i=expanded.islands.find(i=>i.region)!;const cells=collectChunkSites([i,{...i,region:undefined}],500);ok(cells.every(c=>!c.extensionOnly));});
check('regional vegetation and palette are bounded, original density unchanged',()=>{for(let n=0;n<=100;n++){const d=n/100;ok(regionalVegetation(undefined,d)===d);for(const k of ['cedar','red_cliffs','pearl'] as const){const v=regionalVegetation(k,d);ok(v>=0&&v<=1);}}eq([undefined,'cedar','red_cliffs','pearl'].map(v=>regionPaletteIndex(v as any)),[0,1,2,3]);});
check('new cove discovery persists once without changing legacy career XP or mission',()=>{
  const storage=new Map<string,string>();
  Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}}});
  try {
    const layout=generateWorldLayout(42), poi=layout.pois.find(p=>p.id.startsWith('cove_region_'))!;
    storage.set(SAVE_KEY,JSON.stringify({schemaVersion:2,worldSeed:42,mode:'career',createdAt:0,updatedAt:0,career:{xp:250,level:2},journal:{discoveries:['marina'],mission:'pickup'}}));
    const gm=new GameModeManager();gm.continueVoyage();gm.recordVoyage(layout,poi);gm.recordVoyage(layout,poi);
    const next=new GameModeManager();next.continueVoyage();const save=next.getActiveSave()!;
    eq(save.journal.discoveries,['marina',poi.id]);eq(save.journal.mission,'pickup');eq(save.career,{xp:250,level:2});
  }finally{Reflect.deleteProperty(globalThis,'window');}
});
console.log(`${passed}/${total} Stage 05 CPU checks passed (${seeds.length} seeds)`);if(passed!==total)throw Error('Stage 05 regression failed');
