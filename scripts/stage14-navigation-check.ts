import * as a from 'node:assert/strict';
import { VESSEL_CATALOG } from '../src/engine/types';
import { HarborNavigation } from '../src/game/world/HarborNavigation';
import { TerrainField } from '../src/game/world/TerrainField';
import { generateWorldLayout } from '../src/game/world/WorldLayout';
import { planStructures } from '../src/game/world/structures/StructurePlanner';
import { activateEconomy, serviceSite } from '../src/game/CareerEconomy';
let n=0;
for(const seed of [1,42,123456,987654321,2026]){
 const l=generateWorldLayout(seed),field=new TerrainField(seed,l.islands,l.bays),plan=planStructures(l,field,seed);field.pads=plan.pads;field.clearings=plan.clearings;const nav=new HarborNavigation(plan,(x,z)=>field.height(x,z));
 const save=activateEconomy({schemaVersion:2,mode:'career',worldSeed:seed,createdAt:0,updatedAt:0,journal:{discoveries:[],mission:'available'}});
 for(const p of l.pois.filter(p=>p.kind==='marina'||p.kind==='supply_landing')){
  for(const v of VESSEL_CATALOG){let found=false;
   for(let r=150;r<=580&&!found;r+=35)for(let i=0;i<32&&!found;i++){
    const ang=i*Math.PI/16,x=p.x+r*Math.cos(ang),z=p.z+r*Math.sin(ang),depth=-field.height(x,z);
    if(depth<=0||nav.blocked(x,z,0,v.id))continue;
    found=serviceSite(save,l,{seed,vessel:v.id,x,z,depth,speed:0,throttle:0,visible:true,running:true,clear:true})===(p.kind==='marina'?'marina':'supply');
   }
   a.ok(found,`${seed}: ${p.kind}: ${v.id} no valid offshore service zone`);n++;
  }
  console.log('PASS',seed,p.kind,'all 11 vessels have accessible static offshore service water');
 }
}
console.log(`${n}/${n} vessel/site/seed checks; actual terrain and collision logic, not browser or physical route certification`);
