import * as THREE from 'three';
import { deckFittings, helmFittings, helmGauges, gaugeTarget, smoothGauge, fittingTriangles, type DetailVessel, type Fitting, type GaugeSpec } from './VesselDetailLayout';
/** Visual-only instanced fittings; no changes to collision, hydrodynamics or vessel registry. */
export class VesselDetails {
  private readonly groups: THREE.Group[]=[];
  private readonly batches: THREE.InstancedMesh[]=[];
  private readonly materials: THREE.MeshStandardMaterial[]=[];
  private readonly geometries: THREE.BufferGeometry[]=[];
  private readonly dummy=new THREE.Object3D();
  private readonly color=new THREE.Color();
  private readonly gauges: GaugeSpec[];
  private readonly readings: number[];
  private needles: THREE.InstancedMesh|null=null;
  private disposed=false;
  private triangles=0;
  private count=0;
  private readonly box: THREE.BoxGeometry;
  private readonly disc: THREE.CylinderGeometry;
  private readonly paint: THREE.MeshStandardMaterial;
  private readonly metal: THREE.MeshStandardMaterial;
  constructor(private readonly id: DetailVessel, root: THREE.Group, dash?: THREE.Mesh){
    this.box=new THREE.BoxGeometry(1,1,1);
    this.disc=new THREE.CylinderGeometry(.5,.5,1,12,1);
    this.geometries.push(this.box,this.disc);
    this.paint=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.66,metalness:.05});
    this.metal=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.34,metalness:.7});
    this.materials.push(this.paint,this.metal);
    this.build(root,deckFittings(id),'deck');
    this.gauges=dash?helmGauges(id):[];
    this.readings=this.gauges.map(()=>0);
    if(dash&&this.gauges.length){
      const group=this.build(dash,helmFittings(this.gauges),'helm');
      this.needles=new THREE.InstancedMesh(this.box,this.paint,this.gauges.length);
      this.needles.name='stage06-gauge-needles';
      this.needles.castShadow=false;this.needles.receiveShadow=false;
      this.needles.frustumCulled=false; // needles stay on tiny fixed dials; avoid stale instance bounds
      this.needles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for(let i=0;i<this.gauges.length;i++)this.needles.setColorAt(i,this.color.setHex(0xff9f55));
      if(this.needles.instanceColor)this.needles.instanceColor.needsUpdate=true;
      group.add(this.needles);this.batches.push(this.needles);
      this.count+=this.gauges.length;this.triangles+=12*this.gauges.length;
      this.writeNeedles();
    }
  }
  private build(parent:THREE.Object3D, fittings: Fitting[],suffix:string):THREE.Group{
    const group=new THREE.Group();group.name=`stage06-${this.id}-${suffix}`;
    parent.add(group);this.groups.push(group);
    for(const primitive of ['box','disc'] as const)for(const finish of ['paint','metal'] as const){
      const entries=fittings.filter(f=>f.primitive===primitive&&f.finish===finish);
      if(!entries.length)continue;
      const mesh=new THREE.InstancedMesh(primitive==='box'?this.box:this.disc,finish==='paint'?this.paint:this.metal,entries.length);
      mesh.name=`stage06-${suffix}-${primitive}-${finish}`;
      // Small fittings use existing lighting, without additional shadow passes.
      mesh.castShadow=false;mesh.receiveShadow=true;
      entries.forEach((f,i)=>{
        this.dummy.position.set(...f.position);this.dummy.scale.set(...f.size);this.dummy.rotation.set(...f.rotation);this.dummy.updateMatrix();
        mesh.setMatrixAt(i,this.dummy.matrix);mesh.setColorAt(i,this.color.setHex(f.color));
        this.triangles+=fittingTriangles(f);
      });
      mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
      mesh.computeBoundingSphere();group.add(mesh);this.batches.push(mesh);this.count+=entries.length;
    }
    return group;
  }
  private writeNeedles(){
    if(!this.needles)return;
    for(let i=0;i<this.gauges.length;i++){
      const g=this.gauges[i], a=(-.75+1.5*this.readings[i])*Math.PI, r=g.radius;
      this.dummy.position.set(g.x+Math.sin(a)*r*.28,g.y+Math.cos(a)*r*.28,g.z-.024);
      this.dummy.rotation.set(0,0,-a);this.dummy.scale.set(r*.055,r*.60,.004);this.dummy.updateMatrix();
      this.needles.setMatrixAt(i,this.dummy.matrix);
    }
    this.needles.instanceMatrix.needsUpdate=true;
  }
  update(dt:number,speedMs:number,throttle:number){
    if(this.disposed||!this.needles)return;
    let dirty=false;
    for(let i=0;i<this.gauges.length;i++){
      const next=smoothGauge(this.readings[i],gaugeTarget(this.gauges[i].kind,speedMs,throttle,this.id),dt);
      if(Math.abs(next-this.readings[i])>1e-5){this.readings[i]=next;dirty=true;}
    }
    if(dirty)this.writeNeedles();
  }
  getStats(){return {id:this.id,instances:this.count,batches:this.batches.length,triangles:this.triangles,gauges:this.gauges.length,readings:[...this.readings],disposed:this.disposed};}
  dispose(){
    if(this.disposed)return;this.disposed=true;
    for(const group of this.groups)group.removeFromParent();
    for(const batch of this.batches)batch.dispose();
    for(const geo of this.geometries)geo.dispose();
    for(const mat of this.materials)mat.dispose();
  }
}
