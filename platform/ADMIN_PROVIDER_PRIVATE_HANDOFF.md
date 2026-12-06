# Same-job private provider packet handoff

The first-install controller in `admin-provider-install.yml` owns the complete sequence. The obsolete prepare-only workflow has been retired: preparing a packet in a completed runner cannot install it in a different job.

The transport module has no Supabase client, SQL executor or provider credential. After the controller's metadata gates pass, it creates an ephemeral RSA recipient. Only its public key and exact run/source/attempt context are uploaded. The private key remains in a private runner directory.

The coordinating agent verifies that context and seals the immutable canonical migration locally. Only ciphertext is written to the run-specific handoff branch. The live job validates the context and canonical hash, writes the private packet with mode600, and destroys its ephemeral private key. Plaintext is never published in source, artifacts or logs.

Provider application and synthetic acceptance happen later in that same job through the separately reviewed installer. A transport receipt alone is not deployment evidence. See `ADMIN_PROVIDER_INSTALLER.md` for the guarded sequence and cleanup boundaries.

This is a first-install process, not an ordinary upgrade command. It stops when an adapter is already present. Use the read-only provider inspection workflow to inspect an installed adapter; do not reapply the initial migration or repair unrelated migration history.
