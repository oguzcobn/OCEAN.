import * as THREE from 'three';
import { MEGAYACHT, megaYachtHullGeometry, megaYachtHalfBeam } from './MegaYachtProfile';
/** Original procedural geometry; no external assets or lights. */
export class MegaYachtModel {
 readonly group=new THREE.Group();
 private readonly geometries=new Set<THREE.BufferGeometry>();
 private readonly materials=new Set<THREE.Material>();
 private readonly props:THREE.Group[]=[];
 private readonly rudders:THREE.Group[]=[];
 private readonly needles:THREE.Mesh[]=[];
 private readonly nav:THREE.MeshStandardMaterial[]=[];
 private disposed=false;
 private radar:THREE.Group|null=null;
 constructor(){
  this.group.name='MegaYacht80m';
  const mat=(color:number,roughness=.45,metalness=0)=>{const m=new THREE.MeshStandardMaterial({color,roughness,metalness});this.materials.add(m);return m;};
  const white=mat(0xe9edf0,.28,.12),blue=mat(0x183c51,.31,.25),glass=mat(0x294653,.18,.35),teak=mat(0x9b7048,.78),steel=mat(0xb9c2c9,.24,.8),cream=mat(0xf0e7d4,.8),black=mat(0x172027,.52),needle=mat(0xe9a54b,.5);
  const mesh=(g:THREE.BufferGeometry,m:THREE.Material,x=0,y=0,z=0,parent:THREE.Object3D=this.group)=>{this.geometries.add(g);const o=new THREE.Mesh(g,m);o.position.set(x,y,z);parent.add(o);return o;};
  const boxGeo=new THREE.BoxGeometry(1,1,1),cylGeo=new THREE.CylinderGeometry(1,1,1,12),sphereGeo=new THREE.SphereGeometry(1,12,8);
  const box=(m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,parent:THREE.Object3D=this.group)=>{const o=mesh(boxGeo,m,x,y,z,parent);o.scale.set(sx,sy,sz);return o;};
  const cyl=(m:THREE.Material,x:number,y:number,z:number,r:number,h:number,parent:THREE.Object3D=this.group)=>{const o=mesh(cylGeo,m,x,y,z,parent);o.scale.set(r,h,r);return o;};
  const rod=(m:THREE.Material,a:THREE.Vector3,b:THREE.Vector3,r=.025)=>{const v=b.clone().sub(a);const o=cyl(m,0,0,0,r,v.length());o.position.copy(a).add(b).multiplyScalar(.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());};
  const hull=megaYachtHullGeometry(),geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(hull.positions,3));geo.setIndex(hull.indices);geo.computeVertexNormals();mesh(geo,white);
  // Tapered deckhouses with chamfered corners, each level separately lofted.
  const cabin=(m:THREE.Material,y:number,h:number,z:number,w:number,l:number)=>{
    const points=[[-w*.5,-l*.40],[-w*.37,-l*.5],[w*.37,-l*.5],[w*.5,-l*.40],[w*.5,l*.32],[w*.32,l*.5],[-w*.32,l*.5],[-w*.5,l*.32]];
    const pos:number[]=[],idx:number[]=[];
    for(const top of [false,true])for(const [x,d] of points)pos.push(x*(top?.90:1),top?h:0,d*(top?.96:1));
    for(let i=0;i<8;i++){const j=(i+1)%8;idx.push(i,i+8,j+8,i,j+8,j);}for(let i=1;i<7;i++)idx.push(0,i,i+1,8,8+i+1,8+i);
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();return mesh(g,m,0,y,z);
  };
  // Beach club, main salon, owner deck, bridge, and sun deck (five levels).
  cabin(teak,4.51,.12,-25,11.0,25);cabin(white,4.55,3.1,-1,11.5,38);
  cabin(glass,6.1,1.25,-1,11.58,37);cabin(white,7.65,.30,-3,12.2,43);
  cabin(teak,7.96,.08,-22,10.6,14);cabin(white,7.95,3.1,1,10.2,30);
  cabin(glass,9.45,1.3,1,10.28,29);cabin(white,11.05,.32,-1,10.8,35);
  cabin(teak,11.4,.10,-15,9.0,13);cabin(white,11.38,3.0,6,8.9,23);
  cabin(glass,12.85,1.4,6,8.98,22.8);cabin(white,14.38,.3,4,9.5,26);
  cabin(teak,14.7,.12,-3,8.5,18);cabin(white,15.0,2.45,6,6.5,9);
  cabin(glass,16.05,1.05,6,6.56,8.8);cabin(white,17.45,.30,3,7.6,15);
  // Stern terrace, recessed pool represented by flat turquoise basin (not simulated fluid).
  box(teak,0,1.35,-40.5,9.1,.24,1.6);
  box(white,0,4.85,-29,5.8,.65,7.4);box(blue,0,5.19,-29,4.65,.05,6.2);
  for(const side of [-1,1]){
    for(const z of [-30,-24,-18,-12,-6,0,6,12,18,24,30])box(blue,side*(megaYachtHalfBeam(z)*.97+.025),2.9,z,.10,.68,2.0);
    for(const z of [-14,-7,0,7,14])box(white,side*5.72,6.7,z,.16,1.3,.22);
    for(const z of [-10,-3,4,11])box(white,side*5.08,10.1,z,.16,1.3,.22);
    for(const z of [-2,5,12])box(white,side*4.43,13.5,z,.14,1.4,.22);
    for(const z of [-34,-21]){box(cream,side*4.1,5.04,z,1.25,.65,2.6);box(cream,side*4.65,5.5,z,.24,.9,2.6);}
    for(const z of [-25,-19])box(cream,side*2.8,8.4,z,1.2,.65,2.9);
    for(const z of [-13,-7])box(cream,side*2.6,11.82,z,1.1,.62,2.8);
    for(let i=0;i<6;i++)box(teak,side*3.6,1.65+i*.46,-39.4+i*.50,1.9,.18,.65);
    const rail=[-38,-31,-24,-16,-8,0,9,18,26,32,37,39.2].map(z=>new THREE.Vector3(side*megaYachtHalfBeam(z)*.92,5.65,z));
    for(let i=0;i<rail.length;i++){const v=rail[i];rod(steel,new THREE.Vector3(v.x,4.52,v.z),v,.055);if(i)rod(steel,rail[i-1],v,.045);}
    for(const [y,x,z0,z1] of [[9.0,5.3,-28,-15],[12.5,4.6,-21,-9],[15.8,4.0,-12,4]]){rod(steel,new THREE.Vector3(side*x,y,z0),new THREE.Vector3(side*x,y,z1),.05);for(const z of [z0,(z0+z1)/2,z1])rod(steel,new THREE.Vector3(side*x,y-1,z),new THREE.Vector3(side*x,y,z),.055);}
  }
  // Foredeck tender garage hatches and mooring equipment, no functional crane.
  box(teak,0,4.65,25,6.4,.12,9.4);box(white,0,5.05,25,5.0,.70,6.6);for(const x of [-2.3,2.3])cyl(steel,x,4.95,34,.32,.70);
  for(const x of [-2.2,2.2]){const dome=mesh(sphereGeo,white,x,18.45,4);dome.scale.set(.85,1.0,.85);}
  cyl(steel,0,19.0,1.8,.16,2.9);const radar=new THREE.Group();radar.position.set(0,20.5,1.8);this.group.add(radar);box(white,0,0,0,3.6,.18,.35,radar);this.radar=radar;
  box(black,0,12.50,15,3.7,.45,.65);
  for(const x of [-.85,.85]){cyl(black,x,12.80,14.65,.32,.06).rotation.x=Math.PI/2;const pivot=new THREE.Group();pivot.position.set(x,12.80,14.60);this.group.add(pivot);this.needles.push(box(needle,0,.12,0,.04,.24,.035,pivot));}
  for(const [x,c] of [[-5.86,0xff3333],[5.86,0x33ff66],[0,0xffffff]]){const m=mat(c,.25);m.emissive.setHex(c);m.emissiveIntensity=0;this.nav.push(m);const o=mesh(sphereGeo,m,x,x===0?5.0:8.3,x===0?-38.5:5);o.scale.set(.19,.19,.19);}
  for(const x of [-3.15,3.15]){const p=new THREE.Group();p.position.set(x,-2.65,-35.2);this.group.add(p);cyl(steel,0,0,0,.32,.95,p).rotation.x=Math.PI/2;for(let i=0;i<5;i++){const blade=new THREE.Group();blade.rotation.z=i*Math.PI*2/5;p.add(blade);box(steel,0,.58,0,.42,.92,.15,blade).rotation.z=.3;}this.props.push(p);const rud=new THREE.Group();rud.position.set(x,-2.35,-37.5);this.group.add(rud);box(blue,0,0,-.30,.30,1.7,1.20,rud);this.rudders.push(rud);}

 }
 updateVisuals(dt:number,speed:number,throttle:number,rudder:number,sun:number){if(this.disposed)return;const t=Number.isFinite(dt)?Math.max(0,Math.min(dt,.05)):0;speed=Number.isFinite(speed)?speed:0;throttle=Number.isFinite(throttle)?Math.max(-.5,Math.min(1,throttle)):0;if(this.radar)this.radar.rotation.y+=t*1.1;for(let i=0;i<this.props.length;i++)this.props[i].rotation.z+=(i===0?1:-1)*throttle*24*t;for(const r of this.rudders)r.rotation.y=Number.isFinite(rudder)?Math.max(-1,Math.min(1,rudder))*.4:0;const v=[Math.min(1,Math.abs(speed)/MEGAYACHT.speedLimit),Math.min(1,Math.abs(throttle))];for(let i=0;i<this.needles.length;i++)this.needles[i].parent!.rotation.z=2.2-4.4*v[i];for(const m of this.nav)m.emissiveIntensity=sun<0?1.5:0;}
 getStats(){let meshes=0,triangles=0;this.group.traverse(o=>{if(o instanceof THREE.Mesh){meshes++;triangles+=(o.geometry.index?.count??o.geometry.getAttribute('position').count)/3;}});return {meshes,triangles,disposed:this.disposed,propellers:this.props.length,gauges:this.needles.length,deckLevels:5,rudders:this.rudders.length};}
 dispose(){if(this.disposed)return;this.disposed=true;this.group.removeFromParent();this.group.clear();for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();this.geometries.clear();this.materials.clear();}
}
