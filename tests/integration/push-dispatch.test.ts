import { createECDH, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as databaseModule from "@/lib/db/prisma";
import { registerSessionPushSubscription } from "@/lib/notifications/push-subscription-store";
import { claimPushDispatches, discoverPushDispatches, hasPushWork, finishPushClaim, getPushRetryAt, runPushDispatchBatch } from "@/lib/notifications/push-dispatch";
import { getIsolatedTestDatabaseUrl } from "../e2e/utils/db-guard";
import { authorizationFixtures, createAuthorizationDatabase, withAuthorizationTransaction } from "../utils/authorization-fixtures";

vi.mock("server-only", () => ({}));
const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/notifications/push-transport", () => ({ sendPrivateActivitySignal: send }));

const testUrl = process.env.TEST_DATABASE_URL ? getIsolatedTestDatabaseUrl() : null;
const enabled = Boolean(testUrl && new URL(testUrl).pathname === "/perx_test_authz");
const config = { subject: "mailto:push@example.invalid", publicKey: "fixture", privateKey: "fixture" };

describe("push retry timing", () => {
  it("uses exponential retry and respects provider retry hints within the delivery window", () => {
    expect(getPushRetryAt(1, null, 0).getTime()).toBe(15_000);
    expect(getPushRetryAt(2, "1", 0).getTime()).toBe(30_000);
    expect(getPushRetryAt(2, "120", 0).getTime()).toBe(120_000);
    expect(getPushRetryAt(1, "invalid", 0).getTime()).toBe(15_000);
  });
});

describe.runIf(enabled)("durable push dispatch on isolated PostgreSQL", () => {
  let database: ReturnType<typeof createAuthorizationDatabase>;
  beforeAll(() => { database = createAuthorizationDatabase(); });
  afterAll(async () => { await database?.$disconnect(); });

  async function setup(client: typeof database) {
    const fixtures = authorizationFixtures(client);
    const owner = await fixtures.user();
    const other = await fixtures.user();
    const session = await client.session.create({
      data: { userId: owner.id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 600_000) },
    });
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    const input = { endpoint: "https://fcm.googleapis.com/fcm/send/" + randomUUID(), expirationTime: null,
      keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 4).toString("base64url") } };
    expect(await registerSessionPushSubscription(owner.id, session.tokenHash, input)).toEqual({ status: "registered" });
    const subscription = await client.webPushSubscription.findUniqueOrThrow({ where: { sessionId: session.id } });
    const createNotification = (userId: string, extra: { createdAt?: Date; readAt?: Date } = {}) =>
      client.notification.create({ data: { userId, type: "SYSTEM", title: "Fixture notice", body: "Fixture content", ...extra } });
    return { owner, other, session, subscription, createNotification };
  }

  it("deduplicates discovery, excludes unrelated/read/pre-enrollment records, and fences stale leases", async () => {
    await withAuthorizationTransaction(database, async (client) => {
      const spy = vi.spyOn(databaseModule, "getPrisma").mockReturnValue(client);
      try {
        const { owner, other, subscription, createNotification } = await setup(client);
        const notice = await createNotification(owner.id);
        await createNotification(other.id);
        await createNotification(owner.id, { readAt: new Date() });
        await createNotification(owner.id, { createdAt: new Date(subscription.createdAt.getTime() - 1000) });
        const now = new Date();
        expect(await discoverPushDispatches(now)).toBe(1);
        expect(await discoverPushDispatches(now)).toBe(0);
        const [first] = await claimPushDispatches(now);
        expect(first).toBeDefined();
        expect(await claimPushDispatches(now)).toEqual([]);
        const recoveredAt = new Date(now.getTime() + 61_000);
        const [second] = await claimPushDispatches(recoveredAt);
        expect(second.id).toBe(first.id);
        expect(second.leaseToken).not.toBe(first.leaseToken);
        expect(second.attempts).toBe(2);
        expect(await finishPushClaim(first, { status: "accepted" }, recoveredAt)).toBe("LOST_LEASE");
        expect(await finishPushClaim(second, { status: "retry", retryAfter: "30" }, recoveredAt)).toBe("PENDING");
        expect(await claimPushDispatches(recoveredAt)).toEqual([]);
        const retryAt = new Date(recoveredAt.getTime() + 30_000);
        const [third] = await claimPushDispatches(retryAt);
        expect(third.attempts).toBe(3);
        expect(await finishPushClaim(third, { status: "accepted" }, retryAt)).toBe("ACCEPTED");
        expect(await discoverPushDispatches(retryAt)).toBe(0);
        expect(await client.webPushDispatch.findMany({ where: { subscriptionId: subscription.id }, select: { notificationId: true, status: true, attempts: true } })).toEqual([{ notificationId: notice.id, status: "ACCEPTED", attempts: 3 }]);
      } finally { spy.mockRestore(); }
    });
  });

  it("wakes the scheduler only for eligible new notifications or due retries", async () => {
    await withAuthorizationTransaction(database, async (client) => {
      const spy = vi.spyOn(databaseModule, "getPrisma").mockReturnValue(client);
      try {
        const { owner, other, subscription, createNotification } = await setup(client);
        expect(await hasPushWork()).toBe(false);
        await createNotification(other.id);
        await createNotification(owner.id, { readAt: new Date() });
        await createNotification(owner.id, { createdAt: new Date(subscription.createdAt.getTime() - 1000) });
        expect(await hasPushWork()).toBe(false);
        await createNotification(owner.id);
        const now = new Date();
        expect(await hasPushWork(now)).toBe(true);
        expect(await discoverPushDispatches(now)).toBe(1);
        expect(await hasPushWork(now)).toBe(true);
        const [claim] = await claimPushDispatches(now);
        expect(await hasPushWork(now)).toBe(false);
        expect(await finishPushClaim(claim, { status: "retry", retryAfter: "30" }, now)).toBe("PENDING");
        expect(await hasPushWork(now)).toBe(false);
        const due = new Date(now.getTime() + 30_000);
        expect(await hasPushWork(due)).toBe(true);
        const [retry] = await claimPushDispatches(due);
        expect(await finishPushClaim(retry, { status: "accepted" }, due)).toBe("ACCEPTED");
        expect(await hasPushWork(due)).toBe(false);
      } finally { spy.mockRestore(); }
    });
  });

  it("accepts a generic signal once, and revokes a subscription after provider expiry", async () => {
    await withAuthorizationTransaction(database, async (client) => {
      const spy = vi.spyOn(databaseModule, "getPrisma").mockReturnValue(client);
      try {
        send.mockReset().mockResolvedValue({ status: "accepted" });
        const { owner, session, subscription, createNotification } = await setup(client);
        await createNotification(owner.id);
        expect(await runPushDispatchBatch(config)).toMatchObject({ discovered: 1, claimed: 1, accepted: 1 });
        expect(send).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: subscription.id }), config);
        expect(await runPushDispatchBatch(config)).toMatchObject({ discovered: 0, claimed: 0, accepted: 0 });
        await createNotification(owner.id);
        send.mockResolvedValueOnce({ status: "expired" });
        expect(await runPushDispatchBatch(config)).toMatchObject({ discovered: 1, claimed: 1, discarded: 1 });
        expect(await client.webPushSubscription.count({ where: { sessionId: session.id } })).toBe(0);
        expect(await client.webPushDispatch.count({ where: { subscriptionId: subscription.id } })).toBe(0);
      } finally { spy.mockRestore(); }
    });
  });

  it("does not dispatch unread activity after account suspension or session revocation", async () => {
    await withAuthorizationTransaction(database, async (client) => {
      const spy = vi.spyOn(databaseModule, "getPrisma").mockReturnValue(client);
      try {
        send.mockReset();
        const { owner, session, subscription, createNotification } = await setup(client);
        await createNotification(owner.id);
        expect(await discoverPushDispatches()).toBe(1);
        await client.user.update({ where: { id: owner.id }, data: { suspendedAt: new Date() } });
        expect(await runPushDispatchBatch(config)).toMatchObject({ discovered: 0, claimed: 1, discarded: 1 });
        expect(send).not.toHaveBeenCalled();
        await client.session.delete({ where: { id: session.id } });
        expect(await client.webPushDispatch.count({ where: { subscriptionId: subscription.id } })).toBe(0);
      } finally { spy.mockRestore(); }
    });
  });
});
