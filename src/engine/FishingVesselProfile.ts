import {yachtCellFactor} from './MotorYachtProfile';
/** Fictional 18 m displacement stern fishing vessel; simulation tuning, not certified naval architecture. */
export const FISHING_VESSEL={length:18,beam:5.4,draft:1.9,mass:48000,inertia:[1180000,1350000,220000] as const,thrust:47000,yawTorque:125000,speedLimit:6.2,dragScale:13,yawScale:32,linearDamping:.15,angularDamping:.78,transom:-8.92,throttleTau:.78,rudderTau:.48,fuelCapacityLiters:5200,fishHoldCapacityKg:6000,cruiseFuelLitersPerHour:46,maintenanceClass:3,chase:{back:28,side:6.2,height:7.2,lookAhead:10,lookY:2},navigation:{half:9.4,radius:2.8,draft:2.05}} as const;
// Local +Z bow. Full aft working deck, rounded mid-body and flared tapered forebody.
export const FISHING_SECTIONS=[[-9,2.25,1.25],[-7,2.56,1.62],[-4,2.7,1.72],[-1,2.7,1.76],[2.5,2.52,1.65],[5.5,1.85,1.31],[7.6,.85,.70],[9,.06,.08]] as const;
export function fishingHalfBeam(z:number){if(!Number.isFinite(z)||z< -9||z>9)return 0;for(let i=1;i<FISHING_SECTIONS.length;i++){const a=FISHING_SECTIONS[i-1],b=FISHING_SECTIONS[i];if(z<=b[0])return a[1]+(b[1]-a[1])*(z-a[0])/(b[0]-a[0]);}return 0;}
export function fishingHullGeometry(){
  const positions:number[]=[],indices:number[]=[];
  for(const [z,w,d] of FISHING_SECTIONS)for(const [x,y] of [[-w,1.35],[-w*.94,.02],[-w*.71,-d*.78],[0,-d],[w*.71,-d*.78],[w*.94,.02],[w,1.35]])positions.push(x,y,z);
  const n=7;
  for(let j=0;j<FISHING_SECTIONS.length-1;j++)for(let k=0;k<n;k++){const a=j*n+k,b=j*n+(k+1)%n,c=b+n,d=a+n;indices.push(a,b,c,a,c,d);}
  const end=(FISHING_SECTIONS.length-1)*n;
  for(let k=1;k<n-1;k++){indices.push(0,k+1,k,end,end+k,end+k+1);}
  // Ensure outward winding by signed enclosed volume.
  let vol=0;for(let i=0;i<indices.length;i+=3){const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;vol+=positions[a]*(positions[b+1]*positions[c+2]-positions[b+2]*positions[c+1])+positions[a+1]*(positions[b+2]*positions[c]-positions[b]*positions[c+2])+positions[a+2]*(positions[b]*positions[c+1]-positions[b+1]*positions[c]);}
  if(vol<0)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  return {positions,indices};
}
export function fishingCells(){const cells:{x:number;y:number;z:number;volume:number;radius:number;dragCoeff:number}[]=[];for(const [z,w,weight] of [[7,.42,.5],[5.3,1.05,1.0],[3.2,1.65,1.65],[.8,1.85,2.2],[-1.7,1.95,2.4],[-4,1.95,2.15],[-6.7,1.65,1.65]])for(const sign of [-1,1])cells.push({x:w*sign,y:-.35,z,volume:weight,radius:.85,dragCoeff:.38});const scale=FISHING_VESSEL.mass/(1025*cells.reduce((a,c)=>a+c.volume*yachtCellFactor(-c.y-.09,c.radius),0));for(const c of cells)c.volume*=scale;return cells;}
export const FISHING_COM=[0,-.52,fishingCells().reduce((a,c)=>a+c.volume*c.z,0)/fishingCells().reduce((a,c)=>a+c.volume,0)] as const;
