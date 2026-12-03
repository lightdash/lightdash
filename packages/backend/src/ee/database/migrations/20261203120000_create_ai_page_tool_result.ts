import { Knex } from 'knex';

const TableName = 'ai_page_tool_result';

export const classification = {
    kind: 'safe',
    reason: 'Creates one new empty table that the previous release never reads or writes.',
};

export async function up(knex: Knex): Promise<void> {
    await knex.raw(`SET LOCAL lock_timeout = '60s'`);
    // What the browser reported for a page tool call, held only until the
    // agent run waiting on that call picks it up
    await knex.schema.createTable(TableName, (table) => {
        table.text('tool_call_id').primary();
        table.jsonb('result').notNullable();
        table
            .timestamp('created_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now())
            .index();
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw(`SET LOCAL lock_timeout = '60s'`);
    await knex.schema.dropTableIfExists(TableName);
}
