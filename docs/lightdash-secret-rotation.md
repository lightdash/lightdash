# Rotating `LIGHTDASH_SECRET`

`LIGHTDASH_SECRET` protects everything a Lightdash instance derives from its
root secret: AES-256-GCM ciphertext at rest (warehouse credentials, dbt
connections, SSH keys, embed secrets, OAuth tokens, AI provider keys, and
more), session cookies, app-preview and persistent-download JWTs,
headless-browser HMAC authentication, and the deterministic bcrypt hashes
used to look up personal access tokens and service accounts.

This document describes how to change the active secret without downtime
using the fallback keyring, and every condition that must hold before the old
secret can be removed.

## The fallback keyring

`LIGHTDASH_SECRET_FALLBACKS` holds up to three previous secrets as a JSON
array of strings:

```env
LIGHTDASH_SECRET='the new active secret'
LIGHTDASH_SECRET_FALLBACKS='["the previous secret"]'
```

Behavior:

- **Writes always use the active secret.** New ciphertext, session cookies,
  JWTs, HMACs, and token hashes are produced only from `LIGHTDASH_SECRET`.
- **Reads try the active secret first, then each fallback in order.**
  Persisted ciphertext, session cookies, Lightdash-issued JWTs,
  headless-browser HMACs, and PAT/service-account lookups all accept values
  produced under any configured secret.
- Values are parsed as exact JSON strings: no trimming, no delimiter
  splitting. Secrets containing commas or leading/trailing whitespace
  round-trip unchanged.
- An empty array is valid. Empty-string entries, duplicates (including a
  fallback equal to the active secret), and more than three fallbacks are
  configuration errors that prevent startup.
- If Slack is configured (`SLACK_CLIENT_ID`) and fallbacks are set,
  `SLACK_STATE_SECRET` must be set explicitly. Slack OAuth state is
  deliberately excluded from rotation: pin it to the pre-rotation
  `LIGHTDASH_SECRET` so in-flight OAuth installs keep working, and rotate it
  separately if desired.

Every runtime service consumes the keyring: the API, the scheduler worker,
NATS workers, and any environment that runs migrations, seeds, or maintenance
commands. All of them must be configured identically in each phase below.

## The `rotate-lightdash-secret` command

```bash
# Source checkout (development)
pnpm -F backend rotate-lightdash-secret \
    [--execute] \
    [--batch-size 500] \
    [--table <registry-table>]

# Production container image (no src/ or tsx in the image — run the
# compiled entry with the same env as the app, including
# LIGHTDASH_SECRET, LIGHTDASH_SECRET_FALLBACKS, and the database config)
node packages/backend/dist/scripts/rotate-lightdash-secret/index.js \
    [--execute] [--batch-size 500] [--table <registry-table>]
```

Without `--execute` the command is a report-only dry run. With `--execute` it
re-encrypts fallback-encrypted values with the active secret:

- Every registered ciphertext field is scanned in bounded primary-key
  batches. Rows already encrypted with the active secret are untouched.
  Updates are compare-and-swap (they match both the row identity and the
  original ciphertext); a concurrent modification is recorded as a skip, not
  an error.
- Queued `createProjectWithCompile` jobs (which carry encrypted project
  credentials in the job queue) are re-encrypted only while unlocked, guarded
  against concurrent workers.
- PAT and service-account hashes are classified as active, per-fallback,
  legacy sha256, or unknown. The command never rewrites token hashes: the
  plaintext token is not stored and cannot be re-hashed offline. Instead,
  tokens **re-key on use** (see below). Every token still hashed under a
  fallback is listed with its owner, last use, expiry and description, so
  operators know which credentials have not migrated yet. Expired tokens are
  listed but do not block removal.
- Signed download links are not scanned or reported: a link stops working
  once the secret that signed it is no longer in the configured secrets.
  Links are time-bounded (default expiry 3 days via
  `PERSISTENT_DOWNLOAD_URL_EXPIRATION_SECONDS`, with per-channel
  `_EMAIL`/`_SLACK`/`_MSTEAMS` overrides that may be configured longer),
  so the time-based removal gate below covers them.
- Unreadable values (decryptable by no configured secret) are reported with
  their primary keys, never modified or deleted, and cause a non-zero exit
  after the full report completes.

### Registered ciphertext

The command re-encrypts these fields (`registry.ts`). Tables absent on an
instance (EE-only or dormant) are skipped.

