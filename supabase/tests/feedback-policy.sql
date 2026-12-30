\set ON_ERROR_STOP on
-- Run only against an empty disposable database (CI uses a fresh PostgreSQL service).
create role anon;
create role authenticated;
create role service_role bypassrls;
\ir ../migrations/2026-11-07-feedback.sql
-- Simulate Supabase's default public-schema table privileges.
grant all on public.feedback to anon, authenticated, service_role;
grant usage on sequence public.feedback_id_seq to anon, authenticated, service_role;
insert into public.feedback (user_email, intent) values ('fixture@example.invalid', 'synthetic');
\ir ../migrations/2026-12-22-feedback-service-only.sql
\ir ../migrations/2026-12-22-feedback-service-only.sql

set role authenticated;
set request.jwt.claims = '{"email":"fixture@example.invalid"}';
do $$
begin
  begin
    insert into public.feedback (user_email) values ('fixture@example.invalid');
    raise exception 'Direct authenticated INSERT unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.feedback;
    raise exception 'Direct authenticated SELECT unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role anon;
do $$
begin
  if (select count(*) from public.feedback) <> 0 then
    raise exception 'Anonymous keepalive exposed a row';
  end if;
  begin
    insert into public.feedback (user_email) values ('fixture@example.invalid');
    raise exception 'Direct anonymous INSERT unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role service_role;
insert into public.feedback (user_email, intent) values ('fixture@example.invalid', 'service');
reset role;
do $$
begin
  if (select count(*) from public.feedback) <> 2 then
    raise exception 'Migration lost data or service-role write was not stored';
  end if;
end $$;
