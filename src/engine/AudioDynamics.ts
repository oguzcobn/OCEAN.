import { damenRecord } from './DamenFleet';
/** Pure bounded sound-design parameters, not measured hydrophone/engine recordings. */
import type { VesselId } from './types';
export type AudioVessel = VesselId;
export type NoiseColor = 'white'|'pink'|'brown';
export const clamp = (v:number,min=0,max=1,fallback=0) => Math.min(max,Math.max(min,Number.isFinite(v)?v:fallback));
export const MOTOR_PROFILES = {
  zodiac:{base:46,range:52,filter:120,filterRange:160,gain:.060},
  mahogany_launch:{base:39,range:47,filter:105,filterRange:145,gain:.067},
  cargo_ship:{base:23,range:23,filter:78,filterRange:90,gain:.079},
  sloop:{base:37,range:29,filter:92,filterRange:95,gain:.043},
  fishing_vessel:{base:29,range:34,filter:86,filterRange:105,gain:.065},
  container_feeder:{base:15,range:19,filter:65,filterRange:70,gain:.086},
  patrol_vessel:{base:32,range:48,filter:100,filterRange:135,gain:.081},
  ...damenRecord(({spec:d})=>({base:Math.max(14,60-d.length*.4),range:Math.max(18,70-d.length*.4),filter:Math.max(65,180-d.length),filterRange:Math.max(70,220-d.length),gain:.08})),
  mega_yacht:{base:19,range:25,filter:68,filterRange:91,gain:.083},
  superyacht:{base:27,range:32,filter:88,filterRange:111,gain:.076},
  tugboat:{base:26,range:30,filter:82,filterRange:118,gain:.078},
  motor_yacht:{base:33,range:38,filter:96,filterRange:128,gain:.072},
} as const;
export interface AudioFrame {windSpeed:number;waveHeight:number;period:number;foam:number;rain:number;altitude:number;underwater:boolean;throttle:number;boatDistance:number;vessel:AudioVessel;boatPan:number;harborDistance:number;harborPan:number;boatActive:boolean;phase:number;}
export function wavePhase(phase:number,dt:number,period:number){return (clamp(phase,0,Math.PI*2)+clamp(dt,0,.1)*Math.PI*2/clamp(period,2.5,30,6))%(Math.PI*2);}
export function distancePan(dx:number,dz:number,rightX:number,rightZ:number){const distance=Math.hypot(dx,dz);return Number.isFinite(distance)&&distance>1e-6?clamp((dx*rightX+dz*rightZ)/distance,-1,1):0;}
export function audioTargets(f:AudioFrame){
  const wind=clamp(f.windSpeed/26),energy=clamp(f.waveHeight/4.5),surge=.5+.5*Math.sin(clamp(f.phase,0,Math.PI*2));
  const surface=f.underwater?0:1/(1+clamp(f.altitude-2,0,10000)*.045);
  const motor=MOTOR_PROFILES[f.vessel]??MOTOR_PROFILES.zodiac;
  const thr=clamp(Math.abs(f.throttle)),dist=1/(1+clamp(f.boatDistance-5,0,1e6,1e6)*.08);
  const harbor=Number.isFinite(f.harborDistance)?clamp(1-f.harborDistance/260):0;
  return {wave:(.14+energy*.36+surge*.14)*surface,waveHz:220+surge*280+wind*320,
    foam:Math.min(.45,clamp((f.windSpeed-3.5)/20)*clamp(f.foam)*(.35+.65*surge))*surface,
    wind:f.underwater?0:Math.min(.42,Math.pow(wind,1.45)*.48),windHz:260+wind*880+Math.sin(clamp(f.phase,0,Math.PI*2)*.4)*90,
    rain:f.underwater?0:clamp(f.rain)*.34,under:f.underwater?.42+energy*.18:0,underHz:140+surge*70,
    motor:f.boatActive&&thr>.03?(f.underwater?thr*.018:(.018+thr*(motor.gain-.018)))*dist:0,
    motorHz:motor.base+thr*motor.range,motorFilter:f.underwater?Math.min(95,motor.filter):motor.filter+thr*motor.filterRange,
    motorPan:clamp(f.boatPan,-1,1),harbor:f.underwater?0:harbor*harbor*.12*surface,harborPan:clamp(f.harborPan,-1,1),
    busHz:f.underwater?850:18000};
}
/** Generate extra samples and crossfade the start from the continuation at the end. */
export function noiseLoop(length:number,fade:number,color:NoiseColor,seed:number):Float32Array {
  length=Math.max(2,Math.floor(length));fade=Math.max(1,Math.min(length-1,Math.floor(fade)));let rng=seed>>>0||1;
  const a=new Float32Array(length+fade);let brown=0,b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0;
  for(let i=0;i<a.length;i++){
    rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;const w=(rng>>>0)/2147483648-1;
    if(color==='white')a[i]=w*.5;
    else if(color==='brown'){brown=(brown+.02*w)/1.02;a[i]=brown*2.4;}
    else{b0=.99886*b0+w*.0555179;b1=.99332*b1+w*.0750759;b2=.969*b2+w*.153852;b3=.8665*b3+w*.3104856;b4=.55*b4+w*.5329522;b5=-.7616*b5-w*.016898;a[i]=(b0+b1+b2+b3+b4+b5+b6+w*.5362)*.07;b6=w*.115926;}
  }
  for(let i=0;i<fade;i++){const t=i/Math.max(1,fade-1);a[i]=a[length+i]*(1-t)+a[i]*t;}
  return a.slice(0,length);
}
export const MAX_SPLASH_VOICES=4;
export const SPLASH_INTERVAL=.18;
