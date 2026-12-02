import {
    ContentType,
    DefaultSupportedDbtVersion,
    ProjectType,
} from '@lightdash/common';
import { randomUUID } from 'node:crypto';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { UserFavoritesModel } from './UserFavoritesModel';

describe('UserFavoritesModel favorites order (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let model: UserFavoritesModel;
    let organizationId: number;

    const createUser = async () => {
        const [user] = await migrated
            .database('users')
            .insert({
                first_name: 'Jane',
                last_name: 'Doe',
                is_marketing_opted_in: false,
                is_tracking_anonymized: false,
                is_setup_complete: true,
                is_active: true,
            })
            .returning('user_uuid');
        return user.user_uuid as string;
    };

    const createProject = async () => {
        const [project] = await migrated
            .database('projects')
            .insert({
                name: 'Favorites project',
                organization_id: organizationId,
                project_type: ProjectType.DEFAULT,
                dbt_connection: null,
                dbt_connection_type: null,
                copied_from_project_uuid: null,
                dbt_version: DefaultSupportedDbtVersion,
                organization_warehouse_credentials_uuid: null,
                created_by_user_uuid: null,
            })
            .returning('project_uuid');
        return project.project_uuid as string;
    };

    const addDashboards = async (
        userUuid: string,
        projectUuid: string,
        count: number,
    ) => {
        const contentUuids = Array.from({ length: count }, () => randomUUID());
        await contentUuids.reduce(
            (previous, contentUuid) =>
                previous.then(() =>
                    model.addFavorite(
                        userUuid,
                        projectUuid,
                        ContentType.DASHBOARD,
                        contentUuid,
                    ),
                ),
            Promise.resolve(),
        );
        return contentUuids;
    };

    const getSortOrders = async (userUuid: string, projectUuid: string) =>
        new Map(
            (await model.getFavoriteUuids(userUuid, projectUuid)).map(
                ({ contentUuid, sortOrder }) => [contentUuid, sortOrder],
            ),
        );

    beforeAll(async () => {
        migrated = await createMigratedDatabase();
        model = new UserFavoritesModel({ database: migrated.database });
        const [organization] = await migrated
            .database('organizations')
            .insert({ organization_name: 'Test org' })
            .returning('organization_id');
        organizationId = organization.organization_id;
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test('favorites stay unarranged until the user orders them', async () => {
        const userUuid = await createUser();
        const projectUuid = await createProject();
        const [first, second] = await addDashboards(userUuid, projectUuid, 2);

        const sortOrders = await getSortOrders(userUuid, projectUuid);

        expect(sortOrders.get(first)).toBeNull();
        expect(sortOrders.get(second)).toBeNull();
    });

    test('favorites take the order the user gives them', async () => {
        const userUuid = await createUser();
        const projectUuid = await createProject();
        const [first, second, third] = await addDashboards(
            userUuid,
            projectUuid,
            3,
        );

        await model.setFavoritesOrder(userUuid, projectUuid, [
            third,
            first,
            second,
        ]);

        const sortOrders = await getSortOrders(userUuid, projectUuid);
        expect(sortOrders.get(third)).toBeLessThan(sortOrders.get(first)!);
        expect(sortOrders.get(first)).toBeLessThan(sortOrders.get(second)!);
    });

    test('a favorite added after ordering goes last', async () => {
        const userUuid = await createUser();
        const projectUuid = await createProject();
        const [first, second] = await addDashboards(userUuid, projectUuid, 2);
        await model.setFavoritesOrder(userUuid, projectUuid, [second, first]);

        const [added] = await addDashboards(userUuid, projectUuid, 1);

        const sortOrders = await getSortOrders(userUuid, projectUuid);
        expect(sortOrders.get(added)).toBeGreaterThan(sortOrders.get(first)!);
    });

    test('a favorite left out of the order goes back to unarranged', async () => {
        const userUuid = await createUser();
        const projectUuid = await createProject();
        const [first, second] = await addDashboards(userUuid, projectUuid, 2);
        await model.setFavoritesOrder(userUuid, projectUuid, [first, second]);

        await model.setFavoritesOrder(userUuid, projectUuid, [second]);

        const sortOrders = await getSortOrders(userUuid, projectUuid);
        expect(sortOrders.get(second)).not.toBeNull();
        expect(sortOrders.get(first)).toBeNull();
    });

    test("ordering leaves another user's and another project's favorites alone", async () => {
        const userUuid = await createUser();
        const otherUserUuid = await createUser();
        const projectUuid = await createProject();
        const otherProjectUuid = await createProject();
        const [first, second] = await addDashboards(userUuid, projectUuid, 2);
        const [otherUsers] = await addDashboards(otherUserUuid, projectUuid, 1);
        const [otherProjects] = await addDashboards(
            userUuid,
            otherProjectUuid,
            1,
        );

        await model.setFavoritesOrder(userUuid, projectUuid, [
            second,
            first,
            otherUsers,
            otherProjects,
        ]);

        expect(
            (await getSortOrders(otherUserUuid, projectUuid)).get(otherUsers),
        ).toBeNull();
        expect(
            (await getSortOrders(userUuid, otherProjectUuid)).get(
                otherProjects,
            ),
        ).toBeNull();
    });
});
