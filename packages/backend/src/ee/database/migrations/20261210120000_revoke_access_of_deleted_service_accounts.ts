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
    'ai_agent_user_access',
];

const SCHEDULER_DISABLED_REASON =
    'The service account that created this scheduled delivery was deleted.';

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
    await Promise.all([
        ...USER_ID_TABLES.map((table) =>
            knex(table).whereIn('user_id', userIds).delete(),
        ),
        ...USER_UUID_TABLES.map((table) =>
            knex(table).whereIn('user_uuid', userUuids).delete(),
        ),
    ]);
}

export async function down(): Promise<void> {
    throw new Error('irreversible: the removed grants are not recorded');
}
