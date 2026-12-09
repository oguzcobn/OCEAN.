import type { EconomyState } from './CareerEconomy';
import type { MarineLog } from './MarineActivities';
import type { ExpeditionProgress } from './ExpeditionMissions';

/**
 * OCEAN. — Oyun katmanı tipleri (Adım 1 iskeleti).
 */

export type GameMode = 'zen' | 'career';

/** Ana uygulama ekranı: menü, bir oyun modu, ya da geliştirici/test laboratuvarı. */
export type AppScreen = 'menu' | 'zen' | 'career' | 'laboratory';

export interface CareerProgress {
  level: number;
  xp: number;
}

/** Sürümlü kayıt şeması — v1. Yeni alanlar eklenirse schemaVersion artırılır ve migrate() güncellenir. */
export interface SaveGameV1 {
  schemaVersion: 1;
  /** Dünya üretimi için tek, global deterministik seed. */
  worldSeed: number;
  mode: GameMode;
  createdAt: number;
  updatedAt: number;
  career?: CareerProgress;
}

export interface Journal {
  discoveries: string[];
  /** Optional v2 extension; older saves remain valid without it. */
  expedition?: ExpeditionProgress;
  /** Optional activity log; old saves need no migration. */
  marine?: MarineLog;
  economy?: EconomyState;
  mission: 'available' | 'survey' | 'pickup' | 'delivery' | 'complete';
}
export type SaveGame = Omit<SaveGameV1, 'schemaVersion'> & { schemaVersion: 2; journal: Journal };
export const newJournal = (): Journal => ({ discoveries: [], mission: 'available' });

export const CURRENT_SAVE_SCHEMA_VERSION = 2 as const;
