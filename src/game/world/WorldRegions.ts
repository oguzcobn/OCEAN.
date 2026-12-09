import { TerrainField } from './TerrainField';
import { deriveSeed, mulberry32, rangeOf } from './rng';
import type { BaySpec, IslandBlob, IslandSpec, PointOfInterest, WorldLayout } from './types';

/** Independent regional seed: never consumes the original archipelago's random sequence. */
const REGIONS = [
  { kind: 'cedar', name: 'Sedir Adası', cove: 'Sedir Koyu', radius: 470, peak: 150, cliff: -0.22, bay: 115, depth: 8, beach: 100 },
  { kind: 'red_cliffs', name: 'Kızıl Burun', cove: 'Kayalık Koy', radius: 380, peak: 210, cliff: 0.48, bay: 100, depth: 9, beach: 40 },
  { kind: 'pearl', name: 'İnci Adası', cove: 'İnci Lagünü', radius: 420, peak: 52, cliff: -0.45, bay: 130, depth: 7, beach: 150 },
] as const;

type Bounds = Pick<IslandSpec, 'minX'|'maxX'|'minZ'|'maxZ'>;
function separated(a: Bounds, b: Bounds, gap = 500): boolean {
  return a.maxX + gap < b.minX || a.minX - gap > b.maxX || a.maxZ + gap < b.minZ || a.minZ - gap > b.maxZ;
}
function blob(x:number,z:number,radius:number,peak:number,stretch:number,angle:number): IslandBlob {
  return {x,z,radius,peak,stretch,cosA:Math.cos(angle),sinA:Math.sin(angle)};
}
function bounds(blobs: IslandBlob[]): Bounds {
  const box = {minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity};
  for (const b of blobs) {
    const pad = b.radius*1.6 + Math.min(b.radius*.28,280);
    box.minX=Math.min(box.minX,b.x-pad); box.maxX=Math.max(box.maxX,b.x+pad);
    box.minZ=Math.min(box.minZ,b.z-pad); box.maxZ=Math.max(box.maxZ,b.z+pad);
  }
  return box;
}

/** Additive, bounded expansion. Existing island objects, POIs and bay coordinates are untouched.
 * A rejected site is never forced into the world. Each cove must have a sampled open-water approach.
 */
export function expandWorldLayout(base: WorldLayout): WorldLayout {
  if (base.islands.some(i=>i.region)) return base;
  const islands = [...base.islands], bays = [...base.bays], pois = [...base.pois];
  const occupied: Bounds[] = [base, ...islands, ...bays];
  for (let index=0;index<REGIONS.length;index++) {
    const p = REGIONS[index];
    const rng = mulberry32(deriveSeed(base.seed, 5100+index));
    const startAngle = rng()*Math.PI*2;
    // Search a finite annulus, widening only if the old archipelago blocks a candidate.
    for (let attempt=0;attempt<72;attempt++) {
      const theta=startAngle+attempt*2.399963229728653;
      const distance=7900+Math.floor(attempt/12)*700+rangeOf(rng,0,350);
      const x=Math.cos(theta)*distance,z=Math.sin(theta)*distance;
      const radius=p.radius*rangeOf(rng,.92,1.08), peak=p.peak*rangeOf(rng,.88,1.12);
      const ridge=theta+rangeOf(rng,-.8,.8);
      const blobs=[blob(x,z,radius,peak,1.15,ridge),
        blob(x+Math.cos(ridge)*radius*.48,z+Math.sin(ridge)*radius*.48,radius*.55,peak*.64,1.35,ridge+.4)];
      const box=bounds(blobs);
      const nearest=Math.hypot(Math.max(box.minX,0,-box.maxX),Math.max(box.minZ,0,-box.maxZ));
      if (nearest<6800 || occupied.some(b=>!separated(box,b))) continue;
      const island: IslandSpec={id:`region_${p.kind}`,name:p.name,kind:'small',region:p.kind,x,z,radius,peak,blobs,cliffBias:p.cliff,...box};
      const field=new TerrainField(base.seed,[island]);
      let chosen: {bay:BaySpec;poi:PointOfInterest}|null=null;
      // Prefer the coast facing the original archipelago; try 16 angular alternatives.
      for (let k=0;k<16&&!chosen;k++) {
        const a=theta+Math.PI+k*Math.PI/8, dx=Math.cos(a), dz=Math.sin(a);
        let crossing=-1, prev=field.height(x,z)>0;
        for(let d=8;d<=radius*2.4;d+=8) {
          const land=field.height(x+dx*d,z+dz*d)>0;
          if(prev&&!land)crossing=d-4;
          prev=land;
        }
        if(crossing<0)continue;
        // Centre just seaward of the original coast. Carve an open cove, not an enclosed cave.
        const cx=x+dx*(crossing+p.bay*.12),cz=z+dz*(crossing+p.bay*.12);
        const pad=p.bay+p.beach+20;
        const bay:BaySpec={id:`bay_region_${p.kind}`,kind:'cove',islandId:island.id,x:cx,z:cz,radius:p.bay,depth:p.depth,
          entranceX:cx,entranceZ:cz,channelHalfWidth:0,edgeWidth:40,beachWidth:p.beach,rimLow:p.kind==='red_cliffs'?.38:.12,
          minX:cx-pad,maxX:cx+pad,minZ:cz-pad,maxZ:cz+pad};
        if(occupied.some(b=>!separated(bay,b)))continue;
        const testField=new TerrainField(base.seed,[...islands,island],[...bays,bay]);
        let clear=true;
        for(let d=-20;d<=radius*2.6&&clear;d+=4)for(const side of [-10,0,10]) {
          if(testField.height(cx+dx*d-dz*side,cz+dz*d+dx*side)>-3.5){clear=false;break;}
        }
        if(!clear)continue;
        chosen={bay,poi:{id:`cove_region_${p.kind}`,kind:'cove',name:p.cove,x:cx,z:cz,facing:a,islandId:island.id}};
      }
      if(!chosen)continue;
      const endX=chosen.poi.x+Math.cos(chosen.poi.facing)*radius*2.6;
      const endZ=chosen.poi.z+Math.sin(chosen.poi.facing)*radius*2.6;
      // Reserve the approach so subsequent regions cannot block it.
      const approach={minX:Math.min(chosen.poi.x,endX)-40,maxX:Math.max(chosen.poi.x,endX)+40,
        minZ:Math.min(chosen.poi.z,endZ)-40,maxZ:Math.max(chosen.poi.z,endZ)+40};
      islands.push(island); bays.push(chosen.bay); occupied.push(box,chosen.bay,approach);
      pois.push({id:`island_${island.id}`,kind:'island',name:island.name,x,z,facing:0,islandId:island.id},chosen.poi);
      break;
    }
  }
  return {...base,islands,bays,pois,
    minX:Math.min(base.minX,...islands.map(i=>i.minX)),maxX:Math.max(base.maxX,...islands.map(i=>i.maxX)),
    minZ:Math.min(base.minZ,...islands.map(i=>i.minZ)),maxZ:Math.max(base.maxZ,...islands.map(i=>i.maxZ))};
}

