import {
    ConflictError,
    NotFoundError,
    ParameterError,
    SpaceMemberRole,
} from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient, Tracker } from 'knex-mock-client';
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
import { ProjectGroupAccessTableName } from '../database/entities/projectGroupAccess';
import { ProjectMembershipsTableName } from '../database/entities/projectMemberships';
import { ProjectTableName } from '../database/entities/projects';
import { ScopedRolesTableName } from '../database/entities/roles';
import {
    SpaceGroupAccessTableName,
    SpaceTableName,
    SpaceUserAccessTableName,
} from '../database/entities/spaces';
import { UserTableName } from '../database/entities/users';
import { SpaceModel } from './SpaceModel';

describe('SpaceModel project-scoped creation', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SpaceModel({ database });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    it('reuses an active space created concurrently for the same CaC path', async () => {
        tracker.on.select(ProjectTableName).responseOnce({ project_id: 1 });
        tracker.on.select('pg_advisory_xact_lock').response({});
        tracker.on.select(SpaceTableName).responseOnce({
            organization_uuid: 'organization-uuid',
            space_uuid: 'existing-space-uuid',
            name: 'Finance',
            slug: 'finance',
            path: 'finance',
            parent_space_uuid: null,
            inherit_parent_permissions: false,
            project_member_access_role: null,
            color_palette_uuid: null,
            deleted_at: null,
        });

        const space = await model.createSpace(
            {
                name: 'Finance',
                inheritParentPermissions: false,
                parentSpaceUuid: null,
            },
            {
                projectUuid: 'project-uuid',
                userId: 1,
                path: 'finance',
            },
        );

        expect(space.uuid).toBe('existing-space-uuid');
        expect(tracker.history.insert).toHaveLength(0);
    });

    it('creates a new space when the CaC path only matches a deleted space', async () => {
        tracker.on.select(ProjectTableName).responseOnce({ project_id: 1 });
        tracker.on.select('pg_advisory_xact_lock').response({});
        // No active space at the path; the deleted one still reserves the slug
        tracker.on.select(SpaceTableName).responseOnce([]);
        tracker.on.select(SpaceTableName).responseOnce([{ slug: 'churn' }]);
        tracker.on.select(SpaceTableName).responseOnce([]);
        tracker.on.insert(SpaceTableName).responseOnce([
            {
                organization_uuid: 'organization-uuid',
                space_uuid: 'new-space-uuid',
                name: 'Churn',
                slug: 'churn-1',
                path: 'commercial.churn',
                parent_space_uuid: 'commercial-space-uuid',
                inherit_parent_permissions: true,
                project_member_access_role: null,
                color_palette_uuid: null,
                deleted_at: null,
            },
        ]);

        const space = await model.createSpace(
            {
                name: 'Churn',
                inheritParentPermissions: true,
                parentSpaceUuid: 'commercial-space-uuid',
            },
            {
                projectUuid: 'project-uuid',
                userId: 1,
                path: 'commercial.churn',
            },
        );

        expect(space.uuid).toBe('new-space-uuid');
        expect(space.slug).toBe('churn-1');
        expect(space.path).toBe('commercial.churn');
        expect(tracker.history.insert).toHaveLength(1);
        expect(tracker.history.insert[0].bindings).toEqual(
            expect.arrayContaining(['commercial.churn', 'churn-1']),
        );
        const pathLookup = tracker.history.select.find((query) =>
            query.sql.includes('"path" = $'),
        );
        expect(pathLookup?.sql).toContain('"deleted_at" is null');
    });
});

