import { ServiceAccountScope } from '@lightdash/common';
import { type LightdashConfig } from '../config/parseConfig';
import { ServiceAccountModel } from '../ee/models/ServiceAccountModel';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { deprecatedHash, hashWithSecret } from './hash';

vi.mock('../config/lightdashConfig', async () => {
    const { lightdashConfigMock: config } =
        await import('../config/lightdashConfig.mock');
    return { lightdashConfig: config };
});

let migrated: MigratedDatabase;
beforeAll(async () => {
    migrated = await createMigratedDatabase();
});
afterAll(async () => {
    await migrated?.destroy();
});

const keyring = (active: string, ...fallbacks: string[]) =>
    ({
        lightdashSecrets: { active, fallbacks, all: [active, ...fallbacks] },
    }) as unknown as Pick<LightdashConfig, 'lightdashSecrets'>;

const modelFor = (config: Pick<LightdashConfig, 'lightdashSecrets'>) =>
    new ServiceAccountModel({
        database: migrated.database,
        lightdashConfig: config,
    });

const insertServiceAccount = async (tokenHash: string): Promise<string> => {
    const { database } = migrated;
    const [org] = await database('organizations')
        .insert({ organization_name: 'Token re-key' })
        .returning('organization_uuid');
    const [user] = await database('users')
        .insert({ first_name: 'Service', last_name: 'Account' } as never)
        .returning('user_uuid');
    const [row] = await database('service_accounts')
        .insert({
            organization_uuid: org.organization_uuid,
            description: 'rekey',
            token_hash: tokenHash,
            scopes: [ServiceAccountScope.ORG_ADMIN],
            service_account_user_uuid: user.user_uuid,
            expires_at: null,
            created_by_user_uuid: null,
        })
        .returning('service_account_uuid');
    return row.service_account_uuid;
};

const storedHash = async (uuid: string): Promise<string | undefined> =>
    (
        await migrated
            .database('service_accounts')
            .where('service_account_uuid', uuid)
            .first('token_hash')
    )?.token_hash;

test('a fallback-hashed token re-keys on use and keeps working once the fallback is removed', async () => {
    const token = 'ldsvc_fallback_token';
    const uuid = await insertServiceAccount(
        await hashWithSecret(token, 'old secret'),
    );

    await expect(
        modelFor(keyring('new secret', 'old secret')).findByToken(token),
    ).resolves.toMatchObject({ uuid });
    expect(await storedHash(uuid)).toEqual(
        await hashWithSecret(token, 'new secret'),
    );
    await expect(
        modelFor(keyring('new secret')).findByToken(token),
    ).resolves.toMatchObject({ uuid });
});

test('a legacy sha256 token re-keys to the active hash', async () => {
    const token = 'ldsvc_legacy_token';
    const uuid = await insertServiceAccount(deprecatedHash(token));

    await modelFor(keyring('new secret')).findByToken(token);

    expect(await storedHash(uuid)).toEqual(
        await hashWithSecret(token, 'new secret'),
    );
});

test('concurrent requests with the same fallback token all authenticate', async () => {
    const token = 'ldsvc_concurrent_token';
    const uuid = await insertServiceAccount(
        await hashWithSecret(token, 'old secret'),
    );
    const model = modelFor(keyring('new secret', 'old secret'));

    const results = await Promise.all(
        Array.from({ length: 8 }, () => model.findByToken(token)),
    );

    expect(results.map((result) => result?.uuid)).toEqual(Array(8).fill(uuid));
    expect(await storedHash(uuid)).toEqual(
        await hashWithSecret(token, 'new secret'),
    );
});

test('a token never used during the window stops verifying once the fallback is removed', async () => {
    const token = 'ldsvc_unused_token';
    await insertServiceAccount(await hashWithSecret(token, 'old secret'));

    await expect(
        modelFor(keyring('new secret')).findByToken(token),
    ).resolves.toBeUndefined();
});
