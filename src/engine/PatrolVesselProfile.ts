import {yachtCellFactor} from './MotorYachtProfile';
/** Fictional 50 m wave-piercing offshore patrol craft. Gameplay parameters, not certified naval engineering design. */
export const PATROL = {
  length: 50,
  beam: 9,
  draft: 2.6,
  mass: 320000,
  inertia: [69000000, 72000000, 3100000] as const,
  thrust: 800000,
  yawTorque: 6200000,
  speedLimit: 15.43,
  dragScale: 15,
  yawScale: 130,
  linearDamping: 0.075,
  angularDamping: 0.72,
  transom: -24.9,
  throttleTau: 1.15,
  rudderTau: 0.65,
  fuelCapacityLiters: 44000,
  cruiseFuelLitersPerHour: 590,
  maintenanceClass: 5,
  chase: { back: 72, side: 21, height: 19, lookAhead: 12, lookY: 4 },
  navigation: { half: 26, radius: 4.85, draft: 3.2 }
} as const;

// Slender hard-chine stern, narrow wave-piercing bow entry and independent section offsets.
export const PATROL_SECTIONS = [
  [-25, 3.65, 1.95],
  [-21, 4.15, 2.25],
  [-15, 4.5, 2.55],
  [-8, 4.5, 2.6],
  [0, 4.42, 2.6],
  [7, 4.12, 2.48],
  [13, 3.4, 2.2],
  [18, 2.3, 1.85],
  [22, 1.15, 1.22],
  [25, 0.08, 0.38]
] as const;

export function patrolHalfBeam(z: number) {
  if (!Number.isFinite(z) || z < -25 || z > 25) return 0;
  for (let i = 1; i < PATROL_SECTIONS.length; i++) {
    const a = PATROL_SECTIONS[i - 1], b = PATROL_SECTIONS[i];
    if (z <= b[0]) return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]);
  }
  return 0;
}

/** Smooth sheer elevation along the 50 m hull: low aft working deck rising via an S-curve to a high wave-piercing forecastle. */
export function patrolDeckY(z: number) {
  if (!Number.isFinite(z)) return 2.75;
  if (z <= -5.5) return 2.68;
  if (z >= 1.5) {
    const t = Math.min(1, (z - 1.5) / 23.5);
    return 4.28 + 0.44 * t * t;
  }
  const u = (z + 5.5) / 7.0;
  const s = u * u * (3 - 2 * u);
  return 2.68 + (4.28 - 2.68) * s;
}

/** Deep wave-piercing forefoot keel sloping cleanly up toward a flat-run high-speed transom. */
export function patrolKeelDepth(z: number) {
  if (!Number.isFinite(z)) return 2.2;
  const clamped = Math.max(-25, Math.min(25, z));
  if (clamped <= -15) {
    const t = (clamped + 25) / 10;
    return 1.35 + (2.05 - 1.35) * t;
  }
  if (clamped <= 10) {
    const t = (clamped + 15) / 25;
    return 2.05 + (2.48 - 2.05) * t;
  }
  if (clamped <= 23.5) {
    const t = (clamped - 10) / 13.5;
    return 2.48 + (2.60 - 2.48) * t;
  }
  // Sharp axe-bow forefoot rounding cleanly into the vertical stem
  const t = (clamped - 23.5) / 1.5;
  return 2.60 - 0.55 * t * t;
}

// High-resolution longitudinal stations for smooth lofted wave-piercing hull geometry.
const HULL_STATIONS_Z = [-25, -21, -15, -8, -5.5, -3.5, -1.5, 0, 1.5, 4.5, 7, 10, 13, 16, 18, 20.5, 22, 23.8, 25] as const;

export function patrolHullGeometry() {
  const positions: number[] = [];
  const indices: number[] = [];
  const ringCount = 11;

  for (const z of HULL_STATIONS_Z) {
    const w = patrolHalfBeam(z);
    const topY = patrolDeckY(z);
    const d = patrolKeelDepth(z);
    const chineY = z < 5 ? 0.14 : 0.14 + 0.18 * Math.min(1, (z - 5) / 20);
    const midSideY = chineY + (topY - chineY) * 0.52;
    const isBow = z > 17;
    const chineW = isBow ? w * 0.78 : w * 0.93;
    const bilgeW = isBow ? w * 0.44 : w * 0.78;
    const lowerW = isBow ? w * 0.18 : w * 0.42;
    const bilgeY = -d * (isBow ? 0.46 : 0.62);
    const lowerY = -d * (isBow ? 0.80 : 0.88);
    const midSideW = w * (isBow ? 0.92 : 0.985);

    const ring: [number, number][] = [
      [-w, topY],
      [-midSideW, midSideY],
      [-chineW, chineY],
      [-bilgeW, bilgeY],
      [-lowerW, lowerY],
      [0, -d],
      [lowerW, lowerY],
      [bilgeW, bilgeY],
      [chineW, chineY],
      [midSideW, midSideY],
      [w, topY]
    ];
    for (const [x, y] of ring) positions.push(x, y, z);
  }

  for (let j = 0; j < HULL_STATIONS_Z.length - 1; j++) {
    for (let k = 0; k < ringCount; k++) {
      const a = j * ringCount + k;
      const b = j * ringCount + (k + 1) % ringCount;
      const c = b + ringCount;
      const d = a + ringCount;
      indices.push(a, b, c, a, c, d);
    }
  }

  // Close stern transom and bow stem cleanly
  const end = (HULL_STATIONS_Z.length - 1) * ringCount;
  for (let k = 1; k < ringCount - 1; k++) {
    indices.push(0, k + 1, k);
    indices.push(end, end + k, end + k + 1);
  }

  // Ensure outward winding by signed enclosed volume
  let vol = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    vol +=
      positions[a] * (positions[b + 1] * positions[c + 2] - positions[b + 2] * positions[c + 1]) +
      positions[a + 1] * (positions[b + 2] * positions[c] - positions[b] * positions[c + 2]) +
      positions[a + 2] * (positions[b] * positions[c + 1] - positions[b + 1] * positions[c]);
  }
  if (vol < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    }
  }
  return { positions, indices };
}

export function patrolCells() {
  const cells: { x: number; y: number; z: number; volume: number; radius: number; dragCoeff: number }[] = [];
  for (const [z, w, weight] of [
    [23, 0.42, 0.5],
    [19, 1.25, 1.2],
    [14, 2.05, 2.0],
    [9, 2.7, 2.8],
    [3, 3.1, 3.5],
    [-3, 3.2, 3.8],
    [-9, 3.2, 4.0],
    [-15, 3.05, 3.8],
    [-20, 2.8, 3.1],
    [-24, 2.5, 2.3]
  ]) {
    for (const sign of [-1, 1]) {
      cells.push({ x: w * sign, y: -0.75, z, volume: weight, radius: 1.5, dragCoeff: 0.34 });
    }
  }
  const scale = PATROL.mass / (1025 * cells.reduce((a, c) => a + c.volume * yachtCellFactor(-c.y - 0.09, c.radius), 0));
  for (const c of cells) c.volume *= scale;
  return cells;
}

export const PATROL_COM = [
  0,
  -0.85,
  patrolCells().reduce((a, c) => a + c.volume * c.z, 0) / patrolCells().reduce((a, c) => a + c.volume, 0)
] as const;
