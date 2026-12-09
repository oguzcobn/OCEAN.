import { DAMEN_PROFILES, damenRecord, isDamenId } from '../../engine/DamenFleet';
import { FEEDER } from '../../engine/ContainerFeederProfile';
import { PATROL } from '../../engine/PatrolVesselProfile';
import { MEGAYACHT } from '../../engine/MegaYachtProfile';
import { SUPERYACHT } from '../../engine/SuperYachtProfile';
import { Euler } from 'three';
import { TUGBOAT } from '../../engine/TugboatProfile';
import { FISHING_VESSEL } from '../../engine/FishingVesselProfile';
import { SAILING_YACHT } from '../../engine/SailingYachtProfile';
import { MOTOR_YACHT } from '../../engine/MotorYachtProfile';
import type { FloatingRigidBody } from '../../engine/BuoyancyPhysics';
import type { VesselId } from '../../engine/types';
import type { Berth, StructurePlan } from './structures/types';

interface Obstacle { x: number; z: number; a: number; b: number; cos: number; sin: number }
const hulls = {
  zodiac: { half: 2.4, radius: 1, draft: 0.35 },
  mahogany_launch: { half: 3.1, radius: 1.1, draft: 0.6 },
  cargo_ship: { half: 18, radius: 4.2, draft: 2.5 },
  motor_yacht: MOTOR_YACHT.navigation,
  sloop: SAILING_YACHT.navigation,
  fishing_vessel: FISHING_VESSEL.navigation,
  tugboat: TUGBOAT.navigation,
  superyacht: SUPERYACHT.navigation,
  mega_yacht: MEGAYACHT.navigation,
  patrol_vessel: PATROL.navigation,
  container_feeder:FEEDER.navigation,
  ...damenRecord(d=>d.navigation),
};
const angles = new Euler(0, 0, 0, 'YXZ');
const cell = (n: number) => Math.floor(n / 32);

export class HarborNavigation {
  trafficAt?: (x: number, z: number, radius: number) => boolean;
  private cells = new Map<string, Obstacle[]>();
  private candidate: Berth | undefined;
  private tied: { x: number; z: number; yaw: number; id: VesselId; site: Berth['site'] } | null = null;
  private pose = { x: 0, z: 0, yaw: 0 };
  label = '';

  constructor(private plan: StructurePlan, private height: (x: number, z: number) => number) {
    const add = (x: number, z: number, a: number, b: number, yaw: number) => {
      const ob = { x, z, a, b, cos: Math.cos(yaw), sin: Math.sin(yaw) };
      const bound = Math.hypot(a, b) + Math.max(TUGBOAT.navigation.radius,MEGAYACHT.navigation.radius,FEEDER.navigation.radius,...Object.values(DAMEN_PROFILES).map(d=>d.navigation.radius));
      for (let i = cell(x-bound); i <= cell(x+bound); i++)
        for (let j = cell(z-bound); j <= cell(z+bound); j++) {
          const key = i + ',' + j;
          if (!this.cells.has(key)) this.cells.set(key, []);
          this.cells.get(key)!.push(ob);
        }
    };
    for (const p of plan.prims) if (p.y-p.sy/2 < 1.6 && p.y+p.sy/2 > -2.5) add(p.x,p.z,p.sx/2,p.sz/2,p.yaw);
    for (const r of plan.rubble) add(r.x,r.z,r.scale,r.scale,r.yaw);
    for (const m of plan.marks) if (m.floating) add(m.x,m.z,0.8,0.8,0);
  }

