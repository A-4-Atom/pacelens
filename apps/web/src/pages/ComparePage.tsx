import { type ChangeEvent, type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { compareSessions, type Session } from "@pacelens/core";
import {
  CornerComparisonTable,
  formatLapTimeMs,
  formatSignedDeltaS,
  type MapColorMode,
  PlaybackControls,
  StyleComparisonCard,
  TraceCharts,
  TrackMap,
} from "@pacelens/ui";
import {
  fetchProcessedSession,
  fetchPublicSessionSummary,
  isShareConfigured,
} from "../api/shareClient.js";
import { AccountMenu } from "../components/AccountMenu.js";
import { useLapPlayback } from "../hooks/useLapPlayback.js";
import { useSession } from "../state/SessionContext.js";

interface CompareSlot {
  label: string;
  session: Session;
  lapNumber: number;
  warning: string | null;
}

function parseSharedSessionId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const match = /\/s\/([A-Za-z0-9_-]+)/.exec(trimmed);
  return match?.[1] ?? trimmed;
}

function SlotCard({
  title,
  accentClass,
  slot,
  busy,
  error,
  onFiles,
  onLoadSample,
  onLoadSharedId,
  onSelectLap,
  onClear,
}: {
  title: string;
  accentClass: string;
  slot: CompareSlot | null;
  busy: boolean;
  error: string | null;
  onFiles: (files: FileList | File[]) => void;
  onLoadSample: () => void;
  onLoadSharedId?: (rawId: string) => void;
  onSelectLap: (lapNumber: number) => void;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [shareInput, setShareInput] = useState("");
  const shareEnabled = isShareConfigured();

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length > 0) {
      onFiles(e.dataTransfer.files);
    }
  };

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onFiles(e.target.files);
    }
    e.target.value = "";
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={`rounded-2xl border p-4 transition-colors ${
        dragging
          ? "border-red-500 bg-red-50/70 dark:bg-red-950/30"
          : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-bold uppercase tracking-wider ${accentClass}`}>{title}</span>
        {slot ? (
          <button
            type="button"
            onClick={onClear}
            className="text-xs text-slate-500 underline hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            Clear
          </button>
        ) : null}
      </div>

      {slot ? (
        <div className="mt-2 space-y-2">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {slot.session.meta.venue || "Unknown track"} · {slot.session.meta.vehicle}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {slot.label} · {slot.session.stats.timedLapCount} timed{" "}
            {slot.session.stats.timedLapCount === 1 ? "lap" : "laps"}
          </div>
          {slot.warning ? (
            <p className="text-xs text-amber-700 dark:text-amber-300">{slot.warning}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {slot.session.laps.map((lap) => {
              const selected = lap.lapNumber === slot.lapNumber;
              const isBest = lap.lapNumber === slot.session.stats.bestLapNumber;
              return (
                <button
                  key={lap.lapNumber}
                  type="button"
                  onClick={() => onSelectLap(lap.lapNumber)}
                  className={`rounded-lg border px-2 py-1 text-xs font-medium tabular-nums ${
                    selected
                      ? "border-red-600 bg-red-600 text-white"
                      : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  }`}
                >
                  Lap {lap.lapNumber}
                  {isBest ? " ★" : ""} · {formatLapTimeMs(lap.timeMs)}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {busy ? "Parsing telemetry…" : "Drop .ld and .ldx files here, or choose from disk."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              Choose files
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onLoadSample}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              Load Monza sample
            </button>
          </div>
          {shareEnabled && onLoadSharedId ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (shareInput.trim()) onLoadSharedId(shareInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={shareInput}
                onChange={(e) => setShareInput(e.target.value)}
                placeholder="Paste /s/:id link or ID"
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={busy || !shareInput.trim()}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                Load
              </button>
            </form>
          ) : null}
        </div>
      )}

      {error ? (
        <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept=".ld,.ldx"
        multiple
        onChange={onFileChange}
        className="hidden"
      />
    </div>
  );
}

export function ComparePage() {
  const [searchParams] = useSearchParams();
  const { session: activeSession, ldName: activeLdName, parseFiles, parseSample } = useSession();

  const [slotA, setSlotA] = useState<CompareSlot | null>(() =>
    activeSession
      ? {
          label: activeLdName || "Loaded session",
          session: activeSession,
          lapNumber: activeSession.stats.bestLapNumber,
          warning: null,
        }
      : null,
  );
  const [slotB, setSlotB] = useState<CompareSlot | null>(null);
  const [busyA, setBusyA] = useState(false);
  const [busyB, setBusyB] = useState(false);
  const [errA, setErrA] = useState<string | null>(null);
  const [errB, setErrB] = useState<string | null>(null);
  const [mode, setMode] = useState<MapColorMode>("delta");

  const sharedParamA = searchParams.get("a");
  const sharedParamB = searchParams.get("b");

  const loadSharedInto = async (target: "a" | "b", raw: string): Promise<void> => {
    const id = parseSharedSessionId(raw);
    if (!id) return;
    const setBusy = target === "a" ? setBusyA : setBusyB;
    const setErr = target === "a" ? setErrA : setErrB;
    const setSlot = target === "a" ? setSlotA : setSlotB;
    setBusy(true);
    setErr(null);
    try {
      const [summary, processed] = await Promise.all([
        fetchPublicSessionSummary(id),
        fetchProcessedSession(id),
      ]);
      if (summary.status !== "ready") {
        throw new Error(`Shared session ${id} is not ready (${summary.status}).`);
      }
      setSlot({
        label: `Shared /s/${id}`,
        session: processed,
        lapNumber: processed.stats.bestLapNumber,
        warning: null,
      });
    } catch (err) {
      setErr(err instanceof Error ? err.message : "Failed to load shared session.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (sharedParamA && isShareConfigured()) {
      void loadSharedInto("a", sharedParamA);
    }
  }, [sharedParamA]);

  useEffect(() => {
    if (sharedParamB && isShareConfigured()) {
      void loadSharedInto("b", sharedParamB);
    }
  }, [sharedParamB]);

  const loadFilesInto = async (target: "a" | "b", files: FileList | File[]) => {
    const setBusy = target === "a" ? setBusyA : setBusyB;
    const setErr = target === "a" ? setErrA : setErrB;
    const setSlot = target === "a" ? setSlotA : setSlotB;
    setBusy(true);
    setErr(null);
    try {
      const parsed = await parseFiles(files);
      setSlot({
        label: parsed.ldName,
        session: parsed.session,
        lapNumber: parsed.session.stats.bestLapNumber,
        warning: parsed.warning,
      });
    } catch (err) {
      setErr(err instanceof Error ? err.message : "Failed to parse telemetry files.");
    } finally {
      setBusy(false);
    }
  };

  const loadSampleInto = async (target: "a" | "b") => {
    const setBusy = target === "a" ? setBusyA : setBusyB;
    const setErr = target === "a" ? setErrA : setErrB;
    const setSlot = target === "a" ? setSlotA : setSlotB;
    setBusy(true);
    setErr(null);
    try {
      const parsed = await parseSample();
      // Default Slot B to a non-best lap when Slot A is also on Monza sample so users immediately see gain/loss
      const altLap = parsed.session.laps.find(
        (l) => l.lapNumber !== parsed.session.stats.bestLapNumber,
      );
      setSlot({
        label: parsed.ldName,
        session: parsed.session,
        lapNumber: target === "b" && altLap ? altLap.lapNumber : parsed.session.stats.bestLapNumber,
        warning: null,
      });
    } catch (err) {
      setErr(err instanceof Error ? err.message : "Failed to load sample session.");
    } finally {
      setBusy(false);
    }
  };

  const comparison = useMemo(() => {
    if (!slotA || !slotB) return null;
    try {
      return compareSessions(slotA.session, slotB.session, slotA.lapNumber, slotB.lapNumber);
    } catch {
      return null;
    }
  }, [slotA, slotB]);

  const {
    playing,
    setPlaying,
    rate,
    setRate,
    cursorIdx,
    setCursorIdx,
    maxIdx,
    togglePlay,
    jumpToIdx,
  } = useLapPlayback(comparison?.lapA ?? null);

  const labelA = slotA ? `A · Lap ${slotA.lapNumber}` : "Session A";
  const labelB = slotB ? `B · Lap ${slotB.lapNumber}` : "Session B";

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <Link to="/" className="text-lg font-extrabold tracking-tight">
              Pace<span className="text-red-600 dark:text-red-500">Lens</span>
            </Link>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Compare sessions
            </span>
          </div>
          <nav className="flex flex-wrap items-center gap-3 text-sm">
            {slotA && slotB ? (
              <button
                type="button"
                onClick={() => {
                  setSlotA(slotB);
                  setSlotB(slotA);
                  setPlaying(false);
                  setCursorIdx(0);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                Swap A ↔ B
              </button>
            ) : null}
            <Link
              to="/"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              Home
            </Link>
            <AccountMenu />
          </nav>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-3 px-3 py-4 pb-10">
        <section className="grid gap-3 md:grid-cols-2">
          <SlotCard
            title="Session A (Primary)"
            accentClass="text-red-600 dark:text-red-400"
            slot={slotA}
            busy={busyA}
            error={errA}
            onFiles={(files) => void loadFilesInto("a", files)}
            onLoadSample={() => void loadSampleInto("a")}
            onLoadSharedId={(raw) => void loadSharedInto("a", raw)}
            onSelectLap={(lapNumber) => setSlotA((prev) => (prev ? { ...prev, lapNumber } : prev))}
            onClear={() => {
              setSlotA(null);
              setErrA(null);
            }}
          />
          <SlotCard
            title="Session B (Reference)"
            accentClass="text-sky-600 dark:text-sky-400"
            slot={slotB}
            busy={busyB}
            error={errB}
            onFiles={(files) => void loadFilesInto("b", files)}
            onLoadSample={() => void loadSampleInto("b")}
            onLoadSharedId={(raw) => void loadSharedInto("b", raw)}
            onSelectLap={(lapNumber) => setSlotB((prev) => (prev ? { ...prev, lapNumber } : prev))}
            onClear={() => {
              setSlotB(null);
              setErrB(null);
            }}
          />
        </section>

        {comparison && slotA && slotB ? (
          <>
            {(!comparison.venueMatch || comparison.lengthDiffPct > 5) && (
              <div
                role="status"
                className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
              >
                Track mismatch notice: Session A is {slotA.session.meta.venue || "unknown"} (
                {slotA.session.track.lengthM} m) while Session B is{" "}
                {slotB.session.meta.venue || "unknown"} ({slotB.session.track.lengthM} m,{" "}
                {comparison.lengthDiffM} m difference). Distance overlay scales B to A&apos;s
                length.
              </div>
            )}

            <section className="grid grid-cols-2 gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-900">
              <SummaryCell
                label={labelA}
                value={formatLapTimeMs(comparison.lapA.timeMs)}
                sub={`${comparison.topSpeedA} km/h peak`}
              />
              <SummaryCell
                label={labelB}
                value={formatLapTimeMs(comparison.lapBAligned.timeMs)}
                sub={`${comparison.topSpeedB} km/h peak`}
              />
              <SummaryCell
                label="Lap delta (A − B)"
                value={formatSignedDeltaS(comparison.lapDeltaMs / 1000)}
                sub={comparison.lapDeltaMs <= 0 ? "Session A faster" : "Session B faster"}
                tone={comparison.lapDeltaMs <= 0 ? "emerald" : "red"}
              />
              <SummaryCell
                label="Top speed diff"
                value={`${comparison.topSpeedA - comparison.topSpeedB >= 0 ? "+" : ""}${
                  comparison.topSpeedA - comparison.topSpeedB
                } km/h`}
                sub={`${slotA.session.track.lengthM} m track`}
              />
            </section>

            <div className="grid gap-3 lg:grid-cols-[1.05fr_1fr]">
              <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Track map overlay ({slotA.session.track.lengthM} m)
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: "delta", label: "Gain / loss" },
                        { id: "inputs", label: "Inputs (A)" },
                        { id: "speed", label: "Speed (A)" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMode(m.id)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                          mode === m.id
                            ? "border-red-600 bg-red-600 text-white"
                            : "border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <TrackMap
                  track={slotA.session.track}
                  selectedLap={comparison.lapA}
                  bestLap={comparison.lapBAligned}
                  cursorIdx={cursorIdx}
                  mode={mode}
                  compareMode
                  referenceLabel={`${labelB} ghost`}
                />

                <PlaybackControls
                  playing={playing}
                  rate={rate}
                  cursorIdx={cursorIdx}
                  maxIdx={maxIdx}
                  selectedLap={comparison.lapA}
                  bestLap={comparison.lapBAligned}
                  onTogglePlay={togglePlay}
                  onRateChange={setRate}
                  onScrub={(idx) => {
                    setPlaying(false);
                    setCursorIdx(idx);
                  }}
                />
              </section>

              <StyleComparisonCard
                styleA={comparison.styleA}
                styleB={comparison.styleB}
                labelA={labelA}
                labelB={labelB}
              />
            </div>

            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Trace overlay (uPlot)
              </h2>
              <TraceCharts
                laps={[comparison.lapBAligned, comparison.lapA]}
                selectedLap={comparison.lapA}
                bestLap={comparison.lapBAligned}
                gridStepM={slotA.session.meta.gridStepM}
                cursorIdx={cursorIdx}
                playing={playing}
                compareReference={{
                  lap: comparison.lapBAligned,
                  primaryLabel: labelA,
                  referenceLabel: labelB,
                }}
                onCursorChange={(idx, isExplicitScrub) => {
                  if (isExplicitScrub) setPlaying(false);
                  setCursorIdx(idx);
                }}
              />
            </section>

            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Corner &amp; braking breakdown · {labelA} vs {labelB}
              </h2>
              <CornerComparisonTable
                corners={comparison.corners}
                isBestLapSelected={false}
                onJumpToIdx={jumpToIdx}
              />
            </section>
          </>
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Load two sessions above to compare lap times, overlaid speed/input traces, gain/loss
              map, and corner deltas.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tip: click <strong>Load Monza sample</strong> in both slots to preview immediately.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}

function SummaryCell({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "emerald" | "red";
}) {
  const valueClass =
    tone === "emerald"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "red"
        ? "text-red-600 dark:text-red-400"
        : "text-slate-900 dark:text-slate-100";
  return (
    <div className="rounded-xl bg-slate-100 px-3.5 py-2.5 dark:bg-slate-950/70">
      <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </div>
      <div className={`mt-0.5 text-xl font-bold tabular-nums ${valueClass}`}>{value}</div>
      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{sub}</div>
    </div>
  );
}
