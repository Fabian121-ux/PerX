import "server-only";
import { randomUUID } from "node:crypto";
import { getPrisma } from "@/lib/db/prisma";
import { getAccountAccessPolicy } from "@/lib/account/enforcement";
import { resolveNotificationActions } from "./action-url";
import { sendPrivateActivitySignal, type PushVapidConfig, type PushTransportResult } from "./push-transport";

const DISCOVERY_LIMIT = 100;
const BATCH_LIMIT = 4;
const WINDOW_MS = 5 * 60_000;
const LEASE_MS = 60_000;
const MAX_ATTEMPTS = 4;
const RETENTION_MS = 24 * 60 * 60_000;

export function getPushRetryAt(attempt: number, retryAfter: string | null, now = Date.now()) {
  const minimum = Math.min(120_000, 15_000 * 2 ** Math.max(0, Math.min(attempt - 1, 3)));
  const requested = retryAfter && /^\d+$/.test(retryAfter.trim())
    ? Number(retryAfter.trim()) * 1000
    : retryAfter ? Date.parse(retryAfter) - now : 0;
  return new Date(now + Math.max(minimum, Number.isFinite(requested) ? Math.min(requested, 300_000) : 0));
}

// Derive pending work only from committed, recent, unread notification rows.
// Existing notification producers do not need to make a network call.
export async function discoverPushDispatches(now = new Date()) {
  const since = new Date(now.getTime() - WINDOW_MS);
  return getPrisma().$executeRaw`
    INSERT INTO "WebPushDispatch" ("id", "subscriptionId", "notificationId", "nextAttemptAt", "createdAt")
    SELECT gen_random_uuid()::text, p."id", n."id", ${now}, ${now}
    FROM "WebPushSubscription" p
    JOIN "Session" s ON s."id" = p."sessionId"
    JOIN "User" u ON u."id" = s."userId"
    JOIN "Notification" n ON n."userId" = s."userId"
    LEFT JOIN "AdminBroadcast" b ON b."id" = n."broadcastId"
    WHERE s."expiresAt" > ${now}
      AND (p."expiresAt" IS NULL OR p."expiresAt" > ${now})
      AND u."isActive" AND u."bannedAt" IS NULL AND u."deactivatedAt" IS NULL
      AND (u."suspendedAt" IS NULL OR u."suspendedUntil" <= ${now})
      AND n."readAt" IS NULL AND n."createdAt" >= ${since}
      AND n."createdAt" >= p."createdAt" AND n."createdAt" <= ${now}
      AND (n."type" <> 'BROADCAST' OR (b."sentAt" IS NOT NULL AND (b."expiresAt" IS NULL OR b."expiresAt" > ${now})))
      AND (n."type" <> 'SYSTEM' OR n."broadcastId" IS NULL)
      AND NOT EXISTS (SELECT 1 FROM "WebPushDispatch" d WHERE d."subscriptionId" = p."id" AND d."notificationId" = n."id")
    ORDER BY n."createdAt", n."id", p."id"
    LIMIT ${DISCOVERY_LIMIT}
    ON CONFLICT ("subscriptionId", "notificationId") DO NOTHING
  `;
}

// Same read-only predicate used by the database scheduler. This is a test
// and operational diagnostic; do not add another query to every dispatch batch.
export async function hasPushWork(now = new Date()) {
  const rows = await getPrisma().$queryRaw<{ available: boolean }[]>`
    SELECT ptahx_internal.has_push_work(${now}::timestamp without time zone) AS available
  `;
  return rows[0]?.available === true;
}

export type PushClaim = { id: string; leaseToken: string; attempts: number };

// Claim in one atomic SQL statement. Concurrent workers skip locked rows;
// crashed workers can be recovered after the lease expires.
export async function claimPushDispatches(now = new Date()): Promise<PushClaim[]> {
  const token = randomUUID();
  const until = new Date(now.getTime() + LEASE_MS);
  const since = new Date(now.getTime() - WINDOW_MS);
  return getPrisma().$queryRaw<PushClaim[]>`
    WITH candidates AS (
      SELECT d."id"
      FROM "WebPushDispatch" d
      JOIN "Notification" n ON n."id" = d."notificationId"
      WHERE d."status" = 'PENDING' AND d."attempts" < ${MAX_ATTEMPTS}
        AND d."nextAttemptAt" <= ${now}
        AND (d."leaseUntil" IS NULL OR d."leaseUntil" <= ${now})
        AND n."createdAt" >= ${since} AND n."readAt" IS NULL
      ORDER BY d."nextAttemptAt", d."id"
      LIMIT ${BATCH_LIMIT}
      FOR UPDATE OF d SKIP LOCKED
    )
    UPDATE "WebPushDispatch" d
    SET "leaseToken" = ${token}, "leaseUntil" = ${until}, "attempts" = d."attempts" + 1
    FROM candidates c WHERE d."id" = c."id"
    RETURNING d."id", d."leaseToken", d."attempts"
  `;
}

