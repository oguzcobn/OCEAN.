import {yachtCellFactor} from './MotorYachtProfile';
/** Fictional 80 m expedition yacht; gameplay calibration, not naval certification. */
export const MEGAYACHT={length:80,beam:13.8,draft:3.9,mass:1650000,inertia:[920000000,940000000,32000000] as const,thrust:1650000,yawTorque:18000000,speedLimit:9.25,dragScale:39,yawScale:370,linearDamping:.085,angularDamping:.65,transom:-39.9,throttleTau:1.8,rudderTau:1.1,fuelCapacityLiters:160000,cruiseFuelLitersPerHour:850,maintenanceClass:7,chase:{back:115,side:34,height:29,lookAhead:17,lookY:8},navigation:{half:41.5,radius:7.35,draft:4.6}} as const;
// Long displacement bow, full midship and broad beach-club stern.
export const MEGA_SECTIONS=[[-40,5.3,2.75],[-35,6.15,3.45],[-28,6.65,3.8],[-19,6.9,3.9],[-9,6.9,3.9],[1,6.85,3.85],[11,6.65,3.75],[20,5.8,3.25],[28,4.45,2.55],[34,2.65,1.6],[38,1.0,.65],[40,.09,.12]] as const;
export function megaYachtHalfBeam(z:number){if(!Number.isFinite(z)||z< -40||z>40)return 0;for(let i=1;i<MEGA_SECTIONS.length;i++){const a=MEGA_SECTIONS[i-1],b=MEGA_SECTIONS[i];if(z<=b[0])return a[1]+(b[1]-a[1])*(z-a[0])/(b[0]-a[0]);}return 0;}
export function megaYachtHullGeometry(){
  const positions:number[]=[],indices:number[]=[];
  for(const [z,w,d] of MEGA_SECTIONS)for(const [x,y] of [[-w,4.5],[-w*.94,.02],[-w*.71,-d*.78],[0,-d],[w*.71,-d*.78],[w*.94,.02],[w,4.5]])positions.push(x,y,z);
  const n=7;
  for(let j=0;j<MEGA_SECTIONS.length-1;j++)for(let k=0;k<n;k++){const a=j*n+k,b=j*n+(k+1)%n,c=b+n,d=a+n;indices.push(a,b,c,a,c,d);}
  const end=(MEGA_SECTIONS.length-1)*n;
  for(let k=1;k<n-1;k++){indices.push(0,k+1,k,end,end+k,end+k+1);}
  // Ensure outward winding by signed enclosed volume.
  let vol=0;for(let i=0;i<indices.length;i+=3){const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;vol+=positions[a]*(positions[b+1]*positions[c+2]-positions[b+2]*positions[c+1])+positions[a+1]*(positions[b+2]*positions[c]-positions[b]*positions[c+2])+positions[a+2]*(positions[b]*positions[c+1]-positions[b+1]*positions[c]);}
  if(vol<0)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  return {positions,indices};
}
export function megaYachtCells(){const cells:{x:number;y:number;z:number;volume:number;radius:number;dragCoeff:number}[]=[];for(const [z,w,weight] of [[36,.7,.4],[31,2.0,1.1],[25,3.1,2.1],[18,4.1,3.1],[11,4.7,3.8],[4,5,4.3],[-3,5.1,4.5],[-10,5.1,4.5],[-17,5.1,4.5],[-24,4.8,4.1],[-31,4.4,3.5],[-37,3.7,2.5]])for(const sign of [-1,1])cells.push({x:w*sign,y:-1.05,z,volume:weight,radius:2.1,dragCoeff:.38});const scale=MEGAYACHT.mass/(1025*cells.reduce((a,c)=>a+c.volume*yachtCellFactor(-c.y-.09,c.radius),0));for(const c of cells)c.volume*=scale;return cells;}
export const MEGA_COM=[0,-1.4,megaYachtCells().reduce((a,c)=>a+c.volume*c.z,0)/megaYachtCells().reduce((a,c)=>a+c.volume,0)] as const;
