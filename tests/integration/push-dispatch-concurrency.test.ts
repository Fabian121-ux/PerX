import { createECDH, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as databaseModule from "@/lib/db/prisma";
import { claimPushDispatches, discoverPushDispatches, finishPushClaim } from "@/lib/notifications/push-dispatch";
import { registerSessionPushSubscription } from "@/lib/notifications/push-subscription-store";
import { getIsolatedTestDatabaseUrl } from "../e2e/utils/db-guard";
import { authorizationFixtures, createAuthorizationDatabase } from "../utils/authorization-fixtures";

vi.mock("server-only", () => ({}));
const enabled = process.env.PTAHX_TEST_PUSH_CONCURRENCY === "1";
const url = enabled ? getIsolatedTestDatabaseUrl() : null;
if (enabled && (!url || new URL(url).pathname !== "/perx_test_deal_concurrency")) {
  throw new Error("Push concurrency requires the dedicated loopback CI database.");
}

describe.runIf(enabled)("independent PostgreSQL push workers", () => {
  let database: ReturnType<typeof createAuthorizationDatabase>;
  beforeAll(() => { database = createAuthorizationDatabase(); });
  afterAll(async () => { await database?.$disconnect(); });

  it("deduplicates concurrent discovery, bounds batches and prevents competing claims", async () => {
    const spy = vi.spyOn(databaseModule, "getPrisma").mockReturnValue(database);
    const user = await authorizationFixtures(database).user();
    try {
      const session = await database.session.create({
        data: { userId: user.id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 600_000) },
      });
      const ecdh = createECDH("prime256v1");
      ecdh.generateKeys();
      expect(await registerSessionPushSubscription(user.id, session.tokenHash, {
        endpoint: "https://fcm.googleapis.com/fcm/send/" + randomUUID(), expirationTime: null,
        keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 4).toString("base64url") },
      })).toEqual({ status: "registered" });
      const subscription = await database.webPushSubscription.findUniqueOrThrow({ where: { sessionId: session.id } });
      // Committed records; workers below use independent pooled statements.
      await database.notification.createMany({
        data: Array.from({ length: 105 }, () => ({
          userId: user.id, type: "SYSTEM", title: "Fixture", body: "Fixture",
          createdAt: new Date(),
        })),
      });
      const now = new Date();
      const discovered = await Promise.all([discoverPushDispatches(now), discoverPushDispatches(now)]);
      expect(discovered.every((count) => count <= 100)).toBe(true);
      await discoverPushDispatches(now);
      expect(await database.webPushDispatch.count({ where: { subscriptionId: subscription.id } })).toBe(105);
      const claims = await Promise.all(Array.from({ length: 3 }, () => claimPushDispatches(now)));
      expect(claims.map((batch) => batch.length)).toEqual([4, 4, 4]);
      const all = claims.flat();
      expect(new Set(all.map((claim) => claim.id)).size).toBe(12);
      expect(new Set(claims.map((batch) => batch[0].leaseToken)).size).toBe(3);
      expect(all.every((claim) => claim.attempts === 1)).toBe(true);
      const completed = await Promise.all(all.map((claim) => finishPushClaim(claim, { status: "accepted" }, now)));
      expect(completed.every((status) => status === "ACCEPTED")).toBe(true);
      expect(await database.webPushDispatch.count({ where: { subscriptionId: subscription.id, status: "ACCEPTED" } })).toBe(12);
    } finally {
      await database.user.delete({ where: { id: user.id } });
      spy.mockRestore();
    }
  }, 45_000);
});
