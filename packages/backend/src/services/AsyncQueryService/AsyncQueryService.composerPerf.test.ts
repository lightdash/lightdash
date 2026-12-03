import { DuckDBConnection } from '@duckdb/node-api';
import {
    DimensionType,
    FeatureFlags,
    QueryExecutionContext,
    QueryHistoryStatus,
    ResultsCacheMissReason,
    ResultsExpiredError,
    VizAggregationOptions,
    VizIndexType,
    type DuckdbExecutionSpec,
    type QueryHistory,
} from '@lightdash/common';
import { DuckdbWarehouseClient } from '@lightdash/warehouses';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAccount } from '../../auth/account/account.mock';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import type { DbQueryHistoryUpdate } from '../../database/entities/queryHistory';
import type { QueuedDuckdbQueryClaim } from '../../models/QueryHistoryModel/QueryHistoryModel';
import type { CacheLookupResult } from '../CacheService/types';
import { AsyncQueryService } from './AsyncQueryService';
import { ComposeEngineClient } from './ComposeEngineClient';
import { clearComposerResultStagingCache } from './ComposerResultStaging';
import { QueryCompletionNotifier } from './QueryCompletionNotifier';

const context = QueryExecutionContext.SQL_RUNNER;
const uuid = 'query';
const upstream = '00000000-0000-4000-8000-000000000001';
const contents = '{"category":"Retail","amount":"42.25"}\n';
const column = (reference: string, type: DimensionType) => ({
    reference,
    type,
});

const upstreamHistory = {
    queryUuid: upstream,
    context,
    status: QueryHistoryStatus.READY,
    totalRowCount: 1,
    resultsFileName: 'upstream.jsonl',
    resultsExpiresAt: null,
    columns: {
        category: column('category', DimensionType.STRING),
        amount: {
            ...column('amount', DimensionType.NUMBER),
            numericKind: { kind: 'decimal', scale: 2 },
        },
    },
} as unknown as QueryHistory;

const executionSpec: DuckdbExecutionSpec = {
    references: { input: upstream },
    engine: 'scopedToReferencedResults',
    columns: { mode: 'discover', limit: null, parameters: {} },
    guard: null,
    storedCompiledSql: null,
    referenceLabels: {},
    invalidateCache: false,
    cacheHit: false,
    refusal: null,
};

const config = {
    ...lightdashConfigMock,
    pivotTable: { maxColumnLimit: 30 },
};

