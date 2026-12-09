import {DamenVesselModel} from './DamenVesselSystem';
import {damenProfile} from './DamenFleet';
import {ContainerFeederModel} from './ContainerFeederSystem';
import {FEEDER,FEEDER_COM,feederCells} from './ContainerFeederProfile';
import {PatrolVesselModel} from './PatrolVesselSystem';
import {PATROL,PATROL_COM,patrolCells} from './PatrolVesselProfile';
import {MegaYachtModel} from './MegaYachtSystem';
import {MEGAYACHT,MEGA_COM,megaYachtCells} from './MegaYachtProfile';
import {SuperYachtModel} from './SuperYachtSystem';
import {SUPERYACHT,SUPER_COM,superYachtCells} from './SuperYachtProfile';
import * as THREE from 'three';
import { HelmActuators, finiteClamp, physicsFrameDt, referenceAlpha, referenceRetention, signedRudderAuthority } from './MaritimeDynamics';
import { CargoShipModel } from './CargoShipSystem';
import { TugboatModel } from './TugboatSystem';
import { TUGBOAT,TUG_COM,tugCells,assistedTug,manualTug,tugForces,TugActuators,type TugDrive } from './TugboatProfile';
import { FishingVesselModel } from './FishingVesselSystem';
import { FISHING_VESSEL, FISHING_COM, fishingCells } from './FishingVesselProfile';
import { SailingYachtModel } from './SailingYachtSystem';
import { SAILING_YACHT, SLOOP_COM, sloopCells } from './SailingYachtProfile';
import { MotorYachtModel } from './MotorYachtSystem';
import { MOTOR_YACHT, yachtCells } from './MotorYachtProfile';
import { HelmsmanRagdoll, PilotBalanceTelemetry } from './HelmsmanRagdollSystem';
import { VesselSplashProbe } from './HullSpraySystem';
import { GRAVITY } from './SpectrumGenerator';
import {
  SailAerodynamicsState,
  SeaStateParameters,
  VesselControlsState,
  VesselId,
  VesselTelemetry,
  WaveSample,
} from './types';
import { WindFieldController } from './WindFieldController';
import { WoodenLaunchModel } from './WoodenLaunchSystem';
import { ZodiacBoatModel } from './ZodiacBoatSystem';

export type WaveSamplerFn = (x: number, z: number, out?: WaveSample) => WaveSample;

export interface BuoyancySamplePoint {
  localPos: THREE.Vector3;
  volume: number; // m^3 fully submerged volume of this hull/pontoon cell
  radius: number; // effective vertical height of cell
  dragCoeff: number;
}

export interface PitchHeaveDampingConfig {
  /** EMA time constant (s) for per-cell buoyancy force low-pass filtering against high-frequency FFT peaks */
  buoyancyForceEmaTau: number;
  /** EMA time constant (s) for buoyancy pitch/roll torque filtering */
  pitchTorqueEmaTau: number;
  /** EMA time constant (s) for reference macro-wave elevation & vertical orbital velocity */
  waveSurfaceEmaTau: number;
  /** Target heave damping ratio (near-critical ~0.94-1.0 eliminates vertical bounce) */
  heaveDampingRatio: number;
  /** Target pitch damping ratio (slightly overdamped ~1.05-1.15 eliminates porpoising jitter) */
  pitchDampingRatio: number;
  /** Target roll damping ratio */
  rollDampingRatio: number;
  /** High-pass heave jitter suppression gain (attenuates >2 Hz vertical oscillation) */
  heaveJitterGain: number;
  /** High-pass pitch jitter suppression gain (attenuates >2 Hz pitch chatter) */
  pitchJitterGain: number;
  /** Hydrodynamic vertical added mass fraction at full immersion */
  heaveAddedMassFactor: number;
  /** Hydrodynamic pitch added inertia fraction at full immersion */
  pitchAddedInertiaFactor: number;
  /** Hydrodynamic roll added inertia fraction at full immersion */
  rollAddedInertiaFactor: number;
}

export interface BuoyancyEMAState {
  initialized: boolean;
  /** Per-sample-point EMA-smoothed buoyant vertical force magnitude (Newtons) */
  pointBuoyancyForce: number[];
  /** Per-sample-point EMA-smoothed horizontal wave-slope force components (Newtons) */
  pointSlopeForceX: number[];
  pointSlopeForceZ: number[];
  /** EMA-smoothed aggregate buoyancy vertical lift (Newtons) */
  smoothedTotalBuoyancyY: number;
  /** EMA-smoothed buoyancy pitch torque around body local right axis (N·m) */
  smoothedBuoyancyPitchTorque: number;
  /** EMA-smoothed buoyancy roll torque around body local forward axis (N·m) */
  smoothedBuoyancyRollTorque: number;
  /** EMA-smoothed macro water height under the hull footprint (m) */
  smoothedWaveHeight: number;
  /** EMA-smoothed vertical orbital water velocity under the hull footprint (m/s) */
  smoothedWaterVelY: number;
  /** Low-pass baseline heave velocity for high-pass jitter damping (m/s) */
  baselineHeaveVel: number;
  /** Low-pass baseline pitch angular rate for high-pass jitter damping (rad/s) */
  baselinePitchRate: number;
}

export interface FloatingRigidBody {
  name: string;
  mesh: THREE.Group;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  linearVelocity: THREE.Vector3;
  angularVelocity: THREE.Vector3;
  mass: number; // kg
  inertia: THREE.Vector3; // diagonal moments of inertia (Ix=pitch, Iy=yaw, Iz=roll)
  centerOfMassOffset: THREE.Vector3; // lowered CoM for crisp RIB roll stability
  points: BuoyancySamplePoint[];
  linearDamping: number;
  angularDamping: number;
  minSafeYOffset?: number;
  dampingConfig?: PitchHeaveDampingConfig;
  emaState?: BuoyancyEMAState;
  active: boolean;
}

const ZODIAC_DAMPING_CONFIG: PitchHeaveDampingConfig = {
  buoyancyForceEmaTau: 0.056,
  pitchTorqueEmaTau: 0.064,
  waveSurfaceEmaTau: 0.068,
  heaveDampingRatio: 0.80,
  pitchDampingRatio: 0.88,
  rollDampingRatio: 0.86,
  heaveJitterGain: 1.55,
  pitchJitterGain: 1.85,
  heaveAddedMassFactor: 0.44,
  pitchAddedInertiaFactor: 0.42,
  rollAddedInertiaFactor: 0.36,
};

const LAUNCH_DAMPING_CONFIG: PitchHeaveDampingConfig = {
  buoyancyForceEmaTau: 0.072,
  pitchTorqueEmaTau: 0.082,
  waveSurfaceEmaTau: 0.085,
  heaveDampingRatio: 0.84,
  pitchDampingRatio: 0.94,
  rollDampingRatio: 0.90,
  heaveJitterGain: 1.75,
  pitchJitterGain: 2.05,
  heaveAddedMassFactor: 0.52,
  pitchAddedInertiaFactor: 0.48,
  rollAddedInertiaFactor: 0.42,
};

const CARGO_DAMPING_CONFIG: PitchHeaveDampingConfig = {
  buoyancyForceEmaTau: 0.145,
  pitchTorqueEmaTau: 0.165,
  waveSurfaceEmaTau: 0.155,
  heaveDampingRatio: 0.92,
  pitchDampingRatio: 1.04,
  rollDampingRatio: 0.96,
  heaveJitterGain: 1.85,
  pitchJitterGain: 2.15,
  heaveAddedMassFactor: 0.65,
  pitchAddedInertiaFactor: 0.58,
  rollAddedInertiaFactor: 0.48,
};

function createBuoyancyEmaState(pointCount: number): BuoyancyEMAState {
  return {
    initialized: false,
    pointBuoyancyForce: new Array<number>(pointCount).fill(0),
    pointSlopeForceX: new Array<number>(pointCount).fill(0),
    pointSlopeForceZ: new Array<number>(pointCount).fill(0),
    smoothedTotalBuoyancyY: 0,
    smoothedBuoyancyPitchTorque: 0,
    smoothedBuoyancyRollTorque: 0,
    smoothedWaveHeight: 0,
    smoothedWaterVelY: 0,
    baselineHeaveVel: 0,
    baselinePitchRate: 0,
  };
}

function resetBuoyancyEmaState(state: BuoyancyEMAState, pointCount: number): void {
  state.initialized = false;
  if (state.pointBuoyancyForce.length !== pointCount) {
    state.pointBuoyancyForce = new Array<number>(pointCount).fill(0);
    state.pointSlopeForceX = new Array<number>(pointCount).fill(0);
    state.pointSlopeForceZ = new Array<number>(pointCount).fill(0);
  } else {
    state.pointBuoyancyForce.fill(0);
    state.pointSlopeForceX.fill(0);
    state.pointSlopeForceZ.fill(0);
  }
  state.smoothedTotalBuoyancyY = 0;
  state.smoothedBuoyancyPitchTorque = 0;
  state.smoothedBuoyancyRollTorque = 0;
  state.smoothedWaveHeight = 0;
  state.smoothedWaterVelY = 0;
  state.baselineHeaveVel = 0;
  state.baselinePitchRate = 0;
}

const _worldPt = new THREE.Vector3();
const _worldOffset = new THREE.Vector3();
const _leverArm = new THREE.Vector3();
const _ptVel = new THREE.Vector3();
const _relWaterVel = new THREE.Vector3();
const _avgWaterVel = new THREE.Vector3();
const _relBodyVel = new THREE.Vector3();
const _force = new THREE.Vector3();
const _torque = new THREE.Vector3();
const _buoyForce = new THREE.Vector3();
const _buoyTorque = new THREE.Vector3();
const _buoyCellForce = new THREE.Vector3();
const _buoyCellTorque = new THREE.Vector3();
const _totalForce = new THREE.Vector3();
const _totalTorque = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _localForward = new THREE.Vector3();
const _localRight = new THREE.Vector3();
const _localUp = new THREE.Vector3();
const _upVec = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _rightingAxis = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _deltaQuat = new THREE.Quaternion();
const _dirAxis = new THREE.Vector3();
const _waveSample: WaveSample = {
  displacement: new THREE.Vector3(),
  height: 0,
  normal: new THREE.Vector3(0, 1, 0),
  velocity: new THREE.Vector3(),
  jacobian: 1,
};
const _pilotTelemetry: PilotBalanceTelemetry = {
  pitchDeg: 0,
  rollDeg: 0,
  pitchRateRad: 0,
  rollRateRad: 0,
  heaveMeters: 0,
  speedMs: 0,
};

/**
 * Fixed-timestep (60 Hz) Archimedes Buoyancy & Hydrodynamic Rigid-Body Solver
 * with Exponential Moving Average (EMA) buoyancy force filtering and analytical
 * near-critical pitch/heave dampening against high-frequency FFT wave peaks.
 */
