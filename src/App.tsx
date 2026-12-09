import { DAMEN_BY_ID, damenProfile, isDamenId } from './engine/DamenFleet';
import { CareerEconomyPanel, type CareerAction } from './components/CareerEconomyPanel';
import { economyContext } from './game/EconomyContext';
import { maySelect, enginePower, serviceSite } from './game/CareerEconomy';
import { MarineActivitiesPanel } from './components/MarineActivitiesPanel';
import { fishingContext, diveContext } from './game/ActivityContext';
import { fishingEligibility, diveTarget, marineLog, FISH } from './game/MarineActivities';
import { VoyageJournal } from './components/VoyageJournal';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { MainMenu } from './components/MainMenu';
import { UserInterface } from './components/UserInterface';
import { OceanEngine } from './engine/OceanEngine';
import { GameModeManager } from './game/GameModeManager';
import type { ExpeditionId } from './game/ExpeditionMissions';
import { WorldManager } from './game/world/WorldManager';
import { AppScreen, GameMode } from './game/types';
import {
  DEFAULT_SEA_STATE,
  deleteCustomPreset,
  isValidSeaState,
  loadSavedPresets,
  sanitizeSeaState,
  saveCustomPreset,
} from './engine/SeaStatePresets';
import {
  AudioSettings,
  CameraMode,
  CameraSettings,
  DiagnosticsSnapshot,
  QualityLevel,
  SeaConditionSample,
  SeaStateParameters,
  TimeOfDayClockState,
  ValidationReport,
  VesselControlsState,
  VesselId,
  VesselTelemetry,
  WindFieldConfig,
} from './engine/types';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<OceanEngine | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Adım 1 iskeleti: oyun modu / kayıt / global dünya seed'i yönetimi.
  const [gameModeManager] = useState(() => new GameModeManager());
  const [screen, setScreen] = useState<AppScreen>(() => gameModeManager.getScreen());
  const [hasContinuableSave, setHasContinuableSave] = useState(() =>
    gameModeManager.hasContinuableSave()
  );

  // Adım 2a: dünya yalnızca oyun modlarında (ZEN / Kariyer) aktif kaydın seed'iyle kurulur;
  // menü ve Okyanus Laboratuvarı saf okyanus olarak kalır.
  const worldRef = useRef<WorldManager | null>(null);
  const syncWorld = useCallback(
    (next: AppScreen) => {
      const save = gameModeManager.getActiveSave();
      const inGame = next === 'zen' || next === 'career';
      worldRef.current?.setSeed(inGame && save ? save.worldSeed : null);
      const e=gameModeManager.getEconomy();
      if(e)engineRef.current?.restoreCareerVessel(e.selected);
    },
    [gameModeManager]
  );

  useEffect(() => {
    return gameModeManager.subscribe((next) => {
      syncWorld(next);
      setScreen(next);
      setHasContinuableSave(gameModeManager.hasContinuableSave());
    });
  }, [gameModeManager, syncWorld]);

  const handleContinueVoyage = useCallback(() => gameModeManager.continueVoyage(), [gameModeManager]);
  const handleNewVoyage = useCallback(() => gameModeManager.newVoyage('zen'), [gameModeManager]);
  const handleQuickStart = useCallback(
    (mode: GameMode) => gameModeManager.quickStart(mode),
    [gameModeManager]
  );
  const handleOpenLaboratory = useCallback(() => gameModeManager.openLaboratory(), [gameModeManager]);
  const handleBackToMenu = useCallback(() => gameModeManager.goToMenu(), [gameModeManager]);

  const [seaState, setSeaState] = useState<SeaStateParameters>(() => ({ ...DEFAULT_SEA_STATE }));
  const [savedPresets, setSavedPresets] = useState<SeaStateParameters[]>(() => loadSavedPresets());
  const [cameraSettings, setCameraSettings] = useState<CameraSettings>({
    mode: 'water-level',
    height: 2.1,
    fov: 46,
    subtleMotion: true,
    depthOfField: 0.15,
  });
  const [qualityLevel, setQualityLevel] = useState<QualityLevel>('high');
  const [canUseCinematic, setCanUseCinematic] = useState(false);
  const [dynamicScale, setDynamicScale] = useState(false);

  const [vesselControls, setVesselControls] = useState<VesselControlsState>({
    selectedVesselId: 'zodiac',
    vesselVisible: true,
    drivingVessel: true,
    chaseCamera: true,
    cruiseEnabled: false,
    cruiseThrottle: 0.42,
    throttle: 0,
    rudder: 0,
    seawaterDensity: 1025,
  });

  const [vesselTelemetry, setVesselTelemetry] = useState<VesselTelemetry>({
    speedKnots: 0,
    headingDeg: 244,
    heaveMeters: 0,
    pitchDeg: 0,
    rollDeg: 0,
    throttleLevel: 0,
  });

  const [audioSettings, setAudioSettings] = useState<AudioSettings>({
    enabled: false,
    muted: false,
    volume: 0.6,
  });

  const [timeClock, setTimeClock] = useState<TimeOfDayClockState>({
    hours: DEFAULT_SEA_STATE.timeOfDay,
    phase: 'sunset',
    phaseLabel: 'Sunset',
    autoCycleEnabled: true,
    cycleSpeedMultiplier: 1.0,
  });

  const [diagnostics, setDiagnostics] = useState<DiagnosticsSnapshot | null>(null);
  const [seaConditionHistory, setSeaConditionHistory] = useState<SeaConditionSample[]>([]);
  const [diagnosticPanelVisible, setDiagnosticPanelVisible] = useState(false);
  const [windFieldConfig, setWindFieldConfig] = useState<WindFieldConfig>(() => ({
    speed: DEFAULT_SEA_STATE.windSpeed,
    directionDeg: DEFAULT_SEA_STATE.windDirection,
    gustIntensity: 0.32,
    turbulence: 0.24,
    alignWaveCrests: true,
    sailPhysicsEnabled: false,
    sailSheetTrim: 0.42,
    autoTrimSail: false,
    sloopSailArea: 22.0,
  }));
  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);
  const [navigationBuoysVisible, setNavigationBuoysVisible] = useState(true);
  const [navigationBuoyCount, setNavigationBuoyCount] = useState(8);
  const [marineWildlifeVisible, setMarineWildlifeVisible] = useState(true);
  const [uiHidden, setUiHidden] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [, refreshJournal] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [initError, setInitError] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
    }, 2600);
  }, []);

  // Mount OceanEngine once in dedicated isolated canvas ref container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    try {
      const engine = new OceanEngine(mount, (diag, telemetry, clock, history) => {
        const layout = worldRef.current?.getLayout();
        const boat = engine.getActiveBoatPosition();
        if (layout && boat) {
          const message = gameModeManager.recordVoyage(layout, boat, worldRef.current?.navigation?.mooredSite);
          if (message) showToast(message);
        }
        setDiagnostics(diag);
        setVesselTelemetry(telemetry);
        setTimeClock(clock);
        setCanUseCinematic(engine.canUseCinematic512());
        setVesselControls(engine.getVesselControls());
        setSeaConditionHistory(history.slice());
      });
      engineRef.current = engine;
      engine.careerPolicy = {active:()=>!!gameModeManager.getEconomy(),allowVessel:id=>maySelect(gameModeManager.getEconomy(),id),selected:id=>gameModeManager.chooseOwned(id),power:id=>enginePower(gameModeManager.getEconomy(),id)};
      engine.addSystem(gameModeManager);
      const world = new WorldManager(engine.getRenderContext(), () => engine.getSeaState(), engine);
      engine.harbor = () => world.navigation;
      engine.audioHarbor = (x,z) => {
        let nearest = null as { x:number; z:number } | null, best = 260*260;
        for (const p of world.getLayout()?.pois ?? []) {
          if (p.kind !== 'marina' && p.kind !== 'supply_landing') continue;
          const d = (p.x-x)**2 + (p.z-z)**2;
          if (d < best) { best=d; nearest=p; }
        }
        return nearest;
      };
      const habitatHeight = (x: number, z: number) => world.heightAt(x, z);
      engine.ecosystemHabitat = () => {
        const seed = world.getSeed();
        return seed === null ? null : { seed, heightAt: habitatHeight };
      };
      worldRef.current = world;
      engine.addSystem(world);
      let economyElapsed=0;
      const activityTick = { update: (dt: number) => {
        if (gameModeManager.getFishingSession()) gameModeManager.tickFishing(fishingContext(engine,world),dt);
        if(gameModeManager.getEconomy()&&engine.getSimulationSpeed()>0){
          // Sample actual telemetry in bounded intervals; no per-frame storage writes.
          economyElapsed+=Math.min(.05,Math.max(0,dt)*engine.getSimulationSpeed());
          if(economyElapsed>=.2){gameModeManager.tickEconomy(economyContext(engine,world),Math.min(.5,economyElapsed));economyElapsed=0;}
        }else economyElapsed=0;
      }};
      engine.addSystem(activityTick);
      const flushCareer=()=>gameModeManager.flushEconomy();
      window.addEventListener('pagehide',flushCareer);
      document.addEventListener('visibilitychange',flushCareer);
      syncWorld(gameModeManager.getScreen());
      (window as unknown as { __OCEAN_WORLD__?: WorldManager }).__OCEAN_WORLD__ = world;
      setQualityLevel(engine.getQualityLevel());
      setCameraSettings(engine.getCameraSettings());
      setVesselControls(engine.getVesselControls());
      setTimeClock(engine.getTimeOfDayClock());
      setNavigationBuoysVisible(engine.getNavigationBuoysVisible());
      setNavigationBuoyCount(engine.getNavigationBuoyCount());
      setMarineWildlifeVisible(engine.getMarineWildlifeVisible());
      setWindFieldConfig(engine.getWindFieldConfig());
      setSeaConditionHistory(engine.getSeaConditionHistory().slice());

      (window as unknown as { __OCEAN_ENGINE__?: OceanEngine }).__OCEAN_ENGINE__ = engine;
      (window as unknown as { __DAMEN_PROFILE__?: typeof damenProfile }).__DAMEN_PROFILE__ = damenProfile;

      return () => {
        flushCareer();window.removeEventListener('pagehide',flushCareer);document.removeEventListener('visibilitychange',flushCareer);
        engine.removeSystem(activityTick);
        gameModeManager.stopFishing();
        engine.removeSystem(world);
        world.dispose();
        worldRef.current = null;
        delete (window as unknown as { __OCEAN_WORLD__?: WorldManager }).__OCEAN_WORLD__;
        engine.dispose();
        engineRef.current = null;
        delete (window as unknown as { __OCEAN_ENGINE__?: OceanEngine }).__OCEAN_ENGINE__;
      };
    } catch (err) {
      setInitError(err instanceof Error ? err.message : '3D grafik bağlamı başlatılamadı.');
    }
  }, []);

  // Global keyboard shortcuts (H to toggle UI, Escape to reveal UI)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'KeyH') {
        setUiHidden((prev) => !prev);
      } else if (e.code === 'Escape') {
        setUiHidden(false);
      }
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  const handleSelectPreset = useCallback((preset: SeaStateParameters) => {
    setSeaState(preset);
    engineRef.current?.setSeaState(preset, true);
    setWindFieldConfig((prev) => ({
      ...prev,
      speed: preset.windSpeed,
      directionDeg: ((preset.windDirection % 360) + 360) % 360,
    }));
    if (preset.presetId === 'underwater_exploration') {
      engineRef.current?.setCameraMode('underwater');
      setCameraSettings((prev) => ({ ...prev, mode: 'underwater', height: -4.5, fov: 62 }));
      const nextV = engineRef.current?.getVesselControls();
      if (nextV) setVesselControls(nextV);
    }
  }, []);

  const handleUpdateSeaState = useCallback((patch: Partial<SeaStateParameters>) => {
    setSeaState((prev) => {
      const next = sanitizeSeaState({ ...prev, ...patch });
      engineRef.current?.setSeaState(next, false);
      const nextWind = engineRef.current?.getWindFieldConfig();
      if (nextWind) setWindFieldConfig(nextWind);
      return next;
    });
  }, []);

  const handleUpdateWindField = useCallback((patch: Partial<WindFieldConfig>) => {
    const result = engineRef.current?.updateWindField(patch);
    if (result) {
      setWindFieldConfig(result.windConfig);
      setSeaState(result.seaState);
    } else {
      setWindFieldConfig((prev) => ({ ...prev, ...patch }));
    }
  }, []);

  const handleSavePreset = useCallback(
    (name: string) => {
      const presetToSave: SeaStateParameters = {
        ...seaState,
        presetId: `custom_${Date.now()}`,
        name,
      };
      const updated = saveCustomPreset(presetToSave);
      setSavedPresets(updated);
      showToast(`"${name}" yerel olarak kaydedildi`);
    },
    [seaState, showToast]
  );

  const handleDeletePreset = useCallback(
    (id: string) => {
      setSavedPresets(deleteCustomPreset(id));
      showToast('Kayıtlı deniz ortamı silindi');
    },
    [showToast]
  );

  const handleExportJson = useCallback(() => {
    const payload = JSON.stringify(seaState, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ocean-${seaState.presetId}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Deniz ayarları JSON olarak indirildi');
  }, [seaState, showToast]);

  const handleImportJson = useCallback(
    (jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText);
        if (!isValidSeaState(parsed)) {
          showToast('Geçersiz JSON deniz formatı');
          return;
        }
        const clean = sanitizeSeaState(parsed);
        setSeaState(clean);
        engineRef.current?.setSeaState(clean, true);
        showToast(`"${clean.name}" yüklendi`);
      } catch {
        showToast('JSON dosyası okunamadı');
      }
    },
    [showToast]
  );

  const handleResetDefaults = useCallback(() => {
    const def = { ...DEFAULT_SEA_STATE };
    setSeaState(def);
    engineRef.current?.setSeaState(def, true);
    engineRef.current?.selectVessel('zodiac');
    const nextV = engineRef.current?.getVesselControls();
    if (nextV) setVesselControls(nextV);
    setWindFieldConfig((prev) => ({
      ...prev,
      speed: def.windSpeed,
      directionDeg: def.windDirection,
      sailPhysicsEnabled: false,
    }));
    engineRef.current?.updateWindField({ sailPhysicsEnabled: false });
    showToast('Sakin Akdeniz gün batımına dönüldü');
  }, [showToast]);

  const handleCameraMode = useCallback((mode: CameraMode) => {
    engineRef.current?.setCameraMode(mode);
    const next = engineRef.current?.getCameraSettings();
    if (next) setCameraSettings(next);
    const nextV = engineRef.current?.getVesselControls();
    if (nextV) setVesselControls(nextV);
  }, []);

  const handleCameraHeight = useCallback((height: number) => {
    engineRef.current?.setCameraHeight(height);
    setCameraSettings((prev) => ({ ...prev, height }));
  }, []);

  const handleCameraFov = useCallback((fov: number) => {
    engineRef.current?.setCameraFov(fov);
    setCameraSettings((prev) => ({ ...prev, fov }));
  }, []);

  const handleSubtleMotion = useCallback((enabled: boolean) => {
    engineRef.current?.setSubtleCameraMotion(enabled);
    setCameraSettings((prev) => ({ ...prev, subtleMotion: enabled }));
  }, []);

  const handleResetCameraOrbit = useCallback(() => {
    engineRef.current?.resetCameraOrbit();
  }, []);

  const handleQualityChange = useCallback(
    (level: QualityLevel) => {
      engineRef.current?.setQualityLevel(level);
      const actual = engineRef.current?.getQualityLevel() ?? level;
      setQualityLevel(actual);
      showToast(`Grafik kalitesi: ${actual.toUpperCase()}`);
    },
    [showToast]
  );

  const handleDynamicScaleChange = useCallback((enabled: boolean) => {
    setDynamicScale(enabled);
    engineRef.current?.setDynamicRenderScale(enabled);
  }, []);

  const handleSelectVessel = useCallback(
    (id: VesselId) => {
      if(!maySelect(gameModeManager.getEconomy(),id)){showToast('Tekne satın alınmalı veya aktif yük sözleşmesi tamamlanmalı.');return;}
      if(gameModeManager.getEconomy() && engineRef.current && id!==engineRef.current.getVesselControls().selectedVesselId && engineRef.current.getVesselTelemetry().speedKnots>1){showToast('Tekne değiştirmek için dur.');return;}
      if (engineRef.current?.selectVessel(id) === false) {showToast('Tekne için yeterli derinlik ve açıklık yok. Açık suya geç.');return;}
      const next = engineRef.current?.getVesselControls();
      if (next) setVesselControls(next);
      showToast(
        isDamenId(id) ? DAMEN_BY_ID[id].name + ' hazır' + (DAMEN_BY_ID[id].length > 40 ? ' · Derin su gerekli' : '') : id === 'container_feeder' ? 'Container Feeder 150 hazır · Derin su gerekli' : id === 'patrol_vessel' ? 'Offshore Patrol 50 hazır · Derin su gerekli' : id === 'mega_yacht' ? 'Mega Yat hazır · Derin su gerekli' : id === 'superyacht' ? 'Süper Yat hazır' : id === 'tugboat' ? 'ASD Römorkör hazır · Azimut kumandaları Tekneler panelinde' : id === 'fishing_vessel' ? 'Balıkçı Teknesi hazır · Balıkçılık ve dalış' : id === 'sloop' ? 'Yelkenli hazır · Yelken ayarı için Dalga & Hava' : id === 'motor_yacht' ? 'Motor Yat hazır' : id === 'cargo_ship'
          ? 'Konteyner Yük Gemisi hazır'
          : id === 'mahogany_launch'
            ? 'Ahşap Gezi Teknesi hazır'
            : 'Zodyak Bot hazır'
      );
    },
    [showToast,gameModeManager]
  );

  const handleUpdateVessels = useCallback((patch: Partial<VesselControlsState>) => {
    engineRef.current?.updateVesselControls(patch);
    const next = engineRef.current?.getVesselControls();
    if (next) setVesselControls(next);
  }, []);

  const handleToggleNavigationBuoys = useCallback(() => {
    setNavigationBuoysVisible((prev) => {
      const next = !prev;
      engineRef.current?.setNavigationBuoysVisible(next);
      showToast(next ? 'Navigasyon şamandıraları açık' : 'Navigasyon şamandıraları gizlendi');
      return next;
    });
  }, [showToast]);

  const handleToggleMarineWildlife = useCallback(() => {
    setMarineWildlifeVisible((prev) => {
      const next = !prev;
      engineRef.current?.setMarineWildlifeVisible(next);
      showToast(next ? 'Yunuslar ve martılar açık' : 'Deniz yaşamı gizlendi');
      return next;
    });
  }, [showToast]);

  const handleToggleAudio = useCallback(async () => {
    const next = await engineRef.current?.toggleAudio();
    if (next) {
      setAudioSettings(next);
      showToast(!next.enabled ? 'Ses başlatılamadı. Tekrar deneyin.' : !next.muted ? 'Deniz sesi açık' : 'Ses kapatıldı');
    }
  }, [showToast]);

  const handleAudioVolume = useCallback((vol: number) => {
    engineRef.current?.setAudioVolume(vol);
    setAudioSettings((prev) => ({ ...prev, volume: vol }));
  }, []);

  const handleCaptureScreenshot = useCallback(() => {
    let dataUrl: string | undefined;
    try { dataUrl = engineRef.current?.captureScreenshot(); } catch { showToast('Fotoğraf çekilemedi'); return; }
    if (!dataUrl?.startsWith('data:image/png;base64,') || dataUrl.length <= 22) { showToast('Fotoğraf çekilemedi'); return; }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `ocean-zen-${Date.now()}.png`;
    a.click();
    const layout = worldRef.current?.getLayout(), boat = engineRef.current?.getActiveBoatPosition();
    const message = layout && boat ? gameModeManager.recordPhoto(layout,boat) : undefined;
    if (message) refreshJournal(v=>v+1);
    showToast(message ?? 'Ekran görüntüsü hazırlandı');
  }, [showToast,gameModeManager]);

  const handleExpedition = useCallback((id: ExpeditionId) => {
    const layout = worldRef.current?.getLayout();
    if (layout && gameModeManager.startExpedition(layout,id)) refreshJournal(v=>v+1);
  }, [gameModeManager]);
  const handleAbandonExpedition = useCallback(() => {
    if (gameModeManager.abandonExpedition()) refreshJournal(v=>v+1);
  }, [gameModeManager]);

  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const handleRunValidation = useCallback(() => {
    const report = engineRef.current?.runValidationSuite();
    if (report) {
      setValidationReport(report);
      showToast(`Doğrulama: ${report.passedCount}/${report.totalCount} test geçti`);
    }
  }, [showToast]);

  const handleManualTimeOfDay = useCallback((hours: number) => {
    const nextClock = engineRef.current?.setManualTimeOfDay(hours, true);
    if (nextClock) {
      setTimeClock(nextClock);
      const nextSea = engineRef.current?.getSeaState();
      if (nextSea) setSeaState(nextSea);
    }
  }, []);

  const handleToggleAutoTimeOfDay = useCallback(() => {
    const nextEnabled = !timeClock.autoCycleEnabled;
    const nextClock = engineRef.current?.setAutoTimeOfDay(nextEnabled);
    if (nextClock) {
      setTimeClock(nextClock);
      showToast(nextEnabled ? 'Otomatik gün döngüsü açık' : 'Manuel gün saati aktif');
    }
  }, [timeClock.autoCycleEnabled, showToast]);

  const handleTimeOfDaySpeed = useCallback((mult: number) => {
    const nextClock = engineRef.current?.setTimeOfDaySpeed(mult);
    if (nextClock) setTimeClock(nextClock);
  }, []);

  const handleToggleDiagnosticPanel = useCallback(() => {
    setDiagnosticPanelVisible((prev) => !prev);
  }, []);

  const handleClearSeaHistory = useCallback(() => {
    const reset = engineRef.current?.clearSeaConditionHistory();
    if (reset) {
      setSeaConditionHistory(reset.slice());
    }
  }, []);

  const handleCareerAction=(action:CareerAction,id?:VesselId)=>{
    if(gameModeManager.careerAction(action,worldRef.current?.getLayout()??null,economyContext(engineRef.current,worldRef.current,true),id)){refreshJournal(v=>v+1);showToast('Kariyer işlemi kaydedildi');}
    else showToast('İşlem koşulları sağlanmıyor');
  };
  const activityLayout = worldRef.current?.getLayout();
  const activitySave = gameModeManager.getActiveSave();
  const activityEnabled = !!activityLayout && !!activitySave && (screen === 'zen' || screen === 'career');
  const fishCtx = activityEnabled ? fishingContext(engineRef.current,worldRef.current) : null;
  const diveCtx = activityEnabled && cameraSettings.mode === 'underwater' ? diveContext(engineRef.current,worldRef.current) : null;
  const divePoi = activityLayout && diveCtx ? diveTarget(activityLayout,diveCtx) : undefined;
  const navigation = worldRef.current?.navigation;
  const dockLabel = vesselControls.vesselVisible && navigation?.label;
  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#05090F]">
      {/* Dedicated Isolated Full-Viewport 3D Ocean Canvas */}
      <div
        ref={canvasMountRef}
        className="fixed inset-0 w-full h-full touch-none cursor-grab active:cursor-grabbing"
      />

      {initError ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-6 bg-gradient-to-b from-[#0b192c] via-[#07111e] to-[#040910]">
          <div className="max-w-md p-6 rounded-2xl bg-[#0e1520] border border-white/12 text-center">
            <h1 className="text-lg font-semibold text-[#F4F7FA]">OCEAN. Grafik Hatası</h1>
            <p className="text-xs text-[#9AA8B8] mt-2 leading-relaxed">{initError}</p>
          </div>
        </div>
      ) : screen === 'menu' ? (
        <MainMenu
          hasContinuableSave={hasContinuableSave}
          qualityLevel={qualityLevel}
          audioSettings={audioSettings}
          onContinue={handleContinueVoyage}
          onNewVoyage={handleNewVoyage}
          onQuickStart={handleQuickStart}
          onOpenLaboratory={handleOpenLaboratory}
          onQualityChange={handleQualityChange}
          onToggleAudio={handleToggleAudio}
          onAudioVolume={handleAudioVolume}
        />
      ) : (
        <>
        <button
          type="button"
          onClick={handleBackToMenu}
          title="Ana Menü"
          className="fixed top-3 left-3 z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-medium text-[#DCE5EE] bg-[#0A111A]/80 border border-white/12 hover:bg-white/10 transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Ana Menü</span>
        </button>
        {!uiHidden && (screen === 'zen' || screen === 'career') && worldRef.current?.getLayout() && gameModeManager.getActiveSave() &&
          <VoyageJournal layout={worldRef.current.getLayout()!} save={gameModeManager.getActiveSave()!}
            berths={worldRef.current.getBerths()} boat={engineRef.current?.getActiveBoatPosition() ?? null}
            onAccept={() => {gameModeManager.acceptSurvey();refreshJournal(v=>v+1);}}
            onExpedition={handleExpedition} onAbandon={handleAbandonExpedition} onPhoto={handleCaptureScreenshot}
            economyPanel={screen==='career'&&activitySave ? <CareerEconomyPanel save={activitySave}
              site={gameModeManager.getEconomy()?serviceSite(activitySave,activityLayout??null,economyContext(engineRef.current,worldRef.current,true)):undefined}
              speed={vesselTelemetry.speedKnots} onEnable={()=>{if(gameModeManager.enableEconomy()){engineRef.current?.restoreCareerVessel('zodiac');refreshJournal(v=>v+1);}}}
              onAction={handleCareerAction} onSelect={handleSelectVessel}/> : undefined}
            activities={activityEnabled && activityLayout && activitySave ? <MarineActivitiesPanel
              save={activitySave} layout={activityLayout} session={gameModeManager.getFishingSession()}
              fishingReason={fishingEligibility(fishCtx)} paused={(engineRef.current?.getSimulationSpeed()??0)<=0}
              diving={cameraSettings.mode==='underwater'} depth={diveCtx ? diveCtx.surface-diveCtx.y : undefined}
              diveName={divePoi && !marineLog(activitySave).surveyed.includes(divePoi.id) ? divePoi.name : undefined}
              onCast={()=>{ if (gameModeManager.startFishing(fishingContext(engineRef.current,worldRef.current))) refreshJournal(v=>v+1);else showToast('Şu anda olta atılamıyor'); }}
              onReel={()=>{const fish=gameModeManager.collectFishing(fishingContext(engineRef.current,worldRef.current));if(fish){refreshJournal(v=>v+1);showToast(`${FISH[fish]} · kayıt defterine eklendi`);}}}
              onCancel={()=>{gameModeManager.stopFishing();refreshJournal(v=>v+1);}}
              onDive={()=>{const e=engineRef.current,w=worldRef.current;if(!e||!w)return;const {x,z}=e.getRenderContext().camera.position;const floor=w.heightAt(x,z);if(floor>-2.5){showToast('Daha derin bir su alanı seç');return;}gameModeManager.stopFishing();handleCameraMode('underwater');handleCameraHeight(Math.max(-4,floor+.9));}}
              onSurface={()=>handleCameraMode('water-level')}
              onReturnBoat={()=>{handleCameraMode('water-level');handleUpdateVessels({vesselVisible:true,chaseCamera:true,drivingVessel:true,throttle:0,rudder:0,cruiseEnabled:false});}}
              onDepth={delta=>{const engine=engineRef.current,w=worldRef.current;if(engine?.getCameraSettings().mode==='underwater'&&w){const {x,z}=engine.getRenderContext().camera.position;const lower=Math.max(-12,w.heightAt(x,z)+.9);if(lower<=-1.5)handleCameraHeight(Math.min(-1.5,Math.max(lower,engine.getCameraSettings().height+delta)));}}}
              onMove={(f,r)=>{const e=engineRef.current,w=worldRef.current;if(e&&w)e.nudgeDiveCamera(f,r,(x,z)=>w.heightAt(x,z));}}
              onSurvey={()=>{const layout=worldRef.current?.getLayout();if(layout&&gameModeManager.recordDive(layout,diveContext(engineRef.current,worldRef.current))){refreshJournal(v=>v+1);showToast('Su altı gözlemi kaydedildi');}}}
            /> : undefined} />}
        {dockLabel && <button type="button"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-30 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white"
          onClick={() => navigation?.toggle(vesselControls.selectedVesselId)}>{dockLabel}</button>}
        <UserInterface
          seaState={seaState}
          windFieldConfig={windFieldConfig}
          timeClock={timeClock}
          savedPresets={savedPresets}
          cameraSettings={cameraSettings}
          qualityLevel={qualityLevel}
          canUseCinematic={canUseCinematic}
          dynamicScale={dynamicScale}
          vesselControls={vesselControls}
          vesselTelemetry={vesselTelemetry}
          navigationBuoysVisible={navigationBuoysVisible}
          navigationBuoyCount={navigationBuoyCount}
          marineWildlifeVisible={marineWildlifeVisible}
          audioSettings={audioSettings}
          diagnostics={diagnostics}
          seaConditionHistory={seaConditionHistory}
          diagnosticPanelVisible={diagnosticPanelVisible}
          validationReport={validationReport}
          uiHidden={uiHidden}
          isFullscreen={isFullscreen}
          statusMessage={statusMessage}
          onSelectPreset={handleSelectPreset}
          onUpdateSeaState={handleUpdateSeaState}
          onUpdateWindField={handleUpdateWindField}
          onManualTimeOfDay={handleManualTimeOfDay}
          onToggleAutoTimeOfDay={handleToggleAutoTimeOfDay}
          onTimeOfDaySpeed={handleTimeOfDaySpeed}
          onSavePreset={handleSavePreset}
          onDeletePreset={handleDeletePreset}
          onExportJson={handleExportJson}
          onImportJson={handleImportJson}
          onResetDefaults={handleResetDefaults}
          onCameraMode={handleCameraMode}
          onCameraHeight={handleCameraHeight}
          onCameraFov={handleCameraFov}
          onSubtleMotion={handleSubtleMotion}
          onResetCameraOrbit={handleResetCameraOrbit}
          onQualityChange={handleQualityChange}
          onDynamicScaleChange={handleDynamicScaleChange}
          careerSelectable={gameModeManager.getEconomy()?id=>maySelect(gameModeManager.getEconomy(),id):undefined}
          onSelectVessel={handleSelectVessel}
          onUpdateVessels={handleUpdateVessels}
          onToggleNavigationBuoys={handleToggleNavigationBuoys}
          onToggleMarineWildlife={handleToggleMarineWildlife}
          onToggleAudio={handleToggleAudio}
          onAudioVolume={handleAudioVolume}
          onCaptureScreenshot={handleCaptureScreenshot}
          onToggleFullscreen={handleToggleFullscreen}
          onToggleUiHidden={() => setUiHidden((prev) => !prev)}
          onToggleDiagnosticPanel={handleToggleDiagnosticPanel}
          onClearSeaHistory={handleClearSeaHistory}
          onRunValidation={handleRunValidation}
        />
        </>
      )}
    </main>
  );
}
