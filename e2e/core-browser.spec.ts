import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import type { parseLd, parseLdx } from "../packages/core/dist/index.js";

const CORE_DIST = resolve(import.meta.dirname, "../packages/core/dist");
const LARGE_DIR = resolve(import.meta.dirname, "../fixtures-large");
const MONZA_LD = resolve(LARGE_DIR, "monza-honda_nsx_gt3_evo-6-2026.12.08-14.07.16.ld");
const MONZA_LDX = resolve(LARGE_DIR, "monza-honda_nsx_gt3_evo-6-2026.12.08-14.07.16.ldx");

interface CoreGlobal {
  parseLd: typeof parseLd;
  parseLdx: typeof parseLdx;
}

interface BrowserResult {
  venue: string;
  vehicle: string;
  channelCount: number;
  maxSpeed: number;
  lapTimesMs: number[];
  parseMs: number;
}

test("runs @pacelens/core parseLd and parseLdx in a real browser runtime", async ({ page }) => {
  test.skip(!existsSync(MONZA_LD) || !existsSync(MONZA_LDX), "Monza raw files not present");

  const ldBytes = readFileSync(MONZA_LD);
  const ldxBytes = readFileSync(MONZA_LDX);

  const server = createServer((req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0] ?? "/";
    if (urlPath === "/") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(
        '<!doctype html><html><body><script type="module">import { parseLd } from "/core/ld/index.js"; import { parseLdx } from "/core/ldx/index.js"; window.__pacelensCore = { parseLd, parseLdx }; window.__coreReady = true;</script></body></html>',
      );
      return;
    }
    if (urlPath === "/monza.ld") {
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.end(ldBytes);
      return;
    }
    if (urlPath === "/monza.ldx") {
      res.writeHead(200, { "Content-Type": "application/xml" });
      res.end(ldxBytes);
      return;
    }
    if (urlPath.startsWith("/core/")) {
      const rel = urlPath.slice("/core/".length).replace(/\.\./g, "");
      const filePath = resolve(CORE_DIST, rel);
      if (existsSync(filePath)) {
        res.writeHead(200, { "Content-Type": "application/javascript" });
        res.end(readFileSync(filePath));
        return;
      }
    }
    res.writeHead(404);
    res.end("Not found");
  });

  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("Failed to bind local test server");
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await page.goto(baseUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __coreReady?: boolean }).__coreReady),
    );
    const result = await page.evaluate<BrowserResult>(async () => {
      const core = (window as unknown as { __pacelensCore: CoreGlobal }).__pacelensCore;
      const [ldRes, ldxRes] = await Promise.all([fetch("/monza.ld"), fetch("/monza.ldx")]);
      const [ldBuf, ldxBuf] = await Promise.all([ldRes.arrayBuffer(), ldxRes.arrayBuffer()]);

      const t0 = performance.now();
      const ld = core.parseLd(ldBuf);
      const ldx = core.parseLdx(ldxBuf);
      const parseMs = performance.now() - t0;

      const speed = ld.channels.find((c) => c.name === "SPEED");
      let maxSpeed = -Infinity;
      for (const v of speed?.values ?? []) {
        if (v > maxSpeed) maxSpeed = v;
      }

      return {
        venue: ld.header.venue,
        vehicle: ld.header.vehicle,
        channelCount: ld.channels.length,
        maxSpeed,
        lapTimesMs: ldx.lapTimesMs,
        parseMs,
      };
    });

    expect(result.venue).toBe("monza");
    expect(result.vehicle).toBe("NSX GT3 EVO");
    expect(result.channelCount).toBe(55);
    expect(result.maxSpeed).toBeCloseTo(74.93, 2);
    expect(result.lapTimesMs).toEqual([128_562, 125_157, 126_492, 123_157, 124_042]);
    expect(result.parseMs).toBeLessThan(500);
  } finally {
    server.close();
  }
});