export class BuoyancyPhysics {
  public readonly group: THREE.Group;
  public readonly zodiac: FloatingRigidBody;
  public readonly zodiacModel: ZodiacBoatModel;
  public readonly woodenLaunchModel: WoodenLaunchModel;
  public readonly cargoShipModel: CargoShipModel;
  public containerFeederModel:ContainerFeederModel|null=null;
  private readonly feederPoints:BuoyancySamplePoint[]=feederCells().map(p=>({localPos:new THREE.Vector3(p.x,p.y,p.z),volume:p.volume,radius:p.radius,dragCoeff:p.dragCoeff}));
  public readonly damenModels=new Map<string,DamenVesselModel>();
  private readonly damenPoints=new Map<string,BuoyancySamplePoint[]>();
  public patrolVesselModel:PatrolVesselModel|null=null;
  private readonly patrolPoints:BuoyancySamplePoint[]=patrolCells().map(p=>({localPos:new THREE.Vector3(p.x,p.y,p.z),volume:p.volume,radius:p.radius,dragCoeff:p.dragCoeff}));
  public megaYachtModel:MegaYachtModel|null=null;
  private readonly megaPoints:BuoyancySamplePoint[]=megaYachtCells().map(p=>({localPos:new THREE.Vector3(p.x,p.y,p.z),volume:p.volume,radius:p.radius,dragCoeff:p.dragCoeff}));
  public superYachtModel:SuperYachtModel|null=null;
  private readonly superPoints:BuoyancySamplePoint[]=superYachtCells().map(p=>({localPos:new THREE.Vector3(p.x,p.y,p.z),volume:p.volume,radius:p.radius,dragCoeff:p.dragCoeff}));
  public tugboatModel:TugboatModel|null=null;
  private readonly tugPoints:BuoyancySamplePoint[]=tugCells().map(p=>({localPos:new THREE.Vector3(p.x,p.y,p.z),volume:p.volume,radius:p.radius,dragCoeff:p.dragCoeff}));
  private readonly tugActuators=new TugActuators();
  public fishingVesselModel: FishingVesselModel | null = null;
  private readonly fishingPoints: BuoyancySamplePoint[] = fishingCells().map(p=>({localPos:new THREE.Vector3(p.x,p.y,p.z),volume:p.volume,radius:p.radius,dragCoeff:p.dragCoeff}));
  public sailingYachtModel: SailingYachtModel | null = null;
  private readonly sloopPoints: BuoyancySamplePoint[] = sloopCells().map(p=>({localPos:new THREE.Vector3(p.x,p.y,p.z),volume:p.volume,radius:p.radius,dragCoeff:p.dragCoeff}));
  public motorYachtModel: MotorYachtModel | null = null;
  private readonly yachtPoints: BuoyancySamplePoint[] = yachtCells().map(p=>({localPos:new THREE.Vector3(p.x,p.y,p.z),volume:p.volume,radius:p.radius,dragCoeff:p.dragCoeff}));
  public readonly helmsman: HelmsmanRagdoll;

  private readonly vesselRoot: THREE.Group;
  private readonly zodiacPoints: BuoyancySamplePoint[];
  private readonly launchPoints: BuoyancySamplePoint[];
  private readonly cargoPoints: BuoyancySamplePoint[];
  private selectedVesselId: VesselId = 'zodiac';

  private readonly helm = new HelmActuators();
  private readonly fixedDt = 1 / 60;
  private splashProbes: VesselSplashProbe[] = [];

  private lastEffectiveThrottle = 0;
  private latestSailAero: SailAerodynamicsState | null = null;
  private smoothedRelHeaveVel = 0;
  private readonly prevRenderPos = new THREE.Vector3();
  private readonly prevRenderQuat = new THREE.Quaternion();

  constructor(scene: THREE.Scene, maxAnisotropy = 8) {
    this.group = new THREE.Group();
    this.group.name = 'ZenVesselsGroup';
    scene.add(this.group);

    this.vesselRoot = new THREE.Group();
    this.vesselRoot.name = 'ActiveZenVessel';
    this.group.add(this.vesselRoot);

    // Photorealistic 4.8m Zodiac RIB, 6.2m Wooden Mahogany Launch & 36m Ocean Container Cargo Ship
    this.zodiacModel = new ZodiacBoatModel(maxAnisotropy);
    this.zodiacModel.group.visible = true;
    this.vesselRoot.add(this.zodiacModel.group);

    this.woodenLaunchModel = new WoodenLaunchModel(maxAnisotropy);
    this.woodenLaunchModel.group.visible = false;
    this.vesselRoot.add(this.woodenLaunchModel.group);

    this.cargoShipModel = new CargoShipModel(maxAnisotropy);
    this.cargoShipModel.group.visible = false;
    this.vesselRoot.add(this.cargoShipModel.group);

    this.helmsman = new HelmsmanRagdoll();
    this.helmsman.setVesselProfile(this.selectedVesselId);
    this.vesselRoot.add(this.helmsman.group);

    // 10-point buoyancy grid for 4.8m 420 kg Zodiac RIB (total 1.88 m^3 -> ~4.6x inflatable tube reserve buoyancy)
    // High-volume upturned bow nose & forward tube shoulders ride cleanly over steep oncoming swells
    this.zodiacPoints = [
      // Bow inflatable nose & forward V-entry (strong reserve lift prevents bow diving into waves)
      { localPos: new THREE.Vector3(0.0, 0.16, 2.02), volume: 0.210, radius: 0.28, dragCoeff: 0.36 },
      // Forward port & starboard inflatable tube shoulders
      { localPos: new THREE.Vector3(-0.76, 0.08, 1.04), volume: 0.205, radius: 0.28, dragCoeff: 0.50 },
      { localPos: new THREE.Vector3(0.76, 0.08, 1.04), volume: 0.205, radius: 0.28, dragCoeff: 0.50 },
      // Midship port & starboard sponsons (primary displacement support)
      { localPos: new THREE.Vector3(-0.84, 0.05, -0.05), volume: 0.215, radius: 0.27, dragCoeff: 0.58 },
      { localPos: new THREE.Vector3(0.84, 0.05, -0.05), volume: 0.215, radius: 0.27, dragCoeff: 0.58 },
      // Aft port & starboard sponsons (supporting helm & 40 HP outboard)
      { localPos: new THREE.Vector3(-0.82, 0.05, -1.15), volume: 0.200, radius: 0.27, dragCoeff: 0.64 },
      { localPos: new THREE.Vector3(0.82, 0.05, -1.15), volume: 0.200, radius: 0.27, dragCoeff: 0.64 },
      // Stern cone extensions
      { localPos: new THREE.Vector3(-0.74, 0.07, -1.92), volume: 0.115, radius: 0.26, dragCoeff: 0.68 },
      { localPos: new THREE.Vector3(0.74, 0.07, -1.92), volume: 0.115, radius: 0.26, dragCoeff: 0.68 },
      // Central deep-V fiberglass keel spine
      { localPos: new THREE.Vector3(0.0, -0.06, -0.15), volume: 0.200, radius: 0.25, dragCoeff: 0.48 },
    ];

    // 10-point buoyancy grid for 6.2m 1180 kg Classic Mahogany Launch (total 3.95 m^3 -> ~3.4x flared bow & topside reserve)
    this.launchPoints = [
      { localPos: new THREE.Vector3(0.0, 0.15, 2.62), volume: 0.34, radius: 0.30, dragCoeff: 0.34 },
      { localPos: new THREE.Vector3(-0.68, 0.07, 1.34), volume: 0.41, radius: 0.30, dragCoeff: 0.48 },
      { localPos: new THREE.Vector3(0.68, 0.07, 1.34), volume: 0.41, radius: 0.30, dragCoeff: 0.48 },
      { localPos: new THREE.Vector3(-0.88, 0.04, 0.05), volume: 0.49, radius: 0.29, dragCoeff: 0.55 },
      { localPos: new THREE.Vector3(0.88, 0.04, 0.05), volume: 0.49, radius: 0.29, dragCoeff: 0.55 },
      { localPos: new THREE.Vector3(-0.84, 0.04, -1.20), volume: 0.44, radius: 0.29, dragCoeff: 0.60 },
      { localPos: new THREE.Vector3(0.84, 0.04, -1.20), volume: 0.44, radius: 0.29, dragCoeff: 0.60 },
      { localPos: new THREE.Vector3(-0.72, 0.06, -2.40), volume: 0.24, radius: 0.27, dragCoeff: 0.64 },
      { localPos: new THREE.Vector3(0.72, 0.06, -2.40), volume: 0.24, radius: 0.27, dragCoeff: 0.64 },
      { localPos: new THREE.Vector3(0.0, -0.07, -0.15), volume: 0.45, radius: 0.27, dragCoeff: 0.45 },
    ];

    // 12-point heavy-displacement buoyancy grid for 36m 185,000 kg Container Cargo Ship
    // Total volume = 500 m^3 (~2.7x displacement reserve; sits cleanly on painted red/white boot-top waterline)
    this.cargoPoints = [
      // Flared forecastle bow stem & bulbous entry
      { localPos: new THREE.Vector3(0.0, 0.48, 15.2), volume: 34, radius: 1.85, dragCoeff: 0.34 },
      // Forward hull shoulders
      { localPos: new THREE.Vector3(-2.85, 0.34, 10.0), volume: 42, radius: 1.85, dragCoeff: 0.42 },
      { localPos: new THREE.Vector3(2.85, 0.34, 10.0), volume: 42, radius: 1.85, dragCoeff: 0.42 },
      // Forward midbody cargo hold hull walls
      { localPos: new THREE.Vector3(-3.65, 0.30, 3.6), volume: 48, radius: 1.85, dragCoeff: 0.48 },
      { localPos: new THREE.Vector3(3.65, 0.30, 3.6), volume: 48, radius: 1.85, dragCoeff: 0.48 },
      // Aft midbody cargo hold hull walls
      { localPos: new THREE.Vector3(-3.65, 0.30, -3.4), volume: 48, radius: 1.85, dragCoeff: 0.48 },
      { localPos: new THREE.Vector3(3.65, 0.30, -3.4), volume: 48, radius: 1.85, dragCoeff: 0.48 },
      // Engine room / bridge superstructure support quarters
      { localPos: new THREE.Vector3(-3.35, 0.32, -10.2), volume: 44, radius: 1.85, dragCoeff: 0.52 },
      { localPos: new THREE.Vector3(3.35, 0.32, -10.2), volume: 44, radius: 1.85, dragCoeff: 0.52 },
      // Transom stern overhang quarters
      { localPos: new THREE.Vector3(-2.65, 0.38, -15.4), volume: 28, radius: 1.80, dragCoeff: 0.56 },
      { localPos: new THREE.Vector3(2.65, 0.38, -15.4), volume: 28, radius: 1.80, dragCoeff: 0.56 },
      // Deep central flat-bottom keel spine
      { localPos: new THREE.Vector3(0.0, 0.12, -0.8), volume: 46, radius: 1.85, dragCoeff: 0.44 },
    ];

    // 10-point buoyancy grid distributed across the active vessel
    const initialYaw = THREE.MathUtils.degToRad(244);
    this.zodiac = {
      name: 'Zodyak Bot',
      mesh: this.vesselRoot,
      position: new THREE.Vector3(0, 0.09, 0),
      quaternion: new THREE.Quaternion().setFromAxisAngle(_worldUp, initialYaw),
      linearVelocity: new THREE.Vector3(),
      angularVelocity: new THREE.Vector3(),
      mass: 420,
      inertia: new THREE.Vector3(460, 560, 235),
      centerOfMassOffset: new THREE.Vector3(0, -0.18, -0.18),
      minSafeYOffset: -0.08,
      points: this.zodiacPoints,
      linearDamping: 0.30,
      angularDamping: 1.55,
      dampingConfig: { ...ZODIAC_DAMPING_CONFIG },
      emaState: createBuoyancyEmaState(this.zodiacPoints.length),
      active: true,
    };
    this.prevRenderPos.copy(this.zodiac.position);
    this.prevRenderQuat.copy(this.zodiac.quaternion);

    // Pre-allocate 3 hull-crest contact probes (bow nose + port/starboard forward tubes)
    const makeProbe = (
      id: string,
      sideSign: -1 | 0 | 1,
      beamWidth: number
    ): VesselSplashProbe => ({
      id,
      vesselType: 'zodiac',
      sideSign,
      active: true,
      worldPos: new THREE.Vector3(),
      forwardDir: new THREE.Vector3(),
      rightDir: new THREE.Vector3(),
      speedMs: 0,
      pointVerticalVel: 0,
      waveHeight: 0,
      waveVertVel: 0,
      waveSteepness: 0,
      waveJacobian: 1,
      beamWidth,
    });

    this.splashProbes = [
      makeProbe('zodiac_bow', 0, 1.15),
      makeProbe('zodiac_port', -1, 1.15),
      makeProbe('zodiac_stbd', 1, 1.15),
    ];
  }

