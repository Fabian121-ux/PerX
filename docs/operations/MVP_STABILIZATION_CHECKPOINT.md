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
- PR #111 transport timeout, offline cancellation/resume, typing expiry and independent read/typing markers merged f0867e70b0b73511f09303a39c7072f82052f0e8. Branch CI 47321967378 and main CI 47324692507 passed; production includes changes.
- PR #112 exact-entry unread acknowledgement guard passed all three CI jobs (47324892683), merged 7b0a69a9d303ede6a60a851b91e104cca3bc5306. Verified ptahx.com READY at exact SHA, deployment dpl_HyUqNz9GiHhiCGDjixdXuF8Vs8gr, no alias error, no error/fatal records in last 30-minute scan. Main merge CI 47340437193 still running at last check. Messaging code stabilization completed for audited defects; physical Android/iOS keyboard testing, full authenticated smoke and measured performance remain outstanding.
- PR #112 main merge CI 47340437193 subsequently passed. Messaging changes verified live at production checkpoint 42e8c1a5b942474c6b0953b0a43399df3dc8e86c, deployment dpl_24ki99A26vgRnbaDayyt8F5HUe5q. Android/iOS keyboard and full authenticated smoke remain outstanding.
- Active priority: P1 Deals (noncustodial agreement records). PR #113 corrected timeline and preview labels for deal status, proposal revisions, milestone delivery/approval, and simulated release. All CI passed (47340680022), merged a7938d62c6590e95f9da9fc97370705975049e34; merge CI 47341401585 passed. Production verified READY at that SHA and subsequent documentation commit f49c18563e58478b26ba48072fe2a0b0c6cfd3f1, deployment dpl_7Wh2AkQPRgCS6RHuovWWA5BXtxa5, no alias error and no captured error/fatal records in latest 30-minute scan.
- PR #114 corrected retry navigation for already accepted agreements without changing creation or authorization. Branch CI 47341361276 and merge CI 47342023041 passed all three jobs. Merge 90453be7e3938fe6e6c223ae16810be6eabf4456 verified contained in production commit a022d5c611d514a490c62b6cfc6a71f7fa3d32b9; deployment dpl_5PgAutKCqZ3vd64VEmomv6aj6aYQ READY, no alias error; production 30-minute grouped error/fatal scan returned no records.
- PR #115 corrected chat Deal room milestone history ordering, existing delivery/approval labels, gold theme tokens, and simulated-release disclaimer without exposing private notes. Exact head 71abce97c29e1fe5a5138441dd6dd929d37d321c passed all three jobs (47342016520). Merged f22142998f3c52e6fce63d5d28af94fbeb4c5525. Main CI 47342618211 in progress at last check; production verification pending.
- PR #116 (fix/mvp-deal-delivery-approval-ui) reuses existing server approval decision in delivery UI, hides approval for already released milestones or nonassigned buyer, retains authorized read-only records. Added both regression cases. Head 0b927a927de72419da7c21f4cc9301cfc31e07f8, CI 47342591892 in progress, unmerged. No changes to backend authorization, schema, payment or eligibility. Account enforcement is still checked on server.
- Next action: verify #115 main CI and exact production ancestry/domain/logs. Verify #116 exact-head CI, resolve failures before merging, verify production. Finish read-only completion presentation (including remaining old blue accents), delivery/approval validation and proposal-version concurrency audit. Do not expand features or enable payments. Then media/video and remaining priorities. Physical-device tests, authenticated smoke, schema health and measured performance remain unverified.
- Release limitations: recent logs do not prove absence of errors outside retention. Documentation-only checkpoint changes may trigger automatic builds.

## On every handoff
Update this file with date, active stage, verified main and production SHA, completed fixes, relevant PR/CI links, failures and exact next action. The checkpoint is a repository document, not an assertion of ChatGPT memory or automatic ongoing execution.
