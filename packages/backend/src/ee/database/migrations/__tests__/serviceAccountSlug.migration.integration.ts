import { ServiceAccountScope } from '@lightdash/common';
import { randomUUID } from 'node:crypto';
import { lightdashConfigMock } from '../../../../config/lightdashConfig.mock';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../../testing/migratedDatabase';
import { ServiceAccountModel } from '../../../models/ServiceAccountModel';
import { down, up } from '../20261222102631_add_slug_to_service_accounts';

vi.mock('../../../../config/lightdashConfig', async () => ({
    lightdashConfig: (await import('../../../../config/lightdashConfig.mock'))
        .lightdashConfigMock,
}));

describe('service account slugs', () => {
    let migrated: MigratedDatabase;
    let model: ServiceAccountModel;
    let org: string;
    let other: string;

    beforeAll(async () => {
        migrated = await createMigratedDatabase();
        model = new ServiceAccountModel({
            database: migrated.database,
            lightdashConfig: lightdashConfigMock,
        });
        [org, other] = await migrated
            .database('organizations')
            .insert([
                { organization_name: 'First' },
                { organization_name: 'Second' },
            ])
            .returning('organization_uuid')
            .then((rows) => rows.map((row) => row.organization_uuid));
    });

    afterAll(async () => migrated.destroy());

    const save = (
        description: string,
        organizationUuid = org,
        scope = ServiceAccountScope.ORG_READ,
    ) =>
        model.save(
            undefined,
            { description, organizationUuid, expiresAt: null, scopes: [scope] },
            randomUUID(),
        );

    test('creation and backfill both slugify the Kelvin sign as k', async () => {
        const { uuid, slug } = await save('\u212A');
        await migrated.database.transaction(down);
        await migrated.database.transaction(up);
        const backfilled = await model.getTokenbyUuid(uuid);
        expect(backfilled?.slug).toBe('k');
        expect(slug).toBe(backfilled?.slug);
    });

    test('backfills each organization in creation order and preserves rows on rollback', async () => {
        const db = migrated.database;
        const uuid = randomUUID();
        const accounts = [
            await save('CI deploy'),
            await save('CI deploy'),
            await save('CI deploy'),
            await save(' '),
            await save('!!!', org, ServiceAccountScope.SCIM_MANAGE),
            await save('CI deploy', other),
            await save(uuid),
            await save(`deploy ${uuid} bot`),
        ];
        const ids = accounts.map((account) => account.uuid);
        const rows = () =>
            db('service_accounts').whereIn('service_account_uuid', ids);
        await db.transaction(down);
        expect(await db.schema.hasColumn('service_accounts', 'slug')).toBe(
            false,
        );
        expect(await rows()).toHaveLength(accounts.length);
        await db.transaction(up);
        const backfilled = await rows();
        expect(
            ids.map(
                (id) =>
                    backfilled.find((row) => row.service_account_uuid === id)
                        ?.slug,
            ),
        ).toEqual([
            'ci-deploy',
            'ci-deploy-1',
            'ci-deploy-2',
            'service-account',
            'service-account-1',
            'ci-deploy',
            'service-account-2',
            `deploy-${uuid}-bot`,
        ]);
        const old = await save('Old writer');
        await db('service_accounts')
            .where('service_account_uuid', old.uuid)
            .delete();
        const legacy = {
            service_account_user_uuid: old.userUuid,
            organization_uuid: org,
            description: 'Old writer',
            created_by_user_uuid: null,
            expires_at: null,
            scopes: ['org:read'],
            token_hash: randomUUID(),
        };
        await expect(
            db('service_accounts').insert({ ...legacy, slug: 'ci-deploy' }),
        ).rejects.toMatchObject({ code: '23505' });
        const [created] = await db('service_accounts')
            .insert(legacy)
            .returning('slug');
        expect(created.slug).toMatch(/^service-account--[0-9]+$/);
        await db.transaction(down);
        expect(await rows()).toHaveLength(accounts.length);
        expect(await db.schema.hasColumn('service_accounts', 'slug')).toBe(
            false,
        );
        await db.transaction(up);
    });

    test('creation and backfill keep collision suffixes within 200 characters', async () => {
        const description = 'a'.repeat(220);
        const first = await save(description);
        const second = await save(description);
        const expected = ['a'.repeat(200), `${'a'.repeat(198)}-1`];
        expect([first.slug, second.slug]).toEqual(expected);

        await migrated.database.transaction(down);
        await migrated.database.transaction(up);
        expect([
            (await model.getTokenbyUuid(first.uuid))?.slug,
            (await model.getTokenbyUuid(second.uuid))?.slug,
        ]).toEqual(expected);
    });

    test('concurrent creates get distinct slugs that survive rename and rotation', async () => {
        const accounts = await Promise.all([
            save('Daily Job'),
            save('Daily Job'),
        ]);
        expect(accounts.map((account) => account.slug).sort()).toEqual([
            'daily-job',
            'daily-job-1',
        ]);
        const [{ uuid: serviceAccountUuid, slug, userUuid }] = accounts;
        expect(
            (
                await model.update({
                    serviceAccountUuid,
                    data: { description: 'New name' },
                })
            ).slug,
        ).toBe(slug);
        expect(
            (
                await model.rotate({
                    serviceAccountUuid,
                    rotatedByUserUuid: userUuid,
                    expiresAt: new Date(),
                })
            ).slug,
        ).toBe(slug);
        expect((await save('!!!', other)).slug).toBe('service-account');
    });
});