  public syncVisibility(
    controls: VesselControlsState,
    cameraPos: THREE.Vector3,
    cameraDir: THREE.Vector3,
    sampler?: WaveSamplerFn
  ): void {
    if (controls.vesselVisible && !this.zodiac.active) {
      const rx = cameraPos.x + cameraDir.x * 11;
      const rz = cameraPos.z + cameraDir.z * 11;
      const wh = sampler ? sampler(rx, rz, _waveSample).height : 0;
      this.zodiac.position.set(rx, wh + 0.09, rz);
      this.zodiac.linearVelocity.set(0, 0, 0);
      this.zodiac.angularVelocity.set(0, 0, 0);
      const yaw = Math.atan2(cameraDir.x, cameraDir.z);
      this.zodiac.quaternion.setFromAxisAngle(_worldUp, yaw);
      this.zodiac.mesh.position.copy(this.zodiac.position);
      this.zodiac.mesh.quaternion.copy(this.zodiac.quaternion);
      this.prevRenderPos.copy(this.zodiac.position);
      this.prevRenderQuat.copy(this.zodiac.quaternion);
      if (this.zodiac.emaState) {
        resetBuoyancyEmaState(this.zodiac.emaState, this.zodiac.points.length);
      }
      this.smoothedRelHeaveVel = 0;
      this.helmsman.resetRagdollState();
    }
    if (!controls.vesselVisible) {this.helm.reset();this.tugActuators.reset();}
    this.zodiac.active = controls.vesselVisible;
    this.zodiac.mesh.visible = controls.vesselVisible;
  }

  public placeZodiac(pos: THREE.Vector3, yaw: number, waveHeight: number): void {
    this.helm.reset();this.tugActuators.reset();
    this.lastEffectiveThrottle = 0;
    this.zodiac.position.set(pos.x, waveHeight + 0.09, pos.z);
    this.zodiac.quaternion.setFromAxisAngle(_worldUp, yaw);
    this.zodiac.linearVelocity.set(0, 0, 0);
    this.zodiac.angularVelocity.set(0, 0, 0);
    this.zodiac.mesh.position.copy(this.zodiac.position);
    this.zodiac.mesh.quaternion.copy(this.zodiac.quaternion);
    this.prevRenderPos.copy(this.zodiac.position);
    this.prevRenderQuat.copy(this.zodiac.quaternion);
    if (this.zodiac.emaState) {
      resetBuoyancyEmaState(this.zodiac.emaState, this.zodiac.points.length);
    }
    this.smoothedRelHeaveVel = 0;
    this.helmsman.resetRagdollState();
  }

  public setSelectedVessel(id: VesselId): void {
    if (this.selectedVesselId !== id) {
      this.helm.reset();this.tugActuators.reset();
      this.lastEffectiveThrottle = 0;
    }
    this.selectedVesselId = id;
    const isLaunch = id === 'mahogany_launch';
    const isCargo = id === 'cargo_ship';
    const isYacht = id === 'motor_yacht';
    const isSloop = id === 'sloop';
    const isFishing = id === 'fishing_vessel';
    const isTug = id === 'tugboat';
    const isSuper = id === 'superyacht';
    const isFeeder = id === 'container_feeder';
    const isPatrol = id === 'patrol_vessel';
    const dm = damenProfile(id);
    if(dm&&!this.damenModels.has(id)){const m=new DamenVesselModel(dm.spec);this.damenModels.set(id,m);this.vesselRoot.add(m.group);}
    for(const [k,m] of this.damenModels)m.group.visible=k===id;
    const isMega = id === 'mega_yacht';
    if(isFeeder&&!this.containerFeederModel){this.containerFeederModel=new ContainerFeederModel();this.vesselRoot.add(this.containerFeederModel.group);}
    if(this.containerFeederModel)this.containerFeederModel.group.visible=isFeeder;
    if(isPatrol&&!this.patrolVesselModel){this.patrolVesselModel=new PatrolVesselModel();this.vesselRoot.add(this.patrolVesselModel.group);}
    if(this.patrolVesselModel)this.patrolVesselModel.group.visible=isPatrol;
    if(isMega&&!this.megaYachtModel){this.megaYachtModel=new MegaYachtModel();this.vesselRoot.add(this.megaYachtModel.group);}
    if(this.megaYachtModel)this.megaYachtModel.group.visible=isMega;
    if(isSuper&&!this.superYachtModel){this.superYachtModel=new SuperYachtModel();this.vesselRoot.add(this.superYachtModel.group);}
    if(this.superYachtModel)this.superYachtModel.group.visible=isSuper;
    if(isTug&&!this.tugboatModel){this.tugboatModel=new TugboatModel();this.vesselRoot.add(this.tugboatModel.group);}
    if(this.tugboatModel)this.tugboatModel.group.visible=isTug;
    if (isFishing && !this.fishingVesselModel) {this.fishingVesselModel = new FishingVesselModel();this.vesselRoot.add(this.fishingVesselModel.group);}
    if(this.fishingVesselModel)this.fishingVesselModel.group.visible=isFishing;
    if (isSloop && !this.sailingYachtModel) {this.sailingYachtModel = new SailingYachtModel();this.vesselRoot.add(this.sailingYachtModel.group);}
    if(this.sailingYachtModel)this.sailingYachtModel.group.visible=isSloop;
    if (isYacht && !this.motorYachtModel) { this.motorYachtModel = new MotorYachtModel(); this.vesselRoot.add(this.motorYachtModel.group); }
    if (this.motorYachtModel) this.motorYachtModel.group.visible = isYacht;
    this.zodiacModel.group.visible = !isLaunch && !isCargo && !isYacht && !isSloop && !isFishing && !isTug && !isSuper && !isMega && !isPatrol && !isFeeder && !dm;
    this.woodenLaunchModel.group.visible = isLaunch;
    this.cargoShipModel.group.visible = isCargo;
    // Pilot sits inside the enclosed wheelhouse on the container ship
    this.helmsman.group.visible = !isCargo && !isYacht && !isSloop && !isFishing && !isTug && !isSuper && !isMega && !isPatrol && !isFeeder && !dm;

    if (dm) {
      this.zodiac.name=dm.spec.name;this.zodiac.mass=dm.mass;this.zodiac.inertia.set(...dm.inertia);this.zodiac.centerOfMassOffset.set(...dm.com);
      let pts=this.damenPoints.get(id);if(!pts){pts=dm.cells.map(c=>({localPos:new THREE.Vector3(c.x,c.y,c.z),volume:c.volume,radius:c.radius,dragCoeff:c.dragCoeff}));this.damenPoints.set(id,pts);}
      this.zodiac.points=pts;this.zodiac.minSafeYOffset=dm.t.minSafeY;this.zodiac.linearDamping=dm.linearDamping;this.zodiac.angularDamping=dm.angularDamping;
      const e=dm.t.ema;this.zodiac.dampingConfig={...(dm.t.base==='launch'?LAUNCH_DAMPING_CONFIG:CARGO_DAMPING_CONFIG),buoyancyForceEmaTau:e[0],pitchTorqueEmaTau:e[1],waveSurfaceEmaTau:e[2],heaveDampingRatio:e[3],pitchDampingRatio:e[4],rollDampingRatio:e[5]};
      this.zodiac.linearVelocity.multiplyScalar(.3);this.zodiac.angularVelocity.multiplyScalar(.2);
    } else if (isFeeder) {
      this.zodiac.name='Container Feeder 150';this.zodiac.mass=FEEDER.mass;this.zodiac.inertia.set(...FEEDER.inertia);this.zodiac.centerOfMassOffset.set(...FEEDER_COM);this.zodiac.points=this.feederPoints;this.zodiac.minSafeYOffset=-.8;this.zodiac.linearDamping=FEEDER.linearDamping;this.zodiac.angularDamping=FEEDER.angularDamping;this.zodiac.dampingConfig={...CARGO_DAMPING_CONFIG,buoyancyForceEmaTau:.22,pitchTorqueEmaTau:.30,waveSurfaceEmaTau:.24,heaveDampingRatio:1.0,pitchDampingRatio:1.08,rollDampingRatio:1.0};this.zodiac.linearVelocity.multiplyScalar(.18);this.zodiac.angularVelocity.multiplyScalar(.12);
    } else if (isPatrol) {
      this.zodiac.name="Offshore Patrol 50";this.zodiac.mass=PATROL.mass;this.zodiac.inertia.set(...PATROL.inertia);this.zodiac.centerOfMassOffset.set(...PATROL_COM);this.zodiac.points=this.patrolPoints;this.zodiac.minSafeYOffset=-.4;this.zodiac.linearDamping=PATROL.linearDamping;this.zodiac.angularDamping=PATROL.angularDamping;this.zodiac.dampingConfig={...CARGO_DAMPING_CONFIG,buoyancyForceEmaTau:.12,pitchTorqueEmaTau:.16,waveSurfaceEmaTau:.13,heaveDampingRatio:.92,pitchDampingRatio:1.04,rollDampingRatio:.95};this.zodiac.linearVelocity.multiplyScalar(.3);this.zodiac.angularVelocity.multiplyScalar(.2);
    } else if (isMega) {
      this.zodiac.name='Mega Yat';this.zodiac.mass=MEGAYACHT.mass;this.zodiac.inertia.set(...MEGAYACHT.inertia);this.zodiac.centerOfMassOffset.set(...MEGA_COM);this.zodiac.points=this.megaPoints;this.zodiac.minSafeYOffset=-.55;this.zodiac.linearDamping=MEGAYACHT.linearDamping;this.zodiac.angularDamping=MEGAYACHT.angularDamping;this.zodiac.dampingConfig={...CARGO_DAMPING_CONFIG,buoyancyForceEmaTau:.18,pitchTorqueEmaTau:.23,waveSurfaceEmaTau:.18,heaveDampingRatio:.95,pitchDampingRatio:1.05,rollDampingRatio:.96};this.zodiac.linearVelocity.multiplyScalar(.3);this.zodiac.angularVelocity.multiplyScalar(.2);
    } else if (isSuper) {
      this.zodiac.name='Süper Yat';this.zodiac.mass=SUPERYACHT.mass;this.zodiac.inertia.set(...SUPERYACHT.inertia);this.zodiac.centerOfMassOffset.set(...SUPER_COM);this.zodiac.points=this.superPoints;this.zodiac.minSafeYOffset=-.38;this.zodiac.linearDamping=SUPERYACHT.linearDamping;this.zodiac.angularDamping=SUPERYACHT.angularDamping;this.zodiac.dampingConfig={...CARGO_DAMPING_CONFIG,buoyancyForceEmaTau:.13,pitchTorqueEmaTau:.16,waveSurfaceEmaTau:.13,heaveDampingRatio:.95,pitchDampingRatio:1.05,rollDampingRatio:.96};this.zodiac.linearVelocity.multiplyScalar(.3);this.zodiac.angularVelocity.multiplyScalar(.2);
    } else if (isTug) {
      this.zodiac.name='ASD Römorkör';this.zodiac.mass=TUGBOAT.mass;this.zodiac.inertia.set(...TUGBOAT.inertia);this.zodiac.centerOfMassOffset.set(...TUG_COM);this.zodiac.points=this.tugPoints;this.zodiac.minSafeYOffset=-.4;this.zodiac.linearDamping=TUGBOAT.linearDamping;this.zodiac.angularDamping=TUGBOAT.angularDamping;this.zodiac.dampingConfig={...CARGO_DAMPING_CONFIG,buoyancyForceEmaTau:.13,pitchTorqueEmaTau:.16,waveSurfaceEmaTau:.13,heaveDampingRatio:.95,pitchDampingRatio:1.08,rollDampingRatio:.93};this.zodiac.linearVelocity.multiplyScalar(.25);this.zodiac.angularVelocity.multiplyScalar(.15);
    } else if (isFishing) {
      this.zodiac.name='Balıkçı Teknesi';this.zodiac.mass=FISHING_VESSEL.mass;this.zodiac.inertia.set(...FISHING_VESSEL.inertia);this.zodiac.centerOfMassOffset.set(...FISHING_COM);this.zodiac.points=this.fishingPoints;this.zodiac.minSafeYOffset=-.34;this.zodiac.linearDamping=FISHING_VESSEL.linearDamping;this.zodiac.angularDamping=FISHING_VESSEL.angularDamping;this.zodiac.dampingConfig={...CARGO_DAMPING_CONFIG,buoyancyForceEmaTau:.11,pitchTorqueEmaTau:.14,waveSurfaceEmaTau:.12,heaveDampingRatio:.92,pitchDampingRatio:1.05,rollDampingRatio:.93};this.zodiac.linearVelocity.multiplyScalar(.35);this.zodiac.angularVelocity.multiplyScalar(.2);
    } else if (isSloop) {
      this.zodiac.name='Yelkenli';this.zodiac.mass=SAILING_YACHT.mass;this.zodiac.inertia.set(...SAILING_YACHT.inertia);this.zodiac.centerOfMassOffset.set(...SLOOP_COM);this.zodiac.points=this.sloopPoints;this.zodiac.minSafeYOffset=-.32;this.zodiac.linearDamping=SAILING_YACHT.linearDamping;this.zodiac.angularDamping=SAILING_YACHT.angularDamping;this.zodiac.dampingConfig={...LAUNCH_DAMPING_CONFIG,buoyancyForceEmaTau:.1,pitchTorqueEmaTau:.12,waveSurfaceEmaTau:.11,heaveDampingRatio:.9,pitchDampingRatio:1.02,rollDampingRatio:.88};this.zodiac.linearVelocity.multiplyScalar(.35);this.zodiac.angularVelocity.multiplyScalar(.25);
    } else if (isYacht) {
      this.zodiac.name = 'Motor Yat';
      this.zodiac.mass = MOTOR_YACHT.mass;
      this.zodiac.inertia.set(...MOTOR_YACHT.inertia);
      this.zodiac.centerOfMassOffset.set(...MOTOR_YACHT.centerOfMass);
      this.zodiac.minSafeYOffset = -.24;
      this.zodiac.points = this.yachtPoints;
      this.zodiac.linearDamping = MOTOR_YACHT.linearDamping;
      this.zodiac.angularDamping = MOTOR_YACHT.angularDamping;
      this.zodiac.dampingConfig = {...LAUNCH_DAMPING_CONFIG,buoyancyForceEmaTau:.10,pitchTorqueEmaTau:.12,waveSurfaceEmaTau:.11,heaveDampingRatio:.89,pitchDampingRatio:1.0,rollDampingRatio:.95};
      this.zodiac.linearVelocity.multiplyScalar(.45);
      this.zodiac.angularVelocity.multiplyScalar(.3);
    } else if (isCargo) {
      this.zodiac.name = 'Konteyner Yük Gemisi';
      this.zodiac.mass = 185000;
      this.zodiac.inertia.set(1.65e7, 1.85e7, 2.80e6);
      this.zodiac.centerOfMassOffset.set(0, -0.85, -1.25);
      this.zodiac.minSafeYOffset = -0.35;
      this.zodiac.points = this.cargoPoints;
      this.zodiac.linearDamping = 0.12;
      this.zodiac.angularDamping = 0.65;
      this.zodiac.dampingConfig = { ...CARGO_DAMPING_CONFIG };
      // Reset extreme speed/rates smoothly when switching to the heavy freighter
      this.zodiac.linearVelocity.multiplyScalar(0.35);
      this.zodiac.angularVelocity.multiplyScalar(0.15);
    } else if (isLaunch) {
      this.zodiac.name = 'Ahşap Gezi Teknesi';
      this.zodiac.mass = 1180;
      this.zodiac.inertia.set(1680, 2100, 740);
      this.zodiac.centerOfMassOffset.set(0, -0.24, -0.22);
      this.zodiac.minSafeYOffset = -0.12;
      this.zodiac.points = this.launchPoints;
      this.zodiac.linearDamping = 0.26;
      this.zodiac.angularDamping = 1.72;
      this.zodiac.dampingConfig = { ...LAUNCH_DAMPING_CONFIG };
    } else {
      this.zodiac.name = 'Zodyak Bot';
      this.zodiac.mass = 420;
      this.zodiac.inertia.set(460, 560, 235);
      this.zodiac.centerOfMassOffset.set(0, -0.18, -0.18);
      this.zodiac.minSafeYOffset = -0.08;
      this.zodiac.points = this.zodiacPoints;
      this.zodiac.linearDamping = 0.30;
      this.zodiac.angularDamping = 1.55;
      this.zodiac.dampingConfig = { ...ZODIAC_DAMPING_CONFIG };
    }

    if (this.zodiac.emaState) {
      resetBuoyancyEmaState(this.zodiac.emaState, this.zodiac.points.length);
    }
    this.smoothedRelHeaveVel = 0;
    if (!isCargo && !isYacht && !isSloop && !isFishing && !isTug && !isSuper && !isMega && !isPatrol && !isFeeder && !dm) {
      this.helmsman.setVesselProfile(id);
    }
  }

