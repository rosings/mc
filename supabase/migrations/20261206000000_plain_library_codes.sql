-- Library codes are now stored as plain text, count their uses, and stop working at a limit.
--   library_codes             one row per code. A "use" is one account redeeming it.
--   library_code_redemptions  which accounts have redeemed which code, so a repeat entry by
--                             the same account doesn't use up another slot.
--
-- The old table only held sha256 hashes, which can't be turned back into codes, so it is
-- replaced. Add codes again afterwards, e.g.
--
--   insert into public.library_codes (code, max_uses) values ('SPRING2027', 25);
--
-- Codes are matched ignoring case and whitespace, so store them uppercase with no spaces.

drop function if exists public.redeem_library_code(text);
drop table if exists public.library_codes;

create table public.library_codes (
  code text primary key,
  active boolean not null default true,
  uses int not null default 0,
  max_uses int not null,
  created_at timestamptz not null default now(),
  constraint library_codes_normalized check (code = upper(regexp_replace(code, '\s', '', 'g')) and code <> ''),
  constraint library_codes_max_uses check (max_uses > 0),
  constraint library_codes_uses check (uses >= 0)
);

create table public.library_code_redemptions (
  code text not null references public.library_codes (code) on delete cascade on update cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  primary key (code, user_id)
);

-- no policies: clients can't read either table
alter table public.library_codes enable row level security;
alter table public.library_code_redemptions enable row level security;

-- Redeems a library code: adds every library exam to the caller's portal, permanently.
-- The first redemption by an account counts as a use; an account that already redeemed the
-- code can enter it again (to pick up newly added library tests) even once it's full.
-- Returns {"status": "ok", "added": n}, {"status": "full"} or {"status": "invalid"}.
create function public.redeem_library_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c text := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  rec public.library_codes%rowtype;
  n int;
begin
  if uid is null or not public.is_approved() then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- lock the row so concurrent redemptions can't overshoot max_uses
  select * into rec from public.library_codes where code = c and active for update;
  if not found then
    perform pg_sleep(0.5); -- slow down guessing
    return jsonb_build_object('status', 'invalid');
  end if;

  if not exists (select 1 from public.library_code_redemptions r where r.code = c and r.user_id = uid) then
    if rec.uses >= rec.max_uses then
      return jsonb_build_object('status', 'full');
    end if;
    insert into public.library_code_redemptions (code, user_id) values (c, uid);
    update public.library_codes set uses = uses + 1 where code = c;
  end if;

  insert into public.user_exams (user_id, exam_id)
    select uid, e.id from public.exams e where e.owner is null
    on conflict do nothing;
  get diagnostics n = row_count;
  return jsonb_build_object('status', 'ok', 'added', n);
end $$;

revoke execute on function public.redeem_library_code(text) from public, anon;
grant execute on function public.redeem_library_code(text) to authenticated;
