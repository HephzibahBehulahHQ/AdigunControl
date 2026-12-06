# Adigun Control

Source repository for the Cloudflare Access-protected admin.hephzibahbehulah.com application. Repository visibility does not grant administrator access.

Build the Admin assets with `node platform/build.mjs` and run the local checks with `node --test platform/*.test.mjs`. Workers.dev and version preview URLs are disabled for both environments.

Run \`node platform/admin-deployment.mjs preview\` or \`node platform/admin-deployment.mjs production\` to generate an unrouted Wrangler configuration. Each Worker has its own Sandbox. Add the \`route\` argument to generate a configuration that attaches that environment’s Admin hostname. Verify Cloudflare Access protection and the required Worker secrets before deploying the routed configuration.

Public marketing pages and individual product deployments use their own repositories.

## Operations roles

Cloudflare Access and the Worker both enforce sign-in. The configured administrator is the Owner. Optional `ADIGUN_ADMIN_ROLES` configuration maps lowercase email addresses to `Operator` or `Viewer`. Operators can use the account and incident views. Viewers can see release evidence and their own session. Legacy tools remain Owner-only. Account access for Operators also requires the role mapping in the account Edge Function.

Preview account writes require an isolated Supabase project. Apply `platform/admin-accounts-schema.sql` there and deploy `hb-admin-accounts-preview` using the preview Access audience. Set `ADIGUN_ISOLATED_PREVIEW_REF` and `ADIGUN_PREVIEW_TEST_ACCOUNT_ID` on that Edge Function, and set `ADIGUN_PREVIEW_SUPABASE_REF` on the preview Worker to the same project reference. The preview function exposes only that test account and its audit records. Leave the Worker setting unset for the existing read-only preview.

Preview validation approvals use the dedicated `ADIGUN_GITHUB_APPROVAL_TOKEN` secret. Scope it to Actions write for AdigunControl only. The executor accepts failed attempts of the Admin validation workflow on the preview validation branch and records each owner decision before contacting GitHub.

## Verified release state — 25 November 2026

- PR #7 is merged as `9c3e38435454ea1ff7197709f472bc68a30a5f1e`. GitHub validation run `45516416913` passed the Admin tests, standalone asset build, and protected-entry checks. The floating Adigun BOT controls are verified in source; this run did not deploy the Admin Worker or verify the live interface.
- The current `wrangler.json` has no route and requires `ADIGUN_ADMIN_EMAIL`, `ADIGUN_ACCESS_TEAM_DOMAIN`, `ADIGUN_ACCESS_AUD`, and `GITHUB_TOKEN`. `platform/admin-deployment.mjs` generates an unrouted configuration by default. Do not attach the production hostname until Cloudflare Access policy and required secrets are verified.
- The security report currently combines the Admin build identity, GitHub branch/release metadata, passive checks of published company routes, Supabase Auth audit events, and Admin action records. It does not ingest Cloudflare Access denials, MFA policy state, geo/device signals, IP reputation, or a vulnerability database; therefore it is not yet a complete SIEM feed.
- The terminal Sandbox is explicitly offline and bounded. It does not provide arbitrary production shell access or internet-based reconnaissance. Keep those capabilities separate from the real, currently verified report sources.
- Local `node --test platform/*.test.mjs` passed 75/75. A local rebuild was not run because `dist-admin/` already exists and `platform/build.mjs` refuses to overwrite it; the existing ignored build identifies older source commit `64edac807d16d36e66efc0a537fb6cb35f8d83e4`. The merged GitHub run is the current build evidence.

## Local checkpoint — not deployed

- The Admin toolbar now reads `/api/admin/security/session`, which verifies the current Cloudflare Access owner session. Its account dot is green only after a verified identity response; a failed check stays unverified.
- The Admin workspace keeps the shared company footer, logo, attribution, and social links. The workspace adds only an icon-only back-to-top control.
- `node --test platform/*.test.mjs` passes 77/77 after these changes. A clean production build and live browser check remain outstanding; do not attach the Admin hostname until the Cloudflare Access policy and required secrets are confirmed.

## Admin interface rebuild

See [docs/ADMIN_REBUILD.md](docs/ADMIN_REBUILD.md) for the shared private shell, source-backed operations views, retained workspace inventory, verification scope and publication boundary. This checkpoint is not a claim that the redesigned Worker is deployed.
