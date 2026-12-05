import * as THREE from 'three';
import { VesselId } from './types';

/** Real-time vessel orientation & motion telemetry driving the pilot's active balance & weight shift */
export interface PilotBalanceTelemetry {
  /** Real-time vessel pitch in degrees (YXZ Euler; negative = bow up, positive = bow down) */
  pitchDeg: number;
  /** Real-time vessel roll in degrees (YXZ Euler; positive = starboard heel, negative = port heel) */
  rollDeg: number;
  /** Body-local pitch angular rate in rad/s */
  pitchRateRad: number;
  /** Body-local roll angular rate in rad/s */
  rollRateRad: number;
  /** Live vessel vertical heave in meters */
  heaveMeters: number;
  /** Forward planar speed in m/s */
  speedMs: number;
}

/** Anatomical 1-DOF joint constraint with progressive soft ligament zone & restitution */
interface JointAxisConstraint {
  min: number;
  max: number;
  softMargin: number;
  softStiffness: number;
  restitution: number;
}

/** Vessel-specific physical cockpit containment envelope for the seated pilot */
interface CockpitConstraintBounds {
  /** Lateral seat cushion bolster limits relative to seatPos.x (m) */
  minPelvisX: number;
  maxPelvisX: number;
  /** Seat cushion compression (down) & braced lift (up) limits relative to seatPos.y (m) */
  minPelvisY: number;
  maxPelvisY: number;
  /** Backrest stop (aft, negative) & console clearance (fore, positive) relative to seatPos.z (m) */
  minPelvisZ: number;
  maxPelvisZ: number;
  /** Maximum forward Z coordinate of upper chest/sternum so torso never penetrates console/wheel hub */
  maxChestZ: number;
  /** Lateral footwell bounds relative to seatPos.x (m) */
  minFootOffsetX: number;
  maxFootOffsetX: number;
  /** Fore-aft footwell bracing travel around footZ (m) */
  maxFootShiftZ: number;
}

export interface PilotBalanceState {
  torsoLeanPitchDeg: number;
  torsoLeanRollDeg: number;
  weightShiftX: number;
  weightShiftZ: number;
  pelvisCompressionY: number;
  armTetherTension: number;
}

interface HelmRigProfile {
  seatPos: THREE.Vector3;
  floorY: number;
  footZ: number;
  wheelPivot: THREE.Vector3;
  wheelTiltX: number;
  wheelRadius: number;
  throttlePivot: THREE.Vector3;
  throttleKnobOffset: THREE.Vector3;
  /** True when throttle is on skipper's left (+X, Zodiac), false when on skipper's right (-X, Mahogany Launch) */
  throttleOnLeft: boolean;
  bounds: CockpitConstraintBounds;
}

const ZODIAC_RIG: HelmRigProfile = {
  seatPos: new THREE.Vector3(0.14, 0.525, -1.06),
  floorY: 0.088,
  footZ: -0.70,
  wheelPivot: new THREE.Vector3(0.08, 0.72, -0.58),
  wheelTiltX: -0.32,
  wheelRadius: 0.165,
  throttlePivot: new THREE.Vector3(0.46, 0.70, -0.45),
  throttleKnobOffset: new THREE.Vector3(0.03, 0.21, 0),
  throttleOnLeft: true,
  bounds: {
    minPelvisX: -0.11,
    maxPelvisX: 0.11,
    minPelvisY: -0.048,
    maxPelvisY: 0.062,
    minPelvisZ: -0.065, // firm helm backrest bolster stop
    maxPelvisZ: 0.085,  // safe clearance ahead of seat edge
    maxChestZ: -0.74,   // keeps chest/PFD cleanly behind steering wheel hub (-0.58)
    minFootOffsetX: 0.11,
    maxFootOffsetX: 0.22,
    maxFootShiftZ: 0.065,
  },
};

const LAUNCH_RIG: HelmRigProfile = {
  seatPos: new THREE.Vector3(-0.38, 0.47, -0.16),
  floorY: 0.132,
  footZ: 0.20,
  wheelPivot: new THREE.Vector3(-0.38, 0.58, 0.38),
  wheelTiltX: -0.34,
  wheelRadius: 0.18,
  throttlePivot: new THREE.Vector3(-0.74, 0.54, 0.34),
  throttleKnobOffset: new THREE.Vector3(0, 0.22, 0),
  throttleOnLeft: false,
  bounds: {
    minPelvisX: -0.12,
    maxPelvisX: 0.14,   // extra inboard bench room toward cockpit centerline (+X)
    minPelvisY: -0.045,
    maxPelvisY: 0.058,
    minPelvisZ: -0.06,  // mahogany bench backrest contact stop
    maxPelvisZ: 0.09,
    maxChestZ: 0.18,    // keeps chest cleanly behind runabout mahogany wheel (0.38)
    minFootOffsetX: 0.11,
    maxFootOffsetX: 0.23,
    maxFootShiftZ: 0.07,
  },
};

// Anatomical joint limit tables (radians) with soft ligament buffer zones
const LUMBAR_PITCH_LIMIT: JointAxisConstraint = {
  min: -0.32,
  max: 0.44,
  softMargin: 0.09,
  softStiffness: 68,
  restitution: 0.16,
};
const LUMBAR_ROLL_LIMIT: JointAxisConstraint = {
  min: -0.38,
  max: 0.38,
  softMargin: 0.09,
  softStiffness: 64,
  restitution: 0.18,
};
const LUMBAR_YAW_LIMIT: JointAxisConstraint = {
  min: -0.30,
  max: 0.30,
  softMargin: 0.07,
  softStiffness: 55,
  restitution: 0.14,
};
const THORACIC_PITCH_LIMIT: JointAxisConstraint = {
  min: -0.28,
  max: 0.38,
  softMargin: 0.08,
  softStiffness: 58,
  restitution: 0.16,
};
const THORACIC_ROLL_LIMIT: JointAxisConstraint = {
  min: -0.34,
  max: 0.34,
  softMargin: 0.08,
  softStiffness: 56,
  restitution: 0.18,
};
const NECK_PITCH_LIMIT: JointAxisConstraint = {
  min: -0.40,
  max: 0.44,
  softMargin: 0.09,
  softStiffness: 62,
  restitution: 0.15,
};
const NECK_ROLL_LIMIT: JointAxisConstraint = {
  min: -0.38,
  max: 0.38,
  softMargin: 0.09,
  softStiffness: 60,
  restitution: 0.15,
};
const NECK_YAW_LIMIT: JointAxisConstraint = {
  min: -0.62,
  max: 0.62,
  softMargin: 0.12,
  softStiffness: 48,
  restitution: 0.12,
};

interface ArmChain {
  sideSign: 1 | -1; // +1 = left (+X), -1 = right (-X)
  shoulderPivot: THREE.Group;
  elbowPivot: THREE.Group;
  handGroup: THREE.Group;
  upperLen: number;
  lowerLen: number;
}

interface LegChain {
  sideSign: 1 | -1;
  hipPivot: THREE.Group;
  kneePivot: THREE.Group;
  anklePivot: THREE.Group;
  upperLen: number;
  lowerLen: number;
}

