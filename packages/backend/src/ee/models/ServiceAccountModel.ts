import {
    AuthTokenPrefix,
    CreateServiceAccount,
    generateSlug,
    MAX_CONTENT_SLUG_LENGTH,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    ServiceAccount,
    ServiceAccountScope,
    ServiceAccountWithToken,
    SessionUser,
    truncateSlug,
    UnexpectedDatabaseError,
    UpdateServiceAccount,
} from '@lightdash/common';
import * as crypto from 'crypto';
import { Knex } from 'knex';
import { LightdashConfig } from '../../config/parseConfig';
import { AppUserAccessTableName } from '../../database/entities/appAccess';
import { DashboardUserAccessTableName } from '../../database/entities/dashboardAccess';
import { DocumentUserAccessTableName } from '../../database/entities/documentAccess';
import { OrganizationMembershipCustomRolesTableName } from '../../database/entities/organizationMembershipCustomRoles';
import { OrganizationMembershipsTableName } from '../../database/entities/organizationMemberships';
import { ProjectMembershipsTableName } from '../../database/entities/projectMemberships';
import { RolesTableName } from '../../database/entities/roles';
import { SavedChartUserAccessTableName } from '../../database/entities/savedChartAccess';
import { SavedSqlUserAccessTableName } from '../../database/entities/savedSqlAccess';
import { SpaceUserAccessTableName } from '../../database/entities/spaces';
import { DbUser, UserTableName } from '../../database/entities/users';
import { SchedulerModel } from '../../models/SchedulerModel';
import { hash } from '../../utils/hash';
import {
    findByTokenHashWithKeyring,
    reKeyTokenHash,
} from '../../utils/tokenHashKeyring';
import { AiAgentUserAccessTableName } from '../database/entities/aiAgent';
import {
    DbServiceAccounts,
    DbUpdateServiceAccount,
    ServiceAccountsTableName,
} from '../database/entities/serviceAccounts';

const SERVICE_ACCOUNT_SLUG_LOCK_NAMESPACE = 6;

const generateUniqueSlug = async (
    trx: Knex.Transaction,
    organizationUuid: string,
    description: string,
): Promise<string> => {
    const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
    const canSlugify = /[a-z0-9]/.test(description.toLowerCase());
    const raw = canSlugify ? generateSlug(description) : '';
    const base = !raw || uuidPattern.test(raw) ? 'service-account' : raw;

    for (let i = 0; ; i += 1) {
        const suffix = i ? `-${i}` : '';
        const limit = MAX_CONTENT_SLUG_LENGTH - suffix.length;
        const slug = truncateSlug(base, limit) + suffix;
        // eslint-disable-next-line no-await-in-loop
        await trx.raw('SELECT pg_advisory_xact_lock(?, hashtext(?))', [
            SERVICE_ACCOUNT_SLUG_LOCK_NAMESPACE,
            `${organizationUuid}:${slug}`,
        ]);
        // eslint-disable-next-line no-await-in-loop
        const existing = await trx(ServiceAccountsTableName)
            .where({ organization_uuid: organizationUuid, slug })
            .first('slug');
        if (!existing) return slug;
    }
};

const USER_GRANT_TABLES = [
    SpaceUserAccessTableName,
    DashboardUserAccessTableName,
    SavedChartUserAccessTableName,
    SavedSqlUserAccessTableName,
    AppUserAccessTableName,
    DocumentUserAccessTableName,
    AiAgentUserAccessTableName,
] as const;

const DELETED_SERVICE_ACCOUNT_SCHEDULER_REASON =
    'The service account that owned this delivery was deleted.';

type DbServiceAccountWithRole = DbServiceAccounts & {
    role_uuid: string | null;
    // Joined from `users` via `created_by_user_uuid`. All three are null
    // when the FK is itself null OR when the creator's row has been
    // deleted (the FK is `ON DELETE SET NULL`).
    creator_user_uuid: string | null;
    creator_first_name: string | null;
    creator_last_name: string | null;
};

export class ServiceAccountModel {
    private readonly database: Knex;

    private readonly lightdashConfig: Pick<LightdashConfig, 'lightdashSecrets'>;

