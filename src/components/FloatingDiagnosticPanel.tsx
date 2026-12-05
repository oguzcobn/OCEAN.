import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, GripHorizontal, RotateCcw, X } from 'lucide-react';
import { SeaConditionSample } from '../engine/types';

interface FloatingDiagnosticPanelProps {
  history: SeaConditionSample[];
  visible: boolean;
  onClose: () => void;
  onClearHistory: () => void;
}

interface MetricDescriptor {
  key: 'windSpeedMs' | 'waveHeightM' | 'stormIntensityPct';
  label: string;
  unit: string;
  decimals: number;
  stroke: string;
  gradientId: string;
  minFloor: number;
  minSpan: number;
  fixedMax?: number;
}

const METRICS: MetricDescriptor[] = [
  {
    key: 'windSpeedMs',
    label: 'Wind Speed',
    unit: 'm/s',
    decimals: 1,
    stroke: '#5AC8FA',
    gradientId: 'diag-grad-wind',
    minFloor: 0,
    minSpan: 4.0,
  },
  {
    key: 'waveHeightM',
    label: 'Wave Height',
    unit: 'm',
    decimals: 2,
    stroke: '#2DD4BF',
    gradientId: 'diag-grad-wave',
    minFloor: 0,
    minSpan: 0.8,
  },
  {
    key: 'stormIntensityPct',
    label: 'Storm Intensity',
    unit: '%',
    decimals: 0,
    stroke: '#F59E0B',
    gradientId: 'diag-grad-storm',
    minFloor: 0,
    minSpan: 25,
    fixedMax: 100,
  },
];

const TEN_MINUTES_MS = 10 * 60 * 1000;
const SVG_W = 244;
const SVG_H = 38;
const PAD_X = 2;
const PAD_Y = 4;

function formatAgeLabel(ageMs: number): string {
  const totalSec = Math.max(0, Math.round(ageMs / 1000));
  if (totalSec === 0) return 'Now';
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `-${secs}s`;
  if (secs === 0) return `-${mins}m`;
  return `-${mins}m ${String(secs).padStart(2, '0')}s`;
}

function formatAxisLabel(windowMs: number): string {
  const sec = Math.round(windowMs / 1000);
  if (sec < 60) return `-${sec}s`;
  const mins = sec / 60;
  return Number.isInteger(mins) ? `-${mins}m` : `-${mins.toFixed(1)}m`;
}

function classifyStormState(pct: number): string {
  if (pct < 20) return 'Calm';
  if (pct < 45) return 'Moderate';
  if (pct < 72) return 'Rough';
  return 'Storm';
}

