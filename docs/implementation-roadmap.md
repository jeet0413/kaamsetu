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

## Next: proposed re-order for repair businesses

The first pilot businesses do repairs, so they need job handling before sales registration. Proposed, awaiting approval:

**Next milestone: repair jobs.**

1. Create a job from a customer: complaint and preferred date and time.
2. Quick appliance record during intake (brand, model, serial). It must not assume this business sold it; purchase date and proof may be unknown.
3. Warranty date check on the job, with the disclaimer.
4. Assign a technician, schedule, and move through the job statuses.
5. Technician phone view of assigned jobs.

**Afterwards:** invoice and warranty card uploads, component warranties, sales registration and the catalogue. Photos, signatures and offline updates follow once the basic job flow works.
