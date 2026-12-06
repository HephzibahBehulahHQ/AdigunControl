# Existing account-function deployment preparation

This recipe updates the **existing** account Edge Function and existing Simulator schema. It does not create a project, add a paid service, change billing, reveal/set secrets, rotate keys or revoke a user. The accompanying package generator is offline and cannot deploy anything.

## Official mechanisms verified

- Supabase CLI `2.67.1` supports deploying one named function with `--use-api` (server-side bundling, no Docker), `--project-ref` and the normal working directory. Official source: https://github.com/supabase/cli/blob/v2.67.1/cmd/functions.go#L136 .
- That CLI defaults JWT verification to true if a function has no explicit configuration. We therefore require actual existing function metadata and preserve its exact boolean in the generated config. Do not copy a blanket `--no-verify-jwt` command. Source: https://github.com/supabase/cli/blob/v2.67.1/internal/functions/deploy/deploy.go#L98 .
- Management API GET `/v1/projects/{ref}/functions/{function_slug}` returns function identity/status/version and optional JWT/import-map configuration. Missing required preservation evidence stops preparation.
- Management API POST `/v1/projects/{ref}/functions/deploy?slug=...` supports multipart source plus metadata. It has no project-secret mutation field. This recipe instead uses the pinned official CLI to avoid implementing a second uploader.
- SQL may be applied through the existing project's Dashboard SQL Editor or approved PostgreSQL migration connection. Supabase's Management API `/v1/projects/{ref}/database/query` exists but is explicitly Beta/experimental; do not silently substitute it for the established migration process.
- Official management OpenAPI: https://api.supabase.com/api/v1-json ; function documentation: https://supabase.com/docs/guides/functions/deploy .

These mechanisms do not themselves require a paid AI token or a plan upgrade. Existing project's quotas/limits still apply; stop on a plan-gate response rather than purchasing anything.

## Required existing access, not yet proved available

1. A Supabase **management** access token with access to the existing project/function, normally provided as `SUPABASE_ACCESS_TOKEN`. A publishable or service-role project API key is not a management deployment token. Never paste tokens into chat, source, commands or logs.
2. Existing function metadata saved privately by an authenticated GET. Do not read project secret values. The package generator requires the exact existing slug/name, ACTIVE status/version, explicit verify_jwt boolean and explicitly absent import map. An existing import map or custom display-name mismatch requires review rather than overwrite.
3. The correct existing project and approved SQL deployment path (owner Dashboard access, or existing database connection/password workflow). SQL deployment access is distinct from the Edge Function's runtime service-role key.
4. For preview, the already-configured exact Access audience and isolated project/test-account configuration. Do not point a writable preview at production users.

AdigunSimulator's current workflow source references `CLOUDFLARE_API_TOKEN` and `HB_PUBLIC_CATALOG_TOKEN`, not a Supabase deployment credential. The GitHub integration returned403 for both repository and environment secret-name APIs. This proves insufficient integration permission, **not** absence of secrets. Admin's separate presence-only probe must not be generalized to every product repository.

## Reviewable preparation and release sequence

1. Preserve before-evidence privately: current function metadata, source/version reference, and fixed read-only checks for expected schema/function names and privileges. No account listing or user action is required.
2. Test the exact Simulator migration against an isolated synthetic database. Local PostgreSQL-WASM acceptance already covers nine source-backed scenarios; independent simultaneous PostgreSQL transaction/race behavior and actual provider acceptance remain additional checks.
3. Apply the reviewed Simulator migration using the existing database owner process. Record its exact migration identity in that process. If manually applied via SQL Editor, reconcile the repository migration history before a future blanket `db push`; never replay unknown-outcome DDL blindly.
4. Generate the offline function package from the reviewed Admin source and private existing-function metadata:

   ```sh
   node platform/admin-account-deployment-package.mjs production /private/existing-function-metadata.json /private/new-exclusive-package-directory
   ```

   Preview uses target `preview` plus `ADMIN_PREVIEW_ACCESS_AUDIENCE` supplied only in the trusted environment. Metadata contains no secret values but remains private. The package includes only index.ts, access.mjs, core service and its two pure/support modules. Destination must not already exist. Config/files are mode600 and directories mode700.

5. **Only after release coordination**, invoke the existing function deployment using the prepared directory and correct existing project, with `SUPABASE_ACCESS_TOKEN` already injected into the trusted environment:

   ```sh
   npx --yes supabase@2.67.1 functions deploy hb-admin-accounts --use-api --project-ref "$SUPABASE_PROJECT_REF" --workdir /private/new-exclusive-package-directory
   ```

   Preview uses only `hb-admin-accounts-preview` and its isolated existing project. Never omit the function name, use `--prune`, run `supabase secrets set`, rotate a key, or create/link a new project as a shortcut. Keep CLI output private; emit only a bounded success/failure receipt. Do not enable debug logging.

6. Read function metadata again: exact slug, ACTIVE, version advanced, verify_jwt unchanged, expected source identity/config. Project secrets were never sent/set/deleted by this process. Do not claim secret-value equality without evidence; the guarantee is that no secret mutation API/command was called.
7. Verify exact capability RPC/version and sanitized product/session reads. Use only isolated synthetic identities for single/all-session acceptance and native next-protected-action denial. Confirm another session and unrelated product access survive single-product revocation.
8. The private UI can deploy independently but must display unavailable until the new backend is actually installed and verified. Existing account pause remains shared-Auth scope; Simulator does not claim product pause.

No provider commands have been executed as part of this preparation. No secrets or new financial commitments are included.
