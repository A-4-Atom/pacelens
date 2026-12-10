import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  InsightsList,
  LapTable,
  type MapColorMode,
  PlaybackControls,
  SessionHeader,
  SessionSummaryCard,
  TraceCharts,
  TrackMap,
  ZonesTable,
} from "@pacelens/ui";
import { useSession } from "../state/SessionContext.js";

function interpolateTime(timeS: Float32Array, pos: number): number {
  const n = timeS.length;
  if (n === 0 || pos <= 0) return 0;
  if (pos >= n - 1) return timeS[n - 1] ?? 0;
  const a = Math.floor(pos);
  const b = Math.min(n - 1, a + 1);
  const frac = pos - a;
  const tA = timeS[a] ?? 0;
  const tB = timeS[b] ?? tA;
  return tA + (tB - tA) * frac;
}

function findTimePosition(timeS: Float32Array, targetTimeS: number): number {
  const n = timeS.length;
  if (n === 0 || targetTimeS <= 0) return 0;
  const last = timeS[n - 1] ?? 0;
  if (targetTimeS >= last) return n - 1;

  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((timeS[mid] ?? 0) <= targetTimeS) lo = mid;
    else hi = mid;
  }
  const tLo = timeS[lo] ?? 0;
  const tHi = timeS[hi] ?? tLo;
  const span = tHi - tLo;
  return span > 0 ? lo + (targetTimeS - tLo) / span : lo;
}

