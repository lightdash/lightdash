import {
    ApiConnectorType,
    FeatureFlags,
    getLiveSourceFeatureFlag,
} from '@lightdash/common';
import { Knex } from 'knex';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { LightdashConfig } from '../../config/parseConfig';
import {
    DbFeatureFlag,
    DbFeatureFlagOverride,
    FeatureFlagOverridesTableName,
    FeatureFlagsTableName,
} from '../../database/entities/featureFlags';
import Logger from '../../logging/logger';
import { FeatureFlagModel } from './FeatureFlagModel';
import { record } from './flagCheckAggregator';

// No integration declares a flag yet, so the tests declare HubSpot's.
vi.mock('@lightdash/common', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@lightdash/common')>()),
    LIVE_SOURCE_FEATURE_FLAGS: new Set(['live-source-hubspot']),
    getLiveSourceFeatureFlag: vi.fn(() => undefined),
}));

vi.mock('./flagCheckAggregator', async (importOriginal) => {
    const original =
        await importOriginal<typeof import('./flagCheckAggregator')>();
    return {
        ...original,
        record: vi.fn<typeof original.record>(),
    };
});

// Minimal stub — tests below don't exercise the database layer
const databaseStub = {} as Knex;

// Throws on any query — used to verify DB errors are swallowed by the model
const throwingDatabase = (() => {
    throw new Error('invalid input syntax for type uuid');
}) as unknown as Knex;

const buildModel = (
    configOverrides: Partial<LightdashConfig> = {},
    database: Knex = databaseStub,
) =>
    new FeatureFlagModel({
        database,
        lightdashConfig: {
            ...lightdashConfigMock,
            enabledFeatureFlags: new Set<string>(),
            ...configOverrides,
        } as LightdashConfig,
    });

// A valid v4-shaped UUID. The model only runs the user-override lookup when
// userUuid matches its UUID_REGEX — anonymous embed accounts carry a
// non-UUID externalId and must skip straight to the org lookup.
const VALID_USER_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const dbUser = {
    userUuid: VALID_USER_UUID,
    organizationUuid: 'org-uuid',
};

type FakeRows = {
    flag?: Partial<DbFeatureFlag>;
    userOverride?: Partial<DbFeatureFlagOverride>;
    orgOverride?: Partial<DbFeatureFlagOverride>;
};

// Fake Knex serving preconfigured rows by table + where-clause — enough to
// exercise getFromDatabase()'s user-override > org-override > flag-default
// precedence without a real DB. `.first()` is the only terminal the model
// uses; the two override lookups are told apart by their filters (user
// lookup → where('user_uuid'), org lookup → whereNull('user_uuid')).
const buildFakeDatabase = (rows: FakeRows): Knex => {
    const makeBuilder = (table: string) => {
        const filters = new Set<string>();
        const values = new Map<string, unknown>();
        const builder = {
            where(column: string, value?: unknown) {
                filters.add(column);
                values.set(column, value);
                return builder;
            },
            whereNull(column: string) {
                filters.add(`${column}:null`);
                return builder;
            },
            first() {
                if (table === FeatureFlagsTableName) {
                    return Promise.resolve(rows.flag);
                }
                if (table === FeatureFlagOverridesTableName) {
                    if (filters.has('user_uuid')) {
                        return Promise.resolve(rows.userOverride);
                    }
                    if (filters.has('user_uuid:null')) {
                        if (
                            rows.orgOverride?.organization_uuid &&
                            rows.orgOverride.organization_uuid !==
                                values.get('organization_uuid')
                        )
                            return Promise.resolve(undefined);
                        return Promise.resolve(rows.orgOverride);
                    }
                }
                return Promise.resolve(undefined);
            },
        };
        return builder;
    };
    return ((table: string) => makeBuilder(table)) as unknown as Knex;
};

