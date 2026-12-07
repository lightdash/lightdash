# Adding and operating feature flags

Internal implementation and rollout guide for engineers and reviewers. Use one
resolver for Console-managed Cloud rollouts and self-hosted ENV configuration.
Flag enablement does not replace authorization or supply infrastructure/credentials.

## Required implementation pattern

1. Register a stable ID in `FeatureFlags` or `CommercialFeatureFlags` in
   [featureFlags.ts](../packages/common/src/types/featureFlags.ts). Describe its
   purpose and decide whether rollout is per user, organization, or deployment.
2. In backend services, call the injected `FeatureFlagModel.get` or
   `FeatureFlagService.get`. Do not implement a rollout gate by reading
   `process.env`, `enabledFeatureFlags.has(...)`, or `NODE_ENV` directly.
3. In the frontend, use `useServerFeatureFlag`, which reads the resolved backend
   value. Do not independently resolve ENV or read PostHog flags for this feature.
4. Gate every backend entry point that needs the feature: direct API calls,
   background work, provisioning, queries, and access to existing cached results
   where applicable. Hiding UI is not backend enforcement.
5. Preserve normal permissions and tenant isolation. A flag grants availability,
   not organization-admin privileges or access to another organization's data.
6. Review preview defaults and infrastructure prerequisites; see
   [preview feature flags](preview-feature-flags.md). Preview success alone does
   not prove Console-only production enablement works.

