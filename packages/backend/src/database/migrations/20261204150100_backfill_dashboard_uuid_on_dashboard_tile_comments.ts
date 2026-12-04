import { type Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Fills a new nullable column that the previous release never reads or writes',
};

// Dashboards can share tile uuids, so a comment only gets a dashboard when it
// cannot have been made on another one.
export async function up(knex: Knex): Promise<void> {
    await knex.raw('SET LOCAL statement_timeout = 0');
    await knex.raw(`
        WITH tile_dashboards AS (
            SELECT DISTINCT
                tiles.dashboard_tile_uuid,
                versions.dashboard_id
            FROM dashboard_tiles AS tiles
            JOIN dashboard_versions AS versions
                ON versions.dashboard_version_id = tiles.dashboard_version_id
            WHERE tiles.dashboard_tile_uuid IN (
                SELECT dashboard_tile_uuid FROM dashboard_tile_comments
            )
        ),
        known AS (
            SELECT
                comments.comment_id,
                MIN(dashboards.dashboard_uuid::text)::uuid AS dashboard_uuid
            FROM dashboard_tile_comments AS comments
            JOIN tile_dashboards
                ON tile_dashboards.dashboard_tile_uuid = comments.dashboard_tile_uuid
            JOIN dashboards
                ON dashboards.dashboard_id = tile_dashboards.dashboard_id
                AND dashboards.created_at <= comments.created_at
            -- A preview project copies dashboards with their creation date
            JOIN projects
                ON projects.project_uuid = dashboards.project_uuid
                AND projects.created_at <= comments.created_at
            WHERE comments.dashboard_uuid IS NULL
            -- Bell rows written for the comment name its dashboard
            AND NOT EXISTS (
                SELECT 1
                FROM notifications
                WHERE notifications.resource_type = 'dashboard_comments'
                    AND notifications.resource_uuid = comments.comment_id::text
                    AND notifications.metadata->>'dashboard_uuid' <> dashboards.dashboard_uuid::text
            )
            GROUP BY comments.comment_id
            HAVING COUNT(*) = 1
        )
        UPDATE dashboard_tile_comments
        SET dashboard_uuid = known.dashboard_uuid
        FROM known
        WHERE dashboard_tile_comments.comment_id = known.comment_id
    `);
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw('UPDATE dashboard_tile_comments SET dashboard_uuid = NULL');
}
