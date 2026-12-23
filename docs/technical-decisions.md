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
| 10 | Warranty covers through the day before the anniversary | A product sold exactly one year ago on a one-year warranty shows expired, as in FR-09 | **Please confirm**: some warranty cards count the anniversary |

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

## Open questions for the product owner

1. Should the anniversary date count as covered (decision 10)?
2. Is this repository meant to be public? The documents describe the product.
3. Will pilot businesses sell products, only repair them, or both?
4. Who is the data contact for privacy requests?
