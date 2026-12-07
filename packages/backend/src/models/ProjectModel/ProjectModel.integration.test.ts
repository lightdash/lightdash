import {
    BigqueryAuthenticationType,
    DbtProjectType,
    DefaultSupportedDbtVersion,
    ExploreType,
    ProjectType,
    SEED_ORG_1,
    SEED_ORG_1_ADMIN,
    SEED_PROJECT,
    WarehouseTypes,
    type CreateBigqueryCredentials,
    type CreateWarehouseCredentials,
    type UpdateProject,
} from '@lightdash/common';
import { trace } from '@opentelemetry/api';
import { type Knex } from 'knex';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { OrganizationTableName } from '../../database/entities/organizations';
import {
    CachedExploreTableName,
    ProjectTableName,
    type CachedExploreTable,
} from '../../database/entities/projects';
import { WarehouseCredentialTableName } from '../../database/entities/warehouseCredentials';
import {
    AiOrganizationProviderCredentialTableName,
    ProjectAiSettingsTableName,
} from '../../ee/database/entities/ai';
import Logger from '../../logging/logger';
import { type EncryptionUtil } from '../../utils/EncryptionUtil/EncryptionUtil';
import { getTestContext } from '../../vitest.setup.integration';
import { ProjectModel, type PushToPreview } from './ProjectModel';
import { encryptionUtilMock } from './ProjectModel.mock';

