import { newEconomy } from './CareerEconomy';
import { CURRENT_SAVE_SCHEMA_VERSION, newJournal } from './types';
import type { GameMode, SaveGame } from './types';
import { SAVE_KEY, validateSave } from './SaveValidation';

function randomWorldSeed(): number {
  return Math.floor(Math.random() * 0xffffffff);
}

/** Original storage key and public API retained. Reads never rewrite storage. */
export class SaveManager {
  static hasSave(): boolean { return SaveManager.load() !== null; }
  static load(): SaveGame | null {
    try {
      const raw = window.localStorage.getItem(SAVE_KEY);
      return raw ? validateSave(JSON.parse(raw)) : null;
    } catch { return null; }
  }
  static loadMode(mode: GameMode): SaveGame | null {
    const latest = SaveManager.load();
    if (latest?.mode === mode) return latest;
    try { const raw = window.localStorage.getItem(`${SAVE_KEY}.${mode}`); const save = raw ? validateSave(JSON.parse(raw)) : null; return save?.mode === mode ? save : null; } catch { return null; }
  }
  static save(data: SaveGame): SaveGame {
    const next: SaveGame = { ...data, updatedAt: Date.now() };
    // Never replace an existing valid save with malformed input. Preserve the
    // original in-memory fallback when browser storage is blocked or full.
    if (!validateSave(next)) return next;
    try { window.localStorage.setItem(SAVE_KEY, JSON.stringify(next)); window.localStorage.setItem(`${SAVE_KEY}.${next.mode}`, JSON.stringify(next)); } catch { /* memory fallback */ }
    return next;
  }
  static createNew(mode: GameMode): SaveGame {
    const now = Date.now();
    return SaveManager.save({
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION, worldSeed: randomWorldSeed(),
      journal: { ...newJournal(), ...(mode === 'career' ? { economy: newEconomy() } : {}) }, mode, createdAt: now, updatedAt: now,
      ...(mode === 'career' ? { career: { level: 1, xp: 0 } } : {}),
    });
  }
  static clear(): void {
    try { window.localStorage.removeItem(SAVE_KEY); window.localStorage.removeItem(`${SAVE_KEY}.career`); window.localStorage.removeItem(`${SAVE_KEY}.zen`); } catch { /* storage unavailable */ }
  }
}
