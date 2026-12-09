import {yachtCellFactor} from './MotorYachtProfile';
/** Fictional 35 m displacement superyacht; simulation tuning, not certified naval architecture. */
export const SUPERYACHT={length:35,beam:7.6,draft:2.25,mass:180000,inertia:[19000000,19600000,1450000] as const,thrust:230000,yawTorque:1250000,speedLimit:8.25,dragScale:24,yawScale:110,linearDamping:.10,angularDamping:.75,transom:-17.46,throttleTau:1.0,rudderTau:.62,fuelCapacityLiters:27000,cruiseFuelLitersPerHour:240,maintenanceClass:5,chase:{back:59,side:13,height:15,lookAhead:19,lookY:4},navigation:{half:18.4,radius:4.05,draft:2.55}} as const;
// Full displacement transom, fine entry and long gently tapering forebody. Local +Z bow.
export const SUPER_SECTIONS=[[-17.5,3.05,1.45],[-14,3.58,1.95],[-9,3.8,2.15],[-3,3.8,2.25],[3,3.73,2.22],[8,3.25,1.9],[12.5,2.3,1.38],[15.5,1.05,.65],[17.5,.075,.10]] as const;
export function superYachtHalfBeam(z:number){if(!Number.isFinite(z)||z< -17.5||z>17.5)return 0;for(let i=1;i<SUPER_SECTIONS.length;i++){const a=SUPER_SECTIONS[i-1],b=SUPER_SECTIONS[i];if(z<=b[0])return a[1]+(b[1]-a[1])*(z-a[0])/(b[0]-a[0]);}return 0;}
export function superYachtHullGeometry(){
  const positions:number[]=[],indices:number[]=[];
  for(const [z,w,d] of SUPER_SECTIONS)for(const [x,y] of [[-w,2.3],[-w*.94,.02],[-w*.71,-d*.78],[0,-d],[w*.71,-d*.78],[w*.94,.02],[w,2.3]])positions.push(x,y,z);
  const n=7;
  for(let j=0;j<SUPER_SECTIONS.length-1;j++)for(let k=0;k<n;k++){const a=j*n+k,b=j*n+(k+1)%n,c=b+n,d=a+n;indices.push(a,b,c,a,c,d);}
  const end=(SUPER_SECTIONS.length-1)*n;
  for(let k=1;k<n-1;k++){indices.push(0,k+1,k,end,end+k,end+k+1);}
  // Ensure outward winding by signed enclosed volume.
  let vol=0;for(let i=0;i<indices.length;i+=3){const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;vol+=positions[a]*(positions[b+1]*positions[c+2]-positions[b+2]*positions[c+1])+positions[a+1]*(positions[b+2]*positions[c]-positions[b]*positions[c+2])+positions[a+2]*(positions[b]*positions[c+1]-positions[b+1]*positions[c]);}
  if(vol<0)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  return {positions,indices};
}
export function superYachtCells(){const cells:{x:number;y:number;z:number;volume:number;radius:number;dragCoeff:number}[]=[];for(const [z,w,weight] of [[14,.60,.55],[11,1.55,1.1],[6.5,2.25,1.8],[1.5,2.65,2.4],[-3.5,2.75,2.6],[-8,2.75,2.5],[-12,2.5,2.1],[-15.5,1.9,1.35]])for(const sign of [-1,1])cells.push({x:w*sign,y:-.5,z,volume:weight,radius:1.15,dragCoeff:.38});const scale=SUPERYACHT.mass/(1025*cells.reduce((a,c)=>a+c.volume*yachtCellFactor(-c.y-.09,c.radius),0));for(const c of cells)c.volume*=scale;return cells;}
export const SUPER_COM=[0,-.65,superYachtCells().reduce((a,c)=>a+c.volume*c.z,0)/superYachtCells().reduce((a,c)=>a+c.volume,0)] as const;