| Table | Columns |
| --- | --- |
| `credentials` | `encrypted_secrets` |
| `credential_token_state` | `encrypted_refresh_token` |
| `organization_snowflake_agent_clients` | `encrypted_client_secret` |
| `ai_service_account_credentials` | `encrypted_credentials` |
| `projects` | `dbt_connection` |
| `warehouse_credentials` | `encrypted_credentials` |
| `warehouse_connections` | `encrypted_credentials` |
| `organization_warehouse_credentials` | `warehouse_connection` |
| `user_warehouse_credentials` | `encrypted_credentials` |
| `project_dbt_sources` | `dbt_connection` |
| `warehouse_connect_codes` | `encrypted_credentials` |
| `ssh_key_pairs` | `private_key` |
| `github_app_installations` | `encrypted_installation_id` |
| `gitlab_app_installations` | `encrypted_installation_id` |
| `linear_app_installations` | `encrypted_installation_id`, `encrypted_access_token`, `encrypted_refresh_token`, `encrypted_linear_client_secret` |
| `jira_app_installations` | `encrypted_oauth_client_secret`, `encrypted_access_token`, `encrypted_refresh_token` |
| `git_user_credentials` | `encrypted_auth_token`, `encrypted_refresh_token` |
| `user_oauth_grants` | `encrypted_refresh_token` |
| `organization_sso_configurations` | `config` |
| `embedding` | `encoded_secret` |
| `managed_agent_settings` | `service_account_token` |
| `mobile_push_installations` | `encrypted_device_token`, `encrypted_push_to_start_token` |
| `ai_agent_live_activities` | `encrypted_push_token` |
| `ai_mcp_server_credential` | `encrypted_credentials` |
| `ai_organization_settings` | `encrypted_provider_api_keys` |
| `ai_organization_provider_credential` | `encrypted_config` |
| `external_connection_secrets` | `encrypted_payload` |
| `external_source_credentials` | `encrypted_refresh_token` |
| `dbt_cloud_integrations` | `service_token` (dormant legacy field) |

Every other `bytea` column is declared non-secret in
`NON_SECRET_BINARY_COLUMNS`, and a real-schema test fails when a column is
in neither list.

Not covered, by design: short-lived ciphertext held in the session store
during an OAuth install (Jira and Linear client secrets, pending Google live
source tokens). It is written with the active secret, read back within the
same browser flow, and expires with the session; an install in flight across
fallback removal must be restarted.

### Token re-key on use

PAT and service-account hashes are `bcrypt(token, salt derived from the
secret)`, and the plaintext is never stored. When a token authenticates
through a fallback-secret hash or a legacy sha256 hash, the request rewrites
its stored hash to the active-secret hash:

- The update is a compare-and-swap on the previous hash value. A concurrent
  re-key, rotation or revocation wins; the request still authenticates.
- It is best-effort: a failed update is logged and never fails the request.
  The token keeps verifying through the fallback and retries on its next use.
- Lookups that miss on the active hash query the active and every fallback
  hash together, so a token re-keyed by a concurrent request between the two
  lookups still matches.
- With the PAT session cache enabled (`EXPERIMENTAL_CACHE`), a cached token
  skips the lookup for up to 30 seconds and re-keys on the next uncached use.
- During the mixed-replica window of a rollout, replicas with opposite
  orderings may re-key a token back and forth. Both hashes verify on every
  replica, and the token settles on the new secret once the rollout
  completes.

Tokens used at least once while the old secret is still a fallback migrate
themselves. Tokens **not used during that window** cannot be migrated: they
must be reissued (rotated by their owner) or revoked before the fallback is
removed, or they stop working.

The command prints an explicit blocker list. **A successful exit does not
mean the old secret can be removed** — only an empty blocker list plus the
time-based gates below mean that.

## Normal rotation runbook

### Phase 0 — preparation

1. Deploy a keyring-capable release to every service while keeping the
   current secret active and configuring no fallbacks.
2. If Slack is configured, set `SLACK_STATE_SECRET` explicitly to the current
   `LIGHTDASH_SECRET` and complete that rollout before configuring any
   fallback.
3. Configure the **proposed new secret as the first fallback** of the current
   active secret, and roll every service:

   ```env
   LIGHTDASH_SECRET='old secret'
   LIGHTDASH_SECRET_FALLBACKS='["new secret"]'
   ```

   This phase changes no writes; it proves every replica consumes keyring
   configuration and can read material produced under either secret.

