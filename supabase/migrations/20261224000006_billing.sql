-- Estimates, GST invoices and payments. Money is integer paise. Issued invoices are immutable.

alter table public.businesses
  add column address text check (char_length(address) <= 300),
  add column upi_id text check (upi_id ~ '^[a-zA-Z0-9.\-_]{2,64}@[a-zA-Z0-9]{2,64}$');
grant update (address, upi_id) on public.businesses to authenticated;

create type public.estimate_status as enum ('draft', 'offered', 'accepted', 'declined');
create type public.repair_route as enum ('authorised', 'independent');
create type public.invoice_status as enum ('draft', 'issued', 'void');
create type public.payment_method as enum ('cash', 'upi', 'card', 'bank_transfer', 'other');

-- Estimates ---------------------------------------------------------------

create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  job_id uuid not null,
  status public.estimate_status not null default 'draft',
  chosen_route public.repair_route,
  decision_note text check (char_length(decision_note) <= 500),
  disclosure_acknowledged boolean not null default false,
  decided_by uuid,
  decided_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, job_id) references public.service_requests (business_id, id)
);
create unique index estimates_one_active on public.estimates (business_id, job_id) where status in ('draft', 'offered');

create table public.estimate_lines (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  estimate_id uuid not null,
  route public.repair_route not null,
  kind text not null check (kind in ('labour', 'part', 'travel', 'other')),
  description text not null check (char_length(btrim(description)) between 1 and 200),
  quantity int not null check (quantity between 1 and 999),
  unit_price_paise bigint not null check (unit_price_paise between 0 and 100000000),
  gst_rate_percent smallint not null check (gst_rate_percent in (0, 5, 18, 40)),
  created_at timestamptz not null default now(),
  foreign key (business_id, estimate_id) references public.estimates (business_id, id) on delete cascade
);
create index estimate_lines_estimate_idx on public.estimate_lines (business_id, estimate_id);

create function private.check_estimate_job()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.service_requests s
    where s.business_id = new.business_id and s.id = new.job_id
      and s.status in ('requested', 'scheduled', 'en_route', 'arrived', 'in_progress')
  ) then
    raise exception 'Estimates can only be made for open jobs';
  end if;
  return new;
end
$$;
create trigger estimates_job before insert on public.estimates
  for each row execute function private.check_estimate_job();

create function private.freeze_estimate_lines()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare st public.estimate_status;
begin
  select e.status into st from public.estimates e
    where e.id = coalesce(new.estimate_id, old.estimate_id);
  if st is not null and st <> 'draft' then
    raise exception 'An estimate that has been offered cannot be changed';
  end if;
  return coalesce(new, old);
end
$$;
create trigger estimate_lines_freeze before insert or update or delete on public.estimate_lines
  for each row execute function private.freeze_estimate_lines();

-- Invoices ----------------------------------------------------------------

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  job_id uuid not null,
  status public.invoice_status not null default 'draft',
  number text,
  issued_on date,
  customer_name text not null,
  customer_phone text not null,
  customer_address text,
  business_name text not null,
  business_gstin text,
  business_address text,
  subtotal_paise bigint,
  tax_paise bigint,
  total_paise bigint,
  void_reason text,
  voided_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, number),
  foreign key (business_id, job_id) references public.service_requests (business_id, id)
);
create unique index invoices_one_live_per_job on public.invoices (business_id, job_id) where status <> 'void';

create table public.invoice_counters (
  business_id uuid not null references public.businesses (id) on delete cascade,
  fy text not null,
  last_number int not null,
  primary key (business_id, fy)
);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  invoice_id uuid not null,
  position int not null default 0,
  description text not null check (char_length(btrim(description)) between 1 and 200),
  quantity int not null check (quantity between 1 and 999),
  unit_price_paise bigint not null check (unit_price_paise between 0 and 100000000),
  gst_rate_percent smallint not null check (gst_rate_percent in (0, 5, 18, 40)),
  -- Tax is rounded half up to the paisa, per line.
  taxable_paise bigint generated always as (quantity * unit_price_paise) stored,
  tax_paise bigint generated always as ((quantity * unit_price_paise * gst_rate_percent + 50) / 100) stored,
  created_at timestamptz not null default now(),
  foreign key (business_id, invoice_id) references public.invoices (business_id, id) on delete cascade
);
create index invoice_lines_invoice_idx on public.invoice_lines (business_id, invoice_id);

