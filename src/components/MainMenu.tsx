import { useState } from 'react';
import { FlaskConical, Play, RotateCcw, Settings as SettingsIcon, Ship, Waves } from 'lucide-react';
import { AudioSettings, QualityLevel } from '../engine/types';
import { GameMode } from '../game/types';

interface MainMenuProps {
  hasContinuableSave: boolean;
  qualityLevel: QualityLevel;
  audioSettings: AudioSettings;
  onContinue: () => void;
  onNewVoyage: () => void;
  onQuickStart: (mode: GameMode) => void;
  onOpenLaboratory: () => void;
  onQualityChange: (level: QualityLevel) => void;
  onToggleAudio: () => void;
  onAudioVolume: (vol: number) => void;
}

const QUALITY_LEVELS: QualityLevel[] = ['low', 'medium', 'high', 'ultra'];

/**
 * Adım 1 iskeleti: sinematik, minimalist ana menü. Oyun içi HUD/ayar panellerinden
 * ayrı, tam ekran bir giriş katmanı. Okyanus sahnesi arkada render edilmeye devam eder.
 */
export function MainMenu({
  hasContinuableSave,
  qualityLevel,
  audioSettings,
  onContinue,
  onNewVoyage,
  onQuickStart,
  onOpenLaboratory,
  onQualityChange,
  onToggleAudio,
  onAudioVolume,
}: MainMenuProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-gradient-to-b from-[#05090F]/55 via-[#05090F]/70 to-[#05090F]/92">
      <div className="w-full max-w-sm px-6">
        <div className="text-center mb-10">
          <p className="text-[11px] tracking-[0.35em] text-[#7CD6FA] font-medium">OCEAN.</p>
          <h1 className="text-2xl font-semibold text-[#F4F7FA] mt-1">Açık Deniz</h1>
        </div>

        <nav className="flex flex-col gap-2.5">
          <MenuButton
            icon={<Play className="w-4 h-4" />}
            label="Devam Et"
            primary
            disabled={!hasContinuableSave}
            onClick={onContinue}
          />
          <MenuButton
            icon={<RotateCcw className="w-4 h-4" />}
            label="Yeni Yolculuk"
            onClick={onNewVoyage}
          />
          <MenuButton
            icon={<Waves className="w-4 h-4" />}
            label="ZEN Modu"
            onClick={() => onQuickStart('zen')}
          />
          <MenuButton
            icon={<Ship className="w-4 h-4" />}
            label="Kaptan Kariyeri"
            onClick={() => onQuickStart('career')}
          />

          <div className="h-px bg-white/10 my-1.5" />

          <MenuButton
            icon={<FlaskConical className="w-4 h-4" />}
            label="Okyanus Laboratuvarı"
            onClick={onOpenLaboratory}
          />
          <MenuButton
            icon={<SettingsIcon className="w-4 h-4" />}
            label="Ayarlar"
            onClick={() => setSettingsOpen((prev) => !prev)}
          />
        </nav>

        {settingsOpen ? (
          <div className="mt-4 p-4 rounded-2xl bg-[#0e1520]/90 border border-white/12 backdrop-blur-sm">
            <p className="text-[10px] uppercase tracking-wider text-[#7E8EA0] mb-2.5">
              Grafik Kalitesi
            </p>
            <div className="grid grid-cols-4 gap-1.5 mb-4">
              {QUALITY_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => onQualityChange(level)}
                  className={`py-1.5 rounded-lg text-[10px] uppercase tracking-wide transition cursor-pointer ${
                    qualityLevel === level
                      ? 'bg-[#5AC8FA]/20 text-[#7CD6FA] border border-[#5AC8FA]/40'
                      : 'text-[#9AA8B8] border border-white/10 hover:bg-white/8'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>

            <p className="text-[10px] uppercase tracking-wider text-[#7E8EA0] mb-2.5">
              Deniz Sesi
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onToggleAudio}
                className={`px-3 py-1.5 rounded-lg text-[11px] transition cursor-pointer border ${
                  audioSettings.enabled && !audioSettings.muted
                    ? 'bg-[#5AC8FA]/18 text-[#7CD6FA] border-[#5AC8FA]/40'
                    : 'text-[#9AA8B8] border-white/10 hover:bg-white/8'
                }`}
              >
                {audioSettings.enabled && !audioSettings.muted ? 'Açık' : 'Kapalı'}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioSettings.volume}
                aria-label="Ses Düzeyi"
                onChange={(e) => onAudioVolume(parseFloat(e.target.value))}
                className="flex-1 h-1 rounded-lg appearance-none cursor-pointer bg-white/15 accent-[#7CD6FA]"
              />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function MenuButton({
  icon,
  label,
  onClick,
  primary,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center gap-3 px-4 py-3 rounded-2xl text-[13px] font-medium transition cursor-pointer ${
        disabled
          ? 'text-[#5A6676] bg-white/[0.03] cursor-not-allowed'
          : primary
            ? 'text-[#06121F] bg-[#F5B971] hover:bg-[#F7C688]'
            : 'text-[#E6EFF7] bg-white/[0.06] border border-white/10 hover:bg-white/[0.1]'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
