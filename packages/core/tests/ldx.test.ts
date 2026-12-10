import { describe, expect, it } from "vitest";
import { LdxParseError, parseLapTimeMs, parseLdx } from "../src/index.js";

const SAMPLE_LDX = `<?xml version="1.0"?>
<LDXFile Locale="English_India.1252" DefaultLocale="C" Version="1.6">
 <Layers>
  <Layer>
   <MarkerBlock>
    <MarkerGroup Name="Beacons" Index="0">
     <Marker Version="100" ClassName="BCN" Name="0, id=99" Flags="13" Time="1.84714000000000000e+08"/>
     <Marker Version="100" ClassName="BCN" Name="1, id=99" Flags="13" Time="3.13276000000000000e+08"/>
     <Marker Version="100" ClassName="BCN" Name="2, id=99" Flags="13" Time="4.38433000000000000e+08"/>
    </MarkerGroup>
   </MarkerBlock>
   <RangeBlock/>
  </Layer>
  <Details>
   <String Id="Total Laps" Value="4"/>
   <String Id="Fastest Time" Value="2:05.157"/>
   <String Id="Fastest Lap" Value="2"/>
  </Details>
 </Layers>
</LDXFile>`;

describe("parseLdx", () => {
  it("parses beacons, lap durations, and details", () => {
    const parsed = parseLdx(SAMPLE_LDX);
    expect(parsed.beaconsUs).toEqual([184_714_000, 313_276_000, 438_433_000]);
    expect(parsed.lapTimesMs).toEqual([128_562, 125_157]);
    expect(parsed.details).toEqual({
      totalLaps: 4,
      fastestTimeText: "2:05.157",
      fastestTimeMs: 125_157,
      fastestLapIndex: 2,
    });
  });

  it("parses Uint8Array input and enforces size limits", () => {
    const bytes = new TextEncoder().encode(SAMPLE_LDX);
    expect(parseLdx(bytes).lapTimesMs).toEqual([128_562, 125_157]);

    expect(() => parseLdx(bytes, { maxBytes: 32 })).toThrowError(LdxParseError);
    expect(() => parseLdx("<NotLdx />")).toThrowError(LdxParseError);
  });

  it("parses lap time strings", () => {
    expect(parseLapTimeMs("2:03.157")).toBe(123_157);
    expect(parseLapTimeMs("59.420")).toBe(59_420);
    expect(parseLapTimeMs("")).toBeNull();
  });
});
