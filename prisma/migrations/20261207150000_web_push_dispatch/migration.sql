CREATE TYPE "WebPushDispatchStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DISCARDED');
CREATE TABLE "WebPushDispatch" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "notificationId" TEXT NOT NULL,
  "status" "WebPushDispatchStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseToken" TEXT,
  "leaseUntil" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WebPushDispatch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WebPushDispatch_subscriptionId_notificationId_key" ON "WebPushDispatch"("subscriptionId", "notificationId");
CREATE INDEX "WebPushDispatch_status_nextAttemptAt_leaseUntil_idx" ON "WebPushDispatch"("status", "nextAttemptAt", "leaseUntil");
CREATE INDEX "WebPushDispatch_notificationId_idx" ON "WebPushDispatch"("notificationId");
CREATE INDEX "WebPushDispatch_createdAt_idx" ON "WebPushDispatch"("createdAt");
ALTER TABLE "WebPushDispatch" ADD CONSTRAINT "WebPushDispatch_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "WebPushSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WebPushDispatch" ADD CONSTRAINT "WebPushDispatch_notificationId_fkey"
  FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WebPushDispatch" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "WebPushDispatch" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "WebPushDispatch" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "WebPushDispatch" FROM authenticated;
  END IF;
END $$;
