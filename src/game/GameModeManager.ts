import { activateEconomy, advanceEconomy, buyVessel, contractAction, economy, fishingIncome, selectOwned, serviceVessel, rescueFuel, serviceSite, type EconomyContext } from './CareerEconomy';
import type { VesselId } from '../engine/types';
import { castFishing, advanceFishing, reelFishing, surveyDive, type FishingSession, type FishingContext, type DiveContext, type FishId } from './MarineActivities';
import type { WorldLayout } from './world/types';
import type { Berth } from './world/structures/types';
import { EngineGameSystem } from '../engine/types';
import { acceptExpedition, cancelExpedition, recordExpedition, type ExpeditionId } from './ExpeditionMissions';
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
  private economyDirty = 0;
  private fishing: FishingSession | null = null;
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
    this.flushEconomy();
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
    this.flushEconomy();
    const latest = SaveManager.load();
    if(latest && latest.mode !== mode) SaveManager.save(latest);
    this.activeSave = SaveManager.createNew(mode);
    this.setScreen(mode === 'career' ? 'career' : 'zen');
  }

  /**
   * "ZEN" / "Kaptan Kariyeri" hızlı başlangıç düğmeleri — aynı moddan kayıtlı bir
   * oyun varsa onu sürdürür, yoksa o modda yeni bir yolculuk başlatır.
   */
  quickStart(mode: GameMode): void {
    this.flushEconomy();
    const latest = SaveManager.load();
    if (latest && latest.mode !== mode) SaveManager.save(latest);
    const existing = SaveManager.loadMode(mode);
    if (existing && existing.mode === mode) {
      this.activeSave = SaveManager.save(existing);
      this.setScreen(mode === 'career' ? 'career' : 'zen');
      return;
    }
    this.newVoyage(mode);
  }

  /** "Okyanus Laboratuvarı" — mevcut tüm geliştirici/test ayarlarının bulunduğu ekran. */
  openLaboratory(): void {
    this.flushEconomy();
    this.setScreen('laboratory');
  }

  private setScreen(screen: AppScreen): void {
    this.fishing = null;
    this.screen = screen;
    for (const listener of this.listeners) listener(screen);
  }

  acceptSurvey() {
    const save = this.activeSave;
    if (save && this.screen === 'career' && save.journal.mission === 'available') {
      this.activeSave = SaveManager.save({ ...save, journal: { ...save.journal, mission: 'survey' } });
    }
  }

  recordVoyage(layout: WorldLayout, boat: {x:number; z:number}, site?: Berth['site']) {
    const save = this.activeSave;
    if (!save || layout.seed !== save.worldSeed || this.screen !== save.mode || !Number.isFinite(boat.x) || !Number.isFinite(boat.z)) return;
    const { journal } = save;
    const nearby = layout.pois.filter(p => p.kind !== 'island' &&
      ((site === 'marina' && p.kind === 'marina') || (site === 'supply' && p.kind === 'supply_landing') ||
       Math.hypot(boat.x-p.x, boat.z-p.z) <= (p.kind === 'lighthouse' ? 350 : 140)));
    const fresh = nearby.filter(p => !journal.discoveries.includes(p.id));
    let mission = journal.mission;
    let reward = 0;
    if (this.screen === 'career') {
      if (mission === 'survey' && nearby.some(p => p.kind === 'lighthouse')) {
        mission = 'pickup';
        reward = 100;
      } else if (mission === 'pickup' && site === 'marina') {
        mission = 'delivery';
      } else if (mission === 'delivery' && site === 'supply') {
        mission = 'complete';
        reward = 150;
      }
    }
    const legacyChanged = fresh.length > 0 || mission !== journal.mission;
    const xp = (save.career?.xp ?? 0) + reward;
    const next: SaveGame = legacyChanged ? { ...save,
      journal: { ...journal, discoveries: [...journal.discoveries,...fresh.map(p=>p.id)], mission },
      ...(reward ? { career: { ...save.career, xp, level: Math.max(save.career?.level ?? 1, 1+Math.floor(xp/250)) } } : {}),
    } : save;
    const expedition = recordExpedition(next, layout, boat, site);
    if (expedition.save === save) return;
    this.activeSave = SaveManager.save(expedition.save);
    if (expedition.message) return expedition.message;
    if (mission !== journal.mission) {
      if (mission === 'pickup') return 'Fener keşfi tamamlandı · +100 XP';
      if (mission === 'delivery') return 'İkmal yükü gemide';
      if (mission === 'complete') return 'İkmal teslim edildi · +150 XP';
    }
    return fresh.map(p => p.name).join(', ') + ' keşfedildi';
  }

  startExpedition(layout: WorldLayout, id: ExpeditionId): boolean {
    const save = this.activeSave;
    if (!save || this.screen !== save.mode) return false;
    const next = acceptExpedition(save, layout, id);
    if (next === save) return false;
    this.activeSave = SaveManager.save(next); return true;
  }
  abandonExpedition(): boolean {
    const save = this.activeSave;
    if (!save || this.screen !== save.mode) return false;
    const next = cancelExpedition(save);
    if (next === save) return false;
    this.activeSave = SaveManager.save(next); return true;
  }
  recordPhoto(layout: WorldLayout, boat: {x:number;z:number}): string | undefined {
    const save = this.activeSave;
    if (!save || this.screen !== save.mode || save.journal.expedition?.active !== 'lighthouse_photo') return;
    const result = recordExpedition(save, layout, boat, undefined, true);
    if (result.save !== save) this.activeSave = SaveManager.save(result.save);
    return result.message;
  }

  getFishingSession(): Readonly<FishingSession> | null { return this.fishing; }
  startFishing(context: FishingContext | null): boolean {
    const save = this.activeSave;
    if (!save || this.screen !== save.mode || this.fishing) return false;
    this.fishing = castFishing(save, context); return !!this.fishing;
  }
  tickFishing(context: FishingContext | null, realDt: number): void {
    if (this.fishing) this.fishing = advanceFishing(this.fishing, context, realDt);
  }
  stopFishing(): void { this.fishing = null; }
  collectFishing(context: FishingContext | null): FishId | undefined {
    const save = this.activeSave, session = this.fishing;
    if (!save || !session || this.screen !== save.mode) return;
    const next = reelFishing(save, session, context);
    if (next === save) return;
    this.fishing = null;
    this.activeSave = SaveManager.save(fishingIncome(next)); return session.fish;
  }
  recordDive(layout: WorldLayout, context: DiveContext | null): boolean {
    const save = this.activeSave;
    if (!save || this.screen !== save.mode) return false;
    const next = surveyDive(save, layout, context);
    if (next === save) return false;
    this.activeSave = SaveManager.save(next); return true;
  }

  getEconomy() { return this.screen === 'career' ? economy(this.activeSave) : undefined; }
  private commitEconomy(next: SaveGame): boolean {
    if (next === this.activeSave) return false;
    this.activeSave = SaveManager.save(next); this.economyDirty = 0; return true;
  }
  enableEconomy(): boolean { const s=this.activeSave;return !!s&&this.screen==='career'&&this.commitEconomy(activateEconomy(s)); }
  chooseOwned(id:VesselId):void {const s=this.activeSave;if(s&&this.screen==='career')this.commitEconomy(selectOwned(s,id));}
  careerAction(action:'buy'|'fuel'|'repair'|'accept'|'pickup'|'deliver'|'cancel'|'rescue',layout:WorldLayout|null,c:EconomyContext|null,id?:VesselId):boolean {
    const s=this.activeSave;if(!s||this.screen!=='career'||!economy(s))return false;
    const site=serviceSite(s,layout,c),selected=economy(s)!.selected;
    if(action==='buy')return !!id&&c?.vessel===selected&&this.commitEconomy(buyVessel(s,id,site));
    if(action==='fuel'||action==='repair')return !!c&&c.vessel===selected&&this.commitEconomy(serviceVessel(s,selected,site,action));
    if(action==='rescue')return this.commitEconomy(rescueFuel(s,c));
    return (action==='cancel'||c?.vessel===selected)&&this.commitEconomy(contractAction(s,site,action));
  }
  tickEconomy(c:EconomyContext|null,dt:number):void {
    const s=this.activeSave;if(!s||this.screen!=='career'||!economy(s))return;
    const next=advanceEconomy(s,c,dt);if(next===s)return;
    this.activeSave=next;this.economyDirty+=dt;
    if(this.economyDirty>=5||economy(next)?.owned[economy(next)!.selected]?.fuel===0)this.flushEconomy();
  }
  flushEconomy():void {if(this.activeSave&&this.economyDirty>0){this.activeSave=SaveManager.save(this.activeSave);this.economyDirty=0;}}

  update(_realDt: number): void {
    // Sıradaki adımlarda: periyodik otomatik kayıt (SaveManager.save) buraya eklenecek.
  }
}
