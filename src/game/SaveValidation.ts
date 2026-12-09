import { validateEconomy } from './CareerEconomy';
import { validateMarineLog } from './MarineActivities';
import type { Journal, SaveGame } from './types';
import { validateExpedition } from './ExpeditionMissions';

/** Pure, non-mutating validation. Existing valid v1 and v2 saves keep their data. */
export const SAVE_KEY = 'ocean.save.v1';
const missions: ReadonlySet<string> = new Set(['available', 'survey', 'pickup', 'delivery', 'complete']);
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const integer = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;

export function validateSave(raw: unknown): SaveGame | null {
  if (!record(raw) || (raw.schemaVersion !== 1 && raw.schemaVersion !== 2)) return null;
  if (!integer(raw.worldSeed, 0, 0xffffffff) || (raw.mode !== 'zen' && raw.mode !== 'career')) return null;
  if (!integer(raw.createdAt) || !integer(raw.updatedAt)) return null;
  const career = raw.career;
  if (career !== undefined && (!record(career) || !integer(career.level, 1) || !integer(career.xp))) return null;
  let journal: Journal;
  if (raw.schemaVersion === 1) {
    journal = { discoveries: [], mission: 'available' };
  } else {
    const j = raw.journal;
    if (!record(j) || !Array.isArray(j.discoveries) || !j.discoveries.every(d => typeof d === 'string') ||
        typeof j.mission !== 'string' || !missions.has(j.mission)) return null;
    // Retain unknown extension fields, discovery order and all valid progress.
    journal = { ...j, discoveries: [...j.discoveries], mission: j.mission as Journal['mission'] };
    if (j.economy !== undefined) {
      const e = validateEconomy(j.economy);
      if (!e || raw.mode !== 'career') return null;
      journal.economy = e;
    }
    if (j.marine !== undefined) {
      const marine = validateMarineLog(j.marine);
      if (!marine) return null;
      journal.marine = marine;
    }
    if (j.expedition !== undefined) {
      const progress = validateExpedition(j.expedition);
      if (!progress) return null;
      journal.expedition = progress;
    }
  }
  const next = { ...raw, schemaVersion: 2, journal } as SaveGame;
  if (record(career) && integer(career.level, 1) && integer(career.xp)) {
    next.career = { ...career, level: career.level, xp: career.xp };
  }
  return next;
}
