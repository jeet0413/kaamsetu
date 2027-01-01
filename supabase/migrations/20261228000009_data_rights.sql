-- Milestone 7: a customer's right to a copy of their data and to erasure (DPDP-style), plus audit of both.

alter table public.audit_logs drop constraint audit_logs_action_check;
alter table public.audit_logs add constraint audit_logs_action_check
  check (action in ('INSERT', 'UPDATE', 'DELETE', 'EXPORT', 'ERASE'));

alter table public.customers add column erased_at timestamptz;
alter table public.customers drop constraint customers_phone_check;
alter table public.customers add constraint customers_phone_check
  check (erased_at is not null or phone ~ '^\+91[6-9][0-9]{9}$');

alter table public.message_log drop constraint message_log_to_phone_check;
alter table public.message_log add constraint message_log_to_phone_check
  check (to_phone = 'erased' or to_phone ~ '^\+91[6-9][0-9]{9}$');

-- A copy of everything held about one customer. Owner or manager. The export itself is logged.
create function public.export_customer(p_customer_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  biz uuid;
  result jsonb;
begin
  select c.business_id into biz from public.customers c where c.id = p_customer_id;
  if biz is null or coalesce(private.role_in(biz) in ('owner', 'manager'), false) = false then
    raise exception 'You cannot do that' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'exported_at', now(),
    'customer', (select to_jsonb(c) - 'business_id' - 'branch_id' from public.customers c where c.id = p_customer_id),
    'consent_history', coalesce((select jsonb_agg(jsonb_build_object('channel', e.channel, 'purpose', e.purpose, 'granted', e.granted, 'source', e.source, 'recorded_at', e.created_at) order by e.id)
      from public.consent_events e where e.business_id = biz and e.customer_id = p_customer_id), '[]'),
    'appliances', coalesce((select jsonb_agg(to_jsonb(p) - 'business_id' order by p.created_at)
      from public.products p where p.business_id = biz and p.customer_id = p_customer_id), '[]'),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('reference', j.reference, 'complaint', j.complaint, 'status', j.status, 'scheduled_at', j.scheduled_at, 'created_at', j.created_at) order by j.created_at)
      from public.service_requests j where j.business_id = biz and j.customer_id = p_customer_id), '[]'),
    'invoices', coalesce((select jsonb_agg(to_jsonb(i) - 'business_id' order by i.created_at)
      from public.invoices i join public.service_requests j on j.business_id = i.business_id and j.id = i.job_id
      where i.business_id = biz and j.customer_id = p_customer_id), '[]'),
    'messages_sent', coalesce((select jsonb_agg(jsonb_build_object('channel', m.channel, 'status', m.status, 'text', m.body, 'at', m.created_at) order by m.created_at)
      from public.message_log m where m.business_id = biz and m.customer_id = p_customer_id), '[]'),
    'messages_received', coalesce((select jsonb_agg(jsonb_build_object('text', m.body, 'at', m.received_at, 'simulated', m.simulated) order by m.received_at)
      from public.inbound_messages m where m.business_id = biz and m.customer_id = p_customer_id), '[]')
  ) into result;
  insert into public.audit_logs (business_id, actor_id, action, entity, entity_id)
  values (biz, (select auth.uid()), 'EXPORT', 'customers', p_customer_id::text);
  return result;
end
$$;

-- Erasure. Owner only; the owner must type the customer's name. Invoices and payments stay because
-- tax law requires the business to keep them; everything else personal is removed or blanked.
create function public.erase_customer(p_customer_id uuid, p_confirm_name text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  cust public.customers;
  ch text;
  pu text;
begin
  select * into cust from public.customers c where c.id = p_customer_id for update;
  if cust.id is null or private.role_in(cust.business_id) is distinct from 'owner' then
    raise exception 'Only the owner can erase a customer' using errcode = '42501';
  end if;
  if cust.erased_at is not null then raise exception 'This customer has already been erased'; end if;
  if lower(btrim(coalesce(p_confirm_name, ''))) <> lower(btrim(cust.name)) then
    raise exception 'Type the customer''s name exactly to confirm';
  end if;
  if exists (select 1 from public.service_requests j where j.business_id = cust.business_id and j.customer_id = cust.id
             and j.status in ('requested', 'scheduled', 'en_route', 'arrived', 'in_progress')) then
    raise exception 'Finish or cancel this customer''s open jobs first';
  end if;

  foreach ch in array array['whatsapp', 'sms', 'email'] loop
    foreach pu in array array['service', 'marketing'] loop
      insert into public.consent_events (business_id, customer_id, channel, purpose, granted, source)
      values (cust.business_id, cust.id, ch, pu, false, 'erased');
    end loop;
  end loop;
  update public.consent_events set source = 'erased' where business_id = cust.business_id and customer_id = cust.id;

  update public.message_log set body = '[erased]', to_phone = 'erased', error = null
    where business_id = cust.business_id and customer_id = cust.id;
  update public.inbound_messages set body = '[erased]', from_phone = '[erased]'
    where business_id = cust.business_id and customer_id = cust.id;
  update public.customers set name = 'Erased customer', phone = 'erased', email = null, address = null, pincode = null, erased_at = now()
    where id = cust.id;
  insert into public.audit_logs (business_id, actor_id, action, entity, entity_id)
  values (cust.business_id, (select auth.uid()), 'ERASE', 'customers', cust.id::text);
end
$$;

-- Dashboard money figures, worked out over every invoice (not just the first page). Owner or manager.
create function public.business_summary(p_business_id uuid, p_today date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  out jsonb;
begin
  if coalesce(private.role_in(p_business_id) in ('owner', 'manager'), false) = false then
    raise exception 'You cannot do that' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'to_collect_paise', coalesce((
      select sum(greatest(i.total_paise - coalesce((select sum(p.amount_paise) from public.payments p where p.business_id = i.business_id and p.invoice_id = i.id and p.reversed_at is null), 0), 0))
      from public.invoices i where i.business_id = p_business_id and i.status = 'issued'), 0),
    'unpaid_invoices', (
      select count(*) from public.invoices i where i.business_id = p_business_id and i.status = 'issued'
        and i.total_paise > coalesce((select sum(p.amount_paise) from public.payments p where p.business_id = i.business_id and p.invoice_id = i.id and p.reversed_at is null), 0)),
    'received_this_month_paise', coalesce((
      select sum(p.amount_paise) from public.payments p
      where p.business_id = p_business_id and p.reversed_at is null
        and (p.created_at at time zone 'Asia/Kolkata')::date >= date_trunc('month', p_today)::date
        and (p.created_at at time zone 'Asia/Kolkata')::date <= p_today), 0),
    'visits_today', (
      select count(*) from public.service_requests j
      where j.business_id = p_business_id and j.status not in ('completed', 'invoiced', 'paid', 'cancelled')
        and (j.scheduled_at at time zone 'Asia/Kolkata')::date = p_today)
  ) into out;
  return out;
end
$$;

revoke all on function public.export_customer(uuid), public.erase_customer(uuid, text), public.business_summary(uuid, date) from public, anon;
grant execute on function public.export_customer(uuid), public.erase_customer(uuid, text), public.business_summary(uuid, date) to authenticated;