function ownedClaim(claim: PushClaim, now: Date) {
  return { id: claim.id, leaseToken: claim.leaseToken, status: "PENDING" as const, leaseUntil: { gt: now } };
}

export async function finishPushClaim(claim: PushClaim, result: PushTransportResult, now = new Date()) {
  const retry = result.status === "retry" && claim.attempts < MAX_ATTEMPTS;
  const status = result.status === "accepted" ? "ACCEPTED" : retry ? "PENDING" : "DISCARDED";
  const update = await getPrisma().webPushDispatch.updateMany({
    where: ownedClaim(claim, now),
    data: {
      status, leaseToken: null, leaseUntil: null,
      ...(retry && result.status === "retry" ? { nextAttemptAt: getPushRetryAt(claim.attempts, result.retryAfter, now.getTime()) } : {}),
    },
  });
  return update.count === 1 ? status : "LOST_LEASE";
}

async function processClaim(claim: PushClaim, config: PushVapidConfig) {
  const prisma = getPrisma();
  const now = new Date();
  const row = await prisma.webPushDispatch.findFirst({
    where: ownedClaim(claim, now),
    include: { subscription: { include: { session: { select: { userId: true, expiresAt: true } } } }, notification: { include: { broadcast: true } } },
  });
  if (!row) return "LOST_LEASE";
  const { subscription: sub, notification: n } = row;
  const userId = sub.session.userId;
  const discard = () => finishPushClaim(claim, { status: "invalid" });
  if (n.userId !== userId || n.readAt || n.createdAt < new Date(now.getTime() - WINDOW_MS) ||
      n.createdAt < sub.createdAt || sub.session.expiresAt <= now ||
      (sub.expiresAt && sub.expiresAt <= now) ||
      (n.type === "BROADCAST" && (!n.broadcast?.sentAt || (n.broadcast.expiresAt && n.broadcast.expiresAt <= now))) ||
      (n.type === "SYSTEM" && n.broadcastId)) return discard();
  const policy = await getAccountAccessPolicy(userId);
  if (!policy?.canAccessApplication) return discard();
  if (["MESSAGE", "NEW_MESSAGE", "MESSAGE_REQUEST_RECEIVED"].includes(n.type)) {
    const action = (await resolveNotificationActions(userId, [n])).get(n.id);
    if (!action?.available || !policy.canReadMessages) return discard();
  }
  // Last eligibility check narrows the revocation/read race. A provider
  // request already in flight cannot be recalled; payload is generic.
  const current = await prisma.webPushDispatch.findFirst({
    where: {
      ...ownedClaim(claim, new Date()),
      subscription: { updatedAt: sub.updatedAt, session: { userId, expiresAt: { gt: new Date() } } },
      notification: { userId, readAt: null },
    },
    select: { id: true },
  });
  if (!current) return discard();
  const result = await sendPrivateActivitySignal(sub, config);
  const status = await finishPushClaim(claim, result);
  if (result.status === "expired" && status === "DISCARDED") {
    await prisma.webPushSubscription.deleteMany({ where: { id: sub.id, updatedAt: sub.updatedAt, endpointHash: sub.endpointHash } });
  }
  return status;
}

// No public route or scheduler invokes this staged worker yet. Each call
// discovers at most 100 rows and sends at most four signals in parallel.
export async function runPushDispatchBatch(config: PushVapidConfig) {
  const discovered = await discoverPushDispatches();
  const claims = await claimPushDispatches();
  const results = await Promise.all(claims.map(async (claim) => {
    try { return await processClaim(claim, config); }
    catch { return finishPushClaim(claim, { status: "retry", retryAfter: null }).catch(() => "LOST_LEASE" as const); }
  }));
  const counts = { discovered, claimed: claims.length, accepted: 0, pending: 0, discarded: 0, lostLease: 0 };
  for (const status of results) {
    if (status === "ACCEPTED") counts.accepted++;
    else if (status === "PENDING") counts.pending++;
    else if (status === "DISCARDED") counts.discarded++;
    else counts.lostLease++;
  }
  // Bound cleanup; deleting after the discovery window avoids recreating rows.
  await getPrisma().$executeRaw`
    DELETE FROM "WebPushDispatch" WHERE "id" IN (
      SELECT "id" FROM "WebPushDispatch"
      WHERE "createdAt" < ${new Date(Date.now() - RETENTION_MS)}
        AND ("leaseUntil" IS NULL OR "leaseUntil" <= ${new Date()})
      ORDER BY "createdAt" LIMIT 500
    )
  `;
  return counts;
}