// Fake Knex for the override-write path: serves org-override reads from a
// queue (first read = existence check, second = post-conflict re-read) and
// records inserts. `overrideInsertConflicts` simulates a concurrent insert by
// making the override insert return no rows.
const buildFakeWriteDatabase = ({
    overrideReadResults = [],
    overrideInsertConflicts = false,
}: {
    overrideReadResults?: (Partial<DbFeatureFlagOverride> | undefined)[];
    overrideInsertConflicts?: boolean;
}) => {
    const flagInserts: Record<string, unknown>[] = [];
    const overrideInserts: Record<string, unknown>[] = [];
    let readIndex = 0;
    const makeBuilder = (table: string) => {
        const builder = {
            where: () => builder,
            whereNull: () => builder,
            first: () => {
                if (table === FeatureFlagOverridesTableName) {
                    const result = overrideReadResults[readIndex];
                    readIndex += 1;
                    return Promise.resolve(result);
                }
                return Promise.resolve(undefined);
            },
            insert: (values: Record<string, unknown>) => {
                if (table === FeatureFlagsTableName) {
                    flagInserts.push(values);
                } else {
                    overrideInserts.push(values);
                }
                return builder;
            },
            onConflict: () => builder,
            ignore: () => builder,
            returning: () =>
                Promise.resolve(
                    overrideInsertConflicts
                        ? []
                        : [{ feature_flag_override_id: 1 }],
                ),
        };
        return builder;
    };
    const database = Object.assign((table: string) => makeBuilder(table), {
        raw: (sql: string) => sql,
    }) as unknown as Knex;
    return { database, flagInserts, overrideInserts };
};