  blocked(x: number, z: number, yaw: number, id: VesselId) {
    const { half, radius, draft } = hulls[id];
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const extent = half-radius;
    const count = Math.ceil(2*extent/((id==='mega_yacht'||id==='patrol_vessel'||id==='container_feeder'||(isDamenId(id)&&DAMEN_PROFILES[id].length>40)) ? radius*.5 : radius));
    if((id==='tugboat'||id==='superyacht'||id==='mega_yacht'||id==='patrol_vessel'||id==='container_feeder'||(isDamenId(id)&&DAMEN_PROFILES[id].length>20)) && (this.height(x+dx*half,z+dz*half)>=-draft || this.height(x-dx*half,z-dz*half)>=-draft))return true;
    for (let i=0; i<=count; i++) {
      const along = extent*(2*i/count-1);
      const px = x+along*dx, pz = z+along*dz;
      if (this.trafficAt?.(px,pz,radius)) return true;
      if (this.height(px,pz) >= -draft || this.height(px+dz*radius,pz-dx*radius) >= -draft ||
          this.height(px-dz*radius,pz+dx*radius) >= -draft) return true;
      for (const ob of this.cells.get(cell(px)+','+cell(pz)) ?? []) {
        const ox = px-ob.x, oz = pz-ob.z;
        const u = Math.max(0,Math.abs(ox*ob.cos-oz*ob.sin)-ob.a);
        const v = Math.max(0,Math.abs(ox*ob.sin+oz*ob.cos)-ob.b);
        if (u*u+v*v <= radius*radius) return true;
      }
    }
    return false;
  }

  get mooredSite() { return this.tied?.site; }

  toggle(id: VesselId) {
    if (this.tied) this.tied = null;
    else if (this.candidate) this.tied = { ...this.pose, id, site: this.candidate.site };
    this.candidate = undefined;
    this.label = this.tied ? 'Palamarı çöz' : '';
  }

  resolve(body: FloatingRigidBody, id: VesselId, x: number, z: number, yaw: number) {
    const pos = body.position;
    angles.setFromQuaternion(body.quaternion,'YXZ');
    const turn = Math.atan2(Math.sin(angles.y-yaw),Math.cos(angles.y-yaw));
    const steps = Math.max(1,Math.ceil((Math.hypot(pos.x-x,pos.z-z)+Math.abs(turn)*hulls[id].half)/0.5));
    let stop = false;
    if (this.tied?.id !== id) this.tied = null;
    if (this.tied) {
      pos.x = this.tied.x; pos.z = this.tied.z; angles.y = this.tied.yaw;
      stop = true;
    } else {
      for (let i=1; i<=steps; i++) {
        const t = i/steps;
        if (!this.blocked(x+(pos.x-x)*t,z+(pos.z-z)*t,yaw+turn*t,id)) continue;
        const safe = (i-1)/steps;
        pos.x = x+(pos.x-x)*safe; pos.z = z+(pos.z-z)*safe; angles.y = yaw+turn*safe;
        stop = true;
        break;
      }
    }
    if (stop) {
      body.linearVelocity.x = body.linearVelocity.z = body.angularVelocity.y = 0;
      body.quaternion.setFromEuler(angles);
      body.mesh.position.copy(pos); body.mesh.quaternion.copy(body.quaternion);
    }
    this.pose = { x: pos.x, z: pos.z, yaw: angles.y };
    this.candidate = undefined;
    let nearest = 5;
    if (!this.tied && Math.hypot(body.linearVelocity.x,body.linearVelocity.z) <= 0.8 && !stop) {
      for (const berth of this.plan.berths) {
        const d = Math.hypot(pos.x-berth.x,pos.z-berth.z);
        if (d < nearest && Math.abs(Math.cos(angles.y-berth.headingDeg*Math.PI/180)) >= Math.cos(Math.PI/6) &&
            ((id !== 'motor_yacht' && id !== 'sloop' && id !== 'fishing_vessel' && id !== 'tugboat' && id !== 'superyacht' && id !== 'mega_yacht' && id !== 'patrol_vessel' && id !== 'container_feeder' && !isDamenId(id)) || !this.blocked(pos.x,pos.z,angles.y,id))) {
          this.candidate = berth;
          nearest = d;
        }
      }
    }
    this.label = this.tied ? 'Palamarı çöz' : this.candidate ? (this.candidate.site === 'marina' ? 'Marinaya bağlan' : 'İkmal iskelesine bağlan') : '';
  }
}
