# Authorization Roles And Permissions

This folder is the main authorization surface for Lightdash. TypeScript files are the source of truth; this note is a map for agents.

## Core Files

| File                                    | Purpose                                                                                                           |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `index.ts`                              | Builds user abilities by combining org + project membership layers. Chooses system-role path or custom-role path. |
| `organizationMemberAbility.ts`          | Built-in organization-role CASL rules.                                                                            |
| `projectMemberAbility.ts`               | Built-in project-role CASL rules.                                                                                 |
| `scopes.ts`                             | Scope vocabulary and conditions for custom roles. Exhaustive permission list lives here, not in this doc.         |
| `scopeAbilityBuilder.ts`                | Converts custom-role scopes into CASL rules.                                                                      |
| `roleToScopeMapping.ts`                 | Maps built-in project roles to equivalent scopes; parity tests catch drift.                                       |
| `serviceAccountAbility.ts`              | Legacy service-account scopes plus `system:*` delegation.                                                         |
| `types.ts`                              | CASL subject/action type definitions.                                                                             |
| `../types/organizationMemberProfile.ts` | Organization system role enum and labels.                                                                         |
| `../types/projectMemberRole.ts`         | Project system role enum, labels, and system-role order.                                                          |
| `../types/space.ts`                     | Space role enum and space access types.                                                                           |

## Ability Model

A user's ability is the union of two independent layers:

| Layer        | Source                                                                | Builder                                                                                                                                                                                                                                                 |
| ------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Organization | `organization_memberships` (+ `organization_membership_custom_roles`) | `organizationMemberAbility.ts` when `role_uuid` is null (system role); `buildAbilityFromScopes` when `role_uuid` is set — org-level custom roles, for both human users and service accounts. Extra custom roles from the join table are unioned on top. |
| Project      | `project_memberships` / `project_group_access` (+ `*_custom_roles`)   | `projectMemberAbility.ts` when `role_uuid` is null; `buildAbilityFromScopes` when `role_uuid` is set. Extra custom roles from the join tables are unioned on top.                                                                                       |

CASL rules are additive. Project permissions cannot revoke organization permissions. If the org layer grants a permission, a narrower project custom role cannot remove it.

Org-level custom roles are a supported human-user surface. Assigning one (`upsertOrganizationUserRoleAssignment` with a custom `roleId`) sets `organization_memberships.role_uuid` and stores `role = 'member'`; the role's `level` must be `'organization'` (validated at assign time, alongside an org-ownership check). At runtime, when `role_uuid` is set and custom roles are enabled, the org layer is built from that role's scopes and the stored `member` is a **placeholder** that grants nothing — a custom role in the primary slot does not add on top of a system role. So a custom-only set must be self-contained: it has to list every org scope its users need (including basic `view:*`), because no system-role defaults apply underneath it. This mirrors project custom roles in the primary slot. Custom roles held as _extras_ (see role sets below) behave differently: they are unioned on top of whatever sits in the slot, so they can only widen a system base, never narrow it. SCIM and users-as-code write full role sets (`setUserOrgAndProjectRoleSets` / `additionalRoles`); a single-role write from any surface replaces the whole set.

## Role Sets (Multiple Roles Per Level)

A membership holds a **role set**: at most one system role plus any number of custom roles (`OrganizationRoleSet` / `ProjectRoleSet` in `types/roles.ts`). Storage keeps the primary slot (`role` / `role_uuid`, semantics above unchanged) and stores the _additional_ custom roles in `organization_membership_custom_roles`, `project_membership_custom_roles`, `project_group_access_custom_roles`. `RolesModel.replace*RoleSet` writes a set atomically; every singular writer replaces the whole set (extras cleared).

