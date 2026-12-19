import type { CornerSectorComparison, LapDrivingStyle, SessionConsistency } from "@pacelens/core";
import { formatLapTimeMs, formatSignedDeltaS } from "./format.js";

export function SessionDepthCard({
  drivingStyle,
  consistency,
}: {
  drivingStyle: LapDrivingStyle | null;
  consistency: SessionConsistency;
}) {
  return (
    <section className="grid gap-3 lg:grid-cols-2">
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Driving style {drivingStyle ? `· Lap ${drivingStyle.lapNumber}` : ""}
          </h2>
          {drivingStyle ? (
            <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
              Peak {drivingStyle.maxLatG.toFixed(2)}g lat · {drivingStyle.maxBrakeG.toFixed(2)}g
              decel
            </span>
          ) : null}
        </div>

        {drivingStyle ? (
          <>
            <div
              className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
              aria-label="Lap input time split"
            >
              <div
                style={{ width: `${drivingStyle.fullThrottlePct}%` }}
                className="bg-emerald-500"
                title={`Full throttle: ${drivingStyle.fullThrottlePct}%`}
              />
              <div
                style={{ width: `${drivingStyle.partialThrottlePct}%` }}
                className="bg-amber-400"
                title={`Partial throttle: ${drivingStyle.partialThrottlePct}%`}
              />
              <div
                style={{ width: `${drivingStyle.brakingPct}%` }}
                className="bg-red-500"
                title={`Braking: ${drivingStyle.brakingPct}%`}
              />
              <div
                style={{ width: `${drivingStyle.coastingPct}%` }}
                className="bg-slate-400 dark:bg-slate-600"
                title={`Coasting: ${drivingStyle.coastingPct}%`}
              />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MetricTile
                label="Full throttle"
                value={`${drivingStyle.fullThrottlePct.toFixed(1)}%`}
                tone="emerald"
              />
              <MetricTile
                label="Braking"
                value={`${drivingStyle.brakingPct.toFixed(1)}%`}
                tone="red"
              />
              <MetricTile label="Coasting" value={`${drivingStyle.coastingPct.toFixed(1)}%`} />
              <MetricTile
                label="Trail braking"
                value={`${drivingStyle.trailBrakingPct.toFixed(1)}%`}
              />
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Select a lap to inspect driving-style input distribution.
          </p>
        )}
      </div>

      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Pace &amp; consistency
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {consistency.timedLapCount} timed {consistency.timedLapCount === 1 ? "lap" : "laps"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Theoretical best ~
            </div>
            <div className="mt-0.5 text-lg font-bold tabular-nums">
              {formatLapTimeMs(consistency.theoreticalBestMs)}
            </div>
            {consistency.potentialGainMs > 0 ? (
              <div className="text-[11px] font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                -{(consistency.potentialGainMs / 1000).toFixed(3)} s potential
              </div>
            ) : null}
          </div>
          <MetricTile label="Average lap" value={formatLapTimeMs(consistency.avgLapTimeMs)} />
          <MetricTile label="Median lap" value={formatLapTimeMs(consistency.medianLapTimeMs)} />
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Consistency
            </div>
            <div className="mt-0.5 text-lg font-bold tabular-nums">
              {consistency.consistencyPct !== null
                ? `${consistency.consistencyPct.toFixed(1)}%`
                : "Single lap"}
            </div>
            {consistency.consistencyPct !== null ? (
              <div className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                ±{(consistency.stdDevMs / 1000).toFixed(3)} s σ
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function MetricTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "emerald" | "red";
}) {
  const colorClass =
    tone === "emerald"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "red"
        ? "text-red-600 dark:text-red-400"
        : "";
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </div>
      <div className={`mt-0.5 text-lg font-bold tabular-nums ${colorClass}`}>{value}</div>
    </div>
  );
}

export function CornerComparisonTable({
  corners,
  isBestLapSelected,
  onJumpToIdx,
}: {
  corners: CornerSectorComparison[];
  isBestLapSelected: boolean;
  onJumpToIdx: (idx: number) => void;
}) {
  if (corners.length === 0) {
    return (
      <p className="text-sm text-slate-500 dark:text-slate-400">
        No major braking zones detected on the best lap.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm tabular-nums">
        <thead>
          <tr className="text-left text-xs font-semibold text-slate-500 dark:text-slate-400">
            <th className="px-2 py-1.5">Segment</th>
            <th className="px-2 py-1.5">Distance</th>
            <th className="px-2 py-1.5">Brake point</th>
            <th className="px-2 py-1.5">Brake dur</th>
            <th className="px-2 py-1.5">Entry → Min</th>
            <th className="px-2 py-1.5">Max brake</th>
            <th className="px-2 py-1.5 text-right">
              {isBestLapSelected ? "Best time" : "Delta vs best"}
            </th>
          </tr>
        </thead>
        <tbody>
          {corners.map((c) => {
            const z = c.selectedZone ?? c.bestZone;
            const deltaColor =
              c.deltaS > 0.005
                ? "font-semibold text-red-600 dark:text-red-400"
                : c.deltaS < -0.005
                  ? "font-semibold text-emerald-600 dark:text-emerald-400"
                  : "text-slate-500 dark:text-slate-400";
            return (
              <tr
                key={c.id}
                onClick={() => onJumpToIdx(c.jumpIdx)}
                title="Click to jump playback cursor to this segment"
                className="cursor-pointer border-t border-slate-200 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60"
              >
                <td className="px-2 py-2 font-medium">{c.label}</td>
                <td className="px-2 py-2 text-slate-500 dark:text-slate-400">
                  {c.startDistM}–{c.endDistM} m
                </td>
                <td className="px-2 py-2">
                  {z ? (
                    <>
                      <span>{z.startDistM} m</span>
                      {!isBestLapSelected &&
                      c.brakePointDeltaM !== null &&
                      c.brakePointDeltaM !== 0 ? (
                        <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">
                          ({c.brakePointDeltaM > 0 ? `+${c.brakePointDeltaM}` : c.brakePointDeltaM}{" "}
                          m)
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-2 py-2">
                  {c.selectedBrakeDurationS !== null ? (
                    <span>{c.selectedBrakeDurationS.toFixed(2)} s</span>
                  ) : c.bestBrakeDurationS !== null ? (
                    <span className="text-slate-400">
                      — (best {c.bestBrakeDurationS.toFixed(2)} s)
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-2 py-2">
                  {z ? (
                    <>
                      <span>
                        {z.entrySpeedKmh} → {z.minSpeedKmh} km/h
                      </span>
                      {!isBestLapSelected &&
                      c.minSpeedDeltaKmh !== null &&
                      c.minSpeedDeltaKmh !== 0 ? (
                        <span
                          className={`ml-1.5 text-xs ${
                            c.minSpeedDeltaKmh > 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-red-600 dark:text-red-400"
                          }`}
                        >
                          ({c.minSpeedDeltaKmh > 0 ? `+${c.minSpeedDeltaKmh}` : c.minSpeedDeltaKmh})
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-2 py-2">
                  {z ? `${z.maxBrakePct}%` : <span className="text-slate-400">—</span>}
                </td>
                <td className={`px-2 py-2 text-right ${isBestLapSelected ? "" : deltaColor}`}>
                  {isBestLapSelected ? `${c.bestTimeS.toFixed(2)} s` : formatSignedDeltaS(c.deltaS)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        Click any row to jump the track map and traces to that segment. Theoretical best sums the
        fastest sectors across timed laps.
      </p>
    </div>
  );
}

export function StyleComparisonCard({
  styleA,
  styleB,
  labelA,
  labelB,
}: {
  styleA: LapDrivingStyle;
  styleB: LapDrivingStyle;
  labelA: string;
  labelB: string;
}) {
  const rows = [
    {
      label: "Full throttle",
      a: `${styleA.fullThrottlePct.toFixed(1)}%`,
      b: `${styleB.fullThrottlePct.toFixed(1)}%`,
      diff: styleA.fullThrottlePct - styleB.fullThrottlePct,
      unit: "%",
    },
    {
      label: "Braking",
      a: `${styleA.brakingPct.toFixed(1)}%`,
      b: `${styleB.brakingPct.toFixed(1)}%`,
      diff: styleA.brakingPct - styleB.brakingPct,
      unit: "%",
    },
    {
      label: "Coasting",
      a: `${styleA.coastingPct.toFixed(1)}%`,
      b: `${styleB.coastingPct.toFixed(1)}%`,
      diff: styleA.coastingPct - styleB.coastingPct,
      unit: "%",
    },
    {
      label: "Trail braking",
      a: `${styleA.trailBrakingPct.toFixed(1)}%`,
      b: `${styleB.trailBrakingPct.toFixed(1)}%`,
      diff: styleA.trailBrakingPct - styleB.trailBrakingPct,
      unit: "%",
    },
    {
      label: "Peak lateral G",
      a: `${styleA.maxLatG.toFixed(2)} g`,
      b: `${styleB.maxLatG.toFixed(2)} g`,
      diff: styleA.maxLatG - styleB.maxLatG,
      unit: " g",
    },
    {
      label: "Peak decel G",
      a: `${styleA.maxBrakeG.toFixed(2)} g`,
      b: `${styleB.maxBrakeG.toFixed(2)} g`,
      diff: styleA.maxBrakeG - styleB.maxBrakeG,
      unit: " g",
    },
  ];

  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        Driving style comparison
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm tabular-nums">
          <thead>
            <tr className="text-left text-xs font-semibold text-slate-500 dark:text-slate-400">
              <th className="px-2 py-1.5">Metric</th>
              <th className="px-2 py-1.5 text-red-600 dark:text-red-400">{labelA}</th>
              <th className="px-2 py-1.5 text-sky-600 dark:text-sky-400">{labelB}</th>
              <th className="px-2 py-1.5 text-right">A − B</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-slate-200 dark:border-slate-800">
                <td className="px-2 py-2 font-medium">{r.label}</td>
                <td className="px-2 py-2">{r.a}</td>
                <td className="px-2 py-2">{r.b}</td>
                <td className="px-2 py-2 text-right text-slate-600 dark:text-slate-300">
                  {r.diff > 0 ? `+${r.diff.toFixed(1)}` : r.diff.toFixed(1)}
                  {r.unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
