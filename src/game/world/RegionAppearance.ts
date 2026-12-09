import type { RegionKind } from './types';

/** A region never changes the original terrain palette/vegetation calculation. */
export function regionalVegetation(region: RegionKind | undefined, density: number): number {
  if(region==='cedar')return Math.min(1,density*1.24+.06);
  if(region==='red_cliffs')return density*.28;
  if(region==='pearl')return density*.68;
  return density;
}

/** Numeric palette index keeps the terrain builder's per-vertex buffer compact. */
export function regionPaletteIndex(region: RegionKind | undefined): number {
  return region === 'cedar' ? 1 : region === 'red_cliffs' ? 2 : region === 'pearl' ? 3 : 0;
}
