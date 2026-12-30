# Supabase auth and feedback storage

The hosted test build can sign testers in with **Microsoft 365 (Entra ID)**, with **Supabase Auth**
(google, github, microsoft, apple or any OIDC provider Supabase supports), or with both. The gate
fails closed: if neither provider is configured, every page answers `503`.

The Supabase integration is optional and off unless `SUPABASE_URL` and `SUPABASE_ANON_KEY` are set.
Entra stays as the default provider, so adding Supabase never breaks the existing login.

## What the middleware does

`middleware.js` holds the whole flow server-side. The browser never sees the Supabase keys.

1. `/auth/login?provider=supabase&supabase_provider=google` generates a PKCE verifier and challenge,
   stores them in the same httpOnly `op_tx` transaction cookie Entra uses, and redirects to
   `GET <SUPABASE_URL>/auth/v1/authorize` with `provider`, `redirect_to`, `code_challenge` and
   `code_challenge_method=S256`.
2. Supabase redirects to `/auth/supabase/callback?code=…`.
3. The middleware exchanges the code at `POST <SUPABASE_URL>/auth/v1/token?grant_type=authorization_code`
   with the `apikey` header and the `code_verifier`.
4. It confirms the account at `GET <SUPABASE_URL>/auth/v1/user` with the access token, takes the email,
   and checks it against `SUPABASE_ALLOWED_USERS` (or `ALLOWED_USERS` only when the former is unset).
5. It issues the same `op_session` JWT Entra does. The Supabase access and refresh tokens are discarded.

## Set up the project

These steps need your Supabase account; an agent cannot do them.

1. **Create an isolated project.** Use a new project, not an existing one. Note the project URL
   (`https://<ref>.supabase.co`) and the anon public key from **Project Settings → API**.
2. **Enable a provider.** In **Authentication → Providers**, enable Google, GitHub, Microsoft or Apple
   and follow its callback/secret steps. For Microsoft, use the same Entra app registration if you want
   one identity across both.
3. **Add redirect URLs.** In **Authentication → URL Configuration**, add:
   - `<origin>/auth/supabase/callback` (the OAuth redirect)
   - `<origin>/auth/login?provider=supabase` (the entry point)
4. **Create the service role key** (Project Settings → API → `service_role`). It is server-side only.
   Never put it in the browser bundle or the repo.
5. **Set the Vercel environment variables:**
   | Variable | Value |
   |---|---|
   | `SUPABASE_URL` | `https://<ref>.supabase.co` |
   | `SUPABASE_ANON_KEY` | the anon public key |
   | `SUPABASE_SERVICE_KEY` | the service role key (feedback only) |
   | `SUPABASE_ALLOWED_USERS` | comma-separated tester emails (unset uses `ALLOWED_USERS`; empty denies all Supabase testers) |
   | `SESSION_SECRET` | the same 32+ character secret Entra uses |
6. **Apply the feedback migrations** in order: `supabase/migrations/2026-11-07-feedback.sql` and
   `supabase/migrations/2026-12-22-feedback-service-only.sql`, using the Supabase SQL editor. Apply the second migration to existing installations as well.

## Keeping a Free project from pausing

A Free project that gets too little database activity over a week is paused, and Supabase sign-in stops
until someone restores it in the dashboard (Microsoft sign-in is unaffected). A scheduled job
that reads one row from `public.feedback` with the anon key each day usually keeps it active. Supabase
does not guarantee that any particular request pattern prevents pausing, so a paid plan is the only certain fix.

## Feedback storage

The explorer's feedback ledger is local by default. A tester can opt in to copy it to the server; the
app POSTs to `/api/feedback` with the signed-in session. The middleware verifies the session and writes
the rows with the service role key. The JSON request includes `expectedUser`, the verified account
identity captured by the app when loading its ledger. A missing or mismatched identity returns 409
before any write, so an older tab cannot submit one account's feedback under another account's session.

The payload is the ledger only: intent, verdict, note, action names, a client label and a timestamp.
**No design data, coordinates, room names, SSIDs or secrets are included.** The table is append-only.

## Security notes

- The anon key is public by design; the service role key is not. The service role key lives only in
  the Vercel environment, never in the repo or the bundle.
- The allow-list is re-checked on every hosted request, so removing a tester takes effect immediately. Legacy sessions without a provider claim must sign in again. An explicitly empty Supabase list denies all Supabase testers.
- The feedback table accepts writes only from the service role. The anonymous keepalive query has SELECT privilege but RLS exposes zero rows. Authenticated clients have no direct feedback table access.
- The PKCE verifier lives in an httpOnly, SameSite=Lax cookie scoped to `/auth`, for 10 minutes.
- The Supabase session is not trusted directly; the middleware re-issues its own JWT after checking the
  email against the allow-list.