  public getSelectedVesselId(): VesselId {
    return this.selectedVesselId;
  }

  public getRelativeHeaveVelocity(): number {
    return this.smoothedRelHeaveVel;
  }

  public getPitchHeaveDampingConfig(): PitchHeaveDampingConfig {
    return { ...(this.zodiac.dampingConfig ?? ZODIAC_DAMPING_CONFIG) };
  }

  public setPitchHeaveDampingConfig(partial: Partial<PitchHeaveDampingConfig>): void {
    const base = this.zodiac.dampingConfig ?? { ...ZODIAC_DAMPING_CONFIG };
    this.zodiac.dampingConfig = { ...base, ...partial };
  }

  public step(
    dt: number,
    sampler: WaveSamplerFn,
    controls: VesselControlsState,
    seaState?: SeaStateParameters,
    brakeEngaged = false,
    windField?: WindFieldController,
    simTime = 0,
    motorPowerLimit = 1
  ): number {
    if (!this.zodiac.active) {
      this.helm.reset();this.tugActuators.reset();
      this.lastEffectiveThrottle = 0;
      return 0;
    }

    // Keep the existing manual-over-cruise semantics; clamp untrusted numeric input.
    const manual = finiteClamp(controls.throttle, -0.5, 1);
    const powerLimit=finiteClamp(motorPowerLimit,0,1,1);
    const requestedThrottle = brakeEngaged ? 0 : Math.abs(manual) > 0.02 ? manual
      : controls.cruiseEnabled ? finiteClamp(controls.cruiseThrottle, 0, 1) : 0;
    const targetThrottle=requestedThrottle*powerLimit;
    const targetRudder = controls.drivingVessel ? finiteClamp(controls.rudder, -1, 1) : 0;
    const clampedDt = physicsFrameDt(dt);
    if (clampedDt === 0) {
      if (brakeEngaged) { this.helm.reset();this.tugActuators.reset(); this.lastEffectiveThrottle = 0; }
      return this.lastEffectiveThrottle;
    }
    // Retain the phase-locked uniform substeps (no FFT time or geometry changes).
    const substeps = Math.max(1, Math.ceil(clampedDt / this.fixedDt));
    const subDt = clampedDt / substeps;
    const rho = finiteClamp(controls.seawaterDensity, 950, 1100, 1025);
    let effectiveThrottle = this.helm.throttle;
    let effectiveRudder = this.helm.rudder;

    const isLaunch = this.selectedVesselId === 'mahogany_launch';
    const isCargo = this.selectedVesselId === 'cargo_ship';
    const isYacht = this.selectedVesselId === 'motor_yacht';
    const isSloop = this.selectedVesselId === 'sloop';
    const isFishing = this.selectedVesselId === 'fishing_vessel';
    const isTug = this.selectedVesselId === 'tugboat';
    const isSuper = this.selectedVesselId === 'superyacht';
    const isFeeder = this.selectedVesselId === 'container_feeder';
    const isPatrol = this.selectedVesselId === 'patrol_vessel';
    const dm = damenProfile(this.selectedVesselId);
    const isMega = this.selectedVesselId === 'mega_yacht';
    const maxThrust = dm ? dm.thrust : isFeeder ? FEEDER.thrust : isPatrol ? PATROL.thrust : isMega ? MEGAYACHT.thrust : isSuper ? SUPERYACHT.thrust : isTug ? TUGBOAT.thrust : isFishing ? FISHING_VESSEL.thrust : isSloop ? SAILING_YACHT.thrust : isYacht ? MOTOR_YACHT.thrust : isCargo ? 340000 : isLaunch ? 8400 : 3450;
    const maxYawTorque = dm ? dm.yawTorque : isFeeder ? FEEDER.yawTorque : isPatrol ? PATROL.yawTorque : isMega ? MEGAYACHT.yawTorque : isSuper ? SUPERYACHT.yawTorque : isTug ? TUGBOAT.yawTorque : isFishing ? FISHING_VESSEL.yawTorque : isSloop ? SAILING_YACHT.yawTorque : isYacht ? MOTOR_YACHT.yawTorque : isCargo ? 2450000 : isLaunch ? 2650 : 1220;

    for (let s = 0; s < substeps; s++) {
      this.helm.advance(this.selectedVesselId, targetThrottle, targetRudder, subDt, brakeEngaged);
      effectiveThrottle = Math.max(-powerLimit*.5,Math.min(powerLimit,this.helm.throttle));
      effectiveRudder = this.helm.rudder;
      const tugDrive=isTug?this.tugActuators.advance(controls.tugManual?manualTug(controls.tugPortAngle??0,(controls.tugPortPower??0)*powerLimit,controls.tugStarboardAngle??0,(controls.tugStarboardPower??0)*powerLimit):assistedTug(effectiveThrottle,effectiveRudder),subDt,brakeEngaged||!controls.drivingVessel):undefined;
      this.integrateBody(
        this.zodiac,
        subDt,
        sampler,
        rho,
        effectiveThrottle,
        effectiveRudder,
        powerLimit===0?0:maxThrust,
        maxYawTorque,
        windField,
        simTime,
        this.selectedVesselId,
        tugDrive
      );

      // Smooth Zen drift brake (Spacebar) gently brings the vessel to a peaceful floating stop
      if (brakeEngaged) {
        const brakeRate = dm ? dm.t.brake : isFeeder ? .42 : isPatrol ? 1.05 : isMega ? .72 : isSuper ? 1.2 : isTug ? 1.1 : isFishing ? 1.35 : isYacht ? 1.85 : isCargo ? 1.15 : 2.65;
        const damp = Math.exp(-brakeRate * subDt);
        this.zodiac.linearVelocity.x *= damp;
        this.zodiac.linearVelocity.z *= damp;
        this.zodiac.angularVelocity.y *= Math.exp(-(dm ? dm.t.yawDecay : isFeeder ? .65 : isPatrol ? 1.4 : isMega ? 1.0 : isSuper ? 1.6 : isTug ? 1.5 : isFishing ? 1.8 : isYacht ? 2.2 : isCargo ? 1.6 : 3.1) * subDt);
      }
    }

    this.zodiac.mesh.position.copy(this.zodiac.position);
    this.zodiac.mesh.quaternion.copy(this.zodiac.quaternion);
    this.prevRenderPos.copy(this.zodiac.position);
    this.prevRenderQuat.copy(this.zodiac.quaternion);

    if(isTug) effectiveThrottle=powerLimit===0?0:tugForces(this.tugActuators.drive).load;
    this.lastEffectiveThrottle = effectiveThrottle;

    // Update active vessel visuals (propeller, rudder/outboard, radar, wheel, throttle & nav lights)
    _forward.set(0, 0, 1).applyQuaternion(this.zodiac.quaternion);
    const fwdSpeed = this.zodiac.linearVelocity.dot(_forward);
    if(dm){
      this.damenModels.get(this.selectedVesselId)?.updateVisuals(clampedDt,fwdSpeed,effectiveThrottle,effectiveRudder,seaState?.sunElevation??10);
    } else if(isFeeder){
      this.containerFeederModel?.updateVisuals(clampedDt,fwdSpeed,effectiveThrottle,effectiveRudder,seaState?.sunElevation??10);
    } else if(isPatrol){
      this.patrolVesselModel?.updateVisuals(clampedDt,fwdSpeed,effectiveThrottle,effectiveRudder,seaState?.sunElevation??10);
    } else if(isMega){
      this.megaYachtModel?.updateVisuals(clampedDt,fwdSpeed,effectiveThrottle,effectiveRudder,seaState?.sunElevation??10);
    } else if(isSuper){
      this.superYachtModel?.updateVisuals(clampedDt,fwdSpeed,effectiveThrottle,effectiveRudder,seaState?.sunElevation??10);
    } else if (isTug) {
      this.tugboatModel?.updateVisuals(clampedDt,fwdSpeed,this.tugActuators.drive,seaState?.sunElevation??10);
    } else if (isFishing) {
      this.fishingVesselModel?.updateVisuals(clampedDt,fwdSpeed,effectiveThrottle,effectiveRudder,seaState?.sunElevation ?? 10);
    } else if (isSloop) {
      this.sailingYachtModel?.updateVisuals(clampedDt,fwdSpeed,effectiveThrottle,effectiveRudder,seaState?.sunElevation ?? 10,this.latestSailAero);
    } else if (isYacht) {
      this.motorYachtModel?.updateVisuals(clampedDt,fwdSpeed,effectiveThrottle,effectiveRudder,seaState?.sunElevation ?? 10);
    } else if (isCargo) {
      this.cargoShipModel.updateVisuals(
        clampedDt,
        fwdSpeed,
        effectiveThrottle,
        effectiveRudder,
        seaState?.sunElevation ?? 10
      );
    } else if (isLaunch) {
      this.woodenLaunchModel.updateVisuals(
        clampedDt,
        fwdSpeed,
        effectiveThrottle,
        effectiveRudder,
        seaState?.sunElevation ?? 10
      );
    } else {
      this.zodiacModel.updateVisuals(
        clampedDt,
        fwdSpeed,
        effectiveThrottle,
        effectiveRudder,
        seaState?.sunElevation ?? 10
      );
    }

    if (!isCargo && !isYacht && !isSloop && !isFishing && !isTug && !isSuper && !isMega && !isPatrol && !isFeeder && !dm) {
      // Populate real-time roll & pitch telemetry for pilot ragdoll constraints & active weight-shifting
      _euler.setFromQuaternion(this.zodiac.quaternion, 'YXZ');
      _localRight.set(1, 0, 0).applyQuaternion(this.zodiac.quaternion);
      _localForward.set(0, 0, 1).applyQuaternion(this.zodiac.quaternion);
      _pilotTelemetry.pitchDeg = THREE.MathUtils.radToDeg(_euler.x);
      _pilotTelemetry.rollDeg = THREE.MathUtils.radToDeg(_euler.z);
      _pilotTelemetry.pitchRateRad = this.zodiac.angularVelocity.dot(_localRight);
      _pilotTelemetry.rollRateRad = this.zodiac.angularVelocity.dot(_localForward);
      _pilotTelemetry.heaveMeters = this.zodiac.position.y;
      _pilotTelemetry.speedMs = Math.hypot(
        this.zodiac.linearVelocity.x,
        this.zodiac.linearVelocity.z
      );

      // Ensure vessel world transform is fresh before ragdoll 2-bone IK evaluates live wheel/throttle grips
      this.vesselRoot.updateMatrixWorld(true);
      const wheelRotZ = isLaunch
        ? this.woodenLaunchModel.getWheelRotation()
        : this.zodiacModel.getWheelRotation();
      const leverPitchX = isLaunch
        ? this.woodenLaunchModel.getThrottlePitch()
        : this.zodiacModel.getThrottlePitch();
      this.helmsman.update(
        clampedDt,
        this.zodiac.quaternion,
        this.zodiac.linearVelocity,
        this.zodiac.angularVelocity,
        effectiveThrottle,
        effectiveRudder,
        wheelRotZ,
        leverPitchX,
        _pilotTelemetry
      );
    }

    return effectiveThrottle;
  }