    constructor({
        database,
        lightdashConfig,
    }: {
        database: Knex;
        lightdashConfig: Pick<LightdashConfig, 'lightdashSecrets'>;
    }) {
        this.database = database;
        this.lightdashConfig = lightdashConfig;
    }

    static mapDbObjectToServiceAccount(
        data: DbServiceAccountWithRole,
    ): ServiceAccount {
        if (!data.service_account_user_uuid) {
            // Backfill migration populates this for every existing row, and
            // `ServiceAccountModel.save` always sets it for new rows. A null
            // here means the row predates the backfill and should never reach
            // runtime — fail loudly rather than silently fall back to an
            // admin spoof.
            throw new UnexpectedDatabaseError(
                `Service account ${data.service_account_uuid} is missing service_account_user_uuid`,
            );
        }
        return {
            uuid: data.service_account_uuid,
            slug: data.slug,
            organizationUuid: data.organization_uuid,
            createdAt: data.created_at,
            expiresAt: data.expires_at,
            description: data.description,
            lastUsedAt: data.last_used_at,
            rotatedAt: data.rotated_at,
            createdByUserUuid: data.created_by_user_uuid,
            createdBy: data.creator_user_uuid
                ? {
                      userUuid: data.creator_user_uuid,
                      firstName: data.creator_first_name ?? '',
                      lastName: data.creator_last_name ?? '',
                  }
                : null,
            scopes: data.scopes as ServiceAccountScope[],
            userUuid: data.service_account_user_uuid,
            roleUuid: data.role_uuid ?? null,
        };
    }

    /**
     * Returns the SELECT shape used by all read paths. Joins
     * `organization_memberships` to surface the SA's optional org-level
     * custom role assignment, and joins `users` a second time on
     * `created_by_user_uuid` so the listing UI can render "Created by …"
     * without a follow-up lookup.
     */
    private serviceAccountSelectQuery() {
        return this.database(ServiceAccountsTableName)
            .leftJoin(
                'users',
                'users.user_uuid',
                `${ServiceAccountsTableName}.service_account_user_uuid`,
            )
            .leftJoin(
                OrganizationMembershipsTableName,
                `${OrganizationMembershipsTableName}.user_id`,
                'users.user_id',
            )
            .leftJoin(
                { creator: 'users' },
                'creator.user_uuid',
                `${ServiceAccountsTableName}.created_by_user_uuid`,
            )
            .select<DbServiceAccountWithRole[]>(
                `${ServiceAccountsTableName}.*`,
                `${OrganizationMembershipsTableName}.role_uuid`,
                { creator_user_uuid: 'creator.user_uuid' },
                { creator_first_name: 'creator.first_name' },
                { creator_last_name: 'creator.last_name' },
            );
    }

    static generateToken(prefix: string = ''): string {
        return `${prefix}${crypto.randomBytes(16).toString('hex')}`;
    }

    async create({
        user,
        data,
        prefix = AuthTokenPrefix.SCIM,
    }: {
        user: SessionUser;
        data: CreateServiceAccount;
        prefix?: string;
    }): Promise<ServiceAccountWithToken> {
        const token = ServiceAccountModel.generateToken(prefix);
        return this.save(user, data, token);
    }

