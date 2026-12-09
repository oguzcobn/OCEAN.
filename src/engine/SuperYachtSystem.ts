import * as THREE from 'three';
import { SUPERYACHT, superYachtHullGeometry, superYachtHalfBeam } from './SuperYachtProfile';
/** Original procedural geometry; no external assets or lights. */
export class SuperYachtModel {
 readonly group=new THREE.Group();
 private readonly geometries=new Set<THREE.BufferGeometry>();
 private readonly materials=new Set<THREE.Material>();
 private readonly props:THREE.Group[]=[];
 private readonly rudders:THREE.Group[]=[];
 private readonly needles:THREE.Mesh[]=[];
 private readonly nav:THREE.MeshStandardMaterial[]=[];
 private disposed=false;
 constructor(){
  this.group.name='SuperYacht35m';
  const mat=(color:number,roughness=.45,metalness=0)=>{const m=new THREE.MeshStandardMaterial({color,roughness,metalness});this.materials.add(m);return m;};
  const white=mat(0xe9edf0,.28,.12),blue=mat(0x183c51,.31,.25),glass=mat(0x294653,.18,.35),teak=mat(0x9b7048,.78),steel=mat(0xb9c2c9,.24,.8),cream=mat(0xf0e7d4,.8),black=mat(0x172027,.52),needle=mat(0xe9a54b,.5);
  const mesh=(g:THREE.BufferGeometry,m:THREE.Material,x=0,y=0,z=0,parent:THREE.Object3D=this.group)=>{this.geometries.add(g);const o=new THREE.Mesh(g,m);o.position.set(x,y,z);parent.add(o);return o;};
  const boxGeo=new THREE.BoxGeometry(1,1,1),cylGeo=new THREE.CylinderGeometry(1,1,1,12),sphereGeo=new THREE.SphereGeometry(1,12,8);
  const box=(m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,parent:THREE.Object3D=this.group)=>{const o=mesh(boxGeo,m,x,y,z,parent);o.scale.set(sx,sy,sz);return o;};
  const cyl=(m:THREE.Material,x:number,y:number,z:number,r:number,h:number,parent:THREE.Object3D=this.group)=>{const o=mesh(cylGeo,m,x,y,z,parent);o.scale.set(r,h,r);return o;};
  const rod=(m:THREE.Material,a:THREE.Vector3,b:THREE.Vector3,r=.025)=>{const v=b.clone().sub(a);const o=cyl(m,0,0,0,r,v.length());o.position.copy(a).add(b).multiplyScalar(.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());};
  const hull=superYachtHullGeometry(),geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(hull.positions,3));geo.setIndex(hull.indices);geo.computeVertexNormals();mesh(geo,white);
  // Three stepped deck levels, beach club, bridge and open flybridge; independent 35 m layout.
  box(teak,0,2.34,-10.8,5.9,.08,10.4);
  box(teak,0,.68,-17.9,5.6,.18,.8);
  box(white,0,3.55,-.3,5.9,2.5,16.8);
  box(glass,0,4.25,-.3,5.98,1.05,14.8);
  box(white,0,4.88,-.8,6.45,.24,18.4);
  box(teak,0,5.04,-6.4,5.6,.08,6.5);
  box(white,0,6.05,2.0,4.8,2.1,10.8);
  box(glass,0,6.65,2,4.88,1.02,10.85);
  box(white,0,7.22,1.1,5.2,.22,12.9);
  box(teak,0,7.38,-1.5,4.7,.10,7.7);
  box(white,0,8.47,.0,4.85,.20,6.2);
  for(const x of [-2.15,2.15])for(const z of [-2.6,2.6])cyl(steel,x,7.97,z,.075,1.0);
  for(const side of [-1,1]){
    for(const z of [-7,-3.5,0,3.5,7])box(white,side*3.03,4.25,z,.13,1.1,.15);
    for(const z of [-2.8,0,2.8,5.6])box(white,side*2.48,6.65,z,.13,1.1,.14);
    for(const z of [-12,-8,-4,0,4,8,11.8])box(blue,side*(superYachtHalfBeam(z)*.97+.025),1.45,z,.06,.48,1.5);
    for(const z of [-13,-9.8]){box(cream,side*2.3,2.78,z,.8,.85,2.4);box(cream,side*2.63,3.1,z,.22,.9,2.4);}
    box(cream,side*1.23,5.36,-7.3,1.05,.60,2.4);
    box(cream,side*1.25,7.69,-2.8,.9,.54,1.8);
    const rail=[-16,-12,-8,-4,1,6,10,13.6,16.6].map(z=>new THREE.Vector3(side*superYachtHalfBeam(z)*.92,3.18,z));
    for(let i=0;i<rail.length;i++){const p=rail[i];rod(steel,new THREE.Vector3(p.x,2.30,p.z),p,.045);if(i)rod(steel,rail[i-1],p,.035);}
    for(const y of [5.8,8.0]){const x=side*(y<6?2.86:2.28),z0=y<6?-9.0:-5.2,z1=y<6?-4.0:1.7;rod(steel,new THREE.Vector3(x,y,z0),new THREE.Vector3(x,y,z1),.035);for(const z of [z0,(z0+z1)/2,z1])rod(steel,new THREE.Vector3(x,y-.75,z),new THREE.Vector3(x,y,z),.04);}
  }
  box(cream,0,2.64,10.8,3.55,.5,3.8);box(teak,0,3.03,-11.4,2.05,.14,1.45);cyl(steel,0,2.67,-11.4,.12,.66);
  // Stern steps and contrasting band, anchored to the new hull.
  for(let i=0;i<4;i++)box(teak,0,.89+i*.36,-17.67+i*.25,2.5,.13,.33);
  cyl(steel,0,9.2,.8,.10,1.5);box(white,0,9.96,.8,1.75,.15,.30);
  for(const x of [-1.15,1.15]){const dome=mesh(sphereGeo,white,x,8.91,.6);dome.scale.set(.45,.52,.45);}
  box(black,0,6.25,6.1,2.65,.38,.55);
  for(const x of [-.65,.65]){cyl(black,x,6.49,5.79,.22,.05).rotation.x=Math.PI/2;const pivot=new THREE.Group();pivot.position.set(x,6.49,5.75);this.group.add(pivot);this.needles.push(box(needle,0,.08,0,.03,.16,.025,pivot));}
  for(const [x,c] of [[-3.06,0xff3333],[3.06,0x33ff66],[0,0xffffff]]){const m=mat(c,.25);m.emissive.setHex(c);m.emissiveIntensity=0;this.nav.push(m);const o=mesh(sphereGeo,m,x,x===0?3.1:5.05,x===0?-16.7:1.2);o.scale.set(.12,.12,.12);}
  for(const x of [-1.65,1.65]){const p=new THREE.Group();p.position.set(x,-1.6,-15.45);this.group.add(p);cyl(steel,0,0,0,.18,.56,p).rotation.x=Math.PI/2;for(let i=0;i<4;i++){const blade=new THREE.Group();blade.rotation.z=i*Math.PI/2;p.add(blade);box(steel,0,.31,0,.23,.5,.08,blade).rotation.z=.25;}this.props.push(p);const rud=new THREE.Group();rud.position.set(x,-1.45,-16.5);this.group.add(rud);box(blue,0,0,-.16,.18,1.0,.65,rud);this.rudders.push(rud);}

 }
 updateVisuals(dt:number,speed:number,throttle:number,rudder:number,sun:number){if(this.disposed)return;const t=Number.isFinite(dt)?Math.max(0,Math.min(dt,.05)):0;speed=Number.isFinite(speed)?speed:0;throttle=Number.isFinite(throttle)?Math.max(-.5,Math.min(1,throttle)):0;for(let i=0;i<this.props.length;i++)this.props[i].rotation.z+=(i===0?1:-1)*throttle*24*t;for(const r of this.rudders)r.rotation.y=Number.isFinite(rudder)?Math.max(-1,Math.min(1,rudder))*.4:0;const v=[Math.min(1,Math.abs(speed)/SUPERYACHT.speedLimit),Math.min(1,Math.abs(throttle))];for(let i=0;i<this.needles.length;i++)this.needles[i].parent!.rotation.z=2.2-4.4*v[i];for(const m of this.nav)m.emissiveIntensity=sun<0?1.5:0;}
 getStats(){let meshes=0,triangles=0;this.group.traverse(o=>{if(o instanceof THREE.Mesh){meshes++;triangles+=(o.geometry.index?.count??o.geometry.getAttribute('position').count)/3;}});return {meshes,triangles,disposed:this.disposed,propellers:this.props.length,gauges:this.needles.length,deckLevels:3,rudders:this.rudders.length};}
 dispose(){if(this.disposed)return;this.disposed=true;this.group.removeFromParent();this.group.clear();for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();this.geometries.clear();this.materials.clear();}
}
