export function formatLapTimeMs(ms: number): string {
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec - mins * 60).toFixed(3).padStart(6, "0");
  return `${mins}:${secs}`;
}

export function formatSeconds(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = (sec - mins * 60).toFixed(3).padStart(6, "0");
  return `${mins}:${rem}`;
}

export function formatSignedDeltaS(sec: number): string {
  const prefix = sec >= 0 ? "+" : "";
  return `${prefix}${sec.toFixed(2)} s`;
}
