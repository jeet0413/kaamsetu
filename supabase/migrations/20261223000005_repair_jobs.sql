-- Repair job workflow: assignment rules, status history and the only two ways to move a job.

alter table public.service_requests add unique (business_id, id);

create table public.job_events (
  id bigint generated always as identity primary key,
  business_id uuid not null,
  job_id uuid not null,
  status public.job_status not null,
  note text check (char_length(note) <= 500),
  actor_id uuid,
  created_at timestamptz not null default now(),
  foreign key (business_id, job_id) references public.service_requests (business_id, id) on delete cascade
);
create index job_events_job_idx on public.job_events (business_id, job_id, id);

alter table public.job_events enable row level security;
-- Whoever can see a job can see its history (technicians: assigned jobs only).
create policy job_events_select on public.job_events for select to authenticated
  using (exists (select 1 from public.service_requests s where s.business_id = job_events.business_id and s.id = job_events.job_id));
revoke all on public.job_events from anon, authenticated;
grant select on public.job_events to authenticated;

create function private.log_job_event()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.job_events (business_id, job_id, status, note, actor_id)
    values (new.business_id, new.id, new.status, nullif(current_setting('kaamsetu.note', true), ''), (select auth.uid()));
  end if;
  return null;
end
$$;
create trigger service_requests_events after insert or update on public.service_requests
  for each row execute function private.log_job_event();

create function private.check_assignee()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    if not exists (
      select 1 from public.memberships m
      where m.business_id = new.business_id and m.user_id = new.assigned_to
        and m.active and m.role in ('owner', 'manager', 'technician')
    ) then
      raise exception 'The assignee must be an active technician or manager of this business';
    end if;
  end if;
  return new;
end
$$;
create trigger service_requests_assignee before insert or update on public.service_requests
  for each row execute function private.check_assignee();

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
      (old.status = 'invoiced' and new.status = 'paid')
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

create function public.schedule_job(p_job_id uuid, p_assigned_to uuid, p_scheduled_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  job public.service_requests;
begin
  select * into job from public.service_requests where id = p_job_id for update;
  if job.id is null or not coalesce(private.role_in(job.business_id) in ('owner', 'manager'), false) then
    raise exception 'Job not found' using errcode = '42501';
  end if;
  if job.status not in ('requested', 'scheduled') then
    raise exception 'Only a job that has not started can be scheduled';
  end if;
  if p_assigned_to is null or p_scheduled_at is null then
    raise exception 'A scheduled job needs a technician and a time';
  end if;
  update public.service_requests
    set assigned_to = p_assigned_to, scheduled_at = p_scheduled_at, status = 'scheduled'
    where id = p_job_id;
end
$$;

-- Managers can make any valid move. A technician can only progress their own jobs.
create function public.set_job_status(p_job_id uuid, p_status public.job_status, p_note text default null)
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
  if p_status in ('invoiced', 'paid') then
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

revoke all on function public.schedule_job(uuid, uuid, timestamptz), public.set_job_status(uuid, public.job_status, text) from public, anon;
grant execute on function public.schedule_job(uuid, uuid, timestamptz), public.set_job_status(uuid, public.job_status, text) to authenticated;
revoke all on function private.log_job_event(), private.check_assignee() from public;
