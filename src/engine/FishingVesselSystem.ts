import * as THREE from 'three';
import {FISHING_VESSEL, fishingHullGeometry, fishingHalfBeam} from './FishingVesselProfile';
/** Original procedural displacement fishing vessel. Working gear is decorative; no net/catch physics. */
export class FishingVesselModel {
 readonly group=new THREE.Group();
 private readonly geometries=new Set<THREE.BufferGeometry>();
 private readonly materials=new Set<THREE.Material>();
 private readonly prop=new THREE.Group();
 private readonly rudder=new THREE.Group();
 private readonly radar=new THREE.Group();
 private readonly needles:THREE.Group[]=[];
 private readonly nav:THREE.MeshStandardMaterial[]=[];
 private disposed=false;
 constructor(){
  this.group.name='FishingVessel18m';
  const mat=(color:number,roughness=.6,metalness=0)=>{const m=new THREE.MeshStandardMaterial({color,roughness,metalness});this.materials.add(m);return m;};
  const hull=mat(0x164c63,.43,.15), cream=mat(0xe1ded0,.62), red=mat(0x913b31,.6,.18), deck=mat(0x7c8882,.87), steel=mat(0x9aa3a6,.48,.75), dark=mat(0x182a30,.6), glass=mat(0x284953,.19,.25), rope=mat(0xb7a378,.91), orange=mat(0xe5a34b,.7);
  const mesh=(g:THREE.BufferGeometry,m:THREE.Material,x=0,y=0,z=0,parent:THREE.Object3D=this.group)=>{this.geometries.add(g);const o=new THREE.Mesh(g,m);o.position.set(x,y,z);parent.add(o);return o;};
  const bg=new THREE.BoxGeometry(1,1,1),cg=new THREE.CylinderGeometry(1,1,1,12),sg=new THREE.SphereGeometry(1,12,8);
  const box=(m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,parent:THREE.Object3D=this.group)=>{const o=mesh(bg,m,x,y,z,parent);o.scale.set(sx,sy,sz);return o;};
  const cyl=(m:THREE.Material,x:number,y:number,z:number,r:number,h:number,parent:THREE.Object3D=this.group)=>{const o=mesh(cg,m,x,y,z,parent);o.scale.set(r,h,r);return o;};
  const rod=(m:THREE.Material,a:THREE.Vector3,b:THREE.Vector3,r=.045)=>{const v=b.clone().sub(a);const o=cyl(m,0,0,0,r,v.length());o.position.copy(a).add(b).multiplyScalar(.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());};
  const shape=fishingHullGeometry(),g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(shape.positions,3));g.setIndex(shape.indices);g.computeVertexNormals();mesh(g,hull);
  // Wheelhouse forward, broad open aft deck, ice-hold hatch, paired net drums and stern gantry.
  box(deck,0,1.38,-3.5,4.3,.06,9.0);box(cream,0,2.36,2.6,3.55,1.95,4.3);box(glass,0,3.43,2.6,3.46,.64,4.18);box(cream,0,3.86,2.57,3.92,.19,4.62);
  for(const x of [-1.76,1.76])for(const z of [.65,2.55,4.45])box(cream,x,3.42,z,.09,.7,.10);
  box(dark,0,2.02,.36,.8,1.15,.07);box(cream,0,1.65,5.4,2.5,.6,1.1);
  box(dark,0,1.47,-3.2,2.05,.15,2.15);box(steel,0,1.65,-3.2,1.92,.25,1.95);
  for(const x of [-1.25,1.25]){box(red,x,1.60,-5.6,1.27,.38,1.2);const drum=cyl(rope,x,2.04,-5.6,.49,.82);drum.rotation.z=Math.PI/2;for(const s of [-1,1])cyl(steel,x+s*.46,2.04,-5.6,.58,.09).rotation.z=Math.PI/2;}
  for(const s of [-1,1]){const x=s*1.9;rod(steel,new THREE.Vector3(x,1.45,-7.3),new THREE.Vector3(x*.78,4.7,-7.1),.11);rod(steel,new THREE.Vector3(x,1.45,-5.9),new THREE.Vector3(x*.78,4.7,-7.1),.07);}
  rod(steel,new THREE.Vector3(-1.48,4.7,-7.1),new THREE.Vector3(1.48,4.7,-7.1),.10);for(const x of [-.85,.85]){cyl(red,x,4.42,-7.1,.19,.16).rotation.z=Math.PI/2;rod(rope,new THREE.Vector3(x,4.4,-7.1),new THREE.Vector3(x,3.52,-7.1),.025);}
  for(const x of [-1.65,1.65]){box(orange,x,1.85,-.6,.65,.65,.88);box(cream,x,2.19,-.6,.69,.07,.92);}
  // Rail stations follow the working hull's beam, with an open stern working gap.
  for(const side of [-1,1]){const ps=[-8.3,-6.4,-4.2,-1.5,1.2,4,6.3,8.2].map(z=>new THREE.Vector3(side*fishingHalfBeam(z)*.9,2.04,z));for(let i=0;i<ps.length;i++){const p=ps[i];rod(steel,new THREE.Vector3(p.x,1.36,p.z),p);if(i)rod(steel,ps[i-1],p,.04);}}
  cyl(steel,0,4.72,2.8,.085,1.55);this.radar.position.set(0,5.51,2.8);this.group.add(this.radar);box(cream,0,0,0,1.35,.12,.24,this.radar);cyl(red,-1.1,4.35,.82,.21,.85);
  for(const [x,c] of [[-1.85,0xff3333],[1.85,0x33ff66],[0,0xffffff]]){const m=mat(c,.25);m.emissive.setHex(c);m.emissiveIntensity=0;this.nav.push(m);const lamp=mesh(sg,m,x,x===0?4.74:3.9,x===0?-7.1:2.45);lamp.scale.set(.1,.1,.1);}
  box(dark,0,2.8,4.05,1.65,.28,.45);for(const x of [-.43,.43]){cyl(dark,x,2.96,3.97,.16,.04).rotation.x=Math.PI/2;const pivot=new THREE.Group();pivot.position.set(x,2.96,3.94);this.group.add(pivot);box(orange,0,.055,0,.02,.115,.02,pivot);this.needles.push(pivot);}
  this.prop.position.set(0,-1.18,-8.2);this.group.add(this.prop);cyl(steel,0,0,0,.15,.38,this.prop).rotation.x=Math.PI/2;for(let i=0;i<4;i++){const blade=new THREE.Group();blade.rotation.z=i*Math.PI/2;this.prop.add(blade);const o=box(steel,0,.32,0,.23,.51,.08,blade);o.rotation.z=.24;}
  this.rudder.position.set(0,-1.13,-8.77);this.group.add(this.rudder);box(red,0,-.04,-.13,.13,.9,.55,this.rudder);
 }
 updateVisuals(dt:number,speed:number,throttle:number,rudder:number,sun:number){if(this.disposed)return;const t=Number.isFinite(dt)?Math.max(0,Math.min(dt,.05)):0;speed=Number.isFinite(speed)?speed:0;throttle=Number.isFinite(throttle)?Math.max(-.5,Math.min(1,throttle)):0;rudder=Number.isFinite(rudder)?Math.max(-1,Math.min(1,rudder)):0;this.prop.rotation.z=(this.prop.rotation.z+throttle*18*t)%(2*Math.PI);this.radar.rotation.y=(this.radar.rotation.y+t*1.6)%(2*Math.PI);this.rudder.rotation.y=rudder*.44;const v=[Math.min(1,Math.abs(speed)/FISHING_VESSEL.speedLimit),Math.min(1,Math.abs(throttle))];this.needles.forEach((n,i)=>n.rotation.z=2.2-4.4*v[i]);for(const m of this.nav)m.emissiveIntensity=sun<0?1.5:0;}
 getStats(){let meshes=0,triangles=0;this.group.traverse(o=>{if(o instanceof THREE.Mesh){meshes++;triangles+=(o.geometry.index?.count??o.geometry.getAttribute('position').count)/3;}});return {meshes,triangles,disposed:this.disposed,propellers:1,gauges:this.needles.length,netDrums:2};}
 dispose(){if(this.disposed)return;this.disposed=true;this.group.removeFromParent();this.group.clear();for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();this.geometries.clear();this.materials.clear();}
}
