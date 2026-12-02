# PtahX notification delivery — production gates

Current browser tray alerts require a running page. Do not label them closed-app push. In-app records are the authoritative inbox. Broadcast counts represent created records, not OS delivery or read receipts.

## Closed-app push design (not enabled)
- Use the standards-based Push API, per-device opt-in, active worker and VAPID. Use an audited, pinned web-push library with a generated lockfile; never implement payload encryption manually.
- Subscription records must bind to authenticated user and session, unique endpoint hash, expiry/revocation, public encryption key and auth secret. Never log endpoints, keys or payloads. Restrict endpoint destinations to vetted HTTPS browser push services, no redirects, block private/link-local addresses and recheck current authorization before every dispatch.
- Explicit subscription and unsubscribe routes: POST with same-origin/CSRF checks, validated input, rate limits, account and session checks, safe device replacement. Revoke on session termination/account suspension, clean up expired subscriptions and 404/410 responses. Browser permission alone is not consent.
- Keep notifications private: generic "New activity" text and a fixed same-origin notification-center URL; authenticated app rechecks access. No sensitive data in worker or caches. Test lock screen privacy, multi-account devices, disabled permissions, network recovery, duplicate jobs and logout.
- Transactional outbox or durable Supabase queue with unique notification/device key, bounded batches, leases, retry/backoff, dead-letter retention, operational metrics and explicit recovery. Use a production-capable worker, not a per-user cron or a permanent HTTP request. Verify platform plan limits. No public queue grants.
- Admin broadcast jobs should snapshot eligible recipients in bounded batches, resume with a keyset cursor, enforce idempotency, distinguish queued/record-created/provider-accepted/failed, and require confirmation. No pretending a synchronous 500-recipient batch reached every account.
- Migrations must go through Prisma migration history and isolated integration tests before enabling feature flags. Store VAPID keys in deployment secret configuration. Do not run production schema SQL outside the migration pipeline.
- References: https://developer.mozilla.org/en-US/docs/Web/API/Push_API and https://supabase.com/docs/guides/queues

## Load-test gates (staging only)
Seed synthetic data and test 100, 1000, 10000 concurrent simulated clients in incremental stages as capacity permits, not against production. Record requests/s, p95/p99 latency, 429/5xx, connection pool utilization, queue age, retries, duplicate delivery and database query timings. Abort at predefined saturation thresholds. At 30s polling, 10000 tabs produce ~333 activity requests/s before other traffic; do not extrapolate a capacity guarantee from a small test. Move to shared event-driven invalidation and bounded fan-out before high-concurrency operation.
