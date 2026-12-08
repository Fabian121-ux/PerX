import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { enforceTestDatabaseIsolation } from "./utils/db-guard";

async function assertLayout(page: Page, width: number) {
  await page.setViewportSize({ width, height: 820 });
  const layout = page.getByTestId("discover-layout");
  const grid = page.getByTestId("discover-result-grid");
  await expect(layout).toBeVisible();
  await expect(grid.locator(":scope > article").first()).toBeVisible();
  await expect.poll(async () => layout.evaluate((root) => {
    const main = root.closest("main")!;
    const grid = root.querySelector<HTMLElement>('[data-testid="discover-result-grid"]')!;
    const bounds = grid.getBoundingClientRect();
    const parent = main.getBoundingClientRect();
    const offenders: string[] = [];
    for (const node of [root as HTMLElement, main, grid]) {
      if (node.scrollWidth > node.clientWidth + 1) offenders.push(node.className + ": horizontal overflow");
    }
    if (bounds.left < parent.left - 1 || bounds.right > parent.right + 1) offenders.push("grid outside dashboard");
    const expectedColumns = Math.max(1, Math.floor((bounds.width + 24) / (288 + 24)));
    const actualColumns = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length;
    if (actualColumns !== expectedColumns) offenders.push("unexpected result column count: " + actualColumns + " vs " + expectedColumns);
    for (const link of root.querySelectorAll<HTMLElement>('nav[aria-label="Workspaces"] a, nav[aria-label="Discovery categories"] a')) {
      if (link.scrollWidth > link.clientWidth + 1 || link.getBoundingClientRect().height < 44) offenders.push("clipped or undersized navigation: " + link.textContent);
    }
    for (const card of grid.querySelectorAll<HTMLElement>(":scope > article")) {
      const rect = card.getBoundingClientRect();
      if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1) offenders.push("result clipped");
      if (rect.width < Math.min(288, bounds.width) - 2) offenders.push("result squeezed");
      if (card.scrollWidth > card.clientWidth + 1) offenders.push("result content overflows");
    }
    return offenders;
  }), `Discover layout at ${width}px`).toEqual([]);
}

test("Discover fits small phones and laptops with real results and accessible filters", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  enforceTestDatabaseIsolation();
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL!, ssl: false });
  const viewer = randomUUID();
  const publisher = randomUUID();
  const marker = "discovery" + publisher.replaceAll("-", "").slice(0, 12);
  const token = randomBytes(32).toString("base64url");
  const username = marker;
  const widths = testInfo.project.name === "mobile-chrome" ? [320, 360, 390, 430] : [768, 1024, 1280, 1366, 1440];
  try {
    for (const [id, handle, name] of [[viewer, "view" + marker, "Discovery viewer"], [publisher, username, marker + " " + "Founder".repeat(8)]]) {
      await pool.query(
        `INSERT INTO "User" (id,email,username,name,"passwordHash","accountClassification","emailVerifiedAt","verificationStatus","onboardingDismissedAt","updatedAt")
         VALUES ($1,$2,$3,$4,'not-used-in-session-fixture','PUBLIC_BETA_USER',NOW(),'VERIFIED',NOW(),NOW())`,
        [id, handle + "@ptahx.test", handle, name],
      );
      await pool.query(
        `INSERT INTO "Profile" (id,"userId",headline,biography,location,"isDiscoverable","updatedAt")
         VALUES ($1,$2,$3,'Browser layout fixture','Lagos',true,NOW())`,
        [randomUUID(), id, marker + " " + "LongHeadline".repeat(12)],
      );
    }
    const listingIds = Array.from({ length: 3 }, () => randomUUID());
    for (let i = 0; i < 3; i++) {
      await pool.query(
        `INSERT INTO "Opportunity" (id,"ownerId",type,status,"moderationStatus",title,slug,summary,description,location,remote,skills,"publishedAt","updatedAt")
         VALUES ($1,$2,'SERVICE','PUBLISHED','APPROVED',$3,$4,$5,'Layout fixture',$6,false,$7,NOW(),NOW())`,
        [listingIds[i], publisher, marker + " " + "LongListingTitle".repeat(8), marker + "-" + i, "LongSummary".repeat(16), "LongLocation".repeat(9), ["LongSkill".repeat(10)]],
      );
    }
    await pool.query(
      `INSERT INTO "Session" (id,"tokenHash","userId","expiresAt","createdAt","lastSeenAt")
       VALUES ($1,$2,$3,$4,NOW(),NOW())`,
      [randomUUID(), createHash("sha256").update(token).digest("hex"), viewer, new Date(Date.now() + 3600e3)],
    );
    await page.context().addCookies([{
      name: process.env.SESSION_COOKIE_NAME ?? "ptahx_session", value: token,
      domain: "127.0.0.1", path: "/", httpOnly: true, sameSite: "Lax",
    }]);
    await page.setViewportSize({ width: widths[0], height: 820 });
    await page.goto("/app/discover?type=SERVICE&q=" + marker);
    await expect(page.getByTestId("discover-result-grid").locator(":scope > article")).toHaveCount(3);
    for (const width of widths) await assertLayout(page, width);
    await expect(page.getByRole("navigation", { name: "Discovery categories" }).getByRole("link", { name: "Services" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("textbox", { name: "Search people or listings" })).toHaveValue(marker);
    await page.setViewportSize({ width: widths[0], height: 820 });
    // Save from Discover without leaving the current results; then remove on a
    // narrow touch viewport without relying on hover or overlapping buttons.
    const title = marker + " " + "LongListingTitle".repeat(8);
    const listing = page.getByTestId("discover-result-grid").locator(":scope > article").first();
    const saveButton = listing.getByRole("button", { name: "Save " + title, exact: true });
    await expect(saveButton).toHaveAttribute("aria-pressed", "false");
    await saveButton.click();
    await expect(listing.getByRole("button", { name: "Remove " + title + " from saved items", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(url => url.pathname === "/app/discover");
    const savedRows = async () => (await pool.query('SELECT id FROM "OpportunityBookmark" WHERE "userId" = $1 AND "opportunityId" = ANY($2::text[])', [viewer, listingIds])).rowCount;
    await expect.poll(savedRows).toBe(1);
    await page.goto("/app/saved");
    const remove = page.getByRole("button", { name: "Remove " + title + " from saved items", exact: true });
    await expect(remove).toBeVisible();
    await expect(remove).toHaveAttribute("aria-pressed", "true");
    expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await remove.click();
    await expect.poll(savedRows).toBe(0);
    await expect(page.getByText("No saved listings", { exact: true })).toBeVisible();
    await page.goto("/app/discover?type=SERVICE&q=" + marker);
    await expect(page.getByTestId("discover-result-grid").getByRole("button", { name: "Save " + title, exact: true })).toHaveCount(3);
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Filters" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Listing type")).toHaveValue("SERVICE");
    await dialog.getByLabel("Listing type").selectOption("PEOPLE");
    await dialog.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(url => url.searchParams.get("type") === "PEOPLE" && url.searchParams.get("q") === marker);
    await expect(page.getByTestId("discover-result-grid").getByTestId("discover-person")).toHaveCount(1);
    await expect(page.getByTestId("discover-result-grid").getByRole("link", { name: "View profile" })).toHaveAttribute("href", "/u/" + username);
    for (const width of widths) await assertLayout(page, width);
  } finally {
    enforceTestDatabaseIsolation();
    try {
      await pool.query('DELETE FROM "User" WHERE id = ANY($1::text[])', [[viewer, publisher]]);
    } finally {
      await pool.end();
    }
  }
});
