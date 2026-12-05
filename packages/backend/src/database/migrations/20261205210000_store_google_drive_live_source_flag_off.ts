import { type Knex } from 'knex';

// The Google Drive live source stays hidden until an organization is
// switched on: a missing flag row would turn it on everywhere.
const FLAG_ID = 'live-source-google_drive';

export async function up(knex: Knex): Promise<void> {
    await knex('feature_flags')
        .insert({ flag_id: FLAG_ID, default_enabled: false })
        .onConflict('flag_id')
        .ignore();
}

export async function down(knex: Knex): Promise<void> {
    await knex('feature_flags').where('flag_id', FLAG_ID).delete();
}
