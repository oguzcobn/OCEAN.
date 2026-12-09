/** Fictional 12 m twin-shaft cruising yacht. Gameplay design values, not certified naval architecture. */
export const MOTOR_YACHT = {
  length:12, beam:3.8, draft:1.05, mass:9200, inertia:[112000,122000,19000] as const,
  centerOfMass:[0,-.12,-0.724448529412] as const, thrust:36000, yawTorque:28000, speedLimit:11,
  dragScale:3.4, yawScale:9, linearDamping:.19, angularDamping:1.05,
  transom:-5.92, throttleTau:.48, rudderTau:.34, fuelCapacityLiters:850,
  cruiseFuelLitersPerHour:65, maintenanceClass:2,
  chase:{back:19,side:4.5,height:5.2,lookAhead:7,lookY:1.5},
  navigation:{half:6.4,radius:1.9,draft:1.15},
} as const;
// Local +Z bow. The same stations drive model and shader cutout.
export const YACHT_SECTIONS = [
  [-6,1.60,.70],[-4.5,1.88,.83],[-2,1.90,.85],[0.5,1.86,.80],
  [2.8,1.54,.68],[4.5,.95,.40],[6,.04,.04],
] as const;
export function yachtHalfBeam(z:number):number {
  if(!Number.isFinite(z)||z< -6||z>6)return 0;
  for(let i=1;i<YACHT_SECTIONS.length;i++){const a=YACHT_SECTIONS[i-1],b=YACHT_SECTIONS[i];if(z<=b[0])return a[1]+(b[1]-a[1])*(z-a[0])/(b[0]-a[0]);}return 0;
}
// Closed cross section from port deck round keel to starboard deck. Flat closed deck across top.
export function yachtHullGeometry(){
  const positions:number[]=[],indices:number[]=[];
  for(const [z,w,d] of YACHT_SECTIONS)for(const [x,y] of [[-w,.95],[-w*.91,.02],[-w*.52,-d*.74],[0,-d],[w*.52,-d*.74],[w*.91,.02],[w,.95]])positions.push(x,y,z);
  const n=7;
  for(let j=0;j<YACHT_SECTIONS.length-1;j++)for(let k=0;k<n;k++){const a=j*n+k,b=j*n+(k+1)%n,c=b+n,d=a+n;indices.push(a,b,c,a,c,d);}
  const end=(YACHT_SECTIONS.length-1)*n;
  for(let k=1;k<n-1;k++){indices.push(0,k+1,k,end,end+k,end+k+1);}
  // Ensure outward winding by signed enclosed volume.
  let vol=0;for(let i=0;i<indices.length;i+=3){const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;vol+=positions[a]*(positions[b+1]*positions[c+2]-positions[b+2]*positions[c+1])+positions[a+1]*(positions[b+2]*positions[c]-positions[b]*positions[c+2])+positions[a+2]*(positions[b]*positions[c+1]-positions[b+1]*positions[c]);}
  if(vol<0)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  return {positions,indices};
}
// Exact static force law of the existing cell integrator, for calibrating design displacement.
export function yachtCellFactor(depth:number,r:number){const u=Math.max(0,Math.min(1,(depth+r)/(2*r)));const f=u*u*(3-2*u),ex=Math.max(0,(f-.42)/.58),over=Math.max(0,depth-r);return f*(1+.85*ex*Math.sqrt(ex)+Math.min(2.6,over*2.65+over*over*2.2));}
export function yachtCells(){
  const cells:{x:number;y:number;z:number;volume:number;radius:number;dragCoeff:number}[]=[];
  for(const [z,w,weight] of [[4.5,.40,.30],[3.1,.88,.64],[1.1,1.22,1.1],[-.9,1.32,1.35],[-2.8,1.30,1.2],[-4.6,1.15,.85]])for(const side of [-1,1])cells.push({x:w*side,y:-.16,z,volume:weight,radius:.52,dragCoeff:.34});
  const factor=yachtCellFactor(.16-.09,.52),sum=cells.reduce((s,p)=>s+p.volume*factor,0),scale=MOTOR_YACHT.mass/1025/sum;
  for(const p of cells)p.volume*=scale;
  return cells;
}
