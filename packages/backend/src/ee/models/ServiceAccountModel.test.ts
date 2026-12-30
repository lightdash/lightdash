import { ServiceAccountScope } from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { getTracker, MockClient, Tracker } from 'knex-mock-client';
import { type LightdashConfig } from '../../config/parseConfig';
import { deprecatedHash, hashWithSecret } from '../../utils/hash';
import { ServiceAccountModel } from './ServiceAccountModel';

vi.mock('../../utils/hash', () => ({
    hash: vi.fn(async (s: string) => `bcrypt:env:${s}`),
    hashWithSecret: vi.fn(
        async (s: string, secret: string) => `bcrypt:${secret}:${s}`,
    ),
    deprecatedHash: vi.fn((s: string) => `sha256:${s}`),
}));

const lightdashConfig = {
    lightdashSecrets: {
        active: 'new secret',
        fallbacks: ['old secret', 'older secret'],
        all: ['new secret', 'old secret', 'older secret'],
    },
} as unknown as Pick<LightdashConfig, 'lightdashSecrets'>;

const serviceAccountRow = (tokenHash: string, uuid: string = 'sa-uuid') => ({
    service_account_uuid: uuid,
    token_hash: tokenHash,
    organization_uuid: 'org-uuid',
    created_at: new Date('2024-01-01'),
    description: 'test account',
    expires_at: null,
    created_by_user_uuid: null,
    rotated_at: null,
    rotated_by_user_uuid: null,
    last_used_at: null,
    scopes: [],
    service_account_user_uuid: 'sa-user-uuid',
    role_uuid: null,
    creator_user_uuid: null,
    creator_first_name: null,
    creator_last_name: null,
});

describe('ServiceAccountModel token lookup', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new ServiceAccountModel({
        database: database as unknown as Knex,
        lightdashConfig,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
        vi.clearAllMocks();
    });

    test('space sharing discovers only linked non-SCIM accounts in the requested organization', async () => {
        const candidates = [
            { userUuid: 'sa-user-uuid', description: 'Automation' },
        ];
        tracker.on.select('service_accounts').responseOnce(candidates);

        await expect(
            model.getSpaceShareCandidates('org-uuid'),
        ).resolves.toEqual(candidates);

        const [query] = tracker.history.select;
        expect(query.sql).toContain('"organization_uuid" = $1');
        expect(query.sql).toContain('"service_account_user_uuid" is not null');
        expect(query.sql).toContain('NOT (scopes @> $2)');
        expect(query.bindings).toEqual(['org-uuid', ['scim:manage']]);
        expect(query.sql).not.toContain('is_active');
        expect(query.sql).not.toContain('token_hash');
    });

    test('space sharing validates backing user UUIDs rather than token UUIDs', async () => {
        tracker.on.select('service_accounts').responseOnce([]);

        await expect(
            model.getSpaceShareCandidates('org-uuid', ['missing-user-uuid']),
        ).resolves.toEqual([]);

        const [query] = tracker.history.select;
        expect(query.sql).toContain('"service_account_user_uuid" in ($3)');
        expect(query.bindings).toEqual([
            'org-uuid',
            ['scim:manage'],
            'missing-user-uuid',
        ]);
    });

    test('an active-hash match performs one bcrypt hash and one query', async () => {
        tracker.on
            .select('service_accounts')
            .responseOnce([serviceAccountRow('bcrypt:new secret:token')]);

        const match = await model.findByToken('token');

        expect(match?.uuid).toEqual('sa-uuid');
        expect(hashWithSecret).toHaveBeenCalledTimes(1);
        expect(hashWithSecret).toHaveBeenCalledWith('token', 'new secret');
        expect(tracker.history.select).toHaveLength(1);
    });

    test('the first query groups the active and legacy hashes', async () => {
        tracker.on
            .select('service_accounts')
            .responseOnce([serviceAccountRow('bcrypt:new secret:token')]);

        await model.findByToken('token');

        expect(tracker.history.select[0].bindings).toEqual(
            expect.arrayContaining(['bcrypt:new secret:token', 'sha256:token']),
        );
    });

    test('a legacy sha256 match performs one bcrypt hash', async () => {
        tracker.on
            .select('service_accounts')
            .responseOnce([serviceAccountRow('sha256:token')]);
        tracker.on.update('service_accounts').responseOnce(1);

        const match = await model.findByToken('token');

        expect(hashWithSecret).toHaveBeenCalledTimes(1);
        expect(deprecatedHash).toHaveBeenCalledWith('token');
        expect(match?.uuid).toEqual('sa-uuid');
    });

    test('fallback hashes are derived only after a miss and matched in one grouped query', async () => {
        tracker.on.select('service_accounts').responseOnce([]);
        tracker.on
            .select('service_accounts')
            .responseOnce([serviceAccountRow('bcrypt:old secret:token')]);
        tracker.on.update('service_accounts').responseOnce(1);

        const match = await model.findByToken('token');

        expect(vi.mocked(hashWithSecret).mock.calls).toEqual([
            ['token', 'new secret'],
            ['token', 'old secret'],
            ['token', 'older secret'],
        ]);
        expect(tracker.history.select).toHaveLength(2);
        expect(tracker.history.select[1].bindings).toEqual(
            expect.arrayContaining([
                'bcrypt:old secret:token',
                'bcrypt:older secret:token',
            ]),
        );
        expect(match?.uuid).toEqual('sa-uuid');
    });

    test('the earliest configured fallback wins when several rows match', async () => {
        tracker.on.select('service_accounts').responseOnce([]);
        tracker.on
            .select('service_accounts')
            .responseOnce([
                serviceAccountRow('bcrypt:older secret:token', 'older-sa-uuid'),
                serviceAccountRow('bcrypt:old secret:token', 'old-sa-uuid'),
            ]);
        tracker.on.update('service_accounts').responseOnce(1);

        const match = await model.findByToken('token');

        expect(match?.uuid).toEqual('old-sa-uuid');
    });

    test('a full miss uses a single grouped fallback query and returns undefined', async () => {
        tracker.on.select('service_accounts').response([]);

        const match = await model.findByToken('token');

        expect(match).toBeUndefined();
        expect(vi.mocked(hashWithSecret).mock.calls).toEqual([
            ['token', 'new secret'],
            ['token', 'old secret'],
            ['token', 'older secret'],
        ]);
        expect(tracker.history.select).toHaveLength(2);
    });

    describe('re-key on use', () => {
        test('an active-hash match does not rewrite the hash', async () => {
            tracker.on
                .select('service_accounts')
                .responseOnce([serviceAccountRow('bcrypt:new secret:token')]);

            await model.findByToken('token');

            expect(tracker.history.update).toHaveLength(0);
        });

        test('a fallback match is re-keyed with a compare-and-swap on the old hash', async () => {
            tracker.on.select('service_accounts').responseOnce([]);
            tracker.on
                .select('service_accounts')
                .responseOnce([serviceAccountRow('bcrypt:old secret:token')]);
            tracker.on.update('service_accounts').responseOnce(1);

            const match = await model.findByToken('token');

            expect(match?.uuid).toEqual('sa-uuid');
            expect(tracker.history.update).toHaveLength(1);
            const [update] = tracker.history.update;
            expect(update.sql).toContain('"service_account_uuid" = $2');
            expect(update.sql).toContain('"token_hash" = $3');
            expect(update.bindings).toEqual([
                'bcrypt:new secret:token',
                'sa-uuid',
                'bcrypt:old secret:token',
            ]);
        });

        test('a legacy sha256 match is re-keyed to the active hash', async () => {
            tracker.on
                .select('service_accounts')
                .responseOnce([serviceAccountRow('sha256:token')]);
            tracker.on.update('service_accounts').responseOnce(1);

            await model.findByToken('token');

            expect(tracker.history.update[0].bindings).toEqual([
                'bcrypt:new secret:token',
                'sa-uuid',
                'sha256:token',
            ]);
        });

        test('a failed re-key still authenticates', async () => {
            tracker.on.select('service_accounts').responseOnce([]);
            tracker.on
                .select('service_accounts')
                .responseOnce([serviceAccountRow('bcrypt:old secret:token')]);
            tracker.on
                .update('service_accounts')
                .simulateErrorOnce('duplicate key value');

            await expect(model.findByToken('token')).resolves.toMatchObject({
                uuid: 'sa-uuid',
            });
        });

        test('a compare-and-swap miss still authenticates', async () => {
            tracker.on.select('service_accounts').responseOnce([]);
            tracker.on
                .select('service_accounts')
                .responseOnce([serviceAccountRow('bcrypt:old secret:token')]);
            tracker.on.update('service_accounts').responseOnce(0);

            await expect(model.findByToken('token')).resolves.toMatchObject({
                uuid: 'sa-uuid',
            });
        });

        test('a row re-keyed by a concurrent request between the two queries still matches', async () => {
            tracker.on.select('service_accounts').responseOnce([]);
            tracker.on
                .select('service_accounts')
                .responseOnce([serviceAccountRow('bcrypt:new secret:token')]);

            const match = await model.findByToken('token');

            expect(match?.uuid).toEqual('sa-uuid');
            expect(tracker.history.select[1].bindings).toEqual(
                expect.arrayContaining(['bcrypt:new secret:token']),
            );
            expect(tracker.history.update).toHaveLength(0);
        });
    });
});