describe('FeatureFlagModel', () => {
    describe.each([
        FeatureFlags.DbtPartialParse,
        FeatureFlags.AgentIdentity,
        FeatureFlags.BigqueryWorkloadIdentityAuth,
    ])('%s production rollout', (featureFlagId) => {
        const config = {
            previewFeatureFlags: { enabled: false },
            enabledFeatureFlags: new Set<string>(),
            disabledFeatureFlags: new Set<string>(),
        };
        it('is off without database or ENV configuration', async () => {
            const model = buildModel(config, buildFakeDatabase({}));
            await expect(
                model.get({ featureFlagId, user: dbUser }),
            ).resolves.toEqual({
                id: featureFlagId,
                enabled: false,
            });
        });
        it('supports Console enable, disable and re-enable without restart and isolates organizations', async () => {
            const rows: FakeRows = { flag: { default_enabled: false } };
            const model = buildModel(config, buildFakeDatabase(rows));
            const get = (organizationUuid = dbUser.organizationUuid) =>
                model.get({
                    featureFlagId,
                    user: { ...dbUser, organizationUuid },
                });
            expect((await get()).enabled).toBe(false);
            rows.orgOverride = {
                organization_uuid: dbUser.organizationUuid,
                enabled: true,
            };
            expect((await get()).enabled).toBe(true);
            expect((await get('other-org')).enabled).toBe(false);
            rows.orgOverride.enabled = false;
            expect((await get()).enabled).toBe(false);
            rows.orgOverride.enabled = true;
            expect((await get()).enabled).toBe(true);
        });
        it.each([
            { enable: true, disable: false, expected: true },
            { enable: false, disable: true, expected: false },
            { enable: true, disable: true, expected: true },
        ])(
            'honors ENV precedence $enable / $disable',
            async ({ enable, disable, expected }) => {
                const model = buildModel(
                    {
                        ...config,
                        enabledFeatureFlags: new Set(
                            enable ? [featureFlagId] : [],
                        ),
                        disabledFeatureFlags: new Set(
                            disable ? [featureFlagId] : [],
                        ),
                    },
                    buildFakeDatabase({ orgOverride: { enabled: true } }),
                );
                expect(
                    (await model.get({ featureFlagId, user: dbUser })).enabled,
                ).toBe(expected);
            },
        );
    });
    describe('check telemetry', () => {
        beforeEach(() => {
            vi.mocked(record).mockReset();
        });

        it('records the resolved value and organization', async () => {
            const model = buildModel({
                enabledFeatureFlags: new Set(['telemetry-flag']),
            });

            await expect(
                model.get({
                    featureFlagId: 'telemetry-flag',
                    user: {
                        userUuid: VALID_USER_UUID,
                        organizationUuid: 'org-uuid',
                    },
                }),
            ).resolves.toEqual({ id: 'telemetry-flag', enabled: true });

            expect(vi.mocked(record)).toHaveBeenCalledWith(
                'telemetry-flag',
                'org-uuid',
                true,
            );
        });

        it('does not record when the caller opts out', async () => {
            const model = buildModel({
                enabledFeatureFlags: new Set(['telemetry-flag']),
            });

            await model.get(
                { featureFlagId: 'telemetry-flag' },
                { recordCheck: false },
            );

            expect(vi.mocked(record)).not.toHaveBeenCalled();
        });

        it('does not break resolution when recording throws', async () => {
            vi.mocked(record).mockImplementationOnce(() => {
                throw new Error('telemetry failure');
            });
            const model = buildModel({
                disabledFeatureFlags: new Set(['telemetry-flag']),
            });

            await expect(
                model.get({
                    featureFlagId: 'telemetry-flag',
                }),
            ).resolves.toEqual({ id: 'telemetry-flag', enabled: false });
        });
    });

    describe('ai-thread-images needs an uploads bucket', () => {
        const organizationOn = buildFakeDatabase({
            flag: { default_enabled: false },
            orgOverride: { enabled: true },
        });
        const args = {
            user: dbUser,
            featureFlagId: FeatureFlags.AiThreadImages,
        };
        it('is off without a bucket even when the organization has it on', async () => {
            const model = buildModel({ uploads: { s3: null } }, organizationOn);
            await expect(model.get(args)).resolves.toEqual({
                id: FeatureFlags.AiThreadImages,
                enabled: false,
            });
        });
        it('follows the stored flag once a bucket is configured', async () => {
            const uploads = {
                s3: {
                    endpoint: 'http://localhost:9000',
                    bucket: 'uploads',
                    region: 'us-east-1',
                    expirationTime: 259200,
                },
            };
            await expect(
                buildModel({ uploads }, organizationOn).get(args),
            ).resolves.toEqual({
                id: FeatureFlags.AiThreadImages,
                enabled: true,
            });
            await expect(
                buildModel({ uploads }, buildFakeDatabase({})).get(args),
            ).resolves.toEqual({
                id: FeatureFlags.AiThreadImages,
                enabled: false,
            });
        });
    });

    describe('env var override', () => {
        it('returns enabled for any flag listed in LIGHTDASH_ENABLE_FEATURE_FLAGS', async () => {
            const model = buildModel({
                enabledFeatureFlags: new Set(['my-custom-flag']),
            });

            const result = await model.get({
                featureFlagId: 'my-custom-flag',
            });

            expect(result).toEqual({ id: 'my-custom-flag', enabled: true });
        });

        it('does not require a user for env var override', async () => {
            const model = buildModel({
                enabledFeatureFlags: new Set(['no-user-flag']),
            });

            const result = await model.get({
                featureFlagId: 'no-user-flag',
            });

            expect(result.enabled).toBe(true);
        });

        it('returns disabled for any flag listed in LIGHTDASH_DISABLE_FEATURE_FLAGS', async () => {
            const model = buildModel({
                disabledFeatureFlags: new Set(['killed-flag']),
            });

            const result = await model.get({
                featureFlagId: 'killed-flag',
            });

            expect(result).toEqual({ id: 'killed-flag', enabled: false });
        });

        it('disable-allowlist forces off even when a config handler would enable', async () => {
            // Self-hoster kill switch wins over default-on flags.
            const model = buildModel({
                disabledFeatureFlags: new Set([
                    FeatureFlags.EnableTimezoneSupport,
                ]),
                query: {
                    ...lightdashConfigMock.query,
                    enableTimezoneSupport: true,
                },
            });

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
            });

            expect(result.enabled).toBe(false);
        });

        it('enable-allowlist takes precedence over disable-allowlist if both set', async () => {
            // If a flag is in both lists (operator misconfig), enable wins —
            // matches the order of checks in get().
            const model = buildModel({
                enabledFeatureFlags: new Set(['conflicting-flag']),
                disabledFeatureFlags: new Set(['conflicting-flag']),
            });

            const result = await model.get({
                featureFlagId: 'conflicting-flag',
            });

            expect(result.enabled).toBe(true);
        });
    });

    describe('resolution priority', () => {
        it('env var override takes precedence over config handlers', async () => {
            const model = buildModel({
                enabledFeatureFlags: new Set([
                    FeatureFlags.EnableTimezoneSupport,
                ]),
                query: {
                    ...lightdashConfigMock.query,
                    enableTimezoneSupport: false,
                },
            });

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
            });

            expect(result.enabled).toBe(true);
        });
    });

    describe('preview environment defaults', () => {
        const previewConfig = { previewFeatureFlags: { enabled: true } };

        it('enables flags in the preview set', async () => {
            const model = buildModel(previewConfig);

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableDataApps,
            });

            expect(result.enabled).toBe(true);
        });

        it('leaves excluded flags to the normal resolution order', async () => {
            const model = buildModel(
                previewConfig,
                buildFakeDatabase({ flag: { default_enabled: false } }),
            );

            const result = await model.get({
                featureFlagId: FeatureFlags.OrganizationTrialBlock,
                user: dbUser,
            });

            expect(result.enabled).toBe(false);
        });

        it('respects the disable-allowlist over the preview default', async () => {
            const model = buildModel({
                ...previewConfig,
                disabledFeatureFlags: new Set([FeatureFlags.EnableDataApps]),
            });

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableDataApps,
            });

            expect(result.enabled).toBe(false);
        });

        it('keeps the disable-allowlist absolute against a stored override', async () => {
            const model = buildModel(
                {
                    ...previewConfig,
                    disabledFeatureFlags: new Set([
                        FeatureFlags.EnableDataApps,
                    ]),
                },
                buildFakeDatabase({ orgOverride: { enabled: true } }),
            );

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableDataApps,
                user: dbUser,
            });

            expect(result.enabled).toBe(false);
        });

        it('leaves config-derived flags to their handler', async () => {
            // ai-copilot and enable-timezone-support are excluded so previews
            // never advertise unconfigured backends.
            const model = buildModel({
                ...previewConfig,
                query: {
                    ...lightdashConfigMock.query,
                    enableTimezoneSupport: false,
                },
            });

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
            });

            expect(result.enabled).toBe(false);
        });

        it('lets a stored organization override win over the preview default', async () => {
            const model = buildModel(
                previewConfig,
                buildFakeDatabase({ orgOverride: { enabled: false } }),
            );

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableDataApps,
                user: dbUser,
            });

            expect(result.enabled).toBe(false);
        });

        it('lets a stored organization override win over the enable-allowlist', async () => {
            const model = buildModel(
                {
                    ...previewConfig,
                    enabledFeatureFlags: new Set([
                        FeatureFlags.EnableTimezoneSupport,
                    ]),
                },
                buildFakeDatabase({ orgOverride: { enabled: false } }),
            );

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
                user: dbUser,
            });

            expect(result.enabled).toBe(false);
        });

        it('ignores stored overrides outside preview environments', async () => {
            const model = buildModel(
                {
                    enabledFeatureFlags: new Set([
                        FeatureFlags.EnableTimezoneSupport,
                    ]),
                },
                buildFakeDatabase({ orgOverride: { enabled: false } }),
            );

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
                user: dbUser,
            });

            expect(result.enabled).toBe(true);
        });
    });

    describe('config handler resolution', () => {
        it('resolves config-driven flags without hitting the DB', async () => {
            const model = buildModel({
                query: {
                    ...lightdashConfigMock.query,
                    enableTimezoneSupport: true,
                },
            });

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
            });

            expect(result).toEqual({
                id: FeatureFlags.EnableTimezoneSupport,
                enabled: true,
            });
        });

        it('respects config disabled state', async () => {
            const model = buildModel({
                query: {
                    ...lightdashConfigMock.query,
                    enableTimezoneSupport: false,
                },
            });

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
            });

            expect(result.enabled).toBe(false);
        });
    });

    describe('database resolution', () => {
        const DB_FLAG = 'db-only-flag';

        it('prefers a user override over the org override', async () => {
            // Default off and the org override off — only the user override
            // (on) can yield `true`, which proves it takes priority.
            const model = buildModel(
                {},
                buildFakeDatabase({
                    flag: { default_enabled: false },
                    userOverride: { enabled: true },
                    orgOverride: { enabled: false },
                }),
            );

            const result = await model.get({
                featureFlagId: DB_FLAG,
                user: dbUser,
            });

            expect(result).toEqual({ id: DB_FLAG, enabled: true });
        });

        it('uses the org override when the user has none', async () => {
            const model = buildModel(
                {},
                buildFakeDatabase({
                    flag: { default_enabled: false },
                    userOverride: undefined,
                    orgOverride: { enabled: true },
                }),
            );

            const result = await model.get({
                featureFlagId: DB_FLAG,
                user: dbUser,
            });

            expect(result).toEqual({ id: DB_FLAG, enabled: true });
        });

        it('falls back to the flag default when no override matches', async () => {
            const model = buildModel(
                {},
                buildFakeDatabase({ flag: { default_enabled: true } }),
            );

            const result = await model.get({
                featureFlagId: DB_FLAG,
                user: dbUser,
            });

            expect(result).toEqual({ id: DB_FLAG, enabled: true });
        });

        it('uses the supplied transaction executor for database resolution', async () => {
            const defaultDatabase = vi.fn(() => {
                throw new Error('default database should not be used');
            }) as unknown as Knex;
            const trx = buildFakeDatabase({
                flag: { default_enabled: true },
            });
            const model = buildModel({}, defaultDatabase);

            await expect(
                model.get(
                    {
                        featureFlagId: DB_FLAG,
                        user: dbUser,
                    },
                    { trx },
                ),
            ).resolves.toEqual({ id: DB_FLAG, enabled: true });
            expect(defaultDatabase).not.toHaveBeenCalled();
        });
    });

    describe('EnableTimezoneSupport defaults to on', () => {
        const withTimezoneSupport = (enableTimezoneSupport: boolean) => ({
            query: { ...lightdashConfigMock.query, enableTimezoneSupport },
        });

        it('is enabled when neither config nor database has an opinion', async () => {
            const model = buildModel({}, buildFakeDatabase({}));

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
                user: dbUser,
            });

            expect(result).toEqual({
                id: FeatureFlags.EnableTimezoneSupport,
                enabled: true,
            });
        });

        // The fallback only applies when the database has no opinion
        it('default_enabled:false overrides the fallback of true', async () => {
            const model = buildModel(
                {},
                buildFakeDatabase({ flag: { default_enabled: false } }),
            );

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
                user: dbUser,
            });

            expect(result).toEqual({
                id: FeatureFlags.EnableTimezoneSupport,
                enabled: false,
            });
        });

        it('default_enabled:null falls through to the fallback', async () => {
            const model = buildModel(
                {},
                buildFakeDatabase({ flag: { default_enabled: null } }),
            );

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
                user: dbUser,
            });

            expect(result).toEqual({
                id: FeatureFlags.EnableTimezoneSupport,
                enabled: true,
            });
        });

        it('is disabled by an organization override', async () => {
            const model = buildModel(
                {},
                buildFakeDatabase({
                    flag: { default_enabled: null },
                    orgOverride: { enabled: false },
                }),
            );

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
                user: dbUser,
            });

            expect(result.enabled).toBe(false);
        });

        it('is disabled by LIGHTDASH_ENABLE_TIMEZONE_SUPPORT=false, ignoring the database', async () => {
            const model = buildModel(
                withTimezoneSupport(false),
                buildFakeDatabase({ flag: { default_enabled: true } }),
            );

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
                user: dbUser,
            });

            expect(result.enabled).toBe(false);
        });

        it('stays enabled when LIGHTDASH_ENABLE_TIMEZONE_SUPPORT=true, ignoring the database', async () => {
            const model = buildModel(
                withTimezoneSupport(true),
                buildFakeDatabase({ orgOverride: { enabled: false } }),
            );

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
                user: dbUser,
            });

            expect(result.enabled).toBe(true);
        });
    });

    describe('live source integration flags', () => {
        const FLAG_ID = 'live-source-hubspot';

        it('is on when the flag has no row, so existing organizations keep their integrations', async () => {
            const model = buildModel({}, buildFakeDatabase({}));

            const result = await model.get({
                featureFlagId: FLAG_ID,
                user: dbUser,
            });

            expect(result).toEqual({ id: FLAG_ID, enabled: true });
        });

        it('is off everywhere when its default is off', async () => {
            const model = buildModel(
                {},
                buildFakeDatabase({ flag: { default_enabled: false } }),
            );

            const result = await model.get({
                featureFlagId: FLAG_ID,
                user: dbUser,
            });

            expect(result.enabled).toBe(false);
        });

        it('lets an organization override turn it on for that organization only', async () => {
            const model = buildModel(
                {},
                buildFakeDatabase({
                    flag: { default_enabled: false },
                    orgOverride: {
                        organization_uuid: 'org-uuid',
                        enabled: true,
                    },
                }),
            );

            const chosen = await model.get({
                featureFlagId: FLAG_ID,
                user: dbUser,
            });
            const other = await model.get({
                featureFlagId: FLAG_ID,
                user: { organizationUuid: 'other-org' },
            });

            expect(chosen.enabled).toBe(true);
            expect(other.enabled).toBe(false);
        });

        it('ignores user overrides, since it applies to a whole organization', async () => {
            const model = buildModel(
                {},
                buildFakeDatabase({
                    flag: { default_enabled: false },
                    userOverride: { enabled: true },
                }),
            );

            const result = await model.get({
                featureFlagId: FLAG_ID,
                user: dbUser,
            });

            expect(result.enabled).toBe(false);
        });

        it('is turned off instance-wide by LIGHTDASH_DISABLE_FEATURE_FLAGS', async () => {
            const model = buildModel(
                { disabledFeatureFlags: new Set([FLAG_ID]) },
                buildFakeDatabase({}),
            );

            const result = await model.get({
                featureFlagId: FLAG_ID,
                user: dbUser,
            });

            expect(result.enabled).toBe(false);
        });
    });

    describe('ensureOrganizationOverrideEnabled', () => {
        const FLAG_ID = 'homepage-builder';
        const ORG_UUID = 'org-uuid';

        it('inserts an enabled override and the flag row when none exist', async () => {
            const fake = buildFakeWriteDatabase({
                overrideReadResults: [undefined],
            });
            const model = buildModel({}, fake.database);

            await expect(
                model.ensureOrganizationOverrideEnabled(FLAG_ID, ORG_UUID),
            ).resolves.toBe('enabled');
            expect(fake.flagInserts).toEqual([
                { flag_id: FLAG_ID, default_enabled: null },
            ]);
            expect(fake.overrideInserts).toEqual([
                {
                    flag_id: FLAG_ID,
                    organization_uuid: ORG_UUID,
                    enabled: true,
                },
            ]);
        });

        it('leaves an existing enabled override untouched', async () => {
            const fake = buildFakeWriteDatabase({
                overrideReadResults: [{ enabled: true }],
            });
            const model = buildModel({}, fake.database);

            await expect(
                model.ensureOrganizationOverrideEnabled(FLAG_ID, ORG_UUID),
            ).resolves.toBe('already_enabled');
            expect(fake.flagInserts).toEqual([]);
            expect(fake.overrideInserts).toEqual([]);
        });

        it('never flips an explicit disabled override back on', async () => {
            const fake = buildFakeWriteDatabase({
                overrideReadResults: [{ enabled: false }],
            });
            const model = buildModel({}, fake.database);

            await expect(
                model.ensureOrganizationOverrideEnabled(FLAG_ID, ORG_UUID),
            ).resolves.toBe('kept_disabled');
            expect(fake.flagInserts).toEqual([]);
            expect(fake.overrideInserts).toEqual([]);
        });

        it('re-reads the override when a concurrent insert wins', async () => {
            const fake = buildFakeWriteDatabase({
                overrideReadResults: [undefined, { enabled: false }],
                overrideInsertConflicts: true,
            });
            const model = buildModel({}, fake.database);

            await expect(
                model.ensureOrganizationOverrideEnabled(FLAG_ID, ORG_UUID),
            ).resolves.toBe('kept_disabled');
        });
    });

    describe('database error resilience', () => {
        // Reproduces the embed-account regression: a non-UUID userUuid
        // (e.g. `external::…`) makes Postgres throw 22P02 on the override
        // lookup. The model must swallow that and resolve to disabled
        // rather than 500ing. Logger.warn is mocked so the expected warning
        // stays out of the test output (and is asserted on instead).
        let warnSpy: import('vitest').MockInstance;

        beforeEach(() => {
            warnSpy = vi.spyOn(Logger, 'warn').mockImplementation(() => Logger);
        });

        afterEach(() => {
            warnSpy.mockRestore();
        });

        it('does not throw when EnableTimezoneSupport DB lookup fails', async () => {
            // Falls back to the default (on) rather than propagating.
            const model = buildModel({}, throwingDatabase);

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableTimezoneSupport,
                user: {
                    userUuid: 'external::not-a-uuid',
                    organizationUuid: 'org-uuid',
                },
            });

            expect(result).toEqual({
                id: FeatureFlags.EnableTimezoneSupport,
                enabled: true,
            });
            expect(warnSpy).toHaveBeenCalled();
        });

        it('does not throw when EnableDataApps DB lookup fails', async () => {
            const model = buildModel({}, throwingDatabase);

            const result = await model.get({
                featureFlagId: FeatureFlags.EnableDataApps,
                user: {
                    userUuid: 'external::not-a-uuid',
                    organizationUuid: 'org-uuid',
                },
            });

            expect(result).toEqual({
                id: FeatureFlags.EnableDataApps,
                enabled: false,
            });
            expect(warnSpy).toHaveBeenCalled();
        });
    });
});

