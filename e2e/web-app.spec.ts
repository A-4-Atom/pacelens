import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";

const FIXTURES_DIR = resolve(import.meta.dirname, "../fixtures");
const TRIMMED_LDZ = resolve(FIXTURES_DIR, "monza-sample.ldz");
const TRIMMED_LDX = resolve(FIXTURES_DIR, "monza-sample.ldx");
const LARGE_DIR = resolve(import.meta.dirname, "../fixtures-large");
const MONZA_LD = resolve(LARGE_DIR, "monza-honda_nsx_gt3_evo-6-2026.12.08-14.07.16.ld");
const MONZA_LDX = resolve(LARGE_DIR, "monza-honda_nsx_gt3_evo-6-2026.12.08-14.07.16.ldx");

test("loads real trimmed Monza sample session via Web Worker and verifies playback + guide", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/");
  await expect(page.getByRole("heading", { name: /See where you lose time/i })).toBeVisible();

  await page.getByRole("button", { name: "Try a sample session" }).click();
  await page.waitForURL("**/session", { timeout: 15_000 });

  await expect(page.getByRole("heading", { name: /Monza · NSX GT3 EVO/i })).toBeVisible();
  await expect(page.getByText("2:03.157").first()).toBeVisible();
  await expect(page.getByText(/Front-left bump stop is engaged/i)).toBeVisible();
  const shareButton = page.getByRole("button", { name: "Share", exact: true });
  await expect(shareButton).toBeVisible();
  if (process.env.SHARE_E2E === "1") {
    await expect(shareButton).toBeEnabled();
  } else {
    await expect(shareButton).toBeDisabled();
  }
  await expect(page.locator("canvas").first()).toBeVisible();
  await expect(page.locator(".uplot")).toHaveCount(3);

  await page.getByRole("button", { name: "Speed" }).click();
  await expect(page).toHaveURL(/mode=speed/);

  await page.getByRole("button", { name: "Gain / loss" }).click();
  await expect(page).toHaveURL(/mode=delta/);

  await expect(page.getByText(/Driving style/i)).toBeVisible();
  await expect(page.getByText(/Pace & consistency/i)).toBeVisible();
  await expect(page.getByText("Theoretical best ~", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Corner & braking breakdown/i })).toBeVisible();

  const scrubber = page.getByRole("slider", { name: "Lap distance scrubber" });
  const rateSelect = page.getByRole("combobox", { name: "Playback speed" });

  // Verify 1x, 4x, and 10x playback all advance smoothly without stalling
  await rateSelect.selectOption("1");
  await page.getByRole("button", { name: "▶ Play" }).click();
  await expect(page.getByRole("button", { name: "❚❚ Pause" })).toBeVisible();
  const v0 = Number(await scrubber.inputValue());
  await page.waitForTimeout(350);
  const v1x = Number(await scrubber.inputValue());
  expect(v1x).toBeGreaterThan(v0);

  await rateSelect.selectOption("4");
  await page.waitForTimeout(250);
  const v4x = Number(await scrubber.inputValue());
  expect(v4x).toBeGreaterThan(v1x);

  await rateSelect.selectOption("10");
  await page.waitForTimeout(250);
  const v10x = Number(await scrubber.inputValue());
  expect(v10x).toBeGreaterThan(v4x);

  await page.getByRole("button", { name: "❚❚ Pause" }).click();
  await expect(page.getByRole("button", { name: "▶ Play" })).toBeVisible();
  const pausedVal = Number(await scrubber.inputValue());
  await page.waitForTimeout(150);
  expect(Number(await scrubber.inputValue())).toBe(pausedVal);

  await page
    .getByRole("button", { name: /^Lap \d+$/ })
    .first()
    .click();
  await expect(page.getByRole("columnheader", { name: "Delta vs best" })).toBeVisible();
  await page.getByRole("cell", { name: "Zone 1", exact: true }).click();
  const zone1Val = Number(await scrubber.inputValue());
  expect(zone1Val).toBeGreaterThan(0);
  await page.getByRole("cell", { name: "Zone 2", exact: true }).click();
  const zone2Val = Number(await scrubber.inputValue());
  expect(zone2Val).toBeGreaterThan(zone1Val);

  await page.goto("http://127.0.0.1:4173/help/record-acc-telemetry");
  await expect(
    page.getByRole("heading", { name: /How to record telemetry in Assetto Corsa Competizione/i }),
  ).toBeVisible();
});

