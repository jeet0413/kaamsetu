-- Customer messaging: delivery log, inbound messages, opt-in and opt-out by keyword.
-- Nothing here sends anything. The app sends through a provider adapter (a labelled simulator until WhatsApp
-- credentials exist) and records the result here. Delivery states only move forward and repeats change nothing.

create table public.messaging_settings (
  id uuid not null unique default gen_random_uuid(),
  business_id uuid primary key references public.businesses (id) on delete cascade,
  whatsapp_phone_number_id text unique check (whatsapp_phone_number_id ~ '^[0-9]{5,20}$'),
  updated_at timestamptz not null default now()
);

create table public.message_log (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid,
  channel text not null check (channel in ('whatsapp', 'sms')),
  template_code text not null check (template_code ~ '^[a-z_]{3,40}$'),
  body text not null check (char_length(body) between 1 and 1000),
  to_phone text not null check (to_phone ~ '^\+91[6-9][0-9]{9}$'),
  status text not null check (status in ('queued', 'sent', 'delivered', 'read', 'failed', 'skipped')),
  skip_reason text check (skip_reason in ('no_consent', 'opted_out', 'sms_not_configured')),
  provider text not null default 'simulator' check (provider in ('simulator', 'whatsapp_cloud')),
  provider_message_id text,
  error text check (char_length(error) <= 300),
  related_kind text check (related_kind in ('job', 'invoice', 'reminder', 'reply')),
  related_id uuid,
  dedupe_key text check (char_length(dedupe_key) <= 120),
  fallback_of uuid references public.message_log (id),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, customer_id) references public.customers (business_id, id),
  check ((status = 'skipped') = (skip_reason is not null))
);
create unique index message_log_dedupe on public.message_log (business_id, dedupe_key) where dedupe_key is not null;
create unique index message_log_provider_id on public.message_log (provider, provider_message_id) where provider_message_id is not null;
create unique index message_log_one_fallback on public.message_log (fallback_of) where fallback_of is not null;
create index message_log_recent on public.message_log (business_id, created_at desc);
create index message_log_customer on public.message_log (business_id, customer_id, created_at desc);

create table public.inbound_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  customer_id uuid,
  from_phone text not null check (char_length(from_phone) between 8 and 20),
  body text not null check (char_length(body) <= 2000),
  provider text not null check (provider in ('simulator', 'whatsapp_cloud')),
  provider_message_id text not null,
  kind text not null check (kind in ('opt_in', 'opt_out', 'message')),
  simulated boolean not null default false,
  received_at timestamptz not null,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, provider, provider_message_id),
  foreign key (business_id, customer_id) references public.customers (business_id, id)
);
create index inbound_recent on public.inbound_messages (business_id, received_at desc);
create index inbound_phone on public.inbound_messages (business_id, from_phone, received_at desc);

create trigger messaging_settings_audit after insert or update or delete on public.messaging_settings for each row execute function private.audit();

do $$
declare t text;
begin
  foreach t in array array['messaging_settings', 'message_log', 'inbound_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.role_in(business_id) in (''owner'', ''manager'', ''viewer''))', t || '_select', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end
$$;

-- Helpers -------------------------------------------------------------------

-- 'granted', 'withdrawn' or 'none': the newest service-consent record for a channel.
create function private.consent_state(p_business uuid, p_customer uuid, p_channel text)
returns text language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select case when c.granted then 'granted' else 'withdrawn' end
    from public.consent_events c
    where c.business_id = p_business and c.customer_id = p_customer and c.channel = p_channel and c.purpose = 'service'
    order by c.created_at desc, c.id desc limit 1
  ), 'none')
$$;

