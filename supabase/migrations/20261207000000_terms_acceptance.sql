-- Every account must agree to the Terms of Use (DISCLAIMER.md) before using the site.
-- Accounts that existed before this migration are asked the next time they open the site.
--   terms_acceptances  one row per account per terms version it agreed to, with the time.
--
-- To make everyone agree again after changing the terms, bump TERMS_VERSION in src/lib/auth.tsx.

create table public.terms_acceptances (
  user_id uuid not null references auth.users (id) on delete cascade,
  terms_version text not null,
  accepted_at timestamptz not null default now(),
  user_agent text,
  primary key (user_id, terms_version)
);

-- no policies: clients go through the functions below
alter table public.terms_acceptances enable row level security;

-- Whether the caller still has to agree to this version of the terms.
create function public.needs_terms(p_version text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and not exists (
      select 1 from public.terms_acceptances a
      where a.user_id = auth.uid() and a.terms_version = p_version
    );
$$;

-- Records that the caller agreed to this version of the terms.
create function public.accept_terms(p_version text, p_user_agent text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  insert into public.terms_acceptances (user_id, terms_version, user_agent)
    values (auth.uid(), p_version, left(p_user_agent, 500))
    on conflict do nothing;
end $$;

revoke execute on function public.needs_terms(text) from public, anon;
grant execute on function public.needs_terms(text) to authenticated;
revoke execute on function public.accept_terms(text, text) from public, anon;
grant execute on function public.accept_terms(text, text) to authenticated;
