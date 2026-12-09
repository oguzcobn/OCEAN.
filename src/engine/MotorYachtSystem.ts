import * as THREE from 'three';
import { MOTOR_YACHT, yachtHullGeometry, yachtHalfBeam } from './MotorYachtProfile';
/** Original procedural geometry; no external assets or lights. */
export class MotorYachtModel {
 readonly group=new THREE.Group();
 private readonly geometries=new Set<THREE.BufferGeometry>();
 private readonly materials=new Set<THREE.Material>();
 private readonly props:THREE.Group[]=[];
 private readonly needles:THREE.Mesh[]=[];
 private readonly nav:THREE.MeshStandardMaterial[]=[];
 private disposed=false;
 constructor(){
  this.group.name='MotorYacht12m';
  const mat=(color:number,roughness=.45,metalness=0)=>{const m=new THREE.MeshStandardMaterial({color,roughness,metalness});this.materials.add(m);return m;};
  const white=mat(0xe9edf0,.28,.12),blue=mat(0x183c51,.31,.25),glass=mat(0x294653,.18,.35),teak=mat(0x9b7048,.78),steel=mat(0xb9c2c9,.24,.8),cream=mat(0xf0e7d4,.8),black=mat(0x172027,.52),needle=mat(0xe9a54b,.5);
  const mesh=(g:THREE.BufferGeometry,m:THREE.Material,x=0,y=0,z=0,parent:THREE.Object3D=this.group)=>{this.geometries.add(g);const o=new THREE.Mesh(g,m);o.position.set(x,y,z);parent.add(o);return o;};
  const boxGeo=new THREE.BoxGeometry(1,1,1),cylGeo=new THREE.CylinderGeometry(1,1,1,12),sphereGeo=new THREE.SphereGeometry(1,12,8);
  const box=(m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,parent:THREE.Object3D=this.group)=>{const o=mesh(boxGeo,m,x,y,z,parent);o.scale.set(sx,sy,sz);return o;};
  const cyl=(m:THREE.Material,x:number,y:number,z:number,r:number,h:number,parent:THREE.Object3D=this.group)=>{const o=mesh(cylGeo,m,x,y,z,parent);o.scale.set(r,h,r);return o;};
  const rod=(m:THREE.Material,a:THREE.Vector3,b:THREE.Vector3,r=.025)=>{const v=b.clone().sub(a);const o=cyl(m,0,0,0,r,v.length());o.position.copy(a).add(b).multiplyScalar(.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());};
  const hull=yachtHullGeometry(),geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(hull.positions,3));geo.setIndex(hull.indices);geo.computeVertexNormals();mesh(geo,white);
  // Distinct cabin cruiser silhouette: aft cockpit, wraparound glazing, hardtop, bow sunpad and swim platform.
  box(teak,0,.975,-3.7,2.85,.06,3.4);box(teak,0,.52,-6.08,2.75,.12,.62);
  box(white,0,1.43,.25,2.8,.96,4.65);box(glass,0,2.08,.25,2.62,.53,3.96);box(white,0,2.42,.12,2.93,.16,4.6);
  const front=box(glass,0,2.01,2.41,2.42,.67,.10);front.rotation.x=-.34;
  for(const x of [-1.36,1.36]){for(const z of [-1.68,.15,1.88])box(white,x,2.08,z,.08,.58,.08);for(const z of [-3.4,-1.35,1.15,2.6])box(blue,Math.sign(x)*(yachtHalfBeam(z)*.958+.025),.48,z,.045,.22,.48);}
  box(cream,0,1.16,3.65,1.85,.25,1.8);box(cream,0,1.30,-4.95,2.5,.48,.56);box(cream,-1.17,1.22,-3.8,.5,.44,1.8);box(cream,1.17,1.22,-3.8,.5,.44,1.8);
  box(teak,0,1.53,-3.75,.85,.09,.7);cyl(steel,0,1.25,-3.75,.055,.5);
  box(black,.65,1.75,-2.23,.95,.35,.32);box(cream,.65,1.23,-2.88,.62,.45,.6);
  // Aft-facing dashboard in the cockpit. Needles turn around local Z.
  for(const x of [.39,.83]){const dial=cyl(black,x,1.78,-2.41,.12,.035);dial.rotation.x=Math.PI/2;const pivot=new THREE.Group();pivot.position.set(x,1.78,-2.438);this.group.add(pivot);const n=box(needle,0,.041,0,.018,.09,.018,pivot);this.needles.push(n);}
  // Rails follow bow contour, not through water or cabin.
  for(const s of [-1,1]){const points=[[-4.9,1.45],[-2.9,1.65],[1.1,1.62],[2.8,1.35],[4.5,.80],[5.65,.19]].map(([z,x])=>new THREE.Vector3(s*x,1.6,z));for(let i=0;i<points.length;i++){const p=points[i];rod(steel,new THREE.Vector3(p.x,1.0,p.z),p);if(i)rod(steel,points[i-1],p);}}
  cyl(steel,0,2.78,-.2,.045,.68);box(white,0,3.12,-.2,.66,.12,.23);
  for(const [x,c] of [[-1.48,0xff3333],[1.48,0x33ff66],[0,0xffffff]]){const m=mat(c,.25);m.emissive.setHex(c);m.emissiveIntensity=0;this.nav.push(m);const lamp=mesh(sphereGeo,m,x,x===0?1.59:2.47,x===0?-4.95:.5);lamp.scale.set(.09,.08,.10);}
  for(const x of [-.78,.78]){const p=new THREE.Group();p.position.set(x,-.64,-5.55);this.group.add(p);cyl(steel,0,0,0,.11,.24,p).rotation.x=Math.PI/2;for(let i=0;i<3;i++){const blade=new THREE.Group();blade.rotation.z=i*Math.PI*2/3;p.add(blade);box(steel,0,.20,0,.14,.32,.055,blade);}this.props.push(p);}
 }
 updateVisuals(dt:number,speed:number,throttle:number,_rudder:number,sun:number){if(this.disposed)return;const t=Number.isFinite(dt)?Math.max(0,Math.min(dt,.05)):0;speed=Number.isFinite(speed)?speed:0;throttle=Number.isFinite(throttle)?Math.max(-.5,Math.min(1,throttle)):0;for(let i=0;i<this.props.length;i++)this.props[i].rotation.z+=(i===0?1:-1)*throttle*24*t;const v=[Math.min(1,Math.abs(speed)/MOTOR_YACHT.speedLimit),Math.min(1,Math.abs(throttle))];for(let i=0;i<this.needles.length;i++)this.needles[i].parent!.rotation.z=2.2-4.4*v[i];for(const m of this.nav)m.emissiveIntensity=sun<0?1.5:0;}
 getStats(){let meshes=0,triangles=0;this.group.traverse(o=>{if(o instanceof THREE.Mesh){meshes++;triangles+=(o.geometry.index?.count??o.geometry.getAttribute('position').count)/3;}});return {meshes,triangles,disposed:this.disposed,propellers:this.props.length,gauges:this.needles.length};}
 dispose(){if(this.disposed)return;this.disposed=true;this.group.removeFromParent();this.group.clear();for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();this.geometries.clear();this.materials.clear();}
}