  public integrateBody(
    body: FloatingRigidBody,
    dt: number,
    sampler: WaveSamplerFn,
    seawaterDensity: number,
    throttle: number,
    rudder: number,
    maxThrust = 3450,
    maxYawTorque = 1220,
    windField?: WindFieldController,
    simTime = 0,
    vesselId: VesselId | 'sloop' = 'zodiac',
    tugDrive?:TugDrive
  ): void {
    const isCargo = vesselId === 'cargo_ship';
    const isYacht = vesselId === 'motor_yacht';
    const isSloop = vesselId === 'sloop';
    const isFishing = vesselId === 'fishing_vessel';
    const isTug = vesselId === 'tugboat';
    const isSuper = vesselId === 'superyacht';
    const isFeeder = vesselId === 'container_feeder';
    const isPatrol = vesselId === 'patrol_vessel';
    const dm = damenProfile(vesselId);
    const isMega = vesselId === 'mega_yacht';
    const cfg =
      body.dampingConfig ??
      (isCargo
        ? CARGO_DAMPING_CONFIG
        : vesselId === 'mahogany_launch'
          ? LAUNCH_DAMPING_CONFIG
          : ZODIAC_DAMPING_CONFIG);
    if (!body.emaState || body.emaState.pointBuoyancyForce.length !== body.points.length) {
      body.emaState = createBuoyancyEmaState(body.points.length);
    }
    const ema = body.emaState;

    // Frame-rate-independent Exponential Moving Average (EMA) smoothing alphas
    const alphaBuoy = 1.0 - Math.exp(-dt / Math.max(1e-3, cfg.buoyancyForceEmaTau));
    const alphaAirRelease = 1.0 - Math.exp(-dt / 0.038);
    const alphaPitchTorque = 1.0 - Math.exp(-dt / Math.max(1e-3, cfg.pitchTorqueEmaTau));
    const alphaWave = 1.0 - Math.exp(-dt / Math.max(1e-3, cfg.waveSurfaceEmaTau));
    const alphaJitterRef = 1.0 - Math.exp(-dt / 0.16);

    _totalForce.set(0, -body.mass * GRAVITY, 0);
    _totalTorque.set(0, 0, 0);
    _buoyForce.set(0, 0, 0);
    _buoyTorque.set(0, 0, 0);

    let submergedCount = 0;
    let totalSubFraction = 0;
    let avgWaveHeight = 0;
    let maxBowSubFraction = 0;
    let bowWaveHeight = 0;
    let bowWorldY = body.position.y;
    let avgSurfaceClimbVy = 0;
    let avgForwardSlope = 0;
    let heaveStiffness = 0;
    let pitchStiffness = 0;
    let rollStiffness = 0;
    _avgWaterVel.set(0, 0, 0);

    // Exact orthonormal body-local principal axes in world space (pitch=_localRight, yaw=_localUp, roll=_localForward)
    _localForward.set(0, 0, 1).applyQuaternion(body.quaternion).normalize();
    _localRight.set(1, 0, 0).applyQuaternion(body.quaternion).normalize();
    _localUp.set(0, 1, 0).applyQuaternion(body.quaternion).normalize();

    // Horizontal planar heading vectors for surge/sway hydrodynamics
    _forward.set(_localForward.x, 0, _localForward.z);
    if (_forward.lengthSq() > 1e-4) _forward.normalize();
    else _forward.set(0, 0, 1);
    _right.set(_localRight.x, 0, _localRight.z);
    if (_right.lengthSq() > 1e-4) _right.normalize();
    else _right.set(1, 0, 0);

    // 1. Per-Cell Archimedes Buoyancy with Progressive Topside Reserve & Convective Wave-Climb Tracking
    //    Filters high-frequency FFT chop peaks while responding immediately to oncoming wave crests so
    //    neither bow nor midship sinks under steep waves at speed.
    for (let i = 0; i < body.points.length; i++) {
      const pt = body.points[i];
      _worldOffset.copy(pt.localPos).applyQuaternion(body.quaternion);
      _worldPt.copy(body.position).add(_worldOffset);
      _leverArm.copy(pt.localPos).sub(body.centerOfMassOffset).applyQuaternion(body.quaternion);

      const wave = sampler(_worldPt.x, _worldPt.z, _waveSample);
      avgWaveHeight += wave.height;
      if (i === 0) {
        bowWaveHeight = wave.height;
        bowWorldY = _worldPt.y;
      } else if ((isYacht || isSloop || isFishing || isTug || isSuper || isMega || isPatrol || isFeeder || !!dm) && i === 1) {
        bowWaveHeight = (bowWaveHeight + wave.height) * .5;
        bowWorldY = (bowWorldY + _worldPt.y) * .5;
      }

      const invNy = 1.0 / Math.max(0.38, wave.normal.y);
      const slopeX = THREE.MathUtils.clamp(-wave.normal.x * invNy, -1.25, 1.25);
      const slopeZ = THREE.MathUtils.clamp(-wave.normal.z * invNy, -1.25, 1.25);
      avgForwardSlope += slopeX * _forward.x + slopeZ * _forward.z;

      const depth = wave.height - _worldPt.y;
      // Exact cell height envelope with C1 smoothstep entry (zero phantom buoyancy in mid-air above hull bottom)
      const effRadius = pt.radius;

      const uSub =
        depth > -effRadius
          ? THREE.MathUtils.clamp((depth + effRadius) / (2.0 * effRadius), 0, 1)
          : 0;
      const subFraction = uSub * uSub * (3.0 - 2.0 * uSub);
      const isImmersed = subFraction > 0.001;

      if (pt.localPos.z > 0.6 && subFraction > maxBowSubFraction) {
        maxBowSubFraction = subFraction;
      }

      // Flared topside / inflatable pontoon freeboard reserve buoyancy:
      // Remains exact 1.0x around normal calm waterline (zero bounce), then surges progressively when
      // a wave rises above the chine/tube centerline (depth > effRadius) so hulls cannot dive underwater!
      const deepFlareExcess = Math.max(0, (subFraction - 0.42) / 0.58);
      const overDepth = Math.max(0, depth - effRadius);
      const topsideReserve = Math.min(2.6, overDepth * 2.65 + overDepth * overDepth * 2.2);
      const flareReserveBoost =
        1.0 + 0.85 * deepFlareExcess * Math.sqrt(deepFlareExcess) + topsideReserve;

      const rawBuoyantMag = isImmersed
        ? seawaterDensity * GRAVITY * pt.volume * subFraction * flareReserveBoost
        : 0;
      const rawSlopeX = isImmersed ? wave.normal.x * rawBuoyantMag * 0.05 : 0;
      const rawSlopeZ = isImmersed ? wave.normal.z * rawBuoyantMag * 0.05 : 0;

      if (!ema.initialized) {
        ema.pointBuoyancyForce[i] = rawBuoyantMag;
        ema.pointSlopeForceX[i] = rawSlopeX;
        ema.pointSlopeForceZ[i] = rawSlopeZ;
      } else {
        // Fast anti-submersion EMA response whenever an oncoming wave pushes a hull cell deeper
        // (subFraction > 0.36 or over-chine immersion), while keeping smooth EMA filtering at calm draft
        const isRisingDeep = isImmersed && rawBuoyantMag > ema.pointBuoyancyForce[i] && subFraction > 0.36;
        const fastAntiSinkAlpha = 1.0 - Math.exp(-dt / 0.018);
        const deepBlend = isRisingDeep ? THREE.MathUtils.smoothstep(subFraction, 0.36, 0.72) : 0;
        const alphaCell = isImmersed
          ? THREE.MathUtils.lerp(alphaBuoy, fastAntiSinkAlpha, deepBlend)
          : alphaAirRelease;
        ema.pointBuoyancyForce[i] += alphaCell * (rawBuoyantMag - ema.pointBuoyancyForce[i]);
        ema.pointSlopeForceX[i] += alphaCell * (rawSlopeX - ema.pointSlopeForceX[i]);
        ema.pointSlopeForceZ[i] += alphaCell * (rawSlopeZ - ema.pointSlopeForceZ[i]);
      }

      const smoothedBuoyMag = ema.pointBuoyancyForce[i];
      if (smoothedBuoyMag > 1e-3) {
        _buoyCellForce.set(ema.pointSlopeForceX[i], smoothedBuoyMag, ema.pointSlopeForceZ[i]);
        _buoyForce.add(_buoyCellForce);
      }
      // Feed raw cell buoyant force into the dedicated pitch/roll torque EMA (single-pole, zero double lag)
      if (rawBuoyantMag > 1e-3) {
        _buoyCellForce.set(rawSlopeX, rawBuoyantMag, rawSlopeZ);
        _buoyCellTorque.crossVectors(_leverArm, _buoyCellForce);
        _buoyTorque.add(_buoyCellTorque);
      }

      if (isImmersed) {
        submergedCount++;
        totalSubFraction += subFraction;
        _avgWaterVel.addScaledVector(wave.velocity, subFraction);

        // Instantaneous waterplane spring stiffness (accounts for C1 smoothstep slope 6*u*(1-u) / 2r)
        const smoothSlope = Math.max(0.35, 6.0 * uSub * (1.0 - uSub));
        const cellStiffness =
          ((seawaterDensity * GRAVITY * pt.volume) / (2.0 * effRadius)) * smoothSlope;
        const zLever = pt.localPos.z - body.centerOfMassOffset.z;
        const xLever = pt.localPos.x - body.centerOfMassOffset.x;
        heaveStiffness += cellStiffness;
        pitchStiffness += cellStiffness * zLever * zLever;
        rollStiffness += cellStiffness * xLever * xLever;

        // Local point velocity & convective (material-derivative) surface climb velocity:
        // DH/Dt = dH/dt + v_point · grad(H) ensures vertical damping tracks climbing up oncoming wave slopes
        // instead of pinning the moving hull down into the wave face!
        _ptVel.crossVectors(body.angularVelocity, _leverArm).add(body.linearVelocity);
        const convectiveClimbVy = THREE.MathUtils.clamp(
          _ptVel.x * slopeX + _ptVel.z * slopeZ,
          -4.8,
          4.8
        );
        const cellSurfaceVy = wave.velocity.y + convectiveClimbVy;
        avgSurfaceClimbVy += cellSurfaceVy * subFraction;

        const refSurfaceVy = ema.initialized
          ? THREE.MathUtils.lerp(ema.smoothedWaterVelY, cellSurfaceVy, 0.35)
          : cellSurfaceVy;
        _relWaterVel.set(
          wave.velocity.x - _ptVel.x,
          refSurfaceVy - _ptVel.y,
          wave.velocity.z - _ptVel.z
        );

        // Anisotropic local hull-cell drag (gentle vertical term so global analytical heave damper governs cleanly)
        const vLocalFwd = _relWaterVel.dot(_forward);
        const vLocalLat = _relWaterVel.dot(_right);
        const area = Math.PI * pt.radius * pt.radius * subFraction;
        const cellQuad = 0.5 * seawaterDensity * pt.dragCoeff * area;

        const fCellFwd = vLocalFwd * (cellQuad * Math.min(Math.abs(vLocalFwd), 9.0) * 0.08 + pt.volume * 52 * subFraction);
        const fCellLat = vLocalLat * (cellQuad * Math.min(Math.abs(vLocalLat), 9.0) * 0.32 + pt.volume * 155 * subFraction);
        let rawCellVert = _relWaterVel.y * (cellQuad * Math.min(Math.abs(_relWaterVel.y), 6.0) * 0.24 + pt.volume * 340 * subFraction);
        // Never fight a deeply submerged cell trying to rise back out of a wave crest
        if (rawCellVert < 0 && subFraction > 0.48) {
          rawCellVert *= 1.0 - 0.72 * THREE.MathUtils.smoothstep(subFraction, 0.48, 0.85);
        }
        const maxCellVert = (Math.abs(_relWaterVel.y) * body.mass * 0.18) / Math.max(dt, 1e-4);
        const fCellVert = THREE.MathUtils.clamp(rawCellVert, -maxCellVert, maxCellVert);

        _force.set(0, fCellVert, 0);
        _force.addScaledVector(_forward, fCellFwd);
        _force.addScaledVector(_right, fCellLat);

        _totalForce.add(_force);
        _torque.crossVectors(_leverArm, _force);
        _totalTorque.add(_torque);
      }
    }

    avgWaveHeight /= Math.max(1, body.points.length);
    avgForwardSlope /= Math.max(1, body.points.length);
    const rawSurfaceClimbVy = submergedCount > 0 ? avgSurfaceClimbVy / Math.max(1e-4, totalSubFraction) : 0;

    // 2. Apply EMA-Smoothed Buoyancy Force & Adaptive Anti-Dive Pitch/Roll Buoyancy Torque Filtering
    const rawBuoyPitchTorque = _buoyTorque.dot(_localRight);
    const rawBuoyYawTorque = _buoyTorque.dot(_localUp);
    const rawBuoyRollTorque = _buoyTorque.dot(_localForward);

    if (!ema.initialized) {
      ema.smoothedTotalBuoyancyY = _buoyForce.y;
      ema.smoothedBuoyancyPitchTorque = rawBuoyPitchTorque;
      ema.smoothedBuoyancyRollTorque = rawBuoyRollTorque;
      ema.smoothedWaveHeight = avgWaveHeight;
      ema.smoothedWaterVelY = rawSurfaceClimbVy;
      ema.baselineHeaveVel = 0;
      ema.baselinePitchRate = 0;
      ema.initialized = true;
    } else {
      // Fast anti-dive torque response when the bow encounters a steep oncoming wave crest
      const fastAntiDiveAlpha = 1.0 - Math.exp(-dt / 0.020);
      const bowDiveBlend = THREE.MathUtils.smoothstep(maxBowSubFraction, 0.40, 0.78);
      const alphaTorque =
        submergedCount > 0
          ? THREE.MathUtils.lerp(alphaPitchTorque, fastAntiDiveAlpha, bowDiveBlend)
          : alphaAirRelease;
      ema.smoothedTotalBuoyancyY = _buoyForce.y;
      ema.smoothedBuoyancyPitchTorque += alphaTorque * (rawBuoyPitchTorque - ema.smoothedBuoyancyPitchTorque);
      ema.smoothedBuoyancyRollTorque += alphaTorque * (rawBuoyRollTorque - ema.smoothedBuoyancyRollTorque);
      ema.smoothedWaveHeight += alphaWave * (avgWaveHeight - ema.smoothedWaveHeight);
      ema.smoothedWaterVelY += alphaWave * (rawSurfaceClimbVy - ema.smoothedWaterVelY);
    }

    _totalForce.add(_buoyForce);
    _totalTorque.addScaledVector(_localRight, ema.smoothedBuoyancyPitchTorque);
    _totalTorque.addScaledVector(_localUp, rawBuoyYawTorque);
    _totalTorque.addScaledVector(_localForward, ema.smoothedBuoyancyRollTorque);

    const subRatio = submergedCount > 0 ? THREE.MathUtils.clamp(totalSubFraction / body.points.length, 0.05, 1.0) : 0;
    const immersionGrip = submergedCount > 0 ? Math.min(1.0, subRatio * 1.75) : 0;
    const effectiveVertMass = body.mass * (1.0 + cfg.heaveAddedMassFactor * immersionGrip);
    const effectivePitchInertia = body.inertia.x * (1.0 + cfg.pitchAddedInertiaFactor * immersionGrip);
    const effectiveRollInertia = body.inertia.z * (1.0 + cfg.rollAddedInertiaFactor * immersionGrip);

    // 3. Velocity-Based Hydrodynamic Drag, Anti-Slide Keel Grip & Pitch/Heave Dampening
    if (submergedCount > 0) {
      _avgWaterVel.divideScalar(Math.max(1e-4, totalSubFraction));

      // Boat velocity relative to the water mass
      _relBodyVel.copy(body.linearVelocity).sub(_avgWaterVel);
      const fwdSpeed = _relBodyVel.dot(_forward);
      const latSpeed = _relBodyVel.dot(_right);
      const planarSpeed = Math.hypot(fwdSpeed, latSpeed);
      const yawRate = body.angularVelocity.y;

      // Hydrodynamic slip (leeway) angle between hull heading and velocity vector
      const sinSlip = planarSpeed > 0.08 ? Math.abs(latSpeed) / planarSpeed : 0;
      const absRudder = Math.abs(rudder);

      // A. Velocity-Based Longitudinal Water Resistance:
      const hullDragScale = dm ? dm.dragScale : isFeeder ? FEEDER.dragScale : isPatrol ? PATROL.dragScale : isMega ? MEGAYACHT.dragScale : isSuper ? SUPERYACHT.dragScale : isTug ? TUGBOAT.dragScale : isFishing ? FISHING_VESSEL.dragScale : isSloop ? SAILING_YACHT.dragScale : isYacht ? MOTOR_YACHT.dragScale : isCargo ? 8.5 : 1.0;
      const skinFrictionFwd = -fwdSpeed * (38.0 + 0.045 * seawaterDensity) * hullDragScale * immersionGrip;
      const formDragFwd =
        -0.5 * seawaterDensity * 0.145 * 0.42 * hullDragScale * fwdSpeed * Math.abs(fwdSpeed) * immersionGrip;
      const corneringDragCoeff =
        sinSlip * sinSlip * 0.72 +
        absRudder * (0.24 + Math.min(1.0, Math.abs(yawRate)) * 0.18) +
        Math.min(1.5, yawRate * yawRate) * 0.28;
      const inducedTurnDragFwd =
        -Math.sign(fwdSpeed) *
        0.5 *
        seawaterDensity *
        corneringDragCoeff *
        0.38 *
        hullDragScale *
        planarSpeed *
        Math.min(planarSpeed, 11.0) *
        immersionGrip;
      _totalForce.addScaledVector(_forward, skinFrictionFwd + formDragFwd + inducedTurnDragFwd);

      // B. Anti-Slide Lateral Keel & Deep-V Chine Friction:
      const keelLiftGrip = 0.5 * seawaterDensity * 0.52 * hullDragScale * Math.min(Math.abs(fwdSpeed), 10.5);
      const latViscous = (body.mass * (dm ? dm.t.latVisc : isFeeder ? 1.15 : isPatrol ? 1.45 : isMega ? 1.3 : isSuper ? 1.4 : isTug ? .8 : isFishing ? 1.65 : isSloop ? 1.05 : isCargo ? 1.45 : 3.85) + keelLiftGrip) * immersionGrip;
      const latQuadratic = 0.5 * seawaterDensity * 1.48 * 1.42 * hullDragScale * Math.abs(latSpeed) * immersionGrip;
      let lateralDragForce = -latSpeed * (latViscous + latQuadratic);

      const maxLateralBrakeForce = (Math.abs(latSpeed) * body.mass) / Math.max(dt, 1e-4) * 0.88;
      lateralDragForce = THREE.MathUtils.clamp(lateralDragForce, -maxLateralBrakeForce, maxLateralBrakeForce);
      _totalForce.addScaledVector(_right, lateralDragForce);

      // C. Velocity-Based Hydrodynamic Yaw Resistance & Directional Skeg Damping:
      const yawScale = dm ? dm.yawScale : isFeeder ? FEEDER.yawScale : isPatrol ? PATROL.yawScale : isMega ? MEGAYACHT.yawScale : isSuper ? SUPERYACHT.yawScale : isTug ? TUGBOAT.yawScale : isFishing ? FISHING_VESSEL.yawScale : isSloop ? SAILING_YACHT.yawScale : isYacht ? MOTOR_YACHT.yawScale : isCargo ? 180.0 : 1.0;
      const yawLinearDrag = (210.0 + planarSpeed * 92.0) * yawScale * immersionGrip;
      const yawQuadDrag = 0.5 * seawaterDensity * 1.35 * yawScale * Math.abs(yawRate) * immersionGrip;
      let yawDragTorque = -yawRate * (yawLinearDrag + yawQuadDrag);
      const maxYawBrakeTorque = (Math.abs(yawRate) * body.inertia.y) / Math.max(dt, 1e-4) * 0.85;
      yawDragTorque = THREE.MathUtils.clamp(yawDragTorque, -maxYawBrakeTorque, maxYawBrakeTorque);
      _totalTorque.y += yawDragTorque;

      if (planarSpeed > 0.65 && Math.abs(latSpeed) > 0.05) {
        const alignLimit = dm ? dm.t.alignLimit : isFeeder ? 1200000 : isPatrol ? 120000 : isMega ? 220000 : isSuper ? 65000 : isTug ? 90000 : isFishing ? 18000 : isSloop ? 7200 : isYacht ? 5600 : isCargo ? 240000 : 420;
        const alignTorque =
          -Math.sign(fwdSpeed || 1) * latSpeed * Math.min(planarSpeed, 8.0) * (dm ? dm.t.latGrip : isFeeder ? 140000 : isPatrol ? 11500 : isMega ? 21000 : isSuper ? 7000 : isTug ? 8500 : isFishing ? 1800 : isSloop ? 600 : isYacht ? 440 : isCargo ? 18000.0 : 28.0) * immersionGrip;
        _totalTorque.y += THREE.MathUtils.clamp(alignTorque, -alignLimit, alignLimit);
      }

      // D. Propeller Thrust, Hydrodynamic Planing Lift & Bow Wave-Deflection Lift
      const steerAngle = rudder * (dm ? dm.t.steer : isFeeder ? .17 : isPatrol ? .23 : isMega ? .19 : isSuper ? .24 : isFishing ? .26 : isYacht ? .30 : isCargo ? 0.22 : 0.42);
      if(isTug){
        const jets=tugForces(tugDrive??assistedTug(throttle,rudder),maxThrust);
        _totalForce.addScaledVector(_right,jets.fx*immersionGrip);
        _totalForce.addScaledVector(_forward,jets.fz*immersionGrip);
        _totalTorque.addScaledVector(_localUp,jets.yaw*immersionGrip);
      } else if (Math.abs(throttle) > 0.005) {
        const thrustScale = throttle >= 0 ? 1.0 : 0.48;
        const totalThrust = throttle * maxThrust * thrustScale * immersionGrip;
        _totalForce.addScaledVector(_forward, totalThrust * Math.cos(steerAngle));
        _totalForce.addScaledVector(_right, totalThrust * Math.sin(steerAngle) * (isCargo ? 0.14 : 0.24));

        // Dynamic planing bow-lift pitch moment (small runabouts & RIBs only; displacement freighter trims level)
        if (!isCargo && !isSloop && !isFishing && !isTug && !isSuper && !isMega && !isPatrol && !isFeeder && !dm) {
          const planingPitchTorque = -Math.max(0, throttle) * (96 + Math.max(0, fwdSpeed) * 26) * (isYacht ? 5 : 1);
          _totalTorque.addScaledVector(_localRight, planingPitchTorque);
        }
      }

      // Dynamic Hydrodynamic Planing Lift & Bow Wave-Face Deflection:
      // Real V-bottom hulls & upturned RIB bows rise smoothly onto the plane and deflect UPWARD
      // off rising oncoming wave faces rather than slicing under crests (strictly immersion-gated).
      if (fwdSpeed > 0.75) {
        if (!isCargo && !isSloop && !isFishing && !isTug && !isSuper && !isMega && !isPatrol && !isFeeder && !dm) {
          const speedPlaneFactor = THREE.MathUtils.smoothstep(fwdSpeed, 0.9, 7.2);
          const deepImmersionMask = THREE.MathUtils.smoothstep(subRatio, 0.22, 0.58);
          const planingLiftMag = body.mass * GRAVITY * (isYacht ? .19 : .42) * speedPlaneFactor * deepImmersionMask;
          _totalForce.y += planingLiftMag;
        }

        // Dynamic bow wave-face deflection lift when running into an ascending wave slope
        const oncomingSlope = Math.max(0, avgForwardSlope);
        const bowLoad = Math.max(oncomingSlope * 1.45, THREE.MathUtils.smoothstep(maxBowSubFraction, 0.30, 0.75));
        if (bowLoad > 0.02) {
          const speedSqFactor = Math.min(1.0, (fwdSpeed * fwdSpeed) / 36.0);
          const deflectGain = dm ? dm.t.deflect : isFeeder ? .09 : isPatrol ? .23 : isMega ? .18 : isSuper ? .22 : isTug ? .20 : isFishing ? .20 : isYacht ? .32 : isCargo ? 0.22 : 0.55;
          const torqueGain = dm ? dm.t.torqueGain : isFeeder ? .38 : isPatrol ? .55 : isMega ? .45 : isSuper ? .5 : isTug ? .48 : isFishing ? .55 : isYacht ? .78 : isCargo ? 0.45 : 1.55;
          const deflectLift = body.mass * GRAVITY * deflectGain * speedSqFactor * bowLoad * immersionGrip;
          const deflectBowUpTorque = -body.inertia.x * torqueGain * speedSqFactor * bowLoad * immersionGrip;
          _totalForce.y += deflectLift;
          _totalTorque.addScaledVector(_localRight, deflectBowUpTorque);
        }
      }

      // E. Grounded Rudder/Skeg Steering Torque + Authentic Turn Heel
      if (!isTug && absRudder > 0.005) {
        _totalTorque.y += -rudder * maxYawTorque * signedRudderAuthority(fwdSpeed, throttle, isCargo || isYacht || isSloop || isFishing || isSuper || isMega || isPatrol || isFeeder || !!dm);

        if (isCargo) {
          // Tall-superstructure merchant ship heels gently outward during hard helm turns
          const outwardHeel = -rudder * Math.max(0, fwdSpeed) * 42000.0 * immersionGrip;
          _totalTorque.addScaledVector(_localForward, outwardHeel);
        } else if (!isSloop && !isFishing && !isTug && !isSuper && !isMega && !isPatrol && !isFeeder && !dm) {
          const bankTorque = rudder * Math.max(0, fwdSpeed) * (42.0 + sinSlip * 36.0) * (isYacht ? 9 : 1) * immersionGrip;
          _totalTorque.addScaledVector(_localForward, bankTorque);
        }
      }

      // F. Analytical Near-Critical Heave, Pitch & Roll Dampening + Asymmetric Anti-Submergence Relief
      //    Damps relative to the convective wave-climb surface velocity (DH/Dt) so riding up an
      //    oncoming wave crest is never fought downward while downward wave plunging is firmly arrested.
      const relVertVel = body.linearVelocity.y - ema.smoothedWaterVelY;
      if (body === this.zodiac) {
        this.smoothedRelHeaveVel = THREE.MathUtils.lerp(this.smoothedRelHeaveVel, relVertVel, referenceAlpha(0.14, dt));
      }

      const pitchRate = body.angularVelocity.dot(_localRight);
      const rollRate = body.angularVelocity.dot(_localForward);

      ema.baselineHeaveVel += alphaJitterRef * (relVertVel - ema.baselineHeaveVel);
      ema.baselinePitchRate += alphaJitterRef * (pitchRate - ema.baselinePitchRate);
      const hfHeaveJitter = relVertVel - ema.baselineHeaveVel;
      const hfPitchJitter = pitchRate - ema.baselinePitchRate;

      const cHeaveCrit = 2.0 * Math.sqrt(Math.max(heaveStiffness, body.mass * 10.0) * effectiveVertMass);
      const cPitchCrit = 2.0 * Math.sqrt(Math.max(pitchStiffness, body.inertia.x * 8.0) * effectivePitchInertia);
      const cRollCrit = 2.0 * Math.sqrt(Math.max(rollStiffness, body.inertia.z * 8.0) * effectiveRollInertia);

      // Asymmetric heave damping: full/boosted when plunging downward, relieved when rising out of deep water
      const deepSubRelief =
        relVertVel > 0 && (subRatio > 0.42 || avgWaveHeight > body.position.y + 0.04)
          ? 1.0 - 0.72 * THREE.MathUtils.smoothstep(Math.max(subRatio, (avgWaveHeight - body.position.y) * 2.2), 0.40, 0.78)
          : relVertVel < 0 && subRatio > 0.42
            ? 1.24
            : 1.0;

      const rawHeaveDamp =
        (-(cfg.heaveDampingRatio * cHeaveCrit + body.mass * 1.15 * Math.abs(relVertVel)) * relVertVel * deepSubRelief -
          cfg.heaveJitterGain * effectiveVertMass * hfHeaveJitter * (0.35 + 0.65 * deepSubRelief)) *
        immersionGrip;
      const maxHeaveDamp = (Math.abs(relVertVel) * effectiveVertMass * 0.72) / Math.max(dt, 1e-4);
      _totalForce.y += THREE.MathUtils.clamp(rawHeaveDamp, -maxHeaveDamp, maxHeaveDamp);

      // Relieve upward bow-pitch damping when bow is deep in a wave crest (pitchRate < 0 = pitching bow UP)
      const bowClimbPitchRelief =
        pitchRate < 0 && maxBowSubFraction > 0.42
          ? 1.0 - 0.65 * THREE.MathUtils.smoothstep(maxBowSubFraction, 0.42, 0.78)
          : 1.0;

      const rawPitchDamp =
        (-(cfg.pitchDampingRatio * cPitchCrit + body.inertia.x * 0.95 * Math.abs(pitchRate)) * pitchRate * bowClimbPitchRelief -
          cfg.pitchJitterGain * effectivePitchInertia * hfPitchJitter * (0.4 + 0.6 * bowClimbPitchRelief)) *
        immersionGrip;
      const maxPitchDamp = (Math.abs(pitchRate) * effectivePitchInertia * 0.72) / Math.max(dt, 1e-4);
      const pitchDamp = THREE.MathUtils.clamp(rawPitchDamp, -maxPitchDamp, maxPitchDamp);

      const rawRollDamp =
        -(cfg.rollDampingRatio * cRollCrit + body.inertia.z * 0.9 * Math.abs(rollRate)) * rollRate * immersionGrip;
      const maxRollDamp = (Math.abs(rollRate) * effectiveRollInertia * 0.74) / Math.max(dt, 1e-4);
      const rollDamp = THREE.MathUtils.clamp(rawRollDamp, -maxRollDamp, maxRollDamp);

      _totalTorque.addScaledVector(_localRight, pitchDamp);
      _totalTorque.addScaledVector(_localForward, rollDamp);

      // G. Passive Keel-Righting Restoring Torque prevents capsizing in steep storm seas
      _upVec.copy(_localUp);
      _rightingAxis.crossVectors(_upVec, _worldUp);
      const tiltSin = _rightingAxis.length();
      if (tiltSin > 1e-4) {
        const rightingStrength = body.mass * GRAVITY * 0.78;
        _totalTorque.addScaledVector(_rightingAxis, rightingStrength);
      }
    } else {
      ema.baselineHeaveVel *= referenceRetention(0.92, dt);
      ema.baselinePitchRate *= referenceRetention(0.92, dt);
      if (body === this.zodiac) {
        this.smoothedRelHeaveVel *= referenceRetention(0.9, dt);
      }
    }

    // 3b. Wind Field Hull Windage Drag, Heeling Torque & Interactive Sloop Sail Physics
    if (windField) {
      this.latestSailAero = windField.applyAerodynamicsToVessel(
        vesselId,
        body.position,
        body.quaternion,
        body.linearVelocity,
        body.centerOfMassOffset,
        simTime,
        _totalForce,
        _totalTorque
      );
    }

    // 4. Semi-implicit Euler integration with hydrodynamic vertical added mass & gentle residual damping
    body.linearVelocity.x += (_totalForce.x / body.mass) * dt;
    body.linearVelocity.y += (_totalForce.y / effectiveVertMass) * dt;
    body.linearVelocity.z += (_totalForce.z / body.mass) * dt;

    const linDamp = Math.exp(-body.linearDamping * dt);
    body.linearVelocity.multiplyScalar(linDamp);
    body.linearVelocity.clampLength(0, dm ? dm.speedLimit : isFeeder ? FEEDER.speedLimit : isPatrol ? PATROL.speedLimit : isMega ? MEGAYACHT.speedLimit : isSuper ? SUPERYACHT.speedLimit : isTug ? TUGBOAT.speedLimit : isFishing ? FISHING_VESSEL.speedLimit : isSloop ? SAILING_YACHT.speedLimit : isYacht ? MOTOR_YACHT.speedLimit : isCargo ? 8.6 : 13.5);

    body.position.addScaledVector(body.linearVelocity, dt);

    // Smooth non-launching hull freeboard envelope: prevents hull or bow from tunneling beneath steep waves
    const hullRefWaveH = Math.max(ema.smoothedWaveHeight, avgWaveHeight * 0.65 + bowWaveHeight * 0.35);
    const minSafeY = hullRefWaveH + (body.minSafeYOffset ?? -0.10);
    if (body.position.y < minSafeY) {
      const liftAlpha = 1.0 - Math.exp(-12.5 * dt);
      body.position.y = THREE.MathUtils.lerp(body.position.y, minSafeY, liftAlpha);
      if (body.linearVelocity.y < ema.smoothedWaterVelY) {
        body.linearVelocity.y = THREE.MathUtils.lerp(
          body.linearVelocity.y,
          Math.max(0, ema.smoothedWaterVelY),
          referenceAlpha(0.38, dt)
        );
      }
    }

    // Body-frame principal-axis angular acceleration (keeps pitch/roll inertia exact at every compass heading)
    const tauPitch = _totalTorque.dot(_localRight);
    const tauYaw = _totalTorque.dot(_localUp);
    const tauRoll = _totalTorque.dot(_localForward);

    body.angularVelocity.addScaledVector(_localRight, (tauPitch / effectivePitchInertia) * dt);
    body.angularVelocity.addScaledVector(_localUp, (tauYaw / body.inertia.y) * dt);
    body.angularVelocity.addScaledVector(_localForward, (tauRoll / effectiveRollInertia) * dt);

    // Progressive bow-crest clearance: if an extreme steep crest rises over the bow nose, smoothly
    // rotate the bow upward so the forebody rides over the wave instead of burrowing underneath it
    const bowSubmergeDepth = bowWaveHeight - (dm ? dm.t.bowDepth : isFeeder ? 3.1 : isPatrol ? 1.8 : isMega ? 2.4 : isSuper ? 1.45 : isTug ? 1.4 : isFishing ? 1.0 : isSloop ? .65 : isYacht ? .55 : isCargo ? 1.85 : 0.04) - bowWorldY;
    if (bowSubmergeDepth > 0) {
      const bowUpAccel = Math.min(dm ? dm.t.bowUpMax : isFeeder ? .85 : isPatrol ? 1.8 : isMega ? 1.1 : isSuper ? 1.6 : isTug ? 1.5 : isFishing ? 1.8 : isYacht ? 2.4 : isCargo ? 1.4 : 4.8, bowSubmergeDepth * (dm ? dm.t.bowUpGain : isFeeder ? 1.2 : isPatrol ? 2.2 : isMega ? 1.5 : isSuper ? 2.1 : isTug ? 2.0 : isFishing ? 2.5 : isYacht ? 3.4 : isCargo ? 1.8 : 6.5));
      body.angularVelocity.addScaledVector(_localRight, -bowUpAccel * dt);
    }

    const angDamp = Math.exp(-body.angularDamping * dt);
    body.angularVelocity.multiplyScalar(angDamp);
    body.angularVelocity.clampLength(0, dm ? dm.t.angMax : isFeeder ? .26 : isPatrol ? .65 : isMega ? .42 : isSuper ? .7 : isTug ? .65 : isFishing ? .82 : isSloop ? 1.0 : isYacht ? 1.1 : isCargo ? 0.65 : 2.2);

    const wMag = body.angularVelocity.length();
    if (wMag > 1e-5) {
      _dirAxis.copy(body.angularVelocity).divideScalar(wMag);
      _deltaQuat.setFromAxisAngle(_dirAxis, wMag * dt);
      body.quaternion.premultiply(_deltaQuat).normalize();
    }

    // Keep roll & pitch within authentic seaworthy bounds
    _euler.setFromQuaternion(body.quaternion, 'YXZ');
    const maxPitch = THREE.MathUtils.degToRad(dm ? dm.t.maxPitch : isFeeder ? 10 : isPatrol ? 18 : isMega ? 13 : isSuper ? 17 : isTug ? 16 : isFishing ? 18 : isSloop ? 20 : isYacht ? 19 : isCargo ? 16 : 26);
    const maxRoll = THREE.MathUtils.degToRad(dm ? dm.t.maxRoll : isFeeder ? 15 : isPatrol ? 24 : isMega ? 19 : isSuper ? 23 : isTug ? 24 : isFishing ? 27 : isSloop ? 38 : isYacht ? 24 : isCargo ? 22 : 28);
    if (Math.abs(_euler.x) > maxPitch || Math.abs(_euler.z) > maxRoll) {
      _euler.x = THREE.MathUtils.clamp(_euler.x, -maxPitch, maxPitch);
      _euler.z = THREE.MathUtils.clamp(_euler.z, -maxRoll, maxRoll);
      body.quaternion.setFromEuler(_euler);
    }
  }