describe('organization flag deployment defaults', () => {
    it.each([false, true])(
        'uses the deployment database default: %s',
        async (enabled) => {
            const model = buildModel(
                { previewFeatureFlags: { enabled: false } },
                buildFakeDatabase({ flag: { default_enabled: enabled } }),
            );
            expect(
                await model.get({
                    featureFlagId: FeatureFlags.DbtPartialParse,
                }),
            ).toEqual({ id: FeatureFlags.DbtPartialParse, enabled });
        },
    );

    it('resolves Console overrides with only organization context and no ENV enable', async () => {
        const rows: FakeRows = {
            flag: { default_enabled: false },
            orgOverride: {
                organization_uuid: dbUser.organizationUuid,
                enabled: true,
            },
        };
        const model = buildModel(
            {
                previewFeatureFlags: { enabled: false },
                enabledFeatureFlags: new Set(),
                disabledFeatureFlags: new Set(),
            },
            buildFakeDatabase(rows),
        );
        const get = (organizationUuid = dbUser.organizationUuid) =>
            model.get({
                featureFlagId: FeatureFlags.DbtPartialParse,
                user: { organizationUuid },
            });
        expect((await get()).enabled).toBe(true);
        expect((await get('other-org')).enabled).toBe(false);
        rows.orgOverride!.enabled = false;
        expect((await get()).enabled).toBe(false);
    });

    it('preserves preview enablement and organization opt-out', async () => {
        const rows: FakeRows = {};
        const model = buildModel(
            { previewFeatureFlags: { enabled: true } },
            buildFakeDatabase(rows),
        );
        const get = () =>
            model.get({
                featureFlagId: FeatureFlags.DbtPartialParse,
                user: { organizationUuid: dbUser.organizationUuid },
            });
        expect((await get()).enabled).toBe(true);
        rows.orgOverride = { enabled: false };
        expect((await get()).enabled).toBe(false);
    });
});

