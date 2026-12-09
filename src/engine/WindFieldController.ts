import { DAMEN_BY_ID, damenRecord, isDamenId } from './DamenFleet';
import * as THREE from 'three';
import { SAILING_YACHT, sloopDriveFactor } from './SailingYachtProfile';
import {
  PointOfSail,
  SailAerodynamicsState,
  SeaStateParameters,
  VesselId,
  WindFieldConfig,
  WindSample,
} from './types';

/** Standard sea-level marine air density (kg/m^3) */
export const AIR_DENSITY = 1.225;

/** Reference anemometer altitude (meters above mean sea level) */
const REF_ALTITUDE_M = 10.0;

/** Open-ocean aerodynamic roughness length z0 (meters) */
const MARINE_ROUGHNESS_Z0 = 0.002;
const INV_LOG_REF_SHEAR = 1.0 / Math.log(REF_ALTITUDE_M / MARINE_ROUGHNESS_Z0);

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const MS_TO_KNOTS = 1.943844;

export interface HullWindageProfile {
  /** Frontal projected windage area above waterline (m^2) */
  frontalArea: number;
  /** Broadside projected windage area above waterline (m^2) */
  lateralArea: number;
  /** Frontal aerodynamic drag coefficient */
  cdFront: number;
  /** Broadside aerodynamic drag coefficient */
  cdSide: number;
  /** Center of Effort height above local origin (m) for windage heeling torque */
  ceHeight: number;
  /** Longitudinal offset of hull windage CE relative to local origin (m; + bow, - stern) */
  ceLongitudinal: number;
}

export interface SloopRigSpec {
  /** Combined mainsail + jib area (m^2) */
  sailArea: number;
  /** Sail Center of Effort height above local origin (m) */
  ceHeight: number;
  /** Longitudinal offset of Sail CE relative to hull CoM/CLR (m; slightly aft creates realistic weather helm) */
  ceLongitudinal: number;
  /** Maximum safety cap on aerodynamic sail force (Newtons) to preserve numerical stability in storm gusts */
  maxSailForceN: number;
}

const HULL_WINDAGE_PROFILES: Record<VesselId | 'sloop', HullWindageProfile> = {
  zodiac: {
    frontalArea: 1.55,
    lateralArea: 3.4,
    cdFront: 0.72,
    cdSide: 1.12,
    ceHeight: 0.68,
    ceLongitudinal: 0.14,
  },
  mahogany_launch: {
    frontalArea: 2.35,
    lateralArea: 5.8,
    cdFront: 0.64,
    cdSide: 1.18,
    ceHeight: 0.94,
    ceLongitudinal: 0.18,
  },
  cargo_ship: {
    frontalArea: 68.0,
    lateralArea: 215.0,
    cdFront: 0.88,
    cdSide: 1.18,
    ceHeight: 5.4,
    ceLongitudinal: -1.8,
  },
  container_feeder: { frontalArea: 440, lateralArea: 1850, cdFront: .83, cdSide: 1.1, ceHeight: 15, ceLongitudinal: -4 },
  patrol_vessel: { frontalArea: 69, lateralArea: 220, cdFront: .75, cdSide: 1.05, ceHeight: 5.1, ceLongitudinal: 1.6 },
  ...damenRecord(({spec:d})=>({frontalArea:d.beam*(d.freeboard+d.tiers.reduce((a,t)=>a+t.h,0))*.7,lateralArea:d.length*(d.freeboard+3)*.8,cdFront:.8,cdSide:1.05,ceHeight:d.freeboard+2,ceLongitudinal:0})),
  mega_yacht: { frontalArea: 190, lateralArea: 810, cdFront: .83, cdSide: 1.12, ceHeight: 10.2, ceLongitudinal: -1.2 },
  superyacht: { frontalArea: 48, lateralArea: 170, cdFront: .78, cdSide: 1.10, ceHeight: 4.8, ceLongitudinal: -.2 },
  tugboat: { frontalArea: 77, lateralArea: 135, cdFront: .83, cdSide: 1.15, ceHeight: 4.1, ceLongitudinal: .3 },
  fishing_vessel: { frontalArea: 19, lateralArea: 55, cdFront: .82, cdSide: 1.18, ceHeight: 2.2, ceLongitudinal: 1.5 },
  motor_yacht: { frontalArea: 9.5, lateralArea: 24, cdFront: .76, cdSide: 1.15, ceHeight: 1.65, ceLongitudinal: -.35 },
  sloop: {
    frontalArea: 2.8,
    lateralArea: 7.4,
    cdFront: 0.58,
    cdSide: 1.15,
    ceHeight: 1.12,
    ceLongitudinal: 0.1,
  },
};

