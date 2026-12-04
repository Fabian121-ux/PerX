# PtahX MVP stabilization — execution checkpoint

Updated: 2026-12-04

## Standing instruction
When the project owner says "continue", resume this plan without requiring the priorities to be repeated. Read this checkpoint and verify current GitHub main, open PRs, CI for exact head SHAs, and the production deployment before taking action. Finish the current task (including validation and production verification) before advancing to the next priority. If blocked, identify the specific blocker, fix it where authorized, and record what remains. No background-work claims.

## Scope
Optimize existing PtahX MVP functionality. No new feature expansion, duplicated interfaces, or speculative infrastructure. Preserve authentication, authorization, moderation, privacy, existing content and data integrity. Do not activate real payments/escrow or bypass eligibility checks. Fix confirmed defects, measure improvements, and do not claim full production readiness from build status alone.

## Ordered priorities
1. P0 — Deployment: green CI, release reliability, runtime health, schema alignment, production verification.
2. P1 — Messaging: delivery, synchronization, read states, typing, reconnect, keyboard and mobile usability.
3. P1 — Deals: proposal submission, exact-version responses in DM, acceptance, delivery, completion, participant authorization.
4. P1 — Media: upload reliability, smaller images, gallery and video playback efficiency.
5. P1 — Authentication: OTP, sessions, first-login onboarding, account recovery.
6. P2 — Home feed: pagination, loading, Likes/comments, visibility and responsive performance.
7. P2 — Database: measured query budgets, indexing, pooling and connection management.
8. P2 — Notifications: reliable event delivery, deduplication, preferences and existing notification UI.
9. P2 — Admin: content moderation, support replies/status, appropriate routine automation with manual escalation.
10. P2 — UI/UX: gold/white/black contrast, accessible controls, responsive layouts, navigation consistency.

## Definition of done
Inspect → identify defect → fix → add or update meaningful regression coverage → lint/typecheck/test/build → merge verified head → verify production commit/domain and runtime logs → record remaining manual/device checks and update this checkpoint. Never merge a failed CI run just to advance. No database migration without verifying schema and safe rollout.

## Current checkpoint
- P0 release blocker resolved: PR #107 merged at a734cb7fda953ea03f11b22a47d1814259a15408; its branch and merge CI passed. Production verified at subsequent commit 56be234611c01e3bea5366604b54545e524d9f25. Single Like and contrast corrections included.
- Media PR #108 passed all three CI jobs (run 47298355977) and merged at 8bf466d87f7726b4a17457df9dc2fd2598124c0e. Verified ptahx.com READY on that exact production SHA, deployment dpl_ABK7X4BESkrngjagQ9gSSBVRWAme, alias error null. No error/fatal records in inspected 30-minute production window. Main merge CI run 47298968546 was still running at last check. JPEG optimization, preview cleanup and upload error recovery are live; actual-device upload tests and quantitative performance validation remain outstanding.
- Active stage: P1 messaging. Audited degraded synchronization and found that a successful change probe acknowledged its version before the full snapshot succeeded. PR #109 fixes marker acknowledgement after successful reconciliation, invalidates older in-flight fallback requests on realtime recovery, and adds a regression test covering failed sync, retry, recovery, and skipping unchanged snapshots. Branch fix/mvp-message-fallback-reconciliation, head d8e8fb69dcd557d47c4ee8cc4a5d9fcb4071bbc6, CI run 47299240153 in progress at last check. No schema changes. Not yet merged or live.
- Next action: recheck exact heads and CI of PR #109 and main; fix failures if any; merge successful PR and verify production deployment/domain/logs. Continue messaging audit (offline/reconnect, mutation pagination, read receipts, typing and mobile keyboard); then move to Deals. Do not claim messaging stabilization complete until those checks are done.
- Remaining release verification limitations: physical-device tests, full authenticated end-to-end smoke and public health/schema probe not completed in this pass. Vercel log retention is limited; empty recent logs are not proof of zero defects. This checkpoint update is documentation only.

## On every handoff
Update this file with date, active stage, verified main and production SHA, completed fixes, relevant PR/CI links, failures and exact next action. The checkpoint is a repository document, not an assertion of ChatGPT memory or automatic ongoing execution.