describe('ServiceAccountModel save', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new ServiceAccountModel({
        database: database as unknown as Knex,
        lightdashConfig,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
        vi.clearAllMocks();
    });

    const save = async (description: string) => {
        tracker.on
            .insert('users')
            .responseOnce([{ user_id: 7, user_uuid: 'sa-user-uuid' }]);
        tracker.on
            .select('organizations')
            .responseOnce([{ organization_id: 3 }]);
        tracker.on.insert('organization_memberships').responseOnce([]);
        tracker.on.select('pg_advisory_xact_lock').responseOnce({});
        tracker.on.select('service_accounts').responseOnce([]);
        tracker.on
            .insert('service_accounts')
            .responseOnce([serviceAccountRow('bcrypt:env:token')]);

        await model.save(
            undefined,
            {
                organizationUuid: 'org-uuid',
                description,
                expiresAt: null,
                scopes: [ServiceAccountScope.ORG_READ],
            },
            'token',
        );
    };

    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    test.each([
        [uuid, 'service-account'],
        [`deploy ${uuid} bot`, `deploy-${uuid}-bot`],
    ])(
        'uses the fallback only for a whole UUID: %s',
        async (description, slug) => {
            await save(description);
            const insert = tracker.history.insert.find((query) =>
                query.sql.startsWith('insert into "service_accounts"'),
            );
            expect(insert?.bindings).toContain(slug);
        },
    );

    test('creates the service-account user row as inactive and internal', async () => {
        await save('test account');
        const userInsert = tracker.history.insert.find((query) =>
            query.sql.startsWith('insert into "users"'),
        );
        expect(userInsert).toBeDefined();
        const columns = userInsert!.sql
            .slice(
                userInsert!.sql.indexOf('(') + 1,
                userInsert!.sql.indexOf(')'),
            )
            .split(',')
            .map((column) => column.trim().replace(/"/g, ''));
        expect(userInsert!.bindings[columns.indexOf('is_active')]).toBe(false);
        expect(userInsert!.bindings[columns.indexOf('is_internal')]).toBe(true);
    });
});