describe('SpaceModel group sharing', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SpaceModel({ database });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    beforeEach(() => {
        tracker.on.select('pg_advisory_xact_lock').response({});
    });

    afterEach(() => {
        tracker.reset();
    });

    it('upserts a group grant scoped to the space project organization', async () => {
        tracker.on
            .select(SpaceTableName)
            .responseOnce([{ group_uuid: 'local-group-uuid' }]);
        tracker.on.insert(SpaceGroupAccessTableName).responseOnce(1);

        await model.addSpaceGroupAccess(
            'space-uuid',
            'local-group-uuid',
            SpaceMemberRole.EDITOR,
        );

        const lookup = tracker.history.select.find(({ sql }) =>
            sql.includes('from "spaces"'),
        );
        expect(lookup?.sql).toContain(
            'inner join "projects" on "projects"."project_id" = "spaces"."project_id"',
        );
        expect(lookup?.sql).toContain(
            'inner join "groups" on "groups"."organization_id" = "projects"."organization_id"',
        );
        expect(lookup?.bindings).toEqual(['space-uuid', 'local-group-uuid']);
        expect(tracker.history.insert).toHaveLength(1);
        expect(tracker.history.insert[0].sql).toContain(
            'on conflict ("group_uuid", "space_uuid") do update',
        );
        expect(tracker.history.insert[0].bindings).toEqual(
            expect.arrayContaining([
                'space-uuid',
                'local-group-uuid',
                SpaceMemberRole.EDITOR,
            ]),
        );
    });

    it('rejects a group outside the space project organization before writing the grant', async () => {
        tracker.on.select(SpaceTableName).responseOnce([]);

        await expect(
            model.addSpaceGroupAccess(
                'space-uuid',
                'foreign-group-uuid',
                SpaceMemberRole.ADMIN,
            ),
        ).rejects.toThrow(NotFoundError);
        expect(tracker.history.insert).toHaveLength(0);
    });

    it('rejects a copy with any out-of-organization group before updating permissions', async () => {
        tracker.on
            .select(SpaceTableName)
            .responseOnce([{ group_uuid: 'local-group-uuid' }]);

        await expect(
            model.updateWithCopiedPermissions(
                'space-uuid',
                { inheritParentPermissions: false },
                [{ userUuid: 'user-uuid', role: SpaceMemberRole.EDITOR }],
                [
                    {
                        groupUuid: 'local-group-uuid',
                        role: SpaceMemberRole.EDITOR,
                    },
                    {
                        groupUuid: 'foreign-group-uuid',
                        role: SpaceMemberRole.ADMIN,
                    },
                ],
            ),
        ).rejects.toThrow(NotFoundError);
        expect(tracker.history.insert).toHaveLength(0);
        expect(tracker.history.update).toHaveLength(0);
    });
});

describe('SpaceModel restore', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SpaceModel({ database });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    const deletedSpaceRow = {
        space_id: 1,
        deleted_at: new Date('2026-09-15'),
        deleted_by_user_uuid: 'deleter',
        project_id: 1,
        path: 'commercial.churn',
        name: 'Churn',
    };

    it('restores a deleted space when no active space uses its path', async () => {
        tracker.on.select(SpaceTableName).responseOnce([deletedSpaceRow]);
        tracker.on.select(SpaceTableName).responseOnce([]);
        tracker.on.update(SpaceTableName).responseOnce(1);
        tracker.on.update('documents').responseOnce([
            { document_uuid: 'document-1', project_uuid: 'project' },
            { document_uuid: 'document-2', project_uuid: 'project' },
        ]);
        tracker.on
            .update('composer_charts')
            .responseOnce([
                { composer_chart_uuid: 'composer-1', project_uuid: 'project' },
            ]);

        await expect(model.restore('deleted-space-uuid')).resolves.toEqual({
            documents: [
                { documentUuid: 'document-1', projectUuid: 'project' },
                { documentUuid: 'document-2', projectUuid: 'project' },
            ],
            composerCharts: [
                { composerChartUuid: 'composer-1', projectUuid: 'project' },
            ],
        });

        expect(tracker.history.update).toHaveLength(3);
        expect(tracker.history.update[1].sql).toContain('returning');
        expect(tracker.history.update[0].bindings).toContain(
            'deleted-space-uuid',
        );
    });

    it('rejects restoring a space whose path is now used by an active space', async () => {
        tracker.on.select(SpaceTableName).responseOnce([deletedSpaceRow]);
        tracker.on
            .select(SpaceTableName)
            .responseOnce([{ name: 'Churn (as code)' }]);

        await expect(model.restore('deleted-space-uuid')).rejects.toThrow(
            ConflictError,
        );
        expect(tracker.history.update).toHaveLength(0);
    });

    it('throws NotFoundError when the space is not deleted', async () => {
        tracker.on.select(SpaceTableName).responseOnce([]);

        await expect(model.restore('active-space-uuid')).rejects.toThrow(
            NotFoundError,
        );
        expect(tracker.history.update).toHaveLength(0);
    });
});