const buildService = (overrides: Partial<QueryHistory> = {}) => {
    const notifier = new QueryCompletionNotifier();
    const write = vi.fn();
    const close = vi.fn(async () => {});
    const getDownloadStream = vi.fn(async (key: string) => {
        if (key !== 'upstream') throw new ResultsExpiredError();
        return Readable.from([Buffer.from(contents)]);
    });
    const update = vi.fn(
        async (_uuid: string, _project: string, _data: DbQueryHistoryUpdate) =>
            1,
    );
    const getManyByQueryUuids = vi.fn(
        async (): Promise<Record<string, QueryHistory>> => ({
            [upstream]: upstreamHistory,
        }),
    );
    const pollForQueryCompletion = vi.fn(async () => upstreamHistory);

    const row = {
        queryUuid: uuid,
        projectUuid: 'project',
        organizationUuid: 'organization',
        createdByUserUuid: 'user',
        createdByActorType: 'session',
        createdAt: new Date(),
        status: QueryHistoryStatus.QUEUED,
        context,
        agentIdentity: null,
        compiledSql: 'SELECT amount FROM input',
        requestParameters: {
            resultProducer: {
                version: 1,
                agentIdentity: null,
                authMethod: 'session',
                warehouseConnectionUuid: null,
                credentialOwner: { kind: 'derived' },
                entitlementFingerprint: null,
            },
        },
        metricQuery: { exploreName: '' },
        cacheKey: 'submit-key',
        ...overrides,
    } as QueryHistory;
    const model = {
        create: vi.fn(async () => ({ queryUuid: uuid })),
        setDuckdbExecution: vi.fn(),
        get: vi.fn(async () => upstreamHistory),
        updateStatusToQueued: vi.fn(async () => 1),
        claimQueuedDuckdbQuery: vi.fn(
            async (): Promise<QueuedDuckdbQueryClaim> => ({
                kind: 'claimed',
                queryHistory: { ...row, status: QueryHistoryStatus.EXECUTING },
                previousStatus: QueryHistoryStatus.QUEUED,
                isPreviewProject: false,
                projectExists: true,
                duckdbExecution: executionSpec,
            }),
        ),
        getByQueryUuid: vi.fn(async () => row),
        getManyByQueryUuids,
        getDuckdbExecution: vi.fn(async () => executionSpec),
        pollForQueryCompletion,
        updateStatusToExecuting: vi.fn(async () => 1),
        updateClaimedQueryToError: vi.fn(async () => 1),
        recordResultProducer: vi.fn(),
        recordCacheOutcome: vi.fn(),
        markDuckdbCacheHit: vi.fn(),
        update,
    };
    const composeEngineClient = new ComposeEngineClient({
        lightdashConfig: config,
    });
    const projectModel = {
        getSummary: vi.fn(async () => ({
            organizationUuid: row.organizationUuid,
        })),
        getEffectiveResultsCacheTtlSeconds: vi.fn(async () => 3600),
    };
    const featureFlagModel = {
        get: vi.fn(
            async ({ featureFlagId }: { featureFlagId: FeatureFlags }) => ({
                enabled: featureFlagId === FeatureFlags.ComposeSqlRunner,
            }),
        ),
    };
    const lookupCachedResultsFile = vi.fn(
        async (): Promise<CacheLookupResult> => ({
            cacheHit: false,
            missReason: ResultsCacheMissReason.NO_CACHED_RESULT,
        }),
    );
    const service = new AsyncQueryService({
        lightdashConfig: {
            ...config,
            natsWorker: { ...config.natsWorker, enabled: true },
        },
        analytics: { track: vi.fn() },
        projectModel,
        userModel: { findSessionUserAndOrgByUuid: vi.fn() },
        queryHistoryModel: model,
        featureFlagModel,
        cacheService: { lookupCachedResultsFile },
        projectParametersModel: { find: vi.fn(async () => []) },
        aiAccessService: { assertCanReadResultsForQueries: vi.fn() },
        natsClient: {
            enqueueDuckdbQuery: vi.fn(async () => ({ jobId: 'job' })),
        },
        resultsStorageClient: {
            isEnabled: true,
            configuration: { bucket: 'results' },
            createUploadStream: () => ({ write, close }),
            getDownloadStream,
        },
        composeEngineClient,
        queryCompletionNotifier: notifier,
    } as unknown as ConstructorParameters<typeof AsyncQueryService>[0]);

    return {
        composeEngineClient,
        featureFlagModel,
        getDownloadStream,
        lookupCachedResultsFile,
        model,
        notifier,
        projectModel,
        service,
        write,
        run: () => service.runAsyncDuckdbQueryFromHistory(uuid, 'test'),
        result: () => update.mock.lastCall?.[2],
    };
};

