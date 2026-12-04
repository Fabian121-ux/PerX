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
- P0 active: PR #106 was merged but CI failed due to stale landing Like assertions. PR #107 fixed those assertions and landing dark-mode wordmark; CI run 47296583845 passed and PR #107 merged at a734cb7fda953ea03f11b22a47d1814259a15408. Production verification still required after merge.
- Last verified production before that merge: 66cf3f5a3274e65fefb7cd4d9837ac7fd5aaa6fb, gold/white/black theme, READY. No error/fatal logs in inspected 30-minute window; longer history unavailable on current plan.
- Existing media work: PR #108 adds browser-side JPEG reduction, preview cleanup and request recovery. Earlier CI failed on the same stale landing assertion. Copied corrected main test onto media branch at 080f0e0729a636351d87ce41c095e7066be610a2. Recheck exact head/mergeability/CI; merge only after success. Existing PNG/WebP and stored originals unchanged. Physical device upload testing outstanding. No migrations.
- Next substantive stage after P0 release verification and pending PR reconciliation: messaging (P1). Inspect current implementation first, reproduce defects, do not rebuild existing features. Media PR #108 is already in progress; finish validating it rather than discard or duplicate it, then resume ordered priorities.

## On every handoff
Update this file with date, active stage, verified main and production SHA, completed fixes, relevant PR/CI links, failures and exact next action. The checkpoint is a repository document, not an assertion of ChatGPT memory or automatic ongoing execution.
