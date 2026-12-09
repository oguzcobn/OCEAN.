import type { SaveGame } from './types';
import type { WorldLayout } from './world/types';

// Fictional, deliberately relaxed game balancing; not a real fishing or dive guide.
export const FISH = { sardine: 'Sardalya', sea_bass: 'Levrek', sea_bream: 'Çipura', mackerel: 'Uskumru' } as const;
export type FishId = keyof typeof FISH;
const species = Object.keys(FISH) as FishId[];
export interface MarineLog { catches: Record<FishId, number>; surveyed: string[] }
export const emptyMarineLog = (): MarineLog => ({ catches: { sardine:0, sea_bass:0, sea_bream:0, mackerel:0 }, surveyed:[] });
export const marineLog = (save: SaveGame): MarineLog => save.journal.marine ?? emptyMarineLog();
export const MAX_CATCHES = 9999;
export function validateMarineLog(raw: unknown): MarineLog | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string,unknown>, c = r.catches;
  if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).length !== species.length) return null;
  const counts = c as Record<string,unknown>;
  if (!species.every(id => typeof counts[id] === 'number' && Number.isSafeInteger(counts[id]) && Number(counts[id]) >= 0 && Number(counts[id]) <= MAX_CATCHES)) return null;
  if (!Array.isArray(r.surveyed) || r.surveyed.length > 32 || !r.surveyed.every(id => typeof id === 'string' && /^(hidden_bay|cove_[0-9]+|cove_region_(cedar|red_cliffs|pearl))$/.test(id)) || new Set(r.surveyed).size !== r.surveyed.length) return null;
  return { catches: { ...counts } as Record<FishId,number>, surveyed: [...r.surveyed] };
}
export interface FishingContext { seed:number; x:number; z:number; depth:number; speedKnots:number; throttle:number; vessel:string; visible:boolean; underwater:boolean; cruise:boolean; simulationSpeed:number }
export interface FishingSession { seed:number; vessel:string; x:number; z:number; elapsed:number; wait:number; fish:FishId }
export function fishingEligibility(c: FishingContext | null): string | undefined {
  if (!c || ![c.x,c.z,c.depth,c.speedKnots,c.throttle,c.simulationSpeed].every(Number.isFinite) || !c.visible) return 'Önce tekneni hazırla.';
  if (c.vessel !== 'zodiac' && c.vessel !== 'mahogany_launch' && c.vessel !== 'fishing_vessel') return 'Balıkçılık Zodiac, Mahogany ve Balıkçı Teknesi ile yapılabilir.';
  if (c.underwater) return 'Balıkçılık için yüzey görünümüne dön.';
  if (c.depth < 3 || c.depth > 80) return '3–80 m derinlikte bir kıyı alanı seç.';
  if (c.speedKnots < 0 || c.speedKnots > 1.5 || Math.abs(c.throttle) > .08 || c.cruise) return 'Gazı kapat ve tekneyi yavaşlat.';
  if (c.simulationSpeed <= 0) return 'Simülasyonu devam ettir.';
}
function hash(n:number):number { n=Math.imul(n^(n>>>16),0x45d9f3b); n=Math.imul(n^(n>>>16),0x45d9f3b); return (n^(n>>>16))>>>0; }
export function castFishing(save:SaveGame,c:FishingContext|null):FishingSession|null {
  if(!c || save.worldSeed!==c.seed || fishingEligibility(c))return null;
  const log=marineLog(save), total=species.reduce((a,id)=>a+log.catches[id],0);
  // Spatially stable encounter, different sequence after each recorded catch.
  const h=hash((c.seed^Math.imul(Math.floor(c.x/50),73856093)^Math.imul(Math.floor(c.z/50),19349663)^total)>>>0);
  const pool=(c.depth<15?['sea_bream','sea_bass','sardine']:c.depth<35?['sea_bass','mackerel','sardine']:['mackerel','sardine']) as FishId[];
  const available=pool.filter(id=>log.catches[id]<MAX_CATCHES); if(!available.length)return null;
  const fish=available[h%available.length];
  return {seed:c.seed,vessel:c.vessel,x:c.x,z:c.z,elapsed:0,wait:5+(hash(h^0xa34f)%501)/100,fish};
}
export function advanceFishing(s:FishingSession,c:FishingContext|null,dt:number):FishingSession|null {
  if(!c || !Number.isFinite(c.simulationSpeed) || c.seed!==s.seed || c.vessel!==s.vessel || Math.hypot(c.x-s.x,c.z-s.z)>8 || fishingEligibility({...c,simulationSpeed:1}))return null;
  if(!Number.isFinite(dt)||dt<=0||c.simulationSpeed<=0||s.elapsed>=s.wait)return s;
  return {...s,elapsed:Math.min(s.wait,s.elapsed+Math.min(dt,.25)*c.simulationSpeed)};
}
export function reelFishing(save:SaveGame,s:FishingSession,c:FishingContext|null):SaveGame {
  if(save.worldSeed!==s.seed||s.elapsed<s.wait||!c||fishingEligibility(c)||!advanceFishing(s,c,0))return save;
  const log=marineLog(save);if(log.catches[s.fish]>=MAX_CATCHES)return save;
  return {...save,journal:{...save.journal,marine:{...log,catches:{...log.catches,[s.fish]:log.catches[s.fish]+1}}}};
}
export interface DiveContext { x:number; z:number; y:number; surface:number; floor:number; underwater:boolean; simulationSpeed:number }
export function diveTarget(layout:WorldLayout,c:DiveContext|null) {
  if(!c||!c.underwater||![c.x,c.z,c.y,c.surface,c.floor,c.simulationSpeed].every(Number.isFinite)||c.simulationSpeed<=0)return undefined;
  const depth=c.surface-c.y;
  if(depth<1.5||depth>12||c.y-c.floor<.75)return undefined;
  return layout.pois.filter(p=>(p.kind==='cove'||p.kind==='hidden_bay')&&Math.hypot(p.x-c.x,p.z-c.z)<=100)
    .sort((a,b)=>Math.hypot(a.x-c.x,a.z-c.z)-Math.hypot(b.x-c.x,b.z-c.z))[0];
}
export function surveyDive(save:SaveGame,layout:WorldLayout,c:DiveContext|null):SaveGame {
  if(save.worldSeed!==layout.seed)return save;
  const p=diveTarget(layout,c), log=marineLog(save);
  if(!p||log.surveyed.includes(p.id)||log.surveyed.length>=32)return save;
  return {...save,journal:{...save.journal,marine:{...log,surveyed:[...log.surveyed,p.id]}}};
}