describe('SpaceModel space access as code', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SpaceModel({ database });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    beforeEach(() => {
        tracker.on.select('pg_advisory_xact_lock').response({});
    });

    afterEach(() => {
        tracker.reset();
    });

    const projectRow = {
        projectId: 1,
        organizationId: 2,
        organizationUuid: 'organization-uuid',
    };

    const spaceRow = {
        organizationUuid: 'organization-uuid',
        projectUuid: 'project-uuid',
        uuid: 'space-uuid',
        name: 'Finance',
        slug: 'finance',
        path: 'finance',
        parentSpaceUuid: null,
        inheritParentPermissions: false,
        projectMemberAccessRole: null,
        isDefaultUserSpace: false,
    };

    const applyInput = {
        projectUuid: 'project-uuid',
        userId: 1,
        actorUserUuid: 'actor-user-uuid',
        actorServiceAccountUuid: null,
        spaceUuid: 'space-uuid',
        name: 'Finance',
        path: 'finance',
        parentSpaceUuid: null,
        inheritParentPermissionsOnCreate: false,
    };

    const mockProject = () => {
        tracker.on
            .select(({ sql }) => sql.includes(`from "${ProjectTableName}"`))
            .responseOnce(projectRow);
    };

    type MockAuthorizationSourcesOptions = {
        organizationRoleUuid?: string | null;
        projectRoleUuid?: string | null;
        groupUuids?: string[];
        projectGroupRoles?: Array<{
            groupUuid: string;
            roleUuid: string | null;
        }>;
        directUsers?: Array<{
            userUuid: string;
            userId: number;
            isInternal?: boolean;
            hasOrganizationMembership?: boolean;
            primaryEmail?: string | null;
        }>;
        desiredUsers?: Array<{
            userUuid: string;
            userId: number;
            email: string;
            isInternal?: boolean;
            hasOrganizationMembership?: boolean;
        }>;
        directGroups?: Array<{
            groupUuid: string;
            organizationId: number;
            name?: string;
        }>;
        desiredGroups?: Array<{
            groupUuid: string;
            organizationId: number;
            name: string;
        }>;
        queriedDirectGroupUuids?: string[];
        isActive?: boolean;
        isInternal?: boolean;
        serviceAccountExists?: boolean;
    };

    const mockAuthorizationSources = ({
        organizationRoleUuid = null,
        projectRoleUuid = null,
        groupUuids = [],
        projectGroupRoles = [],
        directUsers = [],
        desiredUsers = [],
        directGroups = [],
        desiredGroups = [],
        queriedDirectGroupUuids = [],
        isActive = true,
        isInternal = false,
        serviceAccountExists = true,
    }: MockAuthorizationSourcesOptions = {}) => {
        const identityUsers = [
            ...directUsers.map((directUser) => ({
                ...directUser,
                primaryEmail:
                    directUser.primaryEmail === undefined
                        ? `${directUser.userUuid}@example.com`
                        : directUser.primaryEmail,
            })),
            ...desiredUsers.map((desiredUser) => ({
                ...desiredUser,
                primaryEmail: desiredUser.email,
            })),
        ];
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${UserTableName}"`) &&
                    sql.includes('"is_active" as "isActive"') &&
                    sql.includes('for share'),
            )
            .responseOnce([
                {
                    userId: 1,
                    userUuid: 'actor-user-uuid',
                    isActive,
                    isInternal,
                },
                ...identityUsers.map((identityUser) => ({
                    userId: identityUser.userId,
                    userUuid: identityUser.userUuid,
                    isActive: true,
                    isInternal: identityUser.isInternal ?? false,
                })),
            ]);
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(
                        `from "${OrganizationMembershipsTableName}"`,
                    ) && sql.includes('for share'),
            )
            .responseOnce([
                { userId: 1, roleUuid: organizationRoleUuid },
                ...identityUsers
                    .filter(
                        ({ hasOrganizationMembership = true }) =>
                            hasOrganizationMembership,
                    )
                    .map(({ userId }) => ({ userId, roleUuid: null })),
            ]);
        if (identityUsers.length > 0) {
            tracker.on
                .select(
                    ({ sql }) =>
                        sql.includes(`from "${EmailTableName}"`) &&
                        sql.includes('for share'),
                )
                .responseOnce(
                    identityUsers.flatMap((identityUser) =>
                        identityUser.primaryEmail === null
                            ? []
                            : [
                                  {
                                      userId: identityUser.userId,
                                      email: identityUser.primaryEmail,
                                  },
                              ],
                    ),
                );
        }
        if (isInternal) {
            tracker.on
                .select(
                    ({ sql }) =>
                        sql.includes('from "service_accounts"') &&
                        sql.includes('for share'),
                )
                .responseOnce(
                    serviceAccountExists
                        ? { service_account_uuid: 'service-account-uuid' }
                        : undefined,
                );
        }
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${GroupMembershipTableName}"`) &&
                    !sql.includes('for share'),
            )
            .responseOnce(groupUuids.map((groupUuid) => ({ groupUuid })));
        if (
            groupUuids.length > 0 ||
            directGroups.length > 0 ||
            desiredGroups.length > 0 ||
            queriedDirectGroupUuids.length > 0
        ) {
            tracker.on
                .select(
                    ({ sql }) =>
                        sql.includes(`from "${GroupTableName}"`) &&
                        sql.includes('for share'),
                )
                .responseOnce([
                    ...groupUuids.map((groupUuid) => ({
                        groupUuid,
                        organizationId: 2,
                        name: groupUuid,
                    })),
                    ...directGroups,
                    ...desiredGroups,
                ]);
        }
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${GroupMembershipTableName}"`) &&
                    sql.includes('for share'),
            )
            .responseOnce(groupUuids.map((groupUuid) => ({ groupUuid })));
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${ProjectMembershipsTableName}"`) &&
                    sql.includes('for share'),
            )
            .responseOnce(
                projectRoleUuid === null
                    ? undefined
                    : { roleUuid: projectRoleUuid },
            );
        if (groupUuids.length > 0) {
            tracker.on
                .select(
                    ({ sql }) =>
                        sql.includes(`from "${ProjectGroupAccessTableName}"`) &&
                        sql.includes('for share'),
                )
                .responseOnce(projectGroupRoles);
        }
        if (
            organizationRoleUuid !== null ||
            projectRoleUuid !== null ||
            projectGroupRoles.some(({ roleUuid }) => roleUuid !== null)
        ) {
            tracker.on
                .select(
                    ({ sql }) =>
                        sql.includes(`from "${ScopedRolesTableName}"`) &&
                        sql.includes('for share'),
                )
                .responseOnce([]);
        }
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${FeatureFlagsTableName}"`) &&
                    sql.includes('for share'),
            )
            .responseOnce({ flag_id: 'custom-roles' });
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${FeatureFlagOverridesTableName}"`) &&
                    sql.includes('for share'),
            )
            .responseOnce([]);
    };

    const mockExistingSpace = (
        rows = [
            {
                spaceUuid: 'space-uuid',
                parentSpaceUuid: null,
                isDefaultUserSpace: false,
            },
        ],
        accessChainRow: { parentSpaceUuid: string | null } | undefined = {
            parentSpaceUuid: null,
        },
        {
            directUserUuids = [],
            directGroupUuids = [],
            authorizationSources = {},
        }: {
            directUserUuids?: string[];
            directGroupUuids?: string[];
            authorizationSources?: MockAuthorizationSourcesOptions;
        } = {},
    ) => {
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('for share'),
            )
            .responseOnce(accessChainRow);
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('"path" =') &&
                    sql.includes('for update'),
            )
            .responseOnce(rows);
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceUserAccessTableName}"`) &&
                    !sql.includes('join') &&
                    !sql.includes('for update'),
            )
            .responseOnce(directUserUuids.map((userUuid) => ({ userUuid })));
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceGroupAccessTableName}"`) &&
                    !sql.includes('join') &&
                    !sql.includes('for update'),
            )
            .responseOnce(directGroupUuids.map((groupUuid) => ({ groupUuid })));
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceUserAccessTableName}"`) &&
                    sql.includes('for update'),
            )
            .responseOnce(directUserUuids.map((userUuid) => ({ userUuid })));
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceGroupAccessTableName}"`) &&
                    sql.includes('for update'),
            )
            .responseOnce(directGroupUuids.map((groupUuid) => ({ groupUuid })));
        mockAuthorizationSources({
            ...authorizationSources,
            queriedDirectGroupUuids: directGroupUuids,
        });
    };

    const mockReturnedSpace = () => {
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes(`join "${ProjectTableName}"`),
            )
            .responseOnce([spaceRow]);
    };

    it('returns every active project space, including default spaces for the caller to filter', async () => {
        mockReturnedSpace();

        const result = await model.getSpacesByProjectUuid('project-uuid');

        expect(result).toEqual([spaceRow]);
        expect(tracker.history.select[0].sql).toContain(
            `"${SpaceTableName}"."deleted_at" is null`,
        );
        expect(tracker.history.select[0].sql).not.toContain(
            `"${SpaceTableName}"."is_default_user_space" =`,
        );
    });

    it('resolves principals before replacing exact access', async () => {
        mockProject();
        tracker.on
            .select(({ sql }) =>
                sql.includes(`join "${OrganizationMembershipsTableName}"`),
            )
            .responseOnce([
                {
                    userUuid: 'user-uuid',
                    email: 'owner@example.com',
                    isInternal: false,
                },
            ]);
        tracker.on
            .select(GroupTableName)
            .responseOnce([{ groupUuid: 'group-uuid', name: 'Finance team' }]);
        mockExistingSpace(undefined, undefined, {
            authorizationSources: {
                desiredUsers: [
                    {
                        userUuid: 'user-uuid',
                        userId: 2,
                        email: 'owner@example.com',
                    },
                ],
                desiredGroups: [
                    {
                        groupUuid: 'group-uuid',
                        organizationId: 2,
                        name: 'Finance team',
                    },
                ],
            },
        });
        tracker.on
            .select(({ sql }) =>
                sql.includes(`from "${SpaceUserAccessTableName}"`),
            )
            .responseOnce([]);
        tracker.on.update(SpaceTableName).responseOnce(1);
        tracker.on.delete(SpaceUserAccessTableName).responseOnce(1);
        tracker.on.delete(SpaceGroupAccessTableName).responseOnce(1);
        tracker.on.insert(SpaceUserAccessTableName).responseOnce(1);
        tracker.on.insert(SpaceGroupAccessTableName).responseOnce(1);
        mockReturnedSpace();
        const beforeMutation = vi.fn(async () => undefined);

        await model.applySpaceAsCode(
            {
                ...applyInput,
                access: {
                    inheritParentPermissions: false,
                    projectMemberAccessRole: SpaceMemberRole.VIEWER,
                    users: [
                        {
                            email: 'OWNER@example.com',
                            role: SpaceMemberRole.ADMIN,
                        },
                    ],
                    groups: [
                        {
                            name: 'Finance team',
                            role: SpaceMemberRole.EDITOR,
                        },
                    ],
                },
            },
            { trx: database, beforeMutation },
        );

        expect(beforeMutation).toHaveBeenCalledWith(database, {
            userAccess: [
                {
                    userUuid: 'user-uuid',
                    role: SpaceMemberRole.ADMIN,
                },
            ],
        });
        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.delete).toHaveLength(2);
        expect(tracker.history.insert).toHaveLength(2);
        expect(tracker.history.insert[0].bindings).toEqual([
            SpaceMemberRole.ADMIN,
            'space-uuid',
            'user-uuid',
        ]);
        expect(tracker.history.insert[1].bindings).toEqual([
            'group-uuid',
            SpaceMemberRole.EDITOR,
            'space-uuid',
        ]);
    });

    it('fails unresolved users before mutating the space', async () => {
        mockProject();
        mockExistingSpace();
        tracker.on
            .select(({ sql }) =>
                sql.includes(`join "${OrganizationMembershipsTableName}"`),
            )
            .responseOnce([]);

        await expect(
            model.applySpaceAsCode(
                {
                    ...applyInput,
                    access: {
                        inheritParentPermissions: false,
                        projectMemberAccessRole: null,
                        users: [
                            {
                                email: 'missing@example.com',
                                role: SpaceMemberRole.ADMIN,
                            },
                        ],
                        groups: [],
                    },
                },
                { trx: database },
            ),
        ).rejects.toThrow(ParameterError);

        expect(tracker.history.update).toHaveLength(0);
        expect(tracker.history.delete).toHaveLength(0);
        expect(tracker.history.insert).toHaveLength(0);
    });

    it('rejects a requested user whose portable identity changed before locking', async () => {
        mockProject();
        tracker.on
            .select(({ sql }) =>
                sql.includes(`join "${OrganizationMembershipsTableName}"`),
            )
            .responseOnce([
                {
                    userUuid: 'user-uuid',
                    email: 'owner@example.com',
                    isInternal: false,
                },
            ]);
        mockExistingSpace(undefined, undefined, {
            authorizationSources: {
                desiredUsers: [
                    {
                        userUuid: 'user-uuid',
                        userId: 2,
                        email: 'renamed@example.com',
                    },
                ],
            },
        });
        const beforeMutation = vi.fn(async () => undefined);

        await expect(
            model.applySpaceAsCode(
                {
                    ...applyInput,
                    access: {
                        inheritParentPermissions: false,
                        projectMemberAccessRole: null,
                        users: [
                            {
                                email: 'owner@example.com',
                                role: SpaceMemberRole.ADMIN,
                            },
                        ],
                        groups: [],
                    },
                },
                { trx: database, beforeMutation },
            ),
        ).rejects.toThrow('requested space user identity changed');

        expect(beforeMutation).not.toHaveBeenCalled();
        expect(tracker.history.update).toHaveLength(0);
        expect(tracker.history.delete).toHaveLength(0);
    });

    it('removes existing service accounts when explicitly cleared', async () => {
        mockProject();
        mockExistingSpace(undefined, undefined, {
            directUserUuids: ['service-account-uuid'],
            authorizationSources: {
                directUsers: [
                    {
                        userUuid: 'service-account-uuid',
                        userId: 2,
                        isInternal: true,
                    },
                ],
            },
        });
        tracker.on
            .select(({ sql }) =>
                sql.includes(`from "${SpaceUserAccessTableName}"`),
            )
            .responseOnce([]);
        tracker.on.update(SpaceTableName).responseOnce(1);
        tracker.on.delete(SpaceUserAccessTableName).responseOnce(1);
        tracker.on.delete(SpaceGroupAccessTableName).responseOnce(1);
        mockReturnedSpace();

        await model.applySpaceAsCode(
            {
                ...applyInput,
                access: {
                    inheritParentPermissions: false,
                    projectMemberAccessRole: null,
                    users: [],
                    groups: [],
                },
                resolvedServiceAccounts: [],
            },
            { trx: database },
        );

        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.delete).toHaveLength(2);
    });

    it('runs the final lockout guard after locking access and before mutation', async () => {
        mockProject();
        mockExistingSpace();
        const beforeMutation = vi.fn(async () => {
            throw new ParameterError('policy changed concurrently');
        });

        await expect(
            model.applySpaceAsCode(
                {
                    ...applyInput,
                    access: {
                        inheritParentPermissions: false,
                        projectMemberAccessRole: null,
                        users: [],
                        groups: [],
                    },
                },
                { trx: database, beforeMutation },
            ),
        ).rejects.toThrow('policy changed concurrently');

        expect(beforeMutation).toHaveBeenCalledWith(database, {
            userAccess: [],
        });
        expect(tracker.history.update).toHaveLength(0);
        expect(tracker.history.delete).toHaveLength(0);
    });

    it('locks authorization sources in a deadlock-safe order before the final check', async () => {
        mockProject();
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('for share'),
            )
            .responseOnce({ parentSpaceUuid: null });
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('"path" =') &&
                    sql.includes('for update'),
            )
            .responseOnce([
                {
                    spaceUuid: 'space-uuid',
                    parentSpaceUuid: null,
                    isDefaultUserSpace: false,
                },
            ]);
        mockAuthorizationSources({
            organizationRoleUuid: 'organization-role-uuid',
            projectRoleUuid: 'project-role-uuid',
            groupUuids: ['group-b', 'group-a'],
            projectGroupRoles: [
                {
                    groupUuid: 'group-a',
                    roleUuid: 'group-role-uuid',
                },
            ],
            isActive: false,
            isInternal: true,
        });
        const beforeMutation = vi.fn(async () => {
            throw new ParameterError('stop before mutation');
        });

        await expect(
            model.applySpaceAsCode(
                {
                    ...applyInput,
                    actorServiceAccountUuid: 'service-account-uuid',
                },
                { trx: database, beforeMutation },
            ),
        ).rejects.toThrow('stop before mutation');

        const shareLocks = tracker.history.select
            .filter(({ sql }) => sql.includes('for share'))
            .map(({ sql }) => {
                if (sql.includes(`from "${SpaceTableName}"`)) return 'space';
                if (sql.includes(`from "${UserTableName}"`)) return 'user';
                if (sql.includes(`from "${OrganizationMembershipsTableName}"`))
                    return 'organizationMembership';
                if (sql.includes('from "service_accounts"'))
                    return 'serviceAccount';
                if (sql.includes(`from "${GroupTableName}"`)) return 'group';
                if (sql.includes(`from "${GroupMembershipTableName}"`))
                    return 'groupMembership';
                if (sql.includes(`from "${ProjectMembershipsTableName}"`))
                    return 'projectMembership';
                if (sql.includes(`from "${ProjectGroupAccessTableName}"`))
                    return 'projectGroupAccess';
                if (sql.includes(`from "${ScopedRolesTableName}"`))
                    return 'scopedRole';
                if (sql.includes(`from "${FeatureFlagsTableName}"`))
                    return 'featureFlag';
                if (sql.includes(`from "${FeatureFlagOverridesTableName}"`))
                    return 'featureFlagOverride';
                return 'unexpected';
            });
        expect(shareLocks).toEqual([
            'space',
            'user',
            'organizationMembership',
            'serviceAccount',
            'group',
            'groupMembership',
            'projectMembership',
            'projectGroupAccess',
            'scopedRole',
            'featureFlag',
            'featureFlagOverride',
        ]);
        const groupLock = tracker.history.select.find(
            ({ sql }) =>
                sql.includes(`from "${GroupTableName}"`) &&
                sql.includes('for share'),
        );
        expect(groupLock?.sql).toContain('order by "group_uuid" asc');
        expect(beforeMutation).toHaveBeenCalledOnce();
    });

    it('rejects an inactive actor before the authorization callback', async () => {
        mockProject();
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('for share'),
            )
            .responseOnce({ parentSpaceUuid: null });
        mockAuthorizationSources({ isActive: false });
        const beforeMutation = vi.fn(async () => undefined);

        await expect(
            model.applySpaceAsCode(applyInput, {
                trx: database,
                beforeMutation,
            }),
        ).rejects.toThrow('no longer active');
        expect(beforeMutation).not.toHaveBeenCalled();
        expect(tracker.history.update).toHaveLength(0);
    });

    it('requires the exact authenticated service account to remain live', async () => {
        mockProject();
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('for share'),
            )
            .responseOnce({ parentSpaceUuid: null });
        mockAuthorizationSources({
            isActive: false,
            isInternal: true,
            serviceAccountExists: false,
        });
        const beforeMutation = vi.fn(async () => undefined);

        await expect(
            model.applySpaceAsCode(
                {
                    ...applyInput,
                    actorServiceAccountUuid: 'service-account-uuid',
                },
                { trx: database, beforeMutation },
            ),
        ).rejects.toThrow('service account no longer exists');
        expect(beforeMutation).not.toHaveBeenCalled();
        expect(tracker.history.update).toHaveLength(0);
    });

    it('serializes interactive direct access writes with as-code replacement', async () => {
        tracker.on.insert(SpaceUserAccessTableName).responseOnce(1);

        await model.addSpaceAccess(
            'space-uuid',
            'user-uuid',
            SpaceMemberRole.EDITOR,
        );

        expect(
            tracker.history.select.some(
                ({ sql, bindings }) =>
                    sql.includes('pg_advisory_xact_lock') &&
                    bindings.includes('space-uuid'),
            ),
        ).toBe(true);
        expect(tracker.history.insert).toHaveLength(1);
    });

    it('updates only the name when access is omitted', async () => {
        mockProject();
        mockExistingSpace();
        tracker.on.update(SpaceTableName).responseOnce(1);
        mockReturnedSpace();
        const beforeMutation = vi.fn(async () => undefined);

        await model.applySpaceAsCode(
            { ...applyInput, name: 'Finance renamed' },
            { trx: database, beforeMutation },
        );

        expect(beforeMutation).toHaveBeenCalledWith(database, {
            userAccess: [],
        });
        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.update[0].sql).toContain('set "name" = $1');
        expect(tracker.history.update[0].sql).not.toContain(
            'inherit_parent_permissions',
        );
        expect(tracker.history.delete).toHaveLength(0);
        expect(tracker.history.insert).toHaveLength(0);
    });

    it('rechecks path identity inside the write transaction', async () => {
        mockProject();
        mockExistingSpace([]);

        await expect(
            model.applySpaceAsCode(applyInput, { trx: database }),
        ).rejects.toThrow('changed or became ambiguous');

        expect(tracker.history.update).toHaveLength(0);
        expect(tracker.history.delete).toHaveLength(0);
        expect(tracker.history.insert).toHaveLength(0);
        expect(
            tracker.history.select.some(({ sql }) =>
                sql.includes('pg_advisory_xact_lock'),
            ),
        ).toBe(true);
    });

    it('locks the full access chain before taking the target row update lock', async () => {
        mockProject();
        let chainQueryCount = 0;
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('for share'),
            )
            .response(() => {
                chainQueryCount += 1;
                return chainQueryCount === 1
                    ? { parentSpaceUuid: 'parent-space-uuid' }
                    : { parentSpaceUuid: null };
            });
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('"path" =') &&
                    sql.includes('for update'),
            )
            .responseOnce([
                {
                    spaceUuid: 'space-uuid',
                    parentSpaceUuid: 'parent-space-uuid',
                    isDefaultUserSpace: false,
                },
            ]);
        mockAuthorizationSources();
        const beforeMutation = vi.fn(async () => {
            throw new ParameterError('stop before mutation');
        });

        await expect(
            model.applySpaceAsCode(
                { ...applyInput, parentSpaceUuid: 'parent-space-uuid' },
                { trx: database, beforeMutation },
            ),
        ).rejects.toThrow('stop before mutation');

        const advisoryLockBindings = tracker.history.select
            .filter(({ sql }) => sql.includes('pg_advisory_xact_lock'))
            .map(({ bindings }) => bindings);
        expect(advisoryLockBindings).toEqual([
            [2, '1:space:finance'],
            [3, 'space-uuid'],
            [3, 'parent-space-uuid'],
        ]);
        const lastShareLockIndex = tracker.history.select.findLastIndex(
            ({ sql }) => sql.includes('for share'),
        );
        const updateLockIndex = tracker.history.select.findIndex(({ sql }) =>
            sql.includes('for update'),
        );
        expect(updateLockIndex).toBeGreaterThan(lastShareLockIndex);
    });

    it('copies parent direct access for legacy non-inheriting child creation', async () => {
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${ProjectTableName}"`) &&
                    sql.includes('join "organizations"'),
            )
            .responseOnce(projectRow);
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('for share'),
            )
            .responseOnce({ parentSpaceUuid: null });
        mockAuthorizationSources();
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('"path" =') &&
                    sql.includes('for update'),
            )
            .responseOnce([]);
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('"space_uuid" =') &&
                    sql.includes('"project_id" ='),
            )
            .responseOnce({
                path: 'parent',
                isDefaultUserSpace: false,
            });
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${ProjectTableName}"`) &&
                    !sql.includes('join "organizations"'),
            )
            .responseOnce([{ project_id: 1 }]);
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('"path" =') &&
                    !sql.includes('for update'),
            )
            .responseOnce(undefined);
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes('"slug" ='),
            )
            .responseOnce(undefined);
        tracker.on.insert(SpaceTableName).responseOnce([
            {
                space_uuid: 'child-space-uuid',
                name: 'Child',
                slug: 'child',
                path: 'parent.child',
                parent_space_uuid: 'parent-space-uuid',
                inherit_parent_permissions: false,
                project_member_access_role: null,
                color_palette_uuid: null,
            },
        ]);
        tracker.on.select(SpaceUserAccessTableName).responseOnce([
            {
                user_uuid: 'legacy-user-uuid',
                space_role: SpaceMemberRole.ADMIN,
            },
        ]);
        tracker.on.select(SpaceGroupAccessTableName).responseOnce([
            {
                group_uuid: 'legacy-group-uuid',
                space_role: SpaceMemberRole.EDITOR,
            },
        ]);
        tracker.on.insert(SpaceUserAccessTableName).responseOnce(1);
        tracker.on.insert(SpaceGroupAccessTableName).responseOnce(1);
        tracker.on
            .select(
                ({ sql }) =>
                    sql.includes(`from "${SpaceTableName}"`) &&
                    sql.includes(`join "${ProjectTableName}"`),
            )
            .responseOnce([
                {
                    ...spaceRow,
                    uuid: 'child-space-uuid',
                    name: 'Child',
                    slug: 'child',
                    path: 'parent.child',
                    parentSpaceUuid: 'parent-space-uuid',
                },
            ]);

        await model.applySpaceAsCode(
            {
                projectUuid: 'project-uuid',
                userId: 1,
                actorUserUuid: 'actor-user-uuid',
                actorServiceAccountUuid: null,
                spaceUuid: null,
                name: 'Child',
                path: 'parent.child',
                parentSpaceUuid: 'parent-space-uuid',
                inheritParentPermissionsOnCreate: false,
                copyParentAccessOnLegacyCreate: true,
            },
            { trx: database },
        );

        const userCopy = tracker.history.insert.find(({ sql }) =>
            sql.includes(`"${SpaceUserAccessTableName}"`),
        );
        const groupCopy = tracker.history.insert.find(({ sql }) =>
            sql.includes(`"${SpaceGroupAccessTableName}"`),
        );
        expect(userCopy?.bindings).toContain('child-space-uuid');
        expect(userCopy?.bindings).toContain('legacy-user-uuid');
        expect(groupCopy?.bindings).toContain('child-space-uuid');
        expect(groupCopy?.bindings).toContain('legacy-group-uuid');
        const parentGroupQuery = tracker.history.select.find(({ sql }) =>
            sql.includes(`from "${SpaceGroupAccessTableName}"`),
        );
        expect(parentGroupQuery?.sql).toContain(
            'inner join "groups" on "groups"."group_uuid" = "space_group_access"."group_uuid" and "groups"."organization_id" = "projects"."organization_id"',
        );
        const actorUserLocks = tracker.history.select.filter(
            ({ sql }) =>
                sql.includes(`from "${UserTableName}"`) &&
                sql.includes('for share'),
        );
        expect(actorUserLocks).toHaveLength(1);
        expect(actorUserLocks[0].bindings).toContain('actor-user-uuid');
    });
});

