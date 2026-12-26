-- Manufacturer claim tracking, AMC contracts and owner reminders.
-- Claims are records kept by staff: there is no manufacturer API, and approval never changes an estimate or invoice.
-- Reminders are computed from the data for a given date, so they cannot be duplicated and can be tested at any date.

create type public.claim_status as enum ('draft', 'submitted', 'approved', 'rejected', 'withdrawn');
create type public.amc_status as enum ('active', 'cancelled');

-- Last covered day of a period that starts on a purchase date. Must match warrantyEndDate() in the app:
-- the day before the same date `months` later, or the month's last day when that date does not exist.
create function private.warranty_end(p_purchase date, p_months int)
returns date language plpgsql immutable set search_path = ''
as $$
declare
  first_of_target date := (date_trunc('month', p_purchase) + make_interval(months => p_months))::date;
  last_day date := (first_of_target + interval '1 month' - interval '1 day')::date;
  d int := extract(day from p_purchase)::int;
begin
  if d > extract(day from last_day)::int then return last_day; end if;
  return first_of_target + (d - 1) - 1;
end
$$;

-- Claims ------------------------------------------------------------------

create table public.warranty_claims (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  product_id uuid not null,
  job_id uuid,
  claim_reference text check (char_length(btrim(claim_reference)) between 1 and 60),
  status public.claim_status not null default 'draft',
  submitted_on date,
  remarks text check (char_length(remarks) <= 500),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, product_id) references public.products (business_id, id),
  foreign key (business_id, job_id) references public.service_requests (business_id, id)
);
create index warranty_claims_product_idx on public.warranty_claims (business_id, product_id);
create index warranty_claims_job_idx on public.warranty_claims (business_id, job_id);

create table public.claim_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  claim_id uuid not null,
  status public.claim_status not null,
  note text check (char_length(note) <= 500),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (business_id, claim_id) references public.warranty_claims (business_id, id) on delete cascade
);
create index claim_events_claim_idx on public.claim_events (business_id, claim_id, created_at);

-- AMC ---------------------------------------------------------------------

create table public.amc_contracts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null,
  product_id uuid not null,
  start_date date not null,
  term_months int not null check (term_months in (12, 24, 36)),
  end_date date not null,
  visits_per_year int not null check (visits_per_year between 1 and 4),
  price_paise bigint not null check (price_paise between 0 and 100000000),
  status public.amc_status not null default 'active',
  cancel_reason text check (char_length(cancel_reason) <= 300),
  paid_on date,
  paid_paise bigint check (paid_paise > 0),
  paid_method public.payment_method,
  notes text check (char_length(notes) <= 300),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, customer_id, product_id) references public.products (business_id, customer_id, id),
  check (end_date > start_date),
  check ((paid_on is null) = (paid_paise is null) and (paid_on is null) = (paid_method is null)),
  check (paid_paise is null or paid_paise <= price_paise)
);
create index amc_contracts_product_idx on public.amc_contracts (business_id, product_id);
create index amc_contracts_end_idx on public.amc_contracts (business_id, end_date) where status = 'active';

create table public.amc_visits (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  contract_id uuid not null,
  due_on date not null,
  job_id uuid,
  unique (business_id, id),
  foreign key (business_id, contract_id) references public.amc_contracts (business_id, id) on delete cascade,
  foreign key (business_id, job_id) references public.service_requests (business_id, id)
);
create index amc_visits_contract_idx on public.amc_visits (business_id, contract_id, due_on);
create unique index amc_visits_one_per_job on public.amc_visits (job_id) where job_id is not null;

-- Dismissed reminders. One row per reminder, so dismissing twice cannot duplicate.
create table public.reminder_acks (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind text not null check (kind in ('invoice_overdue', 'warranty_expiring', 'amc_expiring', 'amc_visit_due')),
  subject_id uuid not null,
  period_key text not null check (char_length(period_key) <= 40),
  acked_by uuid default auth.uid(),
  acked_at timestamptz not null default now(),
  unique (business_id, kind, subject_id, period_key)
);