describe('ProjectModel cached explore summary projection', () => {
    const cachedRowNames = [
        'prod10912_constructor',
        'prod10912_to_string',
        'prod10912_malformed_entries',
        'prod10912_non_object_tables',
        'prod10912_errors_null',
        'prod10912_top_scalar',
        'prod10912_numeric_name',
        'prod10912_numeric_base_table',
        'prod10912_numeric_type',
        'prod10912_evaluation_a',
        'prod10912_evaluation_b',
    ];

    const table = (name: string, description: string | null = null) => ({
        name,
        database: 'database',
        schema: 'schema',
        sqlTable: `database.schema.${name}`,
        description,
    });

    const deleteFixtures = async () => {
        const { db, testProjectUuid } = getTestContext();
        await db<CachedExploreTable>(CachedExploreTableName)
            .where('project_uuid', testProjectUuid)
            .whereIn('name', cachedRowNames)
            .delete();
    };

    beforeEach(deleteFixtures);
    afterEach(deleteFixtures);

    test('executes guarded JSONB expansion without losing legal names', async () => {
        const { db, testProjectUuid } = getTestContext();
        await db<CachedExploreTable>(CachedExploreTableName).insert([
            {
                project_uuid: testProjectUuid,
                name: 'prod10912_constructor',
                table_names: ['__proto__'],
                explore: {
                    name: 'constructor',
                    type: ExploreType.DEFAULT,
                    baseTable: '__proto__',
                    tables: Object.fromEntries([
                        ['__proto__', table('prototype_table')],
                    ]),
                },
            },
            {
                project_uuid: testProjectUuid,
                name: 'prod10912_to_string',
                table_names: ['constructor'],
                explore: {
                    name: 'toString',
                    type: ExploreType.DEFAULT,
                    baseTable: 'constructor',
                    tables: { constructor: table('constructor_table') },
                },
            },
            {
                project_uuid: testProjectUuid,
                name: 'prod10912_malformed_entries',
                table_names: ['valid'],
                explore: {
                    name: 'prod10912_malformed_entries',
                    type: ExploreType.DEFAULT,
                    baseTable: 'valid',
                    tables: {
                        valid: table('valid', null),
                        nullValue: null,
                        numberValue: 1,
                        stringValue: 'invalid',
                        arrayValue: [],
                    },
                },
            },
            {
                project_uuid: testProjectUuid,
                name: 'prod10912_non_object_tables',
                table_names: [],
                explore: {
                    name: 'prod10912_non_object_tables',
                    type: ExploreType.DEFAULT,
                    baseTable: '',
                    tables: 1,
                },
            },
            {
                project_uuid: testProjectUuid,
                name: 'prod10912_errors_null',
                table_names: [],
                explore: {
                    name: 'prod10912_errors_null',
                    errors: null,
                },
            },
            {
                project_uuid: testProjectUuid,
                name: 'prod10912_top_scalar',
                table_names: [],
                explore: 1,
            },
            {
                project_uuid: testProjectUuid,
                name: 'prod10912_numeric_name',
                table_names: [],
                explore: {
                    name: 123,
                    type: ExploreType.DEFAULT,
                    baseTable: '',
                    tables: {},
                },
            },
            {
                project_uuid: testProjectUuid,
                name: 'prod10912_numeric_base_table',
                table_names: [],
                explore: {
                    name: 'prod10912_numeric_base_table',
                    type: ExploreType.DEFAULT,
                    baseTable: 123,
                    tables: {},
                },
            },
            {
                project_uuid: testProjectUuid,
                name: 'prod10912_numeric_type',
                table_names: [],
                explore: {
                    name: 'prod10912_numeric_type',
                    type: 123,
                    baseTable: '',
                    tables: {},
                },
            },
        ]);

        const projectionModel = new ProjectModel({
            database: db,
            lightdashConfig: {
                ...lightdashConfigMock,
                query: {
                    ...lightdashConfigMock.query,
                    exploreSummaryProjectionMinStoredBytesPerExplore: 0,
                },
            },
            encryptionUtil: encryptionUtilMock,
        });
        const fallbackModel = new ProjectModel({
            database: db,
            lightdashConfig: {
                ...lightdashConfigMock,
                query: {
                    ...lightdashConfigMock.query,
                    exploreSummaryProjectionMinStoredBytesPerExplore:
                        Number.MAX_SAFE_INTEGER,
                },
            },
            encryptionUtil: encryptionUtilMock,
        });
        const result =
            await projectionModel.findExploreTableSummariesFromCache(
                testProjectUuid,
            );
        const summary = (name: string) =>
            Object.entries(result).find(([key]) => key === name)?.[1];

        expect(Object.hasOwn(result, 'constructor')).toBe(true);
        expect(Object.keys(summary('constructor')?.tables ?? {})).toEqual([
            '__proto__',
        ]);
        expect(Object.hasOwn(result, 'toString')).toBe(true);
        expect(
            Object.keys(summary('prod10912_malformed_entries')?.tables ?? {}),
        ).toEqual(['valid']);
        expect(
            summary('prod10912_malformed_entries')?.tables.valid,
        ).toHaveProperty('description', null);
        expect(
            Object.keys(summary('prod10912_non_object_tables')?.tables ?? {}),
        ).toEqual([]);
        expect(summary('prod10912_errors_null')).toHaveProperty('errors', true);
        expect(Object.hasOwn(result, 'null')).toBe(false);
        expect(Object.hasOwn(result, '123')).toBe(false);
        expect(summary('prod10912_numeric_base_table')?.baseTable).toBe('123');
        expect(summary('prod10912_numeric_type')?.type).toBe('123');

        await Promise.all(
            [
                undefined,
                [
                    'prod10912_constructor',
                    'prod10912_malformed_entries',
                    'prod10912_top_scalar',
                    'prod10912_numeric_name',
                    'prod10912_numeric_base_table',
                    'prod10912_numeric_type',
                ],
            ].map(async (exploreNames) => {
                const [projected, fullRead] = await Promise.all([
                    projectionModel.findExploreTableSummariesFromCache(
                        testProjectUuid,
                        exploreNames,
                    ),
                    fallbackModel.findExploreTableSummariesFromCache(
                        testProjectUuid,
                        exploreNames,
                    ),
                ]);

                expect(fullRead).toEqual(projected);
            }),
        );
    });

    test('evaluates error presence once per explore before table expansion', async () => {
        const { db, testProjectUuid } = getTestContext();
        const exploreNames = [
            'prod10912_evaluation_a',
            'prod10912_evaluation_b',
        ];
        await db<CachedExploreTable>(CachedExploreTableName).insert(
            exploreNames.map((name, index) => ({
                project_uuid: testProjectUuid,
                name,
                table_names: ['table_a', 'table_b', 'table_c'],
                explore: {
                    name,
                    type: ExploreType.DEFAULT,
                    baseTable: 'table_a',
                    tables: {
                        table_a: table('table_a'),
                        table_b: table('table_b'),
                        table_c: table('table_c'),
                    },
                    ...(index === 0 ? { errors: null } : {}),
                },
            })),
        );
        const model = new ProjectModel({
            database: db,
            lightdashConfig: {
                ...lightdashConfigMock,
                query: {
                    ...lightdashConfigMock.query,
                    exploreSummaryProjectionMinStoredBytesPerExplore: 0,
                },
            },
            encryptionUtil: encryptionUtilMock,
        });
        let capturedQuery:
            | { sql: string; bindings: readonly unknown[] }
            | undefined;
        const captureProjectionQuery = (query: {
            sql: string;
            bindings?: readonly unknown[];
        }) => {
            if (query.sql.includes('explore_summary.name as "exploreName"')) {
                capturedQuery = {
                    sql: query.sql,
                    bindings: query.bindings ?? [],
                };
            }
        };
        db.on('query', captureProjectionQuery);
        try {
            await model.findExploreTableSummariesFromCache(
                testProjectUuid,
                exploreNames,
            );
        } finally {
            db.off('query', captureProjectionQuery);
        }
        expect(capturedQuery).toBeDefined();
        const projectionQuery = capturedQuery;
        if (!projectionQuery) {
            throw new Error('Projection query was not captured');
        }

        await db.transaction(async (trx) => {
            await trx.raw("SET LOCAL track_functions = 'all'");
            await trx.raw(`
                CREATE OR REPLACE FUNCTION pg_temp.prod10912_jsonb_exists(value jsonb, key text)
                RETURNS boolean
                LANGUAGE plpgsql
                IMMUTABLE
                AS $$
                BEGIN
                    RETURN jsonb_exists(value, key);
                END;
                $$
            `);
            const instrumentedSql = projectionQuery.sql.replace(
                "jsonb_exists(cached_explore.explore, 'errors')",
                "pg_temp.prod10912_jsonb_exists(cached_explore.explore, 'errors')",
            );
            expect(instrumentedSql).not.toBe(projectionQuery.sql);
            const bindings: Knex.RawBinding[] = [];
            const knexSql = instrumentedSql.replace(
                /\$(\d+)/g,
                (_placeholder, position: string) => {
                    bindings.push(
                        projectionQuery.bindings[
                            Number(position) - 1
                        ] as Knex.RawBinding,
                    );
                    return '?';
                },
            );

            const result = await trx.raw<{ rows: { calls: string }[] }>(
                knexSql,
                bindings,
            );
            expect(result.rows).toHaveLength(6);
            const stats = await trx.raw<{ rows: { calls: string }[] }>(`
                SELECT calls::text
                FROM pg_stat_xact_user_functions
                WHERE funcid = 'pg_temp.prod10912_jsonb_exists(jsonb,text)'::regprocedure
            `);
            expect(Number(stats.rows[0]?.calls)).toBe(2);
        });
    });
});

