import { randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { enforceTestDatabaseIsolation } from "./utils/db-guard";

test("chat bubbles follow the selected app theme even when the device theme disagrees", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  enforceTestDatabaseIsolation();
  const db = new Pool({ connectionString: process.env.TEST_DATABASE_URL!, ssl: false });
  const viewer = randomUUID();
  const other = randomUUID();
  const conversation = `c${randomBytes(12).toString("hex")}`;
  const original = randomUUID();
  const reply = randomUUID();
  const password = randomBytes(24).toString("base64url");
  const email = `chat-${viewer}@ptahx.test`;
  const originalBody = "Original test message";
  const replyBody = "Visible incoming reply";

  try {
    const hash = await bcrypt.hash(password, 10);
    for (const [id, address, name] of [[viewer, email, "Chat Viewer"], [other, `chat-${other}@ptahx.test`, "Chat Partner"]]) {
      await db.query(
        `INSERT INTO "User"
         (id, email, username, name, "passwordHash", "accountClassification",
          "emailVerifiedAt", "verificationStatus", "onboardingDismissedAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, 'PUBLIC_BETA_USER', NOW(), 'VERIFIED', NOW(), NOW())`,
        [id, address, `chat_${id.replaceAll("-", "").slice(0, 20)}`, name, hash],
      );
      await db.query(
        `INSERT INTO "Profile" (id, "userId", headline, biography, location, "isDiscoverable", "updatedAt")
         VALUES ($1, $2, 'Chat test', 'Isolated browser test account', 'Lagos', true, NOW())`,
        [randomUUID(), id],
      );
    }
    await db.query('INSERT INTO "Notification" (id, "userId", type, title, body) VALUES ($1, $2, \'SYSTEM\', $3, $4)', [randomUUID(), viewer, "Test announcement", "Isolated notification fixture"]);
    await db.query('INSERT INTO "Connection" (id, "requesterId", "receiverId", status, "updatedAt") VALUES ($1, $2, $3, \'ACCEPTED\', NOW())', [randomUUID(), viewer, other]);
    await db.query('INSERT INTO "Conversation" (id, "updatedAt") VALUES ($1, NOW())', [conversation]);
    for (const user of [viewer, other]) {
      await db.query('INSERT INTO "ConversationParticipant" (id, "conversationId", "userId", "lastReadAt") VALUES ($1, $2, $3, NOW())', [randomUUID(), conversation, user]);
    }
    await db.query('INSERT INTO "Message" (id, "conversationId", "senderId", body, "createdAt") VALUES ($1, $2, $3, $4, NOW() - INTERVAL \'1 minute\')', [original, conversation, viewer, originalBody]);
    await db.query('INSERT INTO "Message" (id, "conversationId", "senderId", "replyToMessageId", body) VALUES ($1, $2, $3, $4, $5)', [reply, conversation, other, original, replyBody]);

    if (testInfo.project.name === "mobile-chrome") {
      await page.setViewportSize({ width: 320, height: 740 });
    }
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto("/sign-in");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === "/app", { timeout: 60_000 });
    const activity = page.getByText("PtahX announcement", { exact: true });
    await expect(activity).toBeVisible({ timeout: 30_000 });
    const banner = page.locator('[data-activity-banner]');
    await expect(banner).toBeVisible();
    await expect(banner.locator('img[src="/icons/icon-192.png"]')).toBeVisible();
    expect(await banner.evaluate((node) => node.getBoundingClientRect().top)).toBeLessThan(64);
    await banner.getByRole("button", { name: "Dismiss activity alert" }).click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "Open the PtahX getting started guide" })).toHaveCount(0);
    await expect(banner).toHaveCount(0);

    await expect(page.getByRole("button", { name: "Open the PtahX getting started guide" })).toHaveCount(0);
    if (testInfo.project.name === "mobile-chrome") {
      await page.getByRole("button", { name: "Open secondary menu" }).click();
      await page.getByRole("dialog", { name: "More from PtahX" }).getByRole("button", { name: "Start visual tour" }).click();
    } else {
      await page.getByRole("button", { name: "Open account menu" }).click();
      await page.getByRole("menuitem", { name: "Start visual tour" }).click();
    }
    await expect(page.getByRole("dialog", { name: "Your Home feed" })).toBeVisible();
    const spotlight = page.getByTestId("product-tour-spotlight");
    await expect(spotlight).toBeVisible();
    await expect(page.getByTestId("product-tour-pointer")).toBeVisible();
    await page.getByTestId("product-tour-pointer").evaluate((node) => node.setAttribute("data-test-continuity", "same-pointer"));
    await page.evaluate(() => {
      document.addEventListener("click", (event) => {
        const link = (event.target as Element | null)?.closest("a[href=\"/app/discover\"]");
        if (link) document.documentElement.dataset.tourDiscoveredByClick = "yes";
      }, true);
    });
    const spot = await spotlight.boundingBox();
    expect(spot?.x).toBeGreaterThanOrEqual(0);
    expect(spot?.width).toBeGreaterThan(2);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Explore shortcuts" })).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/discover$/, { timeout: 30_000 });
    await expect(page.locator("html")).toHaveAttribute("data-tour-discovered-by-click", "yes");
    await expect(page.getByTestId("product-tour-pointer")).toHaveAttribute("data-test-continuity", "same-pointer");
    await expect(page.getByRole("dialog", { name: "Find opportunities" })).toBeVisible();
    await expect(spotlight).toBeVisible();
    await page.getByRole("button", { name: "Skip tour" }).click();
    await expect(page.getByTestId("product-tour-overlay")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Expand the getting started guide" })).toHaveCount(0);
    await page.goto("/app");
    if (testInfo.project.name === "mobile-chrome") {
      await page.getByRole("button", { name: "Open secondary menu" }).click();
      const menu = page.getByRole("dialog", { name: "More from PtahX" });
      await expect(menu.getByRole("region", { name: "Appearance" })).toBeVisible();
      await menu.getByRole("link", { name: "Settings", exact: true }).click();
    } else {
      await page.goto("/app/settings");
    }
    await expect(page).toHaveURL(/\/app\/settings$/);
    const appearance = page.getByRole("region", { name: "Appearance" });
    await appearance.getByRole("button", { name: "Dark", exact: true }).click();
    await expect(appearance.getByRole("button", { name: "Dark", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(appearance.getByRole("button", { name: "Dark", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.goto("/app/track");
    const darkSummary = page.getByRole("region", { name: "Your product updates, one place" });
    await expect(darkSummary).toBeVisible();
    await expect(darkSummary).toHaveCSS("background-color", "rgb(25, 25, 25)");
    await expect(darkSummary).toHaveCSS("background-image", "none");
    await expect(darkSummary.getByText("PtahX deliveries", { exact: true })).toHaveCSS("color", "rgb(232, 199, 94)");
    await expect(darkSummary.getByText("Product agreements on this page", { exact: true })).toHaveCSS("color", "rgb(199, 199, 199)");
    expect(await darkSummary.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await expect(page.getByRole("heading", { name: "Shipment details", exact: true })).toBeVisible();
    await page.goto("/app/messages");
    const workspace = page.getByRole("region", { name: "Message workspace" });
    const list = page.getByRole("complementary", { name: "Conversation list" });
    const row = list.locator(`[data-conversation-id="${conversation}"]`);
    await expect(workspace).toHaveCSS("border-top-left-radius", "0px");
    await expect(row).toBeVisible();
    await expect(row).toHaveCSS("border-top-left-radius", "0px");
    await expect(row).toHaveCSS("box-shadow", "none");
    await expect(list.getByRole("link", { name: "Find people to message" })).toBeVisible();
    await expect(list.getByRole("searchbox", { name: "Search conversations" })).toBeVisible();
    await expect(list.getByRole("button", { name: "Open conversation with Chat Partner" })).toBeVisible();
    await page.goto(`/app/messages/${conversation}`);

    const history = page.getByRole("log", { name: "Message history" });
    const incoming = history.locator(`[data-message-id="${reply}"] > div`);
    const outgoing = history.locator(`[data-message-id="${original}"] > div`);
    const incomingText = incoming.getByText(replyBody, { exact: true });
    const quote = incoming.getByRole("button").filter({ hasText: originalBody });
    const section = page.getByRole("region", { name: "Active conversation" });

    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(incomingText).toBeVisible();
    await expect(quote).toBeVisible();
    await expect(incoming).toHaveCSS("background-color", "rgb(25, 25, 25)");
    await expect(incomingText).toHaveCSS("color", "rgb(250, 250, 250)");
    await expect(quote.getByText(originalBody, { exact: true })).toHaveCSS("color", "rgb(199, 199, 199)");
    await expect(outgoing).toHaveCSS("background-color", "rgb(64, 53, 27)");
    await expect(section).toHaveCSS("background-color", "rgb(17, 17, 17)");

    await page.emulateMedia({ colorScheme: "dark" });
    if (testInfo.project.name === "mobile-chrome") {
      await page.getByRole("button", { name: "Show app navigation" }).click();
      const navigation = page.getByRole("dialog", { name: "App navigation" });
      await navigation.getByRole("button", { name: "Light", exact: true }).click();
      await expect(navigation.getByRole("button", { name: "Light", exact: true })).toHaveAttribute("aria-pressed", "true");
      await navigation.getByRole("button", { name: "Hide app navigation" }).click();
    } else {
      await page.goto("/app/settings");
      await page.getByRole("region", { name: "Appearance" }).getByRole("button", { name: "Light", exact: true }).click();
      await page.goto(`/app/messages/${conversation}`);
    }
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\blight\b/);
    await expect(incomingText).toBeVisible();
    await expect(incoming).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(incomingText).toHaveCSS("color", "rgb(20, 20, 20)");
    await expect(quote.getByText(originalBody, { exact: true })).toHaveCSS("color", "rgb(89, 89, 89)");
    await expect(outgoing).toHaveCSS("background-color", "rgb(249, 240, 210)");
    await expect(section).toHaveCSS("background-color", "rgb(247, 247, 246)");

    // Simulate a slow send response. The second message should be accepted
    // locally while the first is still waiting for its database confirmation.
    const firstBody = "First queued message";
    const secondBody = "Second queued message";
    const composer = page.getByPlaceholder("Type a message...");
    const send = page.getByRole("button", { name: "Send message" });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let firstHeld = false;
    await page.route("**/app/messages/**", async (route) => {
      const request = route.request();
      if (!firstHeld && request.method() === "POST" && request.postData()?.includes(firstBody)) {
        firstHeld = true;
        await firstGate;
      }
      await route.continue();
    });
    try {
      await composer.fill(firstBody);
      await send.click();
      await expect.poll(() => firstHeld).toBe(true);
      await expect(history.getByText(firstBody, { exact: true })).toBeVisible();
      await composer.fill(secondBody);
      await expect(send).toBeEnabled();
      await send.click();
      await expect(history.getByText(secondBody, { exact: true })).toBeVisible();
    } finally {
      releaseFirst();
    }
    await expect.poll(async () => {
      const result = await db.query<{ body: string }>('SELECT body FROM "Message" WHERE "conversationId" = $1 AND "senderId" = $2 AND body IN ($3, $4) ORDER BY "createdAt" ASC, id ASC', [conversation, viewer, firstBody, secondBody]);
      return result.rows.map((row) => row.body);
    }, { timeout: 30_000 }).toEqual([firstBody, secondBody]);
    await page.unroute("**/app/messages/**");
    await page.reload();
    await expect(history.getByText(firstBody, { exact: true })).toHaveCount(1);
    await expect(history.getByText(secondBody, { exact: true })).toHaveCount(1);
    await page.goto("/app/track");
    const lightSummary = page.getByRole("region", { name: "Your product updates, one place" });
    await expect(lightSummary).toBeVisible();
    await expect(lightSummary).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(lightSummary).toHaveCSS("background-image", "none");
    await expect(lightSummary.getByText("PtahX deliveries", { exact: true })).toHaveCSS("color", "rgb(118, 83, 0)");
    await expect(lightSummary.getByText("Product agreements on this page", { exact: true })).toHaveCSS("color", "rgb(89, 89, 89)");
    expect(await lightSummary.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await expect(page.getByRole("heading", { name: "Shipment details", exact: true })).toBeVisible();

    // Exercise the real authenticated map controls, without depending on
    // third-party tile servers or leaking any fixture coordinates externally.
    const map = page.getByRole("region", { name: "Interactive tracking map" });
    let mapRequests = 0;
    await page.route("https://www.openstreetmap.org/export/embed.html**", async (route) => {
      mapRequests += 1;
      expect(new URL(route.request().url()).searchParams.has("marker")).toBe(false);
      await route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Map fixture loaded</body></html>" });
    });
    await expect(map.locator("iframe")).toHaveCount(0);
    expect(mapRequests).toBe(0);
    await map.getByRole("button", { name: "Open interactive map" }).click();
    await expect(map.locator("iframe")).toBeVisible();
    await expect(map.frameLocator("iframe").getByText("Map fixture loaded")).toBeVisible();
    expect(mapRequests).toBe(1);
    await map.getByRole("button", { name: "Hide map" }).click();
    await expect(map.locator("iframe")).toHaveCount(0);
    await page.unroute("https://www.openstreetmap.org/export/embed.html**");
  } finally {
    enforceTestDatabaseIsolation();
    try {
      await db.query('DELETE FROM "Conversation" WHERE id = $1', [conversation]);
      await db.query('DELETE FROM "User" WHERE id IN ($1, $2)', [viewer, other]);
    } finally {
      await db.end();
    }
  }
});
