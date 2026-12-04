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
- P0 release blocker resolved: PR #107 corrected stale Like expectations and landing contrast; deployed and validated. Media PR #108 merged 8bf466d87f7726b4a17457df9dc2fd2598124c0e, CI passed and JPEG optimization/upload recovery live. Actual-device uploads and quantitative performance validation outstanding.
- P1 messaging active: PR #109 corrected premature acknowledgement of failed synchronization. Merged dec48004aa9a97a0525c92ae6e65d80ee8a5ab92; branch and main CI passed and production verified.
- PR #110 fixes bounded edit/delete catch-up, periodic reconciliation, private/no-store sync responses and typing authorization. Latest head 6534390ca7d7a35c64057005bfd199aa877a81e0 passed all three jobs in run 47317226467. Merged 00cf6de6bb2b2ae95e47b41ac912f69b937fef54. Verified production ptahx.com READY at exact merge SHA, deployment dpl_8EiQyGXzQLrjRNZMkwBUFRudP53e, no alias error.
- PR #111 (fix/mvp-chat-network-and-typing), head 3828c5a0c8bb0b868c9385f499f2acd923571dec: implements 12-second abort timeout including response-body read for degraded sync/probe/recovery, cancellation of obsolete transport requests, offline pause/online resume, and local typing indicator expiration based on server expiry from initial/live snapshots. Added regressions for repeated stale typing snapshot and stalled sync recovery. No database migration. Not merged or verified live; CI pending at time of creation.
- Next action: check #111 exact-head CI and #110 main merge CI, fix failures, merge #111 only if passing, verify live domain and recent logs. Audit read-receipt reliability and mobile keyboard behavior before proceeding to Deals. Physical mobile testing, full authenticated smoke, schema health and measured performance remain unverified. No new features.
- Release limitations: recent logs do not prove absence of errors outside retention. Documentation-only checkpoint changes may trigger automatic builds.

## On every handoff
Update this file with date, active stage, verified main and production SHA, completed fixes, relevant PR/CI links, failures and exact next action. The checkpoint is a repository document, not an assertion of ChatGPT memory or automatic ongoing execution.
