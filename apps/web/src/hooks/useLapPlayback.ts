import { useCallback, useEffect, useRef, useState } from "react";
import type { LapTrace } from "@pacelens/core";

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

/** Shared distance-indexed lap playback loop with continuous elapsed-time accumulation and keyboard scrubbing. */
export function useLapPlayback(selectedLap: LapTrace | null) {
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(4);
  const [cursorIdx, setCursorIdx] = useState(0);

  const maxIdx = selectedLap ? Math.max(0, selectedLap.speedKmh.length - 1) : 0;
  const cursorIdxRef = useRef(cursorIdx);
  cursorIdxRef.current = cursorIdx;

  const togglePlay = useCallback(() => {
    if (!playing && cursorIdxRef.current >= maxIdx - 1) {
      cursorIdxRef.current = 0;
      setCursorIdx(0);
    }
    setPlaying((p) => !p);
  }, [playing, maxIdx]);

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

  const jumpToIdx = useCallback((idx: number) => {
    setPlaying(false);
    setCursorIdx(idx);
  }, []);

  return {
    playing,
    setPlaying,
    rate,
    setRate,
    cursorIdx,
    setCursorIdx,
    maxIdx,
    togglePlay,
    jumpToIdx,
  };
}
