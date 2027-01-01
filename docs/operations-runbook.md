# Operations runbook

Written for the person who runs the pilot. Nothing here has been run against a production system yet: there is no production system.

## Before the first real customer

1. Create the Supabase project in the Mumbai region on a **paid plan**. Free projects are paused when idle and have no daily backups.
2. Apply `supabase/migrations/*.sql` in order (`supabase db push`).
3. Set the hosting environment variables in `.env.example`. Never paste real values into Git, chat or screenshots.
4. Run `./scripts/restore-drill.sh` and keep the output.
5. Every owner turns on two-step sign-in (Security page).
6. Have a lawyer review the privacy notice and the erasure rules (DPDP Act obligations apply from May 2027), and an accountant confirm invoice rules.

## Backups and restore

- Supabase takes daily backups on paid plans. Point-in-time recovery is a paid add-on; turn it on before the pilot.
- **The restore drill** (`npm run drill:restore`, also run in CI) builds the schema, adds data, dumps it, restores into an empty database and checks row counts, policies, functions, row level security and tenant isolation. It proves our schema survives a dump and restore. It does **not** prove Supabase's own backups work: restore one into a scratch project once and check it by hand.
- Restoring production: create a new project, restore the backup into it, run the checks in the drill by hand, then switch the environment variables. Tell owners if recent data was lost.

## Monitoring

- `GET /api/health` returns 200 when the app is up and the database answers, 503 otherwise. Point an uptime monitor (for example UptimeRobot) at it and alert the owner by e-mail.
- Watch Supabase's dashboard for database size, errors and auth failures, and the host's logs for 5xx responses.
- Not built: error tracking (for example Sentry), alerting on failed messages, usage dashboards. Add before a wider launch.

## Limits already in place

- Downloads: 10 per minute per person. WhatsApp webhook: 1,200 per minute. These counters live in one server's memory, so with several servers each counts separately. They stop loops and floods, not a determined attacker.
- Sign-in attempts are limited by Supabase Auth. Check its rate-limit settings in the dashboard.

## Two-step sign-in

- Authenticator-app codes (TOTP). Once on, the app asks for a code after the password before showing any data.
- Enforced in the application, not in the database rules. Owners are nudged from the dashboard; it is not forced.
- A person who loses their phone cannot sign in. The Supabase dashboard can remove their factor (Authentication, Users). There are no recovery codes yet.

## Customer requests

- **Copy of data:** customer page, "Download everything we hold". Owners and managers. Logged.
- **Erasure:** customer page, "Erase this customer". Owner only, type the name. Removes name, number, e-mail, address, message texts; withdraws all consent. Kept: invoices and payments (tax records), job records and free-text notes (the owner must check notes). Refused while the customer has open jobs. Logged.
- Respond to people within the time the law gives. Keep a note of each request outside the app.

## Secrets

- `SUPABASE_SERVICE_ROLE_KEY`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`: server only. Rotate at once if they appear anywhere public; rotate the WhatsApp token every 90 days.
- If a secret leaks: rotate it, check the audit log and Supabase logs for the period, and tell affected businesses.

## Incident checklist

1. Stop the harm (rotate keys, disable the webhook, or pause sending).
2. Write down what happened and when.
3. Check `audit_logs` (field names only, no values) and provider logs.
4. If personal data was exposed, take legal advice about notifying people and the regulator.