describe('Composer DuckDB execution', () => {
    let scratch: string;

    beforeEach(async () => {
        scratch = await mkdtemp(join(tmpdir(), 'composer-perf-test-'));
        vi.stubEnv('TMPDIR', scratch);
        vi.stubEnv('COMPOSER_DUCKDB_OPT_DISABLE', '');
    });

    afterEach(async () => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        clearComposerResultStagingCache();
        await DuckdbWarehouseClient.closeStandbyPool();
        await rm(scratch, { recursive: true, force: true });
    });

    it.each(['upstream', 'upstream.jsonl'])(
        'reads the result object for history filename %s',
        async (resultsFileName) => {
            const fixture = buildService();
            fixture.model.getManyByQueryUuids.mockResolvedValue({
                [upstream]: { ...upstreamHistory, resultsFileName },
            });

            await fixture.run();

            expect(fixture.getDownloadStream).toHaveBeenCalledExactlyOnceWith(
                'upstream',
            );
            expect(fixture.result()).toMatchObject({
                status: QueryHistoryStatus.READY,
                total_row_count: 1,
                compiled_sql: expect.stringContaining(
                    's3://results/upstream.jsonl',
                ),
            });
        },
    );

    it.each([false, true])(
        'streams once and commits typed columns even when empty=%s',
        async (empty) => {
            const fixture = buildService({
                compiledSql: `SELECT * FROM input${empty ? ' WHERE false' : ''}`,
            });
            const stream = vi.spyOn(DuckDBConnection.prototype, 'stream');
            const run = vi.spyOn(DuckDBConnection.prototype, 'run');
            const ready = vi.fn();
            const unsubscribe = fixture.notifier.subscribe(uuid, ready);
            try {
                await expect(fixture.run()).resolves.toBe(true);
            } finally {
                unsubscribe();
            }

            expect(stream).toHaveBeenCalledOnce();
            expect(
                run.mock.calls.some(([sql]) => sql.includes('DESCRIBE ')),
            ).toBe(false);
            expect(ready).toHaveBeenCalledOnce();
            expect(fixture.model.claimQueuedDuckdbQuery).toHaveBeenCalledOnce();
            expect(fixture.model.getByQueryUuid).not.toHaveBeenCalled();
            expect(fixture.model.getDuckdbExecution).not.toHaveBeenCalled();
            expect(fixture.projectModel.getSummary).toHaveBeenCalledOnce();
            expect(fixture.featureFlagModel.get).toHaveBeenCalledOnce();
            expect(fixture.model.recordResultProducer).not.toHaveBeenCalled();
            expect(fixture.model.recordCacheOutcome).not.toHaveBeenCalled();
            expect(fixture.model.update).toHaveBeenCalledOnce();
            expect(fixture.result()).toMatchObject({
                status: QueryHistoryStatus.READY,
                compiled_sql: expect.stringContaining(
                    's3://results/upstream.jsonl',
                ),
                results_file_name: expect.any(String),
                total_row_count: empty ? 0 : 1,
                fields: expect.any(Object),
                cache_miss_reason: ResultsCacheMissReason.NO_CACHED_RESULT,
                cache_refresh_requested: false,
                original_columns: {
                    category: {
                        reference: 'category',
                        type: DimensionType.STRING,
                        label: 'Category',
                    },
                    amount: {
                        reference: 'amount',
                        type: DimensionType.NUMBER,
                        label: 'Amount',
                    },
                },
                columns: {
                    category: { type: DimensionType.STRING },
                    amount: {
                        type: DimensionType.NUMBER,
                        numericKind: { kind: 'decimal', scale: 2 },
                    },
                },
            });
            expect(Object.values(fixture.result()!.fields!)).toEqual([
                expect.objectContaining({
                    name: 'category',
                    type: DimensionType.STRING,
                }),
                expect.objectContaining({
                    name: 'amount',
                    type: DimensionType.NUMBER,
                }),
            ]);
            expect(fixture.write.mock.calls).toEqual(
                empty
                    ? []
                    : [
                          [
                              [
                                  {
                                      category: 'Retail',
                                      amount: '42.25',
                                  },
                              ],
                          ],
                      ],
            );
            expect(await readdir(scratch)).toEqual([]);
        },
    );

    it('streams rows while the cache TTL lookup is pending', async () => {
        const fixture = buildService();
        const ttl = Promise.withResolvers<number>();
        fixture.projectModel.getEffectiveResultsCacheTtlSeconds.mockReturnValue(
            ttl.promise,
        );
        const execution = fixture.run();
        try {
            await vi.waitFor(() =>
                expect(fixture.write).toHaveBeenCalledOnce(),
            );
            expect(fixture.model.update).not.toHaveBeenCalled();
        } finally {
            ttl.resolve(3600);
            await execution;
        }
        expect(fixture.result()?.status).toBe(QueryHistoryStatus.READY);
    });

    it('describes and streams a pivot on the same locked connection', async () => {
        const fixture = buildService({
            compiledSql: 'SELECT category, amount FROM input',
            pivotConfiguration: {
                indexColumn: [
                    { reference: 'category', type: VizIndexType.CATEGORY },
                ],
                valuesColumns: [
                    {
                        reference: 'amount',
                        aggregation: VizAggregationOptions.SUM,
                    },
                ],
                groupByColumns: undefined,
                sortBy: undefined,
            },
        });
        const run = vi.spyOn(DuckDBConnection.prototype, 'run');
        const stream = vi.spyOn(DuckDBConnection.prototype, 'stream');
        await fixture.run();

        expect(fixture.result()).toMatchObject({
            status: QueryHistoryStatus.READY,
            total_row_count: 1,
            original_columns: {
                category: { type: DimensionType.STRING },
                amount: { type: DimensionType.NUMBER },
            },
        });
        expect(fixture.model.update).toHaveBeenCalledOnce();
        expect(stream).toHaveBeenCalledOnce();
        const describeIndex = run.mock.calls.findIndex(([sql]) =>
            sql.includes('DESCRIBE '),
        );
        const lockIndex = run.mock.calls.findIndex(
            ([sql]) => sql === 'SET lock_configuration = true;',
        );
        expect(lockIndex).toBeGreaterThanOrEqual(0);
        expect(describeIndex).toBeGreaterThan(lockIndex);
        expect(run.mock.contexts[describeIndex]).toBe(stream.mock.contexts[0]);
        expect(run.mock.contexts[lockIndex]).toBe(stream.mock.contexts[0]);
        expect(await readdir(scratch)).toEqual([]);
    });

    it('opens no httpfs or S3 secret and removes staging when execution errors', async () => {
        const fixture = buildService({
            compiledSql: 'SELECT missing_column FROM input',
        });
        const run = vi.spyOn(DuckDBConnection.prototype, 'run');
        const staged = vi.spyOn(
            fixture.composeEngineClient,
            'createLocalStagedExecutionWarehouseClient',
        );
        await fixture.run();

        expect(fixture.getDownloadStream).toHaveBeenCalledExactlyOnceWith(
            'upstream',
        );
        expect(staged).toHaveBeenCalledWith(
            expect.objectContaining({
                tempDir: expect.stringContaining(scratch),
                allowedPaths: [expect.stringContaining('0.jsonl')],
            }),
        );
        expect(run.mock.calls.map(([sql]) => sql).join('\n')).not.toMatch(
            /load httpfs|create (?:temporary )?secret/i,
        );
        expect(fixture.result()).toMatchObject({
            status: QueryHistoryStatus.ERROR,
            error: expect.stringContaining('missing_column'),
        });
        expect(await readdir(scratch)).toEqual([]);
    });

    it('submits the spec and producer in the initial insert after a single project lookup', async () => {
        const fixture = buildService();
        const dialect = new DuckdbWarehouseClient();
        vi.spyOn(
            fixture.composeEngineClient,
            'createExecutionWarehouseClient',
        ).mockReturnValue(dialect);

        await expect(
            fixture.service.executeAsyncComposeSqlQuery({
                account: buildAccount(),
                projectUuid: 'project',
                context,
                sql: 'SELECT amount FROM input',
                references: { input: upstream },
            }),
        ).resolves.toMatchObject({ queryUuid: uuid });

        expect(fixture.projectModel.getSummary).toHaveBeenCalledExactlyOnceWith(
            'project',
        );
        expect(fixture.model.create).toHaveBeenCalledExactlyOnceWith(
            expect.anything(),
            expect.objectContaining({
                duckdbExecution: expect.objectContaining({
                    references: { input: upstream },
                }),
                resultProducer: expect.objectContaining({
                    authMethod: 'session',
                    credentialOwner: { kind: 'derived' },
                }),
            }),
        );
        expect(fixture.model.setDuckdbExecution).not.toHaveBeenCalled();
        expect(fixture.model.recordResultProducer).not.toHaveBeenCalled();
        expect(
            fixture.model.updateStatusToQueued,
        ).toHaveBeenCalledExactlyOnceWith(uuid);
    });

    it('lands a result cache hit without downloading or creating a DuckDB client', async () => {
        const fixture = buildService();
        const fallback = vi.spyOn(
            fixture.composeEngineClient,
            'createExecutionWarehouseClient',
        );
        const createStaged = vi.spyOn(
            fixture.composeEngineClient,
            'createLocalStagedExecutionWarehouseClient',
        );
        const now = new Date();
        fixture.lookupCachedResultsFile.mockResolvedValue({
            cacheHit: true,
            cacheKey: 'prior-key',
            cacheGeneration: 0,
            totalRowCount: 1,
            fileName: 'prior-file',
            resultProducer: null,
            createdAt: now,
            updatedAt: now,
            expiresAt: new Date(now.getTime() + 3600_000),
            columns: upstreamHistory.columns,
            originalColumns: null,
            pivotTotalColumnCount: null,
            pivotValuesColumns: null,
        });

        await fixture.run();
        expect(
            fixture.model.getManyByQueryUuids,
        ).toHaveBeenCalledExactlyOnceWith([upstream]);
        expect(
            fixture.model.markDuckdbCacheHit,
        ).toHaveBeenCalledExactlyOnceWith(uuid);
        expect(fixture.result()).toMatchObject({
            status: QueryHistoryStatus.READY,
            results_file_name: 'prior-file',
        });
        expect(fixture.getDownloadStream).not.toHaveBeenCalled();
        expect(fallback).not.toHaveBeenCalled();
        expect(createStaged).not.toHaveBeenCalled();
    });

    it('wakes from a completion event without advancing the fallback timer', async () => {
        vi.useFakeTimers();
        const started = Date.now();
        const { service, model, notifier } = buildService();
        const pending = {
            ...upstreamHistory,
            status: QueryHistoryStatus.EXECUTING,
        };
        const recheck = Promise.withResolvers<void>();
        model.getManyByQueryUuids
            .mockResolvedValueOnce({ [upstream]: pending })
            .mockImplementationOnce(async () => {
                recheck.resolve();
                return { [upstream]: pending };
            });
        const completed = service['waitForQueryReferences']({
            projectUuid: 'project',
            references: { first: upstream, second: upstream },
            labelByTable: {},
        });

        await recheck.promise;
        notifier.notify(upstream);
        await expect(completed).resolves.toEqual({
            histories: { first: upstreamHistory, second: upstreamHistory },
            didWait: true,
        });
        expect(model.getManyByQueryUuids.mock.calls).toEqual([
            [[upstream]],
            [[upstream]],
            [[upstream]],
        ]);
        expect(model.pollForQueryCompletion).not.toHaveBeenCalled();
        expect(Date.now()).toBe(started);
    });

    it.each([false, true])(
        'matches legacy rows and cache keys and preserves streamed types (empty=%s)',
        async (empty) => {
            const query = {
                compiledSql: `SELECT * FROM input${empty ? ' WHERE false' : ''}`,
            };
            const optimized = buildService(query);
            await optimized.run();
            expect(optimized.result()?.status).toBe(QueryHistoryStatus.READY);

            vi.stubEnv('COMPOSER_DUCKDB_OPT_DISABLE', 'all');
            const legacy = buildService(query);
            const upstreamFile = join(scratch, 'upstream.jsonl');
            await writeFile(upstreamFile, contents);
            const legacyClient = DuckdbWarehouseClient.createForPreAggregate(
                {
                    type: 'duckdb_local_files',
                    tempDir: scratch,
                    allowedPaths: [upstreamFile],
                },
                { useStandbyPool: false },
            );
            const stream = legacyClient.streamQuery.bind(legacyClient);
            const legacyStream = vi
                .spyOn(legacyClient, 'streamQuery')
                .mockImplementation((sql, callback, options) =>
                    stream(
                        sql.replaceAll(
                            's3://results/upstream.jsonl',
                            upstreamFile,
                        ),
                        callback,
                        options,
                    ),
                );
            vi.spyOn(
                legacy.composeEngineClient,
                'createExecutionWarehouseClient',
            ).mockReturnValue(legacyClient);
            await legacy.run();

            expect(legacyStream).toHaveBeenCalledTimes(2);
            expect(legacyStream.mock.calls[0][0]).toMatch(/^DESCRIBE /);
            expect(legacy.getDownloadStream).not.toHaveBeenCalled();
            expect(legacy.model.getManyByQueryUuids).not.toHaveBeenCalled();
            expect(legacy.model.pollForQueryCompletion).toHaveBeenCalledOnce();
            expect(legacy.model.claimQueuedDuckdbQuery).not.toHaveBeenCalled();
            expect(legacy.model.updateStatusToExecuting).toHaveBeenCalledOnce();
            expect(legacy.model.update).toHaveBeenCalledTimes(2);
            expect(legacy.projectModel.getSummary).toHaveBeenCalledOnce();
            expect(legacy.write.mock.calls).toEqual(optimized.write.mock.calls);
            expect(legacy.result()).toMatchObject({
                status: QueryHistoryStatus.READY,
                total_row_count: optimized.result()!.total_row_count,
                original_columns: optimized.result()!.original_columns,
            });
            expect(legacy.result()!.columns).toEqual(
                empty ? {} : optimized.result()!.columns,
            );
            expect(legacy.model.update.mock.calls[0][2]).toMatchObject({
                cache_key: optimized.result()!.cache_key,
                compiled_sql: optimized.result()!.compiled_sql,
                fields: optimized.result()!.fields,
            });
        },
    );
});
