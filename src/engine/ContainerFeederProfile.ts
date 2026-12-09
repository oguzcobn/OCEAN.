import {yachtCellFactor} from './MotorYachtProfile';

/** Fictional 150 m container feeder; calibrated gameplay parameters, not naval certification. */
export const FEEDER = {
  length: 150,
  beam: 24,
  draft: 8,
  mass: 16500000,
  inertia: [3.2e10, 3.3e10, 1.0e9] as const,
  thrust: 8900000,
  yawTorque: 440000000,
  speedLimit: 10.29,
  dragScale: 180,
  yawScale: 1600,
  linearDamping: 0.035,
  angularDamping: 0.35,
  transom: -74.9,
  throttleTau: 3.4,
  rudderTau: 1.9,
  fuelCapacityLiters: 650000,
  cruiseFuelLitersPerHour: 1500,
  containerCapacityTEU: 950,
  maintenanceClass: 9,
  chase: {back: 220, side: 62, height: 52, lookAhead: 25, lookY: 13},
  navigation: {half: 76.5, radius: 12.65, draft: 9.1},
} as const;

// Full-bodied merchant stern, parallel midbody, fine forward entry and flared forecastle bow.
export const FEEDER_SECTIONS = [
  [-75, 8, 5],
  [-69, 9.9, 6.5],
  [-60, 11.5, 7.6],
  [-48, 12, 8],
  [-32, 12, 8],
  [-16, 12, 8],
  [0, 12, 8],
  [16, 12, 8],
  [32, 11.8, 7.9],
  [45, 10.8, 7.4],
  [55, 8.5, 6.2],
  [63, 5.7, 4.5],
  [70, 2.7, 2.6],
  [75, 0.14, 0.30],
] as const;

export function feederHalfBeam(z: number) {
  if (!Number.isFinite(z) || z < -75 || z > 75) return 0;
  for (let i = 1; i < FEEDER_SECTIONS.length; i++) {
    const a = FEEDER_SECTIONS[i - 1], b = FEEDER_SECTIONS[i];
    if (z <= b[0]) return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]);
  }
  return 0;
}

export function feederDeckSheer(z: number) {
  if (z > 52) return 6.5 + 1.85 * Math.pow((z - 52) / 23, 1.35);
  if (z < -64) return 6.5 + 0.42 * ((-64 - z) / 11);
  return 6.5;
}

export function feederHullGeometry() {
  const positions: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  const n = 11;

  for (const [z, w, d] of FEEDER_SECTIONS) {
    const sheer = feederDeckSheer(z);
    const flare = z > 48 ? Math.max(0.86, 0.99 - 0.13 * ((z - 48) / 27)) : 0.99;
    const midFlare = (1 + flare) * 0.5;
    const bilgeW = Math.min(flare, 0.96);
    const pts: [number, number][] = [
      [-w, sheer],
      [-w * midFlare, 0.85],
      [-w * flare, 0.02],
      [-w * bilgeW, -d * 0.62],
      [-w * 0.84, -d * 0.93],
      [0, -d],
      [w * 0.84, -d * 0.93],
      [w * bilgeW, -d * 0.62],
      [w * flare, 0.02],
      [w * midFlare, 0.85],
      [w, sheer],
    ];
    const u = (z + 75) / 150;
    for (let k = 0; k < n; k++) {
      const [x, y] = pts[k];
      positions.push(x, y, z);
      uvs.push(u * 12, k / (n - 1));
    }
  }

  for (let j = 0; j < FEEDER_SECTIONS.length - 1; j++) {
    for (let k = 0; k < n; k++) {
      const a = j * n + k;
      const b = j * n + ((k + 1) % n);
      const c = b + n;
      const d = a + n;
      indices.push(a, b, c, a, c, d);
    }
  }
  const end = (FEEDER_SECTIONS.length - 1) * n;
  for (let k = 1; k < n - 1; k++) {
    indices.push(0, k + 1, k, end, end + k, end + k + 1);
  }

  // Ensure outward winding by signed enclosed volume.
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
  return {positions, indices, uvs};
}

export function feederCells() {
  const cells: {x: number; y: number; z: number; volume: number; radius: number; dragCoeff: number}[] = [];
  for (const [z, w, weight] of [
    [71, 1.1, 0.5],
    [65, 3, 1.2],
    [58, 5, 2.4],
    [49, 7.2, 4],
    [39, 8.5, 5.5],
    [29, 8.9, 6],
    [19, 9, 6],
    [9, 9, 6],
    [-1, 9, 6],
    [-11, 9, 6],
    [-21, 9, 6],
    [-31, 9, 6],
    [-41, 9, 6],
    [-51, 8.8, 5.7],
    [-61, 8, 4.5],
    [-71, 6, 3],
  ]) {
    for (const sign of [-1, 1]) {
      cells.push({x: w * sign, y: -2.1, z, volume: weight, radius: 4.5, dragCoeff: 0.38});
    }
  }
  const scale = FEEDER.mass / (1025 * cells.reduce((a, c) => a + c.volume * yachtCellFactor(-c.y - 0.09, c.radius), 0));
  for (const c of cells) c.volume *= scale;
  return cells;
}

export const FEEDER_COM = [
  0,
  -2.7,
  feederCells().reduce((a, c) => a + c.volume * c.z, 0) / feederCells().reduce((a, c) => a + c.volume, 0),
] as const;
