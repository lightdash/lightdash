# Operation access

A **capture** (image or PDF export, scheduled delivery, Slack unfurl, data app PDF) loads a page in the headless browser with a capture session. That session has a read-only **access limit**. An OAuth token has a limit derived from its scopes. Terms: [`docs/capture/CONTEXT.md`](../../../../../docs/capture/CONTEXT.md).

## What a capture request reaches

Under enforce (the default), `captureSession.ts` hides the session's user from every request. Then:

- **Token-auth routes**: `allowApiKeyAuthentication`, `allowApiKeyAuthenticationIfPresent` and `allowOauthAuthentication` call `restoreCaptureSession` first. The handler sees the user with a read-only CASL ability.
- **Any other route** sees an anonymous request: `isAuthenticated` returns 401, and an optional user is `undefined`.
- **Read** means `classifyOperationAccess(action, subject) === 'read'` (`classification.ts`): `view`, `export`, and the `manage`/`create` pairs in `readOperations`. A pair absent from `CLASSIFIED_OPERATIONS` is refused.
- **Guarded operations**: `requireOperationAccess(key)` passes when the key is `'read'` in `GUARDED_OPERATIONS`. Keys in `REFUSED_TO_CAPTURES` (exports that start another capture, MCP) are refused in every mode.

So a read route behind token auth already works for captures. It breaks when it sits outside token auth, or when its handler checks a write action (`can('manage', 'AiAgent')`, `can('update', …)`) to decide whether the user may read.

## Making a route work for captures

When a page that a capture loads fetches a new route, or an existing fetch starts failing in captures:

1. Mount the route behind one of the three token-auth middlewares.
2. Authorize the read with a read action on its subject, usually `view`. Add a pair to `readOperations` only when that action never writes for that subject: every check of the pair then counts as a read, for captures and OAuth `read` scopes alike.
3. Register the route for the inventory: a CASL-checked route goes in `CASL_CHECKED_ROUTES`, and a guarded one gets a `GUARDED_OPERATIONS` key (`routeInventory.test.ts` fails on a token-auth route with neither).
4. Run `pnpm -F backend test src/auth/operationAccess`. In the `accessDecisions` snapshot diff, every changed `capture-*` cell must be one you intended. Update the snapshot only after reading the diff.

Done when the tests pass and a live capture of the page logs no `access_refusal` for the route.

## Reading the refusal log

Under enforce, a capture writes `access_refusal` (`credential: 'capture'`) only for a request that failed, so each line names a request the limit blocked:

- `subjectType: 'UnclassifiedRoute'`: the route is outside token auth (step 1).
- Any other `subjectType`: a write check or unclassified pair (step 2), or a guarded operation.

The org flag `capture-access-limit-log-only` turns enforcement off for one organization and logs what it would refuse. See "Capture access limit rollback" in [`docs/feature-flags.md`](../../../../../docs/feature-flags.md).