Backend example inside an authenticated service (after validating the target
organization and the caller's normal permissions):

```ts
const { enabled } = await this.featureFlagModel.get({
  user,
  featureFlagId: FeatureFlags.MyFeature,
});
if (!enabled) {
  throw new ForbiddenError('This feature is not enabled');
}
```

Frontend example (replace the illustrative ID with the registered flag):

```tsx
const flag = useServerFeatureFlag(FeatureFlags.MyFeature);
const enabled = flag.data?.enabled === true;
```

Use the same rollout scope across entry points. For a user-scoped flag, pass the
actual authenticated user and organization. For an organization-scoped background
or warehouse operation, resolve the resource's organization through the shared
resolver; do not fabricate a user UUID or silently fall back to an instance-wide
check because an actor is unavailable. Document whether personal overrides are
supported. Never accept the target organization from an unvalidated request body.

Do not add a per-feature ENV variable or special handler just to support
self-hosting: the generic ENV lists already provide that. Operational configuration
(storage endpoints, credentials, provider availability) can remain ENV-backed,
but its validation is separate from the rollout decision. A custom resolver
handler is an exception that needs an explicit reason, documentation of whether
Console overrides apply, and matching UI/backend tests.

## Resolution and precedence

The source of truth is
[FeatureFlagModel.resolve](../packages/backend/src/models/FeatureFlagModel/FeatureFlagModel.ts),
not the caller. For ordinary production resolution:

1. `LIGHTDASH_ENABLE_FEATURE_FLAGS` forces the flag on.
2. Otherwise, `LIGHTDASH_DISABLE_FEATURE_FLAGS` forces it off.
3. Otherwise, a registered per-flag handler decides, if present. Some handlers
   consult the database; others short-circuit it. Inspect the specific handler.
4. Otherwise, the database resolves user override → organization override →
   instance default; an absent value resolves off.

**Enable wins if both ENV lists contain the same ID.** Do not rely on ambiguous
configuration. To force a flag off, remove it from the enable list and put it in
the disable list. A Console override cannot defeat an ENV force-on in production.
Legacy per-flag ENV settings mapped by `LEGACY_ENABLE_ENV_VARS` and
`LEGACY_DISABLE_ENV_VARS` also participate; check them when diagnosing a conflict.
The current generic resolver does not fall back to PostHog.

Preview exception: when a flag is forced on by ENV or curated preview defaults,
the resolver consults stored user/org overrides first so QA can turn it off.
An ENV-disable without an ENV-enable still takes precedence. Keep tests with
`previewFeatureFlags.enabled = false` for production behavior.

## Console: Cloud organization rollouts

Lightdash staff manage database flags at [Console](https://console.lightdash.com).
Console writes `feature_flags` and `feature_flag_overrides` in the target
deployment's application database; it does not set pod environment variables.

1. Deploy the code that registers and consumes the flag.
2. Find the flag in Console and select the intended deployment/organization.
3. Prefer an organization override for a targeted organization rollout. Use a
   user override only when the feature explicitly supports user-scoped rollout.
   An instance default affects other organizations sharing that database.
4. Confirm no ENV enable/disable or custom handler overrides the Console choice.
5. Enable, refetch the UI flag, and exercise the actual backend action. Then
   disable and verify the backend rejects the action as intended.

Deleting an override means “fall back,” not “off.” Use an explicit off override
when that is the intended state, subject to the precedence above. Manage flags
through Console's audited workflow rather than ad-hoc SQL.

## Self-hosting: ENV configuration

Self-hosters do not need access to the internal Console. They can set the generic
comma-separated lists in their deployment configuration:

```ini
LIGHTDASH_ENABLE_FEATURE_FLAGS=my-feature,another-feature
LIGHTDASH_DISABLE_FEATURE_FLAGS=third-feature
```

These example IDs are placeholders: use exact registered IDs supported by the
installed version. Preserve existing entries. ENV enablement is deployment-wide,
not an organization isolation boundary. Apply it consistently to API and worker
processes that evaluate the feature, then redeploy/restart those processes.
Enabling a flag does not configure missing storage, credentials, or other required
services. Do not enable preview flag-management endpoints on production merely
to expose a self-hosted toggle UI.

For a temporary Cloud ENV workaround, record its removal: once the normal
Console-controlled path is deployed, remove the forced ENV setting and restart
so Console can turn the feature off again.

## Refresh, caching, and restart expectations

- The standard backend `FeatureFlagModel.get` does not cache database flag
  values; a subsequent database-backed resolution sees a committed Console change.
  Do not capture the resolved boolean at service construction or add a separate
  feature cache without a documented invalidation strategy.
- ENV sets are parsed at startup; changing a deployment configuration requires
  a process rollout. Mixed old/new pods can briefly disagree during rollout.
- `useServerFeatureFlag` uses React Query with `refetchOnMount: false`.
  A page can keep an older value until refetched. For in-app context changes,
  use the existing `refetchFeatureFlags(queryClient)` helper; an external Console
  change may require a page reload/refetch. Do not promise immediate UI refresh.
- Disabling a flag does not undo completed writes, cancel every in-flight job,
  erase downloaded data, or revoke already issued signed URLs. Define the
  cancellation/recheck boundary where that matters.

If the UI appears but the API says “not enabled,” compare the resolver, target
scope, ENV precedence, deployed version, and actual backend response before
attributing it to caching or advising a restart.

## Required tests and review checklist

For a default-off flag with no special handler, test production-mode resolution:

| Configuration                          | Expected                                   |
| -------------------------------------- | ------------------------------------------ |
| No ENV or DB enable                    | Off; existing non-feature paths still work |
| Console organization on, no ENV        | UI and backend action enabled for that org |
| Different organization, no enable      | Off; no cross-org data access              |
| Console organization off, no ENV       | UI/action disabled after refetch/recheck   |
| ENV enable, no DB row                  | On; self-hosting does not require Console  |
| ENV disable, Console on, no ENV enable | Off                                        |
| Both ENV enable and disable            | On, matching standard resolver precedence  |

Also verify:

- Enable → disable → enable on the same running service/client, without restart.
- Non-admin/unauthorized and cross-org requests stay denied while the flag is on.
- Existing projects, cached results, workers, and direct API calls follow the same
  intended gate; preview behavior is covered separately.
- Test the actual resolver with DB fixtures (or a narrowly mocked DB), not only
  a stubbed `enabled: true` result or a mocked authorization helper.
- At least one API/UI smoke test uses Console-style DB enablement **with ENV
  enable unset and preview defaults disabled**. Check the action, not only the menu.
- Document untested live paths and temporary ENV workarounds in the PR.

## Code references

- [Flag registration](../packages/common/src/types/featureFlags.ts)
- [Resolver and database lookup](../packages/backend/src/models/FeatureFlagModel/FeatureFlagModel.ts)
- [Service wrapper](../packages/backend/src/services/FeatureFlag/FeatureFlagService.ts)
- [ENV parsing](../packages/backend/src/config/parseConfig.ts)
- [Frontend hook and refetch helper](../packages/frontend/src/hooks/useServerOrClientFeatureFlag.ts)
- [Resolver tests](../packages/backend/src/models/FeatureFlagModel/FeatureFlagModel.test.ts)

The internal analytics incident is the counterexample: the UI used the standard
resolver while its backend checked only ENV. Enabling Console made the menu
visible but could never enable the API. An ENV workaround can restore availability;
the proper fix is to use the standard resolver across entry points.

## AI conversation images

`ai-thread-images` is off by default on Cloud, self-hosted instances and previews.
It resolves through a config handler that needs an uploads bucket (below). Prefer
Console organization overrides; standard user overrides and the generic self-hosted
ENV lists also apply.
The upload action and new image context items are gated on the backend, and the
composer uses the server-resolved flag. Existing text attachment routing is unchanged.

The first version supports regular browser chat with a specific agent: first and
follow-up prompts in one conversation. Auto-routing and comparison composers ask
users to choose an agent or start a single conversation before attaching images;
these paths cannot await one definitive attachment claim. Deep research cannot
consume an image-bearing draft. Urgent steering sends text immediately and leaves
images unsent for the next normal message. Image submission failures keep the draft
and local previews; successful claims release local previews. History shows metadata,
dimensions, not downloadable images or persisted thumbnails.

Enable only after every API/worker pod and browser bundle supports `thread_image`.
Reload existing browser tabs before use. Older readers cannot load image-bearing
threads, so after activation rollback must use compatible code or a forward fix,
not the pre-feature version. Console changes affect subsequent backend resolutions;
the composer needs a flag refetch or page reload. ENV changes need a process restart.

Images additionally require a private, durable `UPLOADS_S3_BUCKET`: without one the
flag's handler resolves it off, whatever is stored for the organization, and the
purgeable exports-bucket fallback is refused. Forcing the flag on with
`LIGHTDASH_ENABLE_FEATURE_FLAGS` skips the handler, so the composer offers images
and the server refuses the upload. The bucket uses the base S3 endpoint and credentials. The
scheduler must run even while the flag is off. Images are kept for as long as their thread exists. Deleting the thread,
by hand or through thread retention, removes its images; physical deletion is
asynchronous and retried in bounded batches. Unsent uploads expire after 24 hours.
An independent cleanup ledger survives thread, prompt and organization deletion.
Unreferenced objects have a one-hour grace period for interrupted uploads.
Operators must ensure bucket versioning/noncurrent-object retention does not retain
deleted image versions. Disabling the flag stops new
attachments, not historical replay or cleanup, and does not erase completed writes.

The final serialized model request is measured after provider image encoding,
including system instructions, tools and conversation history. Image-bearing
request ceilings are 32 MB for direct Anthropic, 512 MB for direct OpenAI, and a
conservative 20 MB for custom OpenAI/Anthropic gateways, Google, Vertex, Bedrock,
Azure and OpenRouter (decimal MB). Unknown
routes and gateways may impose lower limits; these application ceilings do not
promise route compatibility. Text-only requests are not subject to this guard.
An over-limit conversation must remove unsent images or start a new thread.
Streaming or multipart provider bodies are not buffered or measured; a one-time
server warning identifies that transport gap. Current language-provider request
serialization is covered by tests.
See [Claude request limits](https://platform.claude.com/docs/en/api/overview#request-size-limits),
[Gemini inline requests](https://ai.google.dev/gemini-api/docs/image-understanding)
and [OpenAI image inputs](https://developers.openai.com/api/docs/guides/images-vision).

The server identifies an image by its leading bytes before decoding it, then always
re-encodes it in its own format, so no metadata block (EXIF, XMP, IPTC, colour
profile, comments) or appended data reaches the bucket or the model. PNG and
lossless WebP keep their pixels exactly. JPEG and lossy WebP are re-encoded at
quality 92, stepping down to 85 then 75 only when the result would exceed the size
limit. Malformed images may need re-saving before upload.

Application limits are 3 MiB and a 2560-pixel longest edge per uploaded image,
and 5 images per prompt. A thread has no image limit of its own; every image is
replayed each turn, so a long thread is bounded only by the request-size
guard on the model call. Browser input
limits are 10 MiB and 40 megapixels, checked from headers before decoding and again
on the oriented bitmap. Backend decoding and validation remain mandatory. These are application limits, not universal provider limits.

A user may start 30 uploads a minute. Images are counted from the cleanup ledger,
so deleting an upload does not free its slot. One image per user is checked and
decoded at a time on each backend process, and more than 10 waiting uploads from
one user are refused. A missing uploads bucket is reported as a storage error, not
as a missing image; if the bucket is unset after images exist, conversations carry
on and the agent is told those images are unavailable. Title generation never reads
image bytes.
Preserve screenshot labels: proportional downscaling, no cropping/upscaling, no
lossy fallback for PNG. Image bytes must not be recorded in model input telemetry
or exception payloads; cost and audit metadata remain available.

Both Sentry tracing modes exclude incoming bodies across the entire thread-files
upload prefix, including documents. Parsed raw bytes move into request-identity
private custody before JSON/error middleware; controllers read them through an
accessor, preventing Express error capture from reintroducing the body. Browser
upload requests also opt out of network-history payload capture. Other request-body
capture is unchanged. Operations follow-up: separately assess global customer query
body capture; do not treat this narrow upload control as global body redaction.

Existing text/CSV follow-ups, outside this image rollout: homepage Auto navigation
carries only prompt text and loses attachment context; comparison conversations
reuse claim-once document IDs; and rejected mixed-image submissions retain CSV
source ownership even while the draft remains. Those legacy routing/ownership
semantics are not redesigned here. Validate browser clipboard/encoding behavior,
model vision support and gateway image forwarding before enabling an organization.

## Pre-aggregates

Pre-aggregates are not behind a feature flag. They are on for every
organization when the instance has a licence, `PRE_AGGREGATES_ENABLED=true` and
pre-aggregate results storage. Preview mode, `LIGHTDASH_ENABLED_FEATURE_FLAGS`
and Console overrides have no effect on them. See
[Enablement](pre-aggregates/CONTEXT.md#enablement).

## Agent identity

`agent-identity` enables organisation identity rules for each warehouse type and
their API, My agent identity, and the connect gate in AI chat. My agent identity
has Agent connections and Warehouse sign-ins tabs. With no connections and no
list error, it shows warehouse sign-ins alone. The same flag gates Snowflake
agent sign-in, BigQuery shared agent accounts, AI access checks, warehouse
capabilities and marker tests. Disabled warehouse identity routes return a typed
`FeatureNotEnabledError` with HTTP 403. Approval returns
`AgentConnectionApprovalError` with code `agent_identity_disabled` and HTTP 403.
The owner list and revoke APIs make no flag check.

Agent connection approval requires the flag for both the person and organisation.
Approval is review-only: it creates no connection, code or token.
An agent connection limits requests using its credential; it does not isolate
[local CLI programs](../packages/cli/README.md#scoped-cli-credentials).

Snowflake rules select **The person**, **The person's agent sign-in** or
**Shared agent account**.
BigQuery rules select **The person** or the **Shared agent account** saved on
each project connection. Both actor rows use the same rule. Service accounts
cannot use a personal Snowflake agent sign-in.

Required rules refuse queries when the selected identity is missing. Optional
rules fall back to the user's credentials when it is missing. A saved BigQuery
shared agent account that cannot sign in always refuses the query. Its queries
bypass result caches and pre-aggregates, carry the agent label, and disable the
BigQuery query cache. Replacing its credentials invalidates prior result
provenance.

During a rolling deploy, new pods read per-type rules. Old pods read the legacy
Snowflake switch. Rule writes keep that switch in sync with a required Snowflake
agent sign-in rule. BigQuery slot rules take effect on new pods.

The flag is off by default outside previews and uses the standard resolver with
no custom handler. Preview defaults enable it. Use organisation overrides for
Cloud rollouts; standard user overrides also apply. Self-hosted instances can
use the generic ENV lists and precedence described above.

Snowflake agent sign-in also needs an Enterprise licence and a second Snowflake
OAuth security integration with `IS_AGENTIC = TRUE`. An organisation admin saves
the client on Organization settings → Agent identity. Warehouse administrators manage
restricted session scopes and masking policies in Snowflake. The app does not
configure data access.

Each sign-in and token refresh checks agent activation with the new token. Each
new AI connection checks activation again and disables cached results. A failed
check refuses the connection. AI and dashboard credentials use separate rows and
client cache entries. Credential selection follows the organisation's
Snowflake identity rule.

Console changes apply to the next backend flag resolution. Reload or refetch the
page to update the UI. ENV and OAuth configuration changes need a process
restart. Disabling the flag preserves saved credentials and restores normal query
identity. It does not cancel queries in progress or revoke Snowflake tokens.

### Preview shared agent accounts

With `agent-identity` enabled, a preview with a parent project uses the parent's
shared agent account. The original connection matches the parent's original
connection. Additional connections match by name and warehouse type.
The preview ignores its stored account. Save and Test with submitted credentials
are refused. The Agent identity page shows the inherited account read-only.
Test checks the parent's account against the preview's connection. A preview
without a parent keeps its own account.

When the rule requires a shared agent account and the parent has none for the
matching connection, agents are refused on the preview. The page links to the
parent's Agent identity settings.

An inherited account's query failure keeps the warehouse error message.
Postgres and Redshift SQLSTATE `42501`, Trino `PERMISSION_DENIED`, and ClickHouse
code `497` or type `ACCESS_DENIED` add this guidance before it:
"This preview uses the parent's shared agent account, which can't read this
preview's data. Ask an admin to grant it access."
These checks use structured error fields. They do not match message text.
BigQuery, Snowflake, Databricks and Athena do not receive this guidance.
Authentication failures retain their existing handling. Other query failures
retain their original messages.

### Agent capability policy

The capability-policy API and `AgentPermissionService` resolve `agent-identity`
for the target organization only, without a user override. A missing policy
means no restrictions. Saving a capability list restricts agents; resetting
clears the organization list. Disabling the flag preserves the saved policy
and makes the permission service return `off` without new checks.

Agents start from everything the person can do. `allowedCapabilities` narrows
it when it is not null. A project's own policy replaces the organization list
for that project. Roles, including custom roles, carry no agent capabilities.
An empty saved list refuses agent turns on every covered surface. MCP owns
Agents over MCP and Allow content changes via MCP; neither setting limits
in-app, Slack or OAuth API operations.
Raw SQL for agents needs the person's own permission and the raw-SQL grant. It
needs no project confirmation.

The credential generation counters on project, shared organization and
extra-connection credentials are still written when the persistent credentials,
credential type or credential subject changes. Nothing reads them.

The capability list applies to MCP tools and resource reads, in-app and Slack agent tools
and fast data paths, and OAuth REST operations. SQL nodes in mixed-source
pipelines and SQL-source schema scans require the raw-SQL grant
before dispatch or cache access. Semantic-only pipelines require
the query grant. Connected MCP tools also require `external_tools` and an
explicit entry in that server's `enabledToolNames`, matched by server UUID and
original tool name. A null tool list does not admit tools when agents are restricted.
Personal-access-token and service-account MCP calls are not narrowed, including
composer SQL nodes and schema scans. Personal-access-token and browser-session
REST calls are not narrowed. Existing browser-session MCP authentication behavior
is unchanged. When agents are restricted, OAuth REST calls cannot change role definitions, role assignments,
membership, space or direct access grants, agent policy, identity or AI-access
settings, personal tokens, service accounts or OAuth
clients, even with the administration capability. Role, project membership,
organization membership, invite creation or resend, and group mutation services
also reject restricted OAuth and agent execution contexts. Space creation, including
spaces-as-code imports and missing ancestors, is human-only when agents are restricted.
Space updates and spaces-as-code imports reject changes to inheritance,
project-member access, or user and group grants at the service boundary.
Metadata-only space edits remain under `content_write`; resubmitting unchanged
access is allowed, but restricted OAuth and agent writes omit those access fields
so they cannot restore a concurrent human revocation. Ordinary human and PAT
administration keeps its existing behavior.

Group admission uses the same organization-level `agent-identity` flag.
`allowedGroupUuids: null` allows everyone whose role allows AI. A list admits
members of at least one listed group. If all listed groups are deleted, it
reads as `[]` and admits nobody. It applies with capability limits off and on,
on MCP tools and resource reads, in-app and Slack agents, OAuth REST, and query
sources. Slack requires a verified sender when the restriction is active.

A valid deployment licence allows new group restrictions. Saved restrictions still apply when groups later
become unavailable. Clearing a restriction is always allowed. Personal-access-token
and service-account calls keep their existing exemptions. With `agent-identity`
off, group admission adds no checks or reads. A PUT can save group admission
with `allowedCapabilities: null`, which leaves capabilities unrestricted.
Reset keeps groups and clears the capability list. Old people and project lists
are ignored and omitted from GET, PUT and reset. An old browser save succeeds
and drops those choices. The page uses the final policy API for Same as the
person, Read and query, and Custom. Capability and group changes require review
before saving.

### Personal access tokens on MCP (temporary)

`mcp-pat-with-agent-identity` is off by default; user or organisation scope.
With `agent-identity` on, MCP refuses personal access tokens. This flag admits
the caller's token again while a headless client moves to sign-in. Prefer a
user override for the one person whose token the client uses: an organisation
override admits every token in the organisation. An admitted token skips agent
admission and capability checks, and every admitted request writes an
`allowed-bypass` audit event. The flag does nothing with `agent-identity` off
and is excluded from preview defaults. Remove it once no override is left. See
[agent permissions](agent-identity/agent-permissions.md#what-is-not-covered).

### Snowflake silent agent refresh

With `agent-identity` enabled and a Snowflake agent sign-in provider selected,
the OAuth endpoint decides whether the grant is alive. Successful refreshes
update the token and grant deadline together through a guarded write.
Temporary failures keep credentials and return a retryable error. A confirmed
`invalid_grant` refusal emits expiry analytics on query evaluations.
Side-effect-free connection status checks do not reject a sign-in solely because
its stored deadline has passed. Non-agent Snowflake authentication is unchanged.

### OAuth scope enforcement

OAuth scope enforcement has no feature flag. Every OAuth bearer token is
limited to its granted scopes on every request: `read` and `mcp:read` allow
read operations, `write` and `mcp:write` also allow writes, and MCP tools
need `mcp:read` or `mcp:write`. A token with no scopes has no access.
Personal access tokens, sessions and service accounts keep their permissions.

At grant issuance, an authorize request without a scope receives the scopes
registered for the client. Unknown scope names, such as `openid` or
`offline_access`, are ignored: the token gets only the known scopes, the token
response lists the granted scopes, and each request that drops names logs
`oauth_scope_ignored`. The request fails with `invalid_scope` when the client
has no registered scopes or when every requested name is unknown.
Admin-created clients can only request scopes they registered. Self-registered
and URL-identified clients can request any known scope, because their
registration is not authenticated. The same rules apply on refresh. The
consent page lists the resolved scopes.
Refreshing a token that has no scopes gives it the client's registered scopes.
Each use of the registered scopes logs `oauth_scope_defaulted`. Admin-created
OAuth clients are registered with `read`, `write`, `mcp:read` and `mcp:write`.

OAuth tokens cannot create or rotate personal access tokens, service accounts
or SCIM tokens, manage OAuth clients, or run Learn sandbox commands. Each
refusal logs `oauth_credential_mint_refused` with the operation, client id,
scopes, user, organization and the CLI version from the user agent when
present.

One temporary exception keeps browser login in CLI releases before 3.88.0
working until 15 March 2027 (`CLI_OAUTH_PAT_COMPAT_UNTIL` in
`auth/oauthScopes/credentials.ts`). A token for the `lightdash-cli` client
with the `write` scope, not bound to an agent connection, in an organization
without `agent-identity`, can create a personal access token. That token
expires after at most 8 hours. Each use logs `oauth_cli_pat_compat_used`.
Rotation and every other credential operation stay refused. The personal
access token itself cannot be rotated and cannot create or rotate credentials,
and each refusal logs `oauth_cli_pat_credential_refused`. After that date, old
CLI browser login fails with `Failed to create PAT: 403 Forbidden`; upgrade the
CLI to 3.88.0 or later, or use `lightdash login --token`.

### Personal credential overlay

`agent-identity` also enforces which fields a personal warehouse credential can
set. Each warehouse has an allowlist of sign-in fields
(`packages/common/src/types/personalWarehouseCredentials.ts`). The query uses
the connection with its auth fields removed, plus the allowlisted personal
fields (`composePersonalWarehouseCredentials` in
`packages/backend/src/services/WarehouseClientFactory/personalCredentialOverlay.ts`).
Host, port, database, compute, TLS, SSH and policy fields such as the Snowflake
and Postgres roles and BigQuery cost limits always come from the connection.

Three auth details differ by warehouse. A Redshift IAM credential uses the
person's own role ARN and external ID, with the person's own AWS keys. Athena
uses only the person's key pair and drops the connection's role, session token
and web identity. A Databricks U2M credential with no OAuth client ID uses the
connection's OAuth app only when the connection itself uses U2M.

With the flag on, a save that sets another field returns HTTP 400. Stored rows
are projected to the allowlist on read, so old extra fields are ignored. A
stored row that cannot be used safely fails with one reconnect error and never
falls back to the shared credential. Databricks rows fail with
`DatabricksTokenError`; other warehouses fail with
`MissingWarehouseCredentialsError`.

The flag resolves for the project's organisation and the person whose credential
is used. A user with no organisation keeps the legacy save. With the flag off,
saves, reads and merges keep their previous behaviour. Disabling the flag does
not rewrite rows saved while it was on.

### Explicit dbt credentials

`dbt-explicit-credentials` is off by default. It uses the standard resolver for
the project's organisation, without a user UUID. Personal overrides do not
apply. Compile, test-and-compile, preview projects and scheduler workers use the
same policy. Console changes apply to the next policy resolution. The generic
ENV lists use the precedence above and need an API and worker restart.

When enabled, local dbt compilation refuses ambient authentication modes.
Use an explicit key, a person's sign-in or BigQuery workload identity federation
instead. The dbt child process also stops inheriting the cloud credential
variables in `CLOUD_CREDENTIAL_ENVIRONMENT_VARIABLE_KEYS`, including those in
the machine allowlist. Project environment variables and target-injected
credentials remain available. The server environment does not change.

BigQuery workload identity federation counts as explicit credentials because its
provider is configured per project and its federated principal is scoped by the
customer's workload identity pool. The dbt child receives a generated
`external_account` file through `GOOGLE_APPLICATION_CREDENTIALS`, without a
service account key or inherited Application Default Credentials (ADC). Its
subject token still comes from the server's Google identity, so
`bigquery-workload-identity-auth` must stay off on shared instances.

Disabling the flag restores the existing profile and child-environment behaviour.
It does not change credential selection, revoke credentials or stop work already
in progress. This policy does not isolate the child from host files or metadata
endpoints; it rejects known ambient modes and filters inherited variables.

### Mixed warehouse connections

`mixed-warehouse-connections` is off by default on Cloud and self-hosted. It
allows originals and extras of every user-connectable warehouse type, in any
mix. With it off, only Postgres, Athena and Snowflake originals can hold extras,
and extras must use the original type. Trino is refused with the flag off.
Backend-provisioned DuckDB variants are always refused. The multi-connection rollout flag and
licence checks still apply.

Create, credential update and switch requests resolve this flag for the requesting
user and the project's organisation. User and organisation Console overrides
apply. The add-connection modal uses the server-resolved flag. Console changes
apply to the next backend request and frontend flag refetch. The generic ENV
precedence above applies; ENV changes require an API restart.

Disabling the flag restores the original allowlist for new saves and switches.
An existing extra cannot change its type with either flag value; add a new
connection instead. It does not remove
saved connections or change query execution. Mixed-type extras keep their own
user-credential requirement; same-type extras still inherit the original's.

### Previews inherit across warehouses

`preview-inherits-across-warehouses` is off by default; organisation scope. With
it on, a CLI preview on a different Snowflake warehouse than its parent inherits
the parent's connection settings. It applies when a preview is created or its
credentials are refreshed from the CLI; saved previews are not changed.

### Composer charts (fusion queries)

`composer-charts` is off by default; organisation scope. It gates composer
charts shown as dashboard tiles.

Rollout rule: do not enable it for an organisation that embeds dashboards with
`@lightdash/sdk` until its apps run version **3.245.0** or later, the first
SDK release containing PR #32548. Older SDKs throw on the unknown
`composer_chart` tile type, and the whole embedded dashboard shows the error
fallback. Turning the flag off later
does not hide tiles already added. Iframe embeds and the web app are not
affected. Check an organisation's SDK versions in request logs before enabling:
`sdkVersion`, or `clientVersion` for SDKs older than 0.2617.0.

### Mobile app access

`mobile-app-access` is on by default. It decides whether an organisation can use
the mobile apps. It has a handler that supplies the default; overrides and the
generic ENV lists still apply. It resolves for the organisation only: user
overrides are ignored.

A mobile token is an OAuth token of a client registered with a
`com.lightdash.mobile:` redirect URI. The server reads the client and the
organisation from the stored token row. It never trusts a request header.

With the flag off for an organisation, the server:

- denies every request that carries a mobile access token with HTTP 401,
  `MobileOrgDisabledError`, `data.code = "mobile_org_disabled"` and
  `data.organizationUuid`;
- denies refresh for a mobile client with HTTP 400 `invalid_grant` and does not
  consume the refresh token;
- denies every other grant for a mobile client, and QR claim, cancel, probe and
  redeem, with HTTP 403 `access_denied`;
- sends a browser sign-in for a mobile client back to the app with
  `error=access_denied`;
- refuses QR code creation on the web with reason `mobile_app_disabled`;
- sends no push notification and no live activity update for the organisation;
- refuses a new push installation, push-to-start token or live activity
  registration with the 401 above, for any credential, and creates no start
  attempts for a new prompt;
- removes the push installations of a mobile grant when it denies that grant,
  together with the installations the same person registered with a cookie
  session;
- removes the push installations a person registered with a cookie session
  when it answers that person with the 401 above on the health check or on a
  push registration route.

OAuth responses carry `error_description = "mobile_org_disabled"` and
`organization_uuid`. The organisation is always the one the presented
credential belongs to. `GET /api/v1/mobile/access` is the health check for the
apps: 200 when enabled, the 401 above when disabled.

Web sessions, personal access tokens, service accounts, the CLI, MCP clients and
other organisations are not affected. `POST /api/v1/oauth/revoke` still works.

**Console.** Create the flag with no default. A default of off disables mobile
access for every organisation in that deployment. Add an organisation override
set to off to disable one organisation. Remove the override, or set it to on, to
enable it again.

**Propagation.** The server reads the flag on each check and keeps no cache. A
Console change applies to the next request. A response that is already streaming
finishes.

**Enable again.** The server keeps no revocation record. New sign-ins work at
once, and an unexpired token works again. An app that received the denial has
deleted its tokens, so the person signs in again. A device that the
server answered with the denial has no push installation left, so it receives
pushes again only after the app registers one, which needs a valid sign-in.
This does not depend on a request from the app to remove the installation. A
device that stayed offline for the whole time keeps its installation and its
sign-in.

**ENV.** `LIGHTDASH_DISABLE_FEATURE_FLAGS=mobile-app-access` turns mobile access
off for the whole deployment. `LIGHTDASH_ENABLE_FEATURE_FLAGS=mobile-app-access`
forces it on, and Console cannot turn it off there. ENV changes need a restart.

**Limits.**

- An app that stays offline keeps its cached data until it next contacts the
  server.
- The 401 and `invalid_grant` pair makes app versions that do not know the code
  sign out through their expired-session path.
- The apps can also sign in with a password and a cookie session. The server
  cannot tell that session from a web session and does not deny it. The apps
  call the health check, which answers 401 for a cookie session too; that check
  is not a security control.
- A person who registers an OAuth client of their own with another redirect URI
  keeps the API access that the CLI has. A personal access token that a person
  created earlier also keeps working. The flag controls the apps, not the API.
- The token exchange grant (QR code and Microsoft ID token) accepts mobile
  clients only.
- The sign-in redirect carries `organization_uuid` only when it goes to the
  app's own redirect scheme.
- If the database read for the flag fails, the resolver logs a warning and uses
  the default, which is on.

### Mobile QR sign-in and source project support

QR sign-in has no feature flag of its own. It needs Cloud mode, and
`mobile-app-access` refuses every QR action when it is off. Mode, user and project
access checks still apply.

`GET /api/v1/mobile/sign-in-capabilities` advertises implemented protocol support,
not QR availability or permission. Its static response always has `schemaVersion: 1`
and `capabilities.mobile_sign_in_source_project: 1`, independent of flags, sessions,
users and organisations. It resolves no flags and sends `Cache-Control: no-store`.

Mint validates optional source project access, organisation and DEFAULT type.
Token exchange returns stored context only when `include_source_project=true`.
The web makes one uncached, bounded discovery request per mint attempt with a source
project. Unknown or failed discovery uses the exact legacy mint shape. It retains
no positive result. Static protocol discovery grants no access and issues no code
or token.

## BigQuery OAuth Drive access

`bigquery-oauth-drive-access` is organization-scoped and off by default. When on,
"Sign in with Google" for BigQuery (`/login/bigquery`) also requests
`https://www.googleapis.com/auth/drive.readonly`, so personal BigQuery
credentials can query external tables backed by Google Sheets or other Drive
files. BigQuery rejects `drive.file`, `spreadsheets` and `spreadsheets.readonly`
for these tables.

`drive.readonly` is a restricted Google scope. Only enable the flag for an
organization once the instance's OAuth app is verified for it; until then users
see Google's unverified-app screen, which counts towards the 100-user cap.
Existing users must sign in to BigQuery again to grant the scope. The Google
login with `AUTH_GOOGLE_INCLUDE_BIGQUERY_SCOPE` does not request it, because the
organization is unknown at login. Disabling the flag stops new requests for the
scope; it does not revoke tokens already granted.

## Individual dbt source compile

`individual-dbt-source-compile` is a proof of concept. It is off by default on
Cloud, self-hosted instances and previews. It applies to the whole organisation.
Overrides for individual users have no effect. Enable it for an organisation
through Console or the preview flag API. Operators can also enable it for an
instance with `LIGHTDASH_ENABLE_FEATURE_FLAGS`.

Each refresh, CLI deploy and Test & deploy job uses one flag value throughout
the job. A change to the flag applies the next time a job reads it.

It applies only to a project that has more than one dbt source. With the flag
off, the backend merges the manifests of the sources on a warehouse connection
and compiles the explores from the merged manifest. With the flag on, the
backend compiles each source from its own manifest and merges the explores.

A join to a model in another source still resolves. The other source's model
is read as a join target and is not compiled as an explore of the joining
source. The warehouse types for all sources on a connection are still looked up
together, so the catalog cache is unchanged.

With the flag on, a join that names a model without a source name uses one
model, in this order:

1. The model with that name in the source of the joining model.
2. Otherwise, the model whose explore has the plain name, without a source
   name. The saved explore names decide which model that is. The project can
   still hold the plain name when it has no dbt connection of its own.
   When no model has the plain name yet and two sources have a model with that
   name, the join is skipped as ambiguous, because neither explore gets the
   plain name.
3. A model that does not have the plain name is reached only by its source
   name: `<source name>__<model name>`.

When another source also has a model with that name, the explore gets a warning.
The warning says which source the join uses and which name reaches the other
model. A source that is added later does not change the join. When the saved owner of a plain
name fails, the warning says the refresh could not read its models. If the
first source was removed, the warning says so. When the source that has the
plain name still compiles but no longer has the model, the warning names the
model and its source. The join never moves to another model with the same name.

That refresh also deletes the saved plain name, and so does the removal of the
source. After that, no model has the plain name. A bare name never reaches a
model of another source whose saved explore name has a source name. When a
model with that name has such a saved name, the join is skipped. The warning
lists the names to use, such as `erp__customers`. A model always keeps its
saved name, so it does not get the plain name later, also when it is the only
model with that name. The bare join stays skipped until you change it to a name
in the list. A model with no saved name yet and a model in the source of the
joining model are found as before. With the flag off, nothing changes.

Removing the first source frees its plain explore names. If another source
still has a model of the same name, the plain name stays reserved until no
source has that model. The other model keeps its qualified explore name.
A source added later can use a freed plain name for a model of the same name.

When a join is skipped because the source of the joined model failed in this
refresh, and the project has a saved explore of the same name that has that
join, the refresh keeps the saved explore and its joins. This is also true
when the explore has other joins that still work. The refresh
result gets a warning that names the explore, the join and the failed source,
and says that the explore is from the last successful refresh. The explore,
refresh result, and compilation history show the same time. The kept
explore and its pre-aggregate explores are saved in the same way as the
explores of the failed source. The kept explore also gets a warning of its own,
so the Explore page shows it as out of date. The time comes from the first
refresh that kept the explore. Later refreshes that keep it again keep that
time. For tables that compile again in the kept explore, the refresh
removes fields and metrics that the model no longer has and updates definitions
of existing fields and metrics. The refresh adds new fields and metrics when
the joined source compiles again. Fields of an unavailable joined table keep
their saved definitions. If a field fails to compile or needs a join missing
from the saved explore, the field keeps its saved definition and the warning
names it. The refresh keeps the saved explore only when the rules that limit
who reads it and which rows they read
are the same in the saved explore and in the new compile. These rules are, for
each table of both explores: the required attributes and any attributes of the
table and of each of its dimensions and metrics, the SQL filter, the required
and default filters, the SQL of the table, and the SQL of a field or a join
condition that reads a user attribute. The refresh also keeps the saved
explore only when the new compile runs on the warehouse connection of the
saved explore. In both cases the refresh uses the new explore without the
join, and a warning on the explore and in the refresh result says which rule
or the connection changed. The first refresh after the source compiles
again compiles the explore as usual. When no saved explore has the name, or
the saved explore does not have the join, the refresh uses the new explore
without the join. The saved join must have the same alias, the same model and
the same source as the skipped join. An edited join does not bring back the
saved explore. When the refresh skips a source because Lightdash cannot read
its stored connection, that source counts as a source that failed. A saved
explore keeps the join only when it records the
source of the joined table, so an explore saved before Lightdash recorded
sources is not kept. A source that Lightdash does not read, such as a CLI
source or the project's own source when the project has no dbt connection,
does not fail: a join to it is skipped and no explore is kept. A connection
that fails counts as a failure of each of its sources. A saved explore never
has a join across connections, so no explore is kept for that join. With the
flag off, no explore is kept for a skipped join.

With the flag on, the refresh result lists skipped joins. The refresh toast
points to the compile log, and the history status tooltip names the explores
with warnings.

While a
source fails or is a CLI source, a bare name with no plain name owner is
skipped. The warning names the sources whose models Lightdash cannot read and,
when a source that Lightdash reads has a model with the name, the names to use.
A join to `<source name>__<model name>` of a source that Lightdash reads but
that has no such model says that the model is not available. When the
joined model is on another warehouse connection, the join is skipped with "Joins
across connections are not supported", also for a join with a source name. With
the flag off, a model name that two sources use is ambiguous, and the join is
skipped.

With the flag on, every source gives its source name to its models and seeds,
including when it is alone on its warehouse connection. A join to a seed in
the same source still works when another source cannot be read. A model name
that another source uses then gets the explore name
`<source name>__<model name>`. An explore name that is already saved does not
change.

When a project has several sources, the project table settings show the source
name next to the table label. Explore lists and table pickers show the source
name next to duplicate labels. The saved table names stay the same.

When a refresh cannot give a model its `<source name>__<model name>` name,
because another source already holds it, the model becomes the error explore
`<source name>__<model name>__conflict`. A model that joins it also becomes an
error explore. These error explores belong to the source that has the model. A
CLI deploy to another source keeps them and does not refuse because of them.
The removal of the source deletes them. The error tells you to rename the
source, package or model, then refresh the project. With the flag off, these
error explores belong to no source and the error tells you to deploy again.

With the flag on, every error explore that a refresh makes carries the source of
its model, on the single-connection path and the multi-connection path. An
error explore that was saved with no source belongs to no source. It is not an
explore of the first source, so a refresh does not keep it for a skipped source
and does not refuse a model of the same name. The next refresh replaces it.

The "Refresh dbt" and "Test & deploy" compiles read the flag for the requesting
user and the project's organisation, on the single-connection path and the
multi-connection path. User and organisation Console overrides apply. A change
applies to the next compile; it does not rewrite cached explores. Each compile
logs `dbt.compile.strategy` with the strategy it used.

Both strategies still build the merged manifest. It is saved as the project's
merged manifest artifact, and it still rejects two sources that define the same
dbt unique ID. With the flag on, a successful refresh clears the original
connection's artifact when no source is assigned to that connection. It keeps
the artifact when the assigned sources fail to compile.

A skipped source gets a warning that names the source on its first line and
gives the reason on the next line: the git error, the dbt error, or the
Lightdash YAML file and what is wrong in it. The reason leaves out credentials
and is cut after 500 characters. Before the reason is saved or shown, every
secret value that the compile holds (source credentials, source environment
variable values, warehouse credentials and generated dbt profile variables,
also in URL-encoded form) is replaced with `*****`. Values shorter than six
characters are left to the credential patterns. Host names, schemas, branches,
repositories, warehouse user names and the public fields of a service account
key file stay. The `dbt.compile.sourceSkipped` log line
carries the same reason. When no source compiles, the error lists each source
with its reason. On the multi-connection path, it also lists each connection
that failed, with its reason. This applies with the flag on and off.

The result of a refresh job lists the skipped sources in `skippedSources`. Each
entry has a `kind` (`source`, or `connection` when the multi-connection compile
skips a whole connection), a `name` and a `message`. The message is the same
text as the warning in the job step. The job still ends DONE. The result also
has `skippedSourcesFailRefresh`. It is true when the job uses individual
source compilation and skips at least one source or connection. It is false
when the job uses the merged manifest. Both fields are absent when no source
or connection is skipped.

When `skippedSourcesFailRefresh` is true, the AI agent sync tool reports the
compile failure and gives the reason for each skip. AI remediation stops
before it verifies the preview. Semantic Studio keeps showing the draft
for a reused preview if one is available. After a merge, Semantic Studio
reports that the update failed. It names each skipped source or connection,
shows the first line of its reason, and links to compilation history. The
refresh toast names model sources when a refresh skips them.

The compile log report of that refresh has the same `skippedSources` list. The
compilation history page shows that refresh with a yellow warning icon. The
tooltip of the icon gives the number of skipped sources and the message of each
one. When an explore also has errors, the icon stays the red error icon and the
tooltip lists the errors first. This applies with the flag on and off. A report
with no `skippedSources` shows as before.

The icon is also yellow when the report has connection warnings other than the
skipped sources, for example a config key conflict. The tooltip lists them. The
icon is also yellow when the report has `warningExploreCount`, and the tooltip
gives the number of explores with warnings. The tooltip shows each line of an
error or a message on its own line. A long word, such as a path or a URL, wraps
inside the tooltip. It has a maximum height and scrolls.

The compile log report also records what the compile did to each source. Each
of these fields is optional, so old reports still read:

- `sources`: one entry for each source of the project at this compile. Each
  entry has `sourceUuid`, `sourceName` and a `status`: `compiled`, `skipped`,
  or `not_read` for a source that Lightdash does not read, such as a CLI
  source. `exploreCount` is the number of explores that this compile saved for
  the source. `keptExploreCount` is the number of explores kept for it from an
  earlier refresh. `strategy` is `individual_sources` or `merged_manifest`.
  Both fields are set only when the project has more than one source.
- `savedExploresCount`: the number of explores that the project holds after a
  full save.
- `keptExplores`: the explores kept because they join a skipped source, with
  the owning source name when available and the alias and source name of each
  join. The list holds at most 50 explores. `keptJoiningExploresCount` gives
  the full count.
- `warningCount`, `warningExploreCount` and `exploresWithWarnings`: the
  warnings of the explores, such as skipped joins. The list holds at most 50
  explores.
- `failsRefresh`: the `skippedSourcesFailRefresh` value of the job, when a
  source is skipped.
- `deploy`: for a CLI deploy, `complete`. For a project with more than one
  source it also gives the source that the deploy filled and `selection`:
  `named` when `--source` names it, `inferred` when the server chooses it.
- `cliVersion`: the version of the CLI, when the request gives it.

With the flag off the report gets the same fields when the compile already
knows them. No field adds a query. `keptExplores` is absent, because a compile
with the flag off keeps no explore for a join.

The compilation history page reads these fields, with the flag on and off:

- **Explores.** For a report with `sources`, the "Explores" cell gives the
  explores that the run updated and the explores kept from an earlier refresh,
  for example "2 updated · 2 kept". The kept part is yellow. It does not count
  the explores of a source that is not read. A report without `sources` shows
  the explore count as before.
- **A row that opens.** A row whose report has `sources` has a button at its
  start. The button opens one line for each source, under the row: the name,
  the result ("Updated", "Kept", "Skipped" or "Not read"), the explores and
  why. A source that compiled but whose explores were all kept for a join shows
  "Kept" and only the kept count, for example "2 kept". For a skipped source,
  the why is its message from `skippedSources`, in full; a long word wraps. For a
  source that keeps explores for a join, the why names them from
  `keptExplores` and says how many more the list leaves out. When more than
  one source keeps explores for a join, each source line gives the count and
  the explore names go in a list below. Where the report names an explore's
  source, the page shows it next to the explore name. When the report has
  `warningExploreCount`, the open row also gives the number of explores with
  warnings and the first three with their messages. A row without `sources`
  has no button.
- **Columns.** The table has the columns Timestamp, Source, Triggered by user,
  Explores, Metrics and Status. It fits a 1280 px window with the settings
  sidebar open. The log drawer still gives `dimensionsCount`.
- **CLI deploy.** When the report has `deploy.sourceName`, the row says "to"
  and the source name next to the "CLI Deploy" badge. Its tooltip says whether
  the deploy named the source or the server chose it, and gives `cliVersion`.

The `project.compiled` event gives `skippedSourceCount` and
`keptExploresCount`. The `compile.completed` log line does not count kept
explores as removed.

`lightdash refresh` prints each skipped entry with its reason, with the flag
on and off. When `skippedSourcesFailRefresh` is true, it counts skipped sources
and skipped connections separately. It says that the explores of the sources
that compiled are saved and exits with code 1. With
`--ignore-source-errors` it exits with code 0 and still prints the skipped
sources. With the flag off, a failure of the primary source fails the job, and
the CLI exits with code 1 as before; a skipped additional source does not change
the exit code. A CLI that does not read these fields, and a server that does not
send them, behave as before.

`lightdash refresh` sends the `refresh.completed` event after it decides the
exit code. The event gives `outcome` (`success`, `skipped_sources` or `failed`)
and `skippedSourceCount`.

With the flag on, the primary source is no longer special in three places:

- **Project config.** Each source gives its own `lightdash.config.yml` and
  `lightdash.project_context.yml`. The compile merges them. Spotlight
  categories, parameters, custom granularities, table groups and defaults are
  unioned by key. When two sources define a key with different values, the
  source with the lowest precedence wins and the compile reports a warning. A
  source without a config file does not take part. An empty section counts as
  absent. Every source compiles with the config merged from all sources of the
  compile, on every warehouse connection, and the project saves that same
  config. A source that fails in a compile, alone or with its whole
  connection, gives none of its new config and no project context to that
  compile. Its config from the last successful refresh stays in use: when at
  least one source is skipped, the compile reads the config that the project
  saved last (spotlight categories, parameters, table groups and defaults) and
  uses each key that no source of this compile defines. A source of this
  compile always wins over a saved key. The compile also reads the saved
  config in the same way when it keeps a source whose config it cannot read:
  the project's own source when the project has no dbt connection of its
  own, a CLI source, or a first source that is an uploaded manifest. The CLI
  deploy wrote the settings of such a source, so they stay, and the sources
  of the compile add their own. The saved config does not record which
  source a key came from, so in such a project the config of a removed
  source also stays until the next deploy replaces it. When no source is
  skipped and the compile reads the config of every source, the saved
  config is not read, so a key that a source removes from its file goes away,
  and the config of a removed source goes away. This also clears saved
  parameters or defaults when the last definition is removed. The warning for
  the skipped source or connection says that its project config from the last
  successful refresh is still in use. A skipped-source warning also explains
  that the project keeps previous settings that are missing from this refresh.
  A kept CLI or manifest source gets no warning. The project does not save custom granularities, so a skipped or kept
  source's custom granularities are not kept. The project context is not kept either:
  the refresh replaces it with the project context of the sources of the
  compile. The warning for a skipped source says that the refresh excludes
  its project context entries. If two sources define the same project context
  entry ID, the source with the lowest precedence wins and the refresh reports
  a warning. The refresh updates references to renamed explores from the
  same source. Use the published explore name to refer to a renamed explore
  in another source. When a project context pull request is merged in a
  project that compiles multiple sources, the server queues a project refresh
  to read their context. With the flag off, the config comes from the primary
  source only.
- **Failure.** A primary source that fails to load is skipped like any other
  source and keeps its explores from the last successful refresh. On the
  single-connection path, this includes a primary source whose dbt connection
  cannot be set up, for example when the token of a GitHub App installation
  cannot be made, and a primary manifest that fails the checks of the other
  sources, for example an unsupported adapter. When the project has no other
  source, the refresh fails with the error of the primary source. An explore
  of another source that has a join to a model of the failed source also
  keeps its version from the last successful refresh (see the join rules
  above). If a source moves to another warehouse connection and that
  connection fails, its explores stay on the last connection that compiled
  them. The compile fails only when no source compiles, but
  `lightdash refresh` exits with code 1 when a source is skipped. With the
  flag off, a failure of the primary source fails the compile.
- **Warehouse connection.** On a project with multiple connections, the
  Model sources page lets you change the connection of the first source as
  you would for an added source. Saving the connection starts a compile.
  The same source binding endpoint serves both. With the flag off, the
  endpoint refuses the primary
  source, except a move back to the original connection. The primary source has a row in `project_dbt_sources` with
  `is_primary` set. The row copies the dbt connection of the `projects` row,
  and its `warehouse_connection_uuid` stores the binding, as for any other
  source. A compile, a binding and a project update write the row. A project
  update that changes the dbt connection writes the new connection into the
  row, and an update that sets it to "none" deletes the row, so the row never
  keeps an old token. Reads of the additional
  sources leave this row out. A connection that the primary source is bound to
  cannot be removed. A CLI deploy to the primary source checks the dbt
  target against the connection that the primary source is bound to, and
  saves the explores on that connection. A deploy with no `--source` deploys
  to the primary source. The check and the save read the binding in the same
  way, also with the flag off, so a deploy never checks one connection and
  saves on another. A preview with no dbt connection of its own, such as the
  one `lightdash preview` makes, cannot keep this binding. When the primary
  source of the upstream project is bound to a connection that is not the
  original, the preview is refused before anything is created: "A preview
  with no dbt connection of its own cannot keep the binding of the upstream
  project's first source to another warehouse connection. Bind the first
  source to the original connection in the upstream project settings, then
  create the preview again." A binding
  of the primary source is refused while a "Refresh dbt" compile of the
  project runs: "A compile of this project is running. Try again when it
  ends." A "Test & deploy" compile does not take the project lock, so a binding
  during it is not refused.

The connection test before "Test & deploy" still uses the original connection.
When the first source is a Lightdash YAML project and the project has other
sources, this test reads and validates the YAML files but does not compile
explores. The compile checks the explores and the joins to models of other
sources.

With the flag on, Explore write-back opens its pull request in the source that
owns the model of each custom field. It edits that model's YAML file when
multiple sources use the same model name. The preview and the pull request use
source-local field references and the aliases declared by the model's joins.
If the model cannot reach a referenced field through its own joins, the preview
explains the missing reference and write-back refuses the field. When a custom
dimension uses a field from another source, the request names the Explore where
the dimension was created so both checks can resolve that field. Requests
without an Explore name use the existing table lookup. Additional
Lightdash YAML sources on Bitbucket Cloud support custom field previews and
write-back. A model of the primary source, or a model without a source, uses
the project's own dbt connection. With the flag off, Explore write-back is
refused on a project with more than one git-backed dbt source.

With the flag on, a project can mix dbt sources and Lightdash YAML sources. The
primary source or an additional source can be a Lightdash YAML project. A
Lightdash YAML source gives its models to the compile without dbt and without a
warehouse type lookup, and its models can join to dbt models and be joined from
them on the same warehouse connection. With the flag off, a Lightdash YAML
source still cannot be combined with dbt sources. A Lightdash YAML primary
source fails the compile with "Native YAML projects cannot be combined with
additional dbt sources.", the same text as before the flag. A Lightdash YAML
additional source is skipped with a warning that gives the same reason, and
its explores from the last successful refresh are kept. The other sources still
refresh, as before. The API without the flag accepts a Lightdash YAML source in
GitHub or Bitbucket, so this is not a state that the flag alone makes.

Mixed projects have these limits:

- The saved merged manifest omits Lightdash YAML models. A CLI preview that
  relies on the manifest for those sources leaves them out.
- A broken metric or dimension in a Lightdash YAML model becomes a warning on
  its explore, as for a dbt model. A project with only a Lightdash YAML source
  still fails the whole compile.
- A Lightdash YAML source cannot have a dimension named `__proto__`. The
  compile skips that source, and the reason names the file and tells you to
  rename the dimension.
- A model name that another source already uses gets the explore name
  `<source name>__<model name>`. The existing explore keeps its name.
- Removing a source deletes its explore names. Plain names of the first
  source stay reserved while another source still has a model of the same name.
- The project name of a Lightdash YAML source comes from its repository and
  folder. Two Lightdash YAML sources can read the same repository and folder:
  the source with the lowest precedence keeps the name, and a later source adds
  its source UUID to it. When the first of them is removed, the later source's
  project name goes back to the plain name. Its saved explore names stay the
  same.
- A Lightdash YAML source next to other sources reads its models from
  `models/`. When `models/` has no Lightdash model files, for example because
  it holds the dbt models of the same folder, the source reads
  `lightdash/models/`. Discovery ignores duplicate keys in dbt schema files
  in `models/`. Lightdash model files still require unique keys. When both
  folders have Lightdash model files, the source reads only `models/`, as a
  project with only a Lightdash YAML source does.
  When neither folder has a Lightdash model file, the source fails, and the
  reason names both folders and says what each one holds. A project with only a
  Lightdash YAML source still reads only the first of the two folders that
  exists.

With the flag on, every source can be removed, including the first source and
the last source. No other source takes the place of a removed source. The
removal deletes the explores of that source in one transaction. It waits for
any catalog index write for the same project to finish. After the removal
commits, the server queues chart validation and catalog indexing.
If the server cannot identify the source of a saved explore in a project with
several sources, refresh the project before removing its first source.
Validation marks charts on the removed explores as broken. When the first
source is removed, the project's own dbt connection becomes "none" and the old
connection settings are deleted. A project with no sources left behaves like
a project with no dbt connection: a refresh
fails, and the CLI can still deploy explores. A refresh of a project with no
dbt connection of its own compiles its other sources and keeps the explores
that have no source or that the CLI deployed. A first source of a preview
project cannot be removed. With the flag off, the first source cannot be
removed.

A refresh with more than one source saves the explore names of the project, and
the names of the project's own models stay after the other sources are removed.
With the flag on, a project with one warehouse connection and no other source
then still accepts a CLI deploy that does not send every explore: a deploy with
`--select`, or a deploy from a CLI version that does not say whether the deploy
is complete. The deploy saves the explores with the project's own source ID.
Leave out `--source` for a partial deploy. Lightdash accepts it only when
every saved name is the plain model name
of the project's own source and the deploy brings no model without a saved
name. Otherwise the deploy is refused with "A deploy to a project with multiple
connections must send every explore of its dbt source": deploy every explore
with a current CLI to add the new model. With the flag off, such a deploy is
refused in the same way.

When an existing project has several sources and has yet to save their explore
names, a complete CLI deploy can establish ownership from the saved source
and dbt package names. A partial deploy without `--source` can update existing
explores on the first source when it uses the original warehouse connection and
the server can identify the saved owners. Other cached explores stay available.

A removal is refused while a "Refresh dbt" compile of the project runs. Try
again when the compile ends. A "Test & deploy" compile does not take the
project lock, so a removal during it can succeed. When it removes the first
source, "Test & deploy" refuses to publish the compiled explores.

The sources API adds, renames and removes the sources of one project one at a
time, with the flag on or off. A second request waits for the first to end,
then checks the names and the order of the sources again. Two sources added at
the same time get different precedences. A request that waits does not wait
for a compile: adding and renaming a source during a compile work as before.
Each request holds one database connection while it waits or runs. The request
that runs does all its reads and writes on that connection, so it never waits
for a second connection while other requests wait for it.

When a source is removed while a CLI deploy to that source runs, the deploy
is not saved: "The source of this deploy was removed while the deploy ran. The
deploy was not saved and nothing in the project changed." The removal of the
first source counts when it sets the project's own dbt connection to "none". A
project update that sets the dbt connection to "none" while a CLI deploy to the
first source runs also stops that deploy with this message. Run the deploy
again.

A project update that sets the dbt connection to "none" (the "CLI" choice in
the dbt connection form) does not remove the first source. The project keeps
every explore, as with the flag off. The Model sources page shows them in the
"Via CLI" row, a refresh keeps them, and the next `lightdash deploy` replaces
them. The project keeps the record of the explore names of its first source,
so a source that is added later and has a model with the same name gets a
prefixed explore name. Only the remove control on the Model sources page
deletes the explores of a source.

"Test & deploy" chooses its steps like a refresh. When the project has no dbt
connection of its own and Lightdash compiles one of its other sources, the
job tests the warehouse and then compiles those sources. When no source is
left for Lightdash to compile, the job only tests the warehouse. With the flag
off, a project with no dbt connection of its own only tests the warehouse.

`lightdash refresh` on a project with no dbt connection of its own reads the
project's sources. It asks Lightdash to refresh when Lightdash compiles one of
them. Otherwise it stops with "Lightdash project must be connected to a remote
repository", as with the flag off. The refresh item in the Semantic Studio
menu follows the same rule.

While the project has no dbt connection of its own and a plain explore name
of its removed first source stays reserved, the name of that source is
reserved. The sources API refuses to add a source with that name or to rename a
source to it, with "The name "<name>" belongs to the first source of this
project, which was removed. Choose another name for this source." A join
`<name>__<model name>` is skipped until the first source returns under its own
name. If the saved plain name belongs to that first source, the warning says
the source was removed. A source that
took the name before this rule keeps it, and an edit that keeps its name is
still saved.

When the project gets a dbt connection again and another source uses the
stored name of the first source, the first source takes a free name with a
number, for example `dbt_project_2`. The project row gets the same name. This
happens only when a source took the name before the reservation, or when the
project keeps no record of the explore names of its first source.

The flag is a one-way switch for a project in one of these states:

- the first source is bound to a connection that is not the original;
- an additional source is in GitLab, Azure DevOps, dbt Cloud or a local dbt
  folder. The message names the place;
- an additional source is a source that the Lightdash CLI deploys.

With the flag off, a refresh of such a project fails at the start. The message
describes the source setup the workspace cannot refresh and directs the user to
Lightdash support. The compile step of "Save and compile" gives the same
message in the log after the connection test. Nothing is deleted. With the flag off,
a CLI deploy to a primary source that is bound to another connection still
checks the dbt target against that connection and saves the explores there,
where its explores already are. With the flag off, a preview
with no dbt connection of its own copies the upstream explores when it has no
sources, when its sources are in GitHub or Bitbucket or are uploaded manifests
only, or when the CLI deploys every source. When its sources are in
one of the other states, its refresh fails before it copies any explores. The
message describes the source setup the workspace cannot copy and directs the
user to Lightdash support.

A project with no dbt connection of its own and with sources is not one of
these states. The stored data cannot tell a project whose first source was
removed from a project that the CLI created and that got a source later. With
the flag off, both behave as before: a refresh fails with "Cannot read a dbt
manifest as this project was created via CLI and has no dbt connection
configured." and changes nothing. The sources list shows the project's own
source of type "none" first, and the sources API refuses its name for another
source. With the flag on, the sources list of such a project shows only the
stored sources, and the name of the removed first source is free unless the
project keeps the record of its explore names.

With the flag on, the Model sources page of a project with no dbt connection
of its own shows a row "Via CLI" when the project's own
source has explores. These are the explores that the CLI deployed to the
project and not to a CLI source. The row comes before the sources. It gives the
number of explores and says that they change each time someone runs
`lightdash deploy`. It has no edit or remove control, and the sources list does
not include it. A project whose first source was removed has no such explores,
so it gets no row. A project whose dbt connection was set to "none" in its
settings keeps the explores of its first source, so it gets the row. `GET /api/v1/projects/{projectUuid}/dbt-sources/cli-deployed-explores`
gives the number. It gives null with the flag off, for a project with its own
dbt connection, and when there are no such explores. The row shows no deploy
time. The compile log records the source of a deploy in `deploy`, but the row
does not read it.

An uploaded manifest source is not one of these states. A refresh with the flag
off compiles a manifest source as before, also when the source was added with
this flag on.

With the flag on, an additional source can be in GitHub, Bitbucket, GitLab,
Azure DevOps, dbt Cloud or a local dbt folder. With the flag off, an additional
source can be in GitHub or Bitbucket only, and the sources API refuses the
other places with the same message as before. With the flag off, an uploaded
manifest keeps its own rule: the API accepts it only when the flag
`mixed-warehouse-connections` is on.

A source in one of the new places has the same checks as a project's own
connection of that type, and these limits:

- A local dbt folder is allowed only where the server allows it for a
  project's own connection. Heroku installs and Lightdash Cloud refuse it with
  "This server does not allow a local dbt project as a source".
- Lightdash YAML models need a GitHub or Bitbucket source. The API refuses
  `semanticLayer: 'lightdash'` on the other places.
- A GitLab or Azure DevOps source needs a personal access token, and a dbt
  Cloud source needs an API key. A read never returns them. An edit that leaves
  them out keeps the stored values. An edit that changes the GitLab host or
  repository, the Azure DevOps organization, project or repository, or the dbt
  Cloud environment or discovery API endpoint needs them again.
- The sources list shows the repository, branch and folder of a GitLab or
  Azure DevOps source, and the folder of a local dbt source. A dbt Cloud source
  shows only its type.
- The dbt Cloud job webhook reads only the project's own connection. It does
  not refresh a dbt Cloud additional source.
- A dbt Cloud source reads the columns of a model from the dbt Cloud catalog,
  as a project's own dbt Cloud connection does. A column that is in the
  model's YAML file and not in the catalog is not read, so its dimensions and
  metrics are not in the explore.
- Explore write-back on a model of an Azure DevOps, dbt Cloud or local dbt
  source is refused with a message, as for a project's own connection of that
  type.

On the Model sources page with the flag on, the first source has the same
remove control as the other sources. The page does not compile after the last
source is removed. A project with no sources shows an empty source list with
"Add source", not the project's dbt connection form. A project whose own dbt
connection is "none" shows only its source list.

With the flag on, "Add source" also offers GitLab, Azure DevOps and dbt Cloud
for a dbt project. It offers "Local dbt project" only when the server allows
local dbt. A local dbt source has a "Project folder" field, and an empty
field uses the default folder of the server. A Lightdash YAML project still
offers GitHub and Bitbucket only.
Each place uses the form that the project's own connection uses for it. A
source has no dbt version field, because it uses the project's dbt version. A
dbt Cloud source has no target name, environment variables or webhook secret,
because the dbt Cloud webhook checks the secret on the project's own
connection. When an edit leaves a saved token or key empty, Lightdash keeps
the saved value. When the API refuses an edit that changes the connection and
leaves the token or key empty, the page shows the reason under that field.
With the flag off, "Add source" offers GitHub and Bitbucket only.

With the flag on, a project with no dbt connection of its own and at least one
source is not a CLI project. The explore page refreshes it like any other
project. A preview of such a project compiles its own copies of the sources,
so the explores carry the preview's source IDs. When the preview is created,
it inherits the upstream project's saved explore names and reservations.
An app preview also starts with the explores that the CLI deployed directly to
the upstream project. The preview keeps those explores
when it refreshes its pulled sources. A CLI preview starts with the explores
of its copied CLI sources and uses the preview's source IDs for those explores.
When its upstream project has additional sources and no dbt connection of its
own, the CLI preview starts with the saved explores of all its sources. A
deploy replaces the explores of the sources it updates and keeps the other
copies. If the server cannot assign an unnamed upload to a source because
several sources share a dbt project name, an updated CLI removes the preview
it just created.
A preview whose upstream
project has its own dbt connection, and a preview with no sources, still copy
the upstream explores. A copy uses the preview's source IDs for matching
sources and omits explores whose upstream CLI source is missing from the
preview. A CLI deploy that matches no source is refused, as on a
CLI project with sources, and the error lists only the sources the project
has. A deploy that names the first source of such a project is refused
in the same way when no source provides its dbt project. The Semantic layer page, the source editor and the branch list still read
only the project's own repository; on such a project they say that the models
are in the model sources. A project with no sources and no dbt connection of
its own is a CLI project: the refresh fails with "This project has no model
sources. Add a source in project settings, or deploy with the Lightdash CLI."
and deletes nothing. With the flag off, the refresh error and the CLI text do
not change.

With the flag on, a project can have sources that the Lightdash CLI deploys
("CLI sources"). A CLI source is a row in `project_dbt_sources` with the dbt
connection `{ type: 'none' }`. The sources API creates one with
`POST /api/v1/projects/{projectUuid}/dbt-sources` and the body
`{ "name": "<source name>", "dbtConnection": { "type": "none" } }`. The source
stores only its type and its warehouse location: the API drops a target,
selector, environment variables and `hideRefreshButton`. The sources list and
the source read return `type: 'none'`. With the flag off, the API refuses a CLI
source with the same message as for the other places.

- **Deploy.** `lightdash deploy --source <source name>` puts the explores on
  the CLI source, also the first time, when the source has no explores yet. A
  later deploy from the same dbt project finds the source from its saved
  explores, so it needs no `--source`. A deploy keeps the explores of every
  other source, pulled or deployed by the CLI. When a deploy matches no source,
  the error says to add a CLI source in project settings and deploy with
  `--source <source name>`. When a deploy is refused and the project has a CLI
  source, the error names the CLI sources and says to deploy with
  `--source <source name>`.
- **Refresh.** "Refresh dbt" and "Test & deploy" do not fetch a CLI source.
  They compile the other sources and keep the explores of each CLI source,
  with no warning. A pulled model that joins a model of a CLI source gets the
  warning "Join ... was skipped because source "<source name>" inventory is
  unavailable". When the CLI deploys every source of the project, the refresh
  fails before it saves: "The Lightdash CLI deploys every source of this
  project, so there is nothing to refresh. Run "lightdash deploy --source
  <source name>" to update its explores." Nothing is deleted.
- **Compile state.** A project with no dbt connection of its own whose only
  sources are CLI sources is a CLI project for the refresh and for previews: a
  preview of it copies the upstream explores.
- **Removal.** The removal of a CLI source deletes its explores and the record
  of its explore names, as for any source.

- **Settings page.** "Add source" offers "Lightdash CLI" for a dbt project
  and for a Lightdash YAML project. The form asks for a name and shows the
  command `lightdash deploy --source <name>`. The page starts no compile when
  a CLI source is added, renamed or removed, unless a source that Lightdash
  reads is left after a removal. A CLI source has no "Didn't compile" state.
  The refresh button of a project whose only sources are CLI sources is
  disabled and says that Lightdash reads no model sources for the project.

With the flag on, an additional source can be an uploaded dbt manifest,
without the flag `mixed-warehouse-connections`. The sources API creates one
with `POST /api/v1/projects/{projectUuid}/dbt-sources` and the body
`{ "name": "<source name>", "dbtConnection": { "type": "manifest", "manifest": "<manifest.json text>", "hideRefreshButton": false } }`.

- **Save.** The API reads the manifest at save with the check that the compile
  uses. It refuses an empty manifest, text that is not JSON, and JSON that is
  not a dbt manifest of a supported adapter and version. The request body limit
  is `LIGHTDASH_MAX_PAYLOAD`, 5 MB by default.
- **Read.** The source read and the sources list return `type: 'manifest'` and
  never the manifest text. An edit that leaves the manifest out keeps the
  stored manifest. An edit that sends a manifest replaces it.
- **Refresh.** Each refresh compiles the stored manifest like any other source.
  A manifest that fails is skipped and keeps its last explores.

Manifest sources have these limits:

- The settings page has no upload form. Only the API adds or replaces a
  manifest.
- The manifest is stored in the encrypted dbt connection of the source.
- A stale manifest stays until someone sends a new one.
- A manifest brings no `lightdash.config.yml` or project context.
- Lightdash YAML models have no manifest, so they cannot come from this source
  type.
- With the flag off, the source read returns the manifest as before.

CLI sources have these limits:

- After a rename of a CLI source, its explores carry the old source name
  until the next deploy. The source id on them stays correct, so a refresh, a
  deploy and a removal still find them.
- The first deploy to a CLI source needs `--source`, so a person runs it. An
  agent connection cannot name a source.
- A pulled model cannot join a model of a CLI source. The server has the
  explores of a CLI source, not its models.
- A deploy still replaces the project-wide settings: tags, parameters,
  defaults, table groups and project context. The last writer wins. A deploy
  always removes the spotlight categories of the pulled sources. It removes
  their parameters, defaults and table groups when the deployed config has
  that section. The next refresh adds them again.
- In a project with no dbt connection of its own, a refresh that compiles
  connected sources replaces the project context that a CLI deploy or a
  Semantic Studio publish saved. The refresh uses the context files of the
  sources it compiles.
- A deploy to a pulled source is still accepted. The next refresh replaces
  those explores.
- A preview of a project that also has pulled sources has the CLI source and
  no explores for it, until someone deploys to the preview.
- A partial deploy must leave out `--source`. A project with several sources
  accepts partial deploys only under the first-source recovery conditions above.

Preview environments turn the flag on by default, like most flags; see
[Feature flags in preview environments](preview-feature-flags.md). Turn it off
there to compare the two strategies on the same project.

## Left navigation

`left-navigation` is off by default. When on, the top navbar is replaced by a
left sidebar. It changes the web app's layout only: no backend entry point
reads it, and it grants no access. Each sidebar destination keeps the
permission and flag checks its navbar entry has.

It uses the standard resolver with no custom handler, so user and organization
Console overrides and the generic ENV lists apply. A change shows after the
page is reloaded. The browser remembers the last answer and draws that layout
while the flag loads, so the first load after a change starts in the old one. Phone-width windows and the chart editor opened from a
dashboard keep the top navbar.

## Live source integrations

Each live source integration (PostHog, HubSpot, GA4 and so on) can have its
own flag that turns it on or off for every organization or for one. None
declares one today, so every integration is always on.

To put an integration behind a flag, for example Attio:

1. Add a `FeatureFlags` value in `packages/common/src/types/featureFlags.ts`,
   named `LiveSource<Integration>` with the id `live-source-<connector>`:
   `LiveSourceAttio = 'live-source-attio'`.
2. Set `featureFlag: FeatureFlags.LiveSourceAttio` on its entry in
   `LIVE_INTEGRATION_CATALOG` (`packages/common/src/utils/liveSourceIntegrations.ts`).

Nothing else changes: no handler, no `isEnabled` check, no frontend code. The
catalog field drives everything below.

- **Resolution:** `LIGHTDASH_ENABLE/DISABLE_FEATURE_FLAGS` → organization
  override → the flag's `default_enabled` → on. A missing flag row means on,
  so declaring the flag changes nothing until the Console says otherwise. User
  overrides are ignored: the flag is organization-scoped.
- **Off means nowhere:** the integration leaves every UI surface (the
  frontend reads `GET /api/v1/ee/org/live-integrations`); its stored live data
  sources and their explores leave every listing (explores, catalog, search, AI
  agent and MCP tools, SQL runner schema); creating, editing, testing, signing
  in, querying and refreshing return 403. Delete still works. Nothing stored
  changes, so turning it back on restores everything.
- **Previews** never force these flags on, so a preview can still turn an
  integration off; the preview flag panel lists them like any flag.

Rollout through the Console:

| Goal | Console |
|---|---|
| On for everyone | nothing (no row) |
| Kill switch | flag `default_enabled` off |
| Only chosen organizations | default off, plus an organization override `true` for each |
| Off for one organization | organization override `false` |

For a gated release, create the flag with default off in the Console before
the deploy that declares it; otherwise every organization gets the integration
in between. Self-hosted instances use
`LIGHTDASH_DISABLE_FEATURE_FLAGS=live-source-<connector>`.

Code: `getDisabledLiveIntegrations` in `FeatureFlagModel`,
`ExternalConnectionService.assertLiveIntegrationEnabled`,
`packages/backend/src/utils/disabledLiveIntegrations.ts`, and
`useEnabledLiveIntegrations` in the frontend.
