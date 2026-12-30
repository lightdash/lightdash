import { Ability } from '@casl/ability';
import {
    DefaultSupportedDbtVersion,
    DirectAccessResourceType,
    OrganizationMemberRole,
    ParameterError,
    ProjectMemberRole,
    ProjectType,
    PromotionAction,
    ServiceAccountScope,
    SpaceAsCodeAction,
    SpaceMemberRole,
    type PossibleAbilities,
    type SpaceAsCode,
    type UserAttributeAsCode,
} from '@lightdash/common';
import { fromSession, toSessionUser } from '../auth/account/account';
import { defaultSessionUser } from '../auth/account/account.mock';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import {
    DashboardGroupAccessTableName,
    DashboardUserAccessTableName,
} from '../database/entities/dashboardAccess';
import { DashboardsTableName } from '../database/entities/dashboards';
import { EmailTableName } from '../database/entities/emails';
import { GroupMembershipTableName } from '../database/entities/groupMemberships';
import { GroupTableName } from '../database/entities/groups';
import { OrganizationMembershipsTableName } from '../database/entities/organizationMemberships';
import { ProjectGroupAccessTableName } from '../database/entities/projectGroupAccess';
import { ProjectMembershipsTableName } from '../database/entities/projectMemberships';
import {
    ProjectTableName,
    type DbProject,
} from '../database/entities/projects';
import {
    SpaceGroupAccessTableName,
    SpaceTableName,
    SpaceUserAccessTableName,
} from '../database/entities/spaces';
import {
    GroupUserAttributesTable,
    UserAttributesTable,
} from '../database/entities/userAttributes';
import { UserTableName } from '../database/entities/users';
import { ServiceAccountModel } from '../ee/models/ServiceAccountModel';
import { CoderService } from '../services/CoderService/CoderService';
import { GroupsService } from '../services/GroupService';
import { UserAttributesService } from '../services/UserAttributesService/UserAttributesService';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { DashboardAccessModel } from './DashboardAccessModel';
import { DirectAccessModel } from './DirectAccessModel';
import { FeatureFlagModel } from './FeatureFlagModel/FeatureFlagModel';
import { GroupsModel } from './GroupsModel';
import { OrganizationMemberProfileModel } from './OrganizationMemberProfileModel';
import { ProjectModel } from './ProjectModel/ProjectModel';
import { SpaceModel } from './SpaceModel';
import { SpacePermissionModel } from './SpacePermissionModel';
import { UserAttributesModel } from './UserAttributesModel';
import { UserModel } from './UserModel';

vi.mock('../config/lightdashConfig', async () => ({
    lightdashConfig: (await import('../config/lightdashConfig.mock'))
        .lightdashConfigMock,
}));

