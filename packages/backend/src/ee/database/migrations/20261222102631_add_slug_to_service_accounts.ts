import { Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Existing writers can omit slug because the database supplies a unique sequence value.',
};

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    if (await knex.schema.hasColumn('service_accounts', 'slug')) return;

    await knex.schema.alterTable('service_accounts', (table) => {
        table.text('slug').nullable();
    });

    const accounts = await knex('service_accounts')
        .select('service_account_uuid', 'organization_uuid', 'description')
        .orderBy('organization_uuid')
        .orderBy('created_at')
        .orderBy('service_account_uuid');

    const byOrg = new Map<string, Set<string>>();
    for (const account of accounts) {
        const used = byOrg.get(account.organization_uuid) ?? new Set<string>();
        byOrg.set(account.organization_uuid, used);
        const generated = account.description
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        const base =
            !generated ||
            /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(generated)
                ? 'service-account'
                : generated;
        let slug = base.slice(0, 200).replace(/-+$/, '');
        for (let i = 1; used.has(slug); i += 1) {
            const suffix = `-${i}`;
            slug =
                base.slice(0, 200 - suffix.length).replace(/-+$/, '') + suffix;
        }
        used.add(slug);
        // eslint-disable-next-line no-await-in-loop
        await knex<{ service_account_uuid: string; slug: string }>(
            'service_accounts',
        )
            .where('service_account_uuid', account.service_account_uuid)
            .update({ slug });
    }

    await knex.raw('CREATE SEQUENCE IF NOT EXISTS service_accounts_slug_seq');
    await knex.schema.alterTable('service_accounts', (table) => {
        // Double hyphens keep old writers outside the generated slug namespace.
        table
            .text('slug')
            .notNullable()
            .defaultTo(
                knex.raw(
                    "'service-account--' || nextval('service_accounts_slug_seq')",
                ),
            )
            .alter();
        table.unique(['organization_uuid', 'slug']);
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    if (await knex.schema.hasColumn('service_accounts', 'slug')) {
        await knex.schema.alterTable('service_accounts', (table) => {
            table.dropColumn('slug');
        });
    }
    await knex.raw('DROP SEQUENCE IF EXISTS service_accounts_slug_seq');
}
