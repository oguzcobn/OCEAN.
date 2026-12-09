import type { IslandSpec } from './types';
export interface ChunkSite { ix:number; iz:number; extensionOnly:boolean }
/** Enumerate only intersected cells, not the empty rectangle between distant islands.
 * Preserve the original z-major traversal, including exact edge-touching cells. */
export function collectChunkSites(islands: readonly IslandSpec[], size: number): ChunkSite[] {
  const cells=new Map<string,ChunkSite>();
  // Original global loop begins at floor(global min); exact lower-bound touches
  // are only included when another island extends the global grid that far.
  const minIx=Math.floor(Math.min(...islands.map(i=>i.minX))/size);
  const minIz=Math.floor(Math.min(...islands.map(i=>i.minZ))/size);
  for(const island of islands) {
    for(let iz=Math.max(minIz,Math.ceil(island.minZ/size)-1);iz<=Math.floor(island.maxZ/size);iz++) {
      for(let ix=Math.max(minIx,Math.ceil(island.minX/size)-1);ix<=Math.floor(island.maxX/size);ix++) {
        const key=`${ix}:${iz}`, prev=cells.get(key);
        if(prev)prev.extensionOnly=prev.extensionOnly&&!!island.region;
        else cells.set(key,{ix,iz,extensionOnly:!!island.region});
      }
    }
  }
  return [...cells.values()].sort((a,b)=>a.iz-b.iz||a.ix-b.ix);
}
/** Avoid loading new outlying regions in the starting scene; retain hysteresis on retreat. */
export function extensionVisible(distance:number, loaded:boolean):boolean {
  return distance < (loaded ? 7500 : 6000);
}
