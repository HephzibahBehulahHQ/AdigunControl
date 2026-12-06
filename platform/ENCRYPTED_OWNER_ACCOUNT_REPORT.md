# Encrypted owner account report

This manual, main-only workflow performs a narrowly targeted read of the fixed Supabase project `vnckoocsookbaqalybje`. It does not create, delete, pause or revoke accounts, deploy functions, retrieve keys, or change database objects. It uses only the official Beta Management API `POST /database/query/read-only`, with `disable_statement_timeout:false` and no generic-query fallback.

## Owner preparation and inputs

Keep the RSA private key and actual target emails in an owner-only workspace, mode0600. They must never be workflow inputs, repository files, logs or artifacts. Supply only:

- Confirmation `ENCRYPT OWNER ACCOUNT REPORT`.
- One or two distinct lowercase64-hex selectors: SHA256 of `email.trim().toLowerCase() + ':' + nonce` encoded as UTF-8. `fingerprintEmail` implements this locally; do not put real email values in public shell arguments or source.
- A fresh random32-byte nonce encoded as64 lowercase hex characters. Use a fresh nonce for each investigation and retain it privately with the expected source revision.
- The owner's **public** RSA key as SPKI PEM,3072–8192 bits. Fingerprint is SHA256 of canonical SPKI DER.
- Optional audit inclusion. The report can contain at most20 targeted action/time entries in total, never IPs or full audit payloads.

Workflow inputs and selector hashes are public pseudonyms, not guaranteed anonymity against someone who already knows candidate addresses and the nonce. Raw account records remain encrypted. Do not treat hashing alone as protection for identity data.

## Data and privilege boundary

The helper first requires the expected `supabase_read_only_user`, a read-only transaction, Auth schema usage, users-table SELECT permission, all required columns and effective `row_security_active=false`. Unknown role, denied privileges, active/unknown RLS or malformed provider responses produce an **encrypted unavailable report** with a bounded reason code, never an account-absence claim. No reason is exposed in the public receipt. Gate-confirmation booleans are included only inside the encrypted report so the owner can diagnose an unavailable lookup without exposing its metadata publicly. The account-data SELECT independently recomputes the complete visibility guard in the same statement and returns `users_visible` alongside its bounded matching-record JSON. A successful earlier metadata precheck is not sufficient. No service-role escalation or write-endpoint fallback is attempted.

Only matching email/UUID, registration/confirmation/last-sign-in timestamps, anonymous state, ban expiry and a canonical provider label are returned. This does not establish a human's identity or authorship beyond the stored registration evidence. Unknown provider labels become `unknown`. User metadata, password hashes, tokens, IPs and arbitrary raw errors are excluded. SQL target literals accept only validated hex fingerprints/nonce or validated UUIDs. The server may scan its own email column to evaluate fingerprints; it never sends an unfiltered account list to the runner.

Optional audit requires its own SELECT/full-visibility proof. Its own data statement re-proves audit visibility, filters `payload.actor_id` to the matched IDs and caps at20 ordered newest-first (unknown timestamps last). The private query includes actor UUID only for association; output strictly maps known unique UUIDs to `account_1` / `account_2` labels, action and time. Unknown actors or duplicate UUID-to-label mappings make the relevant report unavailable; repeated legitimate events from one actor remain valid. No raw audit actor UUID is included in the report. Unrecognised actions map to `other`. Missing audit visibility stays `unavailable`; it does not imply no events exist. Empty matches mean no exact requested fingerprints were returned, not proof no account exists under another spelling or identity.

## Encryption and private decryption

The allowlisted report is serialized only in runner memory. Its UTF-8 byte length is stored as a4-byte unsigned big-endian prefix, followed by the JSON and random padding to exactly65536 bytes. A new random32-byte AES key and12-byte IV encrypt it with AES-256-GCM. RSA-OAEP with SHA256 wraps that AES key for the owner's public key. AES/plain/padding buffers are cleared after encryption; JavaScript/JSON temporaries cannot be claimed to have deterministic memory erasure.

`reportAAD(request)` returns the exact UTF-8 JSON binding used as **both** GCM AAD and RSA OAEP label:

`{version:1, repository:'HephzibahBehulahHQ/AdigunControl', project:'vnckoocsookbaqalybje', source:sourceSha, nonce, recipientKey:keyFingerprint}`

Use the reviewed module's `reportAAD` locally to avoid serialization ambiguity. Download only from the expected trusted GitHub workflow run and reviewed source revision, and verify the ciphertext-file digest from that run. Public-key encryption is not a producer signature: anyone holding a public key can construct ciphertext. Before decryption, compare envelope source, nonce, algorithm and key fingerprint against the private owner context; do not trust artifact headers as the expected context. Unwrap with the workspace private key, `RSA_PKCS1_OAEP_PADDING`, `oaepHash:'sha256'` and `oaepLabel:AAD`; then authenticate/decrypt AES-256-GCM using the same AAD and envelope tag. Require exactly65536 decrypted bytes and a JSON length at most65532 before parsing. Check the decrypted fixed project/source. Wrong key, nonce, source, key fingerprint or modified ciphertext must fail authentication. A report's `unavailable` state can only be read after decryption.

Only `owner-account-report.enc.json` is written, in a0700 runner directory with0600 file permissions. The artifact has a constant name, no compression and one-day retention; anyone who can download it receives ciphertext only. Public stdout contains only encrypted-preparation confirmation, source revision, public-key fingerprint and ciphertext-file digest, with no user status/count. No report is sent through email/chat. The owner performs any download/decryption privately and should retain only what the investigation needs.

## Verification and release boundary

Unit tests use synthetic `.invalid` addresses and ephemeral keys only. They exercise strict target/key validation, exact read-only route, SELECT/RLS/role uncertainty, output allowlists, optional audit limits, raw-error/oversize redaction, constant encrypted length, wrong-key/nonce/source/tamper rejection and ciphertext-only CLI output. They do not query the provider. Source approval/CI and a separately authorised owner dispatch are required before any real lookup; this implementation alone is not evidence that the official read-only role can read Auth users.