create function private.freeze_invoice_lines()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare st public.invoice_status;
begin
  select i.status into st from public.invoices i where i.id = coalesce(new.invoice_id, old.invoice_id);
  if st is not null and st <> 'draft' then
    raise exception 'An issued invoice cannot be changed';
  end if;
  return coalesce(new, old);
end
$$;
create trigger invoice_lines_freeze before insert or update or delete on public.invoice_lines
  for each row execute function private.freeze_invoice_lines();

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  invoice_id uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  method public.payment_method not null,
  reference text check (char_length(reference) <= 100),
  recorded_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid,
  reversal_reason text,
  foreign key (business_id, invoice_id) references public.invoices (business_id, id)
);
create index payments_invoice_idx on public.payments (business_id, invoice_id);

-- Audit, tenant lock, RLS --------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['estimates', 'estimate_lines', 'invoices', 'invoice_lines', 'payments'] loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit()', t || '_audit', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.role_in(business_id) in (''owner'', ''manager'', ''viewer''))', t || '_select', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['estimates', 'invoices'] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.lock_business_id()', t || '_lock_business', t);
  end loop;
end
$$;
alter table public.invoice_counters enable row level security;
revoke all on public.invoice_counters from anon, authenticated;

create policy estimates_insert on public.estimates for insert to authenticated
  with check (private.role_in(business_id) in ('owner', 'manager'));
create policy estimates_delete on public.estimates for delete to authenticated
  using (status = 'draft' and private.role_in(business_id) in ('owner', 'manager'));
grant insert (business_id, job_id) on public.estimates to authenticated;
grant delete on public.estimates to authenticated;

create policy estimate_lines_insert on public.estimate_lines for insert to authenticated
  with check (private.role_in(business_id) in ('owner', 'manager'));
create policy estimate_lines_delete on public.estimate_lines for delete to authenticated
  using (private.role_in(business_id) in ('owner', 'manager'));
grant insert (business_id, estimate_id, route, kind, description, quantity, unit_price_paise, gst_rate_percent) on public.estimate_lines to authenticated;
grant delete on public.estimate_lines to authenticated;

create policy invoices_delete on public.invoices for delete to authenticated
  using (status = 'draft' and private.role_in(business_id) in ('owner', 'manager'));
grant delete on public.invoices to authenticated;

create policy invoice_lines_insert on public.invoice_lines for insert to authenticated
  with check (private.role_in(business_id) in ('owner', 'manager'));
create policy invoice_lines_delete on public.invoice_lines for delete to authenticated
  using (private.role_in(business_id) in ('owner', 'manager'));
grant insert (business_id, invoice_id, position, description, quantity, unit_price_paise, gst_rate_percent) on public.invoice_lines to authenticated;
grant delete on public.invoice_lines to authenticated;

-- Job rules ---------------------------------------------------------------

create or replace function private.check_job_transition()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.reference is distinct from old.reference then
    raise exception 'A job reference cannot be changed';
  end if;
  if new.status is distinct from old.status then
    if not (
      (old.status = 'requested' and new.status in ('scheduled', 'cancelled')) or
      (old.status = 'scheduled' and new.status in ('requested', 'en_route', 'cancelled')) or
      (old.status = 'en_route' and new.status in ('scheduled', 'arrived', 'cancelled')) or
      (old.status = 'arrived' and new.status in ('in_progress', 'cancelled')) or
      (old.status = 'in_progress' and new.status in ('completed', 'cancelled')) or
      (old.status = 'completed' and new.status = 'invoiced') or
      (old.status = 'invoiced' and new.status in ('paid', 'completed')) or
      (old.status = 'paid' and new.status = 'invoiced')
    ) then
      raise exception 'Invalid job status change from % to %', old.status, new.status;
    end if;
    if new.status = 'scheduled' and (new.assigned_to is null or new.scheduled_at is null) then
      raise exception 'A scheduled job needs a technician and a time';
    end if;
    if new.status in ('en_route', 'arrived', 'in_progress', 'completed') and new.assigned_to is null then
      raise exception 'A job needs a technician before work starts';
    end if;
  end if;
  return new;