describe('ProjectModel cached explore read metrics', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    test('records getAllExploreSummaries through the Knex hook', async () => {
        const { app, testProjectUuid } = getTestContext();
        vi.spyOn(Logger, 'info');
        const loggerInfo = vi.mocked(Logger.info);
        const caller = 'ProjectModel.getAllExploreSummaries.integration';
        vi.stubEnv('LIGHTDASH_OTEL_TRACES_ENABLED', 'true');
        vi.spyOn(trace, 'getActiveSpan').mockReturnValue({
            name: caller,
            spanContext: () => ({
                traceId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
                spanId: 'bbbbbbbbbbbbbbbb',
                traceFlags: 1,
            }),
        } as never);

        await app
            .getModels()
            .getProjectModel()
            .getAllExploreSummaries(testProjectUuid);

        expect(loggerInfo).toHaveBeenCalledWith(
            expect.stringMatching(
                /Knex\.cachedExploreStatement - operation completed in \d+\.\d{2}ms/u,
            ),
            expect.objectContaining({
                name: 'Knex.cachedExploreStatement',
                duration: expect.any(Number),
                context: expect.objectContaining({
                    source: 'knex',
                    caller,
                    operation: 'select',
                    outcome: 'success',
                    returnedRowCount: expect.any(Number),
                    tableName: 'cached_explore',
                }),
                serverVersion: expect.any(String),
            }),
        );
    });

    test('classifies a raw staging insert through the Knex hook', async () => {
        const { db } = getTestContext();
        vi.spyOn(Logger, 'info');
        const loggerInfo = vi.mocked(Logger.info);
        const caller = 'ProjectModel.saveExploreStreamToCache.integration';
        vi.stubEnv('LIGHTDASH_OTEL_TRACES_ENABLED', 'true');
        vi.spyOn(trace, 'getActiveSpan').mockReturnValue({
            name: caller,
            spanContext: () => ({
                traceId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
                spanId: 'bbbbbbbbbbbbbbbb',
                traceFlags: 1,
            }),
        } as never);

        await db.raw(`
            INSERT INTO cached_explore_staging
                (save_uuid, cached_explore_uuid, project_uuid, name, table_names, explore)
            SELECT
                'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid,
                cached_explore_uuid,
                project_uuid,
                name,
                table_names,
                explore
            FROM cached_explore
            WHERE false
        `);

        expect(loggerInfo).toHaveBeenCalledWith(
            expect.stringMatching(
                /Knex\.cachedExploreStatement - operation completed in \d+\.\d{2}ms/u,
            ),
            expect.objectContaining({
                name: 'Knex.cachedExploreStatement',
                duration: expect.any(Number),
                context: expect.objectContaining({
                    source: 'knex',
                    caller,
                    operation: 'insert',
                    outcome: 'success',
                    tableName: 'cached_explore_staging',
                }),
                serverVersion: expect.any(String),
            }),
        );
    });
});