test("shows clear error alert when uploading an invalid .ld file", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/");
  await page.locator('input[type="file"]').setInputFiles({
    name: "corrupt.ld",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("not-a-valid-motec-ld-file"),
  });

  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(/too short|Invalid|Unexpected/i);
  await expect(page).toHaveURL("http://127.0.0.1:4173/");
});

test("shows mismatch warning when .ld and .ldx filenames differ", async ({ page }) => {
  const ldBuffer = gunzipSync(readFileSync(TRIMMED_LDZ));
  const ldxBuffer = readFileSync(TRIMMED_LDX);

  await page.goto("http://127.0.0.1:4173/");
  await page.locator('input[type="file"]').setInputFiles([
    {
      name: "monza-stint.ld",
      mimeType: "application/octet-stream",
      buffer: ldBuffer,
    },
    {
      name: "other-session.ldx",
      mimeType: "application/xml",
      buffer: ldxBuffer,
    },
  ]);

  await page.waitForURL("**/session", { timeout: 15_000 });
  await expect(page.getByRole("status")).toContainText(
    /Selected files have different names \(monza-stint\.ld vs other-session\.ldx\)/i,
  );
  await expect(page.getByRole("heading", { name: /Monza · NSX GT3 EVO/i })).toBeVisible();
});

test("parses full 20 MB Monza .ld and .ldx files and plays smoothly through slow corners", async ({
  page,
}) => {
  test.skip(!existsSync(MONZA_LD) || !existsSync(MONZA_LDX), "Monza raw files not present");

  await page.goto("http://127.0.0.1:4173/");
  await page.locator('input[type="file"]').setInputFiles([MONZA_LD, MONZA_LDX]);
  await page.waitForURL("**/session", { timeout: 15_000 });

  await expect(page.getByRole("heading", { name: /Monza · NSX GT3 EVO/i })).toBeVisible();
  await expect(page.getByText("2:03.157").first()).toBeVisible();
  await expect(page.getByText(/Front-left bump stop is engaged/i)).toBeVisible();
  await expect(page.locator(".uplot")).toHaveCount(3);

  const scrubber = page.getByRole("slider", { name: "Lap distance scrubber" });
  await scrubber.fill("140");
  await page.getByRole("combobox", { name: "Playback speed" }).selectOption("1");
  await page.getByRole("button", { name: "▶ Play" }).click();
  await page.waitForTimeout(600);
  expect(Number(await scrubber.inputValue())).toBeGreaterThan(143);
});

test("compares two sessions side by side on /compare", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/");
  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await page.waitForURL("**/compare");

  const sampleButtons = page.getByRole("button", { name: "Load Monza sample" });
  await expect(sampleButtons).toHaveCount(2);
  await sampleButtons.first().click();
  await expect(page.getByText(/monza · NSX GT3 EVO/i).first()).toBeVisible({ timeout: 15_000 });
  await sampleButtons.first().click();

  await expect(page.getByText("Lap delta (A − B)")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Driving style comparison")).toBeVisible();
  await expect(page.locator(".uplot")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: /Corner & braking breakdown/i })).toBeVisible();

  await expect(page.getByText("Session A faster")).toBeVisible();
  await page.getByRole("button", { name: "Swap A ↔ B" }).click();
  await expect(page.getByText("Session B faster")).toBeVisible();
});
