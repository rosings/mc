-- Records where and on what each signed-in account uses the site, to investigate stolen or
-- shared accounts and abuse.
--   user_devices  one row per account per browser: its mostly static details (latest copy).
--   user_access   one row per account, browser and IP address, with first/last use and a count.
--   user_access_summary  first, last and most used IP and device per account.
--
-- Clients can only write, through record_access(). Read these in the dashboard SQL editor:
--
--   select * from public.user_access_summary order by last_seen desc;
--
--   -- browsers used by more than one account
--   select device_id, count(*) from public.user_devices group by 1 having count(*) > 1;

create table public.user_devices (
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id uuid not null, -- random id kept in the browser's localStorage
  user_agent text,
  details jsonb not null default '{}',
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (user_id, device_id),
  constraint user_devices_details check (jsonb_typeof(details) = 'object' and length(details::text) <= 8000)
);
create index user_devices_device_idx on public.user_devices (device_id);

create table public.user_access (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  device_id uuid not null,
  ip inet, -- null if the request carried no usable address
  country text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  visits int not null default 1,
  constraint user_access_key unique nulls not distinct (user_id, device_id, ip),
  foreign key (user_id, device_id) references public.user_devices (user_id, device_id) on delete cascade
);
create index user_access_ip_idx on public.user_access (ip);

-- no policies: clients can't read either table
alter table public.user_devices enable row level security;
alter table public.user_access enable row level security;
revoke all on public.user_devices, public.user_access from anon, authenticated;

-- Records a visit by the caller. The IP, country and user agent come from the request headers;
-- p_details is reported by the browser, so treat it as a hint rather than proof.
create function public.record_access(p_device uuid, p_details jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  addr inet;
  d jsonb := coalesce(p_details, '{}');
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if p_device is null or jsonb_typeof(d) <> 'object' or length(d::text) > 8000 then
    raise exception 'invalid device details';
  end if;

  -- cf-connecting-ip is set by Supabase's proxy; a client can put its own values in x-forwarded-for
  begin
    addr := trim(coalesce(nullif(h->>'cf-connecting-ip', ''), split_part(h->>'x-forwarded-for', ',', 1)))::inet;
  exception when others then
    addr := null;
  end;

  insert into public.user_devices as t (user_id, device_id, user_agent, details)
    values (uid, p_device, left(h->>'user-agent', 500), d)
    on conflict (user_id, device_id) do update
      set user_agent = excluded.user_agent, details = excluded.details, last_seen = now();

  insert into public.user_access as t (user_id, device_id, ip, country)
    values (uid, p_device, addr, left(h->>'cf-ipcountry', 2))
    on conflict on constraint user_access_key do update
      set country = excluded.country, last_seen = now(), visits = t.visits + 1;

  -- bound what one account can store: its first record plus the most recent ones
  delete from public.user_access
    where user_id = uid
      and id <> (select min(a.id) from public.user_access a where a.user_id = uid)
      and id not in (select a.id from public.user_access a where a.user_id = uid
                     order by a.last_seen desc, a.id desc limit 200);
  delete from public.user_devices v
    where v.user_id = uid
      and not exists (select 1 from public.user_access a where a.user_id = uid and a.device_id = v.device_id);
end $$;

revoke execute on function public.record_access(uuid, jsonb) from public, anon;
grant execute on function public.record_access(uuid, jsonb) to authenticated;

create view public.user_access_summary with (security_invoker = true) as
with ips as (
  select user_id, ip, sum(visits) as visits, max(last_seen) as last_seen
  from public.user_access where ip is not null group by user_id, ip
), devices as (
  select user_id, device_id, sum(visits) as visits, max(last_seen) as last_seen
  from public.user_access group by user_id, device_id
)
select
  a.user_id,
  u.email,
  min(a.first_seen) as first_seen,
  max(a.last_seen) as last_seen,
  sum(a.visits) as visits,
  count(distinct a.ip) as ip_count,
  count(distinct a.device_id) as device_count,
  (array_agg(a.ip order by a.first_seen, a.id))[1] as first_ip,
  (array_agg(a.ip order by a.last_seen desc, a.id desc))[1] as last_ip,
  (select i.ip from ips i where i.user_id = a.user_id order by i.visits desc, i.last_seen desc limit 1) as most_used_ip,
  (array_agg(a.device_id order by a.first_seen, a.id))[1] as first_device,
  (array_agg(a.device_id order by a.last_seen desc, a.id desc))[1] as last_device,
  (select d.device_id from devices d where d.user_id = a.user_id order by d.visits desc, d.last_seen desc limit 1) as most_used_device
from public.user_access a
join auth.users u on u.id = a.user_id
group by a.user_id, u.email;

revoke all on public.user_access_summary from anon, authenticated;
