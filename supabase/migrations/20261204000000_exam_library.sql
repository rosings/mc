-- Exams live in Supabase, not in the repo.
--   exams        one row per exam. owner = the uploader, or null for the shared library.
--   user_exams   which exams appear in each user's portal. Rows are only ever added (by
--                the upload trigger or by redeeming a library code), so once a user has
--                an exam it stays in their portal. Uploaders can delete their own uploads.
--   library_codes  sha256 hashes of the codes that unlock the shared library.

create table public.exams (
  id text primary key,
  owner uuid references auth.users (id) on delete cascade,
  cluster text not null,
  level text not null,
  stage text not null,
  year int not null,
  variant int not null default 1,
  title text not null,
  test_number text,
  question_count int not null,
  questions jsonb not null,
  source_name text,
  created_at timestamptz not null default now(),
  constraint exams_upload_id check (owner is null or id like 'u-%'),
  constraint exams_questions_array check (jsonb_typeof(questions) = 'array')
);
create index exams_owner_idx on public.exams (owner);

create table public.user_exams (
  user_id uuid not null references auth.users (id) on delete cascade,
  exam_id text not null references public.exams (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (user_id, exam_id)
);
create index user_exams_exam_idx on public.user_exams (exam_id);

create table public.library_codes (
  code_hash text primary key,
  active boolean not null default true,
  uses int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.exams enable row level security;
alter table public.user_exams enable row level security;
alter table public.library_codes enable row level security; -- no policies: unreadable by clients

-- exams: visible when in the user's portal; uploaders manage their own uploads
create policy "portal: select" on public.exams for select to authenticated
  using (
    (select public.is_approved())
    and exists (select 1 from public.user_exams ue where ue.user_id = (select auth.uid()) and ue.exam_id = exams.id)
  );
create policy "own upload: insert" on public.exams for insert to authenticated
  with check (owner = (select auth.uid()) and id like 'u-%' and (select public.is_approved()));
create policy "own upload: update" on public.exams for update to authenticated
  using (owner = (select auth.uid()))
  with check (owner = (select auth.uid()));
create policy "own upload: delete" on public.exams for delete to authenticated
  using (owner = (select auth.uid()));

-- user_exams: read-only for clients (no insert/update/delete policies)
create policy "own rows: select" on public.user_exams for select to authenticated
  using (user_id = (select auth.uid()));

-- an upload goes straight into its owner's portal
create function public.exams_add_to_owner_portal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_exams (user_id, exam_id) values (new.owner, new.id) on conflict do nothing;
  return new;
end $$;

create trigger exams_add_to_owner_portal
  after insert on public.exams
  for each row when (new.owner is not null)
  execute function public.exams_add_to_owner_portal();

-- Redeems a library code: adds every library exam to the caller's portal, permanently.
-- Returns {"status": "ok", "added": n} or {"status": "invalid"}.
create function public.redeem_library_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  h text := encode(extensions.digest(upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')), 'sha256'), 'hex');
  n int;
begin
  if uid is null or not public.is_approved() then
    return jsonb_build_object('status', 'invalid');
  end if;
  if not exists (select 1 from public.library_codes where code_hash = h and active) then
    perform pg_sleep(0.5); -- slow down guessing
    return jsonb_build_object('status', 'invalid');
  end if;
  insert into public.user_exams (user_id, exam_id)
    select uid, e.id from public.exams e where e.owner is null
    on conflict do nothing;
  get diagnostics n = row_count;
  update public.library_codes set uses = uses + 1 where code_hash = h;
  return jsonb_build_object('status', 'ok', 'added', n);
end $$;

revoke execute on function public.redeem_library_code(text) from public, anon;
grant execute on function public.redeem_library_code(text) to authenticated;
revoke execute on function public.exams_add_to_owner_portal() from public, anon, authenticated;

-- table privileges (this project doesn't grant them by default); RLS still applies
grant select, insert, delete on public.exams to authenticated;
grant update (cluster, level, stage, year, variant, title, question_count, questions) on public.exams to authenticated;
grant select on public.user_exams to authenticated;
