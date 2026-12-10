import { Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Adds a column with a default on a small table; existing rows were all promote requests and the previous release ignores the column',
} as const;

const REQUESTS_TABLE = 'content_review_requests';
const COLUMN = 'request_type';
const CHECK_CONSTRAINT = 'content_review_requests_request_type_check';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(REQUESTS_TABLE, (table) => {
        table.string(COLUMN).notNullable().defaultTo('promote');
    });
    await knex.raw(`
        ALTER TABLE ${REQUESTS_TABLE}
        ADD CONSTRAINT ${CHECK_CONSTRAINT}
        CHECK (${COLUMN} IN ('promote', 'verify_in_place', 'verify_and_move'))
    `);
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.raw(
        `ALTER TABLE ${REQUESTS_TABLE} DROP CONSTRAINT IF EXISTS ${CHECK_CONSTRAINT}`,
    );
    await knex.schema.alterTable(REQUESTS_TABLE, (table) => {
        table.dropColumn(COLUMN);
    });
}
