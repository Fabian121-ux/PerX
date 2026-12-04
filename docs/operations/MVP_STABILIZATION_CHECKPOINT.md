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
- Active priority: P1 Deals (noncustodial agreement records). PR #113 corrected timeline and preview labels for deal status, proposal revisions, milestone delivery/approval, and simulated release. All CI passed at head a857db4c713581c4304bb0db33dc2eda8ebcd5c1 (47340680022); merged a7938d62c6590e95f9da9fc97370705975049e34. Production deployment dpl_7uQPvb3seuX5v1VUmfuZ1i95DZ7Q BUILDING when checked; not yet verified live.
- PR #114 (fix/mvp-deal-acceptance-retry-navigation), head 8500543881fcc91c07f78c20f92181941b2b1371, fixes inconsistent navigation when retrying a previously accepted proposal from DM. Existing authorized agreement can return to chat only when the current conversation access predicate permits; otherwise existing Deal destination remains. Tests cover correct retry navigation, unavailable chat, absent authorized agreement and account restrictions. No new creation, settlement, payment, eligibility or schema changes. CI 47341361276 queued at last check. Unmerged.
- Next action: verify #113 production deployment and main CI; verify #114 exact head CI and mergeability (GitHub may need to recompute after #113 merge). Fix failures before merging, then verify deployment. Continue auditing existing agreement delivery/approval and completion status, proposal version concurrency and participant authorization; do not enable payments or bypass eligibility. Then media/video, authentication, feed and remaining priorities in order. No feature expansion.
- Release limitations: recent logs do not prove absence of errors outside retention. Documentation-only checkpoint changes may trigger automatic builds.

## On every handoff
Update this file with date, active stage, verified main and production SHA, completed fixes, relevant PR/CI links, failures and exact next action. The checkpoint is a repository document, not an assertion of ChatGPT memory or automatic ongoing execution.
