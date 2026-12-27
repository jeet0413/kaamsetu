# Integration requirements

None of these is connected. Secrets go in the hosting provider's or Supabase's secret settings, never in Git or chat.

| Service | Milestone | Needed from the owner | Configuration | Until configured |
|---|---|---|---|---|
| Supabase | 0 | Project (Mumbai region preferred) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Read-only demo |
| Hosting (Vercel or similar) | 0 | Account linked to GitHub; paid plan before commercial use | `NEXT_PUBLIC_SITE_URL` | No public address |
| Email sending (SMTP) | 1 | Provider and verified domain; Supabase's built-in sender is only for testing | Supabase Auth SMTP settings | Sign-up emails are heavily limited |
| WhatsApp Cloud API | 6 | Meta business verification, phone number, templates approved from `docs/whatsapp-templates.md` | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` (server only); each business enters its phone number ID in Settings; webhook URL `<site>/api/webhooks/whatsapp` | Labelled simulator; "open in WhatsApp" links. The Meta adapter is written to the documented API but has not been tested against real Meta |
| Payments (e.g. Razorpay) | 4 | Each business's KYC-verified account; test keys first | key ID, key secret, webhook secret, per business | Staff record payments by hand; UPI link and QR need only the business UPI ID |
| SMS (e.g. MSG91) | 6 | DLT registration of sender ID and templates | API key, template IDs | Messages are logged as skipped ("SMS not set up"); no SMS adapter exists yet |
| Maps | 8 | Billing-enabled key | restricted browser key | Plain address and map search link |
| GST e-invoicing | later | Applicability confirmed by an accountant | GSP credentials | Not offered |

Rules for every integration: verify webhook signatures, make handlers idempotent, store provider IDs rather than card or UPI credentials, and never show success without provider confirmation.

The service-role key is used in one file only (`src/server/admin.ts`), only by the WhatsApp webhook, and every call goes through a validating database function. Do not set it in the browser or in `NEXT_PUBLIC_` variables.
