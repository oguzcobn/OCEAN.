import * as THREE from 'three';
import { TransomWakeState, WakePoint } from './types';
import { MAX_WAKE_POINTS } from './WaterMaterial';

/**
 * Procedural Kelvin Wake & Transom Aeration Trail Simulation for the Zodiac RIB.
 *
 * Tracks a dense, smoothly decaying trail of wake nodes emitted directly at the
 * outboard transom alongside a live continuous transom anchor. Both Kelvin V-wave
 * amplitude, cusp sharpness, dissipation rate, and whitewater foam aeration are
 * modulated continuously by boat speed, propeller throttle, and live wave height.
 */
export class WakeSimulation {
  private points: WakePoint[] = [];
  private emitAccumulator = 0;
  private lastEmitPos = new THREE.Vector2(99999, 99999);

  private transomState: TransomWakeState = {
    active: false,
    x: 0,
    z: 0,
    dirX: 0,
    dirZ: 1,
    speed: 0,
    throttle: 0,
    waveHeight: 0.58,
  };

  public update(
    dt: number,
    vesselActive: boolean,
    transomPos: THREE.Vector3,
    vesselForward: THREE.Vector3,
    vesselSpeed: number,
    localWaveHeight: number,
    significantWaveHeight: number,
    throttle: number
  ): void {
    const clampedDt = Math.min(0.05, Math.max(0, dt));

    // Combined live sea-state wave height factor (blends significant wave height Hs with local crest height)
    const effectiveWaveH = THREE.MathUtils.clamp(
      significantWaveHeight * 0.72 + Math.max(0, localWaveHeight) * 0.65,
      0.08,
      5.5
    );

    // Higher sea states disperse coherent wake trails slightly faster via ambient wave turbulence
    const waveTurbulenceAgeRate = 1.0 + THREE.MathUtils.clamp(effectiveWaveH * 0.14, 0, 0.55);
    const maxWakeLifetime = 15.5;

    for (let i = this.points.length - 1; i >= 0; i--) {
      this.points[i].age += clampedDt * waveTurbulenceAgeRate;
      if (this.points[i].age > maxWakeLifetime) {
        this.points.splice(i, 1);
      }
    }

    const fwdX = vesselForward.x;
    const fwdZ = vesselForward.z;
    const fwdLen = Math.hypot(fwdX, fwdZ);
    const nx = fwdLen > 1e-4 ? fwdX / fwdLen : 0;
    const nz = fwdLen > 1e-4 ? fwdZ / fwdLen : 1;

    const absThrottle = Math.abs(throttle);
    const effectiveEnergySpeed = Math.max(vesselSpeed, absThrottle * 1.9);
    const wakeEngaged = vesselActive && (vesselSpeed > 0.18 || absThrottle > 0.08);

    // Keep continuous near-transom anchor synchronized every frame (zero visual gap behind outboard)
    this.transomState.active = wakeEngaged;
    this.transomState.x = transomPos.x;
    this.transomState.z = transomPos.z;
    this.transomState.dirX = nx;
    this.transomState.dirZ = nz;
    this.transomState.speed = vesselSpeed;
    this.transomState.throttle = absThrottle;
    this.transomState.waveHeight = effectiveWaveH;

    if (!wakeEngaged) return;

    this.emitAccumulator += clampedDt;
    const distMoved = Math.hypot(
      transomPos.x - this.lastEmitPos.x,
      transomPos.z - this.lastEmitPos.y
    );

    // Tighter spatial node spacing ensures curved Kelvin arms & prop wash stay seamless through turns
    const targetSpacing = THREE.MathUtils.clamp(0.65 + vesselSpeed * 0.11, 0.65, 1.65);
    const maxTimeStep = vesselSpeed > 1.2 ? 0.14 : 0.28;

    if (distMoved >= targetSpacing || this.emitAccumulator >= maxTimeStep) {
      this.emitAccumulator = 0;
      this.lastEmitPos.set(transomPos.x, transomPos.z);

      // Speed-driven intensity (gentle ripples at slow idle -> strong Kelvin V-wake while planing)
      const speedFactor = THREE.MathUtils.clamp(effectiveEnergySpeed / 7.2, 0.12, 1.45);
      // Slight wave-height boost when cutting through larger crests
      const crestBoost = 1.0 + THREE.MathUtils.clamp(Math.max(0, localWaveHeight) * 0.22, 0, 0.38);
      const intensity = THREE.MathUtils.clamp(speedFactor * crestBoost, 0.12, 1.6);

      this.points.unshift({
        x: transomPos.x,
        z: transomPos.z,
        dirX: nx,
        dirZ: nz,
        age: 0.04,
        intensity,
        speed: Math.max(0.45, vesselSpeed),
        waveHeight: effectiveWaveH,
      });

      if (this.points.length > MAX_WAKE_POINTS) {
        this.points.length = MAX_WAKE_POINTS;
      }
    }
  }

  public getWakePoints(): WakePoint[] {
    return this.points;
  }

  public getTransomState(): TransomWakeState {
    return this.transomState;
  }

  public clear(): void {
    this.points.length = 0;
    this.lastEmitPos.set(99999, 99999);
    this.transomState.active = false;
  }
}
