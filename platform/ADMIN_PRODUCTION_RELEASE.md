# Existing Admin production Worker publisher

Manual workflow only. This controller updates the existing `adigun-control` Worker using the exact source SHA currently active on protected preview. It does not publish product Workers or apply account-provider migrations.

The controller executes from current main. Its separate accepted-source checkout must match the live preview `workers/tag`; its Git HEAD, tests and generated build identity are checked. Build/test subprocesses receive no Cloudflare/GitHub deployment tokens. A pipeline-only controller update therefore need not change the source being promoted.

Before activation, both target profiles must match existing binding/migration/container metadata and distinct namespaces. Production configuration retains only its existing Sandbox class/migration, excluding the preview approval ledger and preview isolation variables. The pinned Wrangler4.158.0 command uses `deploy --containers-rollout=none --no-autoconfig --tag SOURCE_SHA`, preceded by a local dry run. This reuses container metadata; it is not a cloud-staged version or container build.

Known Admin domains/routes, binding identities/plain configuration/secret names, container references/application configuration, subdomain flags and active versions are compared around the release. Preview must remain unchanged, production must activate the exact source tag, and unauthenticated protected paths on both hosts must redirect to Access. No DNS/domain/route mutation commands or secret mutation APIs are added. Existing preview and production workflows share the existing release concurrency lock.

Failures distinguish a local dry-run failure from possible activation and never trigger a deploy retry or rollback. Raw provider/CLI/test/build logs stay under private RUNNER_TEMP; only bounded receipts are printed.

Remaining evidence limits are preserved in successful receipts: authenticatedOwnerAcceptance is required, live asset metadata is not inferred, and publicationReady remains false. An Access redirect and resource-preservation check are not an authenticated acceptance test. Supabase account/session functionality remains unavailable until its independent provider prerequisites are deployed and verified.

No production activation was performed while preparing this controller.
