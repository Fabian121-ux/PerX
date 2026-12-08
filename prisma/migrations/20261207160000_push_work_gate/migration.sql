-- Cheap, read-only work check for a conditional scheduler. No HTTP calls,
-- extension installation, credentials, triggers, or schedules in this migration.
CREATE SCHEMA IF NOT EXISTS ptahx_internal;
REVOKE ALL ON SCHEMA ptahx_internal FROM PUBLIC;

CREATE FUNCTION ptahx_internal.has_push_work(at_utc timestamp without time zone)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public."WebPushSubscription" p
    JOIN public."Session" s ON s."id" = p."sessionId"
    JOIN public."User" u ON u."id" = s."userId"
    JOIN public."Notification" n ON n."userId" = s."userId"
    LEFT JOIN public."AdminBroadcast" b ON b."id" = n."broadcastId"
    LEFT JOIN public."WebPushDispatch" d ON d."subscriptionId" = p."id" AND d."notificationId" = n."id"
    WHERE s."expiresAt" > at_utc
      AND (p."expiresAt" IS NULL OR p."expiresAt" > at_utc)
      AND u."isActive" AND u."bannedAt" IS NULL AND u."deactivatedAt" IS NULL
      AND (u."suspendedAt" IS NULL OR u."suspendedUntil" <= at_utc)
      AND n."readAt" IS NULL
      AND n."createdAt" >= at_utc - interval '5 minutes'
      AND n."createdAt" >= p."createdAt" AND n."createdAt" <= at_utc
      AND (n."type" <> 'BROADCAST' OR (b."sentAt" IS NOT NULL AND (b."expiresAt" IS NULL OR b."expiresAt" > at_utc)))
      AND (n."type" <> 'SYSTEM' OR n."broadcastId" IS NULL)
      AND (
        d."id" IS NULL OR
        (d."status" = 'PENDING' AND d."attempts" < 4
          AND d."nextAttemptAt" <= at_utc
          AND (d."leaseUntil" IS NULL OR d."leaseUntil" <= at_utc))
      )
  );
$$;

REVOKE ALL ON FUNCTION ptahx_internal.has_push_work(timestamp without time zone) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON SCHEMA ptahx_internal FROM anon;
    REVOKE ALL ON FUNCTION ptahx_internal.has_push_work(timestamp without time zone) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON SCHEMA ptahx_internal FROM authenticated;
    REVOKE ALL ON FUNCTION ptahx_internal.has_push_work(timestamp without time zone) FROM authenticated;
  END IF;
END $$;
