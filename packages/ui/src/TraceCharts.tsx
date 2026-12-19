import { type MutableRefObject, useEffect, useMemo, useRef } from "react";
import uPlot from "uplot";
import type { LapTrace } from "@pacelens/core";

export interface TraceChartsCompareReference {
  lap: LapTrace;
  primaryLabel: string;
  referenceLabel: string;
}

export interface TraceChartsProps {
  laps: LapTrace[];
  selectedLap: LapTrace;
  bestLap: LapTrace;
  gridStepM: number;
  cursorIdx: number;
  playing?: boolean;
  compareReference?: TraceChartsCompareReference;
  onCursorChange: (idx: number, isExplicitScrub: boolean) => void;
}

interface SinglePlotProps {
  title: string;
  data: uPlot.AlignedData;
  series: uPlot.Series[];
  yRange: [number, number];
  height: number;
  cursorIdx: number;
  playing: boolean;
  programmaticRef: MutableRefObject<boolean>;
  onCursorChange: (idx: number, isExplicitScrub: boolean) => void;
  syncKey: string;
}

function SingleUPlot({
  title,
  data,
  series,
  yRange,
  height,
  cursorIdx,
  playing,
  programmaticRef,
  onCursorChange,
  syncKey,
}: SinglePlotProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const plotRef = useRef<uPlot | null>(null);
  const onChangeRef = useRef(onCursorChange);
  onChangeRef.current = onCursorChange;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const pointerPressedRef = useRef(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const axisStroke = isDark ? "#9aa4b3" : "#5d6675";
    const gridStroke = isDark ? "rgba(148, 163, 184, 0.14)" : "rgba(100, 116, 139, 0.16)";

    const opts: uPlot.Options = {
      width: Math.max(240, host.clientWidth),
      height,
      padding: [8, 10, 0, 0],
      legend: { show: false },
      cursor: {
        sync: { key: syncKey },
        drag: { x: false, y: false },
      },
      scales: {
        x: { time: false },
        y: {
          auto: false,
          range: () => yRange,
        },
      },
      axes: [
        {
          stroke: axisStroke,
          grid: { stroke: gridStroke, width: 1 },
          values: (_u, vals) => vals.map((v) => `${Math.round(v)} m`),
          font: "11px system-ui, sans-serif",
          size: 24,
        },
        {
          stroke: axisStroke,
          grid: { stroke: gridStroke, width: 1 },
          font: "11px system-ui, sans-serif",
          size: 44,
        },
      ],
      series,
      hooks: {
        setCursor: [
          (u) => {
            if (programmaticRef.current) return;
            const idx = u.cursor.idx;
            if (idx === null || idx === undefined) return;
            // Ignore passive hover while playing so hovering over charts doesn't hijack playback
            if (playingRef.current && !pointerPressedRef.current) return;
            onChangeRef.current(idx, pointerPressedRef.current);
          },
        ],
      },
    };

    const instance = new uPlot(opts, data, host);
    plotRef.current = instance;

    const over = instance.over;
    const onPointerDown = (e: PointerEvent) => {
      pointerPressedRef.current = true;
      const rect = over.getBoundingClientRect();
      const left = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const idx = instance.posToIdx(left);
      if (Number.isFinite(idx)) {
        onChangeRef.current(idx, true);
      }
    };
    const onPointerUp = () => {
      pointerPressedRef.current = false;
    };

    over.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);

    const ro = new ResizeObserver(() => {
      if (host.clientWidth > 0) {
        instance.setSize({ width: host.clientWidth, height });
      }
    });
    ro.observe(host);

    return () => {
      over.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      ro.disconnect();
      instance.destroy();
      plotRef.current = null;
    };
  }, [data, series, yRange, height, syncKey, programmaticRef]);

  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    const xVal = data[0]?.[Math.round(cursorIdx)] ?? cursorIdx * (data[0]?.[1] ?? 5);
    const left = plot.valToPos(xVal, "x");
    if (!Number.isFinite(left)) return;
    programmaticRef.current = true;
    try {
      plot.setCursor({ left, top: 10 }, false);
    } finally {
      programmaticRef.current = false;
    }
  }, [cursorIdx, data, programmaticRef]);

  return (
    <div>
      <div className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">{title}</div>
      <div ref={hostRef} className="w-full" />
    </div>
  );
}

