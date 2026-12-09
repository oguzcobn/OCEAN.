/* Explicit scene-graph test double for environments without Three.js. No rendering or real triangle certification. */
const math=require('./stage13d-math-mock.cjs');
math.Vector3.prototype.clone=function(){return new math.Vector3(this.x,this.y,this.z)};
math.Quaternion.prototype.setFromUnitVectors=function(){return this};
class Resource{constructor(){this.events={}}addEventListener(n,f){(this.events[n]??=[]).push(f)}dispose(){for(const f of this.events.dispose??[])f()}}
class BufferGeometry extends Resource{constructor(){super();this.attributes={position:{count:0}};this.index=null}setAttribute(k,v){this.attributes[k]=v;return this}setIndex(v){this.index={count:v.length};return this}computeVertexNormals(){}getAttribute(k){return this.attributes[k]}}
class BoxGeometry extends BufferGeometry{constructor(){super();this.index={count:36}}}
class CylinderGeometry extends BufferGeometry{constructor(r1,r2,h,n){super();this.index={count:12*n}}}
class SphereGeometry extends BufferGeometry{constructor(r,w,h){super();this.index={count:6*w*(h-1)}}}
class Float32BufferAttribute{constructor(a,n){this.count=a.length/n}}
class Material extends Resource{constructor(){super();this.emissive={setHex(){}};this.emissiveIntensity=0}}
class MeshStandardMaterial extends Material{}
class Object3D{constructor(){this.children=[];this.position=new math.Vector3();this.scale=new math.Vector3(1,1,1);this.rotation=new math.Euler();this.quaternion=new math.Quaternion();this.parent=null;this.visible=true}add(o){o.removeFromParent();this.children.push(o);o.parent=this}removeFromParent(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}}clear(){for(const c of [...this.children])c.removeFromParent()}traverse(f){f(this);for(const c of this.children)c.traverse(f)}}
class Group extends Object3D{}class Mesh extends Object3D{constructor(geometry,material){super();this.geometry=geometry;this.material=material}}
module.exports={...math,BufferGeometry,BoxGeometry,CylinderGeometry,SphereGeometry,Float32BufferAttribute,Material,MeshStandardMaterial,Object3D,Group,Mesh};
