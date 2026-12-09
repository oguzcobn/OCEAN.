import {sidewaysTug} from '../engine/TugboatProfile';
import React, { useRef, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Moon,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  Save,
  Ship,
  Sliders,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X,
  XCircle,
} from 'lucide-react';
import { formatClockHours } from '../engine/AtmosphereSystem';
import {
  QUALITY_PROFILES,
  SEA_STATE_PRESETS,
  WATER_OPTICAL_PROFILES,
  absorptionLengthFromClarity,
  resolveWaterClarityOptics,
  turbidityFromClarity,
} from '../engine/SeaStatePresets';
import {
  AudioSettings,
  CameraMode,
  CameraSettings,
  DiagnosticsSnapshot,
  PointOfSail,
  QualityLevel,
  SeaConditionSample,
  SeaStateParameters,
  TimeOfDayClockState,
  TimeOfDayPhase,
  VESSEL_CATALOG,
  ValidationReport,
  VesselControlsState,
  VesselId,
  VesselTelemetry,
  WaterOpticalType,
  WindFieldConfig,
} from '../engine/types';
import { FloatingDiagnosticPanel } from './FloatingDiagnosticPanel';

const POINT_OF_SAIL_TR: Record<PointOfSail, string> = {
  in_irons: 'Rüzgara Karşı (İrons)',
  close_hauled: 'Oorsa (Close-Hauled)',
  close_reach: 'Dar Apaz',
  beam_reach: 'Apaz (Beam Reach)',
  broad_reach: 'Geniş Apaz',
  running: 'Pupa (Running)',
};

type DockTab = 'vessels' | 'presets' | 'sea' | 'optics' | 'camera' | 'lab';

const PHASE_TR: Record<TimeOfDayPhase, string> = {
  sunrise: 'Gün Doğumu',
  midday: 'Öğle',
  sunset: 'Gün Batımı',
  night: 'Gece',
};

const DIURNAL_PRESET_BUTTONS: {
  id: TimeOfDayPhase;
  label: string;
  hours: number;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'sunrise', label: 'Gün Doğumu', hours: 6.0, icon: Sunrise },
  { id: 'midday', label: 'Öğle', hours: 12.5, icon: Sun },
  { id: 'sunset', label: 'Gün Batımı', hours: 18.6, icon: Sunset },
  { id: 'night', label: 'Ay Işığı', hours: 0.5, icon: Moon },
];

const CLOCK_SPEED_OPTIONS = [0.5, 1, 3, 8] as const;

const CAMERA_MODES: { id: CameraMode; label: string }[] = [
  { id: 'water-level', label: 'Su Seviyesi' },
  { id: 'drone', label: 'Drone' },
  { id: 'free-flight', label: 'Serbest' },
  { id: 'cinematic', label: 'Sinematik' },
  { id: 'underwater', label: 'Su Altı' },
];

interface UserInterfaceProps {
  seaState: SeaStateParameters;
  windFieldConfig: WindFieldConfig;
  timeClock: TimeOfDayClockState;
  savedPresets: SeaStateParameters[];
  cameraSettings: CameraSettings;
  qualityLevel: QualityLevel;
  canUseCinematic: boolean;
  dynamicScale: boolean;
  vesselControls: VesselControlsState;
  vesselTelemetry: VesselTelemetry;
  careerSelectable?: (id: VesselId) => boolean;
  navigationBuoysVisible: boolean;
  navigationBuoyCount: number;
  marineWildlifeVisible: boolean;
  audioSettings: AudioSettings;
  diagnostics: DiagnosticsSnapshot | null;
  seaConditionHistory: SeaConditionSample[];
  diagnosticPanelVisible: boolean;
  validationReport: ValidationReport | null;
  uiHidden: boolean;
  isFullscreen: boolean;
  statusMessage: string | null;
  onSelectPreset: (preset: SeaStateParameters) => void;
  onUpdateSeaState: (patch: Partial<SeaStateParameters>) => void;
  onUpdateWindField: (patch: Partial<WindFieldConfig>) => void;
  onManualTimeOfDay: (hours: number) => void;
  onToggleAutoTimeOfDay: () => void;
  onTimeOfDaySpeed: (mult: number) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
  onExportJson: () => void;
  onImportJson: (jsonText: string) => void;
  onResetDefaults: () => void;
  onCameraMode: (mode: CameraMode) => void;
  onCameraHeight: (height: number) => void;
  onCameraFov: (fov: number) => void;
  onSubtleMotion: (enabled: boolean) => void;
  onResetCameraOrbit: () => void;
  onQualityChange: (level: QualityLevel) => void;
  onDynamicScaleChange: (enabled: boolean) => void;
  onSelectVessel: (id: VesselId) => void;
  onUpdateVessels: (patch: Partial<VesselControlsState>) => void;
  onToggleNavigationBuoys: () => void;
  onToggleMarineWildlife: () => void;
  onToggleAudio: () => void;
  onAudioVolume: (vol: number) => void;
  onCaptureScreenshot: () => void;
  onToggleFullscreen: () => void;
  onToggleUiHidden: () => void;
  onToggleDiagnosticPanel: () => void;
  onClearSeaHistory: () => void;
  onRunValidation: () => void;
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  decimals?: number;
  onChange: (val: number) => void;
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  decimals = 2,
  onChange,
}: SliderRowProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#A8B6C6]">{label}</span>
        <span className="font-mono tabular-nums text-[#E8EFF6]">
          {value.toFixed(decimals)}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-1.5 rounded-lg appearance-none cursor-pointer bg-white/12 accent-[#5AC8FA]"
      />
    </div>
  );
}

