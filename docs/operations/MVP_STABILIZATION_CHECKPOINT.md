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
- P0 release blocker resolved: PR #107 corrected stale Like expectations and landing contrast, merged a734cb7fda953ea03f11b22a47d1814259a15408; CI passed and changes live.
- Media PR #108 passed all three CI jobs (run 47298355977), merged 8bf466d87f7726b4a17457df9dc2fd2598124c0e, and merge CI 47298968546 passed. JPEG optimization, preview cleanup and upload error recovery live. Actual-device uploads and quantitative performance validation remain outstanding.
- P1 messaging active: PR #109 fixed premature acknowledgement of change probes before snapshot reconciliation. All three branch CI jobs passed (47299240153), merged dec48004aa9a97a0525c92ae6e65d80ee8a5ab92. Verified ptahx.com READY on this exact production SHA, deployment dpl_2Hr61TxK3ikur1snqayyLHjKioYg, alias error null; no error/fatal records in available 30-minute log scan. Main merge CI 47304380405 was still running at last check.
- PR #110 (fix/mvp-message-mutation-catchup, head ee293202a4c2786352857f5df31b99601ee82039) fixes another degraded-sync gap: the HTTP sync endpoint now returns mutationHasMore; the client retrieves one bounded remaining page per fallback tick even if the marker is stable, and periodically reconciles a scoped conversation after 60 seconds since last successful sync, subject to existing adaptive schedule. This catches delayed mutation rows and avoids stale cursor accumulation. Adds private/no-store response header and regression coverage. CI 47304646006 in progress, mergeable when last checked. Not yet merged/live. No migrations.
- Next action: verify exact CI results of #110 and main; fix any failing regression before merging. Verify domain deployment and recent runtime logs. Then finish P1 messaging audit: read receipts, typing indicators (server TTL exists but client renders a snapshot boolean), offline reconnect (online/visibility resume exists; offline cancellation and stalled requests need inspection), and physical mobile keyboard. Preserve existing authorization and adaptive polling. Do not move to Deals until messaging is stabilized or explicitly record remaining device-testing limitations.
- Limitations: physical-device testing, full authenticated production smoke, public health/schema probe, and measured latency improvements remain outstanding. Vercel log retention is limited; no captured recent errors is not proof of no defects. Checkpoint update is documentation only.

## On every handoff
Update this file with date, active stage, verified main and production SHA, completed fixes, relevant PR/CI links, failures and exact next action. The checkpoint is a repository document, not an assertion of ChatGPT memory or automatic ongoing execution.