    // Maps the SA's scopes to an org-membership role for the DB row on
    // `organization_memberships`. The role is ornamental at v1 — runtime
    // CASL still comes from `applyServiceAccountAbilities` via the SA auth
    // middleware path in `UserModel.generateUserAbilityBuilder`.
    //
    // The semantic mapping (`org:edit -> editor`, `org:read -> viewer`)
    // reads better in admin UIs than collapsing everything to `member`,
    // and gives a safer-degradation outcome if v2 ever makes the role
    // load-bearing prematurely: "I can't do X" beats "I can't do
    // anything". `scim:manage` is mapped to `member` (explicit exception)
    // since SCIM stays on the scope-derived runtime path even at v2.
    //
    // Must stay in lockstep with `roleForScopes` in the backfill migration.
    static getRoleForScopes(
        scopes: ServiceAccountScope[],
    ): OrganizationMemberRole {
        // Prefer explicit `system:*` scopes — they map 1:1 to the org role
        // tier and let admin-UI listings show "Admin/Developer/..." rather
        // than collapsing everything onto the legacy three-bucket scheme.
        if (scopes.includes(ServiceAccountScope.SYSTEM_ADMIN)) {
            return OrganizationMemberRole.ADMIN;
        }
        if (scopes.includes(ServiceAccountScope.SYSTEM_DEVELOPER)) {
            return OrganizationMemberRole.DEVELOPER;
        }
        if (scopes.includes(ServiceAccountScope.SYSTEM_EDITOR)) {
            return OrganizationMemberRole.EDITOR;
        }
        if (scopes.includes(ServiceAccountScope.SYSTEM_INTERACTIVE_VIEWER)) {
            return OrganizationMemberRole.INTERACTIVE_VIEWER;
        }
        if (scopes.includes(ServiceAccountScope.SYSTEM_VIEWER)) {
            return OrganizationMemberRole.VIEWER;
        }
        // Legacy coarse scopes
        if (scopes.includes(ServiceAccountScope.ORG_ADMIN)) {
            return OrganizationMemberRole.ADMIN;
        }
        if (scopes.includes(ServiceAccountScope.ORG_EDIT)) {
            return OrganizationMemberRole.EDITOR;
        }
        if (scopes.includes(ServiceAccountScope.ORG_READ)) {
            return OrganizationMemberRole.VIEWER;
        }
        return OrganizationMemberRole.MEMBER;
    }

    async save(
        user: SessionUser | undefined,
        data: CreateServiceAccount,
        token: string,
    ): Promise<ServiceAccountWithToken> {
        // Permission shape: exactly one of `scopes` (legacy preset) or
        // `roleUuid` (custom org role) must drive runtime CASL. Sending both
        // is rejected so we always have one source of truth.
        const hasScopes = !!data.scopes && data.scopes.length > 0;
        const hasRoleUuid = !!data.roleUuid;
        if (hasScopes && hasRoleUuid) {
            throw new ParameterError(
                'Specify either scopes or roleUuid, not both',
            );
        }
        if (!hasScopes && !hasRoleUuid) {
            throw new ParameterError(
                'A service account must have either scopes or a roleUuid',
            );
        }

        const tokenHash = await hash(token);
        const scopes = data.scopes ?? [];
        // Ornamental org-membership role: only consulted by admin-UI listings.
        // For custom-role-driven SAs, default to MEMBER (least privilege at
        // the FK level); for legacy-scope SAs, derive from the broadest scope.
        const role = hasRoleUuid
            ? OrganizationMemberRole.MEMBER
            : ServiceAccountModel.getRoleForScopes(scopes);

        return this.database.transaction(async (trx) => {
            // If a custom role was provided, validate it belongs to the SA's
            // organization (defence against cross-org role assignment).
            if (data.roleUuid) {
                const [roleRow] = await trx(RolesTableName)
                    .where('role_uuid', data.roleUuid)
                    .andWhere('organization_uuid', data.organizationUuid)
                    .select('role_uuid');
                if (!roleRow) {
                    throw new ParameterError(
                        `Role ${data.roleUuid} not found in this organization`,
                    );
                }
            }

            // Dedicated user row for this service account. Marked
            // `is_internal = true` so listings/login/SCIM filter it out;
            // `is_active = false` defends-in-depth against any login path.
            //
            // The SA's description is used as the user's first_name so that
            // attribution surfaces ("Created by …") render as a single
            // human-readable string rather than the literal phrase
            // "Service account <description>". UI badge / robot-icon is
            // intended to differentiate the principal type visually; that's
            // a v2 polish item.
            // `last_name` must be NOT NULL, so an empty string is used.
            const [saUser] = await trx<DbUser>('users')
                .insert({
                    first_name: data.description,
                    last_name: '',
                    is_marketing_opted_in: false,
                    is_tracking_anonymized: false,
                    is_setup_complete: true,
                    is_active: false,
                    is_internal: true,
                })
                .returning('*');

            // organization_memberships keys on the integer organization_id, so
            // we need to look it up from the SA's organization_uuid.
            const [org] = await trx('organizations')
                .where('organization_uuid', data.organizationUuid)
                .select('organization_id');
            if (!org) {
                throw new UnexpectedDatabaseError(
                    `Organization ${data.organizationUuid} not found`,
                );
            }

            await trx(OrganizationMembershipsTableName).insert({
                user_id: saUser.user_id,
                organization_id: org.organization_id,
                role,
                role_uuid: data.roleUuid ?? null,
            });

            const { organizationUuid: orgUuid, description } = data;
            const slug = await generateUniqueSlug(trx, orgUuid, description);
            const [row] = await trx(ServiceAccountsTableName)
                .insert({
                    slug,
                    created_by_user_uuid: user?.userUuid || null,
                    organization_uuid: orgUuid,
                    expires_at: data.expiresAt,
                    description,
                    token_hash: tokenHash,
                    scopes,
                    service_account_user_uuid: saUser.user_uuid,
                })
                .returning('*');
            if (row === undefined) {
                throw new UnexpectedDatabaseError(
                    'Could not create service account token',
                );
            }
            // Hydrate the creator triple from the calling user — the
            // INSERT…RETURNING above doesn't carry it (no JOIN on the
            // write path). For SAs minted without a SessionUser (e.g.
            // first-run setup token), all three fields stay null.
            return {
                ...ServiceAccountModel.mapDbObjectToServiceAccount({
                    ...row,
                    role_uuid: data.roleUuid ?? null,
                    creator_user_uuid: user?.userUuid ?? null,
                    creator_first_name: user?.firstName ?? null,
                    creator_last_name: user?.lastName ?? null,
                }),
                token,
            };
        });
    }

