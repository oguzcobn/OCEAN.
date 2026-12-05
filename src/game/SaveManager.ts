import { CURRENT_SAVE_SCHEMA_VERSION, GameMode, SaveGame } from './types';

const STORAGE_KEY = 'ocean.save.v1';

function randomWorldSeed(): number {
  return Math.floor(Math.random() * 0xffffffff);
}

/**
 * localStorage tabanlı, sürümlü tek-slot kayıt yöneticisi (Adım 1 iskeleti).
 * Gelecekte çoklu slot gerekirse STORAGE_KEY bir dizine, bu sınıf bir slot id
 * parametresine genişletilebilir; şema sürümü migrate() üzerinden göçürülür.
 */
export class SaveManager {
  static hasSave(): boolean {
    return SaveManager.load() !== null;
  }

  static load(): SaveGame | null {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return SaveManager.migrate(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  static save(data: SaveGame): SaveGame {
    const next: SaveGame = { ...data, updatedAt: Date.now() };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // localStorage yok/doluysa (gizli sekme, kota) sessizce yoksay — oyun bellekte devam eder.
    }
    return next;
  }

  static createNew(mode: GameMode): SaveGame {
    const now = Date.now();
    const data: SaveGame = {
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
      worldSeed: randomWorldSeed(),
      mode,
      createdAt: now,
      updatedAt: now,
      ...(mode === 'career' ? { career: { level: 1, xp: 0 } } : {}),
    };
    return SaveManager.save(data);
  }

  static clear(): void {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // yoksay
    }
  }

  /** Eski şema sürümlerini CURRENT_SAVE_SCHEMA_VERSION'a göçürür. Tanınmayan veri null döner. */
  private static migrate(raw: unknown): SaveGame | null {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    if (obj.schemaVersion === 1) {
      return obj as unknown as SaveGame;
    }
    return null;
  }
}
