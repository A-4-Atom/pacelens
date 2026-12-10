import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseLd, parseLdx } from "../src/index.js";

const FIXTURES_DIR = resolve(import.meta.dirname, "../../../fixtures");
const TRIMMED_LD_GZ = resolve(FIXTURES_DIR, "monza-sample.ldz");
const TRIMMED_LDX = resolve(FIXTURES_DIR, "monza-sample.ldx");

const LARGE_DIR = resolve(import.meta.dirname, "../../../fixtures-large");
const MONZA_LD = resolve(LARGE_DIR, "monza-honda_nsx_gt3_evo-6-2026.12.08-14.07.16.ld");
const MONZA_LDX = resolve(LARGE_DIR, "monza-honda_nsx_gt3_evo-6-2026.12.08-14.07.16.ldx");
const HAS_MONZA = existsSync(MONZA_LD) && existsSync(MONZA_LDX);

describe("Monza committed trimmed golden fixture", () => {
  it("parses all 55 channels, metadata, speed, lateral g, and 2 timed laps", () => {
    const ldBytes = gunzipSync(readFileSync(TRIMMED_LD_GZ));
    const ldxBytes = readFileSync(TRIMMED_LDX);

    const ld = parseLd(ldBytes);
    expect(ld.header.venue).toBe("monza");
    expect(ld.header.vehicle).toBe("NSX GT3 EVO");
    expect(ld.header.date).toBe("08/12/2026");
    expect(ld.header.time).toBe("14:07:16");
    expect(ld.channels).toHaveLength(55);

    const speed = ld.channels.find((c) => c.name === "SPEED");
    expect(speed).toBeDefined();
    let maxSpeed = -Infinity;
    for (const v of speed?.values ?? []) {
      if (v > maxSpeed) maxSpeed = v;
    }
    expect(maxSpeed).toBeCloseTo(74.85, 2);

    const ldx = parseLdx(ldxBytes);
    expect(ldx.beaconsUs).toHaveLength(3);
    expect(ldx.lapTimesMs).toEqual([123_157, 124_042]);
    expect(ldx.details.fastestTimeMs).toBe(123_157);
  });
});

describe.skipIf(!HAS_MONZA)("Monza full local log (fixtures-large)", () => {
  it("parses all 55 channels, header metadata, speed, lateral g, and 5 timed laps", () => {
    const ldBytes = readFileSync(MONZA_LD);
    const ldxBytes = readFileSync(MONZA_LDX);

    const ld = parseLd(ldBytes);
    expect(ld.header.venue).toBe("monza");
    expect(ld.header.vehicle).toBe("NSX GT3 EVO");
    expect(ld.channels).toHaveLength(55);

    const speed = ld.channels.find((c) => c.name === "SPEED");
    let maxSpeed = -Infinity;
    for (const v of speed?.values ?? []) {
      if (v > maxSpeed) maxSpeed = v;
    }
    expect(maxSpeed).toBeCloseTo(74.93, 2);

    const gLat = ld.channels.find((c) => c.name === "G_LAT");
    let peakLatG = 0;
    for (const v of gLat?.values ?? []) {
      const abs = Math.abs(v);
      if (abs > peakLatG) peakLatG = abs;
    }
    expect(peakLatG).toBeCloseTo(2.32, 2);

    const beacon = ld.channels.find((c) => c.name === "LAP_BEACON");
    expect(beacon?.values.every((v) => v === 0)).toBe(true);

    const ldx = parseLdx(ldxBytes);
    expect(ldx.beaconsUs).toHaveLength(6);
    expect(ldx.lapTimesMs).toEqual([128_562, 125_157, 126_492, 123_157, 124_042]);
    expect(ldx.details.totalLaps).toBe(7);
    expect(ldx.details.fastestTimeMs).toBe(123_157);
  });
});