export const UserInterface: React.FC<UserInterfaceProps> = ({
  seaState,
  windFieldConfig,
  timeClock,
  savedPresets,
  cameraSettings,
  qualityLevel,
  canUseCinematic,
  dynamicScale,
  vesselControls,
  vesselTelemetry,
  navigationBuoysVisible,
  navigationBuoyCount,
  marineWildlifeVisible,
  audioSettings,
  diagnostics,
  seaConditionHistory,
  diagnosticPanelVisible,
  validationReport,
  uiHidden,
  isFullscreen,
  statusMessage,
  onSelectPreset,
  onUpdateSeaState,
  onUpdateWindField,
  onManualTimeOfDay,
  onToggleAutoTimeOfDay,
  onTimeOfDaySpeed,
  onSavePreset,
  onDeletePreset,
  onExportJson,
  onImportJson,
  onResetDefaults,
  onCameraMode,
  onCameraHeight,
  onCameraFov,
  onSubtleMotion,
  onResetCameraOrbit,
  onQualityChange,
  onDynamicScaleChange,
  careerSelectable,
  onSelectVessel,
  onUpdateVessels,
  onToggleNavigationBuoys,
  onToggleMarineWildlife,
  onToggleAudio,
  onAudioVolume,
  onCaptureScreenshot,
  onToggleFullscreen,
  onToggleUiHidden,
  onToggleDiagnosticPanel,
  onClearSeaHistory,
  onRunValidation,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('vessels');
  const [presetNameInput, setPresetNameInput] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const selectedVessel =
    VESSEL_CATALOG.find((v) => v.id === vesselControls.selectedVesselId) ?? VESSEL_CATALOG[0];

  const openTab = (tab: DockTab) => {
    if (drawerOpen && activeTab === tab) {
      setDrawerOpen(false);
    } else {
      setActiveTab(tab);
      setDrawerOpen(true);
    }
  };

  const handleSavePresetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetNameInput.trim();
    if (!trimmed) return;
    onSavePreset(trimmed);
    setPresetNameInput('');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJson(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  if (uiHidden) {
    return (
      <button
        type="button"
        onClick={onToggleUiHidden}
        title="Arayüzü Göster (H)"
        className="fixed bottom-4 right-4 z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A111A]/85 border border-white/12 text-[11px] text-[#DCE5EE] hover:text-white hover:border-white/25 transition cursor-pointer"
      >
        <Eye className="w-3.5 h-3.5" />
        <span>Göster (H)</span>
      </button>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-5 select-none">
      {/* TOP-LEFT QUIET EDITORIAL WORDMARK & SINGLE-LINE INLINE METADATA */}
      <header className="flex items-start justify-between">
        <div className="pointer-events-auto">
          <h1
            className="text-[13px] font-semibold tracking-[0.28em] text-[#F4F7FA]"
            style={{ textShadow: '0 2px 14px rgba(0,0,0,0.65)' }}
          >
            OCEAN.
          </h1>
          <div
            className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#E2EBF3]/85"
            style={{ textShadow: '0 1px 10px rgba(0,0,0,0.75)' }}
          >
            <span className="font-sans text-[#F4F7FA]/95">{selectedVessel.name}</span>
            <span className="opacity-45">·</span>
            <span>{vesselTelemetry.speedKnots.toFixed(1)} kt</span>
            <span className="opacity-45">·</span>
            <span>
              {formatClockHours(timeClock.hours)} {PHASE_TR[timeClock.phase]}
            </span>
            <span className="opacity-45">·</span>
            <span>Hs {seaState.significantWaveHeight.toFixed(2)} m</span>
            {vesselControls.cruiseEnabled && (
              <>
                <span className="opacity-45">·</span>
                <span className="font-sans text-[#7CD6FA]">Otomatik Seyir</span>
              </>
            )}
          </div>
        </div>

        {/* TOP-CENTER WHISPER-QUIET NAUTICAL HEADING COMPASS */}
        {(() => {
          const hdg = Math.round(((vesselTelemetry.headingDeg % 360) + 360) % 360);
          const cardinals = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'];
          const cardLabel = cardinals[Math.round(hdg / 45) % 8];
          const buoy = vesselTelemetry.nearestBuoy;
          return (
            <div
              className="hidden md:flex flex-col items-center text-[11px] font-mono tabular-nums text-[#E8F0F8]/88"
              style={{ textShadow: '0 1px 10px rgba(0,0,0,0.78)' }}
            >
              <div className="flex items-center gap-2 tracking-wider">
                <span className="opacity-45">─</span>
                <span className="text-[#F4F7FA] font-semibold">
                  {String(hdg).padStart(3, '0')}° {cardLabel}
                </span>
                <span className="opacity-45">─</span>
              </div>
              {buoy && (
                <div className="mt-0.5 text-[10px] text-[#B9CADB]/82">
                  Şamandıra {buoy.label} · {Math.round(buoy.bearingDeg)}° ·{' '}
                  {Math.round(buoy.distanceMeters)} m
                </div>
              )}
            </div>
          );
        })()}

        {/* Quiet ephemeral toast notification (top-right, only appears briefly on action) */}
        <div className="min-w-[1px] flex justify-end">
          {statusMessage && (
            <div className="pointer-events-auto px-3 py-1.5 rounded-lg bg-[#0B131E]/92 border border-white/14 text-[11px] text-[#E6EFF7] shadow-lg">
              {statusMessage}
            </div>
          )}
        </div>
      </header>

      {/* FLOATING 10-MINUTE SEA CONDITIONS DIAGNOSTIC SPARKLINE PANEL */}
      <FloatingDiagnosticPanel
        history={seaConditionHistory}
        visible={diagnosticPanelVisible}
        onClose={onToggleDiagnosticPanel}
        onClearHistory={onClearSeaHistory}
      />

      {/* BOTTOM-CENTER SERENE ZEN DOCK & COLLAPSIBLE OCEAN STUDIO DRAWER */}
      <div className="flex flex-col items-center gap-2">
        {/* Expanded Collapsible Drawer */}
        {drawerOpen && (
          <section className="pointer-events-auto w-full max-w-[740px] rounded-2xl bg-[#0A111A]/94 border border-white/12 shadow-[0_18px_55px_rgba(0,0,0,0.62)] overflow-hidden">
            {/* Tab Navigation Header */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10">
              <div className="flex items-center gap-1 overflow-x-auto">
                {(
                  [
                    { id: 'vessels', label: 'Tekneler', icon: Ship },
                    { id: 'presets', label: 'Deniz Ortamı', icon: Waves },
                    { id: 'sea', label: 'Dalga & Hava', icon: Sliders },
                    { id: 'optics', label: 'Optik & Gökyüzü', icon: Sun },
                    { id: 'camera', label: 'Kamera & Ses', icon: Camera },
                    { id: 'lab', label: 'Laboratuvar', icon: Activity },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const isActive = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveTab(id)}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                        isActive
                          ? 'bg-[#5AC8FA]/18 text-[#F4F7FA] border border-[#5AC8FA]/35'
                          : 'text-[#9AA8B8] hover:text-[#E6EFF7] hover:bg-white/5 border border-transparent'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Paneli Kapat"
                className="p-1.5 rounded-lg text-[#9AA8B8] hover:text-white hover:bg-white/8 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tab Content Body */}
            <div className="max-h-[46vh] overflow-y-auto p-4 text-[#E6EFF7]">
              {/* TAB 1: TEKNELER (BOAT SELECTOR & ZEN CRUISE) */}
              {activeTab === 'vessels' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {VESSEL_CATALOG.map((vessel) => {
                      const active = vesselControls.selectedVesselId === vessel.id;
                      const locked = careerSelectable ? !careerSelectable(vessel.id) : false;
                      return (
                        <button
                          key={vessel.id}
                          type="button"
                          onClick={() => onSelectVessel(vessel.id)}
                          disabled={locked}
                          title={locked?'Seyir defteri → Kaptan işletmesi: tekne pazarı veya aktif sözleşme':undefined}
                          className={`text-left p-3.5 rounded-xl border transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                            active
                              ? 'bg-[#5AC8FA]/14 border-[#5AC8FA]/45'
                              : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[13px] font-semibold text-[#F4F7FA]">
                              {vessel.name}
                            </span>
                            <span className="text-[10px] font-mono text-[#7CD6FA]">
                              {active ? 'Seçili' : locked ? 'Kilitli' : 'Seç'}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#9AA8B8]">{vessel.subtitle}</p>
                          <div className="mt-2.5 flex items-center gap-3 text-[10px] font-mono tabular-nums text-[#C4D1DE]">
                            <span>Boy {vessel.lengthMeters.toFixed(1)} m</span>
                            <span className="opacity-40">·</span>
                            <span>{(vessel.id === 'motor_yacht' || vessel.id === 'sloop' || vessel.id === 'fishing_vessel' || vessel.id === 'tugboat' || vessel.id === 'superyacht' || vessel.id === 'mega_yacht' || vessel.id === 'patrol_vessel' || vessel.id === 'container_feeder' || vessel.id.startsWith('damen_')) ? 'Hedef sınır' : 'Azami'} {vessel.maxSpeedKnots} kt</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {vesselControls.selectedVesselId === 'sloop' && <p className="text-xs text-[#9AA8B8]">Yelkenler rüzgârla hareket eder. W/S yardımcı motor; A/D dümen. Dalga &amp; Hava sekmesinde iskota, oto-trim ve yelken aç/topla ayarları bulunur. Rüzgâra doğrudan karşı seyirde yelken itişi yoktur.</p>}
                  {vesselControls.selectedVesselId === 'fishing_vessel' && <p className="text-xs text-[#9AA8B8]">Balık tutmak için gazı kapat, 3–80 m derinlikte dur ve Seyir defteri → Balıkçılık ve dalış bölümünü aç. Ağ makaraları görsel donanımdır.</p>}
                  {vesselControls.selectedVesselId === 'tugboat' && <section className="space-y-2 rounded-lg border border-white/10 p-3 text-xs text-[#C4D1DE]" aria-label="Azimut kumandaları">
                    <p>W/S ileri-geri, A/D diferansiyel dönüş. Gaz sıfırken A/D ile yerinde dönüş. Space iki iticiyi durdurur.</p>
                    <button type="button" data-testid="tug-mode" aria-pressed={!!vesselControls.tugManual} className="rounded bg-slate-700 px-3 py-2" onClick={()=>onUpdateVessels({tugManual:!vesselControls.tugManual})}>{vesselControls.tugManual?'Bağımsız azimut · Açık':'Bağımsız azimut · Kapalı'}</button>
                    {vesselControls.tugManual && <>
                      <p>İki pervanenin yönü ve gücü ayrı ayrı ayarlanır. İleri = 0°, geri = ±180°.</p>
                      {(['Port','Starboard'] as const).map((side,i)=>{const angleKey=side==='Port'?'tugPortAngle':'tugStarboardAngle',powerKey=side==='Port'?'tugPortPower':'tugStarboardPower';return <div key={side} className="space-y-1">
                        <p>{i===0?'İskele':'Sancak'} · {Math.round(vesselControls[angleKey]??0)}° · %{Math.round((vesselControls[powerKey]??0)*100)}</p>
                        <label className="block">Yön<input aria-label={`${i===0?'İskele':'Sancak'} azimut yönü`} type="range" min={-180} max={180} step={1} value={vesselControls[angleKey]??0} onChange={e=>onUpdateVessels(i===0?{tugPortAngle:Number(e.target.value)}:{tugStarboardAngle:Number(e.target.value)})} className="w-full"/></label>
                        <label className="block">Güç<input aria-label={`${i===0?'İskele':'Sancak'} azimut gücü`} type="range" min={0} max={1} step={.01} value={vesselControls[powerKey]??0} onChange={e=>onUpdateVessels(i===0?{tugPortPower:Number(e.target.value)}:{tugStarboardPower:Number(e.target.value)})} className="w-full"/></label>
                      </div>;})}
                      <div className="grid grid-cols-3 gap-1">{([-1,1] as const).map(side=><button key={side} type="button" className="rounded bg-slate-700 p-2" onClick={()=>{const d=sidewaysTug(side);onUpdateVessels({tugPortAngle:d.port.angle*180/Math.PI,tugPortPower:d.port.power,tugStarboardAngle:d.starboard.angle*180/Math.PI,tugStarboardPower:d.starboard.power});}}>{side<0?'Yanal sol':'Yanal sağ'}</button>)}<button type="button" data-testid="tug-stop" className="rounded bg-slate-700 p-2" onClick={()=>onUpdateVessels({tugPortPower:0,tugStarboardPower:0})}>İticileri durdur</button></div>
                      <p>Yanal ayar sakin suda momenti yaklaşık dengeler. Çekme vinci görsel donanımdır; çekme halatı henüz aktif değildir.</p>
                    </>}
                  </section>}
                  {/* Zen Cruise & Helm Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/10">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-[12px] font-medium text-[#F4F7FA]">
                            Otomatik Huzurlu Seyir
                          </div>
                          <div className="text-[10px] text-[#8B9AA9]">
                            Tuşa basmadan sabit hızda dalgalarda ilerle
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateVessels({ cruiseEnabled: !vesselControls.cruiseEnabled })
                          }
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                            vesselControls.cruiseEnabled
                              ? 'bg-[#5AC8FA]/24 text-[#F4F7FA] border border-[#5AC8FA]/50'
                              : 'bg-white/6 text-[#B6C4D2] border border-white/10 hover:bg-white/10'
                          }`}
                        >
                          {vesselControls.cruiseEnabled ? 'Açık' : 'Kapalı'}
                        </button>
                      </div>

                      <SliderRow
                        label="Seyir Gaz Oranı"
                        value={vesselControls.cruiseThrottle * 100}
                        min={12}
                        max={100}
                        step={2}
                        unit="%"
                        decimals={0}
                        onChange={(pct) =>
                          onUpdateVessels({
                            cruiseThrottle: pct / 100,
                            cruiseEnabled: true,
                          })
                        }
                      />

                      <SliderRow
                        label="Deniz Suyu Yoğunluğu"
                        value={vesselControls.seawaterDensity}
                        min={995}
                        max={1045}
                        step={1}
                        unit="kg/m³"
                        decimals={0}
                        onChange={(val) => onUpdateVessels({ seawaterDensity: val })}
                      />

                      <div className="flex items-center justify-between pt-2 border-t border-white/10">
                        <div>
                          <div className="text-[12px] font-medium text-[#F4F7FA]">
                            Navigasyon Şamandıraları
                          </div>
                          <div className="text-[10px] text-[#8B9AA9]">
                            Dalgalarda yüzen {navigationBuoyCount} kalıcı deniz şamandırası
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={onToggleNavigationBuoys}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                            navigationBuoysVisible
                              ? 'bg-[#5AC8FA]/24 text-[#F4F7FA] border border-[#5AC8FA]/50'
                              : 'bg-white/6 text-[#B6C4D2] border border-white/10 hover:bg-white/10'
                          }`}
                        >
                          {navigationBuoysVisible ? 'Açık' : 'Kapalı'}
                        </button>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-white/10">
                        <div>
                          <div className="text-[12px] font-medium text-[#F4F7FA]">
                            Deniz Yaşamı (Yunus & Martılar)
                          </div>
                          <div className="text-[10px] text-[#8B9AA9]">
                            Süzülen martı sürüsü ve sıçrayan yunuslar
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={onToggleMarineWildlife}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                            marineWildlifeVisible
                              ? 'bg-[#5AC8FA]/24 text-[#F4F7FA] border border-[#5AC8FA]/50'
                              : 'bg-white/6 text-[#B6C4D2] border border-white/10 hover:bg-white/10'
                          }`}
                        >
                          {marineWildlifeVisible ? 'Açık' : 'Kapalı'}
                        </button>
                      </div>
                    </div>

                    {/* Live Vessel Hydrodynamic Telemetry */}
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/8">
                          <div className="text-[10px] text-[#8B9AA9]">Hız</div>
                          <div className="text-[14px] font-mono tabular-nums text-[#F4F7FA]">
                            {vesselTelemetry.speedKnots.toFixed(1)} kt
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/8">
                          <div className="text-[10px] text-[#8B9AA9]">Rota</div>
                          <div className="text-[14px] font-mono tabular-nums text-[#F4F7FA]">
                            {Math.round(vesselTelemetry.headingDeg)}°
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/8">
                          <div className="text-[10px] text-[#8B9AA9]">Yunuslama (Pitch)</div>
                          <div className="text-[13px] font-mono tabular-nums text-[#D4E0EC]">
                            {vesselTelemetry.pitchDeg.toFixed(1)}°
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/8">
                          <div className="text-[10px] text-[#8B9AA9]">Yatış (Roll)</div>
                          <div className="text-[13px] font-mono tabular-nums text-[#D4E0EC]">
                            {vesselTelemetry.rollDeg.toFixed(1)}°
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateVessels({
                              chaseCamera: !vesselControls.chaseCamera,
                              drivingVessel: !vesselControls.chaseCamera
                                ? true
                                : vesselControls.drivingVessel,
                            })
                          }
                          className="flex-1 px-2.5 py-1.5 rounded-lg text-[11px] bg-white/6 hover:bg-white/10 border border-white/10 text-[#E6EFF7] transition cursor-pointer"
                        >
                          {vesselControls.chaseCamera ? 'Takip Kamerası Açık' : 'Tekneyi Takip Et'}
                        </button>
                        <button
                          type="button"
                          onClick={onResetCameraOrbit}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] bg-white/6 hover:bg-white/10 border border-white/10 text-[#C4D1DE] transition cursor-pointer"
                        >
                          Açıyı Sıfırla
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: DENİZ ORTAMI (ALL 10 PRESETS + CUSTOM SAVE/IMPORT) */}
              {activeTab === 'presets' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {SEA_STATE_PRESETS.map((preset) => {
                      const active = seaState.presetId === preset.presetId;
                      return (
                        <button
                          key={preset.presetId}
                          type="button"
                          onClick={() => onSelectPreset(preset)}
                          className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
                            active
                              ? 'bg-[#5AC8FA]/16 border-[#5AC8FA]/45 text-[#F4F7FA]'
                              : 'bg-white/[0.03] border-white/10 text-[#C8D4E0] hover:border-white/25'
                          }`}
                        >
                          <div className="text-[11px] font-medium truncate">{preset.name}</div>
                          <div className="mt-1 text-[10px] font-mono tabular-nums text-[#8B9AA9]">
                            Hs {preset.significantWaveHeight.toFixed(2)}m · {preset.windSpeed.toFixed(0)} m/s
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {savedPresets.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-white/10">
                      <div className="text-[11px] font-medium text-[#9AA8B8]">Kayıtlı Ortamlar</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {savedPresets.map((preset) => (
                          <div
                            key={preset.presetId}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/[0.03] border border-white/10"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectPreset(preset)}
                              className="text-left text-[11px] text-[#E6EFF7] hover:text-[#7CD6FA] truncate cursor-pointer"
                            >
                              {preset.name}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeletePreset(preset.presetId)}
                              aria-label="Sil"
                              className="p-1 text-[#8B9AA9] hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                    <form onSubmit={handleSavePresetSubmit} className="flex flex-1 min-w-[200px] gap-1.5">
                      <input
                        type="text"
                        value={presetNameInput}
                        onChange={(e) => setPresetNameInput(e.target.value)}
                        placeholder="Yeni deniz ortamı adı..."
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/12 text-[11px] text-[#F4F7FA] placeholder:text-[#7C8C9C] focus:outline-none focus:border-[#5AC8FA]/50"
                      />
                      <button
                        type="submit"
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#5AC8FA]/18 border border-[#5AC8FA]/35 text-[11px] text-[#F4F7FA] hover:bg-[#5AC8FA]/28 transition cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>Kaydet</span>
                      </button>
                    </form>
                    <button
                      type="button"
                      onClick={onExportJson}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/6 border border-white/10 text-[11px] text-[#D0DCE8] hover:bg-white/10 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Dışa Aktar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => importInputRef.current?.click()}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/6 border border-white/10 text-[11px] text-[#D0DCE8] hover:bg-white/10 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>İçe Aktar</span>
                    </button>
                    <button
                      type="button"
                      onClick={onResetDefaults}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/6 border border-white/10 text-[11px] text-[#D0DCE8] hover:bg-white/10 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Sıfırla</span>
                    </button>
                    <input
                      ref={importInputRef}
                      type="file"
                      accept="application/json"
                      onChange={handleImportFile}
                      className="hidden"
                    />
                  </div>
                </div>
              )}

              {/* TAB 3: DALGA & HAVA (WIND FIELD CONTROLLER, SLOOP SAIL PHYSICS, SPECTRUM & WEATHER) */}
              {activeTab === 'sea' && (
                <div className="space-y-4">
                  {/* Interactive Wind Field Controller & Sloop Sail Aerodynamics */}
                  {(() => {
                    const sail = vesselTelemetry.sailAero;
                    const windKt = windFieldConfig.speed * 1.943844;
                    const crestAxisDeg = Math.round((windFieldConfig.directionDeg + 90) % 360);
                    return (
                      <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Wind className="w-4 h-4 text-[#7CD6FA]" />
                            <span className="text-[12px] font-medium text-[#F4F7FA]">
                              Rüzgar Alanı &amp; Yelken Fiziği
                            </span>
                            <span className="text-[10px] font-mono tabular-nums text-[#7CD6FA]">
                              {windFieldConfig.speed.toFixed(1)} m/s ({windKt.toFixed(1)} kt) ·{' '}
                              {Math.round(windFieldConfig.directionDeg)}°
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateWindField({
                                  alignWaveCrests: !windFieldConfig.alignWaveCrests,
                                })
                              }
                              title="Dalga sırtlarını rüzgar yönüne dik hizala"
                              className={`px-2 py-1 rounded-lg text-[10px] border transition cursor-pointer ${
                                windFieldConfig.alignWaveCrests
                                  ? 'bg-[#5AC8FA]/18 border-[#5AC8FA]/45 text-[#F4F7FA]'
                                  : 'bg-white/5 border-white/10 text-[#9AA8B8] hover:text-white'
                              }`}
                            >
                              Dalga Sırtı Kilidi {windFieldConfig.alignWaveCrests ? 'Açık' : 'Kapalı'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateWindField({
                                  ...(vesselControls.selectedVesselId === 'sloop' ? {sloopSailsDeployed: windFieldConfig.sloopSailsDeployed === false} : {sailPhysicsEnabled: !windFieldConfig.sailPhysicsEnabled}),
                                })
                              }
                              title="Sloop yelken itki ve yatış (heeling) kuvvetlerini tekneye uygula"
                              className={`px-2 py-1 rounded-lg text-[10px] border transition cursor-pointer ${
                                (vesselControls.selectedVesselId === 'sloop' ? windFieldConfig.sloopSailsDeployed !== false : windFieldConfig.sailPhysicsEnabled)
                                  ? 'bg-[#F5B971]/22 border-[#F5B971]/50 text-[#F4F7FA]'
                                  : 'bg-white/5 border-white/10 text-[#9AA8B8] hover:text-white'
                              }`}
                            >
                              {vesselControls.selectedVesselId === 'sloop' ? (windFieldConfig.sloopSailsDeployed === false ? 'Yelkenleri aç' : 'Yelkenleri topla') : `Sloop Yelken Kuvveti ${windFieldConfig.sailPhysicsEnabled ? 'Aktif' : 'Önizleme'}`}
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-[104px_1fr] gap-3 items-center">
                          {/* Compact Wind & Wave Crest Orientation Compass */}
                          <div className="flex flex-col items-center justify-center p-2 rounded-lg bg-[#08101A] border border-white/10">
                            <svg
                              viewBox="0 0 84 84"
                              className="w-[78px] h-[78px]"
                              aria-label="Rüzgar ve Dalga Sırtı Yönü"
                            >
                              <circle
                                cx="42"
                                cy="42"
                                r="35"
                                fill="none"
                                stroke="rgba(255,255,255,0.14)"
                                strokeWidth="1"
                              />
                              <text
                                x="42"
                                y="11"
                                textAnchor="middle"
                                fill="rgba(180,198,216,0.75)"
                                fontSize="7"
                                fontFamily="monospace"
                              >
                                0°
                              </text>
                              <text
                                x="74"
                                y="44"
                                textAnchor="middle"
                                fill="rgba(180,198,216,0.55)"
                                fontSize="7"
                                fontFamily="monospace"
                              >
                                90°
                              </text>
                              {/* Wave crest parallel lines (perpendicular to wind propagation) */}
                              <g transform={`rotate(${windFieldConfig.directionDeg - 90} 42 42)`}>
                                <line
                                  x1="28"
                                  y1="20"
                                  x2="28"
                                  y2="64"
                                  stroke="rgba(90,200,250,0.28)"
                                  strokeWidth="1.4"
                                  strokeDasharray="3 2"
                                />
                                <line
                                  x1="56"
                                  y1="20"
                                  x2="56"
                                  y2="64"
                                  stroke="rgba(90,200,250,0.28)"
                                  strokeWidth="1.4"
                                  strokeDasharray="3 2"
                                />
                                {/* Wind propagation arrow */}
                                <line
                                  x1="18"
                                  y1="42"
                                  x2="64"
                                  y2="42"
                                  stroke="#7CD6FA"
                                  strokeWidth="2.2"
                                  strokeLinecap="round"
                                />
                                <polygon points="68,42 59,37 61,42 59,47" fill="#7CD6FA" />
                              </g>
                              <circle cx="42" cy="42" r="2.2" fill="#F4F7FA" />
                            </svg>
                            <div className="mt-1 text-[9px] font-mono tabular-nums text-[#8B9AA9] text-center">
                              Sırt {crestAxisDeg}°
                            </div>
                          </div>

                          {/* Wind Field Controls */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
                            <SliderRow
                              label="Rüzgar Hızı"
                              value={windFieldConfig.speed}
                              min={0.4}
                              max={34}
                              step={0.2}
                              unit="m/s"
                              decimals={1}
                              onChange={(v) => onUpdateWindField({ speed: v })}
                            />
                            <SliderRow
                              label="Rüzgar Yönü"
                              value={windFieldConfig.directionDeg}
                              min={0}
                              max={360}
                              step={1}
                              unit="°"
                              decimals={0}
                              onChange={(v) => onUpdateWindField({ directionDeg: v })}
                            />
                            <SliderRow
                              label="Sağanak Şiddeti (Gust)"
                              value={windFieldConfig.gustIntensity * 100}
                              min={0}
                              max={100}
                              step={2}
                              unit="%"
                              decimals={0}
                              onChange={(pct) => onUpdateWindField({ gustIntensity: pct / 100 })}
                            />
                            <SliderRow
                              label="Rüzgar Türbülansı"
                              value={windFieldConfig.turbulence * 100}
                              min={0}
                              max={100}
                              step={2}
                              unit="%"
                              decimals={0}
                              onChange={(pct) => onUpdateWindField({ turbulence: pct / 100 })}
                            />
                          </div>
                        </div>

                        {/* Sloop Sail Trim & Live Aerodynamic Telemetry */}
                        <div className="pt-2.5 border-t border-white/10 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 items-end">
                            <SliderRow
                              label={
                                windFieldConfig.autoTrimSail
                                  ? 'Iskota Trimi (Oto-Trim Aktif)'
                                  : 'Sloop Iskota Trimi (Sheet Trim)'
                              }
                              value={windFieldConfig.sailSheetTrim * 100}
                              min={0}
                              max={100}
                              step={1}
                              unit="%"
                              decimals={0}
                              onChange={(pct) =>
                                onUpdateWindField({
                                  sailSheetTrim: pct / 100,
                                  autoTrimSail: false,
                                })
                              }
                            />
                            <div className="flex items-center justify-between gap-2">
                              {vesselControls.selectedVesselId === 'sloop' ? <span className="text-[11px] text-[#9AA8B8]">86 m² sabit yelken alanı</span> : <SliderRow
                                label="Yelken Alanı"
                                value={windFieldConfig.sloopSailArea}
                                min={10}
                                max={42}
                                step={1}
                                unit="m²"
                                decimals={0}
                                onChange={(v) => onUpdateWindField({ sloopSailArea: v })}
                              />}
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateWindField({
                                    autoTrimSail: !windFieldConfig.autoTrimSail,
                                  })
                                }
                                className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[10px] border transition cursor-pointer ${
                                  windFieldConfig.autoTrimSail
                                    ? 'bg-[#5AC8FA]/20 border-[#5AC8FA]/45 text-[#F4F7FA]'
                                    : 'bg-white/5 border-white/10 text-[#9AA8B8] hover:text-white'
                                }`}
                              >
                                Oto-Trim
                              </button>
                            </div>
                          </div>

                          {sail && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-mono tabular-nums">
                              <div className="p-2 rounded-lg bg-[#08101A]/85 border border-white/8">
                                <div className="font-sans text-[9px] text-[#8B9AA9]">
                                  Zahiri Rüzgar (AW)
                                </div>
                                <div className="text-[#E8F1F8] mt-0.5">
                                  {sail.apparentWindKnots.toFixed(1)} kt ·{' '}
                                  {Math.round(sail.apparentWindAngleDeg)}°
                                </div>
                                <div className="font-sans text-[9px] text-[#7CD6FA] truncate">
                                  {POINT_OF_SAIL_TR[sail.pointOfSail]}
                                </div>
                              </div>
                              <div className="p-2 rounded-lg bg-[#08101A]/85 border border-white/8">
                                <div className="font-sans text-[9px] text-[#8B9AA9]">
                                  Bumba / Hücum Açısı
                                </div>
                                <div className="text-[#E8F1F8] mt-0.5">
                                  {Math.round(sail.boomAngleDeg)}° · AoA{' '}
                                  {Math.round(sail.angleOfAttackDeg)}°
                                </div>
                                <div className="font-sans text-[9px] text-[#9AA8B8]">
                                  Verim {Math.round(sail.sailEfficiency * 100)}% · Çırpınma{' '}
                                  {Math.round(sail.luffingIntensity * 100)}%
                                </div>
                              </div>
                              <div className="p-2 rounded-lg bg-[#08101A]/85 border border-white/8">
                                <div className="font-sans text-[9px] text-[#8B9AA9]">
                                  Yelken İtkisi / Sürüklenme
                                </div>
                                <div className="text-[#E8F1F8] mt-0.5">
                                  {Math.round(sail.drivingForceN)} N
                                </div>
                                <div className="font-sans text-[9px] text-[#9AA8B8]">
                                  Gövde Rüzgarı {Math.round(sail.hullWindDragN)} N
                                </div>
                              </div>
                              <div className="p-2 rounded-lg bg-[#08101A]/85 border border-white/8">
                                <div className="font-sans text-[9px] text-[#8B9AA9]">
                                  Yatış Momenti / Roll
                                </div>
                                <div className="text-[#E8F1F8] mt-0.5">
                                  {Math.round(sail.heelingMomentNm)} N·m
                                </div>
                                <div className="font-sans text-[9px] text-[#F5B971]">
                                  Yatış {vesselTelemetry.rollDeg.toFixed(1)}°
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                    <SliderRow
                      label="Anlamlı Dalga Yüksekliği (Hs)"
                      value={seaState.significantWaveHeight}
                      min={0.05}
                      max={9.5}
                      step={0.05}
                      unit="m"
                      onChange={(v) => onUpdateSeaState({ significantWaveHeight: v })}
                    />
                  <SliderRow
                    label="Tepe Dalga Periyodu (Tp)"
                    value={seaState.peakWavePeriod}
                    min={2.2}
                    max={17.5}
                    step={0.1}
                    unit="s"
                    decimals={1}
                    onChange={(v) => onUpdateSeaState({ peakWavePeriod: v })}
                  />
                  <SliderRow
                    label="Dalga Keskinliği (Choppiness)"
                    value={seaState.choppiness}
                    min={0}
                    max={1.85}
                    step={0.05}
                    onChange={(v) => onUpdateSeaState({ choppiness: v })}
                  />
                  <SliderRow
                    label="Su Derinliği"
                    value={seaState.waterDepth}
                    min={2.5}
                    max={1200}
                    step={1}
                    unit="m"
                    decimals={0}
                    onChange={(v) => onUpdateSeaState({ waterDepth: v })}
                  />
                  <SliderRow
                    label="Solugan (Swell) Yüksekliği"
                    value={seaState.swellHeight}
                    min={0}
                    max={3.8}
                    step={0.05}
                    unit="m"
                    onChange={(v) => onUpdateSeaState({ swellHeight: v })}
                  />
                  <SliderRow
                    label="Solugan Periyodu"
                    value={seaState.swellPeriod}
                    min={6}
                    max={18}
                    step={0.2}
                    unit="s"
                    decimals={1}
                    onChange={(v) => onUpdateSeaState({ swellPeriod: v })}
                  />
                  <SliderRow
                    label="Köpük Yoğunluğu"
                    value={seaState.foamIntensity}
                    min={0}
                    max={2.0}
                    step={0.05}
                    onChange={(v) => onUpdateSeaState({ foamIntensity: v })}
                  />
                  <SliderRow
                    label="Köpük Kalıcılığı"
                    value={seaState.foamPersistence}
                    min={0.1}
                    max={0.96}
                    step={0.02}
                    onChange={(v) => onUpdateSeaState({ foamPersistence: v })}
                  />
                  <SliderRow
                    label="Bulut Örtüsü"
                    value={seaState.cloudCoverage}
                    min={0}
                    max={1}
                    step={0.02}
                    onChange={(v) => onUpdateSeaState({ cloudCoverage: v })}
                  />
                  <SliderRow
                    label="Yağmur Yoğunluğu"
                    value={seaState.rainIntensity}
                    min={0}
                    max={1}
                    step={0.02}
                    onChange={(v) => onUpdateSeaState({ rainIntensity: v })}
                  />
                  <SliderRow
                    label="Deniz Sisi"
                    value={seaState.seaMist}
                    min={0}
                    max={1}
                    step={0.02}
                    onChange={(v) => onUpdateSeaState({ seaMist: v })}
                  />
                  <SliderRow
                    label="Su Berraklığı (Water Clarity)"
                    value={seaState.waterClarity * 100}
                    min={0}
                    max={100}
                    step={1}
                    unit={`% · ${absorptionLengthFromClarity(seaState.waterClarity).toFixed(1)}m`}
                    decimals={0}
                    onChange={(pct) => {
                      const c = pct / 100;
                      onUpdateSeaState({
                        waterClarity: c,
                        turbidity: turbidityFromClarity(c),
                      });
                    }}
                  />
                    <SliderRow
                      label="Simülasyon Hızı"
                      value={seaState.simulationSpeed}
                      min={0}
                      max={2.2}
                      step={0.05}
                      unit="x"
                      onChange={(v) => onUpdateSeaState({ simulationSpeed: v })}
                    />
                  </div>
                </div>
              )}

              {/* TAB 4: OPTİK & GÖKYÜZÜ (JERLOV OPTICS + TIME-OF-DAY CLOCK) */}
              {activeTab === 'optics' && (
                <div className="space-y-4">
                  {/* Diurnal Time-of-Day Clock Panel */}
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-medium text-[#F4F7FA]">
                          Gün Saati & Aydınlatma
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-[#7CD6FA]">
                          {formatClockHours(timeClock.hours)} · {PHASE_TR[timeClock.phase]}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={onToggleAutoTimeOfDay}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] border transition cursor-pointer ${
                            timeClock.autoCycleEnabled
                              ? 'bg-[#5AC8FA]/18 border-[#5AC8FA]/40 text-[#F4F7FA]'
                              : 'bg-white/6 border-white/10 text-[#B4C2D0]'
                          }`}
                        >
                          {timeClock.autoCycleEnabled ? (
                            <Pause className="w-3 h-3" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          <span>{timeClock.autoCycleEnabled ? 'Otomatik' : 'Manuel'}</span>
                        </button>
                        {CLOCK_SPEED_OPTIONS.map((spd) => (
                          <button
                            key={spd}
                            type="button"
                            onClick={() => onTimeOfDaySpeed(spd)}
                            className={`px-2 py-1 rounded-lg text-[10px] font-mono transition cursor-pointer ${
                              timeClock.cycleSpeedMultiplier === spd
                                ? 'bg-[#5AC8FA]/22 text-white border border-[#5AC8FA]/40'
                                : 'bg-white/5 text-[#9AA8B8] border border-white/10 hover:text-white'
                            }`}
                          >
                            {spd}x
                          </button>
                        ))}
                      </div>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={23.95}
                      step={0.05}
                      value={timeClock.hours}
                      onChange={(e) => onManualTimeOfDay(parseFloat(e.target.value))}
                      className="w-full h-1.5 rounded-lg appearance-none cursor-pointer bg-white/12 accent-[#F5B971]"
                    />

                    <div className="grid grid-cols-4 gap-1.5">
                      {DIURNAL_PRESET_BUTTONS.map(({ id, label, hours, icon: Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onManualTimeOfDay(hours)}
                          className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] border transition cursor-pointer ${
                            timeClock.phase === id
                              ? 'bg-[#F5B971]/16 border-[#F5B971]/40 text-[#F4F7FA]'
                              : 'bg-white/[0.03] border-white/10 text-[#A8B6C6] hover:text-white'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Jerlov Water Optical Profiles */}
                  <div className="space-y-2">
                    <div className="text-[11px] text-[#9AA8B8]">Su Optik Profili (Jerlov)</div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                      {(Object.keys(WATER_OPTICAL_PROFILES) as WaterOpticalType[]).map((wType) => {
                        const prof = WATER_OPTICAL_PROFILES[wType];
                        const active = seaState.waterType === wType;
                        return (
                          <button
                            key={wType}
                            type="button"
                            onClick={() =>
                              onUpdateSeaState({
                                waterType: wType,
                                waterClarity: prof.defaultClarity,
                                turbidity: prof.defaultTurbidity,
                                ior: prof.ior,
                              })
                            }
                            className={`px-2 py-2 rounded-lg text-left border transition cursor-pointer ${
                              active
                                ? 'bg-[#5AC8FA]/18 border-[#5AC8FA]/45 text-[#F4F7FA]'
                                : 'bg-white/[0.03] border-white/10 text-[#B2C0CE] hover:border-white/25'
                            }`}
                          >
                            <div className="text-[11px] font-medium truncate">{prof.label}</div>
                            <div className="text-[9px] font-mono text-[#8B9AA9]">
                              {prof.jerlovClass}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Water Clarity — Turbidity & Underwater Absorption Length Controller */}
                  {(() => {
                    const optics = resolveWaterClarityOptics(seaState);
                    const clarityPct = Math.round(optics.clarity * 100);
                    const clarityTier =
                      optics.clarity >= 0.82
                        ? 'Kristal Tropikal'
                        : optics.clarity >= 0.56
                          ? 'Berrak Açık Deniz'
                          : optics.clarity >= 0.28
                            ? 'Yarı Bulanık Kıyı'
                            : 'Bulanık Kıyı Suyu';
                    const quickPresets: {
                      label: string;
                      clarity: number;
                      waterType: WaterOpticalType;
                    }[] = [
                      { label: 'Bulanık Kıyı', clarity: 0.08, waterType: 'turbid_harbor' },
                      { label: 'Kıyı Yeşili', clarity: 0.36, waterType: 'coastal_green' },
                      { label: 'Akdeniz', clarity: 0.76, waterType: 'mediterranean' },
                      { label: 'Kristal Tropikal', clarity: 0.96, waterType: 'tropical' },
                    ];
                    return (
                      <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[12px] font-medium text-[#F4F7FA]">
                              Su Berraklığı (Water Clarity)
                            </span>
                            <span className="text-[10px] text-[#7CD6FA]">{clarityTier}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] font-mono tabular-nums text-[#C8D6E4]">
                            <span>{clarityPct}%</span>
                            <span className="opacity-40">·</span>
                            <span title="Beer-Lambert soğurma uzunluğu">
                              Lₐ {optics.absorptionLength.toFixed(1)} m
                            </span>
                            <span className="opacity-40">·</span>
                            <span>Bulanıklık {Math.round(optics.effectiveTurbidity * 100)}%</span>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.01}
                            value={seaState.waterClarity}
                            onChange={(e) => {
                              const c = parseFloat(e.target.value);
                              onUpdateSeaState({
                                waterClarity: c,
                                turbidity: turbidityFromClarity(c),
                              });
                            }}
                            className="w-full h-1.5 rounded-lg appearance-none cursor-pointer bg-gradient-to-r from-[#5c6d49] via-[#1c6b78] to-[#3cd4e8] accent-[#7CD6FA]"
                          />
                          <div className="flex items-center justify-between text-[9px] text-[#8B9AA9]">
                            <span>Bulanık Kıyı (2.2 m)</span>
                            <span>Kristal Tropikal (36 m)</span>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                          {quickPresets.map((item) => {
                            const isNear = Math.abs(seaState.waterClarity - item.clarity) < 0.06;
                            return (
                              <button
                                key={item.label}
                                type="button"
                                onClick={() =>
                                  onUpdateSeaState({
                                    waterType: item.waterType,
                                    waterClarity: item.clarity,
                                    turbidity: turbidityFromClarity(item.clarity),
                                    ior: WATER_OPTICAL_PROFILES[item.waterType].ior,
                                  })
                                }
                                className={`py-1.5 px-2 rounded-lg text-[10px] border transition cursor-pointer ${
                                  isNear
                                    ? 'bg-[#5AC8FA]/18 border-[#5AC8FA]/45 text-[#F4F7FA]'
                                    : 'bg-white/[0.03] border-white/10 text-[#A8B6C6] hover:text-white hover:border-white/25'
                                }`}
                              >
                                {item.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                    <SliderRow
                      label="Güneş Yüksekliği"
                      value={seaState.sunElevation}
                      min={-12}
                      max={85}
                      step={0.5}
                      unit="°"
                      decimals={1}
                      onChange={(v) => onUpdateSeaState({ sunElevation: v })}
                    />
                    <SliderRow
                      label="Güneş Azimutu"
                      value={seaState.sunAzimuth}
                      min={0}
                      max={360}
                      step={1}
                      unit="°"
                      decimals={0}
                      onChange={(v) => onUpdateSeaState({ sunAzimuth: v })}
                    />
                    <SliderRow
                      label="Bulanıklık (Turbidity)"
                      value={seaState.turbidity}
                      min={0}
                      max={1}
                      step={0.02}
                      onChange={(v) => onUpdateSeaState({ turbidity: v })}
                    />
                    <SliderRow
                      label="Pozlama (Exposure)"
                      value={seaState.exposure}
                      min={0.45}
                      max={2.1}
                      step={0.02}
                      onChange={(v) => onUpdateSeaState({ exposure: v })}
                    />
                    <SliderRow
                      label="Kırılma İndisi (IOR)"
                      value={seaState.ior}
                      min={1.3}
                      max={1.42}
                      step={0.002}
                      decimals={3}
                      onChange={(v) => onUpdateSeaState({ ior: v })}
                    />
                    <div className="flex items-center justify-between pt-2">
                      <span className="text-[11px] text-[#A8B6C6]">Sığ Deniz Tabanı & Kostikler</span>
                      <button
                        type="button"
                        onClick={() => onUpdateSeaState({ seabedEnabled: !seaState.seabedEnabled })}
                        className={`px-3 py-1 rounded-lg text-[11px] border transition cursor-pointer ${
                          seaState.seabedEnabled
                            ? 'bg-[#5AC8FA]/20 border-[#5AC8FA]/45 text-white'
                            : 'bg-white/5 border-white/10 text-[#9AA8B8]'
                        }`}
                      >
                        {seaState.seabedEnabled ? 'Açık' : 'Kapalı'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: KAMERA & SES */}
              {activeTab === 'camera' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="text-[11px] text-[#9AA8B8]">Kamera Modu</div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateVessels({
                            vesselVisible: true,
                            chaseCamera: true,
                            drivingVessel: true,
                          })
                        }
                        className={`px-3 py-1.5 rounded-lg text-[11px] border transition cursor-pointer ${
                          vesselControls.chaseCamera
                            ? 'bg-[#5AC8FA]/20 border-[#5AC8FA]/45 text-[#F4F7FA]'
                            : 'bg-white/[0.03] border-white/10 text-[#A8B6C6] hover:text-white'
                        }`}
                      >
                        Tekne Takibi
                      </button>
                      {CAMERA_MODES.map((m) => {
                        const active = !vesselControls.chaseCamera && cameraSettings.mode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => onCameraMode(m.id)}
                            className={`px-3 py-1.5 rounded-lg text-[11px] border transition cursor-pointer ${
                              active
                                ? 'bg-[#5AC8FA]/20 border-[#5AC8FA]/45 text-[#F4F7FA]'
                                : 'bg-white/[0.03] border-white/10 text-[#A8B6C6] hover:text-white'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                    <SliderRow
                      label="Görüş Açısı (FOV)"
                      value={cameraSettings.fov}
                      min={28}
                      max={80}
                      step={1}
                      unit="°"
                      decimals={0}
                      onChange={onCameraFov}
                    />
                    <SliderRow
                      label="Serbest Kamera Yüksekliği"
                      value={cameraSettings.height}
                      min={-12}
                      max={120}
                      step={0.5}
                      unit="m"
                      decimals={1}
                      onChange={onCameraHeight}
                    />
                    <SliderRow
                      label="Deniz & Motor Ses Düzeyi"
                      value={audioSettings.volume * 100}
                      min={0}
                      max={100}
                      step={2}
                      unit="%"
                      decimals={0}
                      onChange={(pct) => onAudioVolume(pct / 100)}
                    />
                    <div className="flex items-center justify-between pt-2">
                      <span className="text-[11px] text-[#A8B6C6]">Doğal Dalga Salınımı</span>
                      <button
                        type="button"
                        onClick={() => onSubtleMotion(!cameraSettings.subtleMotion)}
                        className={`px-3 py-1 rounded-lg text-[11px] border transition cursor-pointer ${
                          cameraSettings.subtleMotion
                            ? 'bg-[#5AC8FA]/20 border-[#5AC8FA]/45 text-white'
                            : 'bg-white/5 border-white/10 text-[#9AA8B8]'
                        }`}
                      >
                        {cameraSettings.subtleMotion ? 'Açık' : 'Kapalı'}
                      </button>
                    </div>
                  </div>

                  {/* Quality & FFT Resolution */}
                  <div className="space-y-2 pt-2 border-t border-white/10">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-[#9AA8B8]">Grafik & FFT Kalitesi</span>
                      <button
                        type="button"
                        onClick={() => onDynamicScaleChange(!dynamicScale)}
                        className="text-[10px] text-[#8B9AA9] hover:text-white cursor-pointer"
                      >
                        Dinamik Ölçek: {dynamicScale ? 'Açık' : 'Kapalı'}
                      </button>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {(Object.keys(QUALITY_PROFILES) as QualityLevel[]).map((lvl) => {
                        const prof = QUALITY_PROFILES[lvl];
                        const disabled = lvl === 'cinematic' && !canUseCinematic;
                        const active = qualityLevel === lvl;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            disabled={disabled}
                            onClick={() => onQualityChange(lvl)}
                            className={`py-1.5 px-2 rounded-lg text-center border transition ${
                              disabled
                                ? 'opacity-40 cursor-not-allowed bg-white/[0.02] border-white/8 text-[#7C8C9C]'
                                : active
                                  ? 'bg-[#5AC8FA]/20 border-[#5AC8FA]/45 text-white cursor-pointer'
                                  : 'bg-white/[0.03] border-white/10 text-[#A8B6C6] hover:text-white cursor-pointer'
                            }`}
                          >
                            <div className="text-[11px] font-medium">{prof.label}</div>
                            <div className="text-[9px] font-mono text-[#8B9AA9]">
                              {prof.fftSize}²
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 6: LABORATUVAR (DIAGNOSTICS & VALIDATION SUITE) */}
              {activeTab === 'lab' && (
                <div className="space-y-4">
                  {diagnostics && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/8">
                        <div className="text-[10px] text-[#8B9AA9]">FPS</div>
                        <div className="text-[14px] font-mono tabular-nums text-[#F4F7FA]">
                          {diagnostics.fps.toFixed(0)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/8">
                        <div className="text-[10px] text-[#8B9AA9]">Kare (Ort / p95)</div>
                        <div className="text-[12px] font-mono tabular-nums text-[#E6EFF7]">
                          {diagnostics.avgFrameTimeMs.toFixed(1)} / {diagnostics.p95FrameTimeMs.toFixed(1)} ms
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/8">
                        <div className="text-[10px] text-[#8B9AA9]">FFT Grid</div>
                        <div className="text-[13px] font-mono tabular-nums text-[#E6EFF7]">
                          {diagnostics.fftSize}² × {diagnostics.cascadeCount}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/8">
                        <div className="text-[10px] text-[#8B9AA9]">Çizim Çağrısı</div>
                        <div className="text-[13px] font-mono tabular-nums text-[#E6EFF7]">
                          {diagnostics.drawCalls}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-white/10">
                    <div>
                      <div className="text-[12px] font-medium text-[#F4F7FA]">
                        Oşinografi & Fizik Doğrulama Paketi
                      </div>
                      <div className="text-[10px] text-[#8B9AA9]">
                        FFT Parseval, JONSWAP Hs, Dispersiyon, Arşimet Yüzdürme ve Cox–Munk testleri
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onRunValidation}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#5AC8FA]/18 border border-[#5AC8FA]/40 text-[11px] font-medium text-[#F4F7FA] hover:bg-[#5AC8FA]/28 transition cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Testleri Çalıştır</span>
                    </button>
                  </div>

                  {validationReport && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#9AA8B8]">
                        <span>
                          Sonuç: {validationReport.passedCount}/{validationReport.totalCount} geçti
                        </span>
                        <span>{validationReport.durationMs.toFixed(1)} ms</span>
                      </div>
                      {validationReport.checks.map((chk) => (
                        <div
                          key={chk.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white/[0.025] border border-white/8 text-[11px]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {chk.passed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            )}
                            <span className="truncate text-[#E6EFF7]">{chk.name}</span>
                          </div>
                          <span className="font-mono tabular-nums text-[10px] text-[#9AA8B8] shrink-0">
                            {chk.measured}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* COMPACT BOTTOM ZEN CONTROL STRIP */}
        <nav className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 px-2 py-1.5 rounded-2xl bg-[#0A111A]/90 border border-white/12 shadow-[0_12px_40px_rgba(0,0,0,0.48)]">
          {/* Expand / Collapse Ocean Controls */}
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-medium transition cursor-pointer ${
              drawerOpen
                ? 'bg-[#5AC8FA]/20 text-[#F4F7FA]'
                : 'text-[#DCE5EE] hover:bg-white/8 hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Ayarlar</span>
            {drawerOpen ? (
              <ChevronDown className="w-3 h-3 opacity-70" />
            ) : (
              <ChevronUp className="w-3 h-3 opacity-70" />
            )}
          </button>

          <div className="w-px h-4 bg-white/10" />

          {/* Boat Selector Shortcut */}
          <button
            type="button"
            onClick={() => openTab('vessels')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-medium transition cursor-pointer ${
              drawerOpen && activeTab === 'vessels'
                ? 'bg-[#5AC8FA]/20 text-[#F4F7FA]'
                : 'text-[#DCE5EE] hover:bg-white/8 hover:text-white'
            }`}
          >
            <Ship className="w-3.5 h-3.5 text-[#7CD6FA]" />
            <span>{selectedVessel.name}</span>
          </button>

          {/* 1-Click Zen Auto-Cruise Toggle */}
          <button
            type="button"
            onClick={() => onUpdateVessels({ cruiseEnabled: !vesselControls.cruiseEnabled })}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-medium transition cursor-pointer ${
              vesselControls.cruiseEnabled
                ? 'bg-[#5AC8FA]/22 text-[#F4F7FA] border border-[#5AC8FA]/35'
                : 'text-[#B8C6D4] hover:bg-white/8 hover:text-white border border-transparent'
            }`}
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>Otomatik Seyir</span>
          </button>

          <div className="w-px h-4 bg-white/10 hidden sm:block" />

          {/* Quick Time-of-Day Scrubber */}
          <div className="hidden sm:flex items-center gap-2 px-2">
            <button
              type="button"
              onClick={onToggleAutoTimeOfDay}
              title={timeClock.autoCycleEnabled ? 'Gün döngüsünü duraklat' : 'Gün döngüsünü başlat'}
              className="text-[#F5B971] hover:text-white transition cursor-pointer"
            >
              {timeClock.autoCycleEnabled ? (
                <Pause className="w-3 h-3" />
              ) : (
                <Play className="w-3 h-3" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={23.95}
              step={0.05}
              value={timeClock.hours}
              aria-label="Gün Saati"
              onChange={(e) => onManualTimeOfDay(parseFloat(e.target.value))}
              className="w-20 h-1 rounded-lg appearance-none cursor-pointer bg-white/15 accent-[#F5B971]"
            />
            <span className="text-[10px] font-mono tabular-nums text-[#C8D4E0] w-9">
              {formatClockHours(timeClock.hours)}
            </span>
          </div>

          <div className="w-px h-4 bg-white/10" />

          {/* Chase / Free Camera Toggle */}
          <button
            type="button"
            onClick={() =>
              onUpdateVessels({
                chaseCamera: !vesselControls.chaseCamera,
                drivingVessel: !vesselControls.chaseCamera ? true : vesselControls.drivingVessel,
              })
            }
            title="Takip / Serbest Kamera"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] transition cursor-pointer ${
              vesselControls.chaseCamera
                ? 'text-[#E6EFF7] hover:bg-white/8'
                : 'text-[#9AA8B8] hover:bg-white/8 hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span className="hidden md:inline">
              {vesselControls.chaseCamera ? 'Takip' : 'Serbest'}
            </span>
          </button>

          {/* Utility Icon Buttons */}
          <button
            type="button"
            onClick={onToggleDiagnosticPanel}
            title="Sea Trends (10m)"
            className={`p-1.5 rounded-xl transition cursor-pointer ${
              diagnosticPanelVisible
                ? 'bg-[#5AC8FA]/18 text-[#7CD6FA]'
                : 'text-[#B8C6D4] hover:text-white hover:bg-white/8'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleAudio}
            title="Deniz Sesi"
            className="p-1.5 rounded-xl text-[#B8C6D4] hover:text-white hover:bg-white/8 transition cursor-pointer"
          >
            {audioSettings.enabled && !audioSettings.muted ? (
              <Volume2 className="w-3.5 h-3.5 text-[#7CD6FA]" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onCaptureScreenshot}
            title="Ekran Görüntüsü"
            className="p-1.5 rounded-xl text-[#B8C6D4] hover:text-white hover:bg-white/8 transition cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleFullscreen}
            title="Tam Ekran"
            className="p-1.5 rounded-xl text-[#B8C6D4] hover:text-white hover:bg-white/8 transition cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onToggleUiHidden}
            title="Arayüzü Gizle (H)"
            className="p-1.5 rounded-xl text-[#B8C6D4] hover:text-white hover:bg-white/8 transition cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5" />
          </button>
        </nav>

        {/* Subtle Unboxed Control Hint when drawer is closed */}
        {!drawerOpen && (
          <div
            className="text-[10px] tracking-wide text-[#DCE5EE]/65"
            style={{ textShadow: '0 1px 8px rgba(0,0,0,0.85)' }}
          >
            WASD Yön · Space Dur · Fare Kamera · H Gizle
          </div>
        )}
      </div>
    </div>
  );
};
