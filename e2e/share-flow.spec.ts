import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";

const FIXTURES_DIR = resolve(import.meta.dirname, "../fixtures");
const TRIMMED_LDZ = resolve(FIXTURES_DIR, "monza-sample.ldz");
const TRIMMED_LDX = resolve(FIXTURES_DIR, "monza-sample.ldx");

const SHARE_E2E_URL = process.env.SHARE_E2E_URL || "http://127.0.0.1:4173";
const RUN_DOCKER_SHARE_E2E = process.env.SHARE_E2E === "1";

test("renders privacy, login, sessions, and profile routes cleanly", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/privacy");
  await expect(page.getByRole("heading", { name: /Privacy & Data Retention/i })).toBeVisible();
  await expect(page.getByText(/30 days/i).first()).toBeVisible();

  await page.goto("http://127.0.0.1:4173/s/b7c12a34-5678-4abc-9def-0123456789ab");
  await expect(
    page.getByRole("heading", { name: /Share viewer not configured|Shared session not found/i }),
  ).toBeVisible();

  await page.goto("http://127.0.0.1:4173/login");
  await expect(page.getByRole("heading", { name: /Sign in to PaceLens/i })).toBeVisible();

  await page.goto("http://127.0.0.1:4173/sessions");
  await expect(page.getByRole("heading", { name: /My sessions/i })).toBeVisible();

  await page.goto("http://127.0.0.1:4173/profile");
  await expect(page.getByRole("heading", { name: /Profile/i })).toBeVisible();
});

test.describe("full Share -> /s/:id -> Delete & Auth E2E (Docker / Azurite stack)", () => {
  test.skip(
    !RUN_DOCKER_SHARE_E2E,
    "Set SHARE_E2E=1 with docker compose running to test full Share & Auth E2E",
  );

  test("drops telemetry, shares anonymously, signs in, claims to My sessions, checks Profile, and deletes", async ({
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

    // Sign in locally and claim the anonymous session from My sessions
    await page.goto(`${SHARE_E2E_URL}/login`);
    await page.getByPlaceholder("Alex Driver").fill("Vikas E2E");
    await page.getByPlaceholder("driver@pacelens.local").fill("vikas@pacelens.local");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    await page.waitForURL("**/sessions", { timeout: 10_000 });
    await expect(page.getByRole("button", { name: /Claim to my account/i })).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole("button", { name: /Claim to my account/i }).click();
    const sessionCard = page
      .locator("div.rounded-2xl")
      .filter({ has: page.locator(`a[href="${shareHref!}"]`) });
    await expect(sessionCard).toBeVisible({ timeout: 10_000 });
    await expect(sessionCard).toContainText(/monza · NSX GT3 EVO/i);

    // Check Profile page
    await page.goto(`${SHARE_E2E_URL}/profile`);
    await expect(page.getByRole("main").getByText("vikas@pacelens.local")).toBeVisible();
    await expect(page.getByRole("main").getByText("Vikas E2E")).toBeVisible();

    // Return to My sessions and delete as authenticated owner
    await page.goto(`${SHARE_E2E_URL}/sessions`);
    await sessionCard.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(sessionCard).toHaveCount(0, { timeout: 10_000 });

    await page.goto(`${SHARE_E2E_URL}${shareHref!}`);
    await expect(page.getByRole("heading", { name: /Shared session not found/i })).toBeVisible({
      timeout: 10_000,
    });
  });
});