describe('individual dbt source compile', () => {
    const featureFlagId = FeatureFlags.IndividualDbtSourceCompile;

    it.each([false, true])(
        'uses the organization override %s for users and background work',
        async (enabled) => {
            const model = buildModel(
                { previewFeatureFlags: { enabled: false } },
                buildFakeDatabase({
                    flag: { default_enabled: false },
                    userOverride: { enabled: !enabled },
                    orgOverride: {
                        organization_uuid: dbUser.organizationUuid,
                        enabled,
                    },
                }),
            );

            await expect(
                model.get({ featureFlagId, user: dbUser }),
            ).resolves.toEqual({ id: featureFlagId, enabled });
            await expect(
                model.get({
                    featureFlagId,
                    user: { organizationUuid: dbUser.organizationUuid },
                }),
            ).resolves.toEqual({ id: featureFlagId, enabled });
        },
    );

    it('requires explicit enablement in previews and accepts organization and ENV opt-ins', async () => {
        const rows: FakeRows = {};
        const config = { previewFeatureFlags: { enabled: true } };
        const database = buildFakeDatabase(rows);
        const model = buildModel(config, database);
        const args = { featureFlagId, user: dbUser };

        await expect(model.get(args)).resolves.toEqual({
            id: featureFlagId,
            enabled: false,
        });
        rows.flag = { default_enabled: null };
        rows.orgOverride = { enabled: true };
        await expect(model.get(args)).resolves.toEqual({
            id: featureFlagId,
            enabled: true,
        });
        delete rows.orgOverride;
        const operatorEnabled = buildModel(
            { ...config, enabledFeatureFlags: new Set([featureFlagId]) },
            database,
        );
        await expect(operatorEnabled.get(args)).resolves.toEqual({
            id: featureFlagId,
            enabled: true,
        });
    });
});

