# Free-tier notification dispatch rollout (staged)
 
The application has a durable notification dispatch queue, encrypted Web Push transport and an authenticated internal endpoint. **Enrollment and dispatch remain disabled.** A conditional database scheduler is preferable to a continuously invoked hosting cron on the free plan. This design does not require a VPS or a paid plan upgrade.

## Scheduling design

- Start with a 60-second local PostgreSQL check; consider 30 seconds only after measuring database load and request latency. The check calls `ptahx_internal.has_push_work(timezone('UTC', now()))`, a read-only security-invoker predicate that short-circuits when eligible work exists. The schema is not exposed to browser roles.
- Only when the predicate returns true should the operator-managed scheduler enqueue an authenticated GET to the fixed first-party endpoint `https://ptahx.com/api/internal/push-dispatch`. The scheduler uses pg_net's asynchronous HTTP support; no synchronous network call in the notification write transaction. New committed notifications therefore wake the next scheduled check, not an immediate per-event HTTP request.
- Use a dedicated high-entropy scheduler secret, provisioned in deployment secret configuration and the database's Vault. Never commit it, put it in query strings, print it in logs, or include it in cron commands. Confirm browser roles cannot read Vault, cron job details or pg_net request/response headers; pg_net queues temporarily contain plaintext headers. Do not activate if the relevant grants cannot be secured.
- Do not add a second scheduler. Use one named job, with operator-verified execution role and a fixed endpoint. No paid upgrades. The endpoint readiness gate must remain false until migrations, configuration and test-device authorization are complete.
- Four claims per batch means a nominal ceiling of four deliveries per minute with 60-second checks (eight per minute at 30 seconds), before provider delays and retries. A five-minute freshness window deliberately drops stale alert signals; the notification inbox remains authoritative. This is a small beta capacity, not a guaranteed service level. Measure backlog age, CPU, database reads, outbound requests and provider acceptance before increasing limits.
- Run bounded cleanup locally on a separate low-frequency maintenance job, or during real dispatch as already implemented. Do not wake the hosting function solely to clean idle historical dispatch rows. Monitor cron history and database storage; set retention appropriate to measured usage.

## Server-side rollout gates

- `PTAHX_WEB_PUSH_SCHEMA_READY=true` only after verifying migrations and grants; exposes session revocation even when sending is paused. Never set this before schema readiness.
- `PTAHX_WEB_PUSH_ENABLED=true` only after controlled rollout approval; default off.
- `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`: all required. Server validates canonical P-256 keys and matching public/private pair, a contact subject, and bounded secret. Only public key is returned to enrollment. No values in source, build logs or client bundle.
- To pause enrollment and sending, disable the enabled flag and scheduler while retaining schema readiness for revocation. Device notifications remain silent by default. Do not claim actual delivery until supported-device verification.

## Preflight checklist (no changes made by this document)

1. Match the production application's database host and Prisma migration history to the intended Supabase project using authorized deployment metadata, without returning credentials. Confirm a current recoverable backup.
2. Review and remediate existing high/critical dependency audit findings. Check the branch's exact-head CI, including the independent-worker test and the work predicate integration tests.
3. Apply the staged additive Prisma migrations using the authorized deployment migration workflow. Verify private schema and table/function grants as the actual runtime and scheduler roles; do not manually mark migration history applied.
4. Check whether pg_cron, pg_net and Vault are available and inspect effective privileges. Enable extensions only in the verified project and only after readiness/rollback review. Keep all scheduling disabled during setup. Validate the local work predicate on an isolated test database with zero-work, new-event and due-retry cases.
5. Configure VAPID and scheduler credentials through approved secret management. Keep the shared server readiness gate closed until configuration and role checks pass. Register the conditional job only after the production code and migration agree; activate a limited supported-device pilot first.
6. Validate foreground, background, lock-screen and closed-app delivery on a real device. Provider acceptance is not proof of display. Verify that logout/revocation stops subsequent eligibility; OS permission and presentation remain device-controlled.
7. Roll back by disabling the named scheduler and server readiness gate. Do not delete notification data, subscriptions, migration history or existing unrelated jobs.

The database check consumes resources even when no HTTP call is issued. Conditional scheduling reduces hosting invocations, not necessarily total compute to zero. Immediate event-triggered delivery and larger-batch scaling remain future measured optimizations, rather than assumptions about free-tier capacity.
