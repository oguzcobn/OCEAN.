import * as THREE from 'three';
import { type AnimalPose, type Habitat, nearbyHabitats, fishPose, whalePose, hasWaterClearance, MAX_FISH, MAX_SCHOOLS, FISH_PER_SCHOOL } from './EcosystemDynamics';

export interface EcosystemHabitat { seed: number; heightAt: (x: number,z: number)=>number; }
export interface EcosystemStats { seed: number | null; schools: number; fish: number; whales: number; batches: number; disposed: boolean; revision: number; }
// Ring-profile mesh, longitudinal axis +Z. Body, tapered peduncle and separate articulated fluke.
function bodyGeometry(profile: readonly [number,number,number][], sides: number, top: number, bottom: number): THREE.BufferGeometry {
  const vertices: number[] = [], colors: number[] = [], indices: number[] = [];
  const dark=new THREE.Color(top), pale=new THREE.Color(bottom), c=new THREE.Color();
  for(let j=0;j<profile.length;j++) for(let i=0;i<sides;i++) {
    const [z,w,h]=profile[j], a=i*2*Math.PI/sides, y=Math.sin(a);
    vertices.push(Math.cos(a)*w,y*h,z); c.copy(pale).lerp(dark,.5+.5*y);colors.push(c.r,c.g,c.b);
    if(j<profile.length-1){const a=j*sides+i,b=j*sides+(i+1)%sides;indices.push(a,b,b+sides,a,b+sides,a+sides);}
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.setIndex(indices);g.computeVertexNormals();return g;
}
function finGeometry(vertices: number[], triangles: number[]): THREE.BufferGeometry {
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setIndex(triangles);g.computeVertexNormals();return g;
}
const WHALE_PROBES: readonly [number,number][] = [[0,0],[6,0],[-6,0],[0,6],[0,-6]];
const emptyPose=():AnimalPose=>({x:0,y:0,z:0,yaw:0,pitch:0,tail:0,size:1});
export class MarineEcosystem {
  readonly group=new THREE.Group();
  private readonly fishBody:THREE.InstancedMesh;
  private readonly fishTail:THREE.InstancedMesh;
  private readonly whaleBody:THREE.InstancedMesh;
  private readonly whaleTail:THREE.InstancedMesh;
  private readonly whaleFins:THREE.InstancedMesh;
  private readonly meshes:THREE.InstancedMesh[];
  private readonly pose=emptyPose();
  private readonly root=new THREE.Object3D();
  private readonly local=new THREE.Object3D();
  private readonly matrix=new THREE.Matrix4();
  private readonly schools:Habitat[]=[];
  private readonly whales:Habitat[]=[];
  private seed:number|null=null;
  private anchorX=Infinity; private anchorZ=Infinity;
  private schoolCount=0; private fishCount=0; private whaleCount=0;
  private disposed=false; private revision=0;
  constructor(scene:THREE.Scene){
    const bodyMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.46,metalness:.05,side:THREE.DoubleSide});
    const fishFin=new THREE.MeshStandardMaterial({color:0x667d87,roughness:.58,side:THREE.DoubleSide});
    const whaleFin=new THREE.MeshStandardMaterial({color:0x394d59,roughness:.67,side:THREE.DoubleSide});
    const batch=(geo:THREE.BufferGeometry,mat:THREE.Material,cap:number,name:string)=>{const m=new THREE.InstancedMesh(geo,mat,cap);m.name=name;m.count=0;m.frustumCulled=false;m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.group.add(m);return m;};
    this.fishBody=batch(bodyGeometry([[-.38,.015,.025],[-.23,.075,.105],[.05,.115,.145],[.26,.085,.095],[.39,.002,.004]],8,0x355c70,0xc2d1d4),bodyMat,MAX_FISH,'ecosystem-fish-body');
    this.fishTail=batch(finGeometry([0,0,0,0,.14,-.16,0,.015,-.10,0,-.14,-.16],[0,1,2,0,2,3]),fishFin,MAX_FISH,'ecosystem-fish-tail');
    this.whaleBody=batch(bodyGeometry([[-4.3,.14,.16],[-3.1,.40,.48],[-1.7,.76,.83],[.2,1.02,1.05],[2.1,.91,.90],[3.7,.64,.65],[4.6,.24,.27],[4.78,.015,.025]],12,0x243641,0x81909a),bodyMat,1,'ecosystem-whale-body');
    this.whaleTail=batch(finGeometry([0,0,0,-2.15,.06,-.72,-1.35,0,-1.35,0,0,-.96,1.35,0,-1.35,2.15,.06,-.72],[0,1,2,0,2,3,0,3,4,0,4,5]),whaleFin,1,'ecosystem-whale-fluke');
    this.whaleFins=batch(finGeometry([-.75,-.15,1.4,-2.3,-.43,.2,-.88,-.25,-.7,.75,-.15,1.4,2.3,-.43,.2,.88,-.25,-.7,0,.72,-1.5,0,1.33,-2.25,0,.49,-2.8],[0,1,2,3,4,5,6,7,8]),whaleFin,1,'ecosystem-whale-fins');
    this.meshes=[this.fishBody,this.fishTail,this.whaleBody,this.whaleTail,this.whaleFins];this.group.name='Stage08MarineEcosystem';this.group.visible=false;scene.add(this.group);
  }
  private hide(){this.group.visible=false;this.schoolCount=this.fishCount=this.whaleCount=0;for(const m of this.meshes)m.count=0;}
  private place(body:THREE.InstancedMesh,tail:THREE.InstancedMesh,index:number,p:AnimalPose,tailZ:number,whale=false){
    this.root.position.set(p.x,p.y,p.z);this.root.rotation.set(-p.pitch,p.yaw,0,'YXZ');this.root.scale.setScalar(p.size);this.root.updateMatrix();body.setMatrixAt(index,this.root.matrix);
    this.local.position.set(0,0,tailZ);this.local.rotation.set(whale?p.tail:0,whale?0:p.tail,0);this.local.updateMatrix();this.matrix.multiplyMatrices(this.root.matrix,this.local.matrix);tail.setMatrixAt(index,this.matrix);
    if(whale)this.whaleFins.setMatrixAt(index,this.root.matrix);
  }
  update(habitat:EcosystemHabitat|null, enabled:boolean, underwater:boolean, x:number,z:number,t:number, water:(x:number,z:number,t?:number)=>number, boat:Readonly<THREE.Vector3>|null):void {
    if(this.disposed)return;
    if(!habitat||!enabled||![x,z,t,habitat.seed].every(Number.isFinite)){this.seed=habitat?.seed??null;this.anchorX=this.anchorZ=Infinity;this.hide();return;}
    if(this.seed!==habitat.seed||Math.hypot(x-this.anchorX,z-this.anchorZ)>8){this.seed=habitat.seed;this.anchorX=x;this.anchorZ=z;nearbyHabitats(habitat.seed,x,z,'school',this.schools);nearbyHabitats(habitat.seed,x,z,'whale',this.whales);}
    this.schoolCount=this.fishCount=this.whaleCount=0;
    // Underwater visibility is intentional: surface shader is not a transparent refractive scene pass.
    if(underwater)for(let k=0;k<Math.min(4,this.schools.length);k++){if(this.schoolCount>=MAX_SCHOOLS)break;const h=this.schools[k],start=this.fishCount;
      for(let i=0;i<FISH_PER_SCHOOL;i++){const p=fishPose(h,i,t,this.pose);const surface=water(p.x,p.z,t);p.y+=surface;const bottom=habitat.heightAt(p.x,p.z);if(!hasWaterClearance(p.y,bottom,surface,.25,.25)||Math.hypot(x-p.x,z-p.z)>60)continue;this.place(this.fishBody,this.fishTail,this.fishCount++,p,-.38);}
      if(this.fishCount>start)this.schoolCount++;
    }
    for(let k=0;k<Math.min(3,this.whales.length);k++){const h=this.whales[k],p=whalePose(h,t,this.pose);const surface=water(p.x,p.z,t);p.y+=surface;
      if(!Number.isFinite(p.y)||Math.hypot(x-p.x,z-p.z)>160||(!underwater&&p.y<surface-1.0)||(boat&&Math.hypot(boat.x-p.x,boat.z-p.z)<18))continue;
      // Keep the entire large cosmetic animal away from shallow terrain and shore.
      let deep=true;for(const [dx,dz] of WHALE_PROBES){const floor=habitat.heightAt(p.x+dx,p.z+dz);if(!Number.isFinite(floor)||floor>Math.min(-10,p.y-2)){deep=false;break;}}
      if(!deep)continue;this.place(this.whaleBody,this.whaleTail,0,p,-4.3,true);this.whaleCount=1;break;
    }
    this.fishBody.count=this.fishTail.count=this.fishCount;this.whaleBody.count=this.whaleTail.count=this.whaleFins.count=this.whaleCount;
    for(const m of this.meshes)if(m.count>0)m.instanceMatrix.needsUpdate=true;
    this.group.visible=this.fishCount+this.whaleCount>0;this.revision++;
  }
  getStats():EcosystemStats{return {seed:this.seed,schools:this.schoolCount,fish:this.fishCount,whales:this.whaleCount,batches:this.meshes.filter(m=>m.count>0).length,disposed:this.disposed,revision:this.revision};}
  dispose():void{if(this.disposed)return;this.disposed=true;this.hide();this.group.removeFromParent();const mats=new Set<THREE.Material>();for(const m of this.meshes){m.dispose();m.geometry.dispose();mats.add(m.material as THREE.Material);}for(const m of mats)m.dispose();this.group.clear();}
}
