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

export type SaveGame = SaveGameV1;

export const CURRENT_SAVE_SCHEMA_VERSION = 1 as const;
