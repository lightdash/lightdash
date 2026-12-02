import { Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Adds one nullable text column with no default and a check that only constrains non-null values; existing rows are not rewritten and the previous release ignores the column',
} as const;

const PROJECTS_TABLE = 'projects';
const NAME_COLUMN = 'warehouse_connection_name';
const NAME_CHECK = 'projects_warehouse_connection_name_check';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(PROJECTS_TABLE, (table) => {
        table.text(NAME_COLUMN).nullable();
        table.check(
            `${NAME_COLUMN} IS NULL OR (char_length(${NAME_COLUMN}) BETWEEN 1 AND 100 AND ${NAME_COLUMN} !~ '^\\s' AND ${NAME_COLUMN} !~ '\\s$')`,
            undefined,
            NAME_CHECK,
        );
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(PROJECTS_TABLE, (table) => {
        table.dropChecks([NAME_CHECK]);
        table.dropColumn(NAME_COLUMN);
    });
}
