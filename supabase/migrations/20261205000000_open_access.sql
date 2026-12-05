-- Temporarily remove the access-code requirement: every signed-in user counts as approved.
-- Sign-in is still required, and row-level security still limits users to their own rows.
-- access_codes / approved_users are kept, so the gate can be restored with:
--
--   create or replace function public.is_approved() returns boolean
--   language sql stable security definer set search_path = '' as $$
--     select exists (
--       select 1 from public.approved_users u join public.access_codes c on c.code = u.code
--       where u.user_id = auth.uid() and c.active
--     );
--   $$;

create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null;
$$;
