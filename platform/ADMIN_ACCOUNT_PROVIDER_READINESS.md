# Read-only account-provider readiness

Manual main-only workflow using the existing `SUPABASE_ACCESS_TOKEN` secret in the owner-configured GitHub environment named `supabase`. Cloudflare publishers keep their separate `cloudflare-production` environment. Missing credentials produce an explicit bounded unavailable receipt before any provider request. This is a management access token, not a project publishable/service-role API key or an AI token. No billing/subscription change or extra package is required.

The inspector has one fixed existing project and account Edge Function. It performs only:

1. GET existing function metadata, preserving the exact JWT/import-map/source identity privately.
2. POST the fixed catalogue-only SELECT to Supabase's dedicated `/database/query/read-only` endpoint, which runs as `supabase_read_only_user` and requires `database:read`. The endpoint is officially Beta. Its documented body is `{query, disable_statement_timeout:false}`; it is **not** the generic write-query endpoint. No fallback is allowed.

Official contract: https://api.supabase.com/api/v1-json (operation `v1-read-only-query`, schema `V1ReadOnlyQueryBody`). The generic query operation instead requires `database:write`, even though it also documents a read_only option; this inspector never calls it.

Additional fixed read-only queries inspect existing migration-history table existence/shape and, only when that shape is compatible, the canonical target-version EXISTS result. Stored migration statements/source are never selected. The receipt distinguishes all-five-adapter-RPCs absent, partial and complete, and all-three-audit-columns absent versus partial. Missing/unknown history blocks later installation; no history table is invented.

The SQL reads schema-qualified PostgreSQL catalogues and fixed-object existence, definition hashes, privilege and migration-version metadata only. It never reads account/session rows, invokes an application RPC, reads secrets, applies SQL, changes JWT verification or deploys a function. Catalogue markers are evidence of presence/permissions, not proof of correct hosted runtime semantics or authenticated acceptance.

Raw metadata is bounded and written mode600 in a mode700 private RUNNER_TEMP directory. Nothing raw is printed or uploaded as an artifact; public logs receive booleans, bounded counts and error codes only. Runner evidence is ephemeral and is not retained after the job. A later installer must re-fetch fresh metadata in its own protected job instead of trusting an old/public artifact.

Local validation covers denied/unknown targets, missing credentials, response limits/redaction, missing/duplicate metadata, privilege gaps and preservation of unknown JWT/import-map states. The exact SELECTs also executed successfully in a local PostgreSQL-WASM read-only transaction using synthetic metadata; a fixture RLS gap was reported as false rather than assumed healthy. No hosted provider request was performed during source preparation.

History shape validation requires the existing ordinary table, text primary-key version, text-array statements and text name columns, with no unhandled non-defaulted required columns. Read-only synthetic PostgreSQL tests covered absent history, compatible history/target version and a blocked extra required column. These checks do not authorize any migration or alter history.

The compatible-history branch also compares only the three fixed Simulator baseline migration versions/names and nonempty-statement metadata. It returns tracked/partial/untracked/name-mismatch booleans. Stored statement values and history names are never returned or printed. Another product’s migration-history table does not prove Simulator uses that tracking process. Missing baseline tracking blocks an installer until a deliberate technical decision is recorded.