describe('mobile app access', () => {
    const productionConfig: Partial<LightdashConfig> = {
        previewFeatureFlags: { enabled: false },
        enabledFeatureFlags: new Set(),
        disabledFeatureFlags: new Set(),
    };
    const getFrom = (
        model: FeatureFlagModel,
        organizationUuid = dbUser.organizationUuid,
        userUuid?: string,
    ) =>
        model.get({
            featureFlagId: FeatureFlags.MobileAppAccess,
            user: { organizationUuid, userUuid },
        });

    it('is on for an organization with no flag row and no ENV setting', async () => {
        const model = buildModel(productionConfig, buildFakeDatabase({}));
        expect((await getFrom(model)).enabled).toBe(true);
    });

    it('is on when the flag row has no default', async () => {
        const model = buildModel(
            productionConfig,
            buildFakeDatabase({ flag: { default_enabled: null } }),
        );
        expect((await getFrom(model)).enabled).toBe(true);
    });

    it('turns off for one organization, leaves another on, and turns on again without restart', async () => {
        const rows: FakeRows = {
            flag: { default_enabled: null },
            orgOverride: {
                organization_uuid: dbUser.organizationUuid,
                enabled: false,
            },
        };
        const model = buildModel(productionConfig, buildFakeDatabase(rows));
        expect((await getFrom(model)).enabled).toBe(false);
        expect((await getFrom(model, 'other-org')).enabled).toBe(true);
        rows.orgOverride!.enabled = true;
        expect((await getFrom(model)).enabled).toBe(true);
        rows.orgOverride!.enabled = false;
        expect((await getFrom(model)).enabled).toBe(false);
        rows.orgOverride = undefined;
        expect((await getFrom(model)).enabled).toBe(true);
    });

    it('ignores user overrides', async () => {
        const rows: FakeRows = {
            flag: { default_enabled: null },
            userOverride: { enabled: true },
            orgOverride: {
                organization_uuid: dbUser.organizationUuid,
                enabled: false,
            },
        };
        const model = buildModel(productionConfig, buildFakeDatabase(rows));
        expect(
            (await getFrom(model, dbUser.organizationUuid, VALID_USER_UUID))
                .enabled,
        ).toBe(false);
        rows.userOverride = { enabled: false };
        rows.orgOverride = undefined;
        expect(
            (await getFrom(model, dbUser.organizationUuid, VALID_USER_UUID))
                .enabled,
        ).toBe(true);
    });

    it('follows an explicit instance default of off', async () => {
        const model = buildModel(
            productionConfig,
            buildFakeDatabase({ flag: { default_enabled: false } }),
        );
        expect((await getFrom(model)).enabled).toBe(false);
    });

    it('is off for every organization when the ENV disable list has it', async () => {
        const model = buildModel(
            {
                ...productionConfig,
                disabledFeatureFlags: new Set([FeatureFlags.MobileAppAccess]),
            },
            buildFakeDatabase({}),
        );
        expect((await getFrom(model)).enabled).toBe(false);
        expect((await getFrom(model, 'other-org')).enabled).toBe(false);
    });

    it('is forced on by the ENV enable list, which an organization override cannot undo outside previews', async () => {
        const model = buildModel(
            {
                ...productionConfig,
                enabledFeatureFlags: new Set([FeatureFlags.MobileAppAccess]),
            },
            buildFakeDatabase({
                flag: { default_enabled: null },
                orgOverride: {
                    organization_uuid: dbUser.organizationUuid,
                    enabled: false,
                },
            }),
        );
        expect((await getFrom(model)).enabled).toBe(true);
    });

    it('lets an organization override turn it off in a preview environment', async () => {
        const rows: FakeRows = {};
        const model = buildModel(
            { previewFeatureFlags: { enabled: true } },
            buildFakeDatabase(rows),
        );
        expect((await getFrom(model)).enabled).toBe(true);
        rows.orgOverride = {
            organization_uuid: dbUser.organizationUuid,
            enabled: false,
        };
        expect((await getFrom(model)).enabled).toBe(false);
        expect((await getFrom(model, 'other-org')).enabled).toBe(true);
    });

    it('stays on and logs a warning when the database read fails', async () => {
        const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => Logger);
        const model = buildModel(productionConfig, throwingDatabase);
        expect((await getFrom(model)).enabled).toBe(true);
        expect(warn).toHaveBeenCalledWith(
            expect.stringContaining(
                `Failed to check feature flag ${FeatureFlags.MobileAppAccess} from database`,
            ),
        );
        warn.mockRestore();
    });
});