    // In-place edit of name + Organization-scope permission. Deliberately
    // leaves `token_hash` (and expiry / project grants) untouched so existing
    // integrations keep working — the point of PROD-8133. `description` is
    // always applied and mirrored onto the SA user's `first_name`. The
    // permission is only rewritten when `scopes` or `roleUuid` is supplied;
    // a rename-only edit leaves the scopes / role membership as-is.
    async update({
        serviceAccountUuid,
        data,
    }: {
        serviceAccountUuid: string;
        data: UpdateServiceAccount;
    }): Promise<ServiceAccount> {
        // `description` mirrors onto the SA user's NOT NULL `first_name`, so
        // guard here too (not just at the service) to stay self-defending.
        if (!data.description || data.description.trim() === '') {
            throw new ParameterError('Description is required');
        }

        // Same permission-shape invariant as `save`, minus the "at least one"
        // requirement: editing the name without changing access is valid.
        const hasScopes = !!data.scopes && data.scopes.length > 0;
        const hasRoleUuid = !!data.roleUuid;
        if (hasScopes && hasRoleUuid) {
            throw new ParameterError(
                'Specify either scopes or roleUuid, not both',
            );
        }

        return this.database.transaction(async (trx) => {
            const [existing] = await trx(ServiceAccountsTableName)
                .where('service_account_uuid', serviceAccountUuid)
                .select('organization_uuid', 'service_account_user_uuid');
            if (!existing) {
                throw new NotFoundError(
                    `Service account ${serviceAccountUuid} not found`,
                );
            }
            if (!existing.service_account_user_uuid) {
                throw new UnexpectedDatabaseError(
                    `Service account ${serviceAccountUuid} is missing service_account_user_uuid`,
                );
            }

            const backingUser = await trx(UserTableName)
                .where('user_uuid', existing.service_account_user_uuid)
                .first('user_id')
                .forUpdate();
            if (!backingUser) {
                throw new UnexpectedDatabaseError(
                    `Service account ${serviceAccountUuid} is missing its backing user`,
                );
            }

            const serviceAccountUpdate: DbUpdateServiceAccount = {
                description: data.description,
            };

            // Permission change: rewrite the SA row's scopes and the backing
            // user's org-membership role together so the runtime CASL source
            // of truth stays consistent. Switching to a custom role clears
            // the legacy scopes; switching to scopes clears the role link.
            if (hasScopes || hasRoleUuid) {
                if (data.roleUuid) {
                    const [roleRow] = await trx(RolesTableName)
                        .where('role_uuid', data.roleUuid)
                        .andWhere(
                            'organization_uuid',
                            existing.organization_uuid,
                        )
                        .select('role_uuid');
                    if (!roleRow) {
                        throw new ParameterError(
                            `Role ${data.roleUuid} not found in this organization`,
                        );
                    }
                }

                const scopes = data.scopes ?? [];
                const role = hasRoleUuid
                    ? OrganizationMemberRole.MEMBER
                    : ServiceAccountModel.getRoleForScopes(scopes);
                serviceAccountUpdate.scopes = scopes;

                await trx(OrganizationMembershipsTableName)
                    .update({ role, role_uuid: data.roleUuid ?? null })
                    .whereIn(
                        'user_id',
                        trx('users')
                            .where(
                                'user_uuid',
                                existing.service_account_user_uuid,
                            )
                            .select('user_id'),
                    );
                // A singular write replaces the whole role set, so extras go too.
                await trx(OrganizationMembershipCustomRolesTableName)
                    .whereIn(
                        'user_id',
                        trx('users')
                            .where(
                                'user_uuid',
                                existing.service_account_user_uuid,
                            )
                            .select('user_id'),
                    )
                    .delete();
            }

            const updatedServiceAccounts = await trx(ServiceAccountsTableName)
                .update(serviceAccountUpdate)
                .where('service_account_uuid', serviceAccountUuid);
            if (updatedServiceAccounts === 0) {
                throw new NotFoundError(
                    `Service account ${serviceAccountUuid} no longer exists`,
                );
            }
            await trx('users')
                .update({ first_name: data.description })
                .where('user_uuid', existing.service_account_user_uuid);

            const [row] = await this.serviceAccountSelectQuery()
                .transacting(trx)
                .where(
                    `${ServiceAccountsTableName}.service_account_uuid`,
                    serviceAccountUuid,
                );
            return ServiceAccountModel.mapDbObjectToServiceAccount(row);
        });
    }