-- Delivery states only move forward. A repeat or an out-of-order update changes nothing and returns false.
create function private.apply_status(p_id uuid, p_status text, p_provider_id text, p_error text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare cur text; ok boolean;
begin
  select status into cur from public.message_log where id = p_id for update;
  if not found then return false; end if;
  ok := case p_status
    when 'sent' then cur = 'queued'
    when 'delivered' then cur in ('queued', 'sent')
    when 'read' then cur in ('queued', 'sent', 'delivered')
    when 'failed' then cur in ('queued', 'sent')
    when 'skipped' then cur = 'queued'
    else false end;
  if not ok then return false; end if;
  update public.message_log set
    status = p_status,
    skip_reason = case when p_status = 'skipped' then 'sms_not_configured' else skip_reason end,
    provider_message_id = coalesce(provider_message_id, p_provider_id),
    error = case when p_status = 'failed' then left(p_error, 300) else error end,
    updated_at = now()
  where id = p_id;
  return true;
end
$$;

-- Outbound, staff side ------------------------------------------------------

create function public.queue_message(
  p_customer_id uuid, p_template text, p_body text, p_channel text default 'auto',
  p_related_kind text default null, p_related_id uuid default null, p_dedupe_key text default null, p_provider text default 'simulator'
)
returns table (id uuid, channel text, status text, skip_reason text, to_phone text, duplicate boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  cust public.customers;
  wa text; sm text;
  ch text; reason text; st text; new_id uuid; old public.message_log;
begin
  select * into cust from public.customers where customers.id = p_customer_id;
  if not found or not private.can_bill(cust.business_id) then
    raise exception 'Customer not found' using errcode = '42501';
  end if;
  if p_channel not in ('auto', 'whatsapp', 'sms') then raise exception 'Unknown channel'; end if;
  if p_dedupe_key is not null then
    select * into old from public.message_log m where m.business_id = cust.business_id and m.dedupe_key = p_dedupe_key;
    if found then
      return query select old.id, old.channel, old.status, old.skip_reason, old.to_phone, true;
      return;
    end if;
  end if;
  wa := private.consent_state(cust.business_id, cust.id, 'whatsapp');
  sm := private.consent_state(cust.business_id, cust.id, 'sms');
  if p_channel in ('auto', 'whatsapp') and wa = 'granted' then ch := 'whatsapp';
  elsif p_channel in ('auto', 'sms') and sm = 'granted' then ch := 'sms';
  else
    ch := case when p_channel = 'sms' then 'sms' else 'whatsapp' end;
    reason := case when (p_channel in ('auto', 'whatsapp') and wa = 'withdrawn') or (p_channel in ('auto', 'sms') and sm = 'withdrawn')
                   then 'opted_out' else 'no_consent' end;
  end if;
  st := case when reason is null then 'queued' else 'skipped' end;
  insert into public.message_log (business_id, customer_id, channel, template_code, body, to_phone, status, skip_reason, provider, related_kind, related_id, dedupe_key)
    values (cust.business_id, cust.id, ch, p_template, p_body, cust.phone, st, reason, p_provider, p_related_kind, p_related_id, p_dedupe_key)
    returning message_log.id into new_id;
  return query select new_id, ch, st, reason, cust.phone, false;
end
$$;

create function public.mark_message(p_id uuid, p_status text, p_provider_message_id text default null, p_error text default null)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare b uuid;
begin
  select business_id into b from public.message_log where id = p_id;
  if b is null or not private.can_bill(b) then
    raise exception 'Message not found' using errcode = '42501';
  end if;
  return private.apply_status(p_id, p_status, p_provider_message_id, p_error);
end
$$;

-- If WhatsApp failed and the customer allows SMS, queue the same text as an SMS. Only once per message.
create function public.queue_sms_fallback(p_message_id uuid)
returns table (id uuid, channel text, status text, to_phone text)
language plpgsql security definer set search_path = ''
as $$
declare m public.message_log; new_id uuid;
begin
  select * into m from public.message_log where message_log.id = p_message_id for update;
  if not found or not private.can_bill(m.business_id) then
    raise exception 'Message not found' using errcode = '42501';
  end if;
  if m.channel <> 'whatsapp' or m.status <> 'failed' or m.customer_id is null then return; end if;
  if private.consent_state(m.business_id, m.customer_id, 'sms') <> 'granted' then return; end if;
  if exists (select 1 from public.message_log f where f.fallback_of = m.id) then return; end if;
  insert into public.message_log (business_id, customer_id, channel, template_code, body, to_phone, status, provider, related_kind, related_id, fallback_of)
    values (m.business_id, m.customer_id, 'sms', m.template_code, m.body, m.to_phone, 'queued', m.provider, m.related_kind, m.related_id, m.id)
    returning message_log.id into new_id;
  return query select new_id, 'sms'::text, 'queued'::text, m.to_phone;
end
$$;

-- Inbound ---------------------------------------------------------------------

create function private.ingest_inbound(
  p_business uuid, p_provider text, p_pid text, p_from text, p_body text, p_received timestamptz, p_simulated boolean
)
returns table (inbound_id uuid, customer_id uuid, kind text, duplicate boolean, action text)
language plpgsql security definer set search_path = ''
as $$
declare
  cust uuid; k text; new_id uuid; act text; ch text; pu text; text_in text := lower(btrim(p_body));
begin
  select c.id into cust from public.customers c where c.business_id = p_business and c.phone = p_from order by c.created_at, c.id limit 1;
  k := case
    when text_in in ('stop', 'unsubscribe', 'cancel', 'end', 'quit') then 'opt_out'
    when text_in in ('subscribe', 'start') then 'opt_in'
    else 'message' end;
  insert into public.inbound_messages (business_id, customer_id, from_phone, body, provider, provider_message_id, kind, simulated, received_at)
    values (p_business, cust, p_from, left(p_body, 2000), p_provider, p_pid, k, p_simulated, p_received)
    on conflict (business_id, provider, provider_message_id) do nothing
    returning inbound_messages.id into new_id;
  if new_id is null then
    return query select i.id, i.customer_id, i.kind, true, null::text
      from public.inbound_messages i where i.business_id = p_business and i.provider = p_provider and i.provider_message_id = p_pid;
    return;
  end if;
  if k <> 'message' then
    if cust is null then
      act := 'unknown_number';
    elsif p_simulated then
      act := null; -- a simulated message never changes consent
    elsif k = 'opt_in' then
      if private.consent_state(p_business, cust, 'whatsapp') <> 'granted' then
        insert into public.consent_events (business_id, customer_id, channel, purpose, granted, source)
          values (p_business, cust, 'whatsapp', 'service', true, 'WhatsApp reply: ' || upper(text_in));
      end if;
      act := 'opt_in_ack';
    else
      foreach ch in array array['whatsapp', 'sms', 'email'] loop
        foreach pu in array array['service', 'marketing'] loop
          if coalesce((select e.granted from public.consent_events e where e.business_id = p_business and e.customer_id = cust
                       and e.channel = ch and e.purpose = pu order by e.created_at desc, e.id desc limit 1), true) then
            insert into public.consent_events (business_id, customer_id, channel, purpose, granted, source)
              values (p_business, cust, ch, pu, false, 'WhatsApp reply: ' || upper(text_in));
          end if;
        end loop;
      end loop;
      act := 'opt_out_ack';
    end if;
  end if;
  return query select new_id, cust, k, false, act;
end
$$;

-- Called by the webhook with the server's service-role key only.
create function public.ingest_whatsapp_message(p_phone_number_id text, p_pid text, p_from text, p_body text, p_received timestamptz)
returns table (business_id uuid, inbound_id uuid, customer_id uuid, kind text, duplicate boolean, action text)
language plpgsql security definer set search_path = ''
as $$
declare b uuid;
begin
  select s.business_id into b from public.messaging_settings s where s.whatsapp_phone_number_id = p_phone_number_id;
  if b is null then return; end if;
  return query select b, r.inbound_id, r.customer_id, r.kind, r.duplicate, r.action
    from private.ingest_inbound(b, 'whatsapp_cloud', p_pid, p_from, p_body, p_received, false) r;
end
$$;

-- Staff test of the inbox. Never changes consent.
create function public.simulate_inbound(p_business_id uuid, p_from text, p_body text)
returns table (inbound_id uuid, customer_id uuid, kind text, duplicate boolean)
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.can_bill(p_business_id) then raise exception 'You cannot do that' using errcode = '42501'; end if;
  if p_from !~ '^\+91[6-9][0-9]{9}$' then raise exception 'Enter a 10-digit Indian mobile number'; end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 then raise exception 'Type a message'; end if;
  return query select r.inbound_id, r.customer_id, r.kind, r.duplicate
    from private.ingest_inbound(p_business_id, 'simulator', gen_random_uuid()::text, p_from, p_body, now(), true) r;
end
$$;

create function public.mark_inbound_handled(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare b uuid;
begin
  select business_id into b from public.inbound_messages where id = p_id;
  if b is null or not private.can_bill(b) then raise exception 'Message not found' using errcode = '42501'; end if;
  update public.inbound_messages set handled_at = coalesce(handled_at, now()) where id = p_id;
end
$$;

create function public.save_messaging_settings(p_business_id uuid, p_phone_number_id text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v text := nullif(btrim(coalesce(p_phone_number_id, '')), '');
begin
  if private.role_in(p_business_id) is distinct from 'owner' then
    raise exception 'Only the owner can change this' using errcode = '42501';
  end if;
  if v is not null and v !~ '^[0-9]{5,20}$' then raise exception 'The WhatsApp phone number ID is 5 to 20 digits'; end if;
  insert into public.messaging_settings (business_id, whatsapp_phone_number_id) values (p_business_id, v)
    on conflict (business_id) do update set whatsapp_phone_number_id = excluded.whatsapp_phone_number_id, updated_at = now();
exception when unique_violation then
  raise exception 'That WhatsApp number is already linked to another business';
end
$$;

-- Webhook side: delivery updates and automatic replies. Service-role key only.
create function public.record_message_status(p_provider text, p_provider_message_id text, p_status text, p_error text default null)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare mid uuid;
begin
  select m.id into mid from public.message_log m where m.provider = p_provider and m.provider_message_id = p_provider_message_id;
  if mid is null then return false; end if;
  return private.apply_status(mid, p_status, null, p_error);
end
$$;

create function public.record_auto_reply(p_business_id uuid, p_customer_id uuid, p_to text, p_template text, p_body text, p_related_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare new_id uuid;
begin
  insert into public.message_log (business_id, customer_id, channel, template_code, body, to_phone, status, provider, related_kind, related_id, dedupe_key)
    values (p_business_id, p_customer_id, 'whatsapp', p_template, p_body, p_to, 'queued', 'whatsapp_cloud', 'reply', p_related_id, 'reply:' || p_related_id::text)
    on conflict (business_id, dedupe_key) where dedupe_key is not null do nothing
    returning id into new_id;
  return new_id;
end
$$;

create function public.finish_auto_reply(p_id uuid, p_status text, p_provider_message_id text, p_error text default null)
returns boolean
language sql security definer set search_path = ''
as $$ select private.apply_status(p_id, p_status, p_provider_message_id, p_error) $$;

-- Reminders now say which customer they are about, so staff can message them.
drop function public.due_reminders(uuid, date);
create function public.due_reminders(p_business_id uuid, p_today date default (now() at time zone 'Asia/Kolkata')::date)
returns table (kind text, subject_id uuid, period_key text, due_on date, customer text, subject text, amount_paise bigint, link_id uuid, customer_id uuid)
language sql stable set search_path = ''
as $$
  with all_due as (
    select 'invoice_overdue'::text k, i.id sid, 'overdue'::text pk, i.issued_on + 3 due, i.customer_name cust, i.number subj,
      i.total_paise - coalesce((select sum(p.amount_paise) from public.payments p where p.invoice_id = i.id and p.reversed_at is null), 0) amt,
      i.id lid,
      (select s.customer_id from public.service_requests s where s.business_id = i.business_id and s.id = i.job_id) cid
    from public.invoices i
    where i.business_id = p_business_id and i.status = 'issued' and i.issued_on + 3 <= p_today
    union all
    select 'warranty_expiring', pr.id, e.ends::text, e.ends, cu.name, pr.brand || ' ' || pr.model, null, pr.id, pr.customer_id
    from public.products pr
    join public.customers cu on cu.business_id = pr.business_id and cu.id = pr.customer_id
    cross join lateral (
      select private.warranty_end(pr.purchase_date, pr.warranty_months + pr.extended_warranty_months) ends
      where pr.purchase_date is not null and pr.warranty_months is not null and pr.warranty_months + pr.extended_warranty_months > 0
    ) e
    where pr.business_id = p_business_id and e.ends between p_today and p_today + 30
    union all
    select 'amc_expiring', c.id, c.end_date::text, c.end_date, cu.name, pr.brand || ' ' || pr.model, c.price_paise, c.id, c.customer_id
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
    select 'amc_visit_due', v.id, v.due_on::text, v.due_on, cu.name, pr.brand || ' ' || pr.model, null, c.id, c.customer_id
    from public.amc_visits v
    join public.amc_contracts c on c.business_id = v.business_id and c.id = v.contract_id
    join public.customers cu on cu.business_id = c.business_id and cu.id = c.customer_id
    join public.products pr on pr.business_id = c.business_id and pr.id = c.product_id
    where v.business_id = p_business_id and v.job_id is null and c.status = 'active'
      and c.end_date >= p_today and v.due_on <= p_today + 30
  )
  select d.k, d.sid, d.pk, d.due, d.cust, d.subj, d.amt, d.lid, d.cid
  from all_due d
  where not exists (
    select 1 from public.reminder_acks a
    where a.business_id = p_business_id and a.kind = d.k and a.subject_id = d.sid and a.period_key = d.pk
  )
  order by d.due, d.k, d.sid
$$;

revoke all on function public.queue_message(uuid, text, text, text, text, uuid, text, text), public.mark_message(uuid, text, text, text),
  public.queue_sms_fallback(uuid), public.simulate_inbound(uuid, text, text), public.mark_inbound_handled(uuid),
  public.save_messaging_settings(uuid, text), public.due_reminders(uuid, date) from public, anon;
grant execute on function public.queue_message(uuid, text, text, text, text, uuid, text, text), public.mark_message(uuid, text, text, text),
  public.queue_sms_fallback(uuid), public.simulate_inbound(uuid, text, text), public.mark_inbound_handled(uuid),
  public.save_messaging_settings(uuid, text), public.due_reminders(uuid, date) to authenticated;

revoke all on function public.ingest_whatsapp_message(text, text, text, text, timestamptz), public.record_message_status(text, text, text, text),
  public.record_auto_reply(uuid, uuid, text, text, text, uuid), public.finish_auto_reply(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.ingest_whatsapp_message(text, text, text, text, timestamptz), public.record_message_status(text, text, text, text),
  public.record_auto_reply(uuid, uuid, text, text, text, uuid), public.finish_auto_reply(uuid, text, text, text) to service_role;
