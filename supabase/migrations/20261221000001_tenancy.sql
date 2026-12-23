-- Tenancy, membership and role foundation.
-- Every business-owned row carries business_id; access is enforced by RLS.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type public.member_role as enum ('owner', 'manager', 'technician', 'viewer');

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  gstin text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  phone text check (phone ~ '^\+91[6-9][0-9]{9}$'),
  created_at timestamptz not null default now()
);

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  address text,
  city text,
  pincode text check (pincode ~ '^[1-9][0-9]{5}$'),
  created_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, name)
);

create table public.memberships (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  branch_id uuid,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (business_id, user_id),
  foreign key (business_id, branch_id) references public.branches (business_id, id)
);
create index memberships_user_idx on public.memberships (user_id);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  actor_id uuid,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  entity text not null,
  entity_id text not null,
  changed_fields text[],
  created_at timestamptz not null default now()
);
create index audit_logs_business_idx on public.audit_logs (business_id, created_at desc);

-- security definer: reads memberships without recursing through its RLS policy.
create function private.role_in(p_business_id uuid)
returns public.member_role
language sql stable security definer set search_path = ''
as $$
  select m.role from public.memberships m
  where m.business_id = p_business_id and m.user_id = (select auth.uid()) and m.active
$$;

-- Field names only, never values, so the log does not become a second copy of personal data.
create function private.audit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  new_row jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  old_row jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  cur jsonb := coalesce(new_row, old_row);
  biz uuid := coalesce(cur ->> 'business_id', cur ->> 'id')::uuid;
begin
  -- Skip rows removed by a cascading business deletion.
  if not exists (select 1 from public.businesses b where b.id = biz) then
    return null;
  end if;
  insert into public.audit_logs (business_id, actor_id, action, entity, entity_id, changed_fields)
  values (
    biz, (select auth.uid()), tg_op, tg_table_name,
    coalesce(cur ->> 'id', cur ->> 'user_id'),
    case when tg_op = 'UPDATE' then array(
      select key from jsonb_each(new_row) where value is distinct from old_row -> key order by key
    ) end
  );
  return null;
end
$$;

create function private.lock_business_id()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.business_id is distinct from old.business_id then
    raise exception 'business_id cannot be changed';
  end if;
  return new;
end
$$;

create function private.keep_an_owner()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'owner' and old.active
     and (tg_op = 'DELETE' or new.role <> 'owner' or not new.active) then
    -- Serialise concurrent owner changes for one business.
    perform 1 from public.businesses b where b.id = old.business_id for update;
    if found and not exists (
      select 1 from public.memberships m
      where m.business_id = old.business_id and m.user_id <> old.user_id
        and m.role = 'owner' and m.active
    ) then
      raise exception 'A business must keep at least one active owner';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;

create trigger memberships_keep_owner before update or delete on public.memberships
  for each row execute function private.keep_an_owner();
create trigger memberships_lock_business before update on public.memberships
  for each row execute function private.lock_business_id();
create trigger branches_lock_business before update on public.branches
  for each row execute function private.lock_business_id();
create trigger businesses_audit after insert or update on public.businesses
  for each row execute function private.audit();
create trigger branches_audit after insert or update or delete on public.branches
  for each row execute function private.audit();
create trigger memberships_audit after insert or update or delete on public.memberships
  for each row execute function private.audit();

alter table public.businesses enable row level security;
alter table public.branches enable row level security;
alter table public.memberships enable row level security;
alter table public.audit_logs enable row level security;

create policy businesses_select on public.businesses for select to authenticated
  using (private.role_in(id) is not null);
create policy businesses_update on public.businesses for update to authenticated
  using (private.role_in(id) = 'owner') with check (private.role_in(id) = 'owner');

create policy branches_select on public.branches for select to authenticated
  using (
    private.role_in(business_id) in ('owner', 'manager', 'viewer')
    or exists (
      select 1 from public.memberships m
      where m.business_id = branches.business_id and m.branch_id = branches.id
        and m.user_id = (select auth.uid()) and m.active
    )
  );
create policy branches_insert on public.branches for insert to authenticated
  with check (private.role_in(business_id) = 'owner');
create policy branches_update on public.branches for update to authenticated
  using (private.role_in(business_id) = 'owner') with check (private.role_in(business_id) = 'owner');
create policy branches_delete on public.branches for delete to authenticated
  using (private.role_in(business_id) = 'owner');

create policy memberships_select on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.role_in(business_id) in ('owner', 'manager', 'viewer'));
create policy memberships_insert on public.memberships for insert to authenticated
  with check (private.role_in(business_id) = 'owner');
create policy memberships_update on public.memberships for update to authenticated
  using (private.role_in(business_id) = 'owner') with check (private.role_in(business_id) = 'owner');
create policy memberships_delete on public.memberships for delete to authenticated
  using (private.role_in(business_id) = 'owner');

create policy audit_logs_select on public.audit_logs for select to authenticated
  using (private.role_in(business_id) = 'owner');

-- Supabase grants broad defaults on public tables; reset and grant only what is needed.
revoke all on public.businesses, public.branches, public.memberships, public.audit_logs from anon, authenticated;
grant select, update (name, gstin, phone) on public.businesses to authenticated;
grant select, insert, update, delete on public.branches, public.memberships to authenticated;
grant select on public.audit_logs to authenticated;
revoke all on all functions in schema private from public;
grant execute on function private.role_in(uuid) to authenticated;

-- The only way to create a business: makes the business, first branch and owner atomically.
create function public.create_business(
  p_business_name text,
  p_owner_name text,
  p_branch_name text,
  p_city text default null,
  p_pincode text default null,
  p_phone text default null,
  p_gstin text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  biz uuid;
  br uuid;
begin
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  if exists (select 1 from public.memberships m where m.user_id = uid) then
    raise exception 'This account already belongs to a business';
  end if;
  insert into public.businesses (name, phone, gstin)
    values (btrim(p_business_name), nullif(p_phone, ''), nullif(p_gstin, ''))
    returning id into biz;
  insert into public.branches (business_id, name, city, pincode)
    values (biz, btrim(p_branch_name), nullif(btrim(p_city), ''), nullif(p_pincode, ''))
    returning id into br;
  insert into public.memberships (business_id, user_id, role, branch_id, display_name)
    values (biz, uid, 'owner', br, btrim(p_owner_name));
  return biz;
end
$$;
revoke all on function public.create_business(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.create_business(text, text, text, text, text, text, text) to authenticated;
