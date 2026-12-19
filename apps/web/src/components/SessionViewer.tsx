import { type ReactNode, useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { analyzeSessionDepth, type Session } from "@pacelens/core";
import {
  CornerComparisonTable,
  InsightsList,
  LapTable,
  type MapColorMode,
  PlaybackControls,
  SessionDepthCard,
  SessionSummaryCard,
  TraceCharts,
  TrackMap,
} from "@pacelens/ui";
import { useLapPlayback } from "../hooks/useLapPlayback.js";

export interface SessionViewerProps {
  session: Session;
  header: ReactNode;
  banner?: ReactNode;
  footerExtra?: ReactNode;
}

export function SessionViewer({ session, header, banner, footerExtra }: SessionViewerProps) {
  const [searchParams, setSearchParams] = useSearchParams();

  const selectedLapParam = Number(searchParams.get("lap"));
  const modeParam = searchParams.get("mode");
  const mode: MapColorMode =
    modeParam === "speed" ? "speed" : modeParam === "delta" ? "delta" : "inputs";

  const selectedLap = useMemo(() => {
    return (
      session.lapTraces.find((l) => l.lapNumber === selectedLapParam) ??
      session.lapTraces.find((l) => l.lapNumber === session.stats.bestLapNumber) ??
      session.lapTraces[0] ??
      null
    );
  }, [session, selectedLapParam]);

  const bestLap = useMemo(() => {
    return (
      session.lapTraces.find((l) => l.lapNumber === session.stats.bestLapNumber) ??
      session.lapTraces[0] ??
      null
    );
  }, [session]);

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
  } = useLapPlayback(selectedLap);
  const depth = useMemo(
    () => analyzeSessionDepth(session, selectedLap?.lapNumber),
    [session, selectedLap?.lapNumber],
  );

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

  if (!selectedLap || !bestLap) {
    return null;
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {header}

      <main className="mx-auto grid max-w-6xl gap-3 px-3 py-4 pb-10">
        {banner}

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
              <button
                type="button"
                onClick={() => setMode("delta")}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  mode === "delta"
                    ? "border-red-600 bg-red-600 text-white"
                    : "border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                }`}
              >
                Gain / loss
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
              Corner &amp; braking breakdown · Lap {selectedLap.lapNumber}
            </h2>
            <CornerComparisonTable
              corners={depth.corners}
              isBestLapSelected={selectedLap.lapNumber === bestLap.lapNumber}
              onJumpToIdx={jumpToIdx}
            />
          </section>
        </div>

        <SessionDepthCard drivingStyle={depth.drivingStyle} consistency={depth.consistency} />

        <footer className="pt-2 text-center text-xs text-slate-500 dark:text-slate-400">
          Track map reconstructed from yaw rate and speed (ACC logs contain no GPS).
          {footerExtra ? <> · {footerExtra}</> : null}
        </footer>
      </main>
    </div>
  );
}
