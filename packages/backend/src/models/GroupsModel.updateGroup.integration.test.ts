import { OrganizationMemberRole } from '@lightdash/common';
import { EmailTableName } from '../database/entities/emails';
import { GroupTableName } from '../database/entities/groups';
import { OrganizationMembershipsTableName } from '../database/entities/organizationMemberships';
import { UserTableName } from '../database/entities/users';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { GroupsModel } from './GroupsModel';

describe('GroupsModel concurrent group updates (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let model: GroupsModel;
    let organizationId: number;

    const createOrgUser = async (index: number) => {
        const [user] = await migrated
            .database(UserTableName)
            .insert({
                first_name: 'User',
                last_name: `${index}`,
                is_marketing_opted_in: false,
                is_tracking_anonymized: false,
                is_setup_complete: true,
                is_active: true,
            })
            .returning(['user_id', 'user_uuid']);
        await migrated.database(EmailTableName).insert({
            user_id: user.user_id,
            email: `user-${index}-${user.user_uuid}@example.com`,
            is_primary: true,
        });
        await migrated.database(OrganizationMembershipsTableName).insert({
            organization_id: organizationId,
            user_id: user.user_id,
            role: OrganizationMemberRole.MEMBER,
        });
        return user.user_uuid as string;
    };

    const createGroup = async (name: string) => {
        const [group] = await migrated
            .database(GroupTableName)
            .insert({
                name,
                organization_id: organizationId,
                created_by_user_uuid: null,
                updated_by_user_uuid: null,
            })
            .returning('group_uuid');
        return group.group_uuid as string;
    };

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, {
            min: 0,
            max: 10,
        });
        model = new GroupsModel({ database: migrated.database });
        const [organization] = await migrated
            .database('organizations')
            .insert({ organization_name: 'Groups org' })
            .returning('organization_id');
        organizationId = organization.organization_id;
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test('parallel single-member adds keep every member', async () => {
        const groupUuid = await createGroup('Parallel adds');
        const userUuids = await Promise.all(
            Array.from({ length: 20 }, (_, index) => createOrgUser(index)),
        );

        const seenMemberCounts: number[] = [];

        const results = await Promise.all(
            userUuids.map((userUuid) =>
                model.updateGroup({
                    updatedByUserUuid: null,
                    allowServiceAccounts: true,
                    groupUuid,
                    buildUpdate: (current) => {
                        seenMemberCounts.push(current.memberUuids.length);
                        return {
                            members: [...current.memberUuids, userUuid].map(
                                (uuid) => ({ userUuid: uuid }),
                            ),
                        };
                    },
                }),
            ),
        );

        const group = await model.getGroupWithMembers(groupUuid);
        expect([...group.memberUuids].sort()).toEqual([...userUuids].sort());
        // Each update sees the previous one's result, so updates never overlap
        expect(seenMemberCounts).toEqual(userUuids.map((_, index) => index));
        results.forEach(({ before, after }, index) => {
            expect(
                after.memberUuids.filter(
                    (uuid) => !before.memberUuids.includes(uuid),
                ),
            ).toEqual([userUuids[index]]);
        });
    });

    test('parallel single-member removes remove only their member', async () => {
        const groupUuid = await createGroup('Parallel removes');
        const userUuids = await Promise.all(
            Array.from({ length: 20 }, (_, index) =>
                createOrgUser(100 + index),
            ),
        );
        await model.updateGroup({
            updatedByUserUuid: null,
            allowServiceAccounts: true,
            groupUuid,
            buildUpdate: () => ({
                members: userUuids.map((userUuid) => ({ userUuid })),
            }),
        });
        const [kept, ...removed] = userUuids;

        await Promise.all(
            removed.map((userUuid) =>
                model.updateGroup({
                    updatedByUserUuid: null,
                    allowServiceAccounts: true,
                    groupUuid,
                    buildUpdate: (current) => ({
                        members: current.memberUuids
                            .filter((uuid) => uuid !== userUuid)
                            .map((uuid) => ({ userUuid: uuid })),
                    }),
                }),
            ),
        );

        const group = await model.getGroupWithMembers(groupUuid);
        expect(group.memberUuids).toEqual([kept]);
    });
});
