import { Knex } from 'knex';

const settingsTable = 'ai_organization_settings';
const projectsTable = 'ai_organization_data_app_analysis_projects';
const modeColumn = 'data_app_analysis_project_access_mode';

export const classification = {
    kind: 'safe',
    reason: 'Adds a defaulted access mode and an empty project allow-list; existing organizations keep AI analysis in all projects.',
};

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(settingsTable, (table) => {
        table.text(modeColumn).notNullable().defaultTo('all');
        table.check(
            `${modeColumn} IN ('all', 'selected')`,
            [],
            'ai_org_settings_analysis_project_access_mode_check',
        );
    });
    await knex.schema.createTable(projectsTable, (table) => {
        table
            .uuid('organization_uuid')
            .notNullable()
            .references('organization_uuid')
            .inTable('organizations')
            .onDelete('CASCADE');
        table
            .uuid('project_uuid')
            .notNullable()
            .references('project_uuid')
            .inTable('projects')
            .onDelete('CASCADE');
        table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
        table.primary(['organization_uuid', 'project_uuid']);
        table.index('project_uuid');
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.dropTable(projectsTable);
    await knex.schema.alterTable(settingsTable, (table) => {
        table.dropColumn(modeColumn);
    });
}
