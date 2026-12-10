---
name: pacelens-telemetry
description: >-
  Reference and workflow for ACC MoTeC .ld/.ldx binary parsing, unit conventions,
  track reconstruction, and fixture trimming. Use when modifying packages/core or tools.
---

# PaceLens Telemetry & Binary Format Guide

Use this skill when editing `@pacelens/core` (`packages/core/src/`) or `@pacelens/tools` (`tools/src/`).

## Verified ACC MoTeC `.ld` Layout

- **File header (`0x0000`):**
  - `0x00` (`u32`): marker `0x40`
  - `0x08` (`u32`): `metaPtr` (linked list head of channel structs)
  - `0x0c` (`u32`): `dataPtr` (start of channel sample data)
  - `0x24` (`u32`): `eventPtr` (optional linked event -> `venuePtr` at `+0x480` -> `vehiclePtr` at `+0x44a`)
  - `0x5e` (`char[16]`): date (`DD/MM/YYYY`), `0x7e` (`char[16]`): time (`HH:MM:SS`)
  - `0x9e` (`char[64]`): driver, `0xde` (`char[64]`): header vehicle, `0x15e` (`char[64]`): header venue
  - Note: ACC often leaves `0xde` blank and stores the car name (e.g. `NSX GT3 EVO`) via `eventPtr -> venuePtr -> vehiclePtr`. `parseLd` checks both.
- **Channel struct (`124` bytes):**
  - `+0x00` (`u32`): `prevPtr`, `+0x04` (`u32`): `nextPtr`
  - `+0x08` (`u32`): `dataPtr`, `+0x0c` (`u32`): `sampleCount`
  - `+0x12` (`u16`): `datatype` (`7` = float, `3`/`5` = int), `+0x14` (`u16`): `datasize` (`1`/`2`/`4`)
  - `+0x16` (`u16`): `freqHz`, `+0x18..+0x1e` (`i16`): `shift`, `mul`, `scale`, `dec`
  - `+0x20` (`char[32]`): `name`, `+0x40` (`char[8]`): `shortName`, `+0x48` (`char[12]`): `unit`
  - Scaling: `(raw * mul) / (scale || 1) * 10^(-dec) + shift`

## Verified ACC Channel Quirks

1. **Ignore `EN_*` and `TIME` (50 Hz):** They run on a drifting timebase (~989 s vs ~934 s for real telemetry).
2. **`LAP_BEACON` in `.ld` is all zeros:** Lap boundaries come from `.ldx` `<MarkerGroup Name="Beacons">` (`Time` in microseconds). Keep yaw-based fallback detection flagged `approx: true` when `.ldx` is omitted.
3. **Unit conventions (confirmed against ACC `base_ACC` MoTeC workspace):**
   - `SPEED`, `WHEEL_SPEED_*`: logged in `m/s` -> multiply by `3.6` for `km/h`.
   - `G_LAT`, `G_LON`: labeled `m/s2` in header, values are already in `g`.
   - `STEERANGLE`: steering-wheel degrees -> divide by `11` for road-wheel degrees.
   - `GEAR`: `0..6`, no offset.
   - `BUMPSTOPUP_RIDE_LF` / `RF` (200 Hz): non-zero fraction flags bump-stop engagement.
4. **Track outline:** Integrate `ROTY` (`rad/s`) and `SPEED` (`m/s`) over the best complete timed lap, distribute endpoint drift linearly for loop closure, and derive `clockwise` (`totalTurnRad < 0`) vs `counter-clockwise`.

## Fixture Trimming (`tools/`)

- Regenerate the committed 2-lap 55-channel Monza fixture from `fixtures-large/`:
  ```bash
  pnpm --filter @pacelens/tools build
  pnpm --filter @pacelens/tools trim-monza
  ```
- Outputs `fixtures/monza-sample.ldz` (~2.26 MB gzipped `.ld`) and `fixtures/monza-sample.ldx`.
- Verify changes with `pnpm --filter @pacelens/core test` and `pnpm test:browser`.
