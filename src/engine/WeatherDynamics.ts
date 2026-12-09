import type { SeaStateParameters } from './types';

/** Visual weather continuity. Independent of GPU, world seed and hull integrator. */
export const wrap = (v:number, period:number):number => ((v % period) + period) % period;
export function circularDelta(a:number,b:number,period:number):number {
  return wrap(b-a+period/2,period)-period/2;
}
export function lerpCircular(a:number,b:number,t:number,period:number):number {
  return wrap(a+circularDelta(a,b,period)*t,period);
}
// A preset must settle every interpolated field, not merely wind/wave/rain.
const LINEAR = ['windSpeed','significantWaveHeight','peakWavePeriod','fetch','waterDepth','choppiness','swellHeight','swellPeriod','foamIntensity','foamPersistence','foamThreshold','waterClarity','turbidity','ior','sunElevation','cloudCoverage','rainIntensity','seaMist','exposure','simulationSpeed'] as const;
const ANGLES = ['windDirection','swellDirection','sunAzimuth'] as const;
export function seaStateSettled(current:SeaStateParameters,target:SeaStateParameters):boolean {
  for (const k of LINEAR) {
    const d=Math.abs(current[k]-target[k]);
    // Relative tolerance for large distances, strict tolerance for optical controls.
    if (!Number.isFinite(d)||d>Math.max(0.0005,Math.abs(target[k])*0.0001)) return false;
  }
  for (const k of ANGLES) if (!(Math.abs(circularDelta(current[k],target[k],360))<=0.02)) return false;
  return Math.abs(circularDelta(current.timeOfDay,target.timeOfDay,24))<=0.002;
}
/** Quantized parallax enables seamless bounded phase wrap (multiples of 1/256). */
export const PHASE_PERIOD=256;
export function quantizeParallax(v:number):number {return Math.round(v*PHASE_PERIOD)/PHASE_PERIOD;}
export function advancePhase(phase:number,velocity:number,dt:number,period:number):number {
  if (!Number.isFinite(phase)) phase=0;
  if (!Number.isFinite(velocity)||!Number.isFinite(dt)||dt<=0) return phase;
  return wrap(phase+velocity*Math.min(dt,0.125),period);
}
/** Shared integrals of weather velocity, not time * instantaneous wind speed.
 * Rain seed multipliers are quantized so wrapping these integrals preserves position. */
export class WeatherMotion {
  rainX=0; rainZ=0; rainFall=0; sprayX=0; sprayZ=0; mistX=0; mistZ=0;
  advance(dt:number,windSpeed:number,windDirection:number,rainIntensity:number):void {
    if (!Number.isFinite(dt)||!Number.isFinite(windSpeed)||!Number.isFinite(windDirection)||!Number.isFinite(rainIntensity)||dt<=0) return;
    const speed=Math.max(0,Math.min(36,windSpeed));
    const a=windDirection*Math.PI/180, x=Math.cos(a)*speed,z=Math.sin(a)*speed;
    this.rainX=advancePhase(this.rainX,x*.42,dt,48*PHASE_PERIOD);
    this.rainZ=advancePhase(this.rainZ,z*.42,dt,48*PHASE_PERIOD);
    this.rainFall=advancePhase(this.rainFall,22+Math.max(0,Math.min(1,rainIntensity))*8,dt,24*PHASE_PERIOD);
    this.sprayX=advancePhase(this.sprayX,x*.62*.35,dt,65);
    this.sprayZ=advancePhase(this.sprayZ,z*.62*.35,dt,65);
    this.mistX=advancePhase(this.mistX,x*.25,dt,140);
    this.mistZ=advancePhase(this.mistZ,z*.25,dt,140);
  }
}
