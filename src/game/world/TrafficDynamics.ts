import { damenRecord } from '../../engine/DamenFleet';
import { deriveSeed, mulberry32 } from './rng';
import type { WorldLayout } from './types';
import type { VesselId } from '../../engine/types';

export const MAX_TRAFFIC = 5;
export const TAU = Math.PI * 2;
export interface TrafficRoute { id: string; kind: number; x: number; z: number; radius: number; phase: number; speed: number; harborPhase?: number }
export interface TrafficPlayer { x: number; z: number; vessel?: VesselId }
export type RouteClear = (x: number,z: number,yaw: number) => boolean;
export const PLAYER_RADIUS: Record<VesselId, number> = {zodiac: 2.4, mahogany_launch: 3.1, cargo_ship: 18, motor_yacht: 6.4, sloop: 7.8, fishing_vessel: 9.4, tugboat: 14.4, superyacht: 18.4, mega_yacht: 41.5, patrol_vessel: 26, container_feeder:76.5,...damenRecord(d=>d.length/2+1.5)};
const clamp = (n:number,a:number,b:number) => Math.max(a,Math.min(b,n));
export function routeClear(route: TrafficRoute, clear: RouteClear) {
  const n = Math.ceil(TAU * route.radius / 4);
  for (let i=0;i<n;i++) {const a=TAU*i/n;if(!clear(route.x+route.radius*Math.cos(a),route.z+route.radius*Math.sin(a),-a))return false;}
  return true;
}
export function separated(a: TrafficRoute,b: TrafficRoute) {
  return Math.hypot(a.x-b.x,a.z-b.z)>=a.radius+b.radius+25;
}
/** Preserve primary circuits exactly; independently seeded optional offshore circuits never occupy berths. */
export function planTraffic(layout: WorldLayout,clear: RouteClear): TrafficRoute[] {
  const routes: TrafficRoute[]=[];
  const rng=mulberry32(deriveSeed(layout.seed,501));
  const sites=[{x:0,z:0,facing:rng()*TAU},...layout.pois.filter(p=>p.kind==='marina'||p.kind==='supply_landing')];
  sites.slice(0,3).forEach((site,kind)=>{
    const radius=kind===0?85:105+rng()*45;
    for(let attempt=0;attempt<16;attempt++){
      const heading=site.facing+(attempt%3-1)*.36;
      const distance=kind===0?150:220+Math.floor(attempt/3)*110;
      const x=site.x+Math.cos(heading)*distance,z=site.z+Math.sin(heading)*distance;
      const route:TrafficRoute={id:`primary-${kind}`,kind,x,z,radius,phase:0,speed:[2.8,1.9,3.5][kind]};
      if(!routes.every(v=>separated(route,v))||!routeClear(route,clear))continue;
      route.phase=kind===0?Math.atan2(-z,-x):rng()*TAU;
      if(kind!==0)route.harborPhase=Math.atan2(site.z-z,site.x-x);
      routes.push(route);break;
    }
  });
  const extra=mulberry32(deriveSeed(layout.seed,509));
  for(let s=1;s<Math.min(sites.length,3);s++){
    const site=sites[s],radius=70+extra()*35;
    for(let a=0;a<18;a++){
      const heading=site.facing+((a%5)-2)*.32,distance=550+Math.floor(a/5)*180;
      const x=site.x+Math.cos(heading)*distance,z=site.z+Math.sin(heading)*distance;
      const r:TrafficRoute={id:`aux-${s}`,kind:s===1?0:2,x,z,radius,phase:0,speed:s===1?2.2:2.7,harborPhase:Math.atan2(site.z-z,site.x-x)};
      if(Math.hypot(x,z)-radius<300||!routes.every(v=>separated(r,v))||!routeClear(r,clear))continue;
      r.phase=extra()*TAU;routes.push(r);break;
    }
  }
  return routes;
}
export function circuitPosition(r:TrafficRoute,phase=r.phase){return {x:r.x+r.radius*Math.cos(phase),z:r.z+r.radius*Math.sin(phase),yaw:-phase};}
/** Approximate NPC hull as a capsule aligned to the rendered forward axis. */
export function hullOccupies(x:number,z:number,queryRadius:number,cx:number,cz:number,yaw:number){
  const dx=x-cx,dz=z-cz,r=1.65+queryRadius;
  if(dx*dx+dz*dz>(3.1+r)**2)return false;
  const f=Math.sin(yaw),g=Math.cos(yaw),along=clamp(dx*f+dz*g,-3.1,3.1);
  return Math.hypot(dx-f*along,dz-g*along)<=r;
}
export function targetTrafficSpeed(r:TrafficRoute,p:TrafficPlayer|null){
  let target=r.speed;
  if(r.harborPhase!==undefined){const proximity=(1+Math.cos(r.phase-r.harborPhase))*.5;target*=1-.5*proximity**6;}
  if(p){const q=circuitPosition(r),dx=p.x-q.x,dz=p.z-q.z;
    const gap=Math.hypot(dx,dz)-(PLAYER_RADIUS[p.vessel??'zodiac']+4.75);
    const ahead=dx*Math.sin(q.yaw)+dz*Math.cos(q.yaw);
    if(gap<=8||ahead>-2)target*=clamp((gap-8)/32,0,1);
  }
  return target;
}
/** Bounded integration; conservative stop before player footprint, including large vessels. */
export function advanceTraffic(r:TrafficRoute,speed:number,dt:number,p:TrafficPlayer|null){
  if(!Number.isFinite(dt)||dt<=0)return speed;
  const step=Math.min(dt,.125),target=targetTrafficSpeed(r,p);
  let next=target+(speed-target)*Math.exp(-(target<speed?3:1.4)*step);
  if(p){const q=circuitPosition(r);const gap=Math.hypot(p.x-q.x,p.z-q.z)-(PLAYER_RADIUS[p.vessel??'zodiac']+4.75+2);
    next=Math.min(next,Math.max(0,gap)/step);}
  r.phase=((r.phase+next*step/r.radius)%TAU+TAU)%TAU;
  return next;
}