// Module-scope zero-GC scratch math objects
const _invQuat = new THREE.Quaternion();
const _vesselEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _worldAccel = new THREE.Vector3();
const _localAccel = new THREE.Vector3();
const _localAngVel = new THREE.Vector3();
const _localAngAccel = new THREE.Vector3();
const _localGravity = new THREE.Vector3();
const _wheelTarget = new THREE.Vector3();
const _throttleTarget = new THREE.Vector3();
const _leftHandTarget = new THREE.Vector3();
const _rightHandTarget = new THREE.Vector3();
const _leftFootTarget = new THREE.Vector3();
const _rightFootTarget = new THREE.Vector3();
const _shoulderVesselPos = new THREE.Vector3();
const _chestVesselPos = new THREE.Vector3();
const _hipVesselPos = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikSide = new THREE.Vector3();
const _ikBendDir = new THREE.Vector3();
const _elbowPos = new THREE.Vector3();
const _upperDir = new THREE.Vector3();
const _lowerDir = new THREE.Vector3();
const _parentWorldQuat = new THREE.Quaternion();
const _parentInvQuat = new THREE.Quaternion();
const _localDir = new THREE.Vector3();
const _localLowerDir = new THREE.Vector3();
const _downAxis = new THREE.Vector3(0, -1, 0);
const _tmpQuat = new THREE.Quaternion();
const _rootInvMatrix = new THREE.Matrix4();
const _tmpVec = new THREE.Vector3();
const _wheelLocalPt = new THREE.Vector3();
const _wheelEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _wheelQuat = new THREE.Quaternion();
const _leverEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _leverQuat = new THREE.Quaternion();

/**
 * Integrates a 1-DOF ragdoll joint with soft anatomical ligament resistance,
 * hard stop projection, and damped restitution so joints stay physically grounded.
 */
function stepConstrainedDof(
  value: number,
  velocity: number,
  target: number,
  stiffness: number,
  damping: number,
  limit: JointAxisConstraint,
  dt: number,
  out: [number, number]
): void {
  let acc = (target - value) * stiffness - velocity * damping;

  // Progressive soft ligament spring near anatomical range limits
  const softLow = limit.min + limit.softMargin;
  const softHigh = limit.max - limit.softMargin;
  if (value < softLow) {
    acc += (softLow - value) * limit.softStiffness;
  } else if (value > softHigh) {
    acc -= (value - softHigh) * limit.softStiffness;
  }

  let nextVel = velocity + acc * dt;
  let nextVal = value + nextVel * dt;

  // Hard anatomical boundary projection with damped restitution (prevents velocity windup)
  if (nextVal < limit.min) {
    nextVal = limit.min;
    if (nextVel < 0) nextVel = -nextVel * limit.restitution;
  } else if (nextVal > limit.max) {
    nextVal = limit.max;
    if (nextVel > 0) nextVel = -nextVel * limit.restitution;
  }

  out[0] = nextVal;
  out[1] = nextVel;
}

const _dofOut: [number, number] = [0, 0];
const _coneOut: [number, number, number, number] = [0, 0, 0, 0];
const _pelvisLimitScratch: JointAxisConstraint = {
  min: -0.1,
  max: 0.1,
  softMargin: 0.02,
  softStiffness: 150,
  restitution: 0.15,
};

/**
 * Articulated Procedural Ragdoll Human Helmsman with Physical Joint & Cockpit Constraints:
 * - Links torso counter-lean, pelvis weight-shifting, and foot bracing directly to live
 *   vessel roll & pitch telemetry so the pilot stays naturally balanced upright within the boat.
 * - Enforces anatomical cone-twist spine/neck limits, cockpit seat/backrest/console spatial
 *   boundaries, and helm-grip arm-reach tether constraints alongside 2-bone analytical limb IK.
 */
export class HelmsmanRagdoll {
  public readonly group: THREE.Group;

  private readonly pelvisPivot: THREE.Group;
  private readonly lowerSpinePivot: THREE.Group;
  private readonly upperSpinePivot: THREE.Group;
  private readonly neckPivot: THREE.Group;
  private readonly leftArm: ArmChain;
  private readonly rightArm: ArmChain;
  private readonly leftLeg: LegChain;
  private readonly rightLeg: LegChain;

  private rig: HelmRigProfile = ZODIAC_RIG;

  // Previous-frame kinematics for computing real inertial G-forces & angular whip
  private readonly prevLinVel = new THREE.Vector3();
  private readonly prevAngVel = new THREE.Vector3();
  private kinematicsSeeded = false;
  private breathTime = 0;

  // Vestibular-filtered roll/pitch telemetry perception (human balance reacts smoothly ~90ms)
  private sensedPitchRad = 0;
  private sensedRollRad = 0;

  // Coupled multi-body ragdoll spring-damper joint states:
  // 1. Seated pelvis 3D weight-shift & suspension (X = lateral hike, Y = cushion bounce, Z = fore-aft shift)
  private pelvisX = 0;
  private pelvisVelX = 0;
  private pelvisY = 0;
  private pelvisVelY = 0;
  private pelvisZ = 0;
  private pelvisVelZ = 0;
  private pelvisRoll = 0;
  private pelvisPitch = 0;

  // 2. Lumbar spine (lower torso) pitch/roll/yaw ragdoll angles & velocities
  private lowerPitch = 0.08;
  private lowerPitchVel = 0;
  private lowerRoll = 0;
  private lowerRollVel = 0;
  private lowerYaw = 0;
  private lowerYawVel = 0;

  // 3. Thoracic spine (upper chest/shoulders) coupled ragdoll angles & velocities
  private upperPitch = 0.06;
  private upperPitchVel = 0;
  private upperRoll = 0;
  private upperRollVel = 0;

  // 4. Neck & Head ragdoll bobble + vestibular horizon stabilization + turn-anticipation gaze
  private headPitch = -0.05;
  private headPitchVel = 0;
  private headRoll = 0;
  private headRollVel = 0;
  private headYaw = 0;
  private headYawVel = 0;

  // 5. Ragdoll limb sway, grip impact compliance & arm-tether constraint tension
  private elbowSwayX = 0;
  private elbowSwayVelX = 0;
  private gripJoltY = 0;
  private gripJoltVelY = 0;
  private lastArmTetherTension = 0;

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'RagdollHelmsman';

