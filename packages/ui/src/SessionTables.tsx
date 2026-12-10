import type { BrakingZone, Insight, LapSummary, LapTrace } from "@pacelens/core";
import { formatLapTimeMs, formatSeconds, formatSignedDeltaS } from "./format.js";

export interface PlaybackControlsProps {
  playing: boolean;
  rate: number;
  cursorIdx: number;
  maxIdx: number;
  selectedLap: LapTrace;
  bestLap: LapTrace;
  onTogglePlay: () => void;
  onRateChange: (rate: number) => void;
  onScrub: (idx: number) => void;
}

export function PlaybackControls({
  playing,
  rate,
  cursorIdx,
  maxIdx,
  selectedLap,
  bestLap,
  onTogglePlay,
  onRateChange,
  onScrub,
}: PlaybackControlsProps) {
  const idx = Math.max(0, Math.min(maxIdx, Math.round(cursorIdx)));
  const t = selectedLap.timeS[idx] ?? 0;
  const speed = Math.round(selectedLap.speedKmh[idx] ?? 0);
  const gear = Math.round(selectedLap.gear[idx] ?? 0);
  const throttle = Math.round(selectedLap.throttlePct[idx] ?? 0);
  const brake = Math.round(selectedLap.brakePct[idx] ?? 0);
  const gap = t - (bestLap.timeS[idx] ?? 0);

  return (
    <div className="mt-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onTogglePlay}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
        >
          {playing ? "❚❚ Pause" : "▶ Play"}
        </button>
        <select
          aria-label="Playback speed"
          value={rate}
          onChange={(e) => onRateChange(Number(e.target.value))}
          className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <option value={1}>1×</option>
          <option value={4}>4×</option>
          <option value={10}>10×</option>
        </select>
        <input
          aria-label="Lap distance scrubber"
          type="range"
          min={0}
          max={maxIdx}
          step="any"
          value={cursorIdx}
          onChange={(e) => onScrub(Number(e.target.value))}
          className="flex-1 accent-red-600"
        />
      </div>
      <div className="mt-2 text-xs tabular-nums text-slate-500 dark:text-slate-400">
        <b className="text-slate-900 dark:text-slate-100">{formatSeconds(t)}</b> ·{" "}
        <b className="text-slate-900 dark:text-slate-100">{speed}</b> km/h · gear{" "}
        <b className="text-slate-900 dark:text-slate-100">{gear}</b> · throttle{" "}
        <b className="text-slate-900 dark:text-slate-100">{throttle}%</b> · brake{" "}
        <b className="text-slate-900 dark:text-slate-100">{brake}%</b> · gap{" "}
        <b className="text-slate-900 dark:text-slate-100">{formatSignedDeltaS(gap)}</b>
      </div>
    </div>
  );
}

export function LapTable({
  laps,
  selectedLapNumber,
  bestLapNumber,
  bestLapTimeMs,
  onSelectLap,
}: {
  laps: LapSummary[];
  selectedLapNumber: number;
  bestLapNumber: number;
  bestLapTimeMs: number;
  onSelectLap: (lapNumber: number) => void;
}) {
  return (
    <table className="w-full border-collapse text-sm tabular-nums">
      <thead>
        <tr className="text-left text-xs font-semibold text-slate-500 dark:text-slate-400">
          <th className="px-2 py-1.5">Lap</th>
          <th className="px-2 py-1.5">Time</th>
          <th className="px-2 py-1.5">Gap to best</th>
        </tr>
      </thead>
      <tbody>
        {laps.map((lap) => {
          const isSelected = lap.lapNumber === selectedLapNumber;
          const isBest = lap.lapNumber === bestLapNumber;
          const gapS = (lap.timeMs - bestLapTimeMs) / 1000;
          return (
            <tr
              key={lap.lapNumber}
              onClick={() => onSelectLap(lap.lapNumber)}
              className={`cursor-pointer border-t border-slate-200 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60 ${
                isSelected ? "bg-slate-100 font-semibold dark:bg-slate-800/80" : ""
              }`}
            >
              <td
                className={`px-2 py-2 ${
                  isSelected ? "border-l-4 border-l-red-600 dark:border-l-red-500" : ""
                }`}
              >
                Lap {lap.lapNumber}
                {lap.approx ? " ~" : ""}
              </td>
              <td
                className={`px-2 py-2 ${isBest ? "font-bold text-emerald-600 dark:text-emerald-400" : ""}`}
              >
                {formatLapTimeMs(lap.timeMs)}
              </td>
              <td
                className={`px-2 py-2 ${
                  isBest
                    ? "font-bold text-emerald-600 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                {isBest ? "Best" : `+${gapS.toFixed(3)}`}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function ZonesTable({ zones }: { zones: BrakingZone[] }) {
  if (zones.length === 0) {
    return (
      <p className="text-sm text-slate-500 dark:text-slate-400">
        No major braking zones detected on this lap.
      </p>
    );
  }
  return (
    <table className="w-full border-collapse text-sm tabular-nums">
      <thead>
        <tr className="text-left text-xs font-semibold text-slate-500 dark:text-slate-400">
          <th className="px-2 py-1.5">#</th>
          <th className="px-2 py-1.5">At</th>
          <th className="px-2 py-1.5">Entry</th>
          <th className="px-2 py-1.5">Slowest</th>
          <th className="px-2 py-1.5">Max brake</th>
        </tr>
      </thead>
      <tbody>
        {zones.map((z) => (
          <tr key={z.index} className="border-t border-slate-200 dark:border-slate-800">
            <td className="px-2 py-2">{z.index}</td>
            <td className="px-2 py-2">{z.startDistM} m</td>
            <td className="px-2 py-2">{z.entrySpeedKmh} km/h</td>
            <td className="px-2 py-2">{z.minSpeedKmh} km/h</td>
            <td className="px-2 py-2">{z.maxBrakePct}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function InsightsList({ insights }: { insights: Insight[] }) {
  if (insights.length === 0) {
    return (
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Consistent laps — no major flags stood out in this session.
      </p>
    );
  }
  return (
    <div className="grid gap-2">
      {insights.map((ins) => (
        <div
          key={ins.id}
          className="rounded-xl bg-slate-100 px-3 py-2.5 text-sm text-slate-800 dark:bg-slate-950/70 dark:text-slate-200"
        >
          <strong className="text-red-600 dark:text-red-400">{ins.title}:</strong> {ins.detail}
        </div>
      ))}
    </div>
  );
}
