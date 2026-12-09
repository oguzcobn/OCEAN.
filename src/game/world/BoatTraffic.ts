import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyHaze, HazeUniforms } from './hazeMaterial';
import { planTraffic, advanceTraffic, circuitPosition, hullOccupies, type TrafficRoute, type TrafficPlayer } from './TrafficDynamics';
import type { OceanQuery } from './structures/BuoySystem';
import type { WorldLayout } from './types';


function buildBoat(kind: number) {
  const parts: THREE.BufferGeometry[] = [];
  function paint(g: THREE.BufferGeometry, color: string) {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    const c = new THREE.Color(color);
    const rgb = new Float32Array(flat.attributes.position.count * 3);
    for (let i=0; i<rgb.length; i+=3) { rgb[i]=c.r; rgb[i+1]=c.g; rgb[i+2]=c.b; }
    flat.setAttribute('color', new THREE.BufferAttribute(rgb,3));
    flat.deleteAttribute('uv');
    flat.computeVertexNormals();
    parts.push(flat);
  }
  function box(x: number,y: number,z: number,w: number,h: number,l: number,color: string) {
    paint(new THREE.BoxGeometry(w,h,l).translate(x,y,z),color);
  }
  const outline = new THREE.Shape();
  outline.moveTo(-1.28,-3.7); outline.lineTo(1.28,-3.7); outline.lineTo(1.45,0.6);
  outline.quadraticCurveTo(1.3,2.7,0,4.4); outline.quadraticCurveTo(-1.3,2.7,-1.45,0.6); outline.closePath();
  paint(new THREE.ExtrudeGeometry(outline,{depth:0.7,bevelSize:0.16,bevelThickness:0.22,bevelSegments:1})
    .rotateX(Math.PI/2).translate(0,0.68,0),['#325963','#b86b4d','#355a8b'][kind]);
  box(0,1,-0.35,2.1,0.5,2.8,'#e2d7bc');
  if (kind === 1) {
    box(0,4,0.4,0.1,7,0.1,'#816c4d');
    const sail = new THREE.BufferGeometry();
    sail.setAttribute('position',new THREE.Float32BufferAttribute([0,1.7,-2.6, 0,7.4,0.4, 0.26,1.7,0.4],3));
    paint(sail,'#f5e8c9');
  } else {
    box(0,1.6,0.2,1.95,0.75,1.9,'#476878');
    box(0,2.04,0.2,2.2,0.18,2.2,'#ebe4cc');
    if (kind === 2) box(0,1.13,-2.4,1.45,0.72,1.1,'#af8357');
  }
  const geometry = mergeGeometries(parts)!;
  parts.forEach(p=>p.dispose());
  return geometry;
}

export class BoatTraffic {
  readonly root = new THREE.Group();
  readonly vessels: { mesh: THREE.Mesh; route: TrafficRoute; speed: number }[] = [];
  private material: THREE.MeshStandardMaterial;
  private normal = new THREE.Vector3();
  private geometries = new Map<number, THREE.BufferGeometry>();
  private disposed = false;

  constructor(layout: WorldLayout, private ocean: OceanQuery, haze: HazeUniforms,
    private player: () => TrafficPlayer | null, clear: (x:number,z:number,yaw:number)=>boolean) {
    this.root.name = 'boat-traffic';
    this.material = applyHaze(new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.72,side:THREE.DoubleSide}),haze,'traffic');
    for (const route of planTraffic(layout,clear)) {
      let geometry=this.geometries.get(route.kind);
      if (!geometry) { geometry=buildBoat(route.kind); this.geometries.set(route.kind,geometry); }
      const mesh=new THREE.Mesh(geometry,this.material);
      mesh.name=['Balıkçı teknesi','Yelkenli','İkmal motoru'][route.kind];
      this.root.add(mesh);
      this.vessels.push({mesh,route,speed:route.speed});
    }
    this.update(0);
  }

  update(dt: number) {
    if(this.disposed)return;
    const player=this.player();
    for(const v of this.vessels){
      const r=v.route;
      v.speed=advanceTraffic(r,v.speed,dt,player);
      const {x:px,z:pz,yaw}=circuitPosition(r);
      v.mesh.position.set(px,this.ocean.getWaterHeight(px,pz),pz);
      this.ocean.getWaterNormal(px,pz,undefined,this.normal);
      const f=Math.sin(yaw),g=Math.cos(yaw);
      v.mesh.rotation.set(Math.atan2(this.normal.x*f+this.normal.z*g,this.normal.y)*.7,
        yaw,-Math.atan2(this.normal.x*g-this.normal.z*f,this.normal.y)*.7,'YXZ');
    }
  }

  getStats(){return {count:this.vessels.length,geometryCount:this.geometries.size,disposed:this.disposed,
    vessels:this.vessels.map(v=>({id:v.route.id,kind:v.route.kind,x:v.mesh.position.x,z:v.mesh.position.z,phase:v.route.phase,yaw:v.mesh.rotation.y,speed:v.speed,cruiseSpeed:v.route.speed,radius:v.route.radius}))};}

  occupies(x:number,z:number,radius:number){
    return !this.disposed&&this.vessels.some(({mesh})=>hullOccupies(x,z,radius,mesh.position.x,mesh.position.z,mesh.rotation.y));
  }

  dispose(){
    if(this.disposed)return;
    this.disposed=true;this.root.removeFromParent();this.root.clear();
    for(const geometry of this.geometries.values())geometry.dispose();
    this.geometries.clear();this.vessels.length=0;this.material.dispose();
  }
}
