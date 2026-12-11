import { Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Deletes membership and grant rows of users whose service account was already deleted and pauses their scheduled deliveries; no schema change and no live principal loses access',
} as const;

const USER_ID_TABLES = ['organization_memberships', 'project_memberships'];
const USER_UUID_TABLES = [
    'space_user_access',
    'dashboard_user_access',
    'saved_chart_user_access',
    'saved_sql_user_access',
    'app_user_access',
    'document_user_access',
    'ai_agent_user_access',
];

const SCHEDULER_DISABLED_REASON =
    'The service account that owned this delivery was deleted.';

// Service accounts are the only creator of internal users.
const DELETED_SERVICE_ACCOUNT_USERS = `
    SELECT users.user_id, users.user_uuid
    FROM users
    WHERE users.is_internal = true
    AND NOT EXISTS (
        SELECT 1 FROM service_accounts
        WHERE service_accounts.service_account_user_uuid = users.user_uuid
    )
`;

export async function up(knex: Knex): Promise<void> {
    const { rows } = await knex.raw<{
        rows: { user_id: number; user_uuid: string }[];
    }>(DELETED_SERVICE_ACCOUNT_USERS);
    if (rows.length === 0) {
        return;
    }
    const userIds = rows.map((row) => row.user_id);
    const userUuids = rows.map((row) => row.user_uuid);
    await knex('scheduler')
        .whereIn('created_by', userUuids)
        .andWhere('enabled', true)
        .update({
            enabled: false,
            automatically_disabled_reason: SCHEDULER_DISABLED_REASON,
            updated_at: new Date(),
        });
    const deleteRows =
        (column: string, values: (string | number)[]) =>
        async (previous: Promise<void>, table: string) => {
            await previous;
            await knex(table).whereIn(column, values).delete();
        };
    await USER_ID_TABLES.reduce(
        deleteRows('user_id', userIds),
        Promise.resolve(),
    );
    await USER_UUID_TABLES.reduce(
        deleteRows('user_uuid', userUuids),
        Promise.resolve(),
    );
    console.log(
        `Revoked access of ${rows.length} deleted service accounts and paused their deliveries`,
    );
}

export async function down(): Promise<void> {
    throw new Error('irreversible: the removed grants are not recorded');
}
