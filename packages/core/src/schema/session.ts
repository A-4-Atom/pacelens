import { z } from "zod";

export const CURRENT_SESSION_SCHEMA = 1 as const;

export const LapSummarySchema = z.object({
  lapNumber: z.number().int().positive(),
  timeMs: z.number().positive(),
  startTimeS: z.number().nonnegative(),
  endTimeS: z.number().positive(),
  rawDistanceM: z.number().positive(),
  approx: z.boolean(),
});

export const BrakingZoneSchema = z.object({
  index: z.number().int().positive(),
  startDistM: z.number().nonnegative(),
  endDistM: z.number().nonnegative(),
  entrySpeedKmh: z.number().nonnegative(),
  minSpeedKmh: z.number().nonnegative(),
  maxBrakePct: z.number().min(0).max(100),
});

export const InsightSchema = z.object({
  id: z.string(),
  title: z.string(),
  detail: z.string(),
  severity: z.enum(["info", "warn"]),
});

export const SessionStatsSchema = z.object({
  bestLapNumber: z.number().int().positive(),
  bestLapTimeMs: z.number().positive(),
  topSpeedKmh: z.number().nonnegative(),
  avgSpeedKmh: z.number().nonnegative(),
  spreadMs: z.number().nonnegative(),
  timedLapCount: z.number().int().positive(),
  totalLapsRecorded: z.number().int().positive().nullable(),
});

export const SessionMetaSchema = z.object({
  venue: z.string(),
  vehicle: z.string(),
  driver: z.string(),
  date: z.string(),
  time: z.string(),
  hasLdx: z.boolean(),
  gridStepM: z.number().positive(),
  gridCount: z.number().int().positive(),
});

export type LapSummary = z.infer<typeof LapSummarySchema>;
export type BrakingZone = z.infer<typeof BrakingZoneSchema>;
export type Insight = z.infer<typeof InsightSchema>;
export type SessionStats = z.infer<typeof SessionStatsSchema>;
export type SessionMeta = z.infer<typeof SessionMetaSchema>;

export interface LapTrace {
  lapNumber: number;
  timeMs: number;
  approx: boolean;
  /** Elapsed time from lap start at each distance sample (seconds). */
  timeS: Float32Array;
  /** Speed at each distance sample (km/h). */
  speedKmh: Float32Array;
  /** Throttle at each distance sample (0..100). */
  throttlePct: Float32Array;
  /** Brake at each distance sample (0..100). */
  brakePct: Float32Array;
  /** Road-wheel steering angle (deg, steering wheel / 11). */
  steerDeg: Float32Array;
  /** Gear (0..6). */
  gear: Float32Array;
  /** Lateral acceleration (g). */
  latG: Float32Array;
  /** Longitudinal acceleration (g). */
  lonG: Float32Array;
  brakingZones: BrakingZone[];
}

export interface TrackOutline {
  lengthM: number;
  direction: "clockwise" | "counter-clockwise";
  x: Float32Array;
  y: Float32Array;
}

export interface Session {
  schemaVersion: typeof CURRENT_SESSION_SCHEMA;
  meta: SessionMeta;
  stats: SessionStats;
  laps: LapSummary[];
  lapTraces: LapTrace[];
  track: TrackOutline;
  insights: Insight[];
}

export const SessionMetaValidationSchema = z.object({
  schemaVersion: z.literal(CURRENT_SESSION_SCHEMA),
  stats: SessionStatsSchema,
  laps: z.array(LapSummarySchema).min(1),
  insights: z.array(InsightSchema),
});
