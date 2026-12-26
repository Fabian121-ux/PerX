# PtahX Phased Roadmap

## Phase 1 — Trusted Opportunity Marketplace
* Users
* Profiles
* Roles
* Jobs
* Projects
* Search
* Messaging
* Proposals
* Deals
* Simulated escrow structure
* Reviews
* Trust
* Admin

## Phase 2 — Startup and Collaboration Ecosystem
* Founder profiles
* Startup pages
* Co-founder matching
* Startup roles
* Advisory opportunities
* Partnership opportunities
* Mentorship
* Ecosystem support

## Phase 3 — Services and Commercial Assets
* Service marketplace
* Business-to-business opportunities
* Property discovery
* Logistics requests
* Supplier and vendor relationships
* Commercial listings

## Phase 4 — Financial and Transaction Infrastructure
Subject to legal, regulatory and provider approval:
* Live payments
* Escrow provider integration
* Multi-currency transactions
* Refunds
* Dispute settlements
* Business wallets
* Institutional payment partnerships

## Phase 5 — Cross-Border Commerce Infrastructure
* International trade opportunities
* Logistics coordination
* Verified counterparties
* Cross-border transaction support
* Institutional integrations
* Trade documentation
* Regional compliance

## Phase 6 — Global Commerce Intelligence
* Ecosystem analytics
* Risk intelligence
* Fraud detection
* Reputation intelligence
* Market insights
* AI-assisted opportunity matching
* Institutional APIs

**Note:** Every future phase must depend on the stability of the previous foundation.


## Future development: durable VPS media storage

Image uploads remain paused until a bounded storage policy is verified. MVP candidate: browser-side compression, server-enforced maximum 3 MiB, storage quota and per-account limits. Preserve profile, company and listing media; only explicitly temporary or abandoned uploads may be eligible for 24-hour cleanup, with clear user disclosure. Do not enable blanket deletion or persistent client caching of private chat images. Use neutral unavailable-media placeholders. Before enabling uploads, verify bucket permissions, quota, upload validation and cleanup through the Storage API. Long-term: integrate durable VPS-backed object storage with authenticated access, backups, monitoring and migration of existing media; Vercel runtime filesystem is not durable storage. VPS integration is pending.