describe('SpaceModel getSpaceDashboards', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SpaceModel({ database });
    let tracker: Tracker;
    beforeAll(() => {
        tracker = getTracker();
    });
    afterEach(() => {
        tracker.reset();
    });

    it('joins only the latest version of each dashboard', async () => {
        tracker.on.select(DashboardsTableName).response([]);

        await model.getSpaceDashboards(['space-uuid'], {
            recentlyUpdated: true,
        });

        const [query] = tracker.history.select;
        expect(query.sql.replace(/\s+/g, ' ')).toContain(
            `LEFT JOIN LATERAL ( SELECT * FROM "${DashboardVersionsTableName}" AS latest_version WHERE latest_version.dashboard_id = "${DashboardsTableName}"."dashboard_id" ORDER BY latest_version.created_at DESC, latest_version.dashboard_version_id DESC LIMIT 1 ) AS "${DashboardVersionsTableName}" ON TRUE`,
        );
        expect(query.sql).not.toContain(`join "${DashboardVersionsTableName}"`);
    });
});

describe('SpaceModel app popularity visibility', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new SpaceModel({ database });
    let tracker: Tracker;
    beforeAll(() => {
        tracker = getTracker();
    });
    afterEach(() => {
        tracker.reset();
    });

    it('scopes direct grants and space access before sorting and limiting, excluding deleted, personal and chart-type apps', async () => {
        tracker.on.select('apps').response([]);
        await model.getMostPopularApps(
            'project',
            ['visible-space'],
            ['direct-app'],
        );
        const query = tracker.history.select[0];
        expect(query.sql).toContain('("apps"."space_uuid" in ($');
        expect(query.sql).toContain('or "apps"."app_id" in ($');
        expect(query.sql).toContain('"apps"."deleted_at" is null');
        expect(query.sql).toContain('"spaces"."deleted_at" is null');
        expect(query.sql).toContain('"apps"."space_uuid" is not null');
        expect(query.sql).toContain('not "apps"."template" =');
        expect(query.sql).toContain(
            'order by "views" desc, "apps"."app_id" asc limit',
        );
        expect(query.bindings).toEqual(
            expect.arrayContaining([
                'project',
                'visible-space',
                'direct-app',
                'data_app_viz',
                10,
            ]),
        );
    });
});
