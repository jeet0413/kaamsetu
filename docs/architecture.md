# Architecture

Source: *KaamSetu PRD v1.0 (Dec 2026)*. The PRD file itself is not stored in this repository.

## Overview

```mermaid
flowchart LR
  U[Owner, manager, technician\nmobile browser / PWA] --> N[Next.js app\nserver components and actions]
  C[Customer] <-->|WhatsApp| W[Meta Cloud API]
  C -->|pay| P[Payment gateway]
  N --> A[Supabase Auth]
  N --> D[(PostgreSQL + RLS)]
  N --> S[Private file storage]
  W -->|signed webhook| H[Webhook route handlers]
  P -->|signed webhook| H
  H --> D
  D --> O[Outbox table]
  J[Scheduled job] --> O
  O --> W
  O --> M[SMS / email]
```

Only the app, Auth and database exist today. Everything else is planned.

## Stack

| Layer | Choice |
|---|---|
| Web | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| Server | Next.js server actions; route handlers for webhooks |
| Data | Supabase: PostgreSQL, Auth, Storage, Realtime |
| Validation | Zod at every input, constraints again in the database |
| Tests | Vitest (unit and database), Playwright (browser), GitHub Actions |

## Tenancy and access

A *tenant* is a row in `businesses`. Users join through `memberships`, which holds the role and optional branch.

| Capability | Owner | Manager | Technician | Viewer |
|---|---|---|---|---|
| Business settings, branches, staff | write | read | own membership and branch | read |
| Customers, products, jobs | write, delete | write | assigned only, read | read |
| Audit log | read | – | – | – |

Enforcement is in PostgreSQL, so an application bug cannot widen access:

- Row level security on every table; anonymous visitors have no table access.
- Composite foreign keys `(business_id, id)` stop a row pointing at another business's record.
- `business_id` cannot be changed after insert.
- A business always keeps one active owner.
- The app uses only the publishable key and the user's session. No service-role key.

**Joining a team.** The owner creates an invitation and shares its link. Accepting needs the secret link and a confirmed account with the invited email; links last 7 days, work once and can be cancelled. Only a hash of the token is stored. Memberships cannot be inserted or deleted directly; removing a person deactivates them.

Known limits: keep email confirmation **on** in production, otherwise the email match proves nothing. Phone-number invitations wait for SMS. A technician sees no consent history.

## Data model

```mermaid
erDiagram
  businesses ||--o{ branches : has
  businesses ||--o{ memberships : has
  businesses ||--o{ invitations : issues
  businesses ||--o{ customers : has
  businesses ||--o{ audit_logs : records
  customers ||--o{ consent_events : gives
  customers ||--o{ products : owns
  customers ||--o{ service_requests : raises
  products |o--o{ service_requests : concerns
  memberships |o--o{ service_requests : assigned
```

`job_events` records status history. Planned tables: `warranty_terms` (per component), `warranty_claims`, `repair_estimates`, `job_events`, `attachments`, `invoices`, `invoice_lines`, `payments`, `amc_contracts`, `notification_outbox`, `webhook_events`.

## Rules that shape the design

- **Warranty is never a promise.** The date check returns only `within_period`, `expired` or `unknown`. A free repair depends on recorded approval.
- **Job states:** requested → scheduled → en route → arrived → in progress → completed → invoiced → paid, with cancel before completion. The database rejects other moves.
- **Who moves a job:** managers and owners schedule, reassign, cancel and move any valid step; a technician can only progress a job assigned to them (en route, arrived, in progress, completed). Both go through two database functions, `schedule_job` and `set_job_status`, so these rules do not depend on the app. Invoiced and paid are set only by billing.
- **Assignees** must be active technicians, managers or owners of the same business. If a technician's access is removed, their open jobs need reassigning by hand.
- **History:** every status change is stored with time and optional note in `job_events`, visible to whoever can see the job.
- **Money** is integer paise. **Dates** are shown as DD/MM/YYYY and business days use `Asia/Kolkata`.
- **Consent** is an append-only history per channel and purpose.
- **Audit** records who changed which fields, not the values.
- **External messages** (built in milestone 6: `message_log`, consent check in `queue_message`, forward-only delivery status, signed webhook at `/api/webhooks/whatsapp`) go through an outbox with idempotency keys and delivery status, so nothing is reported as sent without provider confirmation.

## Localisation, offline, operations

- Shared strings live in `src/lib/i18n/en-IN.ts`; screen text moves there before Hindi is added.
- The app is installable (web manifest). Offline caching for technicians is milestone 3.
- Production needs separate staging and production projects, backups with a tested restore, and error monitoring (milestone 7).

## Billing (milestone 4)

- **Tables:** `estimates` and `estimate_lines` (one open estimate per job, two routes), `invoices`, `invoice_lines`, `invoice_counters`, `payments`. Technicians cannot read any of them.
- **Money:** integer paise. Line tax is `(quantity x price x rate + 50) / 100` in a generated column, so the database and the app round the same way (tested on both sides). Allowed GST rates are 0, 5, 18 and 40.
- **Invoice rules in the database:** an invoice copies its lines from the accepted estimate option, snapshots customer and business details, and cannot be edited after issue. Numbers are consecutive per financial year (`INV/2627/00001`, 14 characters). A business without a GSTIN is always charged 0% GST. Cancelling keeps the number and never reuses it.
- **Payments:** recorded by staff through `record_payment`, which refuses overpayment. When the balance reaches zero the job becomes paid. Reversal and invoice cancellation are owner-only.
- **Estimate decision:** `decide_estimate` refuses an acceptance without a route, a note of how the customer agreed, and an acknowledgement that the warranty note was explained. A warranty status never promises a free repair.
- **Not built:** PDF, payment gateway, e-invoicing, inter-state (IGST) supply.

## Claims, AMC and alerts (milestone 5)

- **Tables:** `warranty_claims` and `claim_events` (history), `amc_contracts` and `amc_visits`, `reminder_acks` (dismissals). Reads are for owners, managers and viewers; technicians see none of them. All writes go through database functions.
- **Claims:** `create_claim` and `set_claim_status` enforce the allowed moves and require the manufacturer's claim number before "submitted". A job can only be linked if it is for the same appliance.
- **AMC:** `create_amc_contract` works out the end date with the same rule as the warranty check (`private.warranty_end`, tested against the app's `warrantyEndDate`), refuses overlapping active contracts for one appliance, and creates the visits. `create_amc_visit_job`, `mark_amc_paid` and `cancel_amc` are the only other writes.
- **Alerts:** `due_reminders(business, date)` is a read-only function that works out what is due on a date. There is no scheduler and no stored reminder, so duplicates are impossible and tests can pick any date. `dismiss_reminder` stores one row per alert and only accepts an alert that is due today.
- **Not built:** sending anything to customers (milestone 6), claim attachments, automatic job creation.

