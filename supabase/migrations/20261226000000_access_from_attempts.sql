-- Records access whenever an account saves test progress or results, not only when the browser
-- calls record_access(). Tabs opened before access tracking shipped never make that call, and it
-- can fail or be blocked, so accounts were completing tests without appearing in user_access.
--
-- A save carries no browser id. It is matched to the account's known browser with the same user
-- agent (ignoring version numbers); otherwise a placeholder id is used, with details
-- {"source": "attempts"}, until that browser calls record_access() and takes the row over.

alter table public.user_access
  drop constraint user_access_user_id_device_id_fkey,
  add constraint user_access_user_id_device_id_fkey foreign key (user_id, device_id)
    references public.user_devices (user_id, device_id) on update cascade on delete cascade;

-- A user agent without its version numbers, so a browser update doesn't look like a new browser.
create function public.access_browser(p_user_agent text)
returns text
language sql
immutable
set search_path = ''
as $$ select regexp_replace(coalesce(p_user_agent, ''), '[0-9][0-9._]*', '', 'g') $$;

create function public.access_placeholder(p_uid uuid, p_user_agent text)
returns uuid
language sql
immutable
set search_path = ''
as $$ select md5(p_uid::text || public.access_browser(p_user_agent))::uuid $$;

-- Writes one visit for an account. Internal: called by record_access() and the attempts trigger.
-- With p_gap, does nothing if this browser and IP address were already recorded that recently.
create function public.log_access(p_uid uuid, p_device uuid, p_details jsonb, p_gap interval default null)
returns void
language plpgsql
set search_path = ''
as $$
declare
  h jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  addr inet;
begin
  -- cf-connecting-ip is set by Supabase's proxy; a client can put its own values in x-forwarded-for
  begin
    addr := trim(coalesce(nullif(h->>'cf-connecting-ip', ''), split_part(h->>'x-forwarded-for', ',', 1)))::inet;
  exception when others then
    addr := null;
  end;

  if p_gap is not null and exists (
    select 1 from public.user_access a
    where a.user_id = p_uid and a.device_id = p_device
      and a.ip is not distinct from addr and a.last_seen > now() - p_gap
  ) then
    return;
  end if;

  -- null details (a save) keep the ones the browser reported earlier
  insert into public.user_devices as t (user_id, device_id, user_agent, details)
    values (p_uid, p_device, left(h->>'user-agent', 500), coalesce(p_details, '{"source": "attempts"}'))
    on conflict (user_id, device_id) do update
      set user_agent = excluded.user_agent, details = coalesce(p_details, t.details), last_seen = now();

  insert into public.user_access as t (user_id, device_id, ip, country)
    values (p_uid, p_device, addr, left(h->>'cf-ipcountry', 2))
    on conflict on constraint user_access_key do update
      set country = excluded.country, last_seen = now(), visits = t.visits + 1;

  -- bound what one account can store: its first record plus the most recent ones
  delete from public.user_access
    where user_id = p_uid
      and id <> (select min(a.id) from public.user_access a where a.user_id = p_uid)
      and id not in (select a.id from public.user_access a where a.user_id = p_uid
                     order by a.last_seen desc, a.id desc limit 200);
  delete from public.user_devices v
    where v.user_id = p_uid
      and not exists (select 1 from public.user_access a where a.user_id = p_uid and a.device_id = v.device_id);
end $$;

create or replace function public.record_access(p_device uuid, p_details jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  d jsonb := coalesce(p_details, '{}');
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if p_device is null or jsonb_typeof(d) <> 'object' or length(d::text) > 8000 then
    raise exception 'invalid device details';
  end if;
  -- this browser may already be recorded under a placeholder id
  update public.user_devices set device_id = p_device
    where user_id = uid and device_id = public.access_placeholder(uid, h->>'user-agent')
      and not exists (select 1 from public.user_devices v where v.user_id = uid and v.device_id = p_device);
  perform public.log_access(uid, p_device, d);
end $$;

create function public.record_access_from_attempts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  ua text;
  device uuid;
begin
  if uid is null then
    return null; -- changed from the dashboard, not by a user
  end if;
  ua := nullif(current_setting('request.headers', true), '')::jsonb->>'user-agent';
  select v.device_id into device from public.user_devices v
    where v.user_id = uid and public.access_browser(v.user_agent) = public.access_browser(ua)
    order by v.last_seen desc limit 1;
  -- longer than the browser's own 30-minute gap plus 5-minute check, so visits aren't counted twice
  perform public.log_access(uid, coalesce(device, public.access_placeholder(uid, ua)), null, interval '40 minutes');
  return null;
exception when others then
  raise warning 'access not recorded: %', sqlerrm; -- must never stop a test from being saved
  return null;
end $$;

revoke execute on function public.access_browser(text) from public, anon, authenticated;
revoke execute on function public.access_placeholder(uuid, text) from public, anon, authenticated;
revoke execute on function public.log_access(uuid, uuid, jsonb, interval) from public, anon, authenticated;
revoke execute on function public.record_access_from_attempts() from public, anon, authenticated;

create trigger attempts_record_access
  after insert or update on public.attempts
  for each statement execute function public.record_access_from_attempts();
