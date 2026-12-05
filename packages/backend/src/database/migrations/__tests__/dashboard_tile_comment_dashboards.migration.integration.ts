import { randomUUID } from 'node:crypto';
import { defaultSessionUser } from '../../../auth/account/account.mock';
import { CommentModel } from '../../../models/CommentModel/CommentModel';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../testing/migratedDatabase';
import { up as backfillDashboards } from '../20261204150100_backfill_dashboard_uuid_on_dashboard_tile_comments';

let migrated: MigratedDatabase;
beforeAll(async () => {
    migrated = await createMigratedDatabase();
});
afterAll(async () => {
    await migrated?.destroy();
});

const insert = async (
    table: string,
    values: Record<string, string | number>,
): Promise<Record<string, number>> => {
    const columns = Object.keys(values);
    const { rows } = await migrated.database.raw(
        `INSERT INTO ${table} (${columns.join(', ')})
         VALUES (${columns.map(() => '?').join(', ')}) RETURNING *`,
        Object.values(values),
    );
    return rows[0];
};

describe('comments on dashboards that share a tile uuid', () => {
    const tileUuid = randomUUID();
    const projectUuid = randomUUID();
    const original = randomUUID();
    const duplicate = randomUUID();
    const earlyCommenter = randomUUID();
    const lateCommenter = randomUUID();
    const notifyingCommenter = randomUUID();

    const createDashboard = async (
        dashboardUuid: string,
        spaceId: number,
        createdAt: string,
    ) => {
        const dashboard = await insert('dashboards', {
            dashboard_uuid: dashboardUuid,
            name: 'Shares a tile',
            slug: dashboardUuid,
            space_id: spaceId,
            project_uuid: projectUuid,
            created_at: createdAt,
        });
        const version = await insert('dashboard_versions', {
            dashboard_id: dashboard.dashboard_id,
        });
        await insert('dashboard_tiles', {
            dashboard_version_id: version.dashboard_version_id,
            dashboard_tile_uuid: tileUuid,
            type: 'markdown',
            x_offset: 0,
            y_offset: 0,
            width: 1,
            height: 1,
        });
    };

    const comment = (dashboardUuid: string, userUuid: string) =>
        new CommentModel({ database: migrated.database }).createComment(
            dashboardUuid,
            tileUuid,
            'Hello',
            '<p>Hello</p>',
            null,
            { ...defaultSessionUser, userUuid },
            [],
        );

    const commentersOf = (dashboardUuid: string) =>
        new CommentModel({
            database: migrated.database,
        }).findUsersThatCommentedInDashboardTile(dashboardUuid, tileUuid);

    beforeAll(async () => {
        const organization = await insert('organizations', {
            organization_name: 'Test',
        });
        const project = await insert('projects', {
            project_uuid: projectUuid,
            name: 'Test',
            slug: 'test',
            organization_id: organization.organization_id,
            created_at: '2026-01-01',
        });
        const space = await insert('spaces', {
            name: 'Test',
            slug: 'test',
            path: 'test',
            project_id: project.project_id,
        });
        await createDashboard(original, space.space_id, '2026-02-01');
        await createDashboard(duplicate, space.space_id, '2026-03-01');
        await Promise.all(
            [earlyCommenter, lateCommenter, notifyingCommenter].map(
                (userUuid) =>
                    insert('users', {
                        user_uuid: userUuid,
                        first_name: 'Ada',
                        last_name: 'Lovelace',
                    }),
            ),
        );
    });

    beforeEach(() => migrated.database('dashboard_tile_comments').delete());

    it('only count as comments on the dashboard they were made on', async () => {
        await comment(original, earlyCommenter);
        await comment(duplicate, lateCommenter);

        expect(await commentersOf(original)).toEqual([earlyCommenter]);
        expect(await commentersOf(duplicate)).toEqual([lateCommenter]);
    });

    it('are backfilled only when there is one dashboard they can be from', async () => {
        const writtenBeforeTheColumn = async (
            userUuid: string,
            createdAt: string,
        ) => {
            const { commentId } = await comment(original, userUuid);
            await migrated.database.raw(
                `UPDATE dashboard_tile_comments
                 SET dashboard_uuid = NULL, created_at = ? WHERE comment_id = ?`,
                [createdAt, commentId],
            );
            return commentId;
        };
        await writtenBeforeTheColumn(earlyCommenter, '2026-02-15');
        await writtenBeforeTheColumn(lateCommenter, '2026-03-15');
        await insert('notifications', {
            user_uuid: earlyCommenter,
            resource_type: 'dashboard_comments',
            resource_uuid: await writtenBeforeTheColumn(
                notifyingCommenter,
                '2026-03-15',
            ),
            metadata: JSON.stringify({ dashboard_uuid: original }),
        });

        await migrated.database.transaction(backfillDashboards);

        expect((await commentersOf(original)).sort()).toEqual(
            [earlyCommenter, notifyingCommenter].sort(),
        );
        expect(await commentersOf(duplicate)).toEqual([]);
    });
});
