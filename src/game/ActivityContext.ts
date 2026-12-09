import type { OceanEngine } from '../engine/OceanEngine';
import type { WorldManager } from './world/WorldManager';
import type { FishingContext, DiveContext } from './MarineActivities';
export function fishingContext(engine:OceanEngine|null,world:WorldManager|null):FishingContext|null {
  if(!engine||!world)return null;
  const seed=world.getSeed(),boat=engine.getActiveBoatPosition();if(seed===null||!boat)return null;
  const controls=engine.getVesselControls(), telemetry=engine.getVesselTelemetry();
  return {seed,x:boat.x,z:boat.z,depth:-world.heightAt(boat.x,boat.z),speedKnots:telemetry.speedKnots,
    throttle:telemetry.throttleLevel,vessel:controls.selectedVesselId,visible:controls.vesselVisible,
    underwater:engine.getCameraSettings().mode==='underwater',cruise:controls.cruiseEnabled,simulationSpeed:engine.getSimulationSpeed()};
}
export function diveContext(engine:OceanEngine|null,world:WorldManager|null):DiveContext|null {
  if(!engine||!world||world.getSeed()===null)return null;
  const {x,y,z}=engine.getRenderContext().camera.position;
  return {x,y,z,surface:engine.getWaterHeight(x,z),floor:world.heightAt(x,z),underwater:engine.getCameraSettings().mode==='underwater',simulationSpeed:engine.getSimulationSpeed()};
}