describe('ProjectModel preview credential push', () => {
    const plainEncryption = {
        encrypt: (value: string) => Buffer.from(value),
        decrypt: (value: Buffer) => value.toString(),
    } as unknown as EncryptionUtil;
    const bigquerySso = (refreshToken: string): CreateBigqueryCredentials => ({
        type: WarehouseTypes.BIGQUERY,
        authenticationType: BigqueryAuthenticationType.SSO,
        project: 'analytics',
        dataset: 'prod',
        timeoutSeconds: undefined,
        priority: undefined,
        retries: undefined,
        location: undefined,
        maximumBytesBilled: undefined,
        keyfileContents: {
            type: 'authorized_user',
            client_id: 'lightdash-client',
            client_secret: 'secret',
            refresh_token: refreshToken,
        },
    });
    const refreshTokenOf = (credentials: CreateWarehouseCredentials) =>
        credentials.type === WarehouseTypes.BIGQUERY
            ? credentials.keyfileContents.refresh_token
            : null;
    const pushToken =
        (refreshToken: string): PushToPreview =>
        ({ previewCredentials, previousUpstreamCredentials }) =>
            refreshTokenOf(previewCredentials) ===
            refreshTokenOf(previousUpstreamCredentials)
                ? bigquerySso(refreshToken)
                : null;
    const parentUpdate = (refreshToken: string): UpdateProject => ({
        name: 'Preview push parent',
        dbtConnection: { type: DbtProjectType.NONE },
        dbtVersion: DefaultSupportedDbtVersion,
        warehouseConnection: bigquerySso(refreshToken),
    });

    let organizationId: number;
    let parentUuid: string;
    let previewUuid: string;

    const insertProject = async (
        name: string,
        projectType: ProjectType,
        copiedFromProjectUuid: string | null,
    ): Promise<string> => {
        const { db } = getTestContext();
        const [project] = await db(ProjectTableName)
            .insert({
                name,
                slug: `${name}-${organizationId}`,
                organization_id: organizationId,
                project_type: projectType,
                copied_from_project_uuid: copiedFromProjectUuid,
                dbt_connection_type: DbtProjectType.NONE,
                dbt_connection: plainEncryption.encrypt(
                    JSON.stringify({ type: DbtProjectType.NONE }),
                ),
                dbt_version: DefaultSupportedDbtVersion,
                created_by_user_uuid: null,
                organization_warehouse_credentials_uuid: null,
            })
            .returning(['project_id', 'project_uuid']);
        await db(WarehouseCredentialTableName).insert({
            project_id: project.project_id,
            warehouse_type: WarehouseTypes.BIGQUERY,
            encrypted_credentials: plainEncryption.encrypt(
                JSON.stringify(bigquerySso('token-a')),
            ),
        });
        return project.project_uuid;
    };

    const storedRefreshToken = async (projectUuid: string) => {
        const { db } = getTestContext();
        const row = await db(WarehouseCredentialTableName)
            .innerJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${WarehouseCredentialTableName}.project_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .first(`${WarehouseCredentialTableName}.encrypted_credentials`);
        return refreshTokenOf(
            JSON.parse(
                plainEncryption.decrypt(row.encrypted_credentials),
            ) as CreateWarehouseCredentials,
        );
    };

    const waitForLockWaiters = async (count: number) => {
        const { db } = getTestContext();
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
            // eslint-disable-next-line no-await-in-loop
            const { rows } = await db.raw<{ rows: { waiting: number }[] }>(
                `SELECT count(*)::int AS waiting FROM pg_stat_activity
                 WHERE datname = current_database() AND wait_event_type = 'Lock'`,
            );
            if (rows[0].waiting >= count) return;
            // eslint-disable-next-line no-await-in-loop
            await new Promise((resolve) => {
                setTimeout(resolve, 20);
            });
        }
        throw new Error(`Expected ${count} saves to wait on a lock`);
    };

    const getModel = () =>
        new ProjectModel({
            database: getTestContext().db,
            lightdashConfig: lightdashConfigMock,
            encryptionUtil: plainEncryption,
        });

    beforeEach(async () => {
        const { db } = getTestContext();
        const [organization] = await db(OrganizationTableName)
            .insert({ organization_name: 'Preview push test' })
            .returning('organization_id');
        organizationId = organization.organization_id;
        parentUuid = await insertProject(
            'preview-push-parent',
            ProjectType.DEFAULT,
            null,
        );
        previewUuid = await insertProject(
            'preview-push-preview',
            ProjectType.PREVIEW,
            parentUuid,
        );
    });

    afterEach(async () => {
        const { db } = getTestContext();
        await db(ProjectTableName)
            .where('organization_id', organizationId)
            .delete();
        await db(OrganizationTableName)
            .where('organization_id', organizationId)
            .delete();
    });

    test('concurrent saves leave the preview on the parent token', async () => {
        const { db } = getTestContext();
        const model = getModel();
        const blocker = await db.transaction();
        await blocker(ProjectTableName)
            .where('project_uuid', parentUuid)
            .forUpdate()
            .first();

        const saves = Promise.all(
            ['token-b', 'token-c'].map((token) =>
                model.updateAndPushToPreviews(
                    parentUuid,
                    parentUpdate(token),
                    pushToken(token),
                    null,
                ),
            ),
        );
        await waitForLockWaiters(2);
        await blocker.commit();
        await saves;

        const parentToken = await storedRefreshToken(parentUuid);
        expect(['token-b', 'token-c']).toContain(parentToken);
        expect(await storedRefreshToken(previewUuid)).toBe(parentToken);
    });

    test('a failed push keeps the parent save and the preview credential', async () => {
        const push = await getModel().updateAndPushToPreviews(
            parentUuid,
            parentUpdate('token-b'),
            () => {
                throw new Error('preview push failed');
            },
            null,
        );

        expect(push.kind).toBe('failed');
        expect(await storedRefreshToken(parentUuid)).toBe('token-b');
        expect(await storedRefreshToken(previewUuid)).toBe('token-a');
    });
});

