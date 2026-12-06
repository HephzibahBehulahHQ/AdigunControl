# Product account/session adapter

The existing `hb-admin-accounts` Edge Function remains the server-only gateway. Deploying the Cloudflare Admin UI alone does **not** deploy this function or its SQL migrations.

## Fixed scope

- `shared-auth`: existing configured Auth project, registered users and legacy new-login restriction. This can affect more than one product. It is not a product-specific session controller.
- `adigun-simulator`: membership and recorded sessions from `adigun_simulator_private`; enabled only when the deployed `hb_admin_simulator_capabilities` RPC returns the exact supported contract. Product sign-out deletes only Simulator verified membership rows. No Auth user, global Auth session, refresh token or password is changed. Product login pause is unsupported.
- Other source-inventoried products: unavailable until their own native adapters are verified. Cookie-based products do not acquire immediate revocation support from a Supabase logout call.

## HTTP contract

All paths require existing private Admin authorization. Only Owner/Operator can access account APIs. POST requires the existing same-origin gateway check.

- `GET /api/admin/accounts/connectors`: independent connector status, capabilities and `readOnly` / `mutationAvailability`.
- `GET /api/admin/accounts?product=adigun-simulator&page=1`: actual product memberships, separate from shared Auth users.
- `GET /api/admin/accounts/sessions?product=adigun-simulator&user_id=UUID`: sanitized recorded sessions, not online devices or proven-active users.
- `GET /api/admin/accounts/operations?product=adigun-simulator`: product action audit.
- `POST /api/admin/accounts?product=adigun-simulator`: body contains matching product, user_id, action, request_id, reason and exact confirmation. Single action also requires session_id.

Actions and exact confirmation:

- `sign_out_session`: `SIGN OUT SESSION email ON adigun-simulator SESSION full-session-uuid`
- `sign_out_all_sessions`: `SIGN OUT ALL SESSIONS email ON adigun-simulator`

A successful result includes product, request_id, status and revoked_sessions. An unconfirmed error must trigger audit review, never automatic retry with a different action. Reusing an operation ID requires identical actor/product/user/session/action/reason. Owner protection is repeated by the SQL adapter. The product SQL transaction writes the audit and removes membership together.

## Deployment prerequisites

1. Review/apply Simulator migration `20261206180000_simulator_admin_session_adapter.sql` to the correct existing project through its approved database deployment path. It adds compatible audit columns and service-role-only fixed RPCs. It must not be copied to unrelated product projects.
2. Deploy updated `platform/admin-accounts-core.mjs`, `admin-product-account-service.mjs`, `admin-account-session-contracts.mjs`, `access.mjs` and the production/preview Deno entry as the existing Edge Function bundle. Service credentials remain provider-side.
3. Preview writes remain disabled unless the existing isolated-project and exact test-account guards pass. A preview schema in a shared production project is not isolation.
4. Verify capability/list/session contracts and single/all product revocation using isolated synthetic test identities only. Check native next protected action denial, another session preservation and unrelated product access preservation. Do not revoke real users for testing.
5. Release the matching private UI independently after its role/mobile/confirmation review.

No CLI/deployer or database credentials were added. There is no new automatic schema installer, external URL selector, secret reader or billing/subscription change. Local provider mocks/source-boundary tests are not evidence of installed SQL or live PostgreSQL behavior. SQL engine execution and isolated provider acceptance are required before runtime readiness is claimed.

## JWT/cookie limitation

Removing product membership is enforced by Simulator's existing verified-session checks and restrictive cloud-data RLS. Independent JWT consumers may accept an already-issued token until expiry. Existing native account UI refreshes its state on authentication events; this change adds no active heartbeat or forced browser navigation. Local projects remain available. No arbitrary “all products logged out” claim is made.
