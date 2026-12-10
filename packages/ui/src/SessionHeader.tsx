import type { SessionStats } from "@pacelens/core";
import { formatLapTimeMs } from "./format.js";

export interface SessionHeaderProps {
  ldName: string;
  ldxName: string | null;
  onNewSession: () => void;
}

function formatVenueName(venue: string): string {
  if (!venue) return "Unknown track";
  if (venue === venue.toLowerCase()) {
    return venue
      .split(/[\s_]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }
  return venue;
}

export function SessionHeader({ ldName, ldxName, onNewSession }: SessionHeaderProps) {
  return (
    <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
        <div className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
          Pace<span className="text-red-600 dark:text-red-500">Lens</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
            <span className="text-emerald-600 dark:text-emerald-400">✓</span>
            {ldName}
          </span>
          {ldxName ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
              <span className="text-emerald-600 dark:text-emerald-400">✓</span>
              {ldxName}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              No .ldx (approx laps)
            </span>
          )}
          <button
            type="button"
            disabled
            title="Share links arrive in v0.2 — in v0.1 all data stays in your browser"
            className="cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500"
          >
            Share (v0.2)
          </button>
          <button
            type="button"
            onClick={onNewSession}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            ＋ New session
          </button>
        </div>
      </div>
    </header>
  );
}

export function SessionSummaryCard({
  venue,
  vehicle,
  date,
  stats,
}: {
  venue: string;
  vehicle: string;
  date: string;
  stats: SessionStats;
}) {
  const totalText =
    stats.totalLapsRecorded !== null ? `${stats.totalLapsRecorded} laps recorded, ` : "";

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
        {formatVenueName(venue)} · {vehicle}
      </h1>
      <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
        {date ? `${date} · ` : ""}
        {totalText}
        {stats.timedLapCount} timed {stats.timedLapCount === 1 ? "lap" : "laps"} · Assetto Corsa
        Competizione
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatCard
          value={formatLapTimeMs(stats.bestLapTimeMs)}
          label={`Best lap (lap ${stats.bestLapNumber})`}
        />
        <StatCard value={`${stats.topSpeedKmh} km/h`} label="Top speed" />
        <StatCard value={`${stats.avgSpeedKmh} km/h`} label="Average speed, best lap" />
        <StatCard
          value={`${(stats.spreadMs / 1000).toFixed(1)} s`}
          label={`Spread across ${stats.timedLapCount} ${stats.timedLapCount === 1 ? "lap" : "laps"}`}
        />
      </div>
    </section>
  );
}

function StatCard({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-xl bg-slate-100 px-3.5 py-2.5 dark:bg-slate-950/70">
      <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </div>
      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{label}</div>
    </div>
  );
}
