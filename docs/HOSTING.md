# Hosted test build

`node site/build.mjs` writes `dist/` (explorer at `/`, importer at `/import`); `vercel.json` runs it on Vercel. `middleware.js` gates every page behind sign-in and stays closed (503) until a provider is configured.

**Microsoft 365 (Entra ID)** — the default. Set `M365_TENANT_ID`, `M365_CLIENT_ID`, `M365_CLIENT_SECRET`, `SESSION_SECRET` (32+ random characters), `ALLOWED_USERS` (comma-separated sign-in names) and optionally `PUBLIC_ORIGIN`. The Entra app registration is a single-tenant Web app whose redirect URI is `<origin>/auth/callback`.

When both providers are configured, `/auth/login` shows a Microsoft 365 or Google chooser (`?provider=microsoft` or `?provider=supabase&supabase_provider=google` skips it); with one configured it goes straight to that provider.

**Supabase Auth** — an optional second provider (Google, GitHub, Microsoft, Apple or any OIDC provider Supabase supports). Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, optionally `SUPABASE_SERVICE_KEY` (feedback storage only) and `SUPABASE_ALLOWED_USERS`. Entra stays as the default, so adding Supabase never breaks the existing login. Setup steps and the feedback table are in `docs/SUPABASE.md`.

Gate tests: `npm ci && npm test`.

Local dev of the gate: `npm ci && npm run gate` (needs the Vercel CLI installed globally, for example `npm i -g vercel`; it is not a declared dependency) serves the built site with the middleware at `http://localhost:3210` (port 3000 is often taken), using the project's Development variables from Vercel (nothing is pulled to disk). The Development scope has its own `SESSION_SECRET` and `PUBLIC_ORIGIN=http://localhost:3210`; the Entra app needs `http://localhost:3210/auth/callback` as a second Web redirect URI. Use Chrome or Firefox locally (the session cookie is `Secure`, which they accept on localhost). Working on the apps themselves needs none of this: open the built HTML files as in Quick start.
