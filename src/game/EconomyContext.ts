import type { OceanEngine } from '../engine/OceanEngine';
import type { WorldManager } from './world/WorldManager';
import type { EconomyContext } from './CareerEconomy';
export function economyContext(e:OceanEngine|null,w:WorldManager|null,checkClear=false):EconomyContext|null{
 const boat=e?.getActiveBoatPosition(),seed=w?.getSeed();if(!e||!w||!boat||seed==null)return null;
 const t=e.getVesselTelemetry(),c=e.getVesselControls();
 const near=checkClear&&t.speedKnots<=1&&Math.abs(t.throttleLevel)<=.08&&!!w.getLayout()?.pois.some(p=>(p.kind==='marina'||p.kind==='supply_landing')&&Math.hypot(p.x-boat.x,p.z-boat.z)<=600);
 return {seed,vessel:c.selectedVesselId,x:boat.x,z:boat.z,speed:t.speedKnots,throttle:t.throttleLevel,visible:c.vesselVisible,running:e.getSimulationSpeed()>0,depth:checkClear?-w.heightAt(boat.x,boat.z):1,clear:checkClear?near&&!!w.navigation&&!w.navigation.blocked(boat.x,boat.z,t.headingDeg*Math.PI/180,c.selectedVesselId):true,moored:w.navigation?.mooredSite};
}