end
$$;

create or replace function public.set_job_status(p_job_id uuid, p_status public.job_status, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  job public.service_requests;
  r public.member_role;
begin
  select * into job from public.service_requests where id = p_job_id for update;
  r := case when job.id is null then null else private.role_in(job.business_id) end;
  if r is null then
    raise exception 'Job not found' using errcode = '42501';
  end if;
  if p_status in ('invoiced', 'paid') or job.status in ('invoiced', 'paid') then
    raise exception 'Invoicing and payment are recorded on the invoice, not here';
  end if;
  if not (
    r in ('owner', 'manager')
    or (r = 'technician' and job.assigned_to = (select auth.uid())
        and p_status in ('en_route', 'arrived', 'in_progress', 'completed'))
  ) then
    raise exception 'Your role cannot make this change' using errcode = '42501';
  end if;
  perform set_config('kaamsetu.note', coalesce(left(btrim(p_note), 500), ''), true);
  update public.service_requests set status = p_status where id = p_job_id;
end
$$;

-- Workflow functions --------------------------------------------------------

create function private.can_bill(p_business_id uuid)
returns boolean language sql stable set search_path = ''
as $$ select coalesce(private.role_in(p_business_id) in ('owner', 'manager'), false) $$;

create function public.offer_estimate(p_estimate_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare est public.estimates;
begin
  select * into est from public.estimates where id = p_estimate_id for update;
  if est.id is null or not private.can_bill(est.business_id) then
    raise exception 'Estimate not found' using errcode = '42501';
  end if;
  if est.status <> 'draft' then
    raise exception 'Only a draft estimate can be offered';
  end if;
  if not exists (select 1 from public.estimate_lines l where l.estimate_id = est.id) then
    raise exception 'Add at least one line before offering the estimate';
  end if;
  update public.estimates set status = 'offered' where id = est.id;
end
$$;

create function public.decide_estimate(
  p_estimate_id uuid, p_decision text, p_route public.repair_route, p_note text, p_ack boolean
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  est public.estimates;
  note text := left(btrim(coalesce(p_note, '')), 500);
begin
  select * into est from public.estimates where id = p_estimate_id for update;
  if est.id is null or not private.can_bill(est.business_id) then
    raise exception 'Estimate not found' using errcode = '42501';
  end if;
  if est.status <> 'offered' then
    raise exception 'Only an offered estimate can be decided';
  end if;
  if p_decision = 'declined' then
    update public.estimates set status = 'declined', decision_note = nullif(note, ''),
      decided_by = (select auth.uid()), decided_at = now() where id = est.id;
  elsif p_decision = 'accepted' then
    if p_route is null or not exists (select 1 from public.estimate_lines l where l.estimate_id = est.id and l.route = p_route) then
      raise exception 'Choose an option that has lines';
    end if;
    if char_length(note) < 3 then
      raise exception 'Record how the customer agreed';
    end if;
    if p_ack is not true then
      raise exception 'Confirm the customer was shown the warranty disclosure for this option';
    end if;
    update public.estimates set status = 'accepted', chosen_route = p_route, decision_note = note,
      disclosure_acknowledged = true, decided_by = (select auth.uid()), decided_at = now() where id = est.id;
  else
    raise exception 'Unknown decision';
  end if;
end
$$;

create function private.fy_code(d date)
returns text language sql immutable set search_path = ''
as $$
  select case when extract(month from d) >= 4
    then lpad((extract(year from d)::int % 100)::text, 2, '0') || lpad(((extract(year from d)::int + 1) % 100)::text, 2, '0')
    else lpad(((extract(year from d)::int - 1) % 100)::text, 2, '0') || lpad((extract(year from d)::int % 100)::text, 2, '0')
  end
$$;

create function public.create_invoice_from_job(p_job_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  job public.service_requests;
  biz public.businesses;
  cust public.customers;
  est public.estimates;
  inv uuid;
begin
  select * into job from public.service_requests where id = p_job_id for update;
  if job.id is null or not private.can_bill(job.business_id) then
    raise exception 'Job not found' using errcode = '42501';
  end if;
  if job.status <> 'completed' then
    raise exception 'Only a completed job can be invoiced';
  end if;
  if exists (select 1 from public.invoices i where i.business_id = job.business_id and i.job_id = job.id and i.status <> 'void') then
    raise exception 'This job already has an invoice';
  end if;
  select * into biz from public.businesses where id = job.business_id;
  select * into cust from public.customers where business_id = job.business_id and id = job.customer_id;
  insert into public.invoices (business_id, job_id, customer_name, customer_phone, customer_address, business_name, business_gstin, business_address)
    values (job.business_id, job.id, cust.name, cust.phone,
            nullif(btrim(concat_ws(' ', cust.address, cust.pincode)), ''), biz.name, biz.gstin, biz.address)
    returning id into inv;
  select * into est from public.estimates e
    where e.business_id = job.business_id and e.job_id = job.id and e.status = 'accepted'
    order by e.decided_at desc limit 1;
  if est.id is not null then
    insert into public.invoice_lines (business_id, invoice_id, position, description, quantity, unit_price_paise, gst_rate_percent)
      select job.business_id, inv, (row_number() over (order by l.id))::int, l.description, l.quantity, l.unit_price_paise,
             case when biz.gstin is null then 0 else l.gst_rate_percent end
      from public.estimate_lines l where l.estimate_id = est.id and l.route = est.chosen_route;
  end if;
  return inv;
end
$$;

create function public.issue_invoice(p_invoice_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  inv public.invoices;
  biz public.businesses;
  job_status public.job_status;
  n int;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  sub bigint;
  tax bigint;
  num text;
begin
  select * into inv from public.invoices where id = p_invoice_id for update;
  if inv.id is null or not private.can_bill(inv.business_id) then
    raise exception 'Invoice not found' using errcode = '42501';
  end if;
  if inv.status <> 'draft' then
    raise exception 'Only a draft invoice can be issued';
  end if;
  select coalesce(sum(taxable_paise), 0), coalesce(sum(tax_paise), 0) into sub, tax
    from public.invoice_lines where invoice_id = inv.id;
  if not exists (select 1 from public.invoice_lines where invoice_id = inv.id) then
    raise exception 'Add at least one line before issuing the invoice';
  end if;
  select * into biz from public.businesses where id = inv.business_id;
  if biz.address is null or btrim(biz.address) = '' then
    raise exception 'Add your business address in Settings before issuing an invoice';
  end if;
  if biz.gstin is null and tax > 0 then
    raise exception 'A business without a GSTIN cannot charge GST';
  end if;
  select s.status into job_status from public.service_requests s where s.id = inv.job_id for update;
  if job_status <> 'completed' then
    raise exception 'The job is no longer completed';
  end if;
  insert into public.invoice_counters as c (business_id, fy, last_number)
    values (inv.business_id, private.fy_code(today), 1)
    on conflict (business_id, fy) do update set last_number = c.last_number + 1
    returning last_number into n;
  num := 'INV/' || private.fy_code(today) || '/' || lpad(n::text, 5, '0');
  update public.invoices set status = 'issued', number = num, issued_on = today,
    subtotal_paise = sub, tax_paise = tax, total_paise = sub + tax,
    business_name = biz.name, business_gstin = biz.gstin, business_address = biz.address
    where id = inv.id;
  update public.service_requests set status = 'invoiced' where id = inv.job_id;
  if sub + tax = 0 then
    update public.service_requests set status = 'paid' where id = inv.job_id;
  end if;
  return num;
end
$$;

create function private.paid_paise(p_invoice_id uuid)
returns bigint language sql stable security definer set search_path = ''
as $$ select coalesce(sum(amount_paise), 0)::bigint from public.payments where invoice_id = p_invoice_id and reversed_at is null $$;

create function public.record_payment(p_invoice_id uuid, p_amount_paise bigint, p_method public.payment_method, p_reference text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  inv public.invoices;
  balance bigint;
  pay uuid;
begin
  select * into inv from public.invoices where id = p_invoice_id for update;
  if inv.id is null or not private.can_bill(inv.business_id) then
    raise exception 'Invoice not found' using errcode = '42501';
  end if;
  if inv.status <> 'issued' then
    raise exception 'Payments can only be recorded on an issued invoice';
  end if;
  if p_amount_paise is null or p_amount_paise <= 0 then
    raise exception 'Enter an amount above zero';
  end if;
  balance := inv.total_paise - private.paid_paise(inv.id);
  if p_amount_paise > balance then
    raise exception 'The payment is more than the balance due';
  end if;
  insert into public.payments (business_id, invoice_id, amount_paise, method, reference)
    values (inv.business_id, inv.id, p_amount_paise, p_method, nullif(btrim(p_reference), ''))
    returning id into pay;
  if p_amount_paise = balance then
    update public.service_requests set status = 'paid' where id = inv.job_id;
  end if;
  return pay;
end
$$;

create function public.reverse_payment(p_payment_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  pay public.payments;
  inv public.invoices;
begin
  select * into pay from public.payments where id = p_payment_id for update;
  if pay.id is null or private.role_in(pay.business_id) is distinct from 'owner' then
    raise exception 'Payment not found' using errcode = '42501';
  end if;
  select * into inv from public.invoices where id = pay.invoice_id for update;
  if pay.reversed_at is not null or inv.status <> 'issued' then
    raise exception 'This payment cannot be reversed';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason for the reversal';
  end if;
  update public.payments set reversed_at = now(), reversed_by = (select auth.uid()), reversal_reason = left(btrim(p_reason), 300)
    where id = pay.id;
  update public.service_requests set status = 'invoiced' where id = inv.job_id and status = 'paid';
end
$$;

create function public.void_invoice(p_invoice_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice_id for update;
  if inv.id is null or private.role_in(inv.business_id) is distinct from 'owner' then
    raise exception 'Invoice not found' using errcode = '42501';
  end if;
  if inv.status <> 'issued' then
    raise exception 'Only an issued invoice can be cancelled';
  end if;
  if private.paid_paise(inv.id) > 0 then
    raise exception 'Reverse the payments before cancelling the invoice';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason for cancelling';
  end if;
  update public.invoices set status = 'void', void_reason = left(btrim(p_reason), 300), voided_at = now() where id = inv.id;
  update public.service_requests set status = 'invoiced' where id = inv.job_id and status = 'paid';
  update public.service_requests set status = 'completed' where id = inv.job_id and status = 'invoiced';
end
$$;

revoke all on function public.offer_estimate(uuid), public.decide_estimate(uuid, text, public.repair_route, text, boolean),
  public.create_invoice_from_job(uuid), public.issue_invoice(uuid),
  public.record_payment(uuid, bigint, public.payment_method, text), public.reverse_payment(uuid, text),
  public.void_invoice(uuid, text) from public, anon;
grant execute on function public.offer_estimate(uuid), public.decide_estimate(uuid, text, public.repair_route, text, boolean),
  public.create_invoice_from_job(uuid), public.issue_invoice(uuid),
  public.record_payment(uuid, bigint, public.payment_method, text), public.reverse_payment(uuid, text),
  public.void_invoice(uuid, text) to authenticated;
revoke all on function private.check_estimate_job(), private.freeze_estimate_lines(), private.freeze_invoice_lines(),
  private.can_bill(uuid), private.fy_code(date), private.paid_paise(uuid) from public;
grant execute on function private.can_bill(uuid) to authenticated;
