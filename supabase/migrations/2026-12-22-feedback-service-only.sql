-- Feedback is accepted solely through the allow-listed hosted middleware.
-- Remove old direct REST policies and privileges without touching stored rows.
begin;

alter table public.feedback enable row level security;
drop policy if exists "testers insert their own feedback" on public.feedback;
drop policy if exists "testers read their own feedback" on public.feedback;
revoke all privileges on table public.feedback from public, anon, authenticated;

-- Keep the existing anonymous health/keepalive query functional. With RLS and
-- no SELECT policy, it returns an empty result regardless of table contents.
grant select on table public.feedback to anon;
grant insert on table public.feedback to service_role;
grant usage on sequence public.feedback_id_seq to service_role;

commit;