export const FloatingDiagnosticPanel: React.FC<FloatingDiagnosticPanelProps> = ({
  history,
  visible,
  onClose,
  onClearHistory,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStateRef = useRef<{
    dragging: boolean;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  }>({
    dragging: false,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
  });

  // Smooth compositor-only dragging clamped to viewport bounds
  const handleDragStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        dragging: true,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: dragOffset.x,
        originY: dragOffset.y,
      };
    },
    [dragOffset.x, dragOffset.y]
  );

  const handleDragMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.dragging) return;
    const dx = e.clientX - dragStateRef.current.startClientX;
    const dy = e.clientY - dragStateRef.current.startClientY;
    const maxLeft = Math.max(0, window.innerWidth - 300);
    const maxDown = Math.max(0, window.innerHeight - 160);
    const nextX = Math.max(-maxLeft, Math.min(0, dragStateRef.current.originX + dx));
    const nextY = Math.max(0, Math.min(maxDown, dragStateRef.current.originY + dy));
    setDragOffset({ x: nextX, y: nextY });
  }, []);

  const handleDragEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.dragging) return;
    dragStateRef.current.dragging = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  useEffect(() => {
    if (hoverIndex !== null && hoverIndex >= history.length) {
      setHoverIndex(null);
    }
  }, [history.length, hoverIndex]);

  const seriesStats = useMemo(() => {
    const count = history.length;
    if (count === 0) {
      return {
        nowMs: Date.now(),
        windowMs: 60_000,
        spanMs: 0,
        latest: null as SeaConditionSample | null,
        first: null as SeaConditionSample | null,
      };
    }
    const first = history[0];
    const latest = history[count - 1];
    const spanMs = Math.max(0, latest.timestampMs - first.timestampMs);
    // Display full 10-minute rolling window, scaling gracefully during the initial minute so trends stay crisp
    const windowMs = Math.min(TEN_MINUTES_MS, Math.max(60_000, spanMs));
    return {
      nowMs: latest.timestampMs,
      windowMs,
      spanMs,
      latest,
      first,
    };
  }, [history]);

  const activeSample =
    hoverIndex !== null && history[hoverIndex] ? history[hoverIndex] : seriesStats.latest;

  const handleSparkPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (history.length === 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const targetTs = seriesStats.nowMs - (1 - normX) * seriesStats.windowMs;

      // Nearest sample by timestamp
      let bestIdx = history.length - 1;
      let bestDiff = Infinity;
      for (let i = 0; i < history.length; i++) {
        const diff = Math.abs(history[i].timestampMs - targetTs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      setHoverIndex(bestIdx);
    },
    [history, seriesStats.nowMs, seriesStats.windowMs]
  );

  const handleSparkPointerLeave = useCallback(() => {
    setHoverIndex(null);
  }, []);

  if (!visible) return null;

  const hoverAgeLabel =
    hoverIndex !== null && activeSample
      ? formatAgeLabel(seriesStats.nowMs - activeSample.timestampMs)
      : '10m window';

  return (
    <aside
      aria-label="Sea Conditions Diagnostics"
      style={{ transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)` }}
      className="pointer-events-auto fixed top-14 right-4 sm:top-14 sm:right-5 z-25 w-[264px] sm:w-[276px] rounded-xl bg-[#0A111A]/92 border border-white/12 shadow-[0_14px_40px_rgba(0,0,0,0.52)] text-[#E6EFF7] select-none"
    >
      {/* Draggable Panel Header */}
      <div
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-[#7C8C9C] shrink-0" />
          <span className="text-[11px] font-semibold tracking-wide text-[#F4F7FA] truncate">
            Sea Trends
          </span>
          <span className="text-[10px] text-[#7C8C9C]" aria-hidden="true">
            ·
          </span>
          <span className="text-[10px] font-mono tabular-nums text-[#9AA8B8] whitespace-nowrap">
            {hoverAgeLabel}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onClearHistory}
            title="Clear 10-minute history"
            className="p-1 rounded-md text-[#8B9AA9] hover:text-white hover:bg-white/8 transition cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            title={collapsed ? 'Expand trends' : 'Collapse trends'}
            className="p-1 rounded-md text-[#8B9AA9] hover:text-white hover:bg-white/8 transition cursor-pointer"
          >
            {collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Hide diagnostic panel"
            className="p-1 rounded-md text-[#8B9AA9] hover:text-white hover:bg-white/8 transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsed One-Line Summary */}
      {collapsed && activeSample && (
        <div className="flex items-center justify-between px-3 py-2 text-[11px] font-mono tabular-nums text-[#C8D4E0]">
          <span>{activeSample.windSpeedMs.toFixed(1)} m/s</span>
          <span className="text-white/25">·</span>
          <span>Hs {activeSample.waveHeightM.toFixed(2)} m</span>
          <span className="text-white/25">·</span>
          <span>{Math.round(activeSample.stormIntensityPct)}%</span>
        </div>
      )}

      {/* Expanded 3-Channel Sparkline Stack */}
      {!collapsed && (
        <div className="px-3 py-2.5 space-y-2.5">
          {METRICS.map((metric) => {
            let minVal = Infinity;
            let maxVal = -Infinity;
            for (let i = 0; i < history.length; i++) {
              const v = history[i][metric.key];
              if (v < minVal) minVal = v;
              if (v > maxVal) maxVal = v;
            }
            if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
              minVal = 0;
              maxVal = metric.minSpan;
            }

            // Compute calibrated Y bounds so flat lines sit centered & dynamic changes fill the sparkline
            const rawSpan = maxVal - minVal;
            const pad = Math.max(metric.minSpan * 0.25, rawSpan * 0.18);
            const domainMin = Math.max(metric.minFloor, minVal - pad);
            let domainMax = Math.max(domainMin + metric.minSpan, maxVal + pad);
            if (metric.fixedMax !== undefined) {
              domainMax = Math.min(metric.fixedMax, domainMax);
            }
            const domainRange = Math.max(1e-4, domainMax - domainMin);

            const plotW = SVG_W - PAD_X * 2;
            const plotH = SVG_H - PAD_Y * 2;

            const coords: { x: number; y: number }[] = [];
            for (let i = 0; i < history.length; i++) {
              const s = history[i];
              const ageMs = seriesStats.nowMs - s.timestampMs;
              const xNorm = 1 - Math.max(0, Math.min(1, ageMs / seriesStats.windowMs));
              const yNorm = Math.max(0, Math.min(1, (s[metric.key] - domainMin) / domainRange));
              coords.push({
                x: PAD_X + xNorm * plotW,
                y: PAD_Y + (1 - yNorm) * plotH,
              });
            }

            // If only 1 sample exists at t=0, render a crisp horizontal baseline stub
            let linePath = '';
            let areaPath = '';
            if (coords.length === 1) {
              const pt = coords[0];
              linePath = `M ${PAD_X.toFixed(1)} ${pt.y.toFixed(1)} L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
              areaPath = `${linePath} L ${pt.x.toFixed(1)} ${(SVG_H - PAD_Y).toFixed(1)} L ${PAD_X.toFixed(1)} ${(SVG_H - PAD_Y).toFixed(1)} Z`;
            } else if (coords.length > 1) {
              linePath = coords
                .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
                .join(' ');
              const firstPt = coords[0];
              const lastPt = coords[coords.length - 1];
              areaPath = `${linePath} L ${lastPt.x.toFixed(1)} ${(SVG_H - PAD_Y).toFixed(1)} L ${firstPt.x.toFixed(1)} ${(SVG_H - PAD_Y).toFixed(1)} Z`;
            }

            const currentVal = activeSample ? activeSample[metric.key] : 0;
            const firstVal = seriesStats.first ? seriesStats.first[metric.key] : currentVal;
            const deltaVal = currentVal - firstVal;
            const deltaSign = deltaVal > 0.005 ? '+' : '';

            const markerCoord =
              hoverIndex !== null && coords[hoverIndex]
                ? coords[hoverIndex]
                : coords.length > 0
                  ? coords[coords.length - 1]
                  : null;

            return (
              <div
                key={metric.key}
                className="pt-2 first:pt-0 border-t first:border-t-0 border-white/8"
              >
                {/* Metric Header Row */}
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className="text-[11px] font-medium text-[#B8C6D4] truncate">
                      {metric.label}
                    </span>
                    {metric.key === 'stormIntensityPct' && (
                      <span className="text-[10px] text-[#8B9AA9]">
                        · {classifyStormState(currentVal)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-1.5 font-mono tabular-nums shrink-0">
                    <span className="text-[12px] font-semibold text-[#F4F7FA]">
                      {currentVal.toFixed(metric.decimals)}
                      <span className="text-[10px] font-normal text-[#8B9AA9] ml-0.5">
                        {metric.unit}
                      </span>
                    </span>
                    <span className="text-[10px] text-[#8B9AA9]">
                      {deltaSign}
                      {deltaVal.toFixed(metric.decimals)}
                    </span>
                  </div>
                </div>

                {/* Interactive SVG Sparkline */}
                <svg
                  viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                  className="w-full h-[38px] block cursor-crosshair overflow-visible"
                  onPointerMove={handleSparkPointerMove}
                  onPointerLeave={handleSparkPointerLeave}
                  role="img"
                  aria-label={`${metric.label} 10-minute trend sparkline`}
                >
                  <defs>
                    <linearGradient id={metric.gradientId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={metric.stroke} stopOpacity="0.26" />
                      <stop offset="100%" stopColor={metric.stroke} stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {/* Subtle Midpoint & Baseline Reference Guides */}
                  <line
                    x1={PAD_X}
                    y1={SVG_H * 0.5}
                    x2={SVG_W - PAD_X}
                    y2={SVG_H * 0.5}
                    stroke="rgba(255,255,255,0.07)"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                  />
                  <line
                    x1={PAD_X}
                    y1={SVG_H - PAD_Y}
                    x2={SVG_W - PAD_X}
                    y2={SVG_H - PAD_Y}
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="1"
                  />

                  {/* Trend Area & Line */}
                  {areaPath && <path d={areaPath} fill={`url(#${metric.gradientId})`} />}
                  {linePath && (
                    <path
                      d={linePath}
                      fill="none"
                      stroke={metric.stroke}
                      strokeWidth="1.65"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}

                  {/* Synchronized Hover Crosshair */}
                  {hoverIndex !== null && markerCoord && (
                    <line
                      x1={markerCoord.x}
                      y1={PAD_Y - 1}
                      x2={markerCoord.x}
                      y2={SVG_H - PAD_Y}
                      stroke="rgba(244,247,250,0.35)"
                      strokeWidth="1"
                    />
                  )}

                  {/* Active Data Point Marker */}
                  {markerCoord && (
                    <circle
                      cx={markerCoord.x}
                      cy={markerCoord.y}
                      r={hoverIndex !== null ? 2.8 : 2.1}
                      fill={metric.stroke}
                      stroke="#0A111A"
                      strokeWidth="1"
                    />
                  )}
                </svg>

                {/* Quiet Min / Max Range Readout */}
                <div className="flex items-center justify-between text-[9px] font-mono tabular-nums text-[#7C8C9C] mt-0.5">
                  <span>
                    Min {minVal.toFixed(metric.decimals)} {metric.unit}
                  </span>
                  <span>
                    Max {maxVal.toFixed(metric.decimals)} {metric.unit}
                  </span>
                </div>
              </div>
            );
          })}

          {/* Shared Time Axis Footer */}
          <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[9px] font-mono tabular-nums text-[#7C8C9C]">
            <span>{formatAxisLabel(seriesStats.windowMs)}</span>
            <span>{formatAxisLabel(seriesStats.windowMs * 0.5)}</span>
            <span className="text-[#B8C6D4]">Now</span>
          </div>
        </div>
      )}
    </aside>
  );
};
