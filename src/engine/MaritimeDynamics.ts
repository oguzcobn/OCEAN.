import { damenRecord } from './DamenFleet';
import type { VesselId } from './types';

/** Tunable gameplay response constants, not measured vessel hydrodynamic coefficients. */
export const HELM_RESPONSE = {
  zodiac: { throttleTau: 0.16, rudderTau: 0.12 },
  mahogany_launch: { throttleTau: 0.32, rudderTau: 0.22 },
  cargo_ship: { throttleTau: 0.85, rudderTau: 0.55 },
  sloop: { throttleTau: 0.65, rudderTau: 0.45 },
  fishing_vessel: { throttleTau: .78, rudderTau: .48 },
  container_feeder: { throttleTau: 3.4, rudderTau: 1.9 },
  patrol_vessel: { throttleTau: 1.15, rudderTau: .65 },
  ...damenRecord(d=>({throttleTau:d.throttleTau,rudderTau:d.rudderTau})),
  mega_yacht: { throttleTau: 1.8, rudderTau: 1.1 },
  superyacht: { throttleTau: 1.0, rudderTau: .62 },
  tugboat: { throttleTau: .66, rudderTau: .40 },
  motor_yacht: { throttleTau: 0.48, rudderTau: 0.34 },
} as const satisfies Record<VesselId, { throttleTau: number; rudderTau: number }>;

export function finiteClamp(value: number, min: number, max: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

/** Preserve the original 60 Hz coefficient while making it elapsed-time dependent. */
export function referenceRetention(retention: number, dt: number): number {
  return Math.pow(finiteClamp(retention, 0, 1, 1), 60 * finiteClamp(dt, 0, 0.05));
}
export function referenceAlpha(alpha: number, dt: number): number {
  return 1 - referenceRetention(1 - finiteClamp(alpha, 0, 1), dt);
}
export function physicsFrameDt(dt: number): number {
  return finiteClamp(dt, 0, 0.05);
}
export function response(current: number, target: number, tau: number, dt: number): number {
  return current + (target - current) * -Math.expm1(-physicsFrameDt(dt) / Math.max(0.001, tau));
}

/** Signed, bounded steering authority. Zero flow and zero propulsion give zero yaw command.
 * The old full-flow gain is retained. Around zero speed use a continuous signed blend;
 * prop wash uses commanded thrust direction only as a simplified gameplay approximation.
 */
export function signedRudderAuthority(speed: number, throttle: number, cargo: boolean): number {
  const v = finiteClamp(speed, -30, 30);
  const t = finiteClamp(throttle, -0.5, 1);
  const flow = Math.min(1, Math.abs(v) / (cargo ? 2.6 : 3.4));
  const wash = Math.abs(t) * (cargo ? 0.52 : 0.62);
  const authority = Math.max(flow, wash);
  const blend = Math.min(1, Math.abs(v) / 0.35);
  const direction = blend * Math.sign(v) + (1 - blend) * finiteClamp(t / 0.05, -1, 1);
  return (0.28 * Math.min(1, authority / 0.25) + authority * 0.88) * direction;
}

export class HelmActuators {
  throttle = 0;
  rudder = 0;
  reset(): void { this.throttle = 0; this.rudder = 0; }
  advance(id: VesselId, targetThrottle: number, targetRudder: number, dt: number, brake: boolean): void {
    const p = HELM_RESPONSE[id];
    this.throttle = brake ? 0 : response(this.throttle, finiteClamp(targetThrottle, -0.5, 1), p.throttleTau, dt);
    this.rudder = brake ? 0 : response(this.rudder, finiteClamp(targetRudder, -1, 1), p.rudderTau, dt);
  }
}
/** Re-exported for the extracted-integrator QA harness, which injects MaritimeDynamics exports by name. */
export { damenProfile } from './DamenFleet';
