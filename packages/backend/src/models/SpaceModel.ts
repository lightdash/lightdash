import {
    ChartKind,
    ChartSourceType,
    ChartType,
    CommercialFeatureFlags,
    ConflictError,
    ContentType,
    ForbiddenError,
    generateSlug,
    getLtreePathFromSlug,
    NotFoundError,
    ParameterError,
    Space,
    SpaceDashboard,
    SpaceGroup,
    SpaceMemberRole,
    SpaceQuery,
    UpdateSpace,
    type DataAppContent,
    type PersonalSpaceSummary,
    type SpaceSummaryBase,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { Knex } from 'knex';
import { AppsTableName } from '../database/entities/apps';
import { ComposerChartsTableName } from '../database/entities/composerCharts';
import {
    DashboardsTableName,
    DashboardVersionsTableName,
} from '../database/entities/dashboards';
import { EmailTableName } from '../database/entities/emails';
import {
    FeatureFlagOverridesTableName,
    FeatureFlagsTableName,
} from '../database/entities/featureFlags';
import { GroupMembershipTableName } from '../database/entities/groupMemberships';
import { GroupTableName } from '../database/entities/groups';
import { OrganizationMembershipsTableName } from '../database/entities/organizationMemberships';
import {
    DbOrganization,
    OrganizationTableName,
} from '../database/entities/organizations';
import {
    DbPinnedList,
    DBPinnedSpace,
    PinnedChartTableName,
    PinnedDashboardTableName,
    PinnedListTableName,
    PinnedSpaceTableName,
} from '../database/entities/pinnedList';
import { ProjectGroupAccessTableName } from '../database/entities/projectGroupAccess';
import { ProjectMembershipsTableName } from '../database/entities/projectMemberships';
import { DbProject, ProjectTableName } from '../database/entities/projects';
import { ScopedRolesTableName } from '../database/entities/roles';
import {
    SavedChartsTableName,
    SavedChartVersionsTableName,
} from '../database/entities/savedCharts';
import { SavedSqlTableName } from '../database/entities/savedSql';
import {
    DbSpace,
    SpaceGroupAccessTableName,
    SpaceTableName,
    SpaceUserAccessTableName,
} from '../database/entities/spaces';
import { UserTableName } from '../database/entities/users';
import { DbValidationTable } from '../database/entities/validation';
import { BoltSearchService } from '../services/BoltSearchService/BoltSearchService';
import { traceSpan } from '../tracing/tracing';
import { wrapSentryTransaction } from '../utils';
import {
    acquireProjectSlugLock,
    acquireSpaceAccessLock,
    generateUniqueSlugScopedToProject,
} from '../utils/SlugUtils';
import { chartTypeIconSql, toChartTypeIcon } from './chartTypeIcon';
import { dataAppContentConfiguration } from './ContentModel/ContentConfigurations/DataAppContentConfiguration';
import type { SummaryContentRow } from './ContentModel/ContentModelTypes';
import type { GetDashboardDetailsQuery } from './DashboardModel/DashboardModel';
import { leftJoinLatestDashboardVersion } from './DashboardModel/latestDashboardVersion';
import { spaceGroupAccessQuery } from './spaceGroupAccessQuery';

type SpaceModelArguments = {
    database: Knex;
    boltSearchService?: BoltSearchService;
};

const SERVICE_ACCOUNTS_TABLE_NAME = 'service_accounts';

export type SpaceCodeModel = {
    organizationUuid: string;
    projectUuid: string;
    uuid: string;
    name: string;
    slug: string;
    path: string;
    parentSpaceUuid: string | null;
    inheritParentPermissions: boolean;
    projectMemberAccessRole: SpaceMemberRole | null;
    isDefaultUserSpace: boolean;
};

export type SpaceCodeAccessInput = {
    inheritParentPermissions: boolean;
    projectMemberAccessRole: SpaceMemberRole | null;
    users: Array<{ email: string; role: SpaceMemberRole }>;
    groups: Array<{ name: string; role: SpaceMemberRole }>;
};

export type ResolvedSpaceCodeUserAccess = {
    userUuid: string;
    role: SpaceMemberRole;
};

export type ApplySpaceAsCodeInput = {
    projectUuid: string;
    userId: number;
    actorUserUuid: string;
    actorServiceAccountUuid: string | null;
    spaceUuid: string | null;
    name: string;
    path: string;
    parentSpaceUuid: string | null;
    inheritParentPermissionsOnCreate: boolean;
    copyParentAccessOnLegacyCreate?: boolean;
    access?: SpaceCodeAccessInput;
    resolvedServiceAccounts?: ResolvedSpaceCodeUserAccess[];
};

type SpaceCodeQueryRow = Omit<SpaceCodeModel, 'projectMemberAccessRole'> & {
    projectMemberAccessRole: string | null;
};

export type CascadedDocument = {
    documentUuid: string;
    projectUuid: string;
};

export type CascadedComposerChart = {
    composerChartUuid: string;
    projectUuid: string;
};

/** Content that follows its Space in SQL, inside the Space's transaction. */
export type CascadedSpaceContent = {
    documents: CascadedDocument[];
    composerCharts: CascadedComposerChart[];
};

type DocumentUuidRow = { document_uuid: string; project_uuid: string };
type ComposerChartUuidRow = {
    composer_chart_uuid: string;
    project_uuid: string;
};

const toCascadedContent = (
    documents: DocumentUuidRow[],
    composerCharts: ComposerChartUuidRow[],
): CascadedSpaceContent => ({
    documents: documents.map((row) => ({
        documentUuid: row.document_uuid,
        projectUuid: row.project_uuid,
    })),
    composerCharts: composerCharts.map((row) => ({
        composerChartUuid: row.composer_chart_uuid,
        projectUuid: row.project_uuid,
    })),
});

export class SpaceModel {
    readonly database: Knex;

    public MOST_POPULAR_OR_RECENTLY_UPDATED_LIMIT: number;

    private readonly boltSearchService: BoltSearchService;

    constructor(args: SpaceModelArguments) {
        this.database = args.database;
        this.boltSearchService =
            args.boltSearchService ?? new BoltSearchService();
        this.MOST_POPULAR_OR_RECENTLY_UPDATED_LIMIT = 10;
    }

    private static async querySpacesForCode(
        {
            projectUuid,
            path,
            spaceUuid,
        }: {
            projectUuid: string;
            path?: string;
            spaceUuid?: string;
        },
        trx: Knex,
    ): Promise<SpaceCodeModel[]> {
        const query = trx(SpaceTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .innerJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .select<SpaceCodeQueryRow[]>({
                organizationUuid: `${OrganizationTableName}.organization_uuid`,
                projectUuid: `${ProjectTableName}.project_uuid`,
                uuid: `${SpaceTableName}.space_uuid`,
                name: `${SpaceTableName}.name`,
                slug: `${SpaceTableName}.slug`,
                path: `${SpaceTableName}.path`,
                parentSpaceUuid: `${SpaceTableName}.parent_space_uuid`,
                inheritParentPermissions: `${SpaceTableName}.inherit_parent_permissions`,
                projectMemberAccessRole: `${SpaceTableName}.project_member_access_role`,
                isDefaultUserSpace: `${SpaceTableName}.is_default_user_space`,
            });

        if (path !== undefined) {
            void query.where(`${SpaceTableName}.path`, path);
        }
        if (spaceUuid !== undefined) {
            void query.where(`${SpaceTableName}.space_uuid`, spaceUuid);
        }

        const rows = await query
            .orderByRaw('nlevel(??)', [`${SpaceTableName}.path`])
            .orderBy(`${SpaceTableName}.path`)
            .orderBy(`${SpaceTableName}.space_uuid`);

        return rows.map((row) => ({
            ...row,
            projectMemberAccessRole:
                (row.projectMemberAccessRole as SpaceMemberRole) ?? null,
        }));
    }

    async findPersonalSpace(
        projectUuid: string,
        userId: number,
    ): Promise<PersonalSpaceSummary | null> {
        const row = await this.database(SpaceTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .where(`${SpaceTableName}.is_default_user_space`, true)
            .where(`${SpaceTableName}.created_by_user_id`, userId)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .first<PersonalSpaceSummary | undefined>({
                uuid: `${SpaceTableName}.space_uuid`,
                name: `${SpaceTableName}.name`,
                slug: `${SpaceTableName}.slug`,
            });
        return row ?? null;
    }

    async getSpaceNames(
        spaceUuids: string[],
    ): Promise<Array<{ uuid: string; name: string }>> {
        if (spaceUuids.length === 0) return [];
        return this.database(SpaceTableName)
            .whereIn(`${SpaceTableName}.space_uuid`, spaceUuids)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .select<Array<{ uuid: string; name: string }>>({
                uuid: `${SpaceTableName}.space_uuid`,
                name: `${SpaceTableName}.name`,
            });
    }

    async getSpacesByProjectUuid(
        projectUuid: string,
        { trx = this.database }: { trx?: Knex } = {},
    ): Promise<SpaceCodeModel[]> {
        return SpaceModel.querySpacesForCode({ projectUuid }, trx);
    }

    async findByProjectAndPath(
        projectUuid: string,
        path: string,
        { trx = this.database }: { trx?: Knex } = {},
    ): Promise<SpaceCodeModel[]> {
        return SpaceModel.querySpacesForCode({ projectUuid, path }, trx);
    }

    private static async lockSpaceAccessChain(
        trx: Knex,
        projectId: number,
        startingSpaceUuid: string,
        visitedSpaceUuids = new Set<string>(),
    ): Promise<void> {
        if (visitedSpaceUuids.has(startingSpaceUuid)) {
            throw new ParameterError('Space hierarchy contains a parent cycle');
        }
        visitedSpaceUuids.add(startingSpaceUuid);

        await acquireSpaceAccessLock(trx, startingSpaceUuid);
        const space: { parentSpaceUuid: string | null } | undefined = await trx(
            SpaceTableName,
        )
            .where({
                project_id: projectId,
                space_uuid: startingSpaceUuid,
            })
            .whereNull('deleted_at')
            .first({ parentSpaceUuid: 'parent_space_uuid' })
            .forShare();

        if (space === undefined) {
            throw new ParameterError(
                'Space hierarchy changed while applying space as code',
            );
        }

        if (space.parentSpaceUuid !== null) {
            await SpaceModel.lockSpaceAccessChain(
                trx,
                projectId,
                space.parentSpaceUuid,
                visitedSpaceUuids,
            );
        }
    }

    private static async lockActorAuthorizationSources(
        trx: Knex,
        {
            userId,
            userUuid,
            serviceAccountUuid,
            organizationId,
            organizationUuid,
            projectId,
            projectUuid,
            directUserUuids,
            directGroupUuids,
            desiredUsers,
            desiredGroups,
            directAccessSpaceUuid,
        }: {
            userId: number;
            userUuid: string;
            serviceAccountUuid: string | null;
            organizationId: number;
            organizationUuid: string;
            projectId: number;
            projectUuid: string;
            directUserUuids: string[];
            directGroupUuids: string[];
            desiredUsers: Array<{ userUuid: string; email: string | null }>;
            desiredGroups: Array<{ groupUuid: string; name: string }>;
            directAccessSpaceUuid: string | null;
        },
    ): Promise<ResolvedSpaceCodeUserAccess[]> {
        const userUuids = [
            ...new Set([
                userUuid,
                ...directUserUuids,
                ...desiredUsers.map((desiredUser) => desiredUser.userUuid),
            ]),
        ].sort();
        const lockedUsers = await trx(UserTableName)
            .whereIn('user_uuid', userUuids)
            .select<
                Array<{
                    userId: number;
                    userUuid: string;
                    isActive: boolean;
                    isInternal: boolean;
                }>
            >({
                userId: 'user_id',
                userUuid: 'user_uuid',
                isActive: 'is_active',
                isInternal: 'is_internal',
            })
            .orderBy('user_uuid')
            .forShare();
        const actor = lockedUsers.find(
            (lockedUser) =>
                lockedUser.userId === userId &&
                lockedUser.userUuid === userUuid,
        );
        if (actor === undefined) {
            throw new ForbiddenError('The authenticated user no longer exists');
        }
        // Service-account users are always inactive by design; their
        // liveness is rechecked against the service_accounts row below.
        if (serviceAccountUuid === null && !actor.isActive) {
            throw new ForbiddenError(
                'The authenticated user is no longer active',
            );
        }
        if (actor.isInternal !== (serviceAccountUuid !== null)) {
            throw new ForbiddenError(
                'The authenticated account identity is no longer valid',
            );
        }

        const organizationMemberships = await trx(
            OrganizationMembershipsTableName,
        )
            .where('organization_id', organizationId)
            .whereIn(
                'user_id',
                lockedUsers.map((lockedUser) => lockedUser.userId),
            )
            .select<Array<{ userId: number; roleUuid: string | null }>>({
                userId: 'user_id',
                roleUuid: 'role_uuid',
            })
            .orderBy('user_id')
            .forShare();
        const organizationMembership = organizationMemberships.find(
            (membership) => membership.userId === userId,
        );
        if (organizationMembership === undefined) {
            throw new ForbiddenError(
                'The authenticated user is no longer a member of this organization',
            );
        }

        const lockedUsersByUuid = new Map(
            lockedUsers.map((lockedUser) => [lockedUser.userUuid, lockedUser]),
        );
        const organizationMembershipUserIds = new Set(
            organizationMemberships.map((membership) => membership.userId),
        );
        const identityUserIds = [
            ...new Set(
                [
                    ...directUserUuids,
                    ...desiredUsers.map((desiredUser) => desiredUser.userUuid),
                ].flatMap((identityUserUuid) => {
                    const identityUser =
                        lockedUsersByUuid.get(identityUserUuid);
                    return identityUser === undefined
                        ? []
                        : [identityUser.userId];
                }),
            ),
        ];
        const primaryEmails =
            identityUserIds.length === 0
                ? []
                : await trx(EmailTableName)
                      .whereIn('user_id', identityUserIds)
                      .where('is_primary', true)
                      .select<Array<{ userId: number; email: string }>>({
                          userId: 'user_id',
                          email: 'email',
                      })
                      .orderBy('user_id')
                      .orderBy('email')
                      .forShare();
        const primaryEmailsByUserId = primaryEmails.reduce(
            (emails, primaryEmail) =>
                emails.set(primaryEmail.userId, [
                    ...(emails.get(primaryEmail.userId) ?? []),
                    primaryEmail.email,
                ]),
            new Map<number, string[]>(),
        );
        if (
            desiredUsers.some(({ userUuid: desiredUserUuid, email }) => {
                const desiredUser = lockedUsersByUuid.get(desiredUserUuid);
                if (
                    desiredUser === undefined ||
                    desiredUser.isInternal !== (email === null) ||
                    !organizationMembershipUserIds.has(desiredUser.userId)
                ) {
                    return true;
                }
                if (email === null) return false;
                const emails = primaryEmailsByUserId.get(desiredUser.userId);
                return (
                    emails?.length !== 1 ||
                    emails[0].trim().toLowerCase() !== email
                );
            })
        ) {
            throw new ParameterError(
                'A requested space user identity changed while applying access as code',
            );
        }

        if (serviceAccountUuid !== null) {
            const serviceAccount = await trx(SERVICE_ACCOUNTS_TABLE_NAME)
                .where({
                    service_account_uuid: serviceAccountUuid,
                    service_account_user_uuid: userUuid,
                    organization_uuid: organizationUuid,
                })
                .first('service_account_uuid')
                .forShare();
            if (serviceAccount === undefined) {
                throw new ForbiddenError(
                    'The authenticated service account no longer exists',
                );
            }
        }

        const actorGroupUuids = await trx(GroupMembershipTableName)
            .where({ organization_id: organizationId, user_id: userId })
            .select<Array<{ groupUuid: string }>>({
                groupUuid: 'group_uuid',
            })
            .orderBy('group_uuid');
        const groupUuids = [
            ...new Set([
                ...actorGroupUuids.map(({ groupUuid }) => groupUuid),
                ...directGroupUuids,
                ...desiredGroups.map((desiredGroup) => desiredGroup.groupUuid),
            ]),
        ].sort();
        const lockedGroups =
            groupUuids.length === 0
                ? []
                : await trx(GroupTableName)
                      .whereIn('group_uuid', groupUuids)
                      .select<
                          Array<{
                              groupUuid: string;
                              organizationId: number;
                              name: string;
                          }>
                      >({
                          groupUuid: 'group_uuid',
                          organizationId: 'organization_id',
                          name: 'name',
                      })
                      .orderBy('group_uuid')
                      .forShare();
        const lockedGroupsByUuid = new Map(
            lockedGroups.map((group) => [group.groupUuid, group]),
        );
        if (
            desiredGroups.some(({ groupUuid, name }) => {
                const desiredGroup = lockedGroupsByUuid.get(groupUuid);
                return (
                    desiredGroup?.organizationId !== organizationId ||
                    desiredGroup.name !== name
                );
            })
        ) {
            throw new ParameterError(
                'A requested space group identity changed while applying access as code',
            );
        }

        let directInternal: ResolvedSpaceCodeUserAccess[] = [];
        if (directAccessSpaceUuid !== null) {
            const lockedDirectUsers = await trx(SpaceUserAccessTableName)
                .where('space_uuid', directAccessSpaceUuid)
                .select<ResolvedSpaceCodeUserAccess[]>({
                    userUuid: 'user_uuid',
                    role: 'space_role',
                })
                .orderBy('user_uuid')
                .forUpdate();
            directInternal = lockedDirectUsers.filter(
                ({ userUuid: uuid }) => lockedUsersByUuid.get(uuid)?.isInternal,
            );
            const lockedDirectGroups = await trx(SpaceGroupAccessTableName)
                .where('space_uuid', directAccessSpaceUuid)
                .select<Array<{ groupUuid: string }>>({
                    groupUuid: 'group_uuid',
                })
                .orderBy('group_uuid')
                .forUpdate();
            if (
                lockedDirectUsers.length !== directUserUuids.length ||
                lockedDirectUsers.some(
                    ({ userUuid: lockedUserUuid }, index) =>
                        lockedUserUuid !== directUserUuids[index],
                ) ||
                lockedDirectGroups.length !== directGroupUuids.length ||
                lockedDirectGroups.some(
                    ({ groupUuid: lockedGroupUuid }, index) =>
                        lockedGroupUuid !== directGroupUuids[index],
                )
            ) {
                throw new ParameterError(
                    'Direct space access changed while applying access as code',
                );
            }
        }

        const groupMemberships =
            actorGroupUuids.length === 0
                ? []
                : await trx(GroupMembershipTableName)
                      .where({
                          organization_id: organizationId,
                          user_id: userId,
                      })
                      .whereIn(
                          'group_uuid',
                          actorGroupUuids.map(({ groupUuid }) => groupUuid),
                      )
                      .select<Array<{ groupUuid: string }>>({
                          groupUuid: 'group_uuid',
                      })
                      .orderBy('group_uuid')
                      .forShare();

        const projectMembership = await trx(ProjectMembershipsTableName)
            .where({ project_id: projectId, user_id: userId })
            .first<{ roleUuid: string | null }>({ roleUuid: 'role_uuid' })
            .forShare();

        const projectGroupAccess =
            groupMemberships.length === 0
                ? []
                : await trx(ProjectGroupAccessTableName)
                      .where('project_uuid', projectUuid)
                      .whereIn(
                          'group_uuid',
                          groupMemberships.map(({ groupUuid }) => groupUuid),
                      )
                      .select<
                          Array<{
                              groupUuid: string;
                              roleUuid: string | null;
                          }>
                      >({
                          groupUuid: 'group_uuid',
                          roleUuid: 'role_uuid',
                      })
                      .orderBy('group_uuid')
                      .forShare();

        const roleUuids = [
            organizationMembership.roleUuid,
            projectMembership?.roleUuid,
            ...projectGroupAccess.map(({ roleUuid }) => roleUuid),
        ]
            .filter((roleUuid): roleUuid is string => Boolean(roleUuid))
            .sort();
        const uniqueRoleUuids = [...new Set(roleUuids)];
        if (uniqueRoleUuids.length > 0) {
            await trx(ScopedRolesTableName)
                .whereIn('role_uuid', uniqueRoleUuids)
                .select('role_uuid', 'scope_name')
                .orderBy('role_uuid')
                .orderBy('scope_name')
                .forShare();
        }

        await trx(FeatureFlagsTableName)
            .where('flag_id', CommercialFeatureFlags.CustomRoles)
            .first('flag_id')
            .forShare();
        await trx(FeatureFlagOverridesTableName)
            .where('flag_id', CommercialFeatureFlags.CustomRoles)
            .where((builder) => {
                void builder
                    .where('user_uuid', userUuid)
                    .orWhere((organizationBuilder) => {
                        void organizationBuilder
                            .where('organization_uuid', organizationUuid)
                            .whereNull('user_uuid');
                    });
            })
            .select('feature_flag_override_id')
            .orderBy('feature_flag_override_id')
            .forShare();
        return directInternal;
    }

    async applySpaceAsCode(
        input: ApplySpaceAsCodeInput,
        {
            trx,
            beforeMutation,
        }: {
            trx?: Knex;
            beforeMutation?: (
                trx: Knex,
                context: { userAccess: ResolvedSpaceCodeUserAccess[] },
            ) => Promise<void>;
        } = {},
    ): Promise<SpaceCodeModel> {
        const apply = async (transaction: Knex): Promise<SpaceCodeModel> => {
            const project = await transaction(ProjectTableName)
                .innerJoin(
                    OrganizationTableName,
                    `${OrganizationTableName}.organization_id`,
                    `${ProjectTableName}.organization_id`,
                )
                .where(`${ProjectTableName}.project_uuid`, input.projectUuid)
                .first<{
                    projectId: number;
                    organizationId: number;
                    organizationUuid: string;
                }>({
                    projectId: `${ProjectTableName}.project_id`,
                    organizationId: `${OrganizationTableName}.organization_id`,
                    organizationUuid: `${OrganizationTableName}.organization_uuid`,
                });

            if (project === undefined) {
                throw new NotFoundError(
                    `Project with uuid ${input.projectUuid} does not exist`,
                );
            }

            const normalizedUserEmails =
                input.access?.users.map(({ email }) =>
                    email.trim().toLowerCase(),
                ) ?? [];
            const groupNames =
                input.access?.groups.map(({ name }) => name) ?? [];

            if (
                new Set(normalizedUserEmails).size !==
                normalizedUserEmails.length
            ) {
                throw new ParameterError(
                    'Space access contains duplicate user emails',
                );
            }
            if (new Set(groupNames).size !== groupNames.length) {
                throw new ParameterError(
                    'Space access contains duplicate group names',
                );
            }

            const { spaceUuid: requestedSpaceUuid } = input;
            let spaceUuid = requestedSpaceUuid;
            await acquireProjectSlugLock(
                transaction,
                String(project.projectId),
                `space:${input.path}`,
            );

            const accessChainStartUuid =
                requestedSpaceUuid ?? input.parentSpaceUuid;
            if (accessChainStartUuid !== null) {
                await SpaceModel.lockSpaceAccessChain(
                    transaction,
                    project.projectId,
                    accessChainStartUuid,
                );
            }

            const directUserUuids =
                input.access !== undefined && requestedSpaceUuid !== null
                    ? await transaction(SpaceUserAccessTableName)
                          .where('space_uuid', requestedSpaceUuid)
                          .select<Array<{ userUuid: string }>>({
                              userUuid: 'user_uuid',
                          })
                          .orderBy('user_uuid')
                          .then((rows) => rows.map(({ userUuid }) => userUuid))
                    : [];
            const directGroupUuids =
                input.access !== undefined && requestedSpaceUuid !== null
                    ? await transaction(SpaceGroupAccessTableName)
                          .where('space_uuid', requestedSpaceUuid)
                          .select<Array<{ groupUuid: string }>>({
                              groupUuid: 'group_uuid',
                          })
                          .orderBy('group_uuid')
                          .then((rows) =>
                              rows.map(({ groupUuid }) => groupUuid),
                          )
                    : [];

            const resolvedUsers =
                normalizedUserEmails.length === 0
                    ? []
                    : await transaction(UserTableName)
                          .innerJoin(
                              OrganizationMembershipsTableName,
                              `${OrganizationMembershipsTableName}.user_id`,
                              `${UserTableName}.user_id`,
                          )
                          .innerJoin(
                              EmailTableName,
                              `${EmailTableName}.user_id`,
                              `${UserTableName}.user_id`,
                          )
                          .where(
                              `${OrganizationMembershipsTableName}.organization_id`,
                              project.organizationId,
                          )
                          .where(`${EmailTableName}.is_primary`, true)
                          .whereRaw('LOWER(??) = ANY(?::text[])', [
                              `${EmailTableName}.email`,
                              normalizedUserEmails,
                          ])
                          .select<
                              Array<{
                                  userUuid: string;
                                  email: string;
                                  isInternal: boolean;
                              }>
                          >({
                              userUuid: `${UserTableName}.user_uuid`,
                              email: `${EmailTableName}.email`,
                              isInternal: `${UserTableName}.is_internal`,
                          })
                          .orderBy(`${UserTableName}.user_uuid`);

            const usersByEmail = new Map<string, typeof resolvedUsers>();
            for (const user of resolvedUsers) {
                const email = user.email.trim().toLowerCase();
                usersByEmail.set(email, [
                    ...(usersByEmail.get(email) ?? []),
                    user,
                ]);
            }

            const userAccess =
                input.access?.users.map((requestedUser, index) => {
                    const email = normalizedUserEmails[index];
                    const matches = usersByEmail.get(email) ?? [];
                    if (matches.length === 0) {
                        throw new ParameterError(
                            `User ${email} is not a member of this organization`,
                        );
                    }
                    if (matches.length > 1) {
                        throw new ParameterError(
                            `User email ${email} is ambiguous in this organization`,
                        );
                    }
                    if (matches[0].isInternal) {
                        throw new ParameterError(
                            `Internal user ${email} cannot be assigned through space access as code`,
                        );
                    }
                    return {
                        userUuid: matches[0].userUuid,
                        role: requestedUser.role,
                    };
                }) ?? [];

            const resolvedGroups =
                groupNames.length === 0
                    ? []
                    : await transaction(GroupTableName)
                          .where(
                              `${GroupTableName}.organization_id`,
                              project.organizationId,
                          )
                          .whereIn(`${GroupTableName}.name`, groupNames)
                          .select<Array<{ groupUuid: string; name: string }>>({
                              groupUuid: `${GroupTableName}.group_uuid`,
                              name: `${GroupTableName}.name`,
                          })
                          .orderBy(`${GroupTableName}.group_uuid`);

            const groupsByName = new Map<string, typeof resolvedGroups>();
            for (const group of resolvedGroups) {
                groupsByName.set(group.name, [
                    ...(groupsByName.get(group.name) ?? []),
                    group,
                ]);
            }

            const groupAccess =
                input.access?.groups.map((requestedGroup) => {
                    const matches = groupsByName.get(requestedGroup.name) ?? [];
                    if (matches.length === 0) {
                        throw new ParameterError(
                            `Group ${requestedGroup.name} does not exist in this organization`,
                        );
                    }
                    if (matches.length > 1) {
                        throw new ParameterError(
                            `Group name ${requestedGroup.name} is ambiguous in this organization`,
                        );
                    }
                    return {
                        groupUuid: matches[0].groupUuid,
                        role: requestedGroup.role,
                    };
                }) ?? [];

            const directInternal =
                await SpaceModel.lockActorAuthorizationSources(transaction, {
                    userId: input.userId,
                    userUuid: input.actorUserUuid,
                    serviceAccountUuid: input.actorServiceAccountUuid,
                    organizationId: project.organizationId,
                    organizationUuid: project.organizationUuid,
                    projectId: project.projectId,
                    projectUuid: input.projectUuid,
                    directUserUuids,
                    directGroupUuids,
                    desiredUsers: [
                        ...resolvedUsers.map(({ userUuid, email }) => ({
                            userUuid,
                            email: email.trim().toLowerCase(),
                        })),
                        ...(input.resolvedServiceAccounts ?? []).map(
                            ({ userUuid }) => ({ userUuid, email: null }),
                        ),
                    ],
                    desiredGroups: resolvedGroups,
                    directAccessSpaceUuid:
                        input.access !== undefined ? requestedSpaceUuid : null,
                });

            userAccess.push(
                ...(input.resolvedServiceAccounts ?? directInternal),
            );

            const pathMatches = await transaction(SpaceTableName)
                .where({
                    project_id: project.projectId,
                    path: input.path,
                })
                .whereNull('deleted_at')
                .select<
                    Array<{
                        spaceUuid: string;
                        parentSpaceUuid: string | null;
                        isDefaultUserSpace: boolean;
                    }>
                >({
                    spaceUuid: 'space_uuid',
                    parentSpaceUuid: 'parent_space_uuid',
                    isDefaultUserSpace: 'is_default_user_space',
                })
                .forUpdate();

            if (spaceUuid !== null) {
                if (
                    pathMatches.length !== 1 ||
                    pathMatches[0].spaceUuid !== spaceUuid
                ) {
                    throw new ParameterError(
                        `Space hierarchy path ${input.path} changed or became ambiguous while applying access as code`,
                    );
                }
                if (pathMatches[0].isDefaultUserSpace) {
                    throw new ParameterError(
                        'Generated personal spaces cannot be managed as code',
                    );
                }
                if (pathMatches[0].parentSpaceUuid !== input.parentSpaceUuid) {
                    throw new ParameterError(
                        `Space hierarchy path ${input.path} has an inconsistent parent`,
                    );
                }
            } else {
                if (pathMatches.length > 0) {
                    throw new ParameterError(
                        `Space hierarchy path ${input.path} already exists`,
                    );
                }

                const parentPath = input.path.includes('.')
                    ? input.path.slice(0, input.path.lastIndexOf('.'))
                    : null;
                if (input.parentSpaceUuid !== null) {
                    const parent = await transaction(SpaceTableName)
                        .where({
                            space_uuid: input.parentSpaceUuid,
                            project_id: project.projectId,
                        })
                        .whereNull('deleted_at')
                        .first<{
                            path: string;
                            isDefaultUserSpace: boolean;
                        }>({
                            path: 'path',
                            isDefaultUserSpace: 'is_default_user_space',
                        })
                        .forUpdate();
                    if (parent === undefined) {
                        throw new NotFoundError(
                            `Parent space with uuid ${input.parentSpaceUuid} does not exist in project ${input.projectUuid}`,
                        );
                    }
                    if (
                        parentPath === null ||
                        parent.path !== parentPath ||
                        parent.isDefaultUserSpace
                    ) {
                        throw new ParameterError(
                            `Parent space is inconsistent with hierarchy path ${input.path}`,
                        );
                    }
                } else if (parentPath !== null) {
                    throw new ParameterError(
                        `Space hierarchy path ${input.path} requires a parent space`,
                    );
                }
            }

            if (beforeMutation) {
                await beforeMutation(transaction, { userAccess });
            }

            if (spaceUuid === null) {
                const createdSpace = await this.createSpace(
                    {
                        name: input.name,
                        inheritParentPermissions:
                            input.access?.inheritParentPermissions ??
                            input.inheritParentPermissionsOnCreate,
                        parentSpaceUuid: input.parentSpaceUuid,
                    },
                    {
                        projectUuid: input.projectUuid,
                        userId: input.userId,
                        path: input.path,
                        trx: transaction,
                    },
                );
                spaceUuid = createdSpace.uuid;
            }

            if (input.access !== undefined) {
                await transaction(SpaceTableName)
                    .where({
                        space_uuid: spaceUuid,
                        project_id: project.projectId,
                    })
                    .update({
                        name: input.name,
                        inherit_parent_permissions:
                            input.access.inheritParentPermissions,
                        project_member_access_role:
                            input.access.projectMemberAccessRole,
                    });

                await Promise.all([
                    transaction(SpaceUserAccessTableName)
                        .where('space_uuid', spaceUuid)
                        .delete(),
                    transaction(SpaceGroupAccessTableName)
                        .where('space_uuid', spaceUuid)
                        .delete(),
                ]);

                if (userAccess.length > 0) {
                    await transaction(SpaceUserAccessTableName).insert(
                        userAccess.map(({ userUuid, role }) => ({
                            space_uuid: spaceUuid,
                            user_uuid: userUuid,
                            space_role: role,
                        })),
                    );
                }
                if (groupAccess.length > 0) {
                    await transaction(SpaceGroupAccessTableName).insert(
                        groupAccess.map(({ groupUuid, role }) => ({
                            space_uuid: spaceUuid,
                            group_uuid: groupUuid,
                            space_role: role,
                        })),
                    );
                }
            } else if (input.spaceUuid !== null) {
                await transaction(SpaceTableName)
                    .where({
                        space_uuid: spaceUuid,
                        project_id: project.projectId,
                    })
                    .update({ name: input.name });
            } else if (
                input.copyParentAccessOnLegacyCreate === true &&
                input.parentSpaceUuid !== null &&
                !input.inheritParentPermissionsOnCreate
            ) {
                const [parentUserAccess, parentGroupAccess] = await Promise.all(
                    [
                        transaction(SpaceUserAccessTableName)
                            .where('space_uuid', input.parentSpaceUuid)
                            .select('user_uuid', 'space_role'),
                        spaceGroupAccessQuery(transaction)
                            .where(
                                `${SpaceGroupAccessTableName}.space_uuid`,
                                input.parentSpaceUuid,
                            )
                            .select(
                                `${SpaceGroupAccessTableName}.group_uuid`,
                                `${SpaceGroupAccessTableName}.space_role`,
                            ),
                    ],
                );
                if (parentUserAccess.length > 0) {
                    await transaction(SpaceUserAccessTableName).insert(
                        parentUserAccess.map(({ user_uuid, space_role }) => ({
                            space_uuid: spaceUuid,
                            user_uuid,
                            space_role,
                        })),
                    );
                }
                if (parentGroupAccess.length > 0) {
                    await transaction(SpaceGroupAccessTableName).insert(
                        parentGroupAccess.map(({ group_uuid, space_role }) => ({
                            space_uuid: spaceUuid,
                            group_uuid,
                            space_role,
                        })),
                    );
                }
            } else if (!input.inheritParentPermissionsOnCreate) {
                const creator = await transaction(UserTableName)
                    .where(`${UserTableName}.user_id`, input.userId)
                    .first<{ userUuid: string }>({
                        userUuid: `${UserTableName}.user_uuid`,
                    });
                if (creator === undefined) {
                    throw new NotFoundError(
                        `User with id ${input.userId} does not exist`,
                    );
                }
                await transaction(SpaceUserAccessTableName).insert({
                    space_uuid: spaceUuid,
                    user_uuid: creator.userUuid,
                    space_role: SpaceMemberRole.ADMIN,
                });
            }

            const [space] = await SpaceModel.querySpacesForCode(
                { projectUuid: input.projectUuid, spaceUuid },
                transaction,
            );
            if (space === undefined) {
                throw new NotFoundError(
                    `Space with uuid ${spaceUuid} does not exist`,
                );
            }
            return space;
        };

        const applied =
            trx !== undefined
                ? await apply(trx)
                : await this.database.transaction(apply);

        await this.boltSearchService.index({
            projectUuid: applied.projectUuid,
            items: [{ kind: 'space', uuid: applied.uuid }],
            source: 'SpaceModel.applySpaceAsCode',
            trx,
        });

        return applied;
    }

    static async getSpaceIdAndName(db: Knex, spaceUuid: string | undefined) {
        if (spaceUuid === undefined) return undefined;

        const [space] = await db(SpaceTableName)
            .select(['space_id', 'name'])
            .where('space_uuid', spaceUuid);
        return { spaceId: space.space_id, name: space.name };
    }

    async getRootSpaceUuidsForProject(projectUuid: string): Promise<string[]> {
        const spaces = await this.database(SpaceTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .whereNull(`${SpaceTableName}.parent_space_uuid`)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .orderBy(`${SpaceTableName}.created_at`, 'asc')
            .orderBy(`${SpaceTableName}.space_id`, 'asc')
            .select(`${SpaceTableName}.space_uuid`);
        return spaces.map((s: { space_uuid: string }) => s.space_uuid);
    }

    async hasSpaceWithPathAndUuids({
        projectUuid,
        path,
        spaceUuids,
    }: {
        projectUuid: string;
        path: string;
        spaceUuids: string[];
    }): Promise<boolean> {
        if (spaceUuids.length === 0) return false;

        const space = await this.database(SpaceTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .where(`${SpaceTableName}.path`, path)
            .whereIn(`${SpaceTableName}.space_uuid`, spaceUuids)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .first(`${SpaceTableName}.space_uuid`);

        return space !== undefined;
    }

    async getChildSpaceUuidsForParents(
        parentSpaceUuids: string[],
    ): Promise<string[]> {
        if (parentSpaceUuids.length === 0) return [];
        const rows = await this.database(SpaceTableName)
            .whereIn(`${SpaceTableName}.parent_space_uuid`, parentSpaceUuids)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .select(`${SpaceTableName}.space_uuid`);
        return rows.map((r: { space_uuid: string }) => r.space_uuid);
    }

    async find(
        filters: {
            projectUuid?: string;
            projectUuids?: string[];
            spaceUuid?: string;
            spaceUuids?: string[];
            slug?: string;
            path?: string;
            parentSpaceUuid?: string;
            deleted?: boolean;
        },
        { trx = this.database }: { trx?: Knex } = { trx: this.database },
    ): Promise<SpaceSummaryBase[]> {
        return traceSpan(
            {
                op: 'SpaceModel.find',
                name: 'SpaceModel.find',
            },
            async () => {
                const query = trx(SpaceTableName)
                    .innerJoin(
                        ProjectTableName,
                        `${ProjectTableName}.project_id`,
                        `${SpaceTableName}.project_id`,
                    )
                    .innerJoin(
                        OrganizationTableName,
                        `${OrganizationTableName}.organization_id`,
                        `${ProjectTableName}.organization_id`,
                    )
                    .leftJoin(
                        PinnedSpaceTableName,
                        `${PinnedSpaceTableName}.space_uuid`,
                        `${SpaceTableName}.space_uuid`,
                    )
                    .leftJoin(
                        PinnedListTableName,
                        `${PinnedListTableName}.pinned_list_uuid`,
                        `${PinnedSpaceTableName}.pinned_list_uuid`,
                    )
                    .leftJoin(
                        `${UserTableName} as deleted_by_user`,
                        `${SpaceTableName}.deleted_by_user_uuid`,
                        'deleted_by_user.user_uuid',
                    )
                    .select({
                        organizationUuid: `${OrganizationTableName}.organization_uuid`,
                        projectUuid: `${ProjectTableName}.project_uuid`,
                        uuid: `${SpaceTableName}.space_uuid`,
                        name: `${SpaceTableName}.name`,
                        pinnedListUuid: `${PinnedListTableName}.pinned_list_uuid`,
                        pinnedListOrder: `${PinnedSpaceTableName}.order`,
                        chartCount: trx
                            .countDistinct(
                                `${SavedChartsTableName}.saved_query_id`,
                            )
                            .from(SavedChartsTableName)
                            .whereRaw(
                                `${SavedChartsTableName}.space_id = ${SpaceTableName}.space_id`,
                            )
                            .whereNull(`${SavedChartsTableName}.deleted_at`),
                        dashboardCount: trx
                            .countDistinct(
                                `${DashboardsTableName}.dashboard_id`,
                            )
                            .from(DashboardsTableName)
                            .whereRaw(
                                `${DashboardsTableName}.space_id = ${SpaceTableName}.space_id`,
                            )
                            .whereNull(`${DashboardsTableName}.deleted_at`),
                        childSpaceCount: trx
                            .count('*')
                            .from(`${SpaceTableName} as child_space`)
                            .whereRaw(
                                `child_space.parent_space_uuid = ${SpaceTableName}.space_uuid`,
                            )
                            .whereNull('child_space.deleted_at'),
                        appCount: trx
                            .count('*')
                            .from(AppsTableName)
                            .whereRaw(
                                `${AppsTableName}.space_uuid = ${SpaceTableName}.space_uuid`,
                            )
                            .whereNull(`${AppsTableName}.deleted_at`),
                        documentCount: trx.raw('0::integer'),
                        slug: `${SpaceTableName}.slug`,
                        parentSpaceUuid: `${SpaceTableName}.parent_space_uuid`,
                        path: `${SpaceTableName}.path`,
                        inheritParentPermissions: `${SpaceTableName}.inherit_parent_permissions`,
                        projectMemberAccessRole: `${SpaceTableName}.project_member_access_role`,
                        deletedAt: `${SpaceTableName}.deleted_at`,
                        deletedByUserUuid: `${SpaceTableName}.deleted_by_user_uuid`,
                        deletedByFirstName: 'deleted_by_user.first_name',
                        deletedByLastName: 'deleted_by_user.last_name',
                    });
                if (filters.projectUuid) {
                    void query.where(
                        `${ProjectTableName}.project_uuid`,
                        filters.projectUuid,
                    );
                }
                if (filters.projectUuids) {
                    void query.whereIn(
                        `${ProjectTableName}.project_uuid`,
                        filters.projectUuids,
                    );
                }
                if (filters.spaceUuid) {
                    void query.where(
                        `${SpaceTableName}.space_uuid`,
                        filters.spaceUuid,
                    );
                }
                if (filters.spaceUuids) {
                    void query.whereIn(
                        `${SpaceTableName}.space_uuid`,
                        filters.spaceUuids,
                    );
                }
                if (filters.parentSpaceUuid) {
                    void query.where(
                        `${SpaceTableName}.parent_space_uuid`,
                        filters.parentSpaceUuid,
                    );
                }
                if (filters.slug) {
                    void query.where(`${SpaceTableName}.slug`, filters.slug);
                }
                if (filters.path) {
                    void query.where(`${SpaceTableName}.path`, filters.path);
                }
                if (filters.deleted) {
                    void query.whereNotNull(`${SpaceTableName}.deleted_at`);
                } else {
                    void query.whereNull(`${SpaceTableName}.deleted_at`);
                }
                const rows = await query;
                return rows.map(
                    ({
                        deletedAt,
                        deletedByUserUuid,
                        deletedByFirstName,
                        deletedByLastName,
                        ...rest
                    }) => ({
                        ...rest,
                        ...(deletedAt
                            ? {
                                  deletedAt,
                                  ...(deletedByUserUuid
                                      ? {
                                            deletedBy: {
                                                userUuid: deletedByUserUuid,
                                                firstName:
                                                    deletedByFirstName ?? '',
                                                lastName:
                                                    deletedByLastName ?? '',
                                            },
                                        }
                                      : {}),
                              }
                            : {}),
                    }),
                );
            },
        );
    }

    async getDocumentCounts(
        spaceUuids: string[],
    ): Promise<Record<string, number>> {
        if (spaceUuids.length === 0) {
            return {};
        }
        const rows = await this.database('documents')
            .innerJoin('spaces', 'spaces.space_id', 'documents.space_id')
            .whereIn('spaces.space_uuid', spaceUuids)
            .whereNull('documents.deleted_at')
            .whereNull('spaces.deleted_at')
            .groupBy('spaces.space_uuid')
            .select('spaces.space_uuid')
            .count<{ space_uuid: string; count: string }[]>('* as count');
        return Object.fromEntries(
            rows.map((row) => [row.space_uuid, Number(row.count)]),
        );
    }

    async getDocumentsInSpaces(
        spaceUuids: string[],
    ): Promise<{ uuid: string; name: string; spaceUuid: string }[]> {
        if (spaceUuids.length === 0) {
            return [];
        }
        return this.database('documents')
            .innerJoin('spaces', 'spaces.space_id', 'documents.space_id')
            .whereIn('spaces.space_uuid', spaceUuids)
            .whereNull('documents.deleted_at')
            .whereNull('spaces.deleted_at')
            .select({
                uuid: 'documents.document_uuid',
                name: 'documents.name',
                spaceUuid: 'spaces.space_uuid',
            });
    }

    async get(
        spaceUuid: string,
    ): Promise<
        Omit<
            Space,
            | 'queries'
            | 'dashboards'
            | 'access'
            | 'groupsAccess'
            | 'childSpaces'
            | 'inheritsFromOrgOrProject'
        >
    > {
        const [row] = await this.database(SpaceTableName)
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .leftJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .leftJoin(
                PinnedSpaceTableName,
                `${PinnedSpaceTableName}.space_uuid`,
                `${SpaceTableName}.space_uuid`,
            )
            .leftJoin(
                PinnedListTableName,
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedSpaceTableName}.pinned_list_uuid`,
            )
            .where(`${SpaceTableName}.space_uuid`, spaceUuid)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .select<
                (DbSpace &
                    DbProject &
                    DbOrganization &
                    Pick<DbPinnedList, 'pinned_list_uuid'> &
                    Pick<DBPinnedSpace, 'order'>)[]
            >([
                `${SpaceTableName}.*`,
                `${ProjectTableName}.project_uuid`,
                `${OrganizationTableName}.organization_uuid`,

                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedSpaceTableName}.order`,
            ]);
        if (row === undefined)
            throw new NotFoundError(
                `space with spaceUuid ${spaceUuid} does not exist`,
            );

        return {
            organizationUuid: row.organization_uuid,
            name: row.name,
            uuid: row.space_uuid,
            projectUuid: row.project_uuid,
            pinnedListUuid: row.pinned_list_uuid,
            pinnedListOrder: row.order,
            slug: row.slug,
            parentSpaceUuid: row.parent_space_uuid,
            path: row.path,
            inheritParentPermissions: row.inherit_parent_permissions,
            projectMemberAccessRole:
                (row.project_member_access_role as SpaceMemberRole) ?? null,
            colorPaletteUuid: row.color_palette_uuid,
        };
    }

    async getSpaceDashboards(
        spaceUuids: string[],
        filters?: {
            recentlyUpdated?: boolean;
            mostPopular?: boolean;
        },
        // Directly granted dashboards outside the given spaces to include.
        includeUuids?: string[],
    ): Promise<SpaceDashboard[]> {
        const subQuery = this.database
            .table(DashboardsTableName)
            .leftJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .modify(leftJoinLatestDashboardVersion)
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${DashboardVersionsTableName}.updated_by_user_uuid`,
            )
            .innerJoin(
                ProjectTableName,
                `${SpaceTableName}.project_id`,
                `${ProjectTableName}.project_id`,
            )
            .innerJoin(
                OrganizationTableName,
                `${ProjectTableName}.organization_id`,
                `${OrganizationTableName}.organization_id`,
            )
            .leftJoin(
                PinnedDashboardTableName,
                `${PinnedDashboardTableName}.dashboard_uuid`,
                `${DashboardsTableName}.dashboard_uuid`,
            )
            .leftJoin(
                PinnedListTableName,
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedDashboardTableName}.pinned_list_uuid`,
            )
            .select<
                (GetDashboardDetailsQuery & {
                    validation_errors: DbValidationTable[];
                    space_uuid: string;
                })[]
            >([
                `${DashboardsTableName}.dashboard_uuid`,
                `${DashboardsTableName}.slug`,
                `${DashboardsTableName}.name`,
                `${DashboardsTableName}.description`,
                `${ProjectTableName}.project_uuid`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${DashboardVersionsTableName}.created_at`,
                `${OrganizationTableName}.organization_uuid`,
                `${SpaceTableName}.space_uuid`,
                `${DashboardsTableName}.views_count`,
                `${DashboardsTableName}.first_viewed_at`,
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedDashboardTableName}.order`,
                this.database.raw(`
                    COALESCE(
                        (
                            SELECT json_agg(validations.*)
                            FROM validations
                            WHERE validations.dashboard_uuid = ${DashboardsTableName}.dashboard_uuid
                            AND validations.job_id IS NULL
                        ), '[]'
                    ) as validation_errors
                `),
                `${DashboardVersionsTableName}.created_at as dashboard_version_created_at`,
                `${DashboardVersionsTableName}.dashboard_id as dashboard_id`,
            ])
            .distinctOn(`${DashboardVersionsTableName}.dashboard_id`)
            .where((accessFilter) => {
                void accessFilter.whereIn(
                    `${SpaceTableName}.space_uuid`,
                    spaceUuids,
                );
                if (includeUuids !== undefined && includeUuids.length > 0) {
                    void accessFilter.orWhereIn(
                        `${DashboardsTableName}.dashboard_uuid`,
                        includeUuids,
                    );
                }
            })
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .orderBy([
                {
                    column: `dashboard_id`,
                },
                {
                    column: `dashboard_version_created_at`,
                    order: 'desc',
                },
            ])
            .as('subQuery');

        let dashboardsQuery = this.database.select('*').from(subQuery);

        if (filters?.recentlyUpdated || filters?.mostPopular) {
            const sortByColumn = filters.mostPopular
                ? 'views_count'
                : 'dashboard_version_created_at';

            dashboardsQuery = dashboardsQuery
                .orderBy(sortByColumn, 'desc')
                .limit(this.MOST_POPULAR_OR_RECENTLY_UPDATED_LIMIT);
        }

        const dashboards = await dashboardsQuery;

        return dashboards.map(
            ({
                name,
                description,
                dashboard_uuid,
                slug,
                created_at,
                project_uuid,
                user_uuid,
                first_name,
                last_name,
                organization_uuid,
                views_count,
                first_viewed_at,
                pinned_list_uuid,
                order,
                validation_errors,
                space_uuid,
            }) => ({
                organizationUuid: organization_uuid,
                name,
                description,
                uuid: dashboard_uuid,
                slug,
                projectUuid: project_uuid,
                updatedAt: created_at,
                updatedByUser: {
                    userUuid: user_uuid,
                    firstName: first_name,
                    lastName: last_name,
                },
                spaceUuid: space_uuid,
                views: views_count,
                firstViewedAt: first_viewed_at,
                pinnedListUuid: pinned_list_uuid,
                pinnedListOrder: order,
                validationErrors: validation_errors?.map(
                    (error: DbValidationTable) => ({
                        validationUuid: error.validation_uuid,
                        validationId: error.validation_id,
                        error: error.error,
                        createdAt: error.created_at,
                    }),
                ),
                verification: null,
            }),
        );
    }

    private async getSpaceCharts(
        chartsTable: {
            name: string;
            uuidColumnName: string;
            chartSourceType: ChartSourceType;
        },
        spaceUuids: string[],
        filters?: {
            recentlyUpdated?: boolean;
            mostPopular?: boolean;
        },
        // Directly granted charts outside the given spaces to include.
        includeUuids?: string[],
    ) {
        const {
            name: chartTable,
            uuidColumnName,
            chartSourceType,
        } = chartsTable;

        let spaceChartsQuery = this.database(chartTable)
            .where((accessFilter) => {
                void accessFilter.whereIn(
                    `${SpaceTableName}.space_uuid`,
                    spaceUuids,
                );
                if (includeUuids !== undefined && includeUuids.length > 0) {
                    void accessFilter.orWhereIn(
                        `${chartTable}.${uuidColumnName}`,
                        includeUuids,
                    );
                }
            })
            .leftJoin(
                SpaceTableName,
                `${chartTable}.space_uuid`,
                `${SpaceTableName}.space_uuid`,
            )
            .leftJoin(
                UserTableName,
                `${chartTable}.last_version_updated_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            /* .leftJoin(
            PinnedChartTableName,
            `${PinnedChartTableName}.saved_chart_uuid`,
            `${chartTable}.saved_sql_uuid`,
            )
            .leftJoin(
                PinnedListTableName,
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedChartTableName}.pinned_list_uuid`,
            ) */
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .leftJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .leftJoin(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_uuid`,
                `${chartTable}.dashboard_uuid`,
            )
            .whereNull(`${chartTable}.deleted_at`)
            .select<
                {
                    uuid: string;
                    name: string;
                    description?: string;
                    created_at: Date;
                    user_uuid: string;
                    first_name: string;
                    last_name: string;
                    views_count: number;
                    first_viewed_at: Date | null;
                    chart_kind: ChartKind;
                    chart_type_icon: string | null;
                    // pinned_list_uuid: string;
                    // order: number;
                    space_uuid: string;
                    space_name: string;
                    project_uuid: string;
                    organization_uuid: string;
                    dashboard_uuid: string | null;
                    dashboard_name: string | null;
                    slug: string;
                }[]
            >([
                `${chartTable}.${uuidColumnName} as uuid`,
                `${chartTable}.name`,
                `${chartTable}.description`,
                `${chartTable}.last_version_updated_at as created_at`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${chartTable}.views_count`,
                `${chartTable}.first_viewed_at`,
                `${chartTable}.last_version_chart_kind as chart_kind`,
                this.database.raw(
                    `${
                        chartTable === SavedChartsTableName
                            ? chartTypeIconSql(SavedChartsTableName)
                            : 'null'
                    } as chart_type_icon`,
                ),

                // `${PinnedListTableName}.pinned_list_uuid`,
                // `${PinnedChartTableName}.order`,
                `${SpaceTableName}.space_uuid`,
                `${SpaceTableName}.name as space_name`,
                `${ProjectTableName}.project_uuid`,
                `${OrganizationTableName}.organization_uuid`,
                `${DashboardsTableName}.dashboard_uuid`,
                `${DashboardsTableName}.name as dashboard_name`,
                `${chartTable}.slug`,
            ]);

        if (filters?.recentlyUpdated || filters?.mostPopular) {
            spaceChartsQuery = spaceChartsQuery
                .orderBy(
                    filters.mostPopular
                        ? [
                              {
                                  column: 'views_count',
                                  order: 'desc',
                              },
                          ]
                        : [
                              {
                                  column: `${chartTable}.last_version_updated_at`,
                                  order: 'desc',
                              },
                          ],
                )
                .limit(this.MOST_POPULAR_OR_RECENTLY_UPDATED_LIMIT);
        } else {
            spaceChartsQuery = spaceChartsQuery.orderBy([
                {
                    column: `${chartTable}.last_version_updated_at`,
                    order: 'desc',
                },
            ]);
        }

        return (await spaceChartsQuery).map((savedChart) => ({
            uuid: savedChart.uuid,
            name: savedChart.name,
            spaceName: savedChart.space_name,
            dashboardName: savedChart.dashboard_name,
            organizationUuid: savedChart.organization_uuid,
            projectUuid: savedChart.project_uuid,
            dashboardUuid: savedChart.dashboard_uuid,
            description: savedChart.description,
            updatedAt: savedChart.created_at,
            updatedByUser: {
                userUuid: savedChart.user_uuid,
                firstName: savedChart.first_name,
                lastName: savedChart.last_name,
            },
            spaceUuid: savedChart.space_uuid,
            views: savedChart.views_count,
            firstViewedAt: savedChart.first_viewed_at,
            chartType: ChartType.CARTESIAN,
            chartKind: savedChart.chart_kind,
            chartTypeIcon: toChartTypeIcon(savedChart.chart_type_icon),
            pinnedListUuid: '', // savedQuery.pinned_list_uuid,
            pinnedListOrder: 0, // savedQuery.order,
            validationErrors: [],
            slug: savedChart.slug,
            source: chartSourceType,
            verification: null,
        }));
    }

    async getSpaceSqlCharts(
        spaceUuids: string[],
        filters?: {
            recentlyUpdated?: boolean;
            mostPopular?: boolean;
        },
        includeUuids?: string[],
    ): Promise<SpaceQuery[]> {
        return this.getSpaceCharts(
            {
                name: SavedSqlTableName,
                uuidColumnName: 'saved_sql_uuid',
                chartSourceType: ChartSourceType.SQL,
            },
            spaceUuids,
            filters,
            includeUuids,
        );
    }

    async getSpaceQueries(
        spaceUuids: string[],
        filters?: {
            recentlyUpdated?: boolean;
            mostPopular?: boolean;
        },
        // Directly granted charts outside the given spaces to include.
        includeUuids?: string[],
    ): Promise<SpaceQuery[]> {
        let spaceQueriesQuery = this.database(SavedChartsTableName)
            .where((accessFilter) => {
                void accessFilter.whereIn(
                    `${SpaceTableName}.space_uuid`,
                    spaceUuids,
                );
                if (includeUuids !== undefined && includeUuids.length > 0) {
                    void accessFilter.orWhereIn(
                        `${SavedChartsTableName}.saved_query_uuid`,
                        includeUuids,
                    );
                }
            })
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .leftJoin(
                SpaceTableName,
                `${SavedChartsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .leftJoin(
                UserTableName,
                `${SavedChartsTableName}.last_version_updated_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .leftJoin(
                PinnedChartTableName,
                `${PinnedChartTableName}.saved_chart_uuid`,
                `${SavedChartsTableName}.saved_query_uuid`,
            )
            .leftJoin(
                PinnedListTableName,
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedChartTableName}.pinned_list_uuid`,
            )
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .leftJoin(
                OrganizationTableName,
                `${OrganizationTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SavedChartsTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .select<
                {
                    saved_query_uuid: string;
                    name: string;
                    description?: string;
                    created_at: Date;
                    user_uuid: string;
                    first_name: string;
                    last_name: string;
                    views_count: number;
                    first_viewed_at: Date | null;
                    chart_kind: ChartKind;
                    chart_type_icon: string | null;
                    chart_type: ChartType;
                    pinned_list_uuid: string;
                    order: number;
                    validation_errors: DbValidationTable[];
                    space_uuid: string;
                    space_name: string;
                    project_uuid: string;
                    organization_uuid: string;
                    dashboard_uuid: string | null;
                    dashboard_name: string | null;
                    slug: string;
                }[]
            >([
                `${SavedChartsTableName}.saved_query_uuid`,
                `${SavedChartsTableName}.name`,
                `${SavedChartsTableName}.description`,
                `${SavedChartsTableName}.last_version_updated_at as created_at`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${SavedChartsTableName}.views_count`,
                `${SavedChartsTableName}.first_viewed_at`,
                `${SavedChartsTableName}.last_version_chart_kind as chart_kind`,
                this.database.raw(
                    `${chartTypeIconSql(SavedChartsTableName)} as chart_type_icon`,
                ),
                this.database.raw(
                    `(SELECT ${SavedChartVersionsTableName}.chart_type FROM ${SavedChartVersionsTableName} WHERE ${SavedChartVersionsTableName}.saved_query_id = ${SavedChartsTableName}.saved_query_id ORDER BY ${SavedChartVersionsTableName}.created_at DESC LIMIT 1) as chart_type`,
                ),
                `${PinnedListTableName}.pinned_list_uuid`,
                `${PinnedChartTableName}.order`,
                this.database.raw(`
                    COALESCE(
                        (
                            SELECT json_agg(validations.*)
                            FROM validations
                            WHERE validations.saved_chart_uuid = ${SavedChartsTableName}.saved_query_uuid
                            AND validations.job_id IS NULL
                        ), '[]'
                    ) as validation_errors
                `),
                `${SpaceTableName}.space_uuid`,
                `${SpaceTableName}.name as space_name`,
                `${ProjectTableName}.project_uuid`,
                `${OrganizationTableName}.organization_uuid`,
                `${DashboardsTableName}.dashboard_uuid`,
                `${DashboardsTableName}.name as dashboard_name`,
                `${SavedChartsTableName}.slug`,
            ]);

        if (filters?.recentlyUpdated || filters?.mostPopular) {
            spaceQueriesQuery = spaceQueriesQuery
                .orderBy(
                    filters.mostPopular
                        ? [
                              {
                                  column: 'views_count',
                                  order: 'desc',
                              },
                          ]
                        : [
                              {
                                  column: `${SavedChartsTableName}.last_version_updated_at`,
                                  order: 'desc',
                              },
                          ],
                )
                .limit(this.MOST_POPULAR_OR_RECENTLY_UPDATED_LIMIT);
        } else {
            spaceQueriesQuery = spaceQueriesQuery.orderBy([
                {
                    column: `${SavedChartsTableName}.last_version_updated_at`,
                    order: 'desc',
                },
            ]);
        }

        const savedQueries = await spaceQueriesQuery;

        return savedQueries.map((savedQuery) => ({
            uuid: savedQuery.saved_query_uuid,
            name: savedQuery.name,
            spaceName: savedQuery.space_name,
            dashboardName: savedQuery.dashboard_name,
            organizationUuid: savedQuery.organization_uuid,
            projectUuid: savedQuery.project_uuid,
            dashboardUuid: savedQuery.dashboard_uuid,
            description: savedQuery.description,
            updatedAt: savedQuery.created_at,
            updatedByUser: {
                userUuid: savedQuery.user_uuid,
                firstName: savedQuery.first_name,
                lastName: savedQuery.last_name,
            },
            spaceUuid: savedQuery.space_uuid,
            views: savedQuery.views_count,
            firstViewedAt: savedQuery.first_viewed_at,
            chartType: savedQuery.chart_type,
            chartKind: savedQuery.chart_kind,
            chartTypeIcon: toChartTypeIcon(savedQuery.chart_type_icon),
            pinnedListUuid: savedQuery.pinned_list_uuid,
            pinnedListOrder: savedQuery.order,
            validationErrors: savedQuery.validation_errors.map(
                ({ error, created_at, validation_uuid, validation_id }) => ({
                    error,
                    createdAt: created_at,
                    validationUuid: validation_uuid,
                    validationId: validation_id,
                }),
            ),
            slug: savedQuery.slug,
            source: ChartSourceType.DBT_EXPLORE,
            verification: null,
        }));
    }

    async getSpaceSummary(
        spaceUuid: string,
        options?: { deleted?: boolean; projectUuid?: string; trx?: Knex },
    ): Promise<SpaceSummaryBase> {
        return wrapSentryTransaction(
            'SpaceModel.getSpaceSummary',
            {},
            async () => {
                const [space] = await this.find(
                    {
                        spaceUuid,
                        deleted: options?.deleted,
                        projectUuid: options?.projectUuid,
                    },
                    { trx: options?.trx },
                );
                if (space === undefined)
                    throw new NotFoundError(
                        `Space with spaceUuid ${spaceUuid} does not exist`,
                    );
                return space;
            },
        );
    }

    /**
     * Gets the breadcrumbs for a space
     * @param spaceUuid - The UUID of the space to get the breadcrumbs for
     * @param projectUuid - The UUID of the project to get the breadcrumbs for
     * @returns The breadcrumbs for the space in an array like : ['Parent Space', 'Child Space']
     */
    async getSpaceBreadcrumbs(
        spaceUuid: string,
        projectUuid: string,
    ): Promise<
        {
            name: string;
            uuid: string;
        }[]
    > {
        // Walk ancestors via parent_space_uuid FK instead of ltree path @> joins.
        // See SpacePermissionModel.getInheritanceChains for why ltree paths
        // can't be trusted (lossy slug→path conversion creates duplicates).
        const rows: { name: string; space_uuid: string }[] = await this.database
            .raw(
                `
                WITH RECURSIVE ancestors AS (
                    SELECT space_uuid, name, parent_space_uuid, 0 AS depth
                    FROM ${SpaceTableName}
                    WHERE space_uuid = ?
                      AND deleted_at IS NULL

                    UNION ALL

                    SELECT s.space_uuid, s.name, s.parent_space_uuid, a.depth + 1
                    FROM ${SpaceTableName} s
                    JOIN ancestors a ON s.space_uuid = a.parent_space_uuid
                    WHERE s.deleted_at IS NULL
                )
                SELECT space_uuid, name FROM ancestors
                ORDER BY depth DESC
                `,
                [spaceUuid],
            )
            .then(
                (res: { rows: { name: string; space_uuid: string }[] }) =>
                    res.rows,
            );

        const breadcrumbs = rows.map((r) => ({
            name: r.name,
            uuid: r.space_uuid,
        }));

        return breadcrumbs;
    }

    async getSpaceAncestors({
        spaceUuid,
        projectUuid,
    }: {
        spaceUuid: string;
        projectUuid: string;
    }) {
        const space = await this.database(SpaceTableName)
            .select('path')
            .where('space_uuid', spaceUuid)
            .first();

        if (!space) {
            throw new NotFoundError(
                `Space with uuid ${spaceUuid} does not exist`,
            );
        }

        const ancestors = await this.database(SpaceTableName)
            .select('space_uuid')
            .innerJoin(
                `${ProjectTableName}`,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .whereRaw('?::ltree <@ path', [space.path])
            .andWhereNot('space_uuid', spaceUuid)
            .andWhere(`${ProjectTableName}.project_uuid`, projectUuid)
            .whereNull(`${SpaceTableName}.deleted_at`);

        return ancestors.map((ancestor) => ancestor.space_uuid);
    }

    async findClosestAncestorByPath({
        path,
        projectUuid,
    }: {
        path: string;
        projectUuid: string;
    }) {
        const closestAncestor = await this.database(SpaceTableName)
            .select('space_uuid')
            .innerJoin(
                `${ProjectTableName}`,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .whereRaw('?::ltree <@ path', [path])
            .andWhere(`${ProjectTableName}.project_uuid`, projectUuid)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .orderByRaw('nlevel(path) DESC')
            .first();

        return closestAncestor ? closestAncestor.space_uuid : null;
    }

    async generateSpacePath(
        spaceSlug: string,
        parentSpaceUuid: string | null,
        projectId: number,
        { trx = this.database }: { trx?: Knex } = {},
    ) {
        if (!parentSpaceUuid) {
            return getLtreePathFromSlug(spaceSlug);
        }

        const parentSpace = await trx(SpaceTableName)
            .select('path')
            .where('space_uuid', parentSpaceUuid)
            .where('project_id', projectId)
            .first();

        if (!parentSpace) {
            throw new NotFoundError(
                `Parent space with uuid ${parentSpaceUuid} does not exist`,
            );
        }

        return `${parentSpace.path}.${getLtreePathFromSlug(spaceSlug)}`;
    }

    private static convertCreatedSpace(space: DbSpace, projectUuid: string) {
        return {
            organizationUuid: space.organization_uuid,
            name: space.name,
            uuid: space.space_uuid,
            projectUuid,
            pinnedListUuid: null,
            pinnedListOrder: null,
            slug: space.slug,
            parentSpaceUuid: space.parent_space_uuid,
            path: space.path,
            inheritParentPermissions: space.inherit_parent_permissions,
            projectMemberAccessRole:
                (space.project_member_access_role as SpaceMemberRole) ?? null,
            colorPaletteUuid: space.color_palette_uuid,
        };
    }

    async createSpace(
        spaceData: {
            name: string;
            inheritParentPermissions: boolean;
            parentSpaceUuid: string | null;
        },
        {
            projectUuid,
            userId,
            trx,
            path,
        }: {
            trx?: Knex;
            userId: number;
            projectUuid: string;
            path?: string;
        },
    ): Promise<
        Omit<
            Space,
            | 'queries'
            | 'dashboards'
            | 'access'
            | 'groupsAccess'
            | 'childSpaces'
            | 'inheritsFromOrgOrProject'
        >
    > {
        if (trx === undefined) {
            return this.database.transaction((transaction) =>
                this.createSpace(spaceData, {
                    projectUuid,
                    userId,
                    path,
                    trx: transaction,
                }),
            );
        }

        const project = await trx(ProjectTableName)
            .select('project_id')
            .where('project_uuid', projectUuid)
            .first();
        if (!project) {
            throw new NotFoundError(
                `Project with uuid ${projectUuid} does not exist`,
            );
        }

        const baseSlug = generateSlug(spaceData.name);
        await acquireProjectSlugLock(
            trx,
            String(project.project_id),
            `space:${path ?? baseSlug}`,
        );
        if (path !== undefined) {
            // Deleted spaces keep their path for restore but must not block
            // new content at that location; restore() rejects the clash.
            const existing = await trx(SpaceTableName)
                .where('project_id', project.project_id)
                .where('path', path)
                .whereNull('deleted_at')
                .first();
            if (existing) {
                return SpaceModel.convertCreatedSpace(existing, projectUuid);
            }
        }

        const spaceSlug = await generateUniqueSlugScopedToProject(
            trx,
            project.project_id,
            SpaceTableName,
            baseSlug,
        );

        const spacePath =
            path ??
            (await this.generateSpacePath(
                spaceSlug,
                spaceData.parentSpaceUuid,
                project.project_id,
                { trx },
            ));

        const [space] = await trx(SpaceTableName)
            .insert({
                project_id: project.project_id,
                name: spaceData.name,
                created_by_user_id: userId,
                slug: spaceSlug,
                parent_space_uuid: spaceData.parentSpaceUuid ?? null,
                path: spacePath,
                inherit_parent_permissions: spaceData.inheritParentPermissions,
                is_default_user_space: false,
            })
            .returning('*');

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'space', uuid: space.space_uuid }],
            source: 'SpaceModel.createSpace',
            trx,
        });

        return SpaceModel.convertCreatedSpace(space, projectUuid);
    }

    async permanentDelete(spaceUuid: string): Promise<void> {
        const project = await this.database(SpaceTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .select(`${ProjectTableName}.project_uuid`)
            .where(`${SpaceTableName}.space_uuid`, spaceUuid)
            .first();

        await this.database(SpaceTableName)
            .where('space_uuid', spaceUuid)
            .delete();

        if (!project) return;

        // The delete cascades to nested spaces and everything inside them,
        // so the rows it removes are not known here.
        await this.boltSearchService.indexAsync({
            projectUuid: project.project_uuid,
            source: 'SpaceModel.permanentDelete',
        });
    }

    /** Returns the Documents and composer charts deleted along with the Space, stamped with its time and user. */
    async softDelete(
        spaceUuid: string,
        userUuid: string,
    ): Promise<CascadedSpaceContent> {
        return this.database.transaction(async (trx) => {
            const deletedAt = new Date();
            const [space] = await trx(SpaceTableName)
                .where('space_uuid', spaceUuid)
                .whereNull('deleted_at')
                .update({
                    deleted_at: deletedAt,
                    deleted_by_user_uuid: userUuid,
                })
                .returning('space_id');
            if (!space) {
                return toCascadedContent([], []);
            }
            const documents: DocumentUuidRow[] = await trx('documents')
                .where('space_id', space.space_id)
                .whereNull('deleted_at')
                .update({
                    deleted_at: deletedAt,
                    deleted_by_user_uuid: userUuid,
                    deleted_with_space: true,
                })
                .returning(['document_uuid', 'project_uuid']);
            const composerCharts: ComposerChartUuidRow[] = await trx(
                ComposerChartsTableName,
            )
                .where('space_uuid', spaceUuid)
                .whereNull('deleted_at')
                .update({
                    deleted_at: deletedAt,
                    deleted_by_user_uuid: userUuid,
                })
                .returning(['composer_chart_uuid', 'project_uuid']);
            return toCascadedContent(documents, composerCharts);
        });
    }

    /** Returns the Documents and composer charts restored along with the Space. */
    async restore(spaceUuid: string): Promise<CascadedSpaceContent> {
        return this.database.transaction(async (trx) => {
            const deletedSpace = await trx(SpaceTableName)
                .select(
                    'space_id',
                    'project_id',
                    'path',
                    'name',
                    'deleted_at',
                    'deleted_by_user_uuid',
                )
                .where('space_uuid', spaceUuid)
                .whereNotNull('deleted_at')
                .forUpdate()
                .first();
            if (!deletedSpace) {
                throw new NotFoundError('Deleted space not found');
            }

            const activeSpaceAtPath = await trx(SpaceTableName)
                .select('name')
                .where('project_id', deletedSpace.project_id)
                .where('path', deletedSpace.path)
                .whereNull('deleted_at')
                .first();
            if (activeSpaceAtPath) {
                throw new ConflictError(
                    `Cannot restore space "${deletedSpace.name}" because the space "${activeSpaceAtPath.name}" now exists at the same location. Delete or move that space first.`,
                );
            }

            await trx(SpaceTableName)
                .update({
                    deleted_at: null,
                    deleted_by_user_uuid: null,
                })
                .where('space_uuid', spaceUuid);
            const documents: DocumentUuidRow[] = await trx('documents')
                .where('space_id', deletedSpace.space_id)
                .where('deleted_with_space', true)
                .where('deleted_at', deletedSpace.deleted_at)
                .where(
                    'deleted_by_user_uuid',
                    deletedSpace.deleted_by_user_uuid,
                )
                .update({
                    deleted_at: null,
                    deleted_by_user_uuid: null,
                    deleted_with_space: false,
                })
                .returning(['document_uuid', 'project_uuid']);
            // Same time and user as the Space: a chart deleted before it stays deleted
            const composerCharts: ComposerChartUuidRow[] = await trx(
                ComposerChartsTableName,
            )
                .where('space_uuid', spaceUuid)
                .where('deleted_at', deletedSpace.deleted_at)
                // A removed deleter leaves the chart's FK null while the space keeps the uuid
                .where((deleter) => {
                    void deleter
                        .where(
                            'deleted_by_user_uuid',
                            deletedSpace.deleted_by_user_uuid,
                        )
                        .orWhereNull('deleted_by_user_uuid');
                })
                .update({ deleted_at: null, deleted_by_user_uuid: null })
                .returning(['composer_chart_uuid', 'project_uuid']);
            return toCascadedContent(documents, composerCharts);
        });
    }

    async getDescendantSpaceUuids(spaceUuid: string): Promise<string[]> {
        // Walk children via parent_space_uuid FK instead of ltree path <@ joins.
        // See SpacePermissionModel.getInheritanceChains for why ltree paths
        // can't be trusted (lossy slug→path conversion creates duplicates).
        const rows: { space_uuid: string }[] = await this.database
            .raw(
                `
                WITH RECURSIVE descendants AS (
                    SELECT space_uuid
                    FROM ${SpaceTableName}
                    WHERE parent_space_uuid = ?
                      AND deleted_at IS NULL

                    UNION ALL

                    SELECT s.space_uuid
                    FROM ${SpaceTableName} s
                    JOIN descendants d ON s.parent_space_uuid = d.space_uuid
                    WHERE s.deleted_at IS NULL
                )
                SELECT space_uuid FROM descendants
                `,
                [spaceUuid],
            )
            .then((res: { rows: { space_uuid: string }[] }) => res.rows);
        return rows.map((r) => r.space_uuid);
    }

    async getChildSpaceUuids(
        spaceUuid: string,
        options?: { deleted?: boolean; deletedByUserUuid?: string },
    ): Promise<string[]> {
        // Direct children only — callers recurse to handle full depth
        const query = this.database(SpaceTableName)
            .select('space_uuid')
            .where('parent_space_uuid', spaceUuid);

        if (options?.deleted) {
            void query.whereNotNull('deleted_at');
            if (options.deletedByUserUuid) {
                void query.where(
                    'deleted_by_user_uuid',
                    options.deletedByUserUuid,
                );
            }
        } else {
            void query.whereNull('deleted_at');
        }

        const spaces = await query;
        return spaces.map((s) => s.space_uuid);
    }

    async getChartUuidsInSpace(
        spaceUuid: string,
        options?: { deleted?: boolean; deletedByUserUuid?: string },
    ): Promise<string[]> {
        const query = this.database(SavedChartsTableName)
            .select('saved_query_uuid')
            .innerJoin(
                SpaceTableName,
                `${SavedChartsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .where(`${SpaceTableName}.space_uuid`, spaceUuid);

        if (options?.deleted) {
            void query.whereNotNull(`${SavedChartsTableName}.deleted_at`);
            if (options.deletedByUserUuid) {
                void query.where(
                    `${SavedChartsTableName}.deleted_by_user_uuid`,
                    options.deletedByUserUuid,
                );
            }
        } else {
            void query.whereNull(`${SavedChartsTableName}.deleted_at`);
        }

        const charts = await query;
        return charts.map((c) => c.saved_query_uuid);
    }

    async getDashboardUuidsInSpace(
        spaceUuid: string,
        options?: { deleted?: boolean; deletedByUserUuid?: string },
    ): Promise<string[]> {
        const query = this.database(DashboardsTableName)
            .select('dashboard_uuid')
            .innerJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .where(`${SpaceTableName}.space_uuid`, spaceUuid);

        if (options?.deleted) {
            void query.whereNotNull(`${DashboardsTableName}.deleted_at`);
            if (options.deletedByUserUuid) {
                void query.where(
                    `${DashboardsTableName}.deleted_by_user_uuid`,
                    options.deletedByUserUuid,
                );
            }
        } else {
            void query.whereNull(`${DashboardsTableName}.deleted_at`);
        }

        const dashboards = await query;
        return dashboards.map((d) => d.dashboard_uuid);
    }

    /**
     * Returns apps directly assigned to a space. Used by the
     * space-delete cascade to soft-delete apps alongside the space.
     * Apps without a space are personal drafts and not returned here.
     */
    async getAppsInSpace(
        spaceUuid: string,
        options?: { deleted?: boolean; deletedByUserUuid?: string },
    ): Promise<{ appUuid: string; projectUuid: string }[]> {
        const query = this.database(AppsTableName)
            .select(
                `${AppsTableName}.app_id as app_uuid`,
                `${AppsTableName}.project_uuid`,
            )
            .where(`${AppsTableName}.space_uuid`, spaceUuid);

        if (options?.deleted) {
            void query.whereNotNull(`${AppsTableName}.deleted_at`);
            if (options.deletedByUserUuid) {
                void query.where(
                    `${AppsTableName}.deleted_by_user_uuid`,
                    options.deletedByUserUuid,
                );
            }
        } else {
            void query.whereNull(`${AppsTableName}.deleted_at`);
        }

        const apps = await query;
        return apps.map((a) => ({
            appUuid: a.app_uuid,
            projectUuid: a.project_uuid,
        }));
    }

    /** Live charts these spaces own; dashboard-owned composer charts have no space. */
    async getSpaceComposerCharts(
        spaceUuids: string[],
    ): Promise<{ uuid: string; name: string; spaceUuid: string }[]> {
        if (spaceUuids.length === 0) return [];
        const rows = await this.database(ComposerChartsTableName)
            .select('composer_chart_uuid', 'name', 'space_uuid')
            .whereIn('space_uuid', spaceUuids)
            .whereNull('deleted_at');
        return rows.flatMap((row) =>
            row.space_uuid
                ? [
                      {
                          uuid: row.composer_chart_uuid,
                          name: row.name,
                          spaceUuid: row.space_uuid,
                      },
                  ]
                : [],
        );
    }

    async getSpaceApps(
        spaceUuids: string[],
    ): Promise<{ uuid: string; spaceUuid: string }[]> {
        if (spaceUuids.length === 0) return [];
        const apps = await this.database(AppsTableName)
            .select({
                uuid: `${AppsTableName}.app_id`,
                spaceUuid: `${AppsTableName}.space_uuid`,
            })
            .whereIn(`${AppsTableName}.space_uuid`, spaceUuids)
            .whereNull(`${AppsTableName}.deleted_at`);
        return apps.map((a) => ({
            uuid: a.uuid,
            spaceUuid: a.spaceUuid as string,
        }));
    }

    async getMostPopularApps(
        projectUuid: string,
        spaceUuids: string[],
        grantedAppUuids: string[] = [],
    ): Promise<DataAppContent[]> {
        if (spaceUuids.length === 0 && grantedAppUuids.length === 0) return [];
        const rows: SummaryContentRow[] = await dataAppContentConfiguration
            .getSummaryQuery(this.database, {
                projectUuids: [projectUuid],
                dataAppVizsFilter: 'exclude',
            })
            .where((access) => {
                void access.whereIn(`${AppsTableName}.space_uuid`, spaceUuids);
                if (grantedAppUuids.length > 0) {
                    void access.orWhereIn(
                        `${AppsTableName}.app_id`,
                        grantedAppUuids,
                    );
                }
            })
            .orderBy('views', 'desc')
            .orderBy(`${AppsTableName}.app_id`)
            .limit(this.MOST_POPULAR_OR_RECENTLY_UPDATED_LIMIT);
        return rows
            .map(dataAppContentConfiguration.convertSummaryRow)
            .filter(
                (content): content is DataAppContent =>
                    content.contentType === ContentType.DATA_APP,
            );
    }

    async update(
        spaceUuid: string,
        space: Partial<UpdateSpace>,
    ): Promise<void> {
        await this.database.transaction(async (trx) => {
            await acquireSpaceAccessLock(trx, spaceUuid);
            const updateData: Record<string, unknown> = {
                name: space.name,
                inherit_parent_permissions: space.inheritParentPermissions,
            };
            if (space.projectMemberAccessRole !== undefined) {
                updateData.project_member_access_role =
                    space.projectMemberAccessRole;
            }
            if (space.colorPaletteUuid !== undefined) {
                updateData.color_palette_uuid = space.colorPaletteUuid;
            }
            await trx(SpaceTableName)
                .update(updateData)
                .where('space_uuid', spaceUuid);
        });

        await this.boltSearchService.index({
            items: [{ kind: 'space', uuid: spaceUuid }],
            source: 'SpaceModel.update',
        });
    }

    /**
     * Atomically copies inherited permissions as direct access entries and
     * updates the space in a single transaction. Used when toggling
     * inheritParentPermissions from true to false.
     */
    async updateWithCopiedPermissions(
        spaceUuid: string,
        space: Partial<UpdateSpace>,
        userAccessEntries: { userUuid: string; role: SpaceMemberRole }[],
        groupAccessEntries: { groupUuid: string; role: SpaceMemberRole }[],
    ): Promise<void> {
        await this.database.transaction(async (trx) => {
            await acquireSpaceAccessLock(trx, spaceUuid);
            if (groupAccessEntries.length > 0) {
                await SpaceModel.assertGroupsInSpaceOrganization(
                    trx,
                    spaceUuid,
                    groupAccessEntries.map(({ groupUuid }) => groupUuid),
                );
            }

            if (userAccessEntries.length > 0) {
                await trx(SpaceUserAccessTableName)
                    .insert(
                        userAccessEntries.map((entry) => ({
                            space_uuid: spaceUuid,
                            user_uuid: entry.userUuid,
                            space_role: entry.role,
                        })),
                    )
                    .onConflict(['user_uuid', 'space_uuid'])
                    .merge();
            }

            if (groupAccessEntries.length > 0) {
                await trx(SpaceGroupAccessTableName)
                    .insert(
                        groupAccessEntries.map((entry) => ({
                            space_uuid: spaceUuid,
                            group_uuid: entry.groupUuid,
                            space_role: entry.role,
                        })),
                    )
                    .onConflict(['group_uuid', 'space_uuid'])
                    .merge();
            }

            const updateData: Record<string, unknown> = {
                name: space.name,
                inherit_parent_permissions: space.inheritParentPermissions,
            };
            if (space.projectMemberAccessRole !== undefined) {
                updateData.project_member_access_role =
                    space.projectMemberAccessRole;
            }
            if (space.colorPaletteUuid !== undefined) {
                updateData.color_palette_uuid = space.colorPaletteUuid;
            }
            await trx(SpaceTableName)
                .update(updateData)
                .where('space_uuid', spaceUuid);
        });

        await this.boltSearchService.index({
            items: [{ kind: 'space', uuid: spaceUuid }],
            source: 'SpaceModel.updateWithCopiedPermissions',
        });
    }

    async moveToSpace(
        {
            projectUuid,
            itemUuid: spaceUuid,
            targetSpaceUuid,
        }: {
            projectUuid: string;
            itemUuid: string;
            targetSpaceUuid: string | null;
        },
        { tx = this.database }: { tx?: Knex } = {},
    ): Promise<void> {
        const [project] = await tx(ProjectTableName)
            .select('project_id')
            .where('project_uuid', projectUuid);

        if (!project) {
            throw new NotFoundError(
                `Project with uuid ${projectUuid} does not exist`,
            );
        }

        // Hierarchy comes from parent_space_uuid: paths can collide across spaces.
        if (targetSpaceUuid !== null) {
            const isCycle = await tx
                .withRecursive('target_ancestors', (query) => {
                    void query
                        .select('space_uuid', 'parent_space_uuid')
                        .from(SpaceTableName)
                        .where('space_uuid', targetSpaceUuid)
                        .andWhere('project_id', project.project_id)
                        .union((recursive) => {
                            void recursive
                                .select('s.space_uuid', 's.parent_space_uuid')
                                .from(`${SpaceTableName} as s`)
                                .join(
                                    'target_ancestors as a',
                                    'a.parent_space_uuid',
                                    's.space_uuid',
                                );
                        });
                })
                .select(tx.raw('1'))
                .from('target_ancestors')
                .where('space_uuid', spaceUuid)
                .first();

            if (isCycle) {
                throw new ParameterError(
                    'You cannot move a space into one of its own nested-spaces. Please choose a different location.',
                );
            }
        }

        await tx.raw(
            `
                -- UNION ALL: ltree is not hashable before Postgres 17; visited guards cycles.
                WITH RECURSIVE moved AS (
                    SELECT m.space_uuid, COALESCE(p.path, ''::ltree) || subpath(m.path, -1) AS new_path, ARRAY[m.space_uuid] AS visited
                    FROM ${SpaceTableName} AS m
                    LEFT JOIN ${SpaceTableName} AS p
                        ON p.space_uuid = ? AND p.project_id = m.project_id
                    WHERE m.space_uuid = ?
                        AND m.project_id = ?
                        AND ((?::uuid) IS NULL OR p.space_uuid IS NOT NULL)
                    UNION ALL
                    SELECT c.space_uuid, moved.new_path || subpath(c.path, -1), moved.visited || c.space_uuid
                    FROM ${SpaceTableName} AS c
                    JOIN moved ON c.parent_space_uuid = moved.space_uuid
                    WHERE c.space_uuid <> ALL(moved.visited)
                )
                UPDATE ${SpaceTableName} AS s
                SET
                    path = moved.new_path,
                    parent_space_uuid = CASE
                        WHEN s.space_uuid = ? THEN ?
                        ELSE s.parent_space_uuid
                    END
                FROM moved
                WHERE s.space_uuid = moved.space_uuid
            `,
            [
                targetSpaceUuid,
                spaceUuid,
                project.project_id,
                targetSpaceUuid,
                spaceUuid,
                targetSpaceUuid,
            ],
        );

        await this.boltSearchService.index({
            projectUuid,
            items: [{ kind: 'space', uuid: spaceUuid }],
            source: 'SpaceModel.moveToSpace',
            trx: tx,
        });
    }

    async addSpaceAccess(
        spaceUuid: string,
        userUuid: string,
        spaceRole: SpaceMemberRole,
        { trx: outerTrx = this.database }: { trx?: Knex } = {},
    ): Promise<void> {
        await outerTrx.transaction(async (trx) => {
            await acquireSpaceAccessLock(trx, spaceUuid);
            await trx(SpaceUserAccessTableName)
                .insert({
                    space_uuid: spaceUuid,
                    user_uuid: userUuid,
                    space_role: spaceRole,
                })
                .onConflict(['user_uuid', 'space_uuid'])
                .merge();
        });
    }

    async removeSpaceAccess(
        spaceUuid: string,
        userUuid: string,
    ): Promise<void> {
        await this.database.transaction(async (trx) => {
            await acquireSpaceAccessLock(trx, spaceUuid);
            await trx(SpaceUserAccessTableName)
                .where('space_uuid', spaceUuid)
                .andWhere('user_uuid', userUuid)
                .delete();
        });
    }

    private static async assertGroupsInSpaceOrganization(
        trx: Knex,
        spaceUuid: string,
        groupUuids: string[],
    ): Promise<void> {
        const uniqueGroupUuids = [...new Set(groupUuids)];
        const groups = await trx(SpaceTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .innerJoin(
                GroupTableName,
                `${GroupTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            )
            .where(`${SpaceTableName}.space_uuid`, spaceUuid)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .whereIn(`${GroupTableName}.group_uuid`, uniqueGroupUuids)
            .select(`${GroupTableName}.group_uuid`)
            .orderBy(`${GroupTableName}.group_uuid`)
            .forShare(GroupTableName);

        if (groups.length !== uniqueGroupUuids.length) {
            throw new NotFoundError(
                'Group not found in the space organization',
            );
        }
    }

    async addSpaceGroupAccess(
        spaceUuid: string,
        groupUuid: string,
        spaceRole: SpaceMemberRole,
        { trx: outerTrx = this.database }: { trx?: Knex } = {},
    ): Promise<void> {
        await outerTrx.transaction(async (trx) => {
            await acquireSpaceAccessLock(trx, spaceUuid);
            await SpaceModel.assertGroupsInSpaceOrganization(trx, spaceUuid, [
                groupUuid,
            ]);
            await trx(SpaceGroupAccessTableName)
                .insert({
                    space_uuid: spaceUuid,
                    group_uuid: groupUuid,
                    space_role: spaceRole,
                })
                .onConflict(['group_uuid', 'space_uuid'])
                .merge();
        });
    }

    async removeSpaceGroupAccess(
        spaceUuid: string,
        groupUuid: string,
    ): Promise<void> {
        await this.database.transaction(async (trx) => {
            await acquireSpaceAccessLock(trx, spaceUuid);
            await trx(SpaceGroupAccessTableName)
                .where('space_uuid', spaceUuid)
                .andWhere('group_uuid', groupUuid)
                .delete();
        });
    }
}
