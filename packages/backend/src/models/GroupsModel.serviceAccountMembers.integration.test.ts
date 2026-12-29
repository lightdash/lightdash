import {
    DefaultSupportedDbtVersion,
    DirectAccessResourceType,
    OrganizationMemberRole,
    ParameterError,
    ProjectMemberRole,
    ProjectType,
    PromotionAction,
    SpaceMemberRole,
} from '@lightdash/common';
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
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { DashboardAccessModel } from './DashboardAccessModel';
import { DirectAccessModel } from './DirectAccessModel';
import { FeatureFlagModel } from './FeatureFlagModel/FeatureFlagModel';
import { GroupsModel } from './GroupsModel';
import { ProjectModel } from './ProjectModel/ProjectModel';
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
