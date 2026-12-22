import { RequestMethod } from '@lightdash/common';
import { randomUUID } from 'crypto';
import { Knex } from 'knex';
import { DeprecatedRouteUsageTableName } from '../../database/entities/deprecatedRouteUsage';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../testing/migratedDatabase';
import { DeprecatedRouteUsageModel } from './DeprecatedRouteUsageModel';
import { type DeprecatedRouteUsageIncrement } from './deprecatedRouteUsageRecorder';

describe('DeprecatedRouteUsageModel (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let database: Knex;
    let model: DeprecatedRouteUsageModel;
    let organizationUuid: string;

    const createOrganization = async () => {
        const [organization] = await database('organizations')
            .insert({ organization_name: `deprecated usage ${randomUUID()}` })
            .returning(['organization_uuid']);
        return organization.organization_uuid as string;
    };

    const increment = (
        overrides: Partial<DeprecatedRouteUsageIncrement> = {},
    ): DeprecatedRouteUsageIncrement => ({
        organizationUuid,
        usageDate: '2026-12-11',
        usageKey: 'key-a',
        method: 'POST',
        routePattern: '/api/v1/projects/:projectUuid/sqlQuery',
        projectUuid: null,
        authType: 'pat',
        userUuid: null,
        personalAccessTokenUuid: null,
        serviceAccountUuid: null,
        oauthClientId: null,
        requestMethod: RequestMethod.UNKNOWN,
        credentialLabel: 'ci export',
        clientVersion: null,
        userAgent: 'python-requests/2.31',
        deprecatedOn: new Date('2025-02-17T00:00:00Z'),
        removeOn: new Date('2025-05-17T00:00:00Z'),
        replacementHint: 'Use the v2 endpoint instead.',
        callCount: 1,
        firstSeenAt: new Date('2026-12-11T10:00:00Z'),
        lastSeenAt: new Date('2026-12-11T10:00:00Z'),
        ...overrides,
    });

    const rows = () =>
        database(DeprecatedRouteUsageTableName)
            .where('organization_uuid', organizationUuid)
            .orderBy(['usage_date', 'usage_key']);

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 8 });
        database = migrated.database;
        model = new DeprecatedRouteUsageModel({ database });
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    beforeEach(async () => {
        await database(DeprecatedRouteUsageTableName).delete();
        organizationUuid = await createOrganization();
    });

    it('creates one row per caller and day', async () => {
        await model.addUsage([
            increment({ callCount: 4 }),
            increment({ usageKey: 'key-b', callCount: 2 }),
            increment({ usageDate: '2026-12-12', callCount: 1 }),
        ]);

        expect(
            (await rows()).map((row) => [row.usage_key, row.call_count]),
        ).toEqual([
            ['key-a', '4'],
            ['key-b', '2'],
            ['key-a', '1'],
        ]);
    });

    it('adds to the row a caller already has for the day', async () => {
        await model.addUsage([
            increment({
                callCount: 4,
                firstSeenAt: new Date('2026-12-11T10:00:00Z'),
                lastSeenAt: new Date('2026-12-11T10:30:00Z'),
            }),
        ]);
        await model.addUsage([
            increment({
                callCount: 3,
                firstSeenAt: new Date('2026-12-11T09:00:00Z'),
                lastSeenAt: new Date('2026-12-11T11:00:00Z'),
                credentialLabel: 'renamed token',
                clientVersion: '0.3405.2',
                userAgent: null,
                removeOn: new Date('2025-06-17T00:00:00Z'),
            }),
        ]);

        const [row, ...others] = await rows();
        expect(others).toEqual([]);
        expect(row).toMatchObject({
            call_count: '7',
            first_seen_at: new Date('2026-12-11T09:00:00Z'),
            last_seen_at: new Date('2026-12-11T11:00:00Z'),
            credential_label: 'renamed token',
            client_version: '0.3405.2',
            // A flush without a user agent keeps the one already stored.
            user_agent: 'python-requests/2.31',
        });
        expect(row.remove_on.toISOString().slice(0, 10)).toBe('2025-06-17');
    });

    it('keeps organizations apart when their callers share a key', async () => {
        const otherOrganizationUuid = await createOrganization();
        await model.addUsage([
            increment({ callCount: 5 }),
            increment({
                organizationUuid: otherOrganizationUuid,
                callCount: 9,
            }),
        ]);

        expect((await rows()).map((row) => row.call_count)).toEqual(['5']);
    });

    it('sums concurrent flushes that give the same callers in a different order', async () => {
        const keys = Array.from({ length: 200 }, (_, index) => `key-${index}`);
        const batch = (order: string[]) =>
            order.map((usageKey) => increment({ usageKey, callCount: 1 }));

        await Promise.all(
            Array.from({ length: 6 }, (_, index) =>
                model.addUsage(
                    batch(index % 2 === 0 ? keys : [...keys].reverse()),
                ),
            ),
        );

        const stored = await rows();
        expect(stored).toHaveLength(keys.length);
        expect(new Set(stored.map((row) => row.call_count))).toEqual(
            new Set(['6']),
        );
    });

    it('writes more increments than fit in one statement', async () => {
        await model.addUsage(
            Array.from({ length: 1201 }, (_, index) =>
                increment({ usageKey: `key-${index}` }),
            ),
        );

        expect(await rows()).toHaveLength(1201);
    });

    it('stores nothing when a later statement of the same flush fails', async () => {
        const increments = Array.from({ length: 500 }, (_, index) =>
            increment({ usageKey: `key-${String(index).padStart(4, '0')}` }),
        );
        // Sorts last, so it lands in the second statement.
        const invalid = increment({ usageDate: 'not-a-date' });

        await expect(
            model.addUsage([...increments, invalid]),
        ).rejects.toThrow();
        expect(await rows()).toHaveLength(0);

        await model.addUsage(increments);
        expect(await rows()).toHaveLength(500);
    });

    it('deletes only the days before the retention window', async () => {
        await model.addUsage([
            increment({ usageDate: '2026-11-05', usageKey: 'too-old' }),
            increment({ usageDate: '2026-11-06', usageKey: 'boundary' }),
            increment({ usageDate: '2026-12-11', usageKey: 'recent' }),
        ]);

        const deleted = await model.deleteOlderThan(
            35,
            new Date('2026-12-11T02:25:00Z'),
        );

        expect(deleted).toBe(1);
        expect((await rows()).map((row) => row.usage_key)).toEqual([
            'boundary',
            'recent',
        ]);
    });

    it('goes away with its organization', async () => {
        await model.addUsage([increment()]);

        await database('organizations')
            .where('organization_uuid', organizationUuid)
            .delete();

        expect(await rows()).toEqual([]);
    });
});
