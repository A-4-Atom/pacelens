import { describe, expect, it } from "vitest";
import { formatLapTimeMs, formatSeconds, formatSignedDeltaS } from "../src/format.js";

describe("@pacelens/ui formatters", () => {
  it("formats lap times in milliseconds", () => {
    expect(formatLapTimeMs(123_157)).toBe("2:03.157");
    expect(formatLapTimeMs(59_004)).toBe("0:59.004");
  });

  it("formats elapsed seconds and signed deltas", () => {
    expect(formatSeconds(65.5)).toBe("1:05.500");
    expect(formatSignedDeltaS(0.885)).toBe("+0.89 s");
    expect(formatSignedDeltaS(-0.42)).toBe("-0.42 s");
  });
});
