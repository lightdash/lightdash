import {
    DefaultSupportedDbtVersion,
    OrganizationMemberRole,
    ProjectMemberRole,
    ProjectType,
    SpaceMemberRole,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { GroupMembershipTableName } from '../database/entities/groupMemberships';
import { GroupTableName } from '../database/entities/groups';
import { OrganizationMembershipsTableName } from '../database/entities/organizationMemberships';
import { OrganizationTableName } from '../database/entities/organizations';
import { ProjectGroupAccessTableName } from '../database/entities/projectGroupAccess';
import { ProjectMembershipsTableName } from '../database/entities/projectMemberships';
import { ProjectTableName } from '../database/entities/projects';
import {
    SpaceGroupAccessTableName,
    SpaceTableName,
    SpaceUserAccessTableName,
} from '../database/entities/spaces';
import { UserTableName } from '../database/entities/users';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { SpacePermissionModel } from './SpacePermissionModel';

vi.mock('../config/lightdashConfig', async () => ({
    lightdashConfig: (await import('../config/lightdashConfig.mock'))
        .lightdashConfigMock,
}));

type Member = { user_id: number; user_uuid: string };

const byUserAndSpace = <T extends { userUuid: string; spaceUuid: string }>(
    rows: T[],
) =>
    [...rows].sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b)),
    );

/** What a caller would keep from the unfiltered rows for one user. */
const onlyUser = <T extends { userUuid: string; spaceUuid: string }>(
    access: Record<string, T[]>,
    userUuid: string,
) =>
    byUserAndSpace(
        Object.values(access)
            .flat()
            .filter((row) => row.userUuid === userUuid),
    );

const allRows = <T extends { userUuid: string; spaceUuid: string }>(
    access: Record<string, T[]>,
) => byUserAndSpace(Object.values(access).flat());