export function TraceCharts({
  laps,
  selectedLap,
  bestLap,
  gridStepM,
  cursorIdx,
  playing = false,
  compareReference,
  onCursorChange,
}: TraceChartsProps) {
  const n = selectedLap.speedKmh.length;
  const programmaticRef = useRef(false);

  const distX = useMemo(() => {
    const arr = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      arr[i] = i * gridStepM;
    }
    return arr;
  }, [n, gridStepM]);

  const speedData = useMemo<uPlot.AlignedData>(() => {
    if (compareReference) {
      return [distX, compareReference.lap.speedKmh, selectedLap.speedKmh] as uPlot.AlignedData;
    }
    const seriesArrays: ArrayLike<number>[] = [distX];
    for (const lap of laps) {
      if (lap.lapNumber !== selectedLap.lapNumber && lap.lapNumber !== bestLap.lapNumber) {
        seriesArrays.push(lap.speedKmh);
      }
    }
    if (selectedLap.lapNumber !== bestLap.lapNumber) {
      seriesArrays.push(bestLap.speedKmh);
    }
    seriesArrays.push(selectedLap.speedKmh);
    return seriesArrays as uPlot.AlignedData;
  }, [distX, laps, selectedLap, bestLap, compareReference]);

  const speedSeries = useMemo<uPlot.Series[]>(() => {
    if (compareReference) {
      return [
        { label: "Distance" },
        {
          label: compareReference.referenceLabel,
          stroke: "#0284c7",
          width: 1.6,
          dash: [5, 4],
        },
        {
          label: compareReference.primaryLabel,
          stroke: "#e11d48",
          width: 2,
        },
      ];
    }
    const list: uPlot.Series[] = [{ label: "Distance" }];
    for (const lap of laps) {
      if (lap.lapNumber !== selectedLap.lapNumber && lap.lapNumber !== bestLap.lapNumber) {
        list.push({
          label: `Lap ${lap.lapNumber}`,
          stroke: "rgba(148, 163, 184, 0.35)",
          width: 1,
        });
      }
    }
    if (selectedLap.lapNumber !== bestLap.lapNumber) {
      list.push({
        label: `Best (Lap ${bestLap.lapNumber})`,
        stroke: "#64748b",
        width: 1.5,
        dash: [5, 4],
      });
    }
    list.push({
      label: `Lap ${selectedLap.lapNumber}`,
      stroke: "#e11d48",
      width: 2,
    });
    return list;
  }, [laps, selectedLap.lapNumber, bestLap.lapNumber, compareReference]);

  const inputsData = useMemo<uPlot.AlignedData>(
    () =>
      compareReference
        ? [
            distX,
            selectedLap.brakePct,
            selectedLap.throttlePct,
            compareReference.lap.brakePct,
            compareReference.lap.throttlePct,
          ]
        : [distX, selectedLap.brakePct, selectedLap.throttlePct],
    [distX, selectedLap.brakePct, selectedLap.throttlePct, compareReference],
  );

  const inputsSeries = useMemo<uPlot.Series[]>(
    () =>
      compareReference
        ? [
            { label: "Distance" },
            {
              label: `${compareReference.primaryLabel} brake %`,
              stroke: "#e5262f",
              fill: "rgba(229, 38, 47, 0.22)",
              width: 1.4,
            },
            {
              label: `${compareReference.primaryLabel} throttle %`,
              stroke: "#1aa34a",
              width: 1.8,
            },
            {
              label: `${compareReference.referenceLabel} brake %`,
              stroke: "rgba(249, 115, 22, 0.7)",
              width: 1.2,
              dash: [4, 4],
            },
            {
              label: `${compareReference.referenceLabel} throttle %`,
              stroke: "rgba(6, 182, 212, 0.7)",
              width: 1.3,
              dash: [4, 4],
            },
          ]
        : [
            { label: "Distance" },
            {
              label: "Brake %",
              stroke: "#e5262f",
              fill: "rgba(229, 38, 47, 0.25)",
              width: 1.4,
            },
            {
              label: "Throttle %",
              stroke: "#1aa34a",
              width: 1.8,
            },
          ],
    [compareReference],
  );

  const { deltaData, deltaSeries, deltaRange } = useMemo(() => {
    const arrays: ArrayLike<number>[] = [distX];
    const series: uPlot.Series[] = [{ label: "Distance" }];
    let maxAbs = 1;

    const zero = new Float32Array(n);
    arrays.push(zero);
    series.push({
      label: compareReference ? compareReference.referenceLabel : "Best",
      stroke: "rgba(148, 163, 184, 0.6)",
      width: 1,
    });

    const refLap = compareReference ? compareReference.lap : bestLap;
    const computeDelta = (lap: LapTrace) => {
      const d = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const diff = (lap.timeS[i] ?? 0) - (refLap.timeS[i] ?? 0);
        d[i] = diff;
        const abs = Math.abs(diff);
        if (abs > maxAbs) maxAbs = abs;
      }
      return d;
    };

    if (compareReference) {
      arrays.push(computeDelta(selectedLap));
      series.push({
        label: compareReference.primaryLabel,
        stroke: "#e11d48",
        width: 2,
      });
    } else {
      for (const lap of laps) {
        if (lap.lapNumber !== selectedLap.lapNumber && lap.lapNumber !== bestLap.lapNumber) {
          arrays.push(computeDelta(lap));
          series.push({
            label: `Lap ${lap.lapNumber}`,
            stroke: "rgba(148, 163, 184, 0.35)",
            width: 1,
          });
        }
      }

      if (selectedLap.lapNumber !== bestLap.lapNumber) {
        arrays.push(computeDelta(selectedLap));
        series.push({
          label: `Lap ${selectedLap.lapNumber}`,
          stroke: "#e11d48",
          width: 2,
        });
      }
    }

    const bound = Math.ceil(maxAbs);
    return {
      deltaData: arrays as uPlot.AlignedData,
      deltaSeries: series,
      deltaRange: [-bound, bound] as [number, number],
    };
  }, [distX, n, laps, selectedLap, bestLap, compareReference]);

  return (
    <div className="space-y-4">
      <SingleUPlot
        title={
          compareReference
            ? `Speed (km/h) · ${compareReference.primaryLabel} (red) vs ${compareReference.referenceLabel} (blue dashed)`
            : "Speed (km/h)"
        }
        data={speedData}
        series={speedSeries}
        yRange={[0, 300]}
        height={130}
        cursorIdx={cursorIdx}
        playing={playing}
        programmaticRef={programmaticRef}
        onCursorChange={onCursorChange}
        syncKey="pacelens-traces"
      />
      <SingleUPlot
        title={
          compareReference
            ? "Throttle & brake (%) · A solid (green/red), B dashed (cyan/orange)"
            : "Throttle (green) and brake (red)"
        }
        data={inputsData}
        series={inputsSeries}
        yRange={[0, 100]}
        height={120}
        cursorIdx={cursorIdx}
        playing={playing}
        programmaticRef={programmaticRef}
        onCursorChange={onCursorChange}
        syncKey="pacelens-traces"
      />
      <SingleUPlot
        title={
          compareReference
            ? `Time delta (s) · ${compareReference.primaryLabel} minus ${compareReference.referenceLabel} (below 0 = A ahead)`
            : selectedLap.lapNumber === bestLap.lapNumber
              ? "Time gap to best lap (s) · best lap is the flat zero line"
              : "Time gap to best lap (s) · selected lap in red, other laps faint"
        }
        data={deltaData}
        series={deltaSeries}
        yRange={deltaRange}
        height={120}
        cursorIdx={cursorIdx}
        playing={playing}
        programmaticRef={programmaticRef}
        onCursorChange={onCursorChange}
        syncKey="pacelens-traces"
      />
    </div>
  );
}
