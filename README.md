# KaamSetu

WhatsApp-first business operations and warranty management for Indian service businesses, starting with AC, RO and appliance repair.

**Status: milestone 7 (pilot readiness: exports, erasure, two-step sign-in, restore drill). Not ready for real customer data.**

## What works today

- Email and password sign-up and sign-in (needs a Supabase project)
- Business onboarding with first branch; owners can add branches
- Add, edit and search customers; record and withdraw message consent
- Invite staff with a private link; change roles or remove access
- Register appliances (sold by you or only repaired), with warranty terms, duplicate-serial protection and a warranty date check
- Repair jobs: create from a customer and appliance, schedule and assign a technician, track status with history; technicians see and progress only their own jobs
- Mobile-first shell: Home, Jobs, Customers, Products, Invoices, Settings
- Read-only product list, with a warranty *date* check
- Tenant isolation and owner / manager / technician / viewer roles enforced in the database
- Audit log written by the database
- Read-only demo mode with fictional data when no database is connected

Not built yet: invoice and warranty card uploads, component warranties, job photos and signatures, offline updates; invoices and payments; claims; AMC; reminders; WhatsApp. See the [roadmap](docs/implementation-roadmap.md).

## Documents

- [Architecture](docs/architecture.md)
- [Implementation roadmap](docs/implementation-roadmap.md)
- [Technical decisions and PRD issues](docs/technical-decisions.md)
- [Integration requirements](docs/integration-requirements.md)

## Set up from an iPad

No computer or terminal is needed.

1. **Preview the demo.** In Vercel, sign in with GitHub, import this repository and deploy with no environment variables. Vercel's free Hobby plan is for non-commercial use only; move to a paid plan (or another host) before real business use.
2. **Create a database.** Create a Supabase project, preferably in the Mumbai region.
3. **Create the tables.** Ask Claude to apply `supabase/migrations/` to that project, or paste each file, in filename order, into the Supabase SQL editor.
4. **Connect.** In Vercel → Settings → Environment Variables, add the three names from `.env.example`, then redeploy.
5. **Set the email links.** In Supabase → Authentication → URL Configuration, set the Site URL to your app address and add `<app address>/auth/confirm` to the redirect URLs. Keep "Confirm email" switched on.

## For developers

```bash
npm ci
npm run dev            # demo mode unless .env.local is set
npm run check          # lint, types, unit tests, build
npm run test:db:local  # tenant isolation tests on a throwaway PostgreSQL
npm run test:e2e       # run after a build
```

GitHub Actions runs all of these, plus a sign-up test against a real local Supabase stack, on every pull request.

```
src/app          routes (auth, onboarding, signed-in app)
src/features     domain logic and server actions (auth, business, customers, team, warranty)
src/server       tenant context and data reads
src/lib          environment, Supabase client, formatting, strings
src/components   shared interface pieces
supabase         database migrations and local config
tests, e2e       unit, database and browser tests
```