  /**
   * Computes live hull-to-wave-crest probes for the active vessel bow and forward hull shoulders
   * to drive GPU-instanced sea spray.
   */
  public buildSplashProbes(sampler: WaveSamplerFn): VesselSplashProbe[] {
    const stations: [number, number, number][] =
      damenProfile(this.selectedVesselId) ? (()=>{const d=damenProfile(this.selectedVesselId)!,h=d.length/2;return [[0,.5,h-.5],[-d.beam*.28,.35,h*.55],[d.beam*.28,.35,h*.55]] as [number,number,number][];})() :
      this.selectedVesselId === 'container_feeder' ? [[0,1.2,73],[-6,.8,43],[6,.8,43]] :
      this.selectedVesselId === 'patrol_vessel' ? [[0,.8,24],[-2.4,.5,13],[2.4,.5,13]] :
      this.selectedVesselId === 'mega_yacht' ? [[0,.7,39],[-4,.45,25],[4,.45,25]] :
      this.selectedVesselId === 'superyacht' ? [[0,.35,17.1],[-2.25,.2,11],[2.25,.2,11]] :
      this.selectedVesselId === 'tugboat' ? [[0,.3,13.7],[-3.9,.2,7],[3.9,.2,7]] :
      this.selectedVesselId === 'fishing_vessel' ? [[0,.18,8.7],[-1.65,.10,4.8],[1.65,.10,4.8]] :
      this.selectedVesselId === 'sloop' ? [[0,.12,7.25],[-1.4,.04,2.8],[1.4,.04,2.8]] :
      this.selectedVesselId === 'motor_yacht' ? [[0,.12,5.8],[-1.35,.04,2.8],[1.35,.04,2.8]] :
      this.selectedVesselId === 'cargo_ship'
        ? [
            [0.0, 0.35, 17.6],   // Bulbous steel stem bow entry
            [-3.95, 0.25, 11.2], // Port flared bow flare
            [3.95, 0.25, 11.2],  // Starboard flared bow flare
          ]
        : this.selectedVesselId === 'mahogany_launch'
          ? [
              [0.0, 0.06, 3.10],   // Swept mahogany stem entry
              [-0.96, 0.02, 1.35], // Port flared bow chine
              [0.96, 0.02, 1.35],  // Starboard flared bow chine
            ]
          : [
              [0.0, 0.04, 2.28],   // Bow nose entry
              [-0.90, 0.02, 0.85], // Port inflatable shoulder
              [0.90, 0.02, 0.85],  // Starboard inflatable shoulder
            ];
    const probeBeam = damenProfile(this.selectedVesselId) ? damenProfile(this.selectedVesselId)!.beam/2 : this.selectedVesselId === 'container_feeder' ? 12 : this.selectedVesselId === 'patrol_vessel' ? 4.5 : this.selectedVesselId === 'mega_yacht' ? 6.9 : this.selectedVesselId === 'superyacht' ? 3.8 : this.selectedVesselId === 'tugboat' ? 6.5 : this.selectedVesselId === 'fishing_vessel' ? 2.7 : this.selectedVesselId === 'sloop' ? 2.2 : this.selectedVesselId === 'motor_yacht' ? 1.9 : this.selectedVesselId === 'cargo_ship' ? 4.2 : 1.15;

    const body = this.zodiac;
    const active = body.active;

    if (!active) {
      for (let i = 0; i < this.splashProbes.length; i++) {
        this.splashProbes[i].active = false;
      }
      return this.splashProbes;
    }

    _forward.set(0, 0, 1).applyQuaternion(body.quaternion);
    _forward.y = 0;
    if (_forward.lengthSq() > 1e-5) _forward.normalize();
    _right.set(1, 0, 0).applyQuaternion(body.quaternion);
    _right.y = 0;
    if (_right.lengthSq() > 1e-5) _right.normalize();

    const speedMs = Math.hypot(body.linearVelocity.x, body.linearVelocity.z);

    for (let i = 0; i < 3; i++) {
      const pr = this.splashProbes[i];
      pr.active = true;
      pr.beamWidth = probeBeam;
      const [lx, ly, lz] = stations[i];

      _worldOffset.set(lx, ly, lz).applyQuaternion(body.quaternion);
      pr.worldPos.copy(body.position).add(_worldOffset);

      _leverArm
        .set(lx - body.centerOfMassOffset.x, ly - body.centerOfMassOffset.y, lz - body.centerOfMassOffset.z)
        .applyQuaternion(body.quaternion);
      _ptVel.crossVectors(body.angularVelocity, _leverArm).add(body.linearVelocity);

      pr.forwardDir.copy(_forward);
      pr.rightDir.copy(_right);
      pr.speedMs = speedMs;
      pr.pointVerticalVel = _ptVel.y;

      const wave = sampler(pr.worldPos.x, pr.worldPos.z, _waveSample);
      pr.waveHeight = wave.height;
      pr.waveVertVel = wave.velocity.y;
      pr.waveSteepness = Math.hypot(wave.normal.x, wave.normal.z) / Math.max(0.25, wave.normal.y);
      pr.waveJacobian = wave.jacobian;
    }

    return this.splashProbes;
  }