    // Distinct calibrated maritime PBR materials (varied roughness & metalness)
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xd9a17c,
      roughness: 0.62,
      metalness: 0.02,
    });
    const jacketMat = new THREE.MeshStandardMaterial({
      color: 0x1e3650,
      roughness: 0.76,
      metalness: 0.05,
    });
    const pfdMat = new THREE.MeshStandardMaterial({
      color: 0xd95b26,
      roughness: 0.64,
      metalness: 0.06,
    });
    const pfdStrapMat = new THREE.MeshStandardMaterial({
      color: 0x1a2028,
      roughness: 0.84,
      metalness: 0.04,
    });
    const reflectiveMat = new THREE.MeshStandardMaterial({
      color: 0xe6eef5,
      roughness: 0.22,
      metalness: 0.72,
    });
    const shortsMat = new THREE.MeshStandardMaterial({
      color: 0xb7a487,
      roughness: 0.84,
      metalness: 0.02,
    });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: 0x202730,
      roughness: 0.72,
      metalness: 0.06,
    });
    const soleMat = new THREE.MeshStandardMaterial({
      color: 0xe7e5df,
      roughness: 0.86,
      metalness: 0.0,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x162436,
      roughness: 0.78,
      metalness: 0.04,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x3b2a1e,
      roughness: 0.88,
      metalness: 0.02,
    });
    const sunglassesMat = new THREE.MeshStandardMaterial({
      color: 0x0e141c,
      roughness: 0.10,
      metalness: 0.55,
    });

    // 1. Pelvis / Hips root (sits directly on the helm bench cushion)
    this.pelvisPivot = new THREE.Group();
    this.pelvisPivot.name = 'HelmsmanPelvis';
    this.group.add(this.pelvisPivot);

    const pelvisMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.14, 6, 12), shortsMat);
    pelvisMesh.rotation.z = Math.PI / 2;
    pelvisMesh.position.set(0, 0.085, 0);
    pelvisMesh.castShadow = true;
    pelvisMesh.receiveShadow = true;
    this.pelvisPivot.add(pelvisMesh);

    // 2. Lower Spine (Lumbar ragdoll ball joint)
    this.lowerSpinePivot = new THREE.Group();
    this.lowerSpinePivot.position.set(0, 0.14, 0);
    this.pelvisPivot.add(this.lowerSpinePivot);

    const abdomen = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.125, 0.22, 12), jacketMat);
    abdomen.scale.set(1.12, 1.0, 0.78);
    abdomen.position.set(0, 0.10, 0);
    abdomen.castShadow = true;
    abdomen.receiveShadow = true;
    this.lowerSpinePivot.add(abdomen);

    // 3. Upper Spine (Thoracic chest + Marine PFD Life-Vest + Shoulders)
    this.upperSpinePivot = new THREE.Group();
    this.upperSpinePivot.position.set(0, 0.20, 0);
    this.lowerSpinePivot.add(this.upperSpinePivot);

    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.162, 0.135, 0.28, 14), jacketMat);
    chest.scale.set(1.18, 1.0, 0.76);
    chest.position.set(0, 0.14, 0);
    chest.castShadow = true;
    chest.receiveShadow = true;
    this.upperSpinePivot.add(chest);

    // Maritime PFD Safety Life-Vest (high-contrast maritime orange with black waist buckles & reflective strips)
    const pfdFront = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.30, 0.22), pfdMat);
    pfdFront.position.set(0, 0.12, 0.01);
    pfdFront.castShadow = true;
    this.upperSpinePivot.add(pfdFront);

    // Sculpted PFD shoulder collars & chest flotation panels
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.27, 0.065), pfdMat);
      panel.position.set(side * 0.095, 0.12, 0.115);
      panel.castShadow = true;
      this.upperSpinePivot.add(panel);

      const shoulderPad = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.09, 4, 8), pfdMat);
      shoulderPad.rotation.x = Math.PI / 2;
      shoulderPad.position.set(side * 0.125, 0.275, 0.0);
      this.upperSpinePivot.add(shoulderPad);

      const reflectStrip = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.028, 0.012), reflectiveMat);
      reflectStrip.position.set(side * 0.098, 0.21, 0.152);
      this.upperSpinePivot.add(reflectStrip);
    }

    for (const beltY of [0.03, 0.11]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.026, 0.255), pfdStrapMat);
      strap.position.set(0, beltY, 0.015);
      this.upperSpinePivot.add(strap);
    }

    // Collar & Shoulder caps
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.088, 0.065, 12), jacketMat);
    collar.position.set(0, 0.295, 0);
    this.upperSpinePivot.add(collar);

    // 4. Neck & Head Ragdoll Joint (Head + Skipper Cap + Polarized Sunglasses + Hair + Nose/Ears)
    this.neckPivot = new THREE.Group();
    this.neckPivot.position.set(0, 0.315, 0.01);
    this.upperSpinePivot.add(this.neckPivot);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.095, 10), skinMat);
    neck.position.set(0, 0.045, 0);
    neck.castShadow = true;
    this.neckPivot.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 14), skinMat);
    head.scale.set(0.92, 1.08, 0.98);
    head.position.set(0, 0.165, 0.01);
    head.castShadow = true;
    head.receiveShadow = true;
    this.neckPivot.add(head);

    // Back hair / nape tuft
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.104, 14, 10), hairMat);
    hair.scale.set(0.94, 0.92, 0.96);
    hair.position.set(0, 0.175, -0.016);
    this.neckPivot.add(hair);

    // Nose & Ears for clear silhouette facing forward (+Z)
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.017, 0.036, 8), skinMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.158, 0.112);
    this.neckPivot.add(nose);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), skinMat);
      ear.scale.set(0.55, 1.15, 0.85);
      ear.position.set(side * 0.096, 0.162, 0.0);
      this.neckPivot.add(ear);
    }

    // Polarized maritime wrap-around sunglasses
    const shadesBridge = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.036, 0.045), sunglassesMat);
    shadesBridge.position.set(0, 0.178, 0.092);
    this.neckPivot.add(shadesBridge);
    for (const side of [-1, 1]) {
      const temple = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.016, 0.115), sunglassesMat);
      temple.position.set(side * 0.088, 0.180, 0.040);
      this.neckPivot.add(temple);
    }

    // Classic Navy Skipper Cap (crown + curved front visor pointing +Z)
    const capCrown = new THREE.Mesh(
      new THREE.SphereGeometry(0.108, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      capMat
    );
    capCrown.scale.set(0.96, 0.95, 1.03);
    capCrown.position.set(0, 0.195, 0.005);
    capCrown.castShadow = true;
    this.neckPivot.add(capCrown);

    const capBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.012, 14, 1, false, -0.95, 1.9), capMat);
    capBrim.scale.set(1.0, 1.0, 1.35);
    capBrim.position.set(0, 0.212, 0.072);
    capBrim.rotation.x = 0.14;
    capBrim.castShadow = true;
    this.neckPivot.add(capBrim);

    // 5. Articulated Left (+X) & Right (-X) Arms (2-bone IK + ragdoll elbow sway)
    const buildArm = (sideSign: 1 | -1): ArmChain => {
      const upperLen = 0.29;
      const lowerLen = 0.27;

      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(sideSign * 0.205, 0.245, 0.0);
      this.upperSpinePivot.add(shoulderPivot);

      const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 10), jacketMat);
      deltoid.castShadow = true;
      shoulderPivot.add(deltoid);

      const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, upperLen - 0.08, 5, 10), jacketMat);
      upperArm.position.set(0, -upperLen * 0.5, 0);
      upperArm.castShadow = true;
      shoulderPivot.add(upperArm);

      const elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -upperLen, 0);
      shoulderPivot.add(elbowPivot);

      const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.041, 10, 8), jacketMat);
      elbowPivot.add(elbowJoint);

      // Rolled-sleeve forearm (upper sleeve cuff + tanned forearm)
      const sleeveCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.040, 0.09, 10), jacketMat);
      sleeveCuff.position.set(0, -0.045, 0);
      elbowPivot.add(sleeveCuff);

      const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, lowerLen - 0.08, 5, 10), skinMat);
      forearm.position.set(0, -lowerLen * 0.52, 0);
      forearm.castShadow = true;
      elbowPivot.add(forearm);

      const handGroup = new THREE.Group();
      handGroup.position.set(0, -lowerLen, 0);
      elbowPivot.add(handGroup);

      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.068, 0.036), skinMat);
      palm.position.set(0, -0.028, 0);
      palm.castShadow = true;
      handGroup.add(palm);

      return { sideSign, shoulderPivot, elbowPivot, handGroup, upperLen, lowerLen };
    };

    this.leftArm = buildArm(1);
    this.rightArm = buildArm(-1);

    // 6. Articulated Left (+X) & Right (-X) Legs (Seated thighs, knees, shins & deck shoes)
    const buildLeg = (sideSign: 1 | -1): LegChain => {
      const upperLen = 0.41;
      const lowerLen = 0.40;

      const hipPivot = new THREE.Group();
      hipPivot.position.set(sideSign * 0.105, 0.085, 0.02);
      this.pelvisPivot.add(hipPivot);

      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, upperLen - 0.10, 6, 10), shortsMat);
      thigh.position.set(0, -upperLen * 0.5, 0);
      thigh.castShadow = true;
      hipPivot.add(thigh);

      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -upperLen, 0);
      hipPivot.add(kneePivot);

      const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), skinMat);
      kneePivot.add(kneeCap);

      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, lowerLen - 0.09, 5, 10), skinMat);
      shin.position.set(0, -lowerLen * 0.5, 0);
      shin.castShadow = true;
      kneePivot.add(shin);

      const anklePivot = new THREE.Group();
      anklePivot.position.set(0, -lowerLen, 0);
      kneePivot.add(anklePivot);

      const shoeUpper = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.062, 0.22), shoeMat);
      shoeUpper.position.set(0, -0.02, 0.055);
      shoeUpper.castShadow = true;
      anklePivot.add(shoeUpper);

      const shoeSole = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.022, 0.23), soleMat);
      shoeSole.position.set(0, -0.056, 0.055);
      anklePivot.add(shoeSole);

      return { sideSign, hipPivot, kneePivot, anklePivot, upperLen, lowerLen };
    };

    this.leftLeg = buildLeg(1);
    this.rightLeg = buildLeg(-1);

    this.setVesselProfile('zodiac');
  }

  public setVesselProfile(vesselId: VesselId): void {
    this.rig = vesselId === 'mahogany_launch' ? LAUNCH_RIG : ZODIAC_RIG;
    this.resetRagdollState();
  }

  public resetRagdollState(): void {
    this.kinematicsSeeded = false;
    this.sensedPitchRad = 0;
    this.sensedRollRad = 0;
    this.pelvisX = 0;
    this.pelvisVelX = 0;
    this.pelvisY = 0;
    this.pelvisVelY = 0;
    this.pelvisZ = 0;
    this.pelvisVelZ = 0;
    this.pelvisRoll = 0;
    this.pelvisPitch = 0;
    this.lowerPitch = 0.08;
    this.lowerPitchVel = 0;
    this.lowerRoll = 0;
    this.lowerRollVel = 0;
    this.lowerYaw = 0;
    this.lowerYawVel = 0;
    this.upperPitch = 0.06;
    this.upperPitchVel = 0;
    this.upperRoll = 0;
    this.upperRollVel = 0;
    this.headPitch = -0.05;
    this.headPitchVel = 0;
    this.headRoll = 0;
    this.headRollVel = 0;
    this.headYaw = 0;
    this.headYawVel = 0;
    this.elbowSwayX = 0;
    this.elbowSwayVelX = 0;
    this.gripJoltY = 0;
    this.gripJoltVelY = 0;
    this.lastArmTetherTension = 0;
  }

  /**
   * Projects a 2-DOF pitch/roll joint smoothly onto its anatomical elliptical cone boundary
   * so combined diagonal leans never hyperextend the spine or neck.
   */
  private projectEllipticalCone(
    pitch: number,
    roll: number,
    pitchVel: number,
    rollVel: number,
    maxPitch: number,
    maxRoll: number,
    out: [number, number, number, number]
  ): void {
    const nx = pitch / maxPitch;
    const nz = roll / maxRoll;
    const normSq = nx * nx + nz * nz;
    if (normSq > 1.0) {
      const invLen = 1.0 / Math.sqrt(normSq);
      const clampedPitch = pitch * invLen;
      const clampedRoll = roll * invLen;
      // Remove outward radial velocity component along the cone boundary normal
      const outDot = (nx * pitchVel) / maxPitch + (nz * rollVel) / maxRoll;
      let nextPitchVel = pitchVel;
      let nextRollVel = rollVel;
      if (outDot > 0) {
        nextPitchVel -= nx * outDot * maxPitch * 1.15;
        nextRollVel -= nz * outDot * maxRoll * 1.15;
      }
      out[0] = clampedPitch;
      out[1] = clampedRoll;
      out[2] = nextPitchVel;
      out[3] = nextRollVel;
    } else {
      out[0] = pitch;
      out[1] = roll;
      out[2] = pitchVel;
      out[3] = rollVel;
    }
  }

  /**
   * Enforces cockpit spatial containment (seat cushion contact, lateral bench bolsters,
   * backrest & console clearance) and helm-grip arm-reach tether constraints.
   */
  private applySpineAndPelvisTransforms(): void {
    this.pelvisPivot.position.set(
      this.rig.seatPos.x + this.pelvisX,
      this.rig.seatPos.y + this.pelvisY,
      this.rig.seatPos.z + this.pelvisZ
    );
    this.pelvisPivot.rotation.set(this.pelvisPitch, 0, this.pelvisRoll);
    this.lowerSpinePivot.rotation.set(this.lowerPitch, this.lowerYaw, this.lowerRoll);
    this.upperSpinePivot.rotation.set(this.upperPitch, 0, this.upperRoll);
    this.neckPivot.rotation.set(this.headPitch, this.headYaw, this.headRoll);
  }

  /**
   * Advances coupled spring-damper ragdoll physics, real-time roll/pitch telemetry
   * counter-lean & weight-shifting, physical joint/cockpit constraints, and 2-bone limb IK.
   */
  public update(
    dt: number,
    vesselQuat: THREE.Quaternion,
    vesselLinVel: THREE.Vector3,
    vesselAngVel: THREE.Vector3,
    throttle: number,
    rudder: number,
    wheelRotZ: number,
    leverPitchX: number,
    telemetry?: PilotBalanceTelemetry
  ): void {
    const clampedDt = Math.min(0.04, Math.max(0.001, dt));
    this.breathTime += clampedDt;

    // -------------------------------------------------------------------------
    // 1. Read Real-Time Vessel Roll & Pitch Telemetry + Boat-Local G-Forces
    // -------------------------------------------------------------------------
    _invQuat.copy(vesselQuat).invert();
    _localGravity.set(0, -9.81, 0).applyQuaternion(_invQuat);
    _localAngVel.copy(vesselAngVel).applyQuaternion(_invQuat);

    let vesselPitchRad: number;
    let vesselRollRad: number;
    let vesselPitchRate: number;
    let vesselRollRate: number;

    if (telemetry) {
      vesselPitchRad = THREE.MathUtils.degToRad(telemetry.pitchDeg);
      vesselRollRad = THREE.MathUtils.degToRad(telemetry.rollDeg);
      vesselPitchRate = telemetry.pitchRateRad;
      vesselRollRate = telemetry.rollRateRad;
    } else {
      _vesselEuler.setFromQuaternion(vesselQuat, 'YXZ');
      vesselPitchRad = _vesselEuler.x;
      vesselRollRad = _vesselEuler.z;
      vesselPitchRate = _localAngVel.x;
      vesselRollRate = _localAngVel.z;
    }

    if (!this.kinematicsSeeded) {
      this.prevLinVel.copy(vesselLinVel);
      this.prevAngVel.copy(vesselAngVel);
      this.sensedPitchRad = vesselPitchRad;
      this.sensedRollRad = vesselRollRad;
      _localAccel.set(0, 0, 0);
      _localAngAccel.set(0, 0, 0);
      this.kinematicsSeeded = true;
    } else {
      _worldAccel.copy(vesselLinVel).sub(this.prevLinVel).divideScalar(clampedDt);
      _worldAccel.clampLength(0, 22.0);
      _localAccel.copy(_worldAccel).applyQuaternion(_invQuat);

      _localAngAccel.copy(vesselAngVel).sub(this.prevAngVel).divideScalar(clampedDt).applyQuaternion(_invQuat);
      _localAngAccel.clampLength(0, 14.0);

      this.prevLinVel.copy(vesselLinVel);
      this.prevAngVel.copy(vesselAngVel);
    }

    // Human vestibular/proprioceptive balance filter (~85ms reaction lag):
    // sudden wave chops jostle the ragdoll first, then the pilot smoothly shifts weight & counter-leans
    const vestibularAlpha = 1.0 - Math.exp(-clampedDt / 0.085);
    this.sensedPitchRad += vestibularAlpha * (vesselPitchRad - this.sensedPitchRad);
    this.sensedRollRad += vestibularAlpha * (vesselRollRad - this.sensedRollRad);

    // Pure dynamic linear inertial accelerations (separated cleanly from static tilt telemetry)
    const dynInertFwd = THREE.MathUtils.clamp(-_localAccel.z, -10, 10);
    const dynInertLat = THREE.MathUtils.clamp(-_localAccel.x, -10, 10);
    const dynInertVert = THREE.MathUtils.clamp(-_localAccel.y, -15, 15);

    const bounds = this.rig.bounds;
    const sinRoll = Math.sin(this.sensedRollRad);
    const sinPitch = Math.sin(this.sensedPitchRad);

    // -------------------------------------------------------------------------
    // 2. Telemetry-Linked Pelvis Weight-Shifting & Seat Cushion Constraints
    // -------------------------------------------------------------------------
    // Roll weight-shift ("hiking"): when boat heels starboard (roll > 0, +X is high),
    // pilot shifts hips toward high port side (+X) to keep center of mass balanced inside the boat.
    const rollWeightShiftX = sinRoll * 0.21 + rudder * 0.022;
    const pelvisTargetX = THREE.MathUtils.clamp(
      rollWeightShiftX + dynInertLat * 0.0042,
      bounds.minPelvisX,
      bounds.maxPelvisX
    );
    _pelvisLimitScratch.min = bounds.minPelvisX;
    _pelvisLimitScratch.max = bounds.maxPelvisX;
    _pelvisLimitScratch.softMargin = 0.022;
    _pelvisLimitScratch.softStiffness = 140;
    _pelvisLimitScratch.restitution = 0.14;
    stepConstrainedDof(this.pelvisX, this.pelvisVelX, pelvisTargetX, 68.0, 11.2, _pelvisLimitScratch, clampedDt, _dofOut);
    this.pelvisX = _dofOut[0];
    this.pelvisVelX = _dofOut[1];

    // Pitch weight-shift: when bow pitches UP (pitch < 0), pilot shifts hips slightly forward (+Z)
    // onto braced feet; when bow pitches DOWN (pitch > 0), pilot braces aft (-Z) into seat backrest.
    const pitchWeightShiftZ = -sinPitch * 0.16 + Math.max(0, throttle) * 0.014;
    const pelvisTargetZ = THREE.MathUtils.clamp(
      pitchWeightShiftZ + dynInertFwd * 0.0045,
      bounds.minPelvisZ,
      bounds.maxPelvisZ
    );
    _pelvisLimitScratch.min = bounds.minPelvisZ;
    _pelvisLimitScratch.max = bounds.maxPelvisZ;
    _pelvisLimitScratch.softMargin = 0.018;
    _pelvisLimitScratch.softStiffness = 165;
    _pelvisLimitScratch.restitution = 0.12;
    stepConstrainedDof(this.pelvisZ, this.pelvisVelZ, pelvisTargetZ, 72.0, 11.8, _pelvisLimitScratch, clampedDt, _dofOut);
    this.pelvisZ = _dofOut[0];
    this.pelvisVelZ = _dofOut[1];

    // Vertical seat cushion suspension: compresses on wave slams + subtle defensive crouch in steep seas
    const steepSeaCrouch = -Math.min(0.018, (Math.abs(sinRoll) + Math.abs(sinPitch)) * 0.032);
    const pelvisTargetY = THREE.MathUtils.clamp(
      dynInertVert * 0.0048 + steepSeaCrouch,
      bounds.minPelvisY,
      bounds.maxPelvisY
    );
    _pelvisLimitScratch.min = bounds.minPelvisY;
    _pelvisLimitScratch.max = bounds.maxPelvisY;
    _pelvisLimitScratch.softMargin = 0.014;
    _pelvisLimitScratch.softStiffness = 190;
    _pelvisLimitScratch.restitution = 0.18;
    stepConstrainedDof(this.pelvisY, this.pelvisVelY, pelvisTargetY, 96.0, 12.2, _pelvisLimitScratch, clampedDt, _dofOut);
    this.pelvisY = _dofOut[0];
    this.pelvisVelY = _dofOut[1];

    // Subtle hip tilt conforming to weight-shift on the cushioned bench
    this.pelvisRoll = THREE.MathUtils.damp(
      this.pelvisRoll,
      THREE.MathUtils.clamp(-this.sensedRollRad * 0.18, -0.10, 0.10),
      10.0,
      clampedDt
    );
    this.pelvisPitch = THREE.MathUtils.damp(
      this.pelvisPitch,
      THREE.MathUtils.clamp(-this.sensedPitchRad * 0.14, -0.08, 0.09),
      10.0,
      clampedDt
    );

    // -------------------------------------------------------------------------
    // 3. Coupled 2-Link Spine Ragdoll with Real-Time Roll/Pitch Counter-Lean
    // -------------------------------------------------------------------------
    // Exact right-handed sign alignment:
    //  - Counter-pitch = -sensedPitchRad: bow UP (pitch < 0) -> lean FORWARD (+X); bow DOWN (pitch > 0) -> lean BACK (-X)
    //  - Counter-roll  = -sensedRollRad:  starboard heel (roll > 0) -> lean PORT (-Z); port heel (roll < 0) -> lean STBD (+Z)
    const counterPitchTotal = -this.sensedPitchRad * 0.74 - vesselPitchRate * 0.065;
    const counterRollTotal = -this.sensedRollRad * 0.78 - vesselRollRate * 0.070;

    const breathPitch = Math.sin(this.breathTime * 1.9) * 0.010;
    const baseForwardLean = 0.075 + Math.max(0, throttle) * 0.025 + breathPitch;

    // Lower lumbar spine absorbs ~55% of active counter-lean + dynamic surge/slam ragdoll whip
    const prevLowerPitchVel = this.lowerPitchVel;
    const prevLowerRollVel = this.lowerRollVel;

    const lowerPitchTarget =
      baseForwardLean +
      counterPitchTotal * 0.54 +
      dynInertFwd * 0.024 +
      Math.max(0, -dynInertVert) * 0.010 -
      _localAngAccel.x * 0.028;
    stepConstrainedDof(
      this.lowerPitch,
      this.lowerPitchVel,
      lowerPitchTarget,
      48.0,
      8.0,
      LUMBAR_PITCH_LIMIT,
      clampedDt,
      _dofOut
    );
    this.lowerPitch = _dofOut[0];
    this.lowerPitchVel = _dofOut[1];

    const lowerRollTarget =
      counterRollTotal * 0.54 -
      dynInertLat * 0.026 -
      _localAngAccel.z * 0.024 +
      rudder * 0.055;
    stepConstrainedDof(
      this.lowerRoll,
      this.lowerRollVel,
      lowerRollTarget,
      46.0,
      7.6,
      LUMBAR_ROLL_LIMIT,
      clampedDt,
      _dofOut
    );
    this.lowerRoll = _dofOut[0];
    this.lowerRollVel = _dofOut[1];

    // Anatomical elliptical cone constraint on lumbar spine
    this.projectEllipticalCone(
      this.lowerPitch,
      this.lowerRoll,
      this.lowerPitchVel,
      this.lowerRollVel,
      0.44,
      0.38,
      _coneOut
    );
    this.lowerPitch = _coneOut[0];
    this.lowerRoll = _coneOut[1];
    this.lowerPitchVel = _coneOut[2];
    this.lowerRollVel = _coneOut[3];

    const lowerYawTarget = -rudder * 0.14 - _localAngVel.y * 0.075 + sinRoll * 0.08;
    stepConstrainedDof(
      this.lowerYaw,
      this.lowerYawVel,
      lowerYawTarget,
      40.0,
      8.0,
      LUMBAR_YAW_LIMIT,
      clampedDt,
      _dofOut
    );
    this.lowerYaw = _dofOut[0];
    this.lowerYawVel = _dofOut[1];

    // Effective lumbar acceleration feeds dynamic ragdoll whip into upper thoracic spine
    const effLowerPitchAcc = (this.lowerPitchVel - prevLowerPitchVel) / clampedDt;
    const effLowerRollAcc = (this.lowerRollVel - prevLowerRollVel) / clampedDt;

    // Upper thoracic spine contributes ~46% of active counter-lean + coupled inertial whip
    const prevUpperPitchVel = this.upperPitchVel;
    const prevUpperRollVel = this.upperRollVel;

    const upperPitchTarget =
      0.045 +
      counterPitchTotal * 0.46 +
      dynInertFwd * 0.022 -
      effLowerPitchAcc * 0.020 +
      Math.sin(this.breathTime * 1.9) * 0.012;
    stepConstrainedDof(
      this.upperPitch,
      this.upperPitchVel,
      upperPitchTarget,
      40.0,
      6.4,
      THORACIC_PITCH_LIMIT,
      clampedDt,
      _dofOut
    );
    this.upperPitch = _dofOut[0];
    this.upperPitchVel = _dofOut[1];

    const upperRollTarget =
      counterRollTotal * 0.46 -
      dynInertLat * 0.024 -
      effLowerRollAcc * 0.019;
    stepConstrainedDof(
      this.upperRoll,
      this.upperRollVel,
      upperRollTarget,
      38.0,
      6.2,
      THORACIC_ROLL_LIMIT,
      clampedDt,
      _dofOut
    );
    this.upperRoll = _dofOut[0];
    this.upperRollVel = _dofOut[1];

    this.projectEllipticalCone(
      this.upperPitch,
      this.upperRoll,
      this.upperPitchVel,
      this.upperRollVel,
      0.38,
      0.34,
      _coneOut
    );
    this.upperPitch = _coneOut[0];
    this.upperRoll = _coneOut[1];
    this.upperPitchVel = _coneOut[2];
    this.upperRollVel = _coneOut[3];

    const effUpperPitchAcc = (this.upperPitchVel - prevUpperPitchVel) / clampedDt;
    const effUpperRollAcc = (this.upperRollVel - prevUpperRollVel) / clampedDt;

    // -------------------------------------------------------------------------
    // 4. Vestibular Horizon-Stabilized Head & Neck Ragdoll Constraints
    // -------------------------------------------------------------------------
    // Computes residual world tilt of the chest relative to the true horizon and cancels ~84%
    const residualWorldPitch = vesselPitchRad + this.pelvisPitch + this.lowerPitch + this.upperPitch;
    const residualWorldRoll = vesselRollRad + this.pelvisRoll + this.lowerRoll + this.upperRoll;

    const headPitchTarget =
      -residualWorldPitch * 0.78 +
      dynInertFwd * 0.020 -
      effUpperPitchAcc * 0.022 -
      0.03;
    stepConstrainedDof(
      this.headPitch,
      this.headPitchVel,
      headPitchTarget,
      52.0,
      6.8,
      NECK_PITCH_LIMIT,
      clampedDt,
      _dofOut
    );
    this.headPitch = _dofOut[0];
    this.headPitchVel = _dofOut[1];

    const headRollTarget =
      -residualWorldRoll * 0.84 -
      dynInertLat * 0.018 -
      effUpperRollAcc * 0.020;
    stepConstrainedDof(
      this.headRoll,
      this.headRollVel,
      headRollTarget,
      48.0,
      6.4,
      NECK_ROLL_LIMIT,
      clampedDt,
      _dofOut
    );
    this.headRoll = _dofOut[0];
    this.headRollVel = _dofOut[1];

    this.projectEllipticalCone(
      this.headPitch,
      this.headRoll,
      this.headPitchVel,
      this.headRollVel,
      0.44,
      0.38,
      _coneOut
    );
    this.headPitch = _coneOut[0];
    this.headRoll = _coneOut[1];
    this.headPitchVel = _coneOut[2];
    this.headRollVel = _coneOut[3];

    // Skipper looks naturally into turns + subtle horizon awareness scan
    const lookScan = Math.sin(this.breathTime * 0.42) * 0.06;
    const headYawTarget = THREE.MathUtils.clamp(-rudder * 0.34 - _localAngVel.y * 0.15 + lookScan, -0.56, 0.56);
    stepConstrainedDof(
      this.headYaw,
      this.headYawVel,
      headYawTarget,
      36.0,
      7.0,
      NECK_YAW_LIMIT,
      clampedDt,
      _dofOut
    );
    this.headYaw = _dofOut[0];
    this.headYawVel = _dofOut[1];

    // -------------------------------------------------------------------------
    // 5. Ragdoll Elbow Sway, Slam Grip Compliance & Live Helm Targets
    // -------------------------------------------------------------------------
    const elbowTargetX = THREE.MathUtils.clamp(dynInertLat * 0.016 - sinRoll * 0.11, -0.16, 0.16);
    this.elbowSwayVelX += ((elbowTargetX - this.elbowSwayX) * 44.0 - this.elbowSwayVelX * 6.5) * clampedDt;
    this.elbowSwayX += this.elbowSwayVelX * clampedDt;

    const slamImpulse = Math.abs(dynInertVert) > 5.0 ? dynInertVert * 0.003 : 0;
    this.gripJoltVelY += ((slamImpulse - this.gripJoltY) * 95.0 - this.gripJoltVelY * 11.0) * clampedDt;
    this.gripJoltY = THREE.MathUtils.clamp(this.gripJoltY + this.gripJoltVelY * clampedDt, -0.028, 0.032);

    // Compute exact live steering wheel grip & throttle lever knob positions (in vessel-local coords)
    const gripSideAngle = this.rig.throttleOnLeft
      ? -Math.PI * 0.24 // Right hand (-X) grips ~2 o'clock on Zodiac wheel
      : Math.PI * 0.24; // Left hand (+X) grips ~10 o'clock on Mahogany Launch wheel
    const activeGripAngle = gripSideAngle + THREE.MathUtils.clamp(wheelRotZ * 0.58, -0.95, 0.95);
    _wheelLocalPt.set(
      Math.sin(activeGripAngle) * this.rig.wheelRadius,
      Math.cos(activeGripAngle) * this.rig.wheelRadius,
      0
    );
    _wheelEuler.set(this.rig.wheelTiltX, 0, 0);
    _wheelQuat.setFromEuler(_wheelEuler);
    _wheelTarget.copy(_wheelLocalPt).applyQuaternion(_wheelQuat).add(this.rig.wheelPivot);
    _wheelTarget.y += this.gripJoltY;

    _leverEuler.set(leverPitchX, 0, 0);
    _leverQuat.setFromEuler(_leverEuler);
    _throttleTarget
      .copy(this.rig.throttleKnobOffset)
      .applyQuaternion(_leverQuat)
      .add(this.rig.throttlePivot);
    _throttleTarget.y += this.gripJoltY * 0.65;

    if (this.rig.throttleOnLeft) {
      _leftHandTarget.copy(_throttleTarget);
      _rightHandTarget.copy(_wheelTarget);
    } else {
      _leftHandTarget.copy(_wheelTarget);
      _rightHandTarget.copy(_throttleTarget);
    }

    // Apply candidate transforms and enforce physical cockpit-clearance & arm-reach tether constraints
    this.applySpineAndPelvisTransforms();
    this.group.updateMatrixWorld(true);
    _rootInvMatrix.copy(this.group.matrixWorld).invert();

    // -------------------------------------------------------------------------
    // 6. Physical Cockpit Console Clearance & Helm-Grip Arm-Reach Tether Solver
    // -------------------------------------------------------------------------
    let needsMatrixRefresh = false;

    // 6a. Console / Steering-Wheel Hub Clearance Constraint (prevents chest/PFD clipping into console)
    this.upperSpinePivot.getWorldPosition(_tmpVec);
    _chestVesselPos.copy(_tmpVec).applyMatrix4(_rootInvMatrix);
    if (_chestVesselPos.z > bounds.maxChestZ) {
      const penZ = _chestVesselPos.z - bounds.maxChestZ;
      this.pelvisZ = Math.max(bounds.minPelvisZ, this.pelvisZ - penZ * 0.45);
      this.lowerPitch = Math.max(LUMBAR_PITCH_LIMIT.min, this.lowerPitch - penZ * 1.15);
      this.upperPitch = Math.max(THORACIC_PITCH_LIMIT.min, this.upperPitch - penZ * 0.95);
      if (this.lowerPitchVel > 0) this.lowerPitchVel *= 0.25;
      if (this.upperPitchVel > 0) this.upperPitchVel *= 0.25;
      needsMatrixRefresh = true;
    }

    // 6b. Bilateral Helm-Grip Arm-Reach Tether Constraint:
    //     Keeps torso physically braced within natural arm reach of wheel & throttle during heavy roll/pitch
    const maxArmReach = (this.leftArm.upperLen + this.leftArm.lowerLen) * 0.945;
    let maxTetherExcess = 0;

    this.leftArm.shoulderPivot.getWorldPosition(_tmpVec);
    _shoulderVesselPos.copy(_tmpVec).applyMatrix4(_rootInvMatrix);
    const leftDist = _shoulderVesselPos.distanceTo(_leftHandTarget);
    if (leftDist > maxArmReach) {
      const excess = leftDist - maxArmReach;
      maxTetherExcess = Math.max(maxTetherExcess, excess);
      _toTarget.copy(_leftHandTarget).sub(_shoulderVesselPos).divideScalar(leftDist);
      this.pelvisZ = THREE.MathUtils.clamp(this.pelvisZ + _toTarget.z * excess * 0.35, bounds.minPelvisZ, bounds.maxPelvisZ);
      this.pelvisX = THREE.MathUtils.clamp(this.pelvisX + _toTarget.x * excess * 0.35, bounds.minPelvisX, bounds.maxPelvisX);
      this.lowerPitch = THREE.MathUtils.clamp(this.lowerPitch + _toTarget.z * excess * 1.35, LUMBAR_PITCH_LIMIT.min, LUMBAR_PITCH_LIMIT.max);
      this.lowerRoll = THREE.MathUtils.clamp(this.lowerRoll - _toTarget.x * excess * 1.25, LUMBAR_ROLL_LIMIT.min, LUMBAR_ROLL_LIMIT.max);
      needsMatrixRefresh = true;
    }

    this.rightArm.shoulderPivot.getWorldPosition(_tmpVec);
    _shoulderVesselPos.copy(_tmpVec).applyMatrix4(_rootInvMatrix);
    const rightDist = _shoulderVesselPos.distanceTo(_rightHandTarget);
    if (rightDist > maxArmReach) {
      const excess = rightDist - maxArmReach;
      maxTetherExcess = Math.max(maxTetherExcess, excess);
      _toTarget.copy(_rightHandTarget).sub(_shoulderVesselPos).divideScalar(rightDist);
      this.pelvisZ = THREE.MathUtils.clamp(this.pelvisZ + _toTarget.z * excess * 0.35, bounds.minPelvisZ, bounds.maxPelvisZ);
      this.pelvisX = THREE.MathUtils.clamp(this.pelvisX + _toTarget.x * excess * 0.35, bounds.minPelvisX, bounds.maxPelvisX);
      this.lowerPitch = THREE.MathUtils.clamp(this.lowerPitch + _toTarget.z * excess * 1.35, LUMBAR_PITCH_LIMIT.min, LUMBAR_PITCH_LIMIT.max);
      this.lowerRoll = THREE.MathUtils.clamp(this.lowerRoll - _toTarget.x * excess * 1.25, LUMBAR_ROLL_LIMIT.min, LUMBAR_ROLL_LIMIT.max);
      needsMatrixRefresh = true;
    }

    this.lastArmTetherTension = THREE.MathUtils.clamp(maxTetherExcess / 0.12, 0, 1);

    if (needsMatrixRefresh) {
      this.applySpineAndPelvisTransforms();
      this.group.updateMatrixWorld(true);
      _rootInvMatrix.copy(this.group.matrixWorld).invert();
    }

    // -------------------------------------------------------------------------
    // 7. Solve 2-Bone Analytical Arm & Foot-Bracing Leg IK within Cockpit Bounds
    // -------------------------------------------------------------------------
    this.solveTwoBoneIK(
      this.leftArm.shoulderPivot,
      this.leftArm.elbowPivot,
      this.leftArm.upperLen,
      this.leftArm.lowerLen,
      _leftHandTarget,
      0.52 + this.elbowSwayX,
      -0.78,
      -0.34
    );
    this.solveTwoBoneIK(
      this.rightArm.shoulderPivot,
      this.rightArm.elbowPivot,
      this.rightArm.upperLen,
      this.rightArm.lowerLen,
      _rightHandTarget,
      -0.52 + this.elbowSwayX,
      -0.78,
      -0.34
    );

    // Dynamic Foot-Bracing Weight Transfer:
    // Widens downhill bracing stance on heavy heel and shifts feet forward on bow-down dives
    const stanceSpread = THREE.MathUtils.clamp(
      0.145 + Math.abs(sinRoll) * 0.055,
      bounds.minFootOffsetX,
      bounds.maxFootOffsetX
    );
    const footBraceShiftZ = THREE.MathUtils.clamp(
      sinPitch * 0.095,
      -bounds.maxFootShiftZ,
      bounds.maxFootShiftZ
    );
    const kneeBalanceShift = -sinRoll * 0.16 + this.elbowSwayX * 0.45;

    _leftFootTarget.set(
      this.rig.seatPos.x + stanceSpread,
      this.rig.floorY + 0.06,
      this.rig.footZ + footBraceShiftZ
    );
    _rightFootTarget.set(
      this.rig.seatPos.x - stanceSpread,
      this.rig.floorY + 0.06,
      this.rig.footZ + footBraceShiftZ
    );

    this.solveTwoBoneIK(
      this.leftLeg.hipPivot,
      this.leftLeg.kneePivot,
      this.leftLeg.upperLen,
      this.leftLeg.lowerLen,
      _leftFootTarget,
      0.22 + kneeBalanceShift,
      0.28,
      0.92
    );
    this.solveTwoBoneIK(
      this.rightLeg.hipPivot,
      this.rightLeg.kneePivot,
      this.rightLeg.upperLen,
      this.rightLeg.lowerLen,
      _rightFootTarget,
      -0.22 + kneeBalanceShift,
      0.28,
      0.92
    );
  }

  public getBalanceState(): PilotBalanceState {
    return {
      torsoLeanPitchDeg: THREE.MathUtils.radToDeg(this.lowerPitch + this.upperPitch),
      torsoLeanRollDeg: THREE.MathUtils.radToDeg(this.lowerRoll + this.upperRoll),
      weightShiftX: this.pelvisX,
      weightShiftZ: this.pelvisZ,
      pelvisCompressionY: this.pelvisY,
      armTetherTension: this.lastArmTetherTension,
    };
  }

  /**
   * Zero-allocation exact 2-bone analytical IK solver in vessel-local space.
   * Aligns upper-limb (-Y bone axis) and lower-limb (-Y bone axis) so the end effector
   * tracks `targetVesselPos` with natural joint bend toward the ragdoll pole vector.
   */
  private solveTwoBoneIK(
    upperPivot: THREE.Group,
    lowerPivot: THREE.Group,
    L1: number,
    L2: number,
    targetVesselPos: THREE.Vector3,
    poleX: number,
    poleY: number,
    poleZ: number
  ): void {
    // Get upperPivot origin in ragdoll-root (= vessel-local) coordinates
    upperPivot.getWorldPosition(_tmpVec);
    _shoulderVesselPos.copy(_tmpVec).applyMatrix4(_rootInvMatrix);

    _toTarget.copy(targetVesselPos).sub(_shoulderVesselPos);
    const rawDist = _toTarget.length();
    const minDist = Math.abs(L1 - L2) + 0.03;
    const maxDist = L1 + L2 - 0.015;
    const dist = THREE.MathUtils.clamp(rawDist, minDist, maxDist);

    if (rawDist < 1e-4) return;
    _ikDir.copy(_toTarget).divideScalar(rawDist);

    // Law of cosines for exact elbow/knee distance along target ray and perpendicular offset
    const cosAngle = THREE.MathUtils.clamp(
      (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist),
      -1,
      1
    );
    const along = L1 * cosAngle;
    const perp = Math.sqrt(Math.max(0, L1 * L1 - along * along));

    // Orthogonalize pole vector relative to shoulder-to-target ray
    _ikPole.set(poleX, poleY, poleZ);
    _ikSide.crossVectors(_ikDir, _ikPole);
    if (_ikSide.lengthSq() < 1e-5) {
      _ikPole.set(0, 1, 0);
      _ikSide.crossVectors(_ikDir, _ikPole);
    }
    _ikSide.normalize();
    _ikBendDir.crossVectors(_ikSide, _ikDir).normalize();

    // Compute elbow/knee position in vessel-local space
    _elbowPos
      .copy(_shoulderVesselPos)
      .addScaledVector(_ikDir, along)
      .addScaledVector(_ikBendDir, perp);

    _upperDir.copy(_elbowPos).sub(_shoulderVesselPos).normalize();
    _lowerDir.copy(targetVesselPos).sub(_elbowPos).normalize();

    // Convert desired upperDir into upperPivot.parent's local frame and set quaternion
    const upperParent = upperPivot.parent!;
    upperParent.getWorldQuaternion(_parentWorldQuat);
    // Transform from vessel-local to parent-local via (group.quaternion^-1 * parentWorldQuat)^-1
    this.group.getWorldQuaternion(_tmpQuat).invert();
    _parentWorldQuat.premultiply(_tmpQuat); // parent quat relative to group (vessel-local)
    _parentInvQuat.copy(_parentWorldQuat).invert();

    _localDir.copy(_upperDir).applyQuaternion(_parentInvQuat).normalize();
    upperPivot.quaternion.setFromUnitVectors(_downAxis, _localDir);

    // Now convert desired lowerDir into upperPivot's local frame for elbow/knee quaternion
    _tmpQuat.copy(_parentWorldQuat).multiply(upperPivot.quaternion).invert();
    _localLowerDir.copy(_lowerDir).applyQuaternion(_tmpQuat).normalize();
    lowerPivot.quaternion.setFromUnitVectors(_downAxis, _localLowerDir);

    // Unused helper kept clean for leg reference symmetry
    _hipVesselPos.copy(_shoulderVesselPos);
  }

  public dispose(): void {
    const mats = new Set<THREE.Material>();
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => mats.add(m));
        } else {
          mats.add(obj.material);
        }
      }
    });
    mats.forEach((m) => m.dispose());
  }
}
