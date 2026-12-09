/** Stage 06: visual-only vessel fittings. All dimensions are local game metres. */
export type DetailVessel = 'zodiac' | 'mahogany_launch' | 'cargo_ship';
export type Primitive = 'box' | 'disc';
export type Finish = 'paint' | 'metal';
export type Vec3 = readonly [number, number, number];
export interface Fitting {
  primitive: Primitive; finish: Finish; color: number;
  position: Vec3; size: Vec3; rotation: Vec3;
}
export interface GaugeSpec { x: number; y: number; z: number; radius: number; kind: 'speed' | 'throttle'; }
const ZERO: Vec3 = [0,0,0];
const STEEL = 0xb9c8ce, DARK = 0x18252c, CREAM = 0xf1e6cc;
export const DETAIL_TRIANGLE_BUDGET = 6500;
export function deckFittings(id: DetailVessel): Fitting[] {
  const a: Fitting[] = [];
  const box = (position: Vec3,size: Vec3,color: number,finish: Finish='paint',rotation: Vec3=ZERO) => a.push({primitive:'box',position,size,color,finish,rotation});
  const disc = (position: Vec3,size: Vec3,color: number,finish: Finish='metal',rotation: Vec3=ZERO) => a.push({primitive:'disc',position,size,color,finish,rotation});
  if(id==='zodiac') {
    // Reinforced hatch hardware on the dry-storage lid; avoid the existing straps.
    for(const x of [-.39,.39]) box([x,.347,1.32],[.035,.012,.40],DARK);
    for(const x of [-.13,.13]) {
      box([x,.348,1.51],[.09,.018,.045],STEEL,'metal');
      disc([x-.027,.362,1.51],[.018,.008,.018],DARK,'metal');
      disc([x+.027,.362,1.51],[.018,.008,.018],DARK,'metal');
    }
    // Tactile seat-back seam accents, inside existing cushion extents.
    for(const x of [-.30,-.10,.10,.30]) box([x,.78,-1.332],[.008,.11,.006],0x293c42);
  } else if(id==='mahogany_launch') {
    // Decorative piping stitches on the existing bench backrests; no hull changes.
    for(const z of [-.18,-1.32]) for(const x of [-.54,-.36,-.18,0,.18,.36,.54]) {
      box([x,.62,z-.151],[.006,.24,.006],0xd0bc99,'paint',[-.14,0,0]);
    }
    // Engine sunpad seam accents.
    for(const x of [-.46,0,.46]) box([x,.684,-2.26],[.007,.007,.80],0xcdbb9e);
  } else {
    // Guard rail fitted to existing cargo-deck coamings (top y=3.0).
    for(const side of [-1,1]) {
      const x=side*4.12;
      for(let i=0;i<=14;i++) box([x,3.34,-11.6+i*1.5],[.055,.68,.055],STEEL,'metal');
      for(const y of [3.37,3.68]) box([x,y,-1.1],[.045,.045,21.05],STEEL,'metal');
      // Bridge front window mullions, following the existing window rake.
      for(const bx of [side*.62,side*1.78]) box([bx,10.50,-10.23],[.085,.89,.045],CREAM,'paint',[-.14,0,0]);
      // Roof edge railing; keep the center clear of radar and satellite domes.
      for(const z of [-13.55,-12.55,-11.55,-10.55]) box([side*3.15,11.72,z],[.065,.58,.065],STEEL,'metal');
      for(const y of [11.68,11.99]) box([side*3.15,y,-12.05],[.055,.055,3.05],STEEL,'metal');
    }
    // Colored visual equipment cabinets on the existing forecastle.
    for(const x of [-1.10,1.10]) {
      box([x,3.19,14.36],[.44,.42,.52],0xc8d1d0);
      box([x,3.41,14.36],[.49,.06,.57],0xdde4e3);
      box([x,3.22,14.08],[.11,.045,.04],DARK,'metal');
    }
  }
  return a;
}
/** Gauge coordinates relative to the existing dashboard mesh, rear face (-Z). */
export function helmGauges(id: DetailVessel): GaugeSpec[] {
  if(id==='cargo_ship') return []; // bridge is an exterior solid model, not a fabricated interior
  return id==='zodiac'
    ? [{x:-.17,y:.065,z:-.08,radius:.055,kind:'speed'},{x:.17,y:.065,z:-.08,radius:.055,kind:'throttle'}]
    : [{x:.04,y:.045,z:-.13,radius:.082,kind:'speed'},{x:.28,y:.045,z:-.13,radius:.082,kind:'throttle'}];
}
export function helmFittings(gauges: readonly GaugeSpec[]): Fitting[] {
  const a: Fitting[]=[];
  for(const g of gauges){
    const {x,y,z,radius:r}=g;
    a.push({primitive:'disc',finish:'metal',color:STEEL,position:[x,y,z-.006],size:[r*2,.012,r*2],rotation:[Math.PI/2,0,0]});
    a.push({primitive:'disc',finish:'paint',color:DARK,position:[x,y,z-.014],size:[r*1.77,.006,r*1.77],rotation:[Math.PI/2,0,0]});
    for(let i=0;i<=8;i++){
      const angle=(-.75+i*1.5/8)*Math.PI;
      a.push({primitive:'box',finish:'paint',color:i===8?0xe09b57:CREAM,position:[x+Math.sin(angle)*r*.72,y+Math.cos(angle)*r*.72,z-.019],size:[r*.045,r*.15,.003],rotation:[0,0,-angle]});
    }
  }
  return a;
}
export function gaugeTarget(kind: GaugeSpec['kind'], speedMs: number, throttle: number, id: DetailVessel): number {
  const raw=kind==='speed'?Math.abs(speedMs)*1.943844/(id==='zodiac'?12:16):Math.abs(throttle);
  return Number.isFinite(raw)?Math.min(1,Math.max(0,raw)):0;
}
export function smoothGauge(current:number,target:number,dt:number):number {
  const from=Number.isFinite(current)?Math.min(1,Math.max(0,current)):0;
  const to=Number.isFinite(target)?Math.min(1,Math.max(0,target)):0;
  const step=Number.isFinite(dt)?Math.min(.1,Math.max(0,dt)):0;
  return from+(to-from)*(-Math.expm1(-step/.16));
}
export function fittingTriangles(f:Fitting):number {return f.primitive==='box'?12:48; /* closed 12-segment cylinder */}