At runtime the extra roles are unioned on top of the slot (`getUserAbilityBuilder` — `orgExtraRoleUuids`, `ProjectAbilityProfile.extraRoleUuids`), so a system base is never narrowed and a custom-only set (slot = custom role + placeholder, no extras or more customs) is the only way to build a restrictive profile. Inherited space access is derived from the union too (`getProjectRoleForRoleSetSpaceAccess` / `getOrganizationRoleForRoleSetSpaceAccess`: system role or scope-derived role, whichever is higher). Never emit `cannot` rules; `collapseAbilityRules` depends on the rule set staying purely additive.

## Custom Roles Are Part Of The Contract

Do not reason about authorization only from built-in role hierarchy files. `ProjectRoleOrder`, `OrganizationMemberRole`, `projectMemberAbility.ts`, and `organizationMemberAbility.ts` describe stock roles only. Custom roles grant arbitrary individual scopes, so they do not fit a linear viewer → admin hierarchy.

Treat each scope in `scopes.ts` as a user-facing permission contract:

- Adding a new permission means adding/updating the scope vocabulary, not only adding a `can(...)` call to a system role.
- Renaming, splitting, merging, or removing a scope needs a `scoped_roles` migration so existing custom roles keep their intended access. See [Changing The Scope Vocabulary](#changing-the-scope-vocabulary).
- `roleToScopeMapping.ts` must stay aligned with system-role abilities so duplicated system roles and parity tests keep working.
- A role's `level` (`'project' | 'organization'`) gates which scopes it may hold and where it can be assigned: org-level roles may only contain org-assignable scopes (`getOrgAssignableScopes` / `isScopeAssignableAtLevel`) and build org-level conditions with `{ organizationUuid }`; project-level roles build project-level conditions with `{ projectUuid }`. This applies to both human-user and service-account custom roles.
- Org-level grants are deliberately hard to restrict with project-level custom roles because layers are additive.
- `manage:PersonalAccessToken` becomes authoritative on the organization primary slot only for orgs opted in via `CommercialFeatureFlags.PatScopeAuthoritative` on a licensed deployment (`patScopeAuthoritative` in `index.ts`): the role emits no token rule unless it lists the scope, downstream scope sets have the scope stripped, and the deployment config (`DISABLE_PAT`, `PAT_ALLOWED_ORG_ROLES`) still caps it. Without the opt-in, every scope set keeps inheriting token access from the config, as always.

## Changing The Scope Vocabulary

A custom role names its scopes as strings in two places, and only one of them is ours:

- Rows in `scoped_roles`. A migration can update these.
- Role files that customers keep in git and upload with `lightdash upload`. Nothing can update these. The upload refuses a role that names a scope `scopes.ts` does not define.

This applies even when the scope belongs to a feature behind a flag: the scope is in the vocabulary, so customers can download it and upload it again.

| Change | Stored roles | Role files |
| --- | --- | --- |
| Add a scope | No change. | No change. |
| Rename a scope | `UPDATE scoped_roles SET scope_name = 'new' WHERE scope_name = 'old'`. | Files that name the old scope stop uploading. |
| Split a scope | Backfill the new scope for every role that has the original. See `20260417111420_grant_custom_fields_to_custom_sql_roles.ts`. | No change while the original name stays. |
| Remove a scope | Delete the orphaned rows. Otherwise `UserModel` logs a warning on every ability build. See `20260519142606_remove_legacy_dashboard_export_scopes.ts`. | Files that name the scope stop uploading. |

Removing or renaming a scope is a breaking change for role files. Release-safety reports it on every endpoint that accepts `scopes` and fails the pull request until you choose one of these:

1. Keep the old name defined but unused for a few releases, and remove it after the release notes have told customers to delete it.
2. Declare the break in `release-safety.declarations.json`. Name every removed scope in the reason, because that text goes into the release notes.

Wrap scope backfills in `try/catch` and log a manual fix on failure, so a failed cleanup never blocks later migrations. State the data change in the PR description.

## Role Types

| Type                       | Meaning                                                                                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Built-in organization role | `member`, `viewer`, `interactive_viewer`, `editor`, `developer`, `admin`; implemented in `organizationMemberAbility.ts`.                                                            |
| Built-in project role      | `viewer`, `interactive_viewer`, `editor`, `developer`, `admin`; implemented in `projectMemberAbility.ts`.                                                                           |
| Custom role                | Row in `roles` plus rows in `scoped_roles`; assigned to project users/groups, or to service accounts through their internal org membership. Built through `scopeAbilityBuilder.ts`. |
| Space role                 | Direct user/group access on a space; affects content rules that check `access` and `SpaceMemberRole`.                                                                               |

Built-in roles inherit by function calls (`admin` calls `developer`, etc.). Custom roles do not inherit; they are exactly the selected scopes plus conditions.

## Scope Conditions

Scope suffixes are condition hints, not hierarchy levels:

| Suffix      | Usual meaning                                                                      |
| ----------- | ---------------------------------------------------------------------------------- |
| `@self`     | Current user only, usually `userUuid` or `createdByUserUuid`.                      |
| `@space`    | Requires matching space access, usually editor/admin depending on scope.           |
| `@assigned` | Requires assigned space access, currently space admin for `manage:Space@assigned`. |
| `@public`   | Public/inherited content or space condition.                                       |
| `@preview`  | Preview project condition.                                                         |

Always verify exact conditions in `scopes.ts`; suffix names are shorthand only.

## Principal Types

| Principal             | Permission behavior                                                                                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser session user  | Uses the authenticated user's org/project membership rows.                                                                                                                                                      |
| Personal access token | Inherits the owning user's membership rows.                                                                                                                                                                     |
| Service account       | Uses its linked internal user/org membership: custom role when `organization_memberships.role_uuid` is set, otherwise legacy service-account scopes; `system:*` delegates to organization system-role builders. |
| SCIM token            | Uses constrained legacy `scim:manage`, not the normal role stack.                                                                                                                                               |
| Embed JWT             | Built in `jwtAbility.ts`, not from normal memberships. Embed-group scopes held by the token's write actor are imported on top (see below).                                                                      |

## Embed Permissions: Scopes, Not JWT Flags

New embedded capabilities are controlled by `ScopeGroup.EMBED` scopes on the embed's write actor (the `writeActions` user or service account), never by new boolean flags on the JWT `content`. Embedders grant or withhold a capability by giving that actor a system or custom role.

- Add a `view:Embed*` scope in `scopes.ts`, give it to the right built-in roles (`*_EMBED_SUBJECTS` in `types.ts`, `roleToScopeMapping.ts`), and check its CASL subject in the backend and frontend.
- `applyEmbedScopeAbilities` (`embedPermissions.ts`) imports the actor's embed scopes into the JWT ability. Dashboard tokens only import them in `permissionsMode: 'roles'`.
- Existing flags (`canExportCsv`, `canExplore`, `canViewDebugInfo`, …) are a public contract: keep them working, but do not add new ones.

## Practical Rules For Changes

| Rule                                                                    | Why it matters                                                       |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Add new CASL subjects to `types.ts`.                                    | Keeps action/subject checks typed.                                   |
| Add custom-role coverage to `scopes.ts`.                                | Custom roles cannot grant permissions without a scope.               |
| Update `organizationMemberAbility.ts` and/or `projectMemberAbility.ts`. | Built-in roles are hard-coded there.                                 |
| Update `roleToScopeMapping.ts`.                                         | Keeps built-in roles and custom-role scope equivalents aligned.      |
| Add `scoped_roles` migrations for scope vocabulary changes.             | Existing custom roles persist scope names as strings.                |
| Run parity tests when touching roles/scopes.                            | They catch missing scope mappings and ability drift.                 |
| Check both org and project layers when debugging.                       | Either additive layer can grant access.                              |
| Check space access for private/assigned content.                        | Many content rules depend on `access` entries and `SpaceMemberRole`. |

See also:

- `docs/authentication-and-roles.md`
- `docs/authorization-scopes.md`
- `docs/service-accounts.md`
