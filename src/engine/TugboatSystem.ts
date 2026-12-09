import * as THREE from 'three';
import {TUGBOAT,tugHullGeometry,tugHalfBeam,type TugDrive} from './TugboatProfile';
/** Distinct procedural ASD harbour tug, with two visible steerable propulsion assemblies. */
export class TugboatModel {
 readonly group=new THREE.Group();
 private readonly geometries=new Set<THREE.BufferGeometry>();
 private readonly materials=new Set<THREE.Material>();
 private readonly pods:THREE.Group[]=[];
 private readonly screws:THREE.Group[]=[];
 private readonly radar=new THREE.Group();
 private readonly gauges:THREE.Group[]=[];
 private readonly nav:THREE.MeshStandardMaterial[]=[];
 private disposed=false;
 constructor(){
  this.group.name='ASDTugboat28m';
  const mat=(color:number,roughness=.6,metalness=0)=>{const m=new THREE.MeshStandardMaterial({color,roughness,metalness});this.materials.add(m);return m;};
  const hull=mat(0x173844,.52,.22),deck=mat(0x597a70,.9),cream=mat(0xe3e6dd,.58),yellow=mat(0xe5af37,.65),black=mat(0x202224,.95),glass=mat(0x2b505e,.19,.25),steel=mat(0x8f9da2,.45,.7),red=mat(0xa63729,.62),rope=mat(0x82705b,.85),bronze=mat(0x97834d,.43,.55);
  const mesh=(g:THREE.BufferGeometry,m:THREE.Material,x=0,y=0,z=0,parent:THREE.Object3D=this.group)=>{this.geometries.add(g);const o=new THREE.Mesh(g,m);o.position.set(x,y,z);parent.add(o);return o;};
  const bg=new THREE.BoxGeometry(1,1,1),cg=new THREE.CylinderGeometry(1,1,1,12),sg=new THREE.SphereGeometry(1,12,8);
  const box=(m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,parent:THREE.Object3D=this.group)=>{const o=mesh(bg,m,x,y,z,parent);o.scale.set(sx,sy,sz);return o;};
  const cyl=(m:THREE.Material,x:number,y:number,z:number,r:number,h:number,parent:THREE.Object3D=this.group)=>{const o=mesh(cg,m,x,y,z,parent);o.scale.set(r,h,r);return o;};
  const rod=(m:THREE.Material,a:THREE.Vector3,b:THREE.Vector3,r=.065)=>{const v=b.clone().sub(a);const o=cyl(m,0,0,0,r,v.length());o.position.copy(a).add(b).multiplyScalar(.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());};
  const shape=tugHullGeometry(),g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(shape.positions,3));g.setIndex(shape.indices);g.computeVertexNormals();mesh(g,hull);
  // Aft towing deck, large central two-tier superstructure, bridge with wrap-around glazing.
  box(deck,0,2.09,-7.2,9.0,.08,9.6);box(deck,0,2.09,7.6,7.4,.08,5.1);box(cream,0,3.55,1,7.0,2.9,9.1);box(cream,0,5.58,1.4,6.6,1.24,7.4);
  box(glass,0,6.69,1.4,7.1,1.0,6.7);box(cream,0,7.34,1.4,7.6,.32,7.1);box(cream,0,6.10,1.4,7.36,.18,6.9);
  for(const x of [-3.56,3.56])for(const z of [-1.6,0,1.8,4.4])box(cream,x,6.69,z,.13,1.06,.12);
  for(const z of [-1.95,4.75])for(const x of [-2.4,0,2.4])box(cream,x,6.69,z,.12,1.04,.14);
  for(const side of [-1,1]){const x=side*3.65;box(black,x,3.62,-.4,.13,1.9,1.0);box(glass,x,4.15,3.1,.11,.76,1.4);box(red,side*2.62,7.99,-1.65,.8,1.5,.8);cyl(black,side*2.62,8.82,-1.65,.31,.36);}
  // Twin-drum towing winch on stern, heavy fairlead, towing hook and emergency deck gear (visual only).
  box(yellow,0,2.42,-6.6,5.4,.62,2.8);for(const x of [-1.55,1.55]){const d=cyl(rope,x,3.28,-6.6,.80,1.8);d.rotation.z=Math.PI/2;for(const s of [-1,1])cyl(steel,x+s*.96,3.28,-6.6,.96,.13).rotation.z=Math.PI/2;}
  box(yellow,0,2.50,-11.2,3.8,.8,.8);for(const x of [-1.65,1.65])cyl(black,x,2.9,-11.2,.28,1.35);box(red,0,2.67,7.65,2.8,.95,1.45);for(const x of [-.7,.7])cyl(black,x,3.37,7.65,.36,.45);
  // Broad continuous rubber bumper made of hull-following segments; rounded bow clusters.
  for(const side of [-1,1]){const points=[-13,-11,-8,-4,0,4,7,9.5,11.5,13].map(z=>new THREE.Vector3(side*tugHalfBeam(z)*.96,1.33,z));for(let i=1;i<points.length;i++)rod(black,points[i-1],points[i],.48);for(const z of [-10,-5,0,5,9]){const x=side*tugHalfBeam(z)*.95;const f=cyl(black,x,1.67,z,.48,1.05);f.rotation.x=.16;}}
  for(const x of [-1.8,-.9,0,.9,1.8]){const z=13.2-Math.abs(x)*.6;const f=mesh(sg,black,x,1.37,z);f.scale.set(.63,.78,.56);}
  // Rail stanchions, aft access ladders, bollards and mast.
  for(const side of [-1,1]){const p=[-12.5,-9.5,-6.5,-3.7,3.7,6.3,9,11.8].map(z=>new THREE.Vector3(side*tugHalfBeam(z)*.86,3.0,z));for(let i=0;i<p.length;i++){rod(steel,new THREE.Vector3(p[i].x,2.05,p[i].z),p[i],.06);if(i&&!(i===4))rod(steel,p[i-1],p[i],.052);}}
  for(const x of [-3.2,3.2])for(const z of [-10.2,7.8]){cyl(steel,x,2.44,z,.25,.72);cyl(black,x,2.80,z,.38,.18);}
  cyl(steel,0,8.54,1.3,.13,2.3);this.radar.position.set(0,9.70,1.3);this.group.add(this.radar);box(cream,0,0,0,2.8,.19,.34,this.radar);cyl(cream,.7,8.20,3.0,.35,.68);
  for(const [x,y,z,c] of [[-3.82,7.05,1.5,0xff3333],[3.82,7.05,1.5,0x33ff66],[0,9.3,1.3,0xffffff],[0,6.5,-2.2,0xffffff]]){const m=mat(c,.25);m.emissive.setHex(c);m.emissiveIntensity=0;this.nav.push(m);const l=mesh(sg,m,x,y,z);l.scale.set(.16,.16,.16);}
  // Two visible 360-degree azimuth units. Shaft +Z local thrust, no nozzle/propeller CFD.
  for(const sign of [-1,1]){const pod=new THREE.Group();pod.name=sign<0?'port-azimuth':'starboard-azimuth';pod.position.set(sign*TUGBOAT.podX,TUGBOAT.podY,TUGBOAT.podZ);this.group.add(pod);this.pods.push(pod);cyl(steel,0,.60,0,.46,1.2,pod);box(steel,0,0,0,.8,.68,1.7,pod);const screw=new THREE.Group();screw.position.z=-.84;pod.add(screw);this.screws.push(screw);cyl(bronze,0,0,0,.19,.55,screw).rotation.x=Math.PI/2;for(let k=0;k<4;k++){const blade=new THREE.Group();blade.rotation.z=k*Math.PI/2;screw.add(blade);const o=box(bronze,0,.60,0,.44,.91,.13,blade);o.rotation.z=.25;}}
  // Bridge instrumentation (two thrust command indicators).
  box(black,0,6.28,3.75,3.2,.4,.8);for(const x of [-.76,.76]){const q=new THREE.Group();q.position.set(x,6.60,3.3);this.group.add(q);box(yellow,0,.13,0,.06,.28,.05,q);this.gauges.push(q);}
 }
 updateVisuals(dt:number,_speed:number,drive:TugDrive,sun:number){if(this.disposed)return;const t=Number.isFinite(dt)?Math.max(0,Math.min(dt,.05)):0;for(const [i,p] of [drive.port,drive.starboard].entries()){const a=Number.isFinite(p.angle)?p.angle:0,power=Number.isFinite(p.power)?Math.max(0,Math.min(1,p.power)):0;this.pods[i].rotation.y=a;this.screws[i].rotation.z=(this.screws[i].rotation.z+power*20*t)%(2*Math.PI);this.gauges[i].rotation.z=2.2-4.4*power;}this.radar.rotation.y=(this.radar.rotation.y+t*1.4)%(2*Math.PI);for(const m of this.nav)m.emissiveIntensity=sun<0?1.5:0;}
 getStats(){let meshes=0,triangles=0;this.group.traverse(o=>{if(o instanceof THREE.Mesh){meshes++;triangles+=(o.geometry.index?.count??o.geometry.getAttribute('position').count)/3;}});return {meshes,triangles,disposed:this.disposed,pods:this.pods.length,propellers:this.screws.length,azimuthAngles:this.pods.map(p=>p.rotation.y),gauges:this.gauges.length};}
 dispose(){if(this.disposed)return;this.disposed=true;this.group.removeFromParent();this.group.clear();for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();this.geometries.clear();this.materials.clear();}
}