  public getTelemetry(): VesselTelemetry {
    const body = this.zodiac;
    _euler.setFromQuaternion(body.quaternion, 'YXZ');
    const speedMs = Math.hypot(body.linearVelocity.x, body.linearVelocity.z);
    const headingRad = Math.atan2(Math.sin(_euler.y), Math.cos(_euler.y));
    const headingDeg = ((THREE.MathUtils.radToDeg(headingRad) % 360) + 360) % 360;

    return {
      speedKnots: speedMs * 1.943844,
      headingDeg,
      heaveMeters: body.position.y,
      pitchDeg: THREE.MathUtils.radToDeg(_euler.x),
      rollDeg: THREE.MathUtils.radToDeg(_euler.z),
      throttleLevel: this.lastEffectiveThrottle,
      sailAero: this.latestSailAero ? { ...this.latestSailAero } : null,
    };
  }

  public dispose(): void {
    this.zodiacModel.dispose();
    this.woodenLaunchModel.dispose();
    this.cargoShipModel.dispose();
    this.containerFeederModel?.dispose();this.containerFeederModel=null;
    this.patrolVesselModel?.dispose();this.patrolVesselModel=null;
    for(const m of this.damenModels.values())m.dispose();this.damenModels.clear();
    this.megaYachtModel?.dispose();this.megaYachtModel=null;
    this.superYachtModel?.dispose();this.superYachtModel=null;
    this.tugboatModel?.dispose();this.tugboatModel=null;
    this.fishingVesselModel?.dispose();this.fishingVesselModel=null;
    this.sailingYachtModel?.dispose();this.sailingYachtModel=null;
    this.motorYachtModel?.dispose();
    this.motorYachtModel = null;
    this.helmsman.dispose();
  }
}
