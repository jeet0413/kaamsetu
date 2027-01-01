# Implementation roadmap

Each milestone is one or a few pull requests, and is done only when its checks pass in CI.

| # | Milestone | Delivers (PRD) | Independently testable by |
|---|---|---|---|
| 0 | Foundation | Shell, auth, tenancy, roles, audit, demo mode, CI (FR-01–03, 21) | Isolation tests; sign-up to dashboard E2E |
| 1 | Customers, consent and team | Add, edit, search customers; consent capture; staff invitations; role-aware screens (FR-02, 04) | Owner invites a technician; duplicate phone warning; consent history; cross-tenant E2E |
| **2** | **Products and WarrantyCare** | Catalogue, sale registration, invoice upload, component warranties, duplicate-serial handling, eligibility (FR-05–09) | Expiry edge cases; private file access tests |
| 3 | Jobs and technicians | Intake, scheduling, technician view, photos, signature, offline status queue (FR-12–15) | Full job flow on a phone viewport, including reconnect |
| 4 | Estimates, invoices and payments | Repair routes with disclosures and recorded customer choice, GST invoice, PDF, UPI link, cash and part payments, gateway test mode (FR-11, 16, 17, 25) | Tax and rounding tests; signed, repeated webhook tests |
| 5 | Claims, AMC and reminders | Claim tracking, AMC contracts, scheduled owner alerts (FR-10, 19, 20) | Time-travel tests; no duplicate reminders |
| 6 | WhatsApp and messaging | Templates, inbound intake, opt-out, SMS fallback, delivery log (FR-12, 23, 24, 28) | Simulator in demo mode; signature and window-rule tests |
| 7 | Pilot readiness | Dashboard, CSV export, data export and erasure, admin MFA, rate limits, monitoring, backups, user guide (FR-18) | Restore drill; accessibility and security review |
| 8 | Phase 2 | Hindi and Marathi, spare-part stock, customer import, maps (FR-26) | Per feature |

Start the WhatsApp business verification and template approval during milestone 2: approval time is outside our control.

## Order change

On 22/12/2026 the product owner chose product registration before repair jobs. Milestone 2 below is therefore built first; milestone 3 (jobs) follows.

## Done in milestone 3

Repair jobs: intake from a customer and appliance, warranty check on the job, scheduling and assignment, technician phone view, status history.

## Done in milestone 4

1. Repair estimate with the manufacturer-authorised and independent options, fixed warranty-risk disclosures, and the customer's decision recorded by staff (how they agreed, and that the note was explained).
2. Invoice copied from the accepted option, with per-line GST rounded half up, CGST and SGST shown in halves, a number in the form `INV/2627/00001`, and a locked record once issued. No PDF yet: use the browser's print or save-as-PDF.
3. UPI payment request (link and QR, needs the business UPI ID), cash, card, bank transfer and part payments. Payments are recorded by staff and are not checked with a bank.
4. Jobs move to invoiced and paid from the invoice. Only owners reverse payments or cancel invoices.

## Done in milestone 5

1. Manufacturer claims (FR-10): staff record a claim for an appliance, optionally tied to a job, with the manufacturer's claim number. Allowed moves are draft to submitted or withdrawn, submitted to approved, rejected or withdrawn, and rejected back to submitted. Each move is kept in a history. Approval never changes an estimate or invoice.
2. AMC contracts (FR-19): 1 to 3 year contracts with 1 to 4 visits a year, spaced evenly. Staff create a job from a visit when they choose (nothing is created automatically). Marking a contract paid is recorded once. Only the owner cancels. Renewal starts a new contract the day after the old one ends.
3. Owner alerts (FR-20): unpaid invoices from the third day after issue, warranty ends and AMC ends within 30 days, and AMC visits due within 30 days. They show on the Alerts page and as a dashboard count, and can be dismissed. They are worked out from the data for a given date, so they cannot repeat and can be tested at any date.

Not built: sending reminders to customers (milestone 6, needs WhatsApp or SMS), attaching documents to claims (needs private file storage), reminders for low stock (stock arrives in phase 2), and e-mail or push alerts to the owner.

## Done in milestone 6

1. Eight approved-style templates (text in `docs/whatsapp-templates.md`), a message log with delivery states, and staff buttons on jobs, invoices and alerts. Scheduling a job sends an appointment message when the customer has consented.
2. Consent is checked in the database before every send. Withdrawn or missing consent is logged as skipped, never sent.
3. Signed WhatsApp webhook: handshake, signature check on the raw body, delivery updates, inbound messages, STOP and SUBSCRIBE handling, and an auto-reply only inside the 24 hour window.
4. Inbox for inbound messages and a labelled simulator, used until Meta credentials exist.

Not built: real sending (needs Meta credentials; adapter untested against Meta), SMS (needs DLT registration), automatic daily reminders, a customer invoice page.

## Done in milestone 7

1. Dashboard: visits today, money to collect, received this month.
2. CSV downloads of customers, invoices, payments; one customer's full data as JSON; owner-only erasure that keeps tax records.
3. Two-step sign-in (authenticator app) and a Security page.
4. Download and webhook rate limits; `/api/health` for uptime monitors.
5. Backup and restore drill (`scripts/restore-drill.sh`, in CI), operations runbook and user guide.

Not done: independent security review, accessibility audit on real devices, error tracking, recovery codes, a restore test of Supabase's own backups, legal review.

## Next: milestone 8

Phase 2, or pilot feedback first. See the milestone table above.

Still open from earlier milestones: private invoice and warranty card upload, component warranties, job photos and signatures, offline technician updates.
