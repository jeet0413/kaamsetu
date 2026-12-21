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

## Next: milestone 2

1. Product catalogue and sale registration against a customer.
2. Private upload of invoice and warranty card.
3. Component-level warranty terms (for example a longer compressor warranty).
4. Duplicate-serial warning with a link to the existing record.
5. Eligibility view with conditions, proof on file and owner override with a reason.