export const DEFAULT_SLOOP_RIG: SloopRigSpec = {
  sailArea: 22.0,
  ceHeight: 3.45,
  ceLongitudinal: -0.26,
  maxSailForceN: 6800,
};

// Module-level scratch objects (zero per-frame GC allocations)
const _fwd = new THREE.Vector3();
const _port = new THREE.Vector3();
const _up = new THREE.Vector3();
const _appWind = new THREE.Vector3();
const _ceLocal = new THREE.Vector3();
const _leverArm = new THREE.Vector3();
const _tmpForce = new THREE.Vector3();
const _tmpTorque = new THREE.Vector3();
const _windSample: WindSample = {
  velocity: new THREE.Vector3(),
  speed: 0,
  directionDeg: 0,
  gustFactor: 1,
};

export function createDefaultSailAeroState(): SailAerodynamicsState {
  return {
    apparentWindSpeed: 0,
    apparentWindKnots: 0,
    apparentWindAngleDeg: 0,
    trueWindSpeed: 0,
    trueWindDirectionDeg: 0,
    boomAngleDeg: 0,
    optimalBoomAngleDeg: 0,
    angleOfAttackDeg: 0,
    liftCoeff: 0,
    dragCoeff: 0,
    drivingForceN: 0,
    leewayForceN: 0,
    heelingMomentNm: 0,
    weatherHelmTorqueNm: 0,
    hullWindDragN: 0,
    luffingIntensity: 0,
    sailEfficiency: 0,
    pointOfSail: 'beam_reach',
    sailPhysicsActive: false,
  };
}

