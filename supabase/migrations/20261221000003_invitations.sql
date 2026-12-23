-- Staff join by accepting an invitation; owners can no longer attach accounts directly.

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  role public.member_role not null check (role <> 'owner'),
  branch_id uuid,
  token_hash text not null unique,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (business_id, branch_id) references public.branches (business_id, id)
);
create unique index invitations_one_open on public.invitations (business_id, email)
  where accepted_at is null and revoked_at is null;

create trigger invitations_audit after insert or update or delete on public.invitations
  for each row execute function private.audit();

alter table public.invitations enable row level security;
create policy invitations_select on public.invitations for select to authenticated
  using (private.role_in(business_id) = 'owner');
revoke all on public.invitations from anon, authenticated;
-- token_hash is deliberately not readable.
grant select (id, business_id, email, display_name, role, branch_id, expires_at, accepted_at, revoked_at, created_at)
  on public.invitations to authenticated;

drop policy memberships_insert on public.memberships;
drop policy memberships_delete on public.memberships;
revoke insert, update, delete on public.memberships from authenticated;
grant update (role, branch_id, display_name, active) on public.memberships to authenticated;

create function private.token_hash(p_token text)
returns text language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(p_token, 'UTF8')), 'hex') $$;
revoke all on function private.token_hash(text) from public;

-- Returns the secret token once; only its hash is stored. Re-inviting replaces the open invitation.
create function public.create_invitation(
  p_business_id uuid, p_email text, p_display_name text,
  p_role public.member_role, p_branch_id uuid default null
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  address text := lower(btrim(p_email));
begin
  if private.role_in(p_business_id) is distinct from 'owner' then
    raise exception 'Only an owner can invite staff' using errcode = '42501';
  end if;
  update public.invitations set revoked_at = now()
    where business_id = p_business_id and email = address and accepted_at is null and revoked_at is null;
  insert into public.invitations (business_id, email, display_name, role, branch_id, token_hash)
    values (p_business_id, address, btrim(p_display_name), p_role, p_branch_id, private.token_hash(token));
  return token;
end
$$;

create function public.revoke_invitation(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.invitations set revoked_at = now()
    where id = p_id and accepted_at is null and revoked_at is null and private.role_in(business_id) = 'owner';
  if not found then
    raise exception 'Invitation not found' using errcode = '42501';
  end if;
end
$$;

-- Needs both the secret link and a confirmed account with the invited email.
create function public.accept_invitation(p_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  address text;
  invite public.invitations;
begin
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select lower(u.email) into address from auth.users u where u.id = uid and u.email_confirmed_at is not null;
  select * into invite from public.invitations i
    where i.token_hash = private.token_hash(p_token) for update;
  if invite.id is null or invite.accepted_at is not null or invite.revoked_at is not null
     or invite.expires_at <= now() or invite.email is distinct from address then
    raise exception 'This invitation is not valid for this account';
  end if;
  if exists (select 1 from public.memberships m where m.user_id = uid and m.active) then
    raise exception 'This account already belongs to a business';
  end if;
  insert into public.memberships (business_id, user_id, role, branch_id, display_name)
    values (invite.business_id, uid, invite.role, invite.branch_id, invite.display_name)
    on conflict (business_id, user_id) do update
      set role = excluded.role, branch_id = excluded.branch_id, display_name = excluded.display_name, active = true;
  update public.invitations set accepted_at = now() where id = invite.id;
  return invite.business_id;
end
$$;

revoke all on function public.create_invitation(uuid, text, text, public.member_role, uuid),
  public.revoke_invitation(uuid), public.accept_invitation(text) from public, anon;
grant execute on function public.create_invitation(uuid, text, text, public.member_role, uuid),
  public.revoke_invitation(uuid), public.accept_invitation(text) to authenticated;

-- A person removed from one business may set up their own.
create or replace function public.create_business(
  p_business_name text, p_owner_name text, p_branch_name text,
  p_city text default null, p_pincode text default null, p_phone text default null, p_gstin text default null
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
  if exists (select 1 from public.memberships m where m.user_id = uid and m.active) then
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