### Phase 1 — active-key rollout

4. Atomically swap the ordering so the new secret is active and the old
   secret is the fallback:

   ```env
   LIGHTDASH_SECRET='new secret'
   LIGHTDASH_SECRET_FALLBACKS='["old secret"]'
   ```

5. Roll every API replica, scheduler worker, NATS worker, and
   migration/maintenance environment. During the mixed-replica window both
   orderings read each other's output.
6. Record the timestamp at which the **final old-active replica stopped**.
   Do not run the migration command in execute mode before this point.

### Phase 2 — convergence

7. Run the maintenance command: dry run, then execute, then dry run again.
   Repeat after any run that reports concurrent skips or when new
   fallback-encrypted work appears (for example a queued project creation
   from just before the rollout).

### Phase 3 — old-secret removal gates

Remove the old fallback only when **all** of the following hold:

- The final dry run reports **zero fallback-encrypted ciphertext**, **zero
  unreadable ciphertext**, **zero concurrent skips**, and **zero eligible
  fallback-encrypted queued jobs**.
- **Zero unexpired PAT or service-account hashes** are classified under
  the old fallback. Active tokens re-key on their next use; the dry run lists
  the ones that have not, with owner and last use. Contact the owners, or
  reissue (rotate) or revoke those credentials, and record the decision. A
  token whose hash still depends on the old secret stops working the moment
  the old secret is removed.
- At least the configured session-cookie lifetime (`COOKIES_MAX_AGE_HOURS`,
  default 24h) has elapsed since the rollout-completion timestamp, so no
  valid session cookie signed with the old secret remains.
- At least one hour has elapsed since the rollout-completion timestamp, so
  every app-preview JWT signed with the old secret has expired.
- Signed download links minted before the rollout have either expired or
  their breakage is explicitly accepted: a link stops working the moment
  the secret that signed it leaves the configured secrets. The waiting
  period is the **largest configured expiration** across
  `PERSISTENT_DOWNLOAD_URL_EXPIRATION_SECONDS` and its
  `_EMAIL`/`_SLACK`/`_MSTEAMS` overrides (default 3 days) — check the
  instance configuration rather than assuming the default.

Then remove the fallback, roll every replica, and run a final steady-state
dry run to confirm nothing regressed.

### Rollback

While both secrets remain configured, rollback is a pure ordering swap: make
the old secret active and the new secret the fallback. Both orderings read
each other's output, so this is safe at any point before the fallback is
removed. If new-active ciphertext was already written or migrated, keep the
new secret configured as the fallback and rerun the maintenance command to
converge back toward the restored old active secret before removing the new
one.

## Compromised-secret rotation

When the old secret must be retired as fast as possible:

1. Complete the active-key rollout immediately (phases 0–1 compressed;
   phase 0 step 3 can be skipped if the fleet is known to run a
   keyring-capable release).
2. Run the maintenance command in execute mode as soon as the last
   old-active replica stops — do not wait for natural convergence.
3. Rotate or revoke every PAT and service account still classified under the
   compromised fallback.
4. Decide explicitly which time-based artifacts to preserve. Waiting the full
   session lifetime keeps users logged in but extends the window in which a
   stolen old secret can forge session cookies; removing the fallback early
   logs those sessions out. The same tradeoff applies to signed download
   links.
5. Remove the compromised fallback and roll every replica.

The command remains report-only toward credentials in this scenario:
revocation is an operator action through the normal credential-management
surfaces.

## Notes for operators

- The PAT session cache keys entries by the active secret, so cached entries
  from before the rollout simply miss after it; no cache flush is needed.
- A credential whose hash still derives from the old secret pays an extra
  hashing round on its first authentication after the rollout, then re-keys
  to the active secret.
- Legacy sha256 token hashes (from very old Lightdash versions) do not
  depend on `LIGHTDASH_SECRET`. They are reported separately and do not
  block removal; they keep verifying regardless of rotation and re-key to
  the active secret on use.
- Embed JWTs are signed with per-project embed secrets and are unaffected,
  except that the stored embed secret itself is registered ciphertext and is
  migrated by the command like any other field.
- Dev tooling that mirrors the backend encryption (`sdk-test-app`,
  `scripts/dev-github-reconcile.cjs`, `scripts/k8s-dev/reconcile-github.cjs`)
  reads a single secret and should be pointed at the active secret after a
  rotation.
