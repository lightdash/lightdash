import { Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Adds a nullable column with its index to project_model_documents and widens the change set kind check; existing rows stay valid',
} as const;

const DOCUMENTS = 'project_model_documents';
const CHANGE_SETS = 'project_model_change_sets';
const KIND_CHECK = 'project_model_change_sets_kind_check';
const KINDS = ['draft', 'undo'];
const LIVE_SOURCE_KINDS = ['edit', 'as_code', 'reset', 'backfill'];

const replaceKindCheck = async (knex: Knex, kinds: string[]) => {
    const allowed = kinds.map((kind) => `'${kind}'`).join(', ');
    await knex.raw(`ALTER TABLE ?? DROP CONSTRAINT IF EXISTS ??`, [
        CHANGE_SETS,
        KIND_CHECK,
    ]);
    await knex.raw(
        `ALTER TABLE ?? ADD CONSTRAINT ?? CHECK (kind IN (${allowed})) NOT VALID`,
        [CHANGE_SETS, KIND_CHECK],
    );
    await knex.raw(`ALTER TABLE ?? VALIDATE CONSTRAINT ??`, [
        CHANGE_SETS,
        KIND_CHECK,
    ]);
};

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(DOCUMENTS, (table) => {
        table
            .uuid('external_connection_uuid')
            .nullable()
            .references('external_connection_uuid')
            .inTable('external_connections')
            .onDelete('CASCADE')
            .index();
    });
    await replaceKindCheck(knex, [...KINDS, ...LIVE_SOURCE_KINDS]);
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    // Live models and their history would be lost or turn into warehouse models, so refuse rather than delete them
    const [liveChangeSets, liveDocuments] = await Promise.all([
        knex(CHANGE_SETS).whereIn('kind', LIVE_SOURCE_KINDS).first(),
        knex(DOCUMENTS).whereNotNull('external_connection_uuid').first(),
    ]);
    if (liveChangeSets || liveDocuments) {
        throw new Error(
            'Live source models are stored as model documents; move them back to their live sources before rolling back',
        );
    }
    await replaceKindCheck(knex, KINDS);
    await knex.schema.alterTable(DOCUMENTS, (table) => {
        table.dropColumn('external_connection_uuid');
    });
}
