import { useEffect, useRef } from "react";
import type { LapTrace, TrackOutline } from "@pacelens/core";

export type MapColorMode = "inputs" | "speed" | "delta";

export interface TrackMapProps {
  track: TrackOutline;
  selectedLap: LapTrace;
  bestLap: LapTrace;
  cursorIdx: number;
  mode: MapColorMode;
  compareMode?: boolean;
  referenceLabel?: string;
}

function findTimePosition(timeS: Float32Array, targetTimeS: number): number {
  const n = timeS.length;
  if (n === 0) return 0;
  if (targetTimeS <= 0) return 0;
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

export function TrackMap({
  track,
  selectedLap,
  bestLap,
  cursorIdx,
  mode,
  compareMode = false,
  referenceLabel = "Best lap ghost",
}: TrackMapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const n = track.x.length;
      if (n < 2) return;

      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (let i = 0; i < n; i++) {
        const px = track.x[i] ?? 0;
        const py = track.y[i] ?? 0;
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (py < y0) y0 = py;
        if (py > y1) y1 = py;
      }

      const spanX = Math.max(1, x1 - x0);
      const spanY = Math.max(1, y1 - y0);
      const pad = 20;
      const scale = Math.min((rect.width - 2 * pad) / spanX, (rect.height - 2 * pad) / spanY);
      const ox = (rect.width - scale * spanX) / 2;
      const oy = (rect.height - scale * spanY) / 2;

      const toScreen = (idx: number): [number, number] => {
        const a = Math.max(0, Math.min(n - 1, Math.floor(idx)));
        const b = Math.min(n - 1, a + 1);
        const f = Math.max(0, Math.min(1, idx - a));
        const px = (track.x[a] ?? 0) + ((track.x[b] ?? 0) - (track.x[a] ?? 0)) * f;
        const py = (track.y[a] ?? 0) + ((track.y[b] ?? 0) - (track.y[a] ?? 0)) * f;
        return [ox + (px - x0) * scale, rect.height - oy - (py - y0) * scale];
      };

      const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const fgColor = isDark ? "#e9ecf1" : "#12151a";
      const cardColor = isDark ? "#0f172a" : "#ffffff";
      const mutColor = isDark ? "#9aa4b3" : "#5d6675";
      const badColor = isDark ? "#ff4b55" : "#e5262f";
      const goodColor = isDark ? "#34d36b" : "#1aa34a";
      const warnColor = isDark ? "#f2c230" : "#e0a100";

      const stepM = track.lengthM / Math.max(1, n - 1);
      const isBestSelected = !compareMode && selectedLap.lapNumber === bestLap.lapNumber;
      const segDeltas = new Float32Array(Math.max(0, n - 1));
      if (mode === "delta" && !isBestSelected) {
        for (let i = 0; i < n - 1; i++) {
          const dtSel = (selectedLap.timeS[i + 1] ?? 0) - (selectedLap.timeS[i] ?? 0);
          const dtBest = (bestLap.timeS[i + 1] ?? 0) - (bestLap.timeS[i] ?? 0);
          segDeltas[i] = dtSel - dtBest;
        }
      }

      ctx.clearRect(0, 0, rect.width, rect.height);
      ctx.lineWidth = 7;
      ctx.lineCap = "round";

      for (let i = 0; i < n - 1; i++) {
        const [ax, ay] = toScreen(i);
        const [bx, by] = toScreen(i + 1);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        if (mode === "inputs") {
          const br = selectedLap.brakePct[i] ?? 0;
          const th = selectedLap.throttlePct[i] ?? 0;
          ctx.strokeStyle = br > 10 ? badColor : th > 95 ? goodColor : warnColor;
        } else if (mode === "delta") {
          if (isBestSelected) {
            ctx.strokeStyle = isDark ? "#64748b" : "#94a3b8";
          } else {
            const left = segDeltas[Math.max(0, i - 1)] ?? 0;
            const mid = segDeltas[i] ?? 0;
            const right = segDeltas[Math.min(segDeltas.length - 1, i + 1)] ?? 0;
            const smoothed = (left + mid + right) / 3;
            const deadzone = 0.00012 * stepM;
            const fullScale = Math.max(0.001, 0.0016 * stepM);
            if (Math.abs(smoothed) <= deadzone) {
              ctx.strokeStyle = isDark ? "#64748b" : "#94a3b8";
            } else if (smoothed < 0) {
              const t = Math.min(1, -smoothed / fullScale);
              ctx.strokeStyle = `hsl(142, ${Math.round(40 + 42 * t)}%, ${
                isDark ? Math.round(58 - 10 * t) : Math.round(50 - 14 * t)
              }%)`;
            } else {
              const t = Math.min(1, smoothed / fullScale);
              ctx.strokeStyle = `hsl(356, ${Math.round(45 + 45 * t)}%, ${
                isDark ? Math.round(64 - 8 * t) : Math.round(56 - 8 * t)
              }%)`;
            }
          }
        } else {
          const v = selectedLap.speedKmh[i] ?? 0;
          const norm = Math.min(1, Math.max(0, (v - 50) / 220));
          ctx.strokeStyle = `hsl(${220 - 220 * norm}, 85%, 52%)`;
        }
        ctx.stroke();
      }

      // Start/finish marker
      const [sx, sy] = toScreen(0);
      ctx.fillStyle = fgColor;
      ctx.fillRect(sx - 2, sy - 9, 4, 18);

      const drawDot = (idx: number, color: string, radius: number) => {
        const [dx, dy] = toScreen(idx);
        ctx.beginPath();
        ctx.arc(dx, dy, radius, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = cardColor;
        ctx.stroke();
      };

      const clampedCursor = Math.max(0, Math.min(n - 1, cursorIdx));
      if (compareMode || selectedLap.lapNumber !== bestLap.lapNumber) {
        const selIdxInt = Math.round(clampedCursor);
        const elapsed = selectedLap.timeS[selIdxInt] ?? 0;
        const bestPos = findTimePosition(bestLap.timeS, elapsed);
        drawDot(bestPos, mutColor, 6);
      }

      drawDot(clampedCursor, fgColor, 8);
    };

    draw();

    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", draw);

    return () => {
      observer.disconnect();
      mq.removeEventListener("change", draw);
    };
  }, [track, selectedLap, bestLap, cursorIdx, mode, compareMode]);

  const isBestSelected = !compareMode && selectedLap.lapNumber === bestLap.lapNumber;

  return (
    <div>
      <canvas ref={canvasRef} className="block h-72 w-full touch-pan-y lg:h-96" />
      {mode === "inputs" ? (
        <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
          <LegendDot color="#e5262f" label="Braking" />
          <LegendDot color="#1aa34a" label="Full throttle" />
          <LegendDot color="#e0a100" label="Partial / coast" />
          <LegendDot color="#64748b" label={referenceLabel} />
        </div>
      ) : mode === "delta" ? (
        <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
          {isBestSelected ? (
            <span>Viewing best lap (0.000 s delta) — pick another lap to compare gain/loss.</span>
          ) : (
            <>
              <LegendDot
                color="#1aa34a"
                label={compareMode ? "A faster than B" : "Gaining vs best"}
              />
              <LegendDot color="#64748b" label="Even" />
              <LegendDot
                color="#e5262f"
                label={compareMode ? "A slower than B" : "Losing vs best"}
              />
            </>
          )}
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Slow</span>
          <span
            className="inline-block h-2 w-24 rounded-full"
            style={{
              background:
                "linear-gradient(90deg, hsl(220,85%,52%), hsl(110,85%,52%), hsl(0,85%,52%))",
            }}
          />
          <span>Fast</span>
        </div>
      )}
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}