    // The backing user row is kept so `created_by_user_uuid` references on
    // content keep resolving; its memberships and grants go, or the deleted
    // account would still show up in access lists.
    async delete(
        serviceAccountUuid: string,
        deletedByUserUuid: string | null,
    ): Promise<void> {
        await this.database.transaction(async (trx) => {
            const [deleted] = await trx(ServiceAccountsTableName)
                .delete()
                .where('service_account_uuid', serviceAccountUuid)
                .returning(['service_account_user_uuid', 'organization_uuid']);
            const userUuid = deleted?.service_account_user_uuid;
            if (!userUuid) {
                return;
            }
            const backingUser = await trx(UserTableName)
                .where('user_uuid', userUuid)
                .first('user_id');
            if (!backingUser) {
                return;
            }
            // Filters on both key columns so the delete uses the primary key.
            await trx(OrganizationMembershipsTableName)
                .where('user_id', backingUser.user_id)
                .whereIn(
                    'organization_id',
                    trx('organizations')
                        .where('organization_uuid', deleted.organization_uuid)
                        .select('organization_id'),
                )
                .delete();
            await trx(ProjectMembershipsTableName)
                .where('user_id', backingUser.user_id)
                .delete();
            await USER_GRANT_TABLES.reduce<Promise<void>>(
                async (previous, table) => {
                    await previous;
                    await trx(table).where('user_uuid', userUuid).delete();
                },
                Promise.resolve(),
            );
            // Without access its deliveries could only fail.
            await SchedulerModel.pauseSchedulersCreatedBy(trx, {
                createdByUserUuid: userUuid,
                reason: DELETED_SERVICE_ACCOUNT_SCHEDULER_REASON,
                notifyUserUuid: deletedByUserUuid,
            });
        });
    }

    async updateUsedDate(serviceAccountUuid: string): Promise<void> {
        await this.database(ServiceAccountsTableName)
            .update({
                last_used_at: new Date(),
            })
            .where('service_account_uuid', serviceAccountUuid);
    }

    async rotate({
        serviceAccountUuid,
        rotatedByUserUuid,
        expiresAt,
        prefix = AuthTokenPrefix.SCIM,
    }: {
        serviceAccountUuid: string;
        rotatedByUserUuid: string;
        expiresAt: Date;
        prefix?: string;
    }): Promise<ServiceAccountWithToken> {
        const token = ServiceAccountModel.generateToken(prefix);
        const tokenHash = await hash(token);

        await this.database(ServiceAccountsTableName)
            .update({
                rotated_at: new Date(),
                rotated_by_user_uuid: rotatedByUserUuid,
                expires_at: expiresAt,
                token_hash: tokenHash,
            })
            .where('service_account_uuid', serviceAccountUuid);
        const [row] = await this.serviceAccountSelectQuery().where(
            `${ServiceAccountsTableName}.service_account_uuid`,
            serviceAccountUuid,
        );
        return {
            ...ServiceAccountModel.mapDbObjectToServiceAccount(row),
            token,
        };
    }