describe('FeatureFlagModel.getDisabledLiveIntegrations', () => {
    afterEach(() => {
        vi.mocked(getLiveSourceFeatureFlag).mockImplementation(() => undefined);
    });

    it('resolves empty without reading anything while no integration declares a flag', async () => {
        const model = buildModel({}, throwingDatabase);
        const get = vi.spyOn(model, 'get');
        const organization = vi.fn(async () => 'org-uuid');

        const disabled = await model.getDisabledLiveIntegrations(organization);

        expect(disabled.size).toBe(0);
        expect(get).not.toHaveBeenCalled();
        expect(organization).not.toHaveBeenCalled();
    });

    it('lists the integrations whose flag is off for the organization', async () => {
        vi.mocked(getLiveSourceFeatureFlag).mockImplementation((connector) =>
            connector === ApiConnectorType.HUBSPOT ||
            connector === ApiConnectorType.POSTHOG
                ? // Stand-in flags: no integration declares a real one yet
                  (`live-source-${connector}` as FeatureFlags)
                : undefined,
        );
        const model = buildModel();
        const get = vi
            .spyOn(model, 'get')
            .mockImplementation(async ({ featureFlagId }) => ({
                id: featureFlagId,
                enabled: featureFlagId !== 'live-source-hubspot',
            }));

        const disabled = await model.getDisabledLiveIntegrations(
            async () => 'org-uuid',
        );

        expect([...disabled]).toEqual([ApiConnectorType.HUBSPOT]);
        expect(get).toHaveBeenCalledTimes(2);
        expect(get).toHaveBeenCalledWith({
            user: { organizationUuid: 'org-uuid' },
            featureFlagId: 'live-source-hubspot',
        });
    });
});