export function classifyPointOfSail(absAwaDeg: number): PointOfSail {
  if (absAwaDeg < 28) return 'in_irons';
  if (absAwaDeg < 54) return 'close_hauled';
  if (absAwaDeg < 78) return 'close_reach';
  if (absAwaDeg < 108) return 'beam_reach';
  if (absAwaDeg < 152) return 'broad_reach';
  return 'running';
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * Spatiotemporal Maritime Wind Field & Interactive Sloop Sail Aerodynamics Controller.
 *
 * Responsibilities:
 * 1. Drives surface wave crest orientation by coupling wind speed & direction to SeaStateParameters
 *    (and aligning primary swell direction when `alignWaveCrests` is enabled).
 * 2. Evaluates realistic marine boundary-layer wind vectors with logarithmic altitude shear,
 *    downwind-advected gust waves, and turbulent wind shifts.
 * 3. Computes anisotropic hull aerodynamic windage drag, leeway drift, and heeling roll torque
 *    for all active vessels.
 * 4. Computes full interactive sloop sail aerodynamics (apparent wind, sheet-constrained boom angle,
 *    cambered airfoil C_L / C_D polar curves, stall & luffing flutter, driving thrust, leeway,
 *    heeling torque, and weather-helm yaw moment) ready for the upcoming sloop sailboat.
 */
export class WindFieldController {
  private config: WindFieldConfig;
  private latestSailState: SailAerodynamicsState = createDefaultSailAeroState();

  constructor(initialSeaState: SeaStateParameters) {
    this.config = {
      speed: initialSeaState.windSpeed,
      directionDeg: normalizeDeg(initialSeaState.windDirection),
      gustIntensity: 0.32,
      turbulence: 0.24,
      alignWaveCrests: true,
      sailPhysicsEnabled: false,
      sailSheetTrim: 0.42,
      autoTrimSail: false,
      sloopSailArea: DEFAULT_SLOOP_RIG.sailArea,
    };
  }

  public getConfig(): WindFieldConfig {
    return { ...this.config };
  }

  public getLatestSailState(): SailAerodynamicsState {
    return { ...this.latestSailState };
  }

  /**
   * Synchronizes Wind Field base speed/direction from a sea-state change (e.g. preset selection)
   * without overwriting user's gustiness, turbulence, or sail trim settings.
   */
  public syncFromSeaState(seaState: SeaStateParameters): void {
    this.config.speed = THREE.MathUtils.clamp(seaState.windSpeed, 0.2, 36);
    this.config.directionDeg = normalizeDeg(seaState.windDirection);
  }

  /**
   * Updates Wind Field parameters and returns a partial SeaStateParameters patch so the
   * JONSWAP wave spectrum, surface wave crests, foam, debris, and weather immediately respond.
   */
  public updateConfig(
    patch: Partial<WindFieldConfig>
  ): Partial<SeaStateParameters> | null {
    const prevSpeed = this.config.speed;
    const prevDir = this.config.directionDeg;
    const prevAlign = this.config.alignWaveCrests;

    if (typeof patch.speed === 'number' && Number.isFinite(patch.speed)) {
      this.config.speed = THREE.MathUtils.clamp(patch.speed, 0.2, 36);
    }
    if (typeof patch.directionDeg === 'number' && Number.isFinite(patch.directionDeg)) {
      this.config.directionDeg = normalizeDeg(patch.directionDeg);
    }
    if (typeof patch.gustIntensity === 'number' && Number.isFinite(patch.gustIntensity)) {
      this.config.gustIntensity = THREE.MathUtils.clamp(patch.gustIntensity, 0, 1);
    }
    if (typeof patch.turbulence === 'number' && Number.isFinite(patch.turbulence)) {
      this.config.turbulence = THREE.MathUtils.clamp(patch.turbulence, 0, 1);
    }
    if (typeof patch.alignWaveCrests === 'boolean') {
      this.config.alignWaveCrests = patch.alignWaveCrests;
    }
    if (typeof patch.sloopSailsDeployed === 'boolean') this.config.sloopSailsDeployed = patch.sloopSailsDeployed;
    if (typeof patch.sailPhysicsEnabled === 'boolean') {
      this.config.sailPhysicsEnabled = patch.sailPhysicsEnabled;
    }
    if (typeof patch.sailSheetTrim === 'number' && Number.isFinite(patch.sailSheetTrim)) {
      this.config.sailSheetTrim = THREE.MathUtils.clamp(patch.sailSheetTrim, 0, 1);
    }
    if (typeof patch.autoTrimSail === 'boolean') {
      this.config.autoTrimSail = patch.autoTrimSail;
    }
    if (typeof patch.sloopSailArea === 'number' && Number.isFinite(patch.sloopSailArea)) {
      this.config.sloopSailArea = THREE.MathUtils.clamp(patch.sloopSailArea, 8, 48);
    }

    const speedChanged = Math.abs(this.config.speed - prevSpeed) > 1e-4;
    const dirChanged = Math.abs(this.config.directionDeg - prevDir) > 1e-4;
    const alignEnabledNow = this.config.alignWaveCrests && !prevAlign;

    if (!speedChanged && !dirChanged && !alignEnabledNow) {
      return null;
    }

    const seaPatch: Partial<SeaStateParameters> = {
      windSpeed: this.config.speed,
      windDirection: this.config.directionDeg,
    };

    // When wave crest alignment is active, orient primary swell with the wind field so
    // surface wave crests align cleanly perpendicular to the wind propagation vector.
    if (this.config.alignWaveCrests) {
      seaPatch.swellDirection = this.config.directionDeg;
    }

    return seaPatch;
  }

  /**
   * Returns unit horizontal vector of the base wind propagation direction (wave travel direction).
   * Surface wave crests run perpendicular to this vector.
   */
  public getWavePropagationDirection(out: THREE.Vector2): THREE.Vector2 {
    const rad = this.config.directionDeg * DEG2RAD;
    return out.set(Math.cos(rad), Math.sin(rad));
  }

  /**
   * Returns unit horizontal vector along surface wave crest ridges (90° perpendicular to wind).
   */
  public getWaveCrestAxis(out: THREE.Vector2): THREE.Vector2 {
    const rad = this.config.directionDeg * DEG2RAD;
    return out.set(-Math.sin(rad), Math.cos(rad));
  }

  /**
   * Samples the instantaneous true wind vector at world position (x, y, z) and simulation time.
   * Incorporates logarithmic marine boundary-layer altitude shear, downwind-advected gusts,
   * and turbulent directional shifts.
   */
  public sampleWindAt(
    x: number,
    y: number,
    z: number,
    simTime: number,
    out: WindSample = _windSample
  ): WindSample {
    const baseSpeed = this.config.speed;
    const baseRad = this.config.directionDeg * DEG2RAD;
    const baseDirX = Math.cos(baseRad);
    const baseDirZ = Math.sin(baseRad);

    // 1. Logarithmic marine boundary-layer altitude shear (stronger wind aloft at masthead)
    const altitude = Math.max(0.35, y);
    const shearFactor = THREE.MathUtils.clamp(
      Math.log(altitude / MARINE_ROUGHNESS_Z0) * INV_LOG_REF_SHEAR,
      0.55,
      1.25
    );

    // 2. Spatiotemporal downwind-advected gust field
    const downwindCoord = x * baseDirX + z * baseDirZ;
    const crosswindCoord = -x * baseDirZ + z * baseDirX;
    const advSpeed = Math.max(1.5, baseSpeed * 0.65);

    const g1 = Math.sin(downwindCoord * 0.022 - simTime * (0.28 + advSpeed * 0.045));
    const g2 = Math.sin(
      downwindCoord * 0.056 + crosswindCoord * 0.031 - simTime * (0.64 + advSpeed * 0.072) + 1.37
    );
    const g3 = Math.cos(crosswindCoord * 0.043 - simTime * 0.34 + 2.41);

    const gustFactor = Math.max(
      0.28,
      1.0 + this.config.gustIntensity * (0.24 * g1 + 0.14 * g2 + 0.07 * g3)
    );

    // 3. Turbulent directional wind shift (±12° max at turbulence = 1)
    const dirShiftRad =
      this.config.turbulence *
      (0.14 * Math.sin(downwindCoord * 0.017 - simTime * 0.29 + 0.85) + 0.07 * g3);

    const effRad = baseRad + dirShiftRad;
    const effSpeed = baseSpeed * shearFactor * gustFactor;

    out.velocity.set(Math.cos(effRad) * effSpeed, 0, Math.sin(effRad) * effSpeed);
    out.speed = effSpeed;
    out.directionDeg = normalizeDeg(effRad * RAD2DEG);
    out.gustFactor = gustFactor;
    return out;
  }

  /**
   * Computes hull aerodynamic windage drag & wind-induced heeling torque for any floating vessel,
   * and evaluates (and optionally applies) full interactive sloop sail aerodynamics.
   *
   * Accumulates directly into `outForce` and `outTorque` (world space, zero allocations).
   */
  public applyAerodynamicsToVessel(
    vesselId: VesselId | 'sloop',
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
    linearVelocity: THREE.Vector3,
    centerOfMassOffset: THREE.Vector3,
    simTime: number,
    outForce: THREE.Vector3,
    outTorque: THREE.Vector3,
    customRig?: SloopRigSpec
  ): SailAerodynamicsState {
    // Vessel horizontal local frame:
    //   _fwd  = local +Z (Bow)
    //   _port = local +X (Port / Left in Three.js right-handed coordinates)
    //   _up   = local +Y (Deck up)
    _fwd.set(0, 0, 1).applyQuaternion(quaternion);
    _fwd.y = 0;
    if (_fwd.lengthSq() > 1e-5) _fwd.normalize();
    else _fwd.set(0, 0, 1);

    _port.set(1, 0, 0).applyQuaternion(quaternion);
    _port.y = 0;
    if (_port.lengthSq() > 1e-5) _port.normalize();
    else _port.set(1, 0, 0);

    _up.set(0, 1, 0).applyQuaternion(quaternion);

    // -------------------------------------------------------------------------
    // 1. Hull Windage Aerodynamic Drag & Heeling Torque (active on ALL vessels)
    // -------------------------------------------------------------------------
    const profile = HULL_WINDAGE_PROFILES[vesselId] ?? HULL_WINDAGE_PROFILES.zodiac;
    const deckY = Math.max(0.45, position.y + profile.ceHeight);
    const deckWind = this.sampleWindAt(position.x, deckY, position.z, simTime, _windSample);

    // Apparent wind at deck = TrueWind - VesselVelocity
    _appWind.copy(deckWind.velocity).sub(linearVelocity);
    _appWind.y = 0;

    const appHullFwd = _appWind.dot(_fwd);
    const appHullPort = _appWind.dot(_port);
    const appHullSpeed = Math.hypot(appHullFwd, appHullPort);

    // Quadratic anisotropic windage drag: F = 0.5 * rho_air * Cd * A * |V_app| * V_component
    const hullDragFwd =
      0.5 * AIR_DENSITY * profile.cdFront * profile.frontalArea * appHullSpeed * appHullFwd;
    const hullDragPort =
      0.5 * AIR_DENSITY * profile.cdSide * profile.lateralArea * appHullSpeed * appHullPort;

    _tmpForce
      .set(0, 0, 0)
      .addScaledVector(_fwd, hullDragFwd)
      .addScaledVector(_port, hullDragPort);

    // Clamp hull windage force for storm stability
    const maxHullWindForce =
      isDamenId(vesselId) ? Math.max(2000,DAMEN_BY_ID[vesselId].mass*.09) : vesselId === 'container_feeder' ? 1500000 : vesselId === 'patrol_vessel' ? 90000 : vesselId === 'mega_yacht' ? 220000 : vesselId === 'superyacht' ? 52000 : vesselId === 'tugboat' ? 48000 : vesselId === 'fishing_vessel' ? 22000 : vesselId === 'cargo_ship' ? 62000 : vesselId === 'motor_yacht' ? 9000 : vesselId === 'zodiac' ? 1400 : 2600;
    if (_tmpForce.lengthSq() > maxHullWindForce * maxHullWindForce) {
      _tmpForce.setLength(maxHullWindForce);
    }

    const hullWindDragMag = _tmpForce.length();

    // Apply hull windage at deck Center of Effort above CoM -> creates realistic wind heeling & leeway
    _ceLocal.set(
      -centerOfMassOffset.x,
      profile.ceHeight - centerOfMassOffset.y,
      profile.ceLongitudinal - centerOfMassOffset.z
    );
    _leverArm.copy(_ceLocal).applyQuaternion(quaternion);
    _tmpTorque.crossVectors(_leverArm, _tmpForce);

    // Enhance broadside heeling feel slightly so storm crosswinds visibly heel the vessel
    const hullHeelScalar = 1.35;
    _tmpTorque.addScaledVector(_fwd, _tmpTorque.dot(_fwd) * (hullHeelScalar - 1.0));

    outForce.add(_tmpForce);
    outTorque.add(_tmpTorque);

    // -------------------------------------------------------------------------
    // 2. Interactive Sloop Sail Aerodynamics Solver
    //    Always computed for live telemetry & upcoming sloop rigging; applied to
    //    body forces when vesselId === 'sloop' OR config.sailPhysicsEnabled === true.
    // -------------------------------------------------------------------------
    const rig = customRig ?? (vesselId === 'sloop' ? SAILING_YACHT.rig : DEFAULT_SLOOP_RIG);
    const sailArea = customRig || vesselId === 'sloop' ? rig.sailArea : this.config.sloopSailArea;
    const sailCeY = Math.max(1.5, position.y + rig.ceHeight);
    const sailWind = this.sampleWindAt(position.x, sailCeY, position.z, simTime, _windSample);

    // Apparent wind at sail Center of Effort (stronger aloft via marine boundary-layer shear)
    _appWind.copy(sailWind.velocity).sub(linearVelocity);
    _appWind.y = 0;

    const vAppFwd = _appWind.dot(_fwd); // + when tailwind pushing bow forward
    const vAppPort = _appWind.dot(_port); // + when wind blows from starboard toward port
    const aws = Math.hypot(vAppFwd, vAppPort);

    // Standard nautical Apparent Wind Angle (AWA):
    //   0°   = dead ahead (wind coming from bow)
    //  +90°  = starboard beam reach (wind coming from starboard, pushing toward port)
    //  -90°  = port beam reach (wind coming from port, pushing toward starboard)
    // ±180°  = dead run (wind coming from dead astern)
    const fromFwd = -vAppFwd;
    const fromStbd = vAppPort;
    const awaRad = aws > 0.05 ? Math.atan2(fromStbd, fromFwd) : 0;
    const awaDeg = awaRad * RAD2DEG;
    const absAwaDeg = Math.abs(awaDeg);
    const absAwaRad = absAwaDeg * DEG2RAD;

    // Leeward side sign along local +X (_port):
    //   awaDeg >= 0 (wind from starboard) -> leeward is +1 (port)
    //   awaDeg <  0 (wind from port)      -> leeward is -1 (starboard)
    const leewardSign = awaDeg >= 0 ? 1 : -1;

    // Optimal boom swing angle (deg from centerline) for best forward drive at current AWA
    let optimalBoomDeg: number;
    if (absAwaDeg < 26) {
      optimalBoomDeg = Math.max(6, absAwaDeg * 0.45);
    } else if (absAwaDeg < 130) {
      // Aim for ~20°–26° attached-flow angle of attack on beating & reaching courses
      optimalBoomDeg = THREE.MathUtils.clamp((absAwaDeg - 22) * 0.86, 8, 78);
    } else {
      // Broad reach to dead run: ease boom wide to present full projected area to wind
      optimalBoomDeg = THREE.MathUtils.clamp(68 + ((absAwaDeg - 130) / 50) * 14, 68, 82);
    }

    // Sheet-constrained boom swing angle:
    //   sailSheetTrim = 0 -> tight sheet (8° max swing)
    //   sailSheetTrim = 1 -> fully eased sheet (82° max swing)
    const sheetLimitDeg = 8.0 + this.config.sailSheetTrim * 74.0;
    const targetLimitDeg = this.config.autoTrimSail ? optimalBoomDeg : sheetLimitDeg;

    // The wind swings the boom leeward up to the sheet limit, never windward of the apparent wind line
    const boomMagDeg = Math.min(targetLimitDeg, Math.max(0, absAwaDeg - 1.5));
    const boomAngleDeg = leewardSign * boomMagDeg;

    // Angle of attack between apparent wind flow and sail chord
    const aoaDeg = Math.max(0, absAwaDeg - boomMagDeg);
    const aoaRad = aoaDeg * DEG2RAD;

    // Luffing / sail flutter intensity [0..1] when pointing too high or sheet is over-eased
    const ironsFactor = THREE.MathUtils.clamp((28 - absAwaDeg) / 22, 0, 1);
    const lowAoaLuff = THREE.MathUtils.clamp((10 - aoaDeg) / 9, 0, 1);
    const luffingIntensity = Math.max(ironsFactor, lowAoaLuff);

    // Cambered sloop mainsail + jib aerodynamic polar curves:
    //   - Attached airfoil lift peaks around AoA ≈ 22° (C_L max ≈ 1.48)
    //   - Smooth post-stall blend into separated bluff-body pressure drag up to 90°+
    let cl = 0;
    let cd = 0.08;

    if (aoaDeg > 2) {
      // Attached-flow lift curve with realistic stall roll-off beyond 26°
      const attachedWeight = THREE.MathUtils.clamp(1.0 - (aoaDeg - 24) / 36, 0, 1);
      const attachedCl = 1.52 * Math.sin(Math.min(aoaRad * 2.05, Math.PI * 0.5));
      const postStallCl = 0.92 * Math.sin(2.0 * aoaRad) * (aoaDeg < 88 ? 1 : 0);
      cl = Math.max(0, THREE.MathUtils.lerp(postStallCl, attachedCl, attachedWeight));
      // Luffing sheds lift cleanly
      cl *= 1.0 - luffingIntensity * 0.88;

      // Parasitic + induced + separated-flow pressure drag
      const sinAoa = Math.sin(Math.min(aoaRad, Math.PI * 0.5));
      cd = 0.075 + 0.13 * cl * cl + 1.18 * sinAoa * sinAoa;
    } else {
      // Flagging / luffing cloth flutter drag
      cd = 0.12 + 0.06 * luffingIntensity;
    }

    // Dynamic pressure q = 0.5 * rho_air * AWS^2
    // Heel reduction factor: as a sailboat heels over, projected vertical sail area scales by cos^1.3(heel)
    const cosHeel = THREE.MathUtils.clamp(_up.y, 0.35, 1.0);
    const effectiveSailArea = sailArea * Math.pow(cosHeel, 1.3);
    const dynPressure = 0.5 * AIR_DENSITY * aws * aws;

    const liftForce = dynPressure * effectiveSailArea * cl;
    const dragForce = dynPressure * effectiveSailArea * cd;

    // Decompose Lift & Drag into vessel (forward, leeward) frame:
    //   Drag acts along apparent wind flow:      d = (-cos(absAwa), +sin(absAwa))
    //   Lift acts perpendicular, windward-fwd:   l = (+sin(absAwa), +cos(absAwa))
    const sinAwa = Math.sin(absAwaRad);
    const cosAwa = Math.cos(absAwaRad);

    let drivingForceN = liftForce * sinAwa - dragForce * cosAwa;
    let leewardForceN = liftForce * cosAwa + dragForce * sinAwa;
    if (vesselId === 'sloop' && drivingForceN > 0) drivingForceN *= sloopDriveFactor(awaDeg);

    // Clamp total sail force magnitude for storm safety
    const sailForceMag = Math.hypot(drivingForceN, leewardForceN);
    if (sailForceMag > rig.maxSailForceN) {
      const s = rig.maxSailForceN / sailForceMag;
      drivingForceN *= s;
      leewardForceN *= s;
    }

    const leewayForceN = leewardSign * leewardForceN;

    // World-space sail force & torque around CoM
    _tmpForce
      .set(0, 0, 0)
      .addScaledVector(_fwd, drivingForceN)
      .addScaledVector(_port, leewayForceN);

    _ceLocal.set(
      -centerOfMassOffset.x,
      rig.ceHeight - centerOfMassOffset.y,
      rig.ceLongitudinal - centerOfMassOffset.z
    );
    _leverArm.copy(_ceLocal).applyQuaternion(quaternion);
    _tmpTorque.crossVectors(_leverArm, _tmpForce);

    const heelingMomentNm = _tmpTorque.dot(_fwd);
    const weatherHelmTorqueNm = _tmpTorque.y;

    const sailPhysicsActive = (vesselId === 'fishing_vessel' || vesselId === 'tugboat' || vesselId === 'superyacht' || vesselId === 'mega_yacht' || vesselId === 'patrol_vessel' || vesselId === 'container_feeder' || isDamenId(vesselId)) ? false : vesselId === 'sloop' ? this.config.sloopSailsDeployed !== false : this.config.sailPhysicsEnabled;
    if (sailPhysicsActive) {
      // Scale sail drive/heel gently if previewed on lighter motor hulls (Zodiac/Launch)
      // so the hull heels dramatically yet stays controllable & capsize-safe.
      const hullCouplingScale =
        vesselId === 'sloop'
          ? 1.0
          : (vesselId === 'cargo_ship' || vesselId === 'motor_yacht')
            ? 0.0
            : vesselId === 'mahogany_launch'
              ? 0.58
              : 0.34;
      outForce.addScaledVector(_tmpForce, hullCouplingScale);
      outTorque.addScaledVector(_tmpTorque, hullCouplingScale * 0.72);
    }

    // Sail efficiency metric [0..1] based on achieved forward drive vs theoretical peak at current wind
    const refPeakDrive = Math.max(80, dynPressure * effectiveSailArea * 1.15);
    const sailEfficiency = THREE.MathUtils.clamp(
      (Math.max(0, drivingForceN) / refPeakDrive) * (1.0 - luffingIntensity * 0.7),
      0,
      1
    );

    const state = this.latestSailState;
    state.apparentWindSpeed = aws;
    state.apparentWindKnots = aws * MS_TO_KNOTS;
    state.apparentWindAngleDeg = awaDeg;
    state.trueWindSpeed = deckWind.speed;
    state.trueWindDirectionDeg = deckWind.directionDeg;
    state.boomAngleDeg = boomAngleDeg;
    state.optimalBoomAngleDeg = leewardSign * optimalBoomDeg;
    state.angleOfAttackDeg = aoaDeg;
    state.liftCoeff = cl;
    state.dragCoeff = cd;
    state.drivingForceN = vesselId === 'sloop' && !sailPhysicsActive ? 0 : drivingForceN;
    state.leewayForceN = vesselId === 'sloop' && !sailPhysicsActive ? 0 : leewayForceN;
    state.heelingMomentNm = vesselId === 'sloop' && !sailPhysicsActive ? 0 : heelingMomentNm;
    state.weatherHelmTorqueNm = vesselId === 'sloop' && !sailPhysicsActive ? 0 : weatherHelmTorqueNm;
    state.hullWindDragN = hullWindDragMag;
    state.luffingIntensity = luffingIntensity;
    state.sailEfficiency = vesselId === 'sloop' && !sailPhysicsActive ? 0 : sailEfficiency;
    state.pointOfSail = vesselId === 'sloop' && absAwaDeg <= 30 ? 'in_irons' : classifyPointOfSail(absAwaDeg);
    state.sailPhysicsActive = sailPhysicsActive;

    return state;
  }
}
