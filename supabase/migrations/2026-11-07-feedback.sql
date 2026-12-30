-- Feedback storage for the hosted test build.
--
-- The explorer keeps a local feedback ledger in the browser. When the tester opts in, the app copies
-- that ledger to the server, which writes it here with the Supabase service role key. The row carries
-- the signed-in tester's email (set by the server from its own session, never from the client) and the
-- ledger fields: intent, verdict, note and the names of the actions offered and applied.
--
-- No design data, no coordinates, no room names and no SSIDs are stored. The ledger is a product
-- feedback record, not a survey.
--
-- Apply with: supabase db execute --file supabase/migrations/2026-11-07-feedback.sql
-- (or paste into the SQL editor in the Supabase dashboard).

create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  user_email text not null,
  intent text not null default '',
  verdict text not null default '',
  note text not null default '',
  actions text[] not null default '{}',
  applied text[] not null default '{}',
  client text not null default '',
  at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists feedback_user_email_idx on public.feedback (user_email);
create index if not exists feedback_at_idx on public.feedback (at desc);

alter table public.feedback enable row level security;

-- The service role bypasses RLS, so these policies are defence in depth for the anon/authenticated
-- roles. They key on the email claim Supabase puts in the JWT.
create policy "testers read their own feedback"
  on public.feedback for select
  using (user_email = (current_setting('request.jwt.claims', true)::json ->> 'email'));

create policy "testers insert their own feedback"
  on public.feedback for insert
  with check (user_email = (current_setting('request.jwt.claims', true)::json ->> 'email'));

-- No update or delete: the ledger is append-only by design.
