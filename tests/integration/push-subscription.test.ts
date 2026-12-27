import { createECDH, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as databaseModule from "@/lib/db/prisma";
import { registerSessionPushSubscription, revokeSessionPushSubscription } from "@/lib/notifications/push-subscription-store";
import { getIsolatedTestDatabaseUrl } from "../e2e/utils/db-guard";
import { authorizationFixtures, createAuthorizationDatabase, withAuthorizationTransaction } from "../utils/authorization-fixtures";

vi.mock("server-only", () => ({}));

const testUrl = process.env.TEST_DATABASE_URL ? getIsolatedTestDatabaseUrl() : null;
const enabled = Boolean(testUrl && new URL(testUrl).pathname === "/perx_test_authz");

describe.runIf(enabled)("Web Push subscription account/session isolation on PostgreSQL", () => {
  let database: ReturnType<typeof createAuthorizationDatabase>;
  beforeAll(() => { database = createAuthorizationDatabase(); });
  afterAll(async () => { await database?.$disconnect(); });

  it("rejects cross-session endpoint claims and cascades logout revocation", async () => {
    await withAuthorizationTransaction(database, async (client) => {
      const getPrisma = vi.spyOn(databaseModule, "getPrisma").mockReturnValue(client);
      try {
        const fixtures = authorizationFixtures(client);
        const owner = await fixtures.user();
        const other = await fixtures.user();
        const createSession = (userId: string) => client.session.create({
          data: { userId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 60_000) },
        });
        const first = await createSession(owner.id);
        const second = await createSession(other.id);
        const ecdh = createECDH("prime256v1");
        ecdh.generateKeys();
        const input = { endpoint: "https://fcm.googleapis.com/fcm/send/" + randomUUID(), expirationTime: null,
          keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 4).toString("base64url") } };
        expect(await registerSessionPushSubscription(owner.id, first.tokenHash, input)).toEqual({ status: "registered" });
        expect(await registerSessionPushSubscription(owner.id, first.tokenHash, input)).toEqual({ status: "registered" });
        expect(await registerSessionPushSubscription(other.id, first.tokenHash, input)).toEqual({ status: "denied" });
        expect(await registerSessionPushSubscription(other.id, second.tokenHash, input)).toEqual({ status: "conflict" });
        await revokeSessionPushSubscription(other.id, first.tokenHash);
        expect(await client.webPushSubscription.count({ where: { sessionId: first.id } })).toBe(1);
        await client.session.delete({ where: { id: first.id } });
        expect(await client.webPushSubscription.count({ where: { sessionId: first.id } })).toBe(0);
        expect(await registerSessionPushSubscription(other.id, second.tokenHash, input)).toEqual({ status: "registered" });
        await revokeSessionPushSubscription(other.id, second.tokenHash);
        expect(await client.webPushSubscription.count({ where: { sessionId: second.id } })).toBe(0);
      } finally { getPrisma.mockRestore(); }
    });
  });
});