export function SessionPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { session, ldName, ldxName, warning, clearSession } = useSession();

  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(4);
  const [cursorIdx, setCursorIdx] = useState(0);

  const selectedLapParam = Number(searchParams.get("lap"));
  const modeParam = searchParams.get("mode");
  const mode: MapColorMode = modeParam === "speed" ? "speed" : "inputs";

  const selectedLap = useMemo(() => {
    if (!session) return null;
    return (
      session.lapTraces.find((l) => l.lapNumber === selectedLapParam) ??
      session.lapTraces.find((l) => l.lapNumber === session.stats.bestLapNumber) ??
      session.lapTraces[0] ??
      null
    );
  }, [session, selectedLapParam]);

  const bestLap = useMemo(() => {
    if (!session) return null;
    return (
      session.lapTraces.find((l) => l.lapNumber === session.stats.bestLapNumber) ??
      session.lapTraces[0] ??
      null
    );
  }, [session]);

  const maxIdx = selectedLap ? Math.max(0, selectedLap.speedKmh.length - 1) : 0;

  const setLapNumber = useCallback(
    (lapNumber: number) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("lap", String(lapNumber));
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setMode = useCallback(
    (nextMode: MapColorMode) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("mode", nextMode);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const cursorIdxRef = useRef(cursorIdx);
  cursorIdxRef.current = cursorIdx;

  const togglePlay = useCallback(() => {
    if (!playing && cursorIdxRef.current >= maxIdx - 1) {
      cursorIdxRef.current = 0;
      setCursorIdx(0);
    }
    setPlaying((p) => !p);
  }, [playing, maxIdx]);

  // Continuous-time requestAnimationFrame playback loop (prevents snapping/stalling on slow corners)
  useEffect(() => {
    if (!playing || !selectedLap) return;
    let rafId = 0;
    let lastTs = performance.now();
    let playTimeS = interpolateTime(selectedLap.timeS, cursorIdxRef.current);
    const totalDur = selectedLap.timeS[selectedLap.timeS.length - 1] ?? 1;

    const tick = (ts: number) => {
      const dtReal = Math.min(0.1, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;
      playTimeS += dtReal * rate;

      if (playTimeS >= totalDur) {
        cursorIdxRef.current = maxIdx;
        setCursorIdx(maxIdx);
        setPlaying(false);
        return;
      }

      const nextPos = findTimePosition(selectedLap.timeS, playTimeS);
      cursorIdxRef.current = nextPos;
      setCursorIdx(nextPos);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, rate, selectedLap, maxIdx]);

  // Keyboard shortcuts: Space to play/pause, Left/Right arrows to scrub
  useEffect(() => {
    if (!selectedLap) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        setPlaying(false);
        setCursorIdx((c) => Math.min(maxIdx, Math.round(c) + 5));
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        setPlaying(false);
        setCursorIdx((c) => Math.max(0, Math.round(c) - 5));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedLap, maxIdx, togglePlay]);

  if (!session || !selectedLap || !bestLap) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 text-center text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-lg font-bold">No telemetry session loaded</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Local sessions live in memory in v0.1. Drop your <code>.ld</code> and <code>.ldx</code>{" "}
            files on the home page to inspect a session.
          </p>
          <Link
            to="/"
            className="mt-4 inline-block rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            Back to Home
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <SessionHeader
        ldName={ldName}
        ldxName={ldxName}
        onNewSession={() => {
          clearSession();
          void navigate("/");
        }}
      />

      <main className="mx-auto grid max-w-6xl gap-3 px-3 py-4 pb-10">
        {warning && (
          <div
            role="status"
            className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
          >
            {warning}
          </div>
        )}
        <SessionSummaryCard
          venue={session.meta.venue}
          vehicle={session.meta.vehicle}
          date={session.meta.date}
          stats={session.stats}
        />

        <div className="grid gap-3 lg:grid-cols-[1.05fr_1fr]">
          <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Track map ({session.track.lengthM} m · {session.track.direction})
            </h2>

            <div className="mb-2 flex flex-wrap gap-1.5">
              {session.laps.map((lap) => {
                const isSelected = lap.lapNumber === selectedLap.lapNumber;
                const isBest = lap.lapNumber === bestLap.lapNumber;
                return (
                  <button
                    key={lap.lapNumber}
                    type="button"
                    onClick={() => setLapNumber(lap.lapNumber)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                      isSelected
                        ? "border-red-600 bg-red-600 text-white"
                        : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    Lap {lap.lapNumber}
                    {isBest ? " ★" : ""}
                  </button>
                );
              })}
            </div>

            <div className="mb-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setMode("inputs")}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  mode === "inputs"
                    ? "border-red-600 bg-red-600 text-white"
                    : "border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                }`}
              >
                Braking &amp; throttle
              </button>
              <button
                type="button"
                onClick={() => setMode("speed")}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  mode === "speed"
                    ? "border-red-600 bg-red-600 text-white"
                    : "border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                }`}
              >
                Speed
              </button>
            </div>

            <TrackMap
              track={session.track}
              selectedLap={selectedLap}
              bestLap={bestLap}
              cursorIdx={cursorIdx}
              mode={mode}
            />

            <PlaybackControls
              playing={playing}
              rate={rate}
              cursorIdx={cursorIdx}
              maxIdx={maxIdx}
              selectedLap={selectedLap}
              bestLap={bestLap}
              onTogglePlay={togglePlay}
              onRateChange={setRate}
              onScrub={(idx) => {
                setPlaying(false);
                setCursorIdx(idx);
              }}
            />
          </section>

          <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Laps
            </h2>
            <LapTable
              laps={session.laps}
              selectedLapNumber={selectedLap.lapNumber}
              bestLapNumber={bestLap.lapNumber}
              bestLapTimeMs={bestLap.timeMs}
              onSelectLap={setLapNumber}
            />
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Click a lap to inspect it on the map. The grey dot shows your best lap running
              alongside.
            </p>

            <h2 className="mb-2.5 mt-5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              What stands out
            </h2>
            <InsightsList insights={session.insights} />
          </section>

          <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Traces by distance (uPlot)
            </h2>
            <TraceCharts
              laps={session.lapTraces}
              selectedLap={selectedLap}
              bestLap={bestLap}
              gridStepM={session.meta.gridStepM}
              cursorIdx={cursorIdx}
              playing={playing}
              onCursorChange={(idx, isExplicitScrub) => {
                if (isExplicitScrub) {
                  setPlaying(false);
                }
                setCursorIdx(idx);
              }}
            />
          </section>

          <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Braking zones · Lap {selectedLap.lapNumber}
            </h2>
            <ZonesTable zones={selectedLap.brakingZones} />
          </section>
        </div>

        <footer className="pt-2 text-center text-xs text-slate-500 dark:text-slate-400">
          Track map reconstructed from yaw rate and speed (ACC logs contain no GPS).
        </footer>
      </main>
    </div>
  );
}
