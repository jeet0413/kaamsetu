# Technical decisions

| ID | Decision | Why | Trade-off |
|---|---|---|---|
| 1 | One Next.js app; no separate FastAPI service | One language and deployment, manageable from an iPad | Heavy background work may later need a worker |
| 2 | Supabase (PostgreSQL), not MongoDB | Relational data, foreign keys, RLS, auth and storage together | Some Supabase coupling; schema stays plain SQL |
| 3 | Authorisation in the database | Isolation holds even if app code is wrong | Policies need their own tests |
| 4 | Email and password first; phone OTP later | OTP needs a paid SMS provider and Indian DLT registration | Less natural for some owners |
| 5 | A service request *is* the job (1:1) | Simpler for small shops | Repeat visits become `job_events` |
| 6 | No service-role key in the web app | Limits damage from a leak | Webhooks will need a narrow server-only path |
| 7 | Demo mode only when Supabase is entirely unset | Previews without credentials; half-configuration fails | Demo is read-only |
| 8 | Fixed four roles | Covers the PRD personas | Custom roles deferred |
| 9 | One business per account at onboarding | Avoids accidental duplicates | Schema already allows more |
| 10 | Warranty covers through the day before the anniversary | A product sold exactly one year ago on a one-year warranty shows expired, as in FR-09 | Confirmed by the product owner, 21/12/2026 |

## PRD issues and proposed resolutions

External facts below were checked by web search on 21/12/2026. Several come from secondary sources, so confirm against the official source before launch.

