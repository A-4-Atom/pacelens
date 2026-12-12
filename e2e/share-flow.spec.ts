import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";

const FIXTURES_DIR = resolve(import.meta.dirname, "../fixtures");
const TRIMMED_LDZ = resolve(FIXTURES_DIR, "monza-sample.ldz");
const TRIMMED_LDX = resolve(FIXTURES_DIR, "monza-sample.ldx");

const SHARE_E2E_URL = process.env.SHARE_E2E_URL || "http://127.0.0.1:4173";
const RUN_DOCKER_SHARE_E2E = process.env.SHARE_E2E === "1";

test("renders privacy page and handles unconfigured/missing shared links gracefully", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/privacy");
  await expect(page.getByRole("heading", { name: /Privacy & Data Retention/i })).toBeVisible();
  await expect(page.getByText(/30 days/i).first()).toBeVisible();

  await page.goto("http://127.0.0.1:4173/s/b7c12a34-5678-4abc-9def-0123456789ab");
  await expect(
    page.getByRole("heading", { name: /Share viewer not configured|Shared session not found/i }),
  ).toBeVisible();
});

test.describe("full Share -> /s/:id -> Delete E2E (Docker / Azurite stack)", () => {
  test.skip(
    !RUN_DOCKER_SHARE_E2E,
    "Set SHARE_E2E=1 with docker compose running to test full Share E2E",
  );

  test("drops telemetry, shares to Azurite, opens /s/:id, and deletes session", async ({
    page,
  }) => {
    const ldBuffer = gunzipSync(readFileSync(TRIMMED_LDZ));
    const ldxBuffer = readFileSync(TRIMMED_LDX);

    await page.goto(`${SHARE_E2E_URL}/`);
    await page.locator('input[type="file"]').setInputFiles([
      {
        name: "monza-share.ld",
        mimeType: "application/octet-stream",
        buffer: ldBuffer,
      },
      {
        name: "monza-share.ldx",
        mimeType: "application/xml",
        buffer: ldxBuffer,
      },
    ]);

    await page.waitForURL("**/session", { timeout: 15_000 });
    await expect(page.getByRole("heading", { name: /Monza · NSX GT3 EVO/i })).toBeVisible();

    const shareButton = page.getByRole("button", { name: "Share", exact: true });
    await expect(shareButton).toBeEnabled();
    await shareButton.click();

    const shareLink = page.locator('a[href^="/s/"]');
    await expect(shareLink).toBeVisible({ timeout: 20_000 });
    const shareHref = await shareLink.getAttribute("href");
    expect(shareHref).toMatch(/^\/s\/[0-9a-f-]{36}$/i);

    await page.goto(`${SHARE_E2E_URL}${shareHref!}`);
    await expect(page.getByText("Shared link")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: /Monza · NSX GT3 EVO/i })).toBeVisible();
    await expect(page.getByText("2:03.157").first()).toBeVisible();
    await expect(page.locator(".uplot")).toHaveCount(3);

    const deleteButton = page.getByRole("button", { name: "Delete", exact: true });
    await expect(deleteButton).toBeVisible();
    await deleteButton.click();

    await expect(page.getByRole("heading", { name: /Session deleted/i })).toBeVisible({
      timeout: 10_000,
    });

    await page.reload();
    await expect(page.getByRole("heading", { name: /Shared session not found/i })).toBeVisible({
      timeout: 10_000,
    });
  });
});
