/* Explicit scene-graph test double; only instance counts, animation and cleanup, not render validation. */
const scene=require('./stage13g-scene-mock.cjs');
scene.Vector3.prototype.setScalar=function(s){return this.set(s,s,s)};
scene.BufferGeometry.prototype.clearGroups=function(){this.groups=[]};
scene.BufferGeometry.prototype.addGroup=function(start,count,materialIndex){(this.groups??=[]).push({start,count,materialIndex})};
class Matrix4{makeScale(x,y,z){this.s=[x,y,z];return this}setPosition(x,y,z){this.p=[x,y,z];return this}}
class InstancedMesh extends scene.Mesh{constructor(g,m,count){super(g,m);this.count=count;this.instanceMatrix={};this.matrices=[]}setMatrixAt(i,m){this.matrices[i]=[...m.s,...m.p]}computeBoundingSphere(){}dispose(){this.disposed=true}}
module.exports={...scene,Matrix4,InstancedMesh};