    // Swaps in a caller-supplied token, keeping the service account and its
    // backing user (unlike delete + save, which leaves the old user behind).
    async replaceToken({
        serviceAccountUuid,
        token,
        expiresAt,
    }: {
        serviceAccountUuid: string;
        token: string;
        expiresAt: Date | null;
    }): Promise<void> {
        const tokenHash = await hash(token);
        const updated = await this.database(ServiceAccountsTableName)
            .update({ token_hash: tokenHash, expires_at: expiresAt })
            .where('service_account_uuid', serviceAccountUuid);
        if (updated === 0) {
            throw new NotFoundError(
                `Service account ${serviceAccountUuid} not found`,
            );
        }
    }

    async getSpaceShareCandidates(
        organizationUuid: string,
        userUuids?: string[],
    ): Promise<Pick<ServiceAccount, 'userUuid' | 'description'>[]> {
        const query = this.database(ServiceAccountsTableName)
            .where('organization_uuid', organizationUuid)
            .whereNotNull('service_account_user_uuid')
            .whereRaw('NOT (scopes @> ?)', [[ServiceAccountScope.SCIM_MANAGE]])
            .select<Pick<ServiceAccount, 'userUuid' | 'description'>[]>({
                userUuid: 'service_account_user_uuid',
                description: 'description',
            });
        if (userUuids) {
            void query.whereIn('service_account_user_uuid', userUuids);
        }
        return query;
    }

    async getCreatorForAccountUser(
        organizationUuid: string,
        accountUserUuid: string,
    ): Promise<string | null> {
        const account = await this.database(ServiceAccountsTableName)
            .where({
                organization_uuid: organizationUuid,
                service_account_user_uuid: accountUserUuid,
            })
            .first('created_by_user_uuid');
        return account?.created_by_user_uuid ?? null;
    }

    async getAllForOrganization(
        organizationUuid: string,
        scopes?: ServiceAccountScope[],
    ): Promise<ServiceAccount[]> {
        const query = this.serviceAccountSelectQuery().where(
            `${ServiceAccountsTableName}.organization_uuid`,
            organizationUuid,
        );
        if (scopes) {
            // scopes <@ ? returns true only if the database's scopes array is a full subset of elements from the provided scopes array
            void query.whereRaw(`${ServiceAccountsTableName}.scopes <@ ?`, [
                scopes,
            ]);
        }
        const rows = await query;
        return rows.map(ServiceAccountModel.mapDbObjectToServiceAccount);
    }

    async getTokenbyUuid(
        serviceAccountUuid: string,
    ): Promise<ServiceAccount | undefined> {
        const [row] = await this.serviceAccountSelectQuery().where(
            `${ServiceAccountsTableName}.service_account_uuid`,
            serviceAccountUuid,
        );
        return row && ServiceAccountModel.mapDbObjectToServiceAccount(row);
    }

    async findByToken(token: string): Promise<ServiceAccount | undefined> {
        const findRowByTokenHashes = (tokenHashes: string[]) =>
            this.serviceAccountSelectQuery().whereIn(
                `${ServiceAccountsTableName}.token_hash`,
                tokenHashes,
            );
        const match = await findByTokenHashWithKeyring(
            token,
            this.lightdashConfig.lightdashSecrets,
            findRowByTokenHashes,
        );
        if (match === undefined) {
            return undefined;
        }
        const { row } = match;
        await reKeyTokenHash(this.database, {
            table: ServiceAccountsTableName,
            primaryKeyColumn: 'service_account_uuid',
            primaryKey: row.service_account_uuid,
            previousTokenHash: row.token_hash,
            activeTokenHash: match.activeTokenHash,
        });
        return ServiceAccountModel.mapDbObjectToServiceAccount(row);
    }
}
