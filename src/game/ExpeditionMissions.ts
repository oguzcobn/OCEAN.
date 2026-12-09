import type { SaveGame } from './types';
import type { PointOfInterest, WorldLayout } from './world/types';
import type { Berth } from './world/structures/types';

export const REGION_COVES = ['cove_region_cedar', 'cove_region_red_cliffs', 'cove_region_pearl'] as const;
export const EXPEDITIONS = {
  island_hopping: { title: 'Üç koy, bir yolculuk', description: 'Üç uzak bölgenin koylarını ziyaret et.', xp: 180 },
  lighthouse_photo: { title: 'Fener hatırası', description: 'Fenerin 350 m yakınında bir oyun içi fotoğraf çek.', xp: 80 },
  return_cargo: { title: 'Dönüş yükü', description: 'İkmal iskelesinden yük al, marinaya teslim et.', xp: 120 },
} as const;
export type ExpeditionId = keyof typeof EXPEDITIONS;
export interface ExpeditionProgress {
  active: ExpeditionId | null;
  visited: string[];
  loaded: boolean;
  completed: ExpeditionId[];
}
export type BoatPosition = {x: number; z: number};
const empty = (): ExpeditionProgress => ({active:null,visited:[],loaded:false,completed:[]});
const isId = (v:unknown): v is ExpeditionId => typeof v === 'string' && Object.hasOwn(EXPEDITIONS,v);
const isCove = (v:unknown): v is string => typeof v === 'string' && (REGION_COVES as readonly string[]).includes(v);
const unique = (a:unknown[]) => new Set(a).size === a.length;
export function validateExpedition(value:unknown): ExpeditionProgress|null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const p=value as Record<string,unknown>;
  if (!(p.active === null || isId(p.active)) || !Array.isArray(p.visited) || !p.visited.every(isCove) || !unique(p.visited) ||
      typeof p.loaded !== 'boolean' || !Array.isArray(p.completed) || !p.completed.every(isId) || !unique(p.completed)) return null;
  if ((isId(p.active) && p.completed.includes(p.active)) || (p.active !== 'island_hopping' && p.visited.length) ||
      p.visited.length >= REGION_COVES.length || (p.active !== 'return_cargo' && p.loaded)) return null;
  return { active:p.active as ExpeditionId|null, visited:[...p.visited],loaded:p.loaded,completed:[...p.completed] };
}
export const expeditionProgress = (save:SaveGame):ExpeditionProgress => save.journal.expedition ?? empty();
export function availableExpedition(id:ExpeditionId, layout:WorldLayout):boolean {
  const has=(key:string,kind:string)=>layout.pois.some(p=>p.id===key&&p.kind===kind);
  switch(id){
    case 'island_hopping': return REGION_COVES.every(key=>has(key,'cove'));
    case 'lighthouse_photo': return layout.pois.some(p=>p.kind==='lighthouse');
    case 'return_cargo': return layout.pois.some(p=>p.kind==='marina')&&layout.pois.some(p=>p.kind==='supply_landing');
    default:return false;
  }
}
export function acceptExpedition(save:SaveGame,layout:WorldLayout,id:ExpeditionId):SaveGame {
  const p=expeditionProgress(save);
  if(save.worldSeed!==layout.seed||p.active||p.completed.includes(id)||!availableExpedition(id,layout))return save;
  return withProgress(save,{...p,active:id,visited:[],loaded:false});
}
export function cancelExpedition(save:SaveGame):SaveGame {
  const p=expeditionProgress(save);
  return p.active?withProgress(save,{...p,active:null,visited:[],loaded:false}):save;
}
function withProgress(save:SaveGame,p:ExpeditionProgress):SaveGame {
  return {...save,journal:{...save.journal,expedition:p}};
}
function complete(save:SaveGame,p:ExpeditionProgress,id:ExpeditionId):SaveGame {
  const next=withProgress(save,{active:null,visited:[],loaded:false,completed:[...p.completed,id]});
  if(save.mode!=='career')return next;
  const xp=Math.min(Number.MAX_SAFE_INTEGER,(save.career?.xp??0)+EXPEDITIONS[id].xp);
  return {...next,career:{...save.career,xp,level:Math.max(save.career?.level??1,1+Math.floor(xp/250))}};
}
const finitePosition = (p:BoatPosition|null):p is BoatPosition => !!p&&Number.isFinite(p.x)&&Number.isFinite(p.z);
export function distanceTo(boat:BoatPosition,target:BoatPosition):number {return Math.hypot(target.x-boat.x,target.z-boat.z);}
export function bearingTo(boat:BoatPosition,target:BoatPosition):number {return (Math.round(Math.atan2(target.x-boat.x,target.z-boat.z)*180/Math.PI)+360)%360;}
export function expeditionTarget(save:SaveGame,layout:WorldLayout):PointOfInterest|undefined {
  if(save.worldSeed!==layout.seed)return undefined;
  const p=expeditionProgress(save);
  if(p.active==='island_hopping')return REGION_COVES.filter(id=>!p.visited.includes(id)).map(id=>layout.pois.find(q=>q.id===id)).find(Boolean);
  if(p.active==='lighthouse_photo')return layout.pois.find(q=>q.kind==='lighthouse');
  if(p.active==='return_cargo')return layout.pois.find(q=>q.kind===(p.loaded?'marina':'supply_landing'));
}
export function canTakeExpeditionPhoto(save:SaveGame,layout:WorldLayout,boat:BoatPosition|null):boolean {
  return save.worldSeed===layout.seed&&expeditionProgress(save).active==='lighthouse_photo'&&finitePosition(boat)&&
    layout.pois.some(p=>p.kind==='lighthouse'&&distanceTo(boat,p)<=350);
}
export interface ExpeditionResult {save:SaveGame; message?:string}
/** Photo event is sent only after the existing canvas capture returns a PNG. No image bytes in saves. */
export function recordExpedition(save:SaveGame,layout:WorldLayout,boat:BoatPosition|null,site?:Berth['site'],photo=false):ExpeditionResult {
  const p=save.journal.expedition,id=p?.active;
  if(!p||!id||save.worldSeed!==layout.seed||!finitePosition(boat)||!availableExpedition(id,layout))return {save};
  let done=false;
  if(id==='island_hopping'){
    const visited=[...p.visited,...REGION_COVES.filter(key=>!p.visited.includes(key)&&layout.pois.some(q=>q.id===key&&distanceTo(boat,q)<=140))];
    done=visited.length===REGION_COVES.length;
    if(!done&&visited.length!==p.visited.length)return {save:withProgress(save,{...p,visited}),message:`Koy ziyareti · ${visited.length}/3`};
  }else if(id==='lighthouse_photo')done=photo&&canTakeExpeditionPhoto(save,layout,boat);
  else if(id==='return_cargo'){
    if(!p.loaded&&site==='supply')return {save:withProgress(save,{...p,loaded:true}),message:'Dönüş yükü gemide · marinaya bağlan'};
    done=p.loaded&&site==='marina';
  }
  if(!done)return {save};
  return {save:complete(save,p,id),message:`${EXPEDITIONS[id].title} tamamlandı${save.mode==='career'?` · +${EXPEDITIONS[id].xp} XP`:''}`};
}
