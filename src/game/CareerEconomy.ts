import { damenRecord } from '../engine/DamenFleet';
import type { VesselId } from '../engine/types';
import type { SaveGame } from './types';
import type { WorldLayout } from './world/types';
import { MOTOR_YACHT } from '../engine/MotorYachtProfile';
import { SAILING_YACHT } from '../engine/SailingYachtProfile';
import { FISHING_VESSEL } from '../engine/FishingVesselProfile';
import { TUGBOAT } from '../engine/TugboatProfile';
import { SUPERYACHT } from '../engine/SuperYachtProfile';
import { MEGAYACHT } from '../engine/MegaYachtProfile';
import { PATROL } from '../engine/PatrolVesselProfile';
import { FEEDER } from '../engine/ContainerFeederProfile';
// Fictional credits and accelerated progression, not market prices or certified fuel curves.
const spec=(price:number,level:number,fuel:number,burn:number,maintenance:number,reward:number)=>({price,level,fuel,burn,maintenance,reward});
const profile=(price:number,level:number,p:{fuelCapacityLiters:number;cruiseFuelLitersPerHour:number;maintenanceClass:number},reward:number)=>spec(price,level,p.fuelCapacityLiters,p.cruiseFuelLitersPerHour,p.maintenanceClass,reward);
export const FLEET_ECONOMY:Record<VesselId,ReturnType<typeof spec>>={
 zodiac:spec(0,1,60,12,1,4500), mahogany_launch:spec(9000,1,120,22,1,6500),
 cargo_ship:spec(155000,4,18000,160,4,36000),motor_yacht:profile(34000,2,MOTOR_YACHT,11000),
 sloop:profile(26000,2,SAILING_YACHT,10000),fishing_vessel:profile(65000,3,FISHING_VESSEL,19000),
 tugboat:profile(240000,5,TUGBOAT,52000),superyacht:profile(380000,6,SUPERYACHT,85000),
 mega_yacht:profile(1000000,8,MEGAYACHT,210000),patrol_vessel:profile(600000,7,PATROL,130000),
 container_feeder:profile(1800000,10,FEEDER,350000),
 ...damenRecord(({spec:d})=>spec(d.price,d.level,d.fuel,d.burn,d.maintenanceClass,d.reward)),
};
export const MAX_CREDITS=1_000_000_000;
export const FUEL_PRICE=3;
export type ServiceSite='marina'|'supply';
export interface OwnedVessel {fuel:number;condition:number;distance:number}
export interface Contract { vessel:VesselId; origin:ServiceSite; loaded:boolean }
export interface EconomyState {version:1; credits:number; owned:Partial<Record<VesselId,OwnedVessel>>; selected:VesselId; contract:Contract|null; delivered:number; earned:number; spent:number}
export interface EconomyContext {seed:number;vessel:VesselId;x:number;z:number;speed:number;throttle:number;visible:boolean;running:boolean;depth:number;clear:boolean;moored?:ServiceSite; tugLoad?:number}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const finite=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const count=(v:unknown):v is number=>finite(v,0,MAX_CREDITS)&&Number.isSafeInteger(v);
export const isVessel=(v:unknown):v is VesselId=>typeof v==='string'&&Object.hasOwn(FLEET_ECONOMY,v);
const isSite=(v:unknown):v is ServiceSite=>v==='marina'||v==='supply';
const initialBoat=(id:VesselId):OwnedVessel=>({fuel:FLEET_ECONOMY[id].fuel,condition:100,distance:0});
export const newEconomy=():EconomyState=>({version:1,credits:15000,owned:{zodiac:initialBoat('zodiac')},selected:'zodiac',contract:null,delivered:0,earned:0,spent:0});
export function validateEconomy(raw:unknown):EconomyState|null{
 if(!record(raw)||raw.version!==1||!count(raw.credits)||!count(raw.delivered)||!count(raw.earned)||!count(raw.spent)||!record(raw.owned)||!isVessel(raw.selected))return null;
 const owned:EconomyState['owned']={};
 for(const [id,b] of Object.entries(raw.owned)){
  if(!isVessel(id)||!record(b)||!finite(b.fuel,0,FLEET_ECONOMY[id].fuel)||!finite(b.condition,0,100)||!finite(b.distance,0,1e12))return null;
  owned[id]={fuel:b.fuel,condition:b.condition,distance:b.distance};
 }
 if(!owned.zodiac||!owned[raw.selected])return null;
 let contract:Contract|null=null;
 if(raw.contract!==null){const c=raw.contract;if(!record(c)||!isVessel(c.vessel)||!owned[c.vessel]||!isSite(c.origin)||typeof c.loaded!=='boolean'||(c.loaded&&raw.selected!==c.vessel))return null;contract={vessel:c.vessel,origin:c.origin,loaded:c.loaded};}
 return {version:1,credits:raw.credits,owned,selected:raw.selected,contract,delivered:raw.delivered,earned:raw.earned,spent:raw.spent};
}
export const economy=(s:SaveGame|null):EconomyState|undefined=>s?.mode==='career'?s.journal.economy:undefined;
export const activateEconomy=(s:SaveGame):SaveGame=>s.mode==='career'&&!economy(s)?withEconomy(s,newEconomy()):s;
function withEconomy(s:SaveGame,e:EconomyState):SaveGame{return {...s,journal:{...s.journal,economy:e}};}
export function maySelect(e:EconomyState|undefined,id:VesselId):boolean{return !e||!!e.owned[id]&&(!e.contract?.loaded||e.contract.vessel===id);}
export function selectOwned(s:SaveGame,id:VesselId):SaveGame{const e=economy(s);return e&&maySelect(e,id)&&e.selected!==id?withEconomy(s,{...e,selected:id}):s;}
export function enginePower(e:EconomyState|undefined,id:VesselId):number{if(!e)return 1;const b=e.owned[id];return !b||b.fuel<=0?0:b.condition<25?.35:1;}
function validContext(s:SaveGame,c:EconomyContext|null):c is EconomyContext{return !!c&&c.seed===s.worldSeed&&c.visible&&c.running&&isVessel(c.vessel)&&[c.x,c.z,c.speed,c.throttle,c.depth].every(Number.isFinite)&&c.speed>=0;}
export function serviceSite(s:SaveGame,layout:WorldLayout|null,c:EconomyContext|null):ServiceSite|undefined{
 if(!layout||layout.seed!==s.worldSeed||!validContext(s,c)||c.speed>1||Math.abs(c.throttle)>.08||(c.tugLoad??0)>.08||!c.clear||c.depth<=0)return;
 // Offshore service launch transfer zone, not a deep-water berth or physical loading crane.
 const p=layout.pois.filter(p=>p.kind==='marina'||p.kind==='supply_landing').filter(p=>Math.hypot(c.x-p.x,c.z-p.z)<=600).sort((a,b)=>Math.hypot(c.x-a.x,c.z-a.z)-Math.hypot(c.x-b.x,c.z-b.z))[0];
 return p?(p.kind==='marina'?'marina':'supply'):undefined;
}
const bounded=(a:number,b:number)=>Math.min(MAX_CREDITS,a+b);
function debit(e:EconomyState,cost:number):EconomyState{return {...e,credits:e.credits-cost,spent:bounded(e.spent,cost)};}
function credit(e:EconomyState,reward:number):EconomyState{return {...e,credits:bounded(e.credits,reward),earned:bounded(e.earned,reward)};}
export function buyVessel(s:SaveGame,id:VesselId,site:ServiceSite|undefined):SaveGame{
 const e=economy(s);if(!e||!isSite(site)||!isVessel(id)||e.owned[id])return s;const p=FLEET_ECONOMY[id];
 if(e.credits<p.price||(s.career?.level??1)<p.level)return s;
 return withEconomy(s,{...debit(e,p.price),owned:{...e.owned,[id]:initialBoat(id)}});
}
export function serviceVessel(s:SaveGame,id:VesselId,site:ServiceSite|undefined,action:'fuel'|'repair'):SaveGame{
 const e=economy(s),b=e?.owned[id];if(!e||!b||e.selected!==id||!isSite(site))return s;const p=FLEET_ECONOMY[id];
 if(action==='fuel'){const add=Math.min(p.fuel-b.fuel,Math.floor(e.credits/FUEL_PRICE));if(add<=0)return s;return withEconomy(s,{...debit(e,Math.ceil(add*FUEL_PRICE)),owned:{...e.owned,[id]:{...b,fuel:Math.min(p.fuel,b.fuel+add)}}});}
 const cost=Math.ceil((100-b.condition)*p.maintenance*12);if(cost<=0||cost>e.credits)return s;
 return withEconomy(s,{...debit(e,cost),owned:{...e.owned,[id]:{...b,condition:100}}});
}
export function rescueFuel(s:SaveGame,c:EconomyContext|null):SaveGame{
 const e=economy(s);if(!e||!validContext(s,c)||c.speed>1||e.selected!==c.vessel||Math.abs(c.throttle)>.08)return s;const b=e.owned[c.vessel],p=FLEET_ECONOMY[c.vessel];
 if(!b||b.fuel>p.fuel*.005)return s;const cost=Math.min(e.credits,Math.ceil(p.fuel*.05*FUEL_PRICE));
 return withEconomy(s,{...debit(e,cost),owned:{...e.owned,[c.vessel]:{...b,fuel:p.fuel*.05}}});
}
export function advanceEconomy(s:SaveGame,c:EconomyContext|null,dt:number):SaveGame{
 const e=economy(s);if(!e||!validContext(s,c)||!finite(dt,0,.5)||dt===0||c.vessel!==e.selected)return s;const b=e.owned[c.vessel];if(!b)return s;
 const load=Math.min(1,Math.max(Math.abs(c.throttle),Number.isFinite(c.tugLoad)?Math.abs(c.tugLoad!):0));const p=FLEET_ECONOMY[c.vessel];
 const fuel=Math.max(0,b.fuel-p.burn*(load>.01?(.12*load+.88*load**2):0)*dt/3600);
 const distance=Math.min(1e12,b.distance+c.speed*.514444*dt);
 const condition=Math.max(0,b.condition-load*dt/3600*(.6+p.maintenance*.12));
 if(fuel===b.fuel&&distance===b.distance&&condition===b.condition)return s;
 return withEconomy(s,{...e,owned:{...e.owned,[c.vessel]:{fuel,condition,distance}}});
}
export const otherSite=(site:ServiceSite):ServiceSite=>site==='marina'?'supply':'marina';
export function contractAction(s:SaveGame,site:ServiceSite|undefined,action:'accept'|'pickup'|'deliver'|'cancel'):SaveGame{
 const e=economy(s);if(!e)return s;const c=e.contract;
 if(action==='cancel')return c?withEconomy(s,{...e,contract:null}):s;
 if(!isSite(site))return s;
 if(action==='accept')return !c?withEconomy(s,{...e,contract:{vessel:e.selected,origin:site,loaded:false}}):s;
 if(!c||c.vessel!==e.selected)return s;
 if(action==='pickup')return !c.loaded&&site===c.origin?withEconomy(s,{...e,contract:{...c,loaded:true}}):s;
 if(action==='deliver'&&c.loaded&&site===otherSite(c.origin)){
  const xp=Math.min(Number.MAX_SAFE_INTEGER,(s.career?.xp??0)+125);
  return {...withEconomy(s,{...credit(e,FLEET_ECONOMY[c.vessel].reward),contract:null,delivered:bounded(e.delivered,1)}),career:{...s.career,xp,level:Math.max(s.career?.level??1,1+Math.floor(xp/250))}};
 }return s;
}
export function fishingIncome(s:SaveGame):SaveGame{const e=economy(s);return e?withEconomy(s,credit(e,120)):s;}