describe('ProjectModel preview AI credential', () => {
    let credentialUuid: string;
    let previewUuid: string | null = null;

    beforeEach(async () => {
        const { db } = getTestContext();
        const [credential] = await db(AiOrganizationProviderCredentialTableName)
            .insert({
                organization_uuid: SEED_ORG_1.organization_uuid,
                provider: 'bedrock',
                label: 'preview-inherits-credential',
                encrypted_config: Buffer.from('{}'),
                created_by_user_uuid: null,
            })
            .returning('ai_organization_provider_credential_uuid');
        credentialUuid = credential.ai_organization_provider_credential_uuid;
        await db(ProjectAiSettingsTableName).insert({
            project_uuid: SEED_PROJECT.project_uuid,
            ai_organization_provider_credential_uuid: credentialUuid,
        });
    });

    afterEach(async () => {
        const { db } = getTestContext();
        if (previewUuid) {
            await db(ProjectTableName)
                .where('project_uuid', previewUuid)
                .delete();
            previewUuid = null;
        }
        await db(ProjectAiSettingsTableName)
            .where('project_uuid', SEED_PROJECT.project_uuid)
            .delete();
        await db(AiOrganizationProviderCredentialTableName)
            .where('ai_organization_provider_credential_uuid', credentialUuid)
            .delete();
    });

    test('a new preview runs on its upstream project AI credential', async () => {
        const { db } = getTestContext();
        const model = new ProjectModel({
            database: db,
            lightdashConfig: lightdashConfigMock,
            encryptionUtil: encryptionUtilMock,
        });

        previewUuid = await model.createWithOptionalCredentials(
            SEED_ORG_1_ADMIN.user_uuid,
            SEED_ORG_1.organization_uuid,
            {
                name: 'AI credential preview',
                type: ProjectType.PREVIEW,
                upstreamProjectUuid: SEED_PROJECT.project_uuid,
                dbtConnection: { type: DbtProjectType.NONE },
                dbtVersion: DefaultSupportedDbtVersion,
            },
        );

        const settings = await db(ProjectAiSettingsTableName)
            .where('project_uuid', previewUuid)
            .first();
        expect(settings?.ai_organization_provider_credential_uuid).toBe(
            credentialUuid,
        );
    });
});