describe('GroupsModel service account members (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let groupsModel: GroupsModel;
    let userAttributesModel: UserAttributesModel;
    let organizationId: number;
    let organizationUuid: string;
    let sequence = 0;

    const createUser = async (
        name: string,
        {
            isInternal,
            inOrganizationId = organizationId,
        }: { isInternal: boolean; inOrganizationId?: number },
    ) => {
        const [user] = await migrated
            .database(UserTableName)
            .insert({
                first_name: name,
                last_name: '',
                is_marketing_opted_in: false,
                is_tracking_anonymized: false,
                is_setup_complete: true,
                is_active: !isInternal,
                is_internal: isInternal,
            })
            .returning(['user_id', 'user_uuid']);
        if (!isInternal) {
            await migrated.database(EmailTableName).insert({
                user_id: user.user_id,
                email: `${user.user_uuid}@example.com`,
                is_primary: true,
            });
        }
        await migrated.database(OrganizationMembershipsTableName).insert({
            organization_id: inOrganizationId,
            user_id: user.user_id,
            role: OrganizationMemberRole.MEMBER,
        });
        return user.user_uuid as string;
    };

    const createHuman = () => createUser('Human', { isInternal: false });

    const createOtherInternalUser = () =>
        createUser('Not a token', { isInternal: true });

    const createServiceAccount = async (
        description: string,
        organization = { id: organizationId, uuid: organizationUuid },
    ) => {
        const userUuid = await createUser(description, {
            isInternal: true,
            inOrganizationId: organization.id,
        });
        sequence += 1;
        await migrated.database('service_accounts').insert({
            organization_uuid: organization.uuid,
            description,
            created_by_user_uuid: null,
            expires_at: null,
            token_hash: `not-a-real-hash-${sequence}`,
            scopes: ['org:member'],
            service_account_user_uuid: userUuid,
        });
        return userUuid;
    };

    const createGroup = async () => {
        sequence += 1;
        const [group] = await migrated
            .database(GroupTableName)
            .insert({
                name: `Group ${sequence}`,
                organization_id: organizationId,
                created_by_user_uuid: null,
                updated_by_user_uuid: null,
            })
            .returning('group_uuid');
        return group.group_uuid as string;
    };

    const getStoredMemberUuids = async (groupUuid: string) =>
        (
            await migrated
                .database(GroupMembershipTableName)
                .innerJoin(
                    UserTableName,
                    `${UserTableName}.user_id`,
                    `${GroupMembershipTableName}.user_id`,
                )
                .where('group_uuid', groupUuid)
                .pluck<string[]>(`${UserTableName}.user_uuid`)
        ).sort();

    const replaceMembers = (groupUuid: string, userUuids: string[]) =>
        groupsModel.updateGroup({
            allowServiceAccounts: true,
            updatedByUserUuid: null,
            groupUuid,
            buildUpdate: () => ({
                members: userUuids.map((userUuid) => ({ userUuid })),
            }),
        });

    beforeAll(async () => {
        migrated = await createMigratedDatabase();
        groupsModel = new GroupsModel({ database: migrated.database });
        userAttributesModel = new UserAttributesModel({
            database: migrated.database,
        });
        const [organization] = await migrated
            .database('organizations')
            .insert({ organization_name: 'Service account groups org' })
            .returning(['organization_id', 'organization_uuid']);
        organizationId = organization.organization_id;
        organizationUuid = organization.organization_uuid;
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    describe('joining', () => {
        test('the single-member path adds a service account and skips other internal users', async () => {
            const groupUuid = await createGroup();
            const serviceAccountUuid = await createServiceAccount('CI token');
            const otherInternalUuid = await createOtherInternalUser();

            const added = await groupsModel.addGroupMembers(
                groupUuid,
                [serviceAccountUuid, otherInternalUuid],
                true,
            );

            expect(added).toEqual([
                { groupUuid, userUuid: serviceAccountUuid },
            ]);
            expect(await getStoredMemberUuids(groupUuid)).toEqual([
                serviceAccountUuid,
            ]);
        });

        test('replacing the member list still rejects other internal users', async () => {
            const groupUuid = await createGroup();
            const humanUuid = await createHuman();
            const otherInternalUuid = await createOtherInternalUser();

            await expect(
                replaceMembers(groupUuid, [humanUuid, otherInternalUuid]),
            ).rejects.toThrow(ParameterError);
            expect(await getStoredMemberUuids(groupUuid)).toEqual([]);
        });

        test('a new group can start with a service account member', async () => {
            const serviceAccountUuid = await createServiceAccount('CI token');
            const otherInternalUuid = await createOtherInternalUser();
            sequence += 1;

            const group = await groupsModel.createGroup({
                allowServiceAccounts: true,
                organizationUuid,
                createdByUserUuid: null,
                createGroup: {
                    name: `Created ${sequence}`,
                    members: [
                        { userUuid: serviceAccountUuid },
                        { userUuid: otherInternalUuid },
                    ],
                },
            });

            expect(await getStoredMemberUuids(group.uuid)).toEqual([
                serviceAccountUuid,
            ]);
        });

        test('a service account from another organization is rejected', async () => {
            const groupUuid = await createGroup();
            const [otherOrganization] = await migrated
                .database('organizations')
                .insert({ organization_name: 'Another org' })
                .returning(['organization_id', 'organization_uuid']);
            const foreignServiceAccountUuid = await createServiceAccount(
                'Foreign token',
                {
                    id: otherOrganization.organization_id,
                    uuid: otherOrganization.organization_uuid,
                },
            );

            await expect(
                replaceMembers(groupUuid, [foreignServiceAccountUuid]),
            ).rejects.toThrow(ParameterError);
            expect(
                await groupsModel.addGroupMembers(
                    groupUuid,
                    [foreignServiceAccountUuid],
                    true,
                ),
            ).toEqual([]);
            expect(await getStoredMemberUuids(groupUuid)).toEqual([]);

            // Still foreign when its user is also a member of this organization.
            const [foreignUser] = await migrated
                .database(UserTableName)
                .where('user_uuid', foreignServiceAccountUuid)
                .select('user_id');
            await migrated.database(OrganizationMembershipsTableName).insert({
                organization_id: organizationId,
                user_id: foreignUser.user_id,
                role: OrganizationMemberRole.MEMBER,
            });
            await expect(
                replaceMembers(groupUuid, [foreignServiceAccountUuid]),
            ).rejects.toThrow(ParameterError);
            expect(
                await groupsModel.addGroupMembers(
                    groupUuid,
                    [foreignServiceAccountUuid],
                    true,
                ),
            ).toEqual([]);
        });

        test('a people-only write treats a service account as an unknown user', async () => {
            const groupUuid = await createGroup();
            const humanUuid = await createHuman();
            const memberServiceAccountUuid =
                await createServiceAccount('Member token');
            const serviceAccountUuid = await createServiceAccount('CI token');
            await replaceMembers(groupUuid, [memberServiceAccountUuid]);
            const peopleOnlyReplace = (userUuids: string[]) =>
                groupsModel.updateGroup({
                    updatedByUserUuid: null,
                    groupUuid,
                    allowServiceAccounts: false,
                    buildUpdate: () => ({
                        members: userUuids.map((userUuid) => ({ userUuid })),
                    }),
                });

            await expect(
                peopleOnlyReplace([
                    memberServiceAccountUuid,
                    humanUuid,
                    serviceAccountUuid,
                ]),
            ).rejects.toThrow(ParameterError);
            expect(await getStoredMemberUuids(groupUuid)).toEqual([
                memberServiceAccountUuid,
            ]);

            // A service account that is already a member is carried over.
            await peopleOnlyReplace([memberServiceAccountUuid, humanUuid]);
            expect(await getStoredMemberUuids(groupUuid)).toEqual(
                [memberServiceAccountUuid, humanUuid].sort(),
            );

            sequence += 1;
            const created = await groupsModel.createGroup({
                organizationUuid,
                createdByUserUuid: null,
                allowServiceAccounts: false,
                createGroup: {
                    name: `People only ${sequence}`,
                    members: [
                        { userUuid: humanUuid },
                        { userUuid: serviceAccountUuid },
                    ],
                },
            });
            expect(await getStoredMemberUuids(created.uuid)).toEqual([
                humanUuid,
            ]);
        });
    });

    describe('listing and removing', () => {
        test('member lists show a service account by name and flag it', async () => {
            const groupUuid = await createGroup();
            const humanUuid = await createHuman();
            const serviceAccountUuid = await createServiceAccount('CI token');
            await replaceMembers(groupUuid, [humanUuid, serviceAccountUuid]);
            const serviceAccountMember = {
                userUuid: serviceAccountUuid,
                email: '',
                firstName: 'CI token',
                lastName: '',
                isInternal: true,
            };

            const group = await groupsModel.getGroupWithMembers(groupUuid);
            const { data: listed } = await groupsModel.findGroupMembers({
                organizationUuid,
                groupUuids: [groupUuid],
            });

            expect([...group.memberUuids].sort()).toEqual(
                [humanUuid, serviceAccountUuid].sort(),
            );
            expect(group.members).toContainEqual(serviceAccountMember);
            expect(group.members).toContainEqual(
                expect.objectContaining({
                    userUuid: humanUuid,
                    email: `${humanUuid}@example.com`,
                    isInternal: false,
                }),
            );
            expect(listed).toContainEqual({
                ...serviceAccountMember,
                groupUuid,
            });
            expect(listed).toHaveLength(2);
        });

        test('deleting a service account removes only its group membership', async () => {
            const groupUuid = await createGroup();
            const humanUuid = await createHuman();
            const userUuid = await createServiceAccount('CI token');
            const [account] = await migrated
                .database('service_accounts')
                .where('service_account_user_uuid', userUuid)
                .select('service_account_uuid');
            const accounts = new ServiceAccountModel({
                database: migrated.database,
                lightdashConfig: lightdashConfigMock,
            });
            await replaceMembers(groupUuid, [humanUuid, userUuid]);
            expect(await getStoredMemberUuids(groupUuid)).toEqual(
                [humanUuid, userUuid].sort(),
            );

            await accounts.delete(account.service_account_uuid, null);

            expect(await getStoredMemberUuids(groupUuid)).toEqual([humanUuid]);
        });

        test('a member list that omits a service account removes it', async () => {
            const groupUuid = await createGroup();
            const humanUuid = await createHuman();
            const serviceAccountUuid = await createServiceAccount('CI token');
            await replaceMembers(groupUuid, [humanUuid, serviceAccountUuid]);

            const { after } = await replaceMembers(groupUuid, [humanUuid]);

            expect(after.memberUuids).toEqual([humanUuid]);
            expect(await getStoredMemberUuids(groupUuid)).toEqual([humanUuid]);
        });
    });

    const asCodeAccount = async () => {
        const userUuid = await createHuman();
        const [{ user_id: userId }] = await migrated
            .database(UserTableName)
            .where({ user_uuid: userUuid })
            .select('user_id');
        return fromSession({
            ...defaultSessionUser,
            organizationUuid,
            userUuid,
            userId,
            ability: new Ability<PossibleAbilities>([
                { action: 'manage', subject: 'all' },
            ]),
        });
    };
    const makeAccountModel = () =>
        new ServiceAccountModel({
            database: migrated.database,
            lightdashConfig: lightdashConfigMock,
        });

    describe('membership grants attributes only', () => {
        let spacePermissionModel: SpacePermissionModel;
        let projectId: number;
        let projectUuid: string;

        const createSpace = async () => {
            sequence += 1;
            const [space] = await migrated
                .database(SpaceTableName)
                .insert({
                    name: `Space ${sequence}`,
                    project_id: projectId,
                    slug: `space-${sequence}`,
                    parent_space_uuid: null,
                    path: `space_${sequence}`,
                    inherit_parent_permissions: false,
                    is_default_user_space: false,
                })
                .returning('space_uuid');
            return space.space_uuid as string;
        };

        const getSpaceAccess = async (spaceUuid: string, userUuid: string) => {
            const [direct, project, granted] = await Promise.all([
                spacePermissionModel.getDirectSpaceAccess([spaceUuid], {
                    userUuid,
                }),
                spacePermissionModel.getProjectSpaceAccess([spaceUuid], {
                    userUuid,
                }),
                spacePermissionModel.findGrantedSpaceUuids(
                    userUuid,
                    organizationUuid,
                ),
            ]);
            return {
                direct: (direct[spaceUuid] ?? []).map(({ from }) => from),
                project: (project[spaceUuid] ?? []).map(({ from }) => from),
                granted: granted.includes(spaceUuid),
            };
        };

        const createProject = async (day: number) => {
            const [project] = await migrated
                .database<DbProject>(ProjectTableName)
                .insert({
                    name: `Service account groups project ${day}`,
                    created_at: new Date(Date.UTC(2026, 0, day)),
                    organization_id: organizationId,
                    project_type: ProjectType.DEFAULT,
                    dbt_connection: null,
                    dbt_connection_type: null,
                    copied_from_project_uuid: null,
                    dbt_version: DefaultSupportedDbtVersion,
                    organization_warehouse_credentials_uuid: null,
                    created_by_user_uuid: null,
                })
                .returning(['project_id', 'project_uuid']);
            return project;
        };

        beforeAll(async () => {
            spacePermissionModel = new SpacePermissionModel(migrated.database);
            const project = await createProject(1);
            projectId = project.project_id;
            projectUuid = project.project_uuid;
        });

        test('round-trips direct service account space grants and preserves omitted grants', async () => {
            const account = await asCodeAccount();
            const spaceUuid = await createSpace();
            const userUuid = await createServiceAccount('Space bot');
            const { slug } = (
                await makeAccountModel().getAllForOrganization(organizationUuid)
            ).find((a) => a.userUuid === userUuid)!;
            await migrated.database(SpaceUserAccessTableName).insert({
                space_uuid: spaceUuid,
                user_uuid: userUuid,
                space_role: SpaceMemberRole.ADMIN,
            });
            const { database } = migrated;
            const project = { projectUuid, organizationUuid };
            const service = new CoderService({
                groupsModel,
                serviceAccountModel: makeAccountModel(),
                lightdashConfig: lightdashConfigMock,
                spaceModel: new SpaceModel({
                    database,
                    boltSearchService: { index: vi.fn() } as never,
                }),
                organizationMemberProfileModel:
                    new OrganizationMemberProfileModel({ database }),
                projectModel: {
                    getSummary: async () => project,
                    get: async () => project,
                    hasProjectMembership: async () => false,
                },
                userModel: {
                    findSessionUserAndOrgByUuid: async () =>
                        toSessionUser(account),
                },
                spacePermissionService: {
                    getAccessibleSpaceUuids: async () => [spaceUuid],
                    getRawDirectAccess:
                        spacePermissionModel.getRawDirectAccess.bind(
                            spacePermissionModel,
                        ),
                    can: async () => true,
                },
            } as never);
            const download = async () =>
                (await service.getSpaces(account, projectUuid)).spaces[0];
            const upload = (file: SpaceAsCode) =>
                service.upsertSpace(account, projectUuid, file);
            const file = await download();
            const grant = { slug, role: SpaceMemberRole.ADMIN };
            expect(file.access?.serviceAccounts).toEqual([grant]);
            await expect(upload(file)).resolves.toEqual({
                action: SpaceAsCodeAction.NO_CHANGES,
            });
            const access = {
                ...file.access!,
                serviceAccounts: undefined,
                users: [
                    {
                        email: `${account.user.userUuid}@example.com`,
                        role: SpaceMemberRole.ADMIN,
                    },
                ],
            };
            await expect(
                upload({
                    ...file,
                    spaceName: 'Ignored',
                    access: {
                        ...access,
                        serviceAccounts: [{ ...grant, slug: 'missing' }],
                    },
                }),
            ).rejects.toThrow('Unknown service account: missing');
            expect(await download()).toEqual(file);
            await upload({ ...file, access });
            expect((await download()).access).toEqual({
                ...access,
                serviceAccounts: [grant],
            });
            await upload({
                ...file,
                access: { ...access, serviceAccounts: [] },
            });
            expect((await download()).access).not.toHaveProperty(
                'serviceAccounts',
            );
            await upload(file);
            expect(await download()).toEqual(file);
            const viewer = { ...grant, role: SpaceMemberRole.VIEWER };
            await upload({
                ...file,
                access: { ...file.access!, serviceAccounts: [viewer] },
            });
            expect((await download()).access?.serviceAccounts).toEqual([
                viewer,
            ]);
            await database(SpaceUserAccessTableName).insert({
                space_uuid: spaceUuid,
                user_uuid: await createOtherInternalUser(),
                space_role: SpaceMemberRole.VIEWER,
            });
            const { spaces, skipped } = await service.getSpaces(
                account,
                projectUuid,
            );
            expect(spaces[0]).not.toHaveProperty('access');
            expect(skipped).toContainEqual({
                slug: file.slug,
                reason: 'Direct access contains a user without a portable organization identity',
            });
            const clear = {
                ...file,
                access: { ...file.access!, serviceAccounts: [] },
            };
            await upload(clear);
            expect(
                await database(SpaceUserAccessTableName).where(
                    'space_uuid',
                    spaceUuid,
                ),
            ).toEqual([]);
            expect(await upload(clear)).toEqual({
                action: SpaceAsCodeAction.NO_CHANGES,
            });
        });

        test('only human group members affect project ordering', async () => {
            const older = await createProject(2);
            const newer = await createProject(3);
            const groupUuid = await createGroup();
            const serviceAccountUuid = await createServiceAccount('CI token');
            await migrated.database(ProjectGroupAccessTableName).insert({
                project_uuid: newer.project_uuid,
                group_uuid: groupUuid,
                role: ProjectMemberRole.VIEWER,
            });
            const model = new ProjectModel({
                database: migrated.database,
                lightdashConfig: lightdashConfigMock,
                encryptionUtil: new EncryptionUtil({
                    lightdashConfig: lightdashConfigMock,
                }),
            });
            const firstProject = async () =>
                (await model.getAllByOrganizationUuid(organizationUuid)).find(
                    ({ projectUuid: uuid }) =>
                        uuid === older.project_uuid ||
                        uuid === newer.project_uuid,
                )?.projectUuid;

            await replaceMembers(groupUuid, [serviceAccountUuid]);
            expect(await firstProject()).toBe(older.project_uuid);
            await replaceMembers(groupUuid, [
                serviceAccountUuid,
                await createHuman(),
            ]);
            expect(await firstProject()).toBe(newer.project_uuid);
        });

        test('a space shared with the group stays closed to a service account member', async () => {
            const groupUuid = await createGroup();
            const humanUuid = await createHuman();
            const serviceAccountUuid = await createServiceAccount('CI token');
            await replaceMembers(groupUuid, [humanUuid, serviceAccountUuid]);
            const spaceUuid = await createSpace();
            await migrated.database(SpaceGroupAccessTableName).insert({
                group_uuid: groupUuid,
                space_uuid: spaceUuid,
                space_role: SpaceMemberRole.VIEWER,
            });
            await migrated.database(ProjectGroupAccessTableName).insert({
                project_uuid: projectUuid,
                group_uuid: groupUuid,
                role: ProjectMemberRole.EDITOR,
            });

            expect(await getSpaceAccess(spaceUuid, humanUuid)).toEqual({
                direct: ['group_access'],
                project: ['group_membership'],
                granted: true,
            });
            expect(await getSpaceAccess(spaceUuid, serviceAccountUuid)).toEqual(
                {
                    direct: [],
                    project: [],
                    granted: false,
                },
            );
        });

        test('a space shared directly with a service account stays open to it', async () => {
            const serviceAccountUuid = await createServiceAccount('CI token');
            const spaceUuid = await createSpace();
            await migrated.database(SpaceUserAccessTableName).insert({
                user_uuid: serviceAccountUuid,
                space_uuid: spaceUuid,
                space_role: SpaceMemberRole.VIEWER,
            });

            expect(await getSpaceAccess(spaceUuid, serviceAccountUuid)).toEqual(
                {
                    direct: ['user_access'],
                    project: [],
                    granted: true,
                },
            );
        });

        test('content shared with the group stays closed to a service account member', async () => {
            const groupUuid = await createGroup();
            const humanUuid = await createHuman();
            const serviceAccountUuid = await createServiceAccount('CI token');
            await replaceMembers(groupUuid, [humanUuid, serviceAccountUuid]);
            const spaceUuid = await createSpace();
            const [spaceId] = await migrated
                .database(SpaceTableName)
                .where('space_uuid', spaceUuid)
                .pluck('space_id');
            sequence += 1;
            const [dashboard] = await migrated
                .database(DashboardsTableName)
                .insert({
                    project_uuid: projectUuid,
                    name: `Dashboard ${sequence}`,
                    description: undefined,
                    space_id: spaceId,
                    slug: `dashboard-${sequence}`,
                })
                .returning('dashboard_uuid');
            const dashboardUuid: string = dashboard.dashboard_uuid;
            await migrated.database(ProjectGroupAccessTableName).insert({
                project_uuid: projectUuid,
                group_uuid: groupUuid,
                role: ProjectMemberRole.VIEWER,
            });
            await migrated.database(DashboardGroupAccessTableName).insert({
                dashboard_uuid: dashboardUuid,
                group_uuid: groupUuid,
                space_role: SpaceMemberRole.EDITOR,
                granted_by_user_uuid: null,
            });
            const dashboardAccessModel = new DashboardAccessModel(
                migrated.database,
            );
            const getAccess = (userUuid: string) =>
                dashboardAccessModel.getUserAccess([dashboardUuid], userUuid, {
                    organizationUuid,
                });

            expect(await getAccess(humanUuid)).toMatchObject({
                [dashboardUuid]: { groupRoles: [SpaceMemberRole.EDITOR] },
            });
            expect(await getAccess(serviceAccountUuid)).toEqual({});

            const store = new DirectAccessModel(migrated.database);
            const candidates = (userUuid: string) =>
                store.findCandidateResourceUuidsForUser(
                    DirectAccessResourceType.DASHBOARD,
                    userUuid,
                );
            expect(await candidates(humanUuid)).toEqual([dashboardUuid]);
            expect.soft(await candidates(serviceAccountUuid)).toEqual([]);

            // Pending-user checks skip the active flag. Neither half of a grant
            // (project membership or content role) can come from the group.
            const pendingAccess = () =>
                dashboardAccessModel.getUserAccess(
                    [dashboardUuid],
                    serviceAccountUuid,
                    {
                        organizationUuid,
                        includePendingUser: true,
                    },
                );
            await migrated.database(DashboardUserAccessTableName).insert({
                dashboard_uuid: dashboardUuid,
                user_uuid: serviceAccountUuid,
                space_role: SpaceMemberRole.VIEWER,
                granted_by_user_uuid: null,
            });
            expect.soft(await pendingAccess()).toEqual({});
            const [userId] = await migrated
                .database(UserTableName)
                .where('user_uuid', serviceAccountUuid)
                .pluck('user_id');
            await migrated.database(ProjectMembershipsTableName).insert({
                project_id: projectId,
                user_id: userId,
                role: ProjectMemberRole.VIEWER,
            });
            expect(await pendingAccess()).toMatchObject({
                [dashboardUuid]: {
                    userRole: SpaceMemberRole.VIEWER,
                    groupRoles: [],
                },
            });
        });

        test("a project role given to the group is not a service account member's role", async () => {
            const groupUuid = await createGroup();
            const humanUuid = await createHuman();
            const serviceAccountUuid = await createServiceAccount('CI token');
            await replaceMembers(groupUuid, [humanUuid, serviceAccountUuid]);
            await migrated.database(ProjectGroupAccessTableName).insert({
                project_uuid: projectUuid,
                group_uuid: groupUuid,
                role: ProjectMemberRole.EDITOR,
            });
            const projectModel = new ProjectModel({
                database: migrated.database,
                lightdashConfig: lightdashConfigMock,
                encryptionUtil: new EncryptionUtil({
                    lightdashConfig: lightdashConfigMock,
                }),
            });

            expect(
                await projectModel.getHighestSystemProjectRole(
                    projectUuid,
                    humanUuid,
                ),
            ).toBe(ProjectMemberRole.EDITOR);
            expect(
                await projectModel.getHighestSystemProjectRole(
                    projectUuid,
                    serviceAccountUuid,
                ),
            ).toBeNull();

            const userModel = new UserModel({
                database: migrated.database,
                lightdashConfig: lightdashConfigMock,
                featureFlagModel: new FeatureFlagModel({
                    database: migrated.database,
                    lightdashConfig: lightdashConfigMock,
                }),
            });
            const getAssignedRoles = async (userUuid: string) =>
                (
                    await userModel.getUserProjectRoleAssignments(
                        userUuid,
                        organizationUuid,
                    )
                ).map((assignment) => assignment.role);
            expect(await getAssignedRoles(humanUuid)).toEqual([
                ProjectMemberRole.EDITOR,
            ]);
            expect(await getAssignedRoles(serviceAccountUuid)).toEqual([]);
        });

        test('group lookups used for access checks skip a service account member', async () => {
            const groupUuid = await createGroup();
            const humanUuid = await createHuman();
            const serviceAccountUuid = await createServiceAccount('CI token');
            await replaceMembers(groupUuid, [humanUuid, serviceAccountUuid]);
            const findGroups = async (userUuid: string) => ({
                inGroups: await groupsModel.findUserInGroups({
                    userUuid,
                    organizationUuid,
                    groupUuids: [groupUuid],
                }),
                groups: (
                    await groupsModel.findUserGroups({
                        userUuid,
                        organizationUuid,
                    })
                ).map(({ uuid }) => uuid),
            });

            expect(await findGroups(humanUuid)).toEqual({
                inGroups: [{ groupUuid, userUuid: humanUuid }],
                groups: [groupUuid],
            });
            expect(await findGroups(serviceAccountUuid)).toEqual({
                inGroups: [],
                groups: [],
            });
        });
    });

    describe('groups as code', () => {
        test('round-trips service account slugs and replaces only an explicit list', async () => {
            const account = await asCodeAccount();
            const service = new GroupsService({
                groupsModel,
                serviceAccountModel: makeAccountModel(),
                analytics: { track: vi.fn() } as never,
                projectModel: {} as never,
                featureFlagService: {} as never,
            });
            const groupUuid = await createGroup();
            const { name } = await groupsModel.getGroup(groupUuid);
            const userUuid = await createServiceAccount('Group bot');
            await replaceMembers(groupUuid, [account.user.userUuid, userUuid]);
            const download = async () =>
                (await service.getGroupsAsCode(account, organizationUuid)).find(
                    (g) => g.name === name,
                )!;
            const file = await download();
            const { slug } = (
                await makeAccountModel().getAllForOrganization(organizationUuid)
            ).find((a) => a.userUuid === userUuid)!;
            expect(file.serviceAccounts).toEqual([slug]);
            const upload = (serviceAccounts?: string[]) =>
                service.upsertGroupAsCode(account, organizationUuid, {
                    ...file,
                    serviceAccounts,
                });
            await expect(upload([slug])).resolves.toEqual({
                action: PromotionAction.NO_CHANGES,
            });
            await expect(upload(['missing'])).rejects.toThrow(
                'Unknown service account: missing',
            );
            expect(await download()).toEqual(file);
            await upload([]);
            expect(await download()).not.toHaveProperty('serviceAccounts');
            await upload([slug]);
            expect(await download()).toEqual(file);
        });

        test('an upload keeps service account members', async () => {
            const groupUuid = await createGroup();
            const humanUuid = await createHuman();
            const serviceAccountUuid = await createServiceAccount('CI token');
            await replaceMembers(groupUuid, [humanUuid, serviceAccountUuid]);
            const { name } = await groupsModel.getGroup(groupUuid);
            const upload = (memberEmails: string[]) =>
                groupsModel.upsertGroupAsCode({
                    organizationUuid,
                    name,
                    memberEmails,
                    actorUserUuid: humanUuid,
                });

            expect(await upload([`${humanUuid}@example.com`])).toEqual({
                action: PromotionAction.NO_CHANGES,
                groupUuid,
            });
            expect(await upload([])).toEqual({
                action: PromotionAction.UPDATE,
                groupUuid,
            });
            expect(await getStoredMemberUuids(groupUuid)).toEqual([
                serviceAccountUuid,
            ]);
        });
    });

    describe('user attributes', () => {
        test('round-trips direct service accounts, humans and groups as code', async () => {
            const account = await asCodeAccount();
            const serviceAccountModel = makeAccountModel();
            const dependencies = {
                analytics: { track: vi.fn() } as never,
                groupsModel,
                userAttributesModel,
                serviceAccountModel,
                organizationMemberProfileModel:
                    new OrganizationMemberProfileModel({
                        database: migrated.database,
                    }),
            };
            const service = new UserAttributesService(dependencies);
            const human = { userUuid: await createHuman(), values: ['eu'] };
            const { userUuid } = await serviceAccountModel.save(
                undefined,
                {
                    organizationUuid,
                    description: 'CI Deploy',
                    expiresAt: null,
                    scopes: [ServiceAccountScope.ORG_READ],
                },
                'ci-deploy-test',
            );
            const groupUuid = await createGroup();
            const { uuid } = await userAttributesModel.create(
                organizationUuid,
                {
                    name: 'market',
                    users: [human, { userUuid, values: ['us', 'ca'] }],
                    groups: [{ groupUuid, values: ['uk'] }],
                },
            );
            const download = async () =>
                (
                    await service.getUserAttributesAsCode(
                        account,
                        organizationUuid,
                    )
                ).find((attribute) => attribute.name === 'market')!;
            const upload = (file: UserAttributeAsCode) =>
                service.upsertUserAttributeAsCode(
                    account,
                    organizationUuid,
                    file,
                );

            const market = await download();
            expect(market.users).toEqual([
                {
                    email: `${human.userUuid}@example.com`,
                    values: human.values,
                },
            ]);
            expect(market.groups).toEqual([
                { name: `Group ${sequence}`, values: ['uk'] },
            ]);
            expect(market).toHaveProperty('serviceAccounts', [
                { slug: 'ci-deploy', values: ['ca', 'us'] },
            ]);
            await expect(upload(market)).resolves.toEqual({
                action: PromotionAction.NO_CHANGES,
            });

            const [other] = await migrated
                .database('organizations')
                .insert({ organization_name: 'Other attribute organization' })
                .returning('organization_uuid');
            await serviceAccountModel.save(
                undefined,
                {
                    organizationUuid: other.organization_uuid,
                    description: 'Missing',
                    expiresAt: null,
                    scopes: [ServiceAccountScope.ORG_READ],
                },
                'foreign-deploy-test',
            );
            const invalid = {
                ...market,
                users: [],
                serviceAccounts: [{ slug: 'missing', values: ['ca'] }],
            };
            await expect(upload(invalid)).rejects.toThrow(
                'Unknown service account: missing',
            );
            const duplicate = { slug: 'ci-deploy', values: ['ca'] };
            await expect(
                upload({
                    ...market,
                    users: [],
                    serviceAccounts: [duplicate, duplicate],
                }),
            ).rejects.toThrow('Duplicate service account slug: ci-deploy');
            expect(await download()).toEqual(market);

            const changed = {
                ...market,
                serviceAccounts: [{ slug: 'ci-deploy', values: ['ca'] }],
            };
            await expect(upload(changed)).resolves.toEqual({
                action: PromotionAction.UPDATE,
            });
            expect((await userAttributesModel.get(uuid)).users).toContainEqual(
                expect.objectContaining({ userUuid, values: ['ca'] }),
            );

            const omitted = {
                version: market.version,
                name: market.name,
                description: market.description,
                attributeDefaults: market.attributeDefaults,
                users: market.users,
                groups: market.groups,
            };
            await expect(upload(omitted)).resolves.toEqual({
                action: PromotionAction.NO_CHANGES,
            });
            // Another writer changes the service account after the upload reads the attribute.
            const stale = await userAttributesModel.find({ organizationUuid });
            await userAttributesModel.update(organizationUuid, uuid, {
                name: 'market',
                users: [human, { userUuid, values: ['concurrent'] }],
                groups: [{ groupUuid, values: ['uk'] }],
            });
            vi.spyOn(userAttributesModel, 'find').mockResolvedValueOnce(stale);
            await expect(
                upload({ ...omitted, users: [], groups: [] }),
            ).resolves.toEqual({ action: PromotionAction.UPDATE });
            expect((await download()).serviceAccounts).toEqual([
                { slug: 'ci-deploy', values: ['concurrent'] },
            ]);
            const cleared = { ...omitted, serviceAccounts: [] };
            await expect(upload(cleared)).resolves.toEqual({
                action: PromotionAction.UPDATE,
            });
            await expect(upload(cleared)).resolves.toEqual({
                action: PromotionAction.NO_CHANGES,
            });
            expect((await userAttributesModel.get(uuid)).users).toEqual([
                expect.objectContaining(human),
            ]);
            expect(await download()).toEqual(omitted);
            await expect(upload(omitted)).resolves.toEqual({
                action: PromotionAction.NO_CHANGES,
            });

            const internal = await createOtherInternalUser();
            await userAttributesModel.update(organizationUuid, uuid, {
                name: 'market',
                users: [human, { userUuid: internal, values: ['us'] }],
                groups: [{ groupUuid, values: ['uk'] }],
            });
            expect(await download()).toEqual(omitted);
            await expect(upload(omitted)).resolves.toEqual({
                action: PromotionAction.NO_CHANGES,
            });
            await expect(upload(cleared)).resolves.toEqual({
                action: PromotionAction.UPDATE,
            });
            expect((await userAttributesModel.get(uuid)).users).toEqual([
                expect.objectContaining(human),
            ]);
        });

        test('a group value resolves for a service account member only', async () => {
            const groupUuid = await createGroup();
            const memberUuid = await createServiceAccount('Member token');
            const outsiderUuid = await createServiceAccount('Outsider token');
            const [attribute] = await migrated
                .database(UserAttributesTable)
                .insert({
                    name: 'region',
                    organization_id: organizationId,
                    attribute_default: null,
                    attribute_defaults: null,
                })
                .returning('user_attribute_uuid');
            await migrated.database(GroupUserAttributesTable).insert({
                group_uuid: groupUuid,
                user_attribute_uuid: attribute.user_attribute_uuid,
                value: 'emea',
                values: ['emea'],
            });
            const getRegion = async (userUuid: string) =>
                (
                    await userAttributesModel.getAttributeValuesForOrgMember({
                        organizationUuid,
                        userUuid,
                    })
                ).region;

            await replaceMembers(groupUuid, [memberUuid]);

            expect(await getRegion(memberUuid)).toEqual(['emea']);
            expect(await getRegion(outsiderUuid)).toEqual([]);
        });
    });
});
