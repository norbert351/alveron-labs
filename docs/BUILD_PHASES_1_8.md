# Alveron Labs build phases 1-8

This file is the implementation checklist for the full opportunity-to-client-delivery workflow. A code change is considered complete only after its migrations, automated tests, dashboard flow and deployment requirements have been checked.

## Phase 1: Opportunity discovery

Implemented in this branch:
- RemoteOK and Remotive public feeds.
- Arbeitnow and Jobicy public job feeds.
- Hacker News actionable paid-work and agency-partnership signals.
- Optional self-hosted SearXNG queries for public freelance listings, remote jobs, agency partnerships and public tenders/RFPs.
- Source-specific run records, deduplication, source URLs and evidence snippets.
- A daily inactive-by-default n8n workflow checks stale source URLs. Only explicit 404/410 responses or a published deadline can mark a record expired. 403, 429, redirects and network failures remain unknown or need review.
- Procurement is stored as its own opportunity type. Search snippets remain partial evidence and require human review.

Still required:
- Dedicated procurement portal adapters with reliable deadlines, eligibility and document extraction.
- Additional job and freelance sources where an official public API or permitted feed exists.
- Source freshness and expiry checks for every provider. A reachable URL alone does not prove that a listing remains open.

## Phase 2: Company intelligence and website audits

Implemented in this branch:
- Static homepage checks for title, meta description, viewport, H1 structure, canonical URL, Open Graph metadata, image alt attributes, form labels and visible lead-capture paths.
- Evidence-backed findings, severity, recommendations and a repeatable score.
- Stored audit reports and findings with a company history view.
- Explicit limitations are stored with every report.

Not claimed as complete:
- Lighthouse/Core Web Vitals, real-device performance, full accessibility conformance, broken-link verification, authenticated checkout, payment completion and penetration testing are not performed by this static audit.
- The report distinguishes missing signals from confirmed business capability gaps.

## Phase 3: Public contact enrichment

Implemented in this branch:
- Extract email candidates from public homepage and crawled key-page mailto links and visible text.
- Save the source URL, evidence snippet, extraction method and confidence.
- Dashboard review, rejection and explicit human verification.
- Detect public HTML contact forms on the homepage and crawled contact/support pages, and prepare a proposal-specific message draft with field metadata.
- Daily inactive-by-default n8n workflow for contact candidate collection.
- Email sending remains blocked until a company contact is verified.

Still required:
- Crawl additional public contact/about pages, respect robots and rate limits, and keep provenance for each candidate.
- Add domain-level role-address and contact-page discovery with stronger validation. Do not guess addresses or scrape private/personal sources.
- Decision-maker names and roles require separate evidence and human review.

## Phase 4: Service catalogue

Implemented in this branch:
- Seeded service catalogue for website development, e-commerce, redesign, technical SEO, API integration, AI/workflow automation, CRM, dashboards, mobile apps and maintenance.
- Capabilities, deliverables, technical requirements and quote guidance.
- Dashboard view of the active service catalogue.

Pricing is scope-based. No fixed price or delivery promise is published without a reviewed quote.

## Phase 5: Service-specific proposals

Implemented in this branch:
- Proposal generation receives service catalogue context.
- Drafts include scope summary, deliverables, assumptions, exclusions, pricing guidance and timeline guidance.
- Proposal UI displays the additional statement-of-work fields.

Still required:
- A fuller proposal review/editing workflow, proposal versions and approved quote/contract documents.
- Distinct application templates for jobs, tenders and partnership proposals.

## Phase 6: Outreach and follow-up

Already merged:
- Verified public email is required before sending.
- Human approval is required for initial outreach.
- Follow-ups are queued and sent through the same Alveron provider path, with idempotency and reply stop conditions.

Still required:
- Contact-form messages can now be prepared as drafts with the public form URL, action metadata, field names, CAPTCHA/file-upload signals and a copyable message. Submission remains manual. No form values are collected and no form is auto-submitted.
- Social messaging requires approved platform APIs and credentials. No browser automation or unsupported scraping should bypass platform rules.
- Live Gmail/Microsoft/Resend delivery, reply webhooks, DNS, bounce handling and OAuth refresh must be tested with configured accounts.

## Phase 7: Client delivery

Already merged:
- Accepted proposals create a client project and starter milestones.
- Project status and milestone tracking APIs and dashboard exist.
- Durable project update timeline records notes, status changes and milestone changes with internal/client visibility labels.
- Proposal acceptance writes a reliable automation outbox event. n8n can claim it with a lease, notify the internal team through Telegram and acknowledge or retry delivery.

Still required:
- Client-facing portal and external access controls, project approvals, file handover, time/budget tracking and service-level reporting.
- Delivery notifications and project workflow automation in n8n.

## Phase 8: Production readiness

Added in this branch:
- API and dashboard systemd unit templates, an Nginx reverse-proxy example, VPS resource preflight checks and a repeatable release verification script.
- n8n project-event notification workflow with leased retry handling. It remains inactive until Telegram credentials and the notification chat are configured.
- Resource caps for n8n, SearXNG and optional Ollama containers.
- CI validation for n8n workflow JSON, shell scripts and deployment assets.

Still required before production sign-off:
- Run all migrations against a production-like PostgreSQL backup and verify rollback/restore procedures.
- Deploy API, dashboard, PostgreSQL, Redis, n8n and SearXNG with persistent storage, health checks, resource limits and backups.
- Configure secrets only in the VPS secret store/environment, never in Git.
- Import workflows inactive, validate credentials and webhook routes, then activate one workflow at a time.
- Run end-to-end tests from discovery through approved email, reply, follow-up, accepted proposal and project creation.
- Verify monitoring, logs, error alerts, rate limits, data retention, access controls and recovery.
- Record the actual deployment URL, commit SHA, migration version and smoke-test results.

## Release rule

Do not mark the platform complete or merge a release as production-ready solely because TypeScript or a build passes. Require successful CI, database migration tests, workflow validation and an end-to-end test report. External services remain unverified until their real credentials and endpoints are tested.