-- Audit, tenant lock, RLS ---------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['warranty_claims', 'claim_events', 'amc_contracts', 'amc_visits', 'reminder_acks'] loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit()', t || '_audit', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.role_in(business_id) in (''owner'', ''manager'', ''viewer''))', t || '_select', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['warranty_claims', 'amc_contracts'] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.lock_business_id()', t || '_lock_business', t);
  end loop;
end
$$;

-- Claim functions -----------------------------------------------------------

create function public.create_claim(p_product_id uuid, p_job_id uuid default null, p_reference text default null, p_remarks text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  prod public.products;
  v_claim uuid;
begin
  select * into prod from public.products where id = p_product_id;
  if not found or not private.can_bill(prod.business_id) then
    raise exception 'Appliance not found' using errcode = '42501';
  end if;
  if p_job_id is not null and not exists (
    select 1 from public.service_requests s
    where s.id = p_job_id and s.business_id = prod.business_id and s.product_id = p_product_id
  ) then
    raise exception 'That job is not for this appliance';
  end if;
  insert into public.warranty_claims (business_id, product_id, job_id, claim_reference, remarks)
    values (prod.business_id, p_product_id, p_job_id, nullif(btrim(p_reference), ''), nullif(btrim(p_remarks), ''))
    returning id into v_claim;
  insert into public.claim_events (business_id, claim_id, status) values (prod.business_id, v_claim, 'draft');
  return v_claim;
end
$$;

create function public.set_claim_status(p_claim_id uuid, p_status public.claim_status, p_reference text default null, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.warranty_claims;
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into c from public.warranty_claims where id = p_claim_id for update;
  if not found or not private.can_bill(c.business_id) then
    raise exception 'Claim not found' using errcode = '42501';
  end if;
  if not (
    (c.status = 'draft' and p_status in ('submitted', 'withdrawn')) or
    (c.status = 'submitted' and p_status in ('approved', 'rejected', 'withdrawn')) or
    (c.status = 'rejected' and p_status = 'submitted')
  ) then
    raise exception 'A % claim cannot be changed to %', c.status, p_status;
  end if;
  if p_status = 'submitted' and coalesce(nullif(btrim(p_reference), ''), c.claim_reference) is null then
    raise exception 'Enter the manufacturer''s claim number before marking it submitted';
  end if;
  update public.warranty_claims set
    status = p_status,
    claim_reference = coalesce(nullif(btrim(p_reference), ''), claim_reference),
    submitted_on = case when p_status = 'submitted' then today else submitted_on end,
    updated_at = now()
  where id = c.id;
  insert into public.claim_events (business_id, claim_id, status, note)
    values (c.business_id, c.id, p_status, nullif(btrim(p_note), ''));
end
$$;

-- AMC functions -------------------------------------------------------------

create function public.create_amc_contract(
  p_product_id uuid, p_start date, p_term_months int, p_visits_per_year int, p_price_paise bigint, p_notes text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  prod public.products;
  ends date;
  total int;
  term_days int;
  v_contract uuid;
begin
  select * into prod from public.products where id = p_product_id;
  if not found or not private.can_bill(prod.business_id) then
    raise exception 'Appliance not found' using errcode = '42501';
  end if;
  ends := private.warranty_end(p_start, p_term_months);
  if exists (
    select 1 from public.amc_contracts c
    where c.business_id = prod.business_id and c.product_id = p_product_id and c.status = 'active'
      and c.start_date <= ends and c.end_date >= p_start
  ) then
    raise exception 'This appliance already has an active AMC for those dates';
  end if;
  insert into public.amc_contracts (business_id, customer_id, product_id, start_date, term_months, end_date, visits_per_year, price_paise, notes)
    values (prod.business_id, prod.customer_id, p_product_id, p_start, p_term_months, ends, p_visits_per_year, p_price_paise, nullif(btrim(p_notes), ''))
    returning id into v_contract;
  -- Visits are spaced evenly, each in the middle of its share of the term.
  total := p_visits_per_year * (p_term_months / 12);
  term_days := ends - p_start + 1;
  insert into public.amc_visits (business_id, contract_id, due_on)
    select prod.business_id, v_contract, p_start + ((2 * k + 1) * term_days) / (2 * total)
    from generate_series(0, total - 1) k;
  return v_contract;
end
$$;

create function public.create_amc_visit_job(p_visit_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v public.amc_visits;
  c public.amc_contracts;
  v_job uuid;
  n int;
  total int;
begin
  select * into v from public.amc_visits where id = p_visit_id for update;
  if not found or not private.can_bill(v.business_id) then
    raise exception 'Visit not found' using errcode = '42501';
  end if;
  select * into c from public.amc_contracts where id = v.contract_id;
  if c.status <> 'active' then raise exception 'This AMC has been cancelled'; end if;
  if v.job_id is not null then raise exception 'This visit already has a job'; end if;
  select count(*) filter (where x.due_on <= v.due_on), count(*) into n, total
    from public.amc_visits x where x.contract_id = c.id;
  insert into public.service_requests (business_id, customer_id, product_id, complaint, reference)
    values (c.business_id, c.customer_id, c.product_id, 'AMC maintenance visit ' || n || ' of ' || total, 'ignored')
    returning id into v_job;
  update public.amc_visits set job_id = v_job where id = v.id;
  return v_job;
end
$$;

create function public.mark_amc_paid(p_contract_id uuid, p_amount_paise bigint, p_method public.payment_method, p_paid_on date default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.amc_contracts;
begin
  select * into c from public.amc_contracts where id = p_contract_id for update;
  if not found or not private.can_bill(c.business_id) then
    raise exception 'AMC not found' using errcode = '42501';
  end if;
  if c.status <> 'active' then raise exception 'This AMC has been cancelled'; end if;
  if c.paid_on is not null then raise exception 'This AMC is already marked as paid'; end if;
  if p_amount_paise is null or p_amount_paise <= 0 or p_amount_paise > c.price_paise then
    raise exception 'The amount must be above zero and not more than the AMC price';
  end if;
  update public.amc_contracts
    set paid_on = coalesce(p_paid_on, (now() at time zone 'Asia/Kolkata')::date), paid_paise = p_amount_paise, paid_method = p_method
    where id = c.id;
end
$$;

create function public.cancel_amc(p_contract_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.amc_contracts;
begin
  select * into c from public.amc_contracts where id = p_contract_id for update;
  if not found or private.role_in(c.business_id) is distinct from 'owner' then
    raise exception 'Only the owner can cancel an AMC' using errcode = '42501';
  end if;
  if c.status <> 'active' then raise exception 'This AMC is already cancelled'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a short reason'; end if;
  update public.amc_contracts set status = 'cancelled', cancel_reason = btrim(p_reason) where id = c.id;
end
$$;

-- Reminders -----------------------------------------------------------------

-- Security invoker: row level security decides what each caller sees.
create function public.due_reminders(p_business_id uuid, p_today date default (now() at time zone 'Asia/Kolkata')::date)
returns table (kind text, subject_id uuid, period_key text, due_on date, customer text, subject text, amount_paise bigint, link_id uuid)
language sql stable set search_path = ''
as $$
  with all_due as (
    select 'invoice_overdue'::text k, i.id sid, 'overdue'::text pk, i.issued_on + 3 due, i.customer_name cust, i.number subj,
      i.total_paise - coalesce((select sum(p.amount_paise) from public.payments p where p.invoice_id = i.id and p.reversed_at is null), 0) amt,
      i.id lid
    from public.invoices i
    where i.business_id = p_business_id and i.status = 'issued' and i.issued_on + 3 <= p_today
    union all
    select 'warranty_expiring', pr.id, e.ends::text, e.ends, cu.name, pr.brand || ' ' || pr.model, null, pr.id
    from public.products pr
    join public.customers cu on cu.business_id = pr.business_id and cu.id = pr.customer_id
    cross join lateral (
      select private.warranty_end(pr.purchase_date, pr.warranty_months + pr.extended_warranty_months) ends
      where pr.purchase_date is not null and pr.warranty_months is not null and pr.warranty_months + pr.extended_warranty_months > 0
    ) e
    where pr.business_id = p_business_id and e.ends between p_today and p_today + 30
    union all
    select 'amc_expiring', c.id, c.end_date::text, c.end_date, cu.name, pr.brand || ' ' || pr.model, c.price_paise, c.id
    from public.amc_contracts c
    join public.customers cu on cu.business_id = c.business_id and cu.id = c.customer_id
    join public.products pr on pr.business_id = c.business_id and pr.id = c.product_id
    where c.business_id = p_business_id and c.status = 'active' and c.end_date between p_today and p_today + 30
      and not exists (
        select 1 from public.amc_contracts n
        where n.business_id = c.business_id and n.product_id = c.product_id and n.status = 'active'
          and n.id <> c.id and n.start_date <= c.end_date + 1 and n.end_date > c.end_date
      )
    union all
    select 'amc_visit_due', v.id, v.due_on::text, v.due_on, cu.name, pr.brand || ' ' || pr.model, null, c.id
    from public.amc_visits v
    join public.amc_contracts c on c.business_id = v.business_id and c.id = v.contract_id
    join public.customers cu on cu.business_id = c.business_id and cu.id = c.customer_id
    join public.products pr on pr.business_id = c.business_id and pr.id = c.product_id
    where v.business_id = p_business_id and v.job_id is null and c.status = 'active'
      and c.end_date >= p_today and v.due_on <= p_today + 30
  )
  select d.k, d.sid, d.pk, d.due, d.cust, d.subj, d.amt, d.lid
  from all_due d
  where not exists (
    select 1 from public.reminder_acks a
    where a.business_id = p_business_id and a.kind = d.k and a.subject_id = d.sid and a.period_key = d.pk
  )
  order by d.due, d.k, d.sid
$$;

create function public.dismiss_reminder(p_business_id uuid, p_kind text, p_subject_id uuid, p_period_key text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.can_bill(p_business_id) then
    raise exception 'You cannot do that' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.due_reminders(p_business_id) r
    where r.kind = p_kind and r.subject_id = p_subject_id and r.period_key = p_period_key
  ) then
    raise exception 'That reminder is no longer due';
  end if;
  insert into public.reminder_acks (business_id, kind, subject_id, period_key)
    values (p_business_id, p_kind, p_subject_id, p_period_key)
    on conflict do nothing;
end
$$;

revoke all on function public.create_claim(uuid, uuid, text, text), public.set_claim_status(uuid, public.claim_status, text, text),
  public.create_amc_contract(uuid, date, int, int, bigint, text), public.create_amc_visit_job(uuid),
  public.mark_amc_paid(uuid, bigint, public.payment_method, date), public.cancel_amc(uuid, text),
  public.due_reminders(uuid, date), public.dismiss_reminder(uuid, text, uuid, text) from public, anon;
grant execute on function public.create_claim(uuid, uuid, text, text), public.set_claim_status(uuid, public.claim_status, text, text),
  public.create_amc_contract(uuid, date, int, int, bigint, text), public.create_amc_visit_job(uuid),
  public.mark_amc_paid(uuid, bigint, public.payment_method, date), public.cancel_amc(uuid, text),
  public.due_reminders(uuid, date), public.dismiss_reminder(uuid, text, uuid, text) to authenticated;
revoke all on function private.warranty_end(date, int) from public;
grant execute on function private.warranty_end(date, int) to authenticated;