| # | Issue | Proposed resolution |
|---|---|---|
| 1 | FR-24 says templates are sent within the 24-hour window after an inbound message. The rule is the reverse: free-form replies are allowed inside the window; outside it only approved templates. | Model the window per conversation. |
| 2 | Meta's pricing changed on 1 October 2026: reports say replies inside the window are now billed after 1,000 free per number per month. This affects the ₹0 and ₹299 plans. | Meter messages per business; cap them per plan. Check [Meta's rate card](https://developers.facebook.com/docs/whatsapp/pricing). |
| 3 | FR-12 accepts messages only from opted-in users, but a new customer cannot have opted in before the first message. | Accept inbound enquiries; require recorded consent for business-initiated messages. |
| 4 | Each business needs a WhatsApp number that identifies it; one shared number cannot reliably route customers to the right business. | Pilot with click-to-chat links; then per-business numbers through Meta's embedded signup, which needs Meta approval. |
| 5 | SMS fallback "if no opt-in" would bypass consent. | Fall back only for delivery failure, never for missing or withdrawn consent. |
| 6 | PRD states a 0.4% UPI MDR above ₹2,000 applies. It was announced for 15 October 2026 and [then postponed](https://razorpay.com/learn/upi-transaction-charges/). | Do not hard-code fees. |
| 7 | FR-17 proposes passing payment charges to customers. NPCI's FAQ reportedly prohibits passing on this MDR. | No surcharges by default. |
| 8 | FR-27 ties e-invoicing to about ₹40 lakh. [It applies above ₹5 crore](https://tallysolutions.com/gst/e-invoicing-threshold/) aggregate turnover; ₹40 lakh relates to GST registration for some goods suppliers. | Treat e-invoicing as out of MVP; have an accountant confirm GST invoice rules. |
| 9 | A UPI link or QR without a gateway cannot confirm payment. | Show "awaiting confirmation" until a verified webhook or a named user marks it paid. |
| 10 | Two job flows differ (one omits *Arrived*); *Invoiced* and *Paid* are billing facts and part payments exist. | Use the flow with *Arrived*; derive billing states from invoices in milestone 4. |
| 11 | FR-09 disables free repair on expiry, but parts such as AC compressors often carry longer warranties. | Component-level terms; owner override with a recorded reason. |
| 12 | One-year default retention conflicts with multi-year warranties and tax record-keeping. | Retain by record type; anonymise on erasure where law requires the record. |
| 13 | DPDP duties are phased: Rules notified November 2025, [main obligations from May 2027](https://www.mondaq.com/india/privacy-protection/1759134/). | Build consent, export and erasure before pilot; obtain legal review. |
| 14 | 99.9% uptime cannot be promised on free tiers. | Treat as a paid-production target. |
| 15 | "Autonomously digitizes" conflicts with manual claims and approvals. | Automate reminders and drafts; a person confirms decisions. |
| 16 | Technician offline sync has no conflict rule. | Queue events with timestamps; server applies only valid transitions and flags the rest. |
| 17 | FR-16 stores invoice PDFs in `reports/`. | Private object storage with expiring links. |
| 18 | "₹500/mileage" in FR-11 is unclear. | Configurable flat travel charge. |
| 19 | PRD citation markers such as 【84†…】 are not resolvable links. | Do not reuse its market figures publicly until sourced. |

## Product owner answers (21/12/2026)

- The PRD file is not added to this repository while it is public.
- The anniversary date is not covered (decision 10).
- The first pilot businesses are repair businesses.

## Open questions for the product owner

1. Who is the data contact for privacy requests?

## Milestone 5 decisions

| # | Question | Decision |
|---|---|---|
| 20 | PRD FR-19 says AMC "automatically schedules a yearly job". | Visits are planned when the contract is made, and staff create each job with one tap. This avoids surprise jobs and unassigned work. Easy to automate later. |
| 21 | PRD FR-20 sends reminders to customers. | Milestone 5 shows owner alerts in the app only. Messages need WhatsApp or SMS approval (milestone 6) and customer consent. |
| 22 | Reminders need a scheduler to avoid duplicates. | Alerts are computed from the data for a date, so no scheduler is needed yet. A daily job can send them in milestone 6 using the same function. |
| 23 | Claims "attach docs/photos" (FR-10). | Deferred until private file storage exists. The claim page says so. |
| 24 | "Approved" claim and the bill. | Approval is a manufacturer decision recorded by staff. It never changes an estimate or invoice. |


## Milestone 6 decisions

| # | Question | Decision |
|---|---|---|
| 25 | The webhook has no signed-in user, so it needs a privileged database path. | An optional server-only `SUPABASE_SERVICE_ROLE_KEY` is used in `src/server/admin.ts` for the webhook only. It calls four service-role-only functions that validate input and map the phone number ID to one business. |
| 26 | Which Meta credentials? | One platform token and app secret from environment variables. Each business is mapped by its `whatsapp_phone_number_id`, saved by the owner in Settings. |
| 27 | Staff could fake consent through the simulator. | Simulated inbound messages are labelled and never change consent. Only real signed webhook messages do. |
| 28 | Should inbound messages create jobs or customers? | No. They land in the Inbox and staff choose: create a job, add a customer, or mark done. |
| 29 | Automatic daily reminders (FR-20). | Reminders are sent only when staff press a button. A daily automatic send is deferred and needs an owner opt-in setting. |
| 30 | SMS fallback (FR-23). | Recorded in the log as skipped, "SMS not set up", because MSG91 needs DLT registration. No fake adapter. Fallback happens only after a WhatsApp failure and with SMS consent (decision 5). |
| 31 | Customer invoice page. | None yet. The invoice message asks for payment by UPI ID. |
| 32 | Who can see messages? | Owners, managers and viewers can read. Owners and managers send. Technicians see nothing. |
| 33 | Delivery updates arrive out of order or twice. | Status moves forward only (queued, sent, delivered, read; failed only before delivered) and repeats are ignored. |
| 34 | The 24 hour rule. | Free-form replies only while the customer's last message is under 24 hours old; otherwise approved templates only. Tested at the boundary. |

## Milestone 7 decisions

| # | Question | Decision |
|---|---|---|
| 35 | Erasure versus tax records (decision 12). | Erasure blanks personal fields and messages and withdraws consent. Invoices and payments stay, with the name and number printed on them. Job free text is not scanned; the screen says so. |
| 36 | Erasing someone with open jobs. | Refused until the jobs are done or cancelled. |
| 37 | Export and erasure logging. | `audit_logs` allows EXPORT and ERASE actions, with no personal values. |
| 38 | MFA. | Authenticator-app codes through Supabase. Enforced in the app, not the database; optional, nudged for owners. No recovery codes yet. |
| 39 | Rate limits. | In-memory per instance on downloads and the webhook. Auth limits come from Supabase. |
| 40 | CSV safety. | Cells starting with `=`, `+`, `-`, `@` are prefixed with an apostrophe unless they are plain numbers, so spreadsheets do not run them. |
| 41 | Money tiles. | Computed in the database over all invoices, owners and managers only. |
| 42 | Bug caught in testing. | `role_in()` returns NULL for non-members and `NULL NOT IN (...)` is not true, so a first draft of export let another business's owner through. Fixed with `coalesce(..., false)`; a test covers it. Check new functions for this pattern. |
