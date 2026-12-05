import { EngineGameSystem } from '../engine/types';
import { SaveManager } from './SaveManager';
import { AppScreen, GameMode, SaveGame } from './types';

type ScreenListener = (screen: AppScreen) => void;

/**
 * Adım 1 iskeleti: ana ekran durumunu (menü / ZEN / Kaptan Kariyeri / Laboratuvar) ve
 * aktif kayıt oyununu yönetir. `engine.addSystem(gameModeManager)` ile tick döngüsüne
 * bağlanır; `update` şimdilik boştur, sıradaki adımlarda periyodik otomatik kayıt
 * buraya eklenecektir. Okyanus motorunun kendisine (FFT, köpük, buoyancy...) dokunmaz.
 */
export class GameModeManager implements EngineGameSystem {
  private screen: AppScreen = 'menu';
  private activeSave: SaveGame | null;
  private listeners: Set<ScreenListener> = new Set();

  constructor() {
    this.activeSave = SaveManager.load();
  }

  getScreen(): AppScreen {
    return this.screen;
  }

  getActiveSave(): SaveGame | null {
    return this.activeSave;
  }

  hasContinuableSave(): boolean {
    return this.activeSave !== null;
  }

  subscribe(listener: ScreenListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  goToMenu(): void {
    this.setScreen('menu');
  }

  /** "Devam Et" — son kayıtlı oyunu, kaydedildiği modda aynen sürdürür. */
  continueVoyage(): void {
    const save = SaveManager.load();
    if (!save) {
      this.newVoyage('zen');
      return;
    }
    this.activeSave = save;
    this.setScreen(save.mode === 'career' ? 'career' : 'zen');
  }

  /** "Yeni Yolculuk" — belirtilen modda (varsayılan ZEN), taze bir dünya seed'iyle sıfırdan başlar. */
  newVoyage(mode: GameMode = 'zen'): void {
    this.activeSave = SaveManager.createNew(mode);
    this.setScreen(mode === 'career' ? 'career' : 'zen');
  }

  /**
   * "ZEN" / "Kaptan Kariyeri" hızlı başlangıç düğmeleri — aynı moddan kayıtlı bir
   * oyun varsa onu sürdürür, yoksa o modda yeni bir yolculuk başlatır.
   */
  quickStart(mode: GameMode): void {
    const existing = SaveManager.load();
    if (existing && existing.mode === mode) {
      this.activeSave = existing;
      this.setScreen(mode === 'career' ? 'career' : 'zen');
      return;
    }
    this.newVoyage(mode);
  }

  /** "Okyanus Laboratuvarı" — mevcut tüm geliştirici/test ayarlarının bulunduğu ekran. */
  openLaboratory(): void {
    this.setScreen('laboratory');
  }

  private setScreen(screen: AppScreen): void {
    this.screen = screen;
    for (const listener of this.listeners) listener(screen);
  }

  update(_realDt: number): void {
    // Sıradaki adımlarda: periyodik otomatik kayıt (SaveManager.save) buraya eklenecek.
  }
}
