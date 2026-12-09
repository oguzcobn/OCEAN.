/** Actual Three.js object lifecycle check, no renderer or GPU required. */
import * as assert from 'node:assert/strict';
import * as THREE from 'three';
import { VesselDetails } from '../src/engine/VesselDetails';
import { type DetailVessel } from '../src/engine/VesselDetailLayout';
for(const id of ['zodiac','mahogany_launch','cargo_ship'] as DetailVessel[]){
 const root=new THREE.Group(), dash=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial());root.add(dash);
 const d=new VesselDetails(id,root,id==='cargo_ship'?undefined:dash),s=d.getStats();
 const meshes:THREE.InstancedMesh[]=[];root.traverse(o=>{if(o instanceof THREE.InstancedMesh)meshes.push(o);});
 assert.equal(meshes.length,s.batches);assert.equal(meshes.reduce((n,m)=>n+m.count,0),s.instances);
 assert.equal(meshes.reduce((n,m)=>n+m.count*(m.geometry.index?.count??m.geometry.attributes.position.count)/3,0),s.triangles);
 const resources=new Set<THREE.BufferGeometry|THREE.Material>();const matrix=new THREE.Matrix4();
 for(const m of meshes){assert.equal(m.castShadow,false);resources.add(m.geometry);if(!Array.isArray(m.material))resources.add(m.material);for(let i=0;i<m.count;i++){m.getMatrixAt(i,matrix);assert.ok(matrix.elements.every(Number.isFinite));}}
 const needle=meshes.find(m=>m.name==='stage06-gauge-needles');const before=needle?.instanceMatrix.array.slice();
 for(let i=0;i<60;i++)d.update(1/60,4,1);
 if(needle){assert.ok(d.getStats().readings.every(v=>v>0));assert.notDeepEqual(needle.instanceMatrix.array,before);}
 let disposed=0,instanceDisposed=0;for(const r of resources)r.addEventListener('dispose',()=>disposed++);for(const m of meshes)m.addEventListener('dispose',()=>instanceDisposed++);
 d.dispose();d.dispose();assert.equal(disposed,resources.size);assert.equal(instanceDisposed,meshes.length);assert.equal(root.children.length,1);assert.equal(dash.children.length,0);assert.ok(d.getStats().disposed);
 dash.geometry.dispose();(dash.material as THREE.Material).dispose();console.log('PASS actual Three.js instance counts, animation, disposal',id,s);
}
console.log('3/3 Stage 06 Three.js object tests passed');
