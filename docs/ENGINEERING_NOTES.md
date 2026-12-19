# Engineering Notes — What Building PaceLens Taught Us

A brief summary of the sharpest technical problems encountered while building PaceLens.

## 1. Reverse-Engineering ACC MoTeC `.ld` / `.ldx` Quirks

Validating `parseLd` against MoTeC i2 exports uncovered several Assetto Corsa Competizione-specific behaviors:

- **Drifting `EN_*` and `TIME` channels:** The 50 Hz `TIME` and `EN_*` channels drift relative to the real telemetry recording (~989 s vs ~934 s on a 15-minute stint). Lap slicing must anchor to channel sample frequencies (`freqHz`) and `.ldx` beacon timestamps (`Time` in microseconds).
- **Zeroed `LAP_BEACON`:** ACC writes `LAP_BEACON` as all zeros in `.ld`; reliable lap splits require `<MarkerGroup Name="Beacons">` in the companion `.ldx` XML, with a yaw-based fallback (`approx: true`) when `.ld` is dropped alone.
- **Metadata pointer indirection:** Vehicle names (e.g. `NSX GT3 EVO`) are often blank in header offset `0xde` and must be resolved via `eventPtr -> venuePtr -> vehiclePtr`.
- **Unit discrepancies:** `SPEED` and `WHEEL_SPEED_*` log in `m/s` (scaled `× 3.6`), `STEERANGLE` logs steering-wheel degrees (`÷ 11` for road-wheel angle), and `G_LAT` / `G_LON` carry `m/s2` labels in channel metadata while already storing `g` values.

## 2. Smooth Playback at `1×` and in Slow Corners

Distance-normalized telemetry puts one sample every `5 m`. At `50 km/h` (`13.9 m/s`), one step lasts `~0.36 s`. Early playback snapped to `Math.round(cursorIdx)` on every `requestAnimationFrame` tick (`~16 ms`), which rounded straight back to the same integer index on every frame and visibly stalled at `1×` speed. Fixing playback ([useLapPlayback.ts](../apps/web/src/hooks/useLapPlayback.ts)) required accumulating continuous elapsed `playTimeS` and inverting `timeS` monotonically via binary search + fractional interpolation.

## 3. Syncing `uPlot` Cursors Without Hijacking Playback

Wiring `uPlot`'s `setCursor` hook directly to state caused passive mouse hovers and programmatic cursor updates to pause playback. Guarding `setCursor` with `programmaticRef` and `pointerPressedRef` in [TraceCharts.tsx](../packages/ui/src/TraceCharts.tsx) keeps hover tooltips responsive without interrupting playback.

## 4. Production Azure Pipeline Edge Cases

- **`.ldz` vs `.ld.gz` on static hosts:** `vite preview` (`sirv`) auto-injects `Content-Encoding: gzip` for `.gz` assets inconsistently across dev/preview servers, causing double-decompression errors in `DecompressionStream("gzip")`. Renaming the bundled fixture to `.ldz` and checking magic bytes (`0x1f 0x8b`) eliminated the ambiguity.
- **Azure Functions + `pnpm` symlinks:** `pnpm --prod deploy` leaves workspace symlinks inside `node_modules/.pnpm` that break after zip upload to Linux Consumption Functions. Packing `@pacelens/core` as a tarball (`npm pack`) and running a flat `npm install --omit=dev` produces a clean symlink-free bundle ([ci.yml](../.github/workflows/ci.yml)).
- **ACA Workload Profiles & Event Grid sync:** Switching Container Apps to a `Consumption` Workload Profile and waiting for `syncfunctiontriggers` before activating `eventgrid.bicep` ensures Event Grid webhook validation succeeds reliably on deploys.
