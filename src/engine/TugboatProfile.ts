import {yachtCellFactor} from './MotorYachtProfile';
import {finiteClamp,response} from './MaritimeDynamics';
/** Fictional ASD-style harbour tug. Reduced-order simulation, not certified naval architecture. */
export const TUGBOAT={length:28,beam:13,draft:4.5,mass:480000,inertia:[34000000,39500000,8800000] as const,thrust:760000,yawTorque:3200000,speedLimit:6.7,dragScale:115,yawScale:145,linearDamping:.12,angularDamping:.48,transom:-13.85,fuelCapacityLiters:78000,cruiseFuelLitersPerHour:240,maintenanceClass:5,chase:{back:43,side:10,height:13,lookAhead:14,lookY:3.2},navigation:{half:14.4,radius:6.9,draft:4.7},podX:3.45,podZ:-9.4,podY:-3.15} as const;
// Local +Z bow. Full rounded stern, broad midship, strongly tapered bow.
export const TUG_SECTIONS=[[-14,4.3,2.8],[-12,5.8,3.5],[-8,6.5,3.85],[-3,6.5,3.95],[2,6.4,3.9],[7,5.55,3.35],[10.5,3.65,2.4],[13,1.35,1.0],[14,.12,.15]] as const;
export function tugHalfBeam(z:number){if(!Number.isFinite(z)||z< -14||z>14)return 0;for(let i=1;i<TUG_SECTIONS.length;i++){const a=TUG_SECTIONS[i-1],b=TUG_SECTIONS[i];if(z<=b[0])return a[1]+(b[1]-a[1])*(z-a[0])/(b[0]-a[0]);}return 0;}
export function tugHullGeometry(){
  const positions:number[]=[],indices:number[]=[];
  for(const [z,w,d] of TUG_SECTIONS)for(const [x,y] of [[-w,2.05],[-w*.96,.02],[-w*.83,-d*.80],[0,-d],[w*.83,-d*.80],[w*.96,.02],[w,2.05]])positions.push(x,y,z);
  const n=7;
  for(let j=0;j<TUG_SECTIONS.length-1;j++)for(let k=0;k<n;k++){const a=j*n+k,b=j*n+(k+1)%n,c=b+n,d=a+n;indices.push(a,b,c,a,c,d);}
  const end=(TUG_SECTIONS.length-1)*n;
  for(let k=1;k<n-1;k++){indices.push(0,k+1,k,end,end+k,end+k+1);}
  // Ensure outward winding by signed enclosed volume.
  let vol=0;for(let i=0;i<indices.length;i+=3){const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;vol+=positions[a]*(positions[b+1]*positions[c+2]-positions[b+2]*positions[c+1])+positions[a+1]*(positions[b+2]*positions[c]-positions[b]*positions[c+2])+positions[a+2]*(positions[b]*positions[c+1]-positions[b+1]*positions[c]);}
  if(vol<0)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  return {positions,indices};
}
export function tugCells(){const cells:{x:number;y:number;z:number;volume:number;radius:number;dragCoeff:number}[]=[];for(const [z,w,weight] of [[11.8,.85,.6],[9.2,2.4,1.3],[6,3.7,2.3],[2,4.4,3.2],[-2,4.6,3.6],[-6,4.5,3.5],[-9.5,3.8,2.9],[-12,2.8,2.1]])for(const sign of [-1,1])cells.push({x:w*sign,y:-.7,z,volume:weight,radius:1.75,dragCoeff:.42});const scale=TUGBOAT.mass/(1025*cells.reduce((a,c)=>a+c.volume*yachtCellFactor(-c.y-.09,c.radius),0));for(const c of cells)c.volume*=scale;return cells;}
const cells=tugCells();export const TUG_COM=[0,-1.05,cells.reduce((a,c)=>a+c.volume*c.z,0)/cells.reduce((a,c)=>a+c.volume,0)] as const;
export interface TugPod {angle:number;power:number} // radians, thrust fraction 0..1
export interface TugDrive {port:TugPod;starboard:TugPod}
export const wrapAzimuth=(a:number)=>Number.isFinite(a)?Math.atan2(Math.sin(a),Math.cos(a)):0;
const pod=(a:number,p:number):TugPod=>({angle:wrapAzimuth(a),power:finiteClamp(p,0,1)});
export const neutralTug=():TugDrive=>({port:pod(0,0),starboard:pod(0,0)});
/** Assisted W/S surge and A/D differential turn. At zero throttle, opposite axial jets rotate the hull. */
export function assistedTug(throttle:number,rudder:number):TugDrive{const t=finiteClamp(throttle,-.5,1),r=finiteClamp(rudder,-1,1);const axial=(n:number)=>pod(n<0?Math.PI:0,Math.min(1,Math.abs(n)));return {port:axial(t-r*.60),starboard:axial(t+r*.60)};}
export function manualTug(portDeg:number,portPower:number,starboardDeg:number,starboardPower:number):TugDrive{return {port:pod(finiteClamp(portDeg,-180,180)*Math.PI/180,portPower),starboard:pod(finiteClamp(starboardDeg,-180,180)*Math.PI/180,starboardPower)};}
/** Approximate pure sway at rest: differential longitudinal components cancel the aft lever arm. */
export function sidewaysTug(side:number):TugDrive{const sign=Math.sign(finiteClamp(side,-1,1));const fx=sign*.30;const fz=-(TUGBOAT.podZ-TUG_COM[2])*fx/TUGBOAT.podX;const norm=Math.max(1,Math.hypot(fx,fz));return {port:pod(Math.atan2(fx,fz),Math.hypot(fx,fz)/norm),starboard:pod(Math.atan2(fx,-fz),Math.hypot(fx,fz)/norm)};}
export function tugForces(d:TugDrive,thrust:number=TUGBOAT.thrust){const max=finiteClamp(thrust,0,TUGBOAT.thrust)/2;let fx=0,fz=0,yaw=0;for(const [s,c] of [[-1,d.port],[1,d.starboard]] as const){const p=pod(c.angle,c.power),x=Math.sin(p.angle)*p.power*max,z=Math.cos(p.angle)*p.power*max;fx+=x;fz+=z;yaw+=(TUGBOAT.podZ-TUG_COM[2])*x-(s*TUGBOAT.podX-TUG_COM[0])*z;}return {fx,fz,yaw,load:Math.max(finiteClamp(d.port.power,0,1),finiteClamp(d.starboard.power,0,1))};}
/** Rate-limited rotating pod orientation and smoothed thrust, stepped at simulation time. */
export class TugActuators {drive=neutralTug();reset(){this.drive=neutralTug();}advance(target:TugDrive,dt:number,stop=false){const t=finiteClamp(dt,0,.05);if(stop){this.reset();return this.drive;}for(const k of ['port','starboard'] as const){const cur=this.drive[k],dst=target[k],delta=wrapAzimuth(dst.angle-cur.angle);cur.angle=wrapAzimuth(cur.angle+finiteClamp(delta,-1.4*t,1.4*t));cur.power=response(cur.power,Math.abs(delta)>.35?0:finiteClamp(dst.power,0,1),.55,t);}return this.drive;}}
