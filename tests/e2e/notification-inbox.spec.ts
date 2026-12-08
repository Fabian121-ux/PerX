import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { enforceTestDatabaseIsolation } from "./utils/db-guard";

test("notification inbox refreshes real incoming records without navigation, even with alerts disabled", async ({ page }) => {
  test.setTimeout(120_000);
  enforceTestDatabaseIsolation();
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL!, ssl: false });
  const viewer = randomUUID();
  const other = randomUUID();
  const token = randomBytes(32).toString("base64url");
  const marker = "notification-" + randomUUID();
  const notificationId = randomUUID();
  try {
    for (const id of [viewer, other]) {
      const username = "inbox" + id.replaceAll("-", "").slice(0, 20);
      await pool.query(
        `INSERT INTO "User" (id,email,username,name,"passwordHash","accountClassification","emailVerifiedAt","verificationStatus","onboardingDismissedAt","updatedAt")
         VALUES ($1,$2,$3,'Inbox fixture','not-used','PUBLIC_BETA_USER',NOW(),'VERIFIED',NOW(),NOW())`,
        [id, username + "@ptahx.test", username],
      );
      await pool.query(`INSERT INTO "Profile" (id,"userId",headline,biography,location,"isDiscoverable","updatedAt") VALUES ($1,$2,'Inbox fixture','Test','Lagos',true,NOW())`, [randomUUID(), id]);
    }
    await pool.query(`INSERT INTO "Session" (id,"tokenHash","userId","expiresAt","createdAt","lastSeenAt") VALUES ($1,$2,$3,$4,NOW(),NOW())`,
      [randomUUID(), createHash("sha256").update(token).digest("hex"), viewer, new Date(Date.now() + 3600e3)]);
    await page.context().addCookies([{ name: process.env.SESSION_COOKIE_NAME ?? "ptahx_session", value: token, domain: "127.0.0.1", path: "/", httpOnly: true, sameSite: "Lax" }]);
    await page.addInitScript(() => {
      localStorage.setItem("ptahx-activity-banners-enabled", "false");
      localStorage.setItem("ptahx-device-alerts", "false");
    });
    await page.goto("/app/notifications?type=unread");
    await expect(page.getByText("No unread activity", { exact: false })).toBeVisible();
    await pool.query(`INSERT INTO "Notification" (id,"userId",type,title,body) VALUES ($1,$2,'SYSTEM',$3,'New personal activity'),($4,$5,'SYSTEM',$6,'Other account')`,
      [notificationId, viewer, marker, randomUUID(), other, marker + "-other"]);
    await expect(page.getByRole("heading", { name: new RegExp(marker + "$") })).toBeVisible({ timeout: 65_000 });
    await expect(page).toHaveURL(url => url.pathname === "/app/notifications" && url.searchParams.get("type") === "unread");
    await expect(page.getByText(marker + "-other", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Mark all account activity read" }).click();
    await expect.poll(async () => (await pool.query('SELECT "readAt" FROM "Notification" WHERE id = $1', [notificationId])).rows[0].readAt !== null).toBe(true);
    await expect(page.getByText(marker, { exact: false })).toHaveCount(0);
  } finally {
    enforceTestDatabaseIsolation();
    try { await pool.query('DELETE FROM "User" WHERE id = ANY($1::text[])', [[viewer, other]]); }
    finally { await pool.end(); }
  }
});
