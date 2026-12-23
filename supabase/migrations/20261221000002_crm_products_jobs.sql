-- Core operational records. Composite foreign keys make cross-business references impossible.

create type public.job_status as enum (
  'requested', 'scheduled', 'en_route', 'arrived', 'in_progress',
  'completed', 'invoiced', 'paid', 'cancelled'
);
create type public.warranty_type as enum ('manufacturer', 'extended', 'service_contract', 'none');

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  branch_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  phone text not null check (phone ~ '^\+91[6-9][0-9]{9}$'),
  email text,
  address text,
  pincode text check (pincode ~ '^[1-9][0-9]{5}$'),
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, branch_id) references public.branches (business_id, id)
);
create index customers_phone_idx on public.customers (business_id, phone);

-- Append-only consent history; the latest row per channel and purpose is the current state.
create table public.consent_events (
  id bigint generated always as identity primary key,
  business_id uuid not null,
  customer_id uuid not null,
  channel text not null check (channel in ('whatsapp', 'sms', 'email')),
  purpose text not null check (purpose in ('service', 'marketing')),
  granted boolean not null,
  source text not null check (char_length(source) between 2 and 200),
  recorded_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (business_id, customer_id) references public.customers (business_id, id) on delete cascade
);
create index consent_events_customer_idx on public.consent_events (business_id, customer_id);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid not null,
  brand text not null,
  model text not null,
  serial_number text check (serial_number = upper(btrim(serial_number)) and serial_number <> ''),
  invoice_number text,
  purchase_date date,
  warranty_type public.warranty_type not null default 'manufacturer',
  warranty_months int check (warranty_months between 0 and 240),
  extended_warranty_months int not null default 0 check (extended_warranty_months between 0 and 240),
  created_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, customer_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id)
);
-- Serial numbers are only unique per brand.
create unique index products_serial_idx on public.products (business_id, lower(brand), serial_number);

create table public.job_counters (
  business_id uuid not null references public.businesses (id) on delete cascade,
  day date not null,
  last_number int not null,
  primary key (business_id, day)
);

create table public.service_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  branch_id uuid,
  reference text not null,
  customer_id uuid not null,
  product_id uuid,
  assigned_to uuid,
  complaint text not null check (char_length(btrim(complaint)) between 3 and 2000),
  status public.job_status not null default 'requested',
  preferred_at timestamptz,
  scheduled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, reference),
  foreign key (business_id, branch_id) references public.branches (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id),
  -- A job's product must belong to the job's customer.
  foreign key (business_id, customer_id, product_id) references public.products (business_id, customer_id, id),
  foreign key (business_id, assigned_to) references public.memberships (business_id, user_id)
);
create index service_requests_status_idx on public.service_requests (business_id, status);
create index service_requests_assignee_idx on public.service_requests (business_id, assigned_to);

-- KS-YYYYMMDD-NNN, numbered per business per Indian calendar day.
create function private.set_job_reference()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
  n int;
begin
  insert into public.job_counters as c (business_id, day, last_number)
    values (new.business_id, today, 1)
    on conflict (business_id, day) do update set last_number = c.last_number + 1
    returning last_number into n;
  new.reference := 'KS-' || to_char(today, 'YYYYMMDD') || '-' || lpad(n::text, greatest(3, length(n::text)), '0');
  new.status := 'requested';
  return new;
end
$$;

create function private.check_job_transition()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.reference is distinct from old.reference then
    raise exception 'A job reference cannot be changed';
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'requested' and new.status in ('scheduled', 'cancelled')) or
    (old.status = 'scheduled' and new.status in ('requested', 'en_route', 'cancelled')) or
    (old.status = 'en_route' and new.status in ('scheduled', 'arrived', 'cancelled')) or
    (old.status = 'arrived' and new.status in ('in_progress', 'cancelled')) or
    (old.status = 'in_progress' and new.status in ('completed', 'cancelled')) or
    (old.status = 'completed' and new.status = 'invoiced') or
    (old.status = 'invoiced' and new.status = 'paid')
  ) then
    raise exception 'Invalid job status change from % to %', old.status, new.status;
  end if;
  return new;
end
$$;

create trigger service_requests_reference before insert on public.service_requests
  for each row execute function private.set_job_reference();
create trigger service_requests_transition before update on public.service_requests
  for each row execute function private.check_job_transition();

do $$
declare t text;
begin
  foreach t in array array['customers', 'products', 'service_requests'] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.lock_business_id()', t || '_lock_business', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit()', t || '_audit', t);
  end loop;
end
$$;

alter table public.customers enable row level security;
alter table public.consent_events enable row level security;
alter table public.products enable row level security;
alter table public.job_counters enable row level security;
alter table public.service_requests enable row level security;

-- Technicians see only jobs assigned to them, and only the customers and products on those jobs.
create policy service_requests_select on public.service_requests for select to authenticated
  using (
    private.role_in(business_id) in ('owner', 'manager', 'viewer')
    or (private.role_in(business_id) = 'technician' and assigned_to = (select auth.uid()))
  );
create policy customers_select on public.customers for select to authenticated
  using (
    private.role_in(business_id) in ('owner', 'manager', 'viewer')
    or exists (select 1 from public.service_requests s where s.business_id = customers.business_id and s.customer_id = customers.id)
  );
create policy products_select on public.products for select to authenticated
  using (
    private.role_in(business_id) in ('owner', 'manager', 'viewer')
    or exists (select 1 from public.service_requests s where s.business_id = products.business_id and s.product_id = products.id)
  );
create policy consent_select on public.consent_events for select to authenticated
  using (private.role_in(business_id) in ('owner', 'manager', 'viewer'));
create policy consent_insert on public.consent_events for insert to authenticated
  with check (private.role_in(business_id) in ('owner', 'manager') and recorded_by = (select auth.uid()));

do $$
declare t text;
begin
  foreach t in array array['customers', 'products', 'service_requests'] loop
    execute format('create policy %I on public.%I for insert to authenticated with check (private.role_in(business_id) in (''owner'', ''manager''))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.role_in(business_id) in (''owner'', ''manager'')) with check (private.role_in(business_id) in (''owner'', ''manager''))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (private.role_in(business_id) = ''owner'')', t || '_delete', t);
  end loop;
end
$$;

revoke all on public.customers, public.consent_events, public.products, public.job_counters, public.service_requests from anon, authenticated;
grant select, insert, update, delete on public.customers, public.products, public.service_requests to authenticated;
grant select, insert on public.consent_events to authenticated;
revoke all on function private.set_job_reference(), private.check_job_transition() from public;