describe('ProjectModel results cache clear schedule', () => {
    const past = new Date('2026-01-15T07:00:00Z');
    const next = new Date('2026-01-16T07:00:00Z');
    let db: Knex;
    let model: ProjectModel;
    let projectUuid: string;

    const setNextRunAt = (nextRunAt: Date | string | null) =>
        db(ProjectTableName)
            .where('project_uuid', projectUuid)
            .update({
                results_cache_clear_cron: '0 7 * * *',
                results_cache_clear_next_run_at: nextRunAt as Date | null,
            });
    const readRow = () =>
        db(ProjectTableName)
            .where('project_uuid', projectUuid)
            .select(
                'results_cache_generation',
                'results_cache_clear_next_run_at',
            )
            .first();

    beforeAll(() => {
        const context = getTestContext();
        db = context.db;
        projectUuid = context.testProjectUuid;
        model = new ProjectModel({
            database: db,
            lightdashConfig: lightdashConfigMock,
            encryptionUtil: encryptionUtilMock,
        });
    });

    afterEach(async () => {
        await db(ProjectTableName).where('project_uuid', projectUuid).update({
            results_cache_clear_cron: null,
            results_cache_clear_next_run_at: null,
        });
    });

    it('lists only enabled schedules that are due', async () => {
        await setNextRunAt(next);
        expect(await model.getDueResultsCacheClears(past)).toEqual([]);
        expect(await model.getDueResultsCacheClears(next)).toEqual([
            expect.objectContaining({
                projectUuid,
                cron: '0 7 * * *',
                nextRunAt: next,
            }),
        ]);
        await setNextRunAt(null);
        expect(await model.getDueResultsCacheClears(next)).toEqual([]);
    });

    it('clears once when two sweeps claim the same run', async () => {
        await setNextRunAt(past);
        const before = await readRow();
        const claim = {
            expectedNextRunAt: past,
            nextRunAt: next,
            clear: true,
        };

        const claims = await Promise.all([
            model.claimDueResultsCacheClear(projectUuid, claim),
            model.claimDueResultsCacheClear(projectUuid, claim),
        ]);

        expect(claims.filter(Boolean)).toHaveLength(1);
        const after = await readRow();
        expect(after?.results_cache_generation).toEqual(
            before!.results_cache_generation + 1,
        );
        expect(after?.results_cache_clear_next_run_at).toEqual(next);
    });

    it('advances without a new generation when not clearing', async () => {
        await setNextRunAt(past);
        const before = await readRow();

        await model.claimDueResultsCacheClear(projectUuid, {
            expectedNextRunAt: past,
            nextRunAt: next,
            clear: false,
        });

        const after = await readRow();
        expect(after?.results_cache_generation).toEqual(
            before!.results_cache_generation,
        );
        expect(after?.results_cache_clear_next_run_at).toEqual(next);
    });

    it('claims a stored timestamp with microsecond precision', async () => {
        await setNextRunAt('2026-01-15T07:00:00.123456Z');
        const [due] = await model.getDueResultsCacheClears(next);

        await expect(
            model.claimDueResultsCacheClear(projectUuid, {
                expectedNextRunAt: due.nextRunAt,
                nextRunAt: next,
                clear: false,
            }),
        ).resolves.toBe(true);
    });

    it('does not claim a run edited since it was read', async () => {
        await setNextRunAt(next);

        await expect(
            model.claimDueResultsCacheClear(projectUuid, {
                expectedNextRunAt: past,
                nextRunAt: next,
                clear: true,
            }),
        ).resolves.toBe(false);
    });
});