describe('SpacePermissionModel single-user filter (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let database: Knex;
    let model: SpacePermissionModel;
    let members: Member[];
    let outsider: Member;
    let spaceUuids: string[];

    const createUsers = async (count: number): Promise<Member[]> =>
        database(UserTableName)
            .insert(
                Array.from({ length: count }, (_, index) => ({
                    first_name: 'Space',
                    last_name: `Member ${index}`,
                    is_marketing_opted_in: false,
                    is_tracking_anonymized: false,
                    is_setup_complete: true,
                    is_active: true,
                })),
            )
            .returning(['user_id', 'user_uuid']);

    const createOrganization = async (name: string) => {
        const [organization] = await database(OrganizationTableName)
            .insert({ organization_name: name })
            .returning(['organization_id', 'organization_uuid']);
        return organization;
    };

    const createProject = async (organizationId: number, name: string) => {
        const [project] = await database(ProjectTableName)
            .insert({
                name,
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

    const createSpace = async (
        projectId: number,
        name: string,
        projectMemberAccessRole: SpaceMemberRole | null,
    ): Promise<string> => {
        const slug = `${name}-${randomUUID()}`;
        const [space] = await database(SpaceTableName)
            .insert({
                name,
                project_id: projectId,
                slug,
                parent_space_uuid: null,
                path: slug.replaceAll('-', '_'),
                inherit_parent_permissions: false,
                is_default_user_space: false,
            })
            .returning('space_uuid');
        if (projectMemberAccessRole !== null) {
            await database(SpaceTableName)
                .where('space_uuid', space.space_uuid)
                .update({
                    project_member_access_role: projectMemberAccessRole,
                });
        }
        return space.space_uuid;
    };

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 4 });
        database = migrated.database;
        model = new SpacePermissionModel(database);

        const organization = await createOrganization('Space access org');
        const otherOrganization = await createOrganization('Other org');
        members = await createUsers(6);
        [outsider] = await createUsers(1);

        const organizationRoles = [
            OrganizationMemberRole.ADMIN,
            OrganizationMemberRole.EDITOR,
            OrganizationMemberRole.VIEWER,
            OrganizationMemberRole.MEMBER,
            OrganizationMemberRole.MEMBER,
            OrganizationMemberRole.MEMBER,
        ];
        await database(OrganizationMembershipsTableName).insert(
            members.map(({ user_id }, index) => ({
                organization_id: organization.organization_id,
                user_id,
                role: organizationRoles[index],
            })),
        );
        await database(OrganizationMembershipsTableName).insert({
            organization_id: otherOrganization.organization_id,
            user_id: outsider.user_id,
            role: OrganizationMemberRole.ADMIN,
        });

        const project = await createProject(
            organization.organization_id,
            'Space access project',
        );
        const otherProject = await createProject(
            otherOrganization.organization_id,
            'Other project',
        );

        // Direct project members: 3 and 4. Group members: 4 and 5.
        await database(ProjectMembershipsTableName).insert(
            [members[3], members[4]].map(({ user_id }) => ({
                project_id: project.project_id,
                user_id,
                role: ProjectMemberRole.EDITOR,
            })),
        );
        const [group] = await database(GroupTableName)
            .insert({
                organization_id: organization.organization_id,
                name: 'Space access group',
                created_by_user_uuid: null,
                updated_by_user_uuid: null,
            })
            .returning('group_uuid');
        await database(GroupMembershipTableName).insert(
            [members[4], members[5]].map(({ user_id }) => ({
                organization_id: organization.organization_id,
                group_uuid: group.group_uuid,
                user_id,
            })),
        );
        await database(ProjectGroupAccessTableName).insert({
            project_uuid: project.project_uuid,
            group_uuid: group.group_uuid,
            role: ProjectMemberRole.VIEWER,
        });

        const privateSpace = await createSpace(
            project.project_id,
            'private',
            null,
        );
        const sharedSpace = await createSpace(
            project.project_id,
            'shared',
            SpaceMemberRole.VIEWER,
        );
        const otherSpace = await createSpace(
            otherProject.project_id,
            'other',
            SpaceMemberRole.EDITOR,
        );
        spaceUuids = [privateSpace, sharedSpace, otherSpace];

        await database(SpaceUserAccessTableName).insert([
            {
                user_uuid: members[2].user_uuid,
                space_uuid: privateSpace,
                space_role: SpaceMemberRole.EDITOR,
            },
            {
                user_uuid: members[5].user_uuid,
                space_uuid: privateSpace,
                space_role: SpaceMemberRole.VIEWER,
            },
        ]);
        await database(SpaceGroupAccessTableName).insert({
            group_uuid: group.group_uuid,
            space_uuid: privateSpace,
            space_role: SpaceMemberRole.ADMIN,
        });
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test('the fixture gives every access source rows to filter', async () => {
        const [direct, project, organization] = await Promise.all([
            model.getDirectSpaceAccess(spaceUuids),
            model.getProjectSpaceAccess(spaceUuids),
            model.getOrganizationSpaceAccess(spaceUuids),
        ]);

        // 2 direct users + 2 group members on the private space, then on the
        // shared space 2 project members and 3 organization members above
        // `member`, and the outsider on the other organization's space.
        expect(allRows(direct)).toHaveLength(10);
        // 2 project members + 2 group members, on both spaces of the project.
        expect(allRows(project)).toHaveLength(8);
        // 6 organization members on 2 spaces + the outsider on 1.
        expect(allRows(organization)).toHaveLength(13);
    });

    test('filtering by one user returns exactly that user’s unfiltered rows', async () => {
        const [direct, project, organization] = await Promise.all([
            model.getDirectSpaceAccess(spaceUuids),
            model.getProjectSpaceAccess(spaceUuids),
            model.getOrganizationSpaceAccess(spaceUuids),
        ]);

        await [...members, outsider].reduce(async (previous, { user_uuid }) => {
            await previous;
            const filter = { userUuid: user_uuid };
            const [filteredDirect, filteredProject, filteredOrganization] =
                await Promise.all([
                    model.getDirectSpaceAccess(spaceUuids, filter),
                    model.getProjectSpaceAccess(spaceUuids, filter),
                    model.getOrganizationSpaceAccess(spaceUuids, filter),
                ]);

            expect(allRows(filteredDirect)).toEqual(
                onlyUser(direct, user_uuid),
            );
            expect(allRows(filteredProject)).toEqual(
                onlyUser(project, user_uuid),
            );
            expect(allRows(filteredOrganization)).toEqual(
                onlyUser(organization, user_uuid),
            );
        }, Promise.resolve());
    });

    test('an unknown user gets no rows', async () => {
        const filter = { userUuid: randomUUID() };

        await expect(
            model.getDirectSpaceAccess(spaceUuids, filter),
        ).resolves.toEqual({});
        await expect(
            model.getProjectSpaceAccess(spaceUuids, filter),
        ).resolves.toEqual({});
        await expect(
            model.getOrganizationSpaceAccess(spaceUuids, filter),
        ).resolves.toEqual({});
    });
});
