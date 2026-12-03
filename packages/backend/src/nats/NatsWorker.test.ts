import { type QueryHistory } from '@lightdash/common';
import { StringCodec, type JsMsg } from 'nats';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type NatsClient } from '../clients/NatsClient';
import Logger from '../logging/logger';
import { type QueryHistoryModel } from '../models/QueryHistoryModel/QueryHistoryModel';
import { type AsyncQueryService } from '../services/AsyncQueryService/AsyncQueryService';
import { registerPreAggregateStream, STREAM_CONFIGS } from './natsConfig';
import { NatsWorker } from './NatsWorker';

const codec = StringCodec();

const jobMessage = (subject: string): JsMsg =>
    ({
        subject,
        info: { deliveryCount: 1 },
        data: codec.encode(
            JSON.stringify({
                jobId: 'job-1',
                payload: { queryUuid: 'query-1' },
            }),
        ),
        ack: vi.fn(),
        nak: vi.fn(),
        term: vi.fn(),
        working: vi.fn(),
    }) as unknown as JsMsg;

describe('NatsWorker subject dispatch', () => {
    const asyncQueryService = {
        runAsyncWarehouseQueryFromHistory: vi.fn(async () => true),
        runAsyncDuckdbQueryFromHistory: vi.fn(async () => true),
        runAsyncExternalSourceQueryFromHistory: vi.fn(async () => true),
        markClaimedQueryAsErrored: vi.fn(async () => undefined),
        runAsyncPreAggregateQueryFromHistory: vi.fn(async () => true),
    };
    const queryHistoryModel = {
        claimQueuedDuckdbQuery: vi.fn(),
        getByQueryUuid: vi.fn<() => Promise<QueryHistory | undefined>>(
            async () => undefined,
        ),
        updateUnclaimedQueryToError: vi.fn<() => Promise<number>>(
            async () => 1,
        ),
    };

    const buildWorker = (
        overrides: Partial<ConstructorParameters<typeof NatsWorker>[0]> = {},
    ) =>
        new NatsWorker({
            natsClient: {} as NatsClient,
            asyncQueryService:
                asyncQueryService as unknown as AsyncQueryService,
            queryHistoryModel:
                queryHistoryModel as unknown as QueryHistoryModel,
            streams: [],
            workerConcurrency: 1,
            ...overrides,
        });

    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(Logger, 'warn');
        vi.spyOn(Logger, 'error');
        queryHistoryModel.getByQueryUuid.mockResolvedValue(undefined);
        queryHistoryModel.updateUnclaimedQueryToError.mockResolvedValue(1);
        registerPreAggregateStream();
    });

    it('logs redelivery before processing the job', async () => {
        const message = jobMessage(STREAM_CONFIGS.warehouse.subjects.query);
        Object.assign(message.info, { deliveryCount: 2 });
        await buildWorker().handleMessage(message);
        expect(Logger.warn).toHaveBeenCalledWith(
            'NATS query message redelivered',
            {
                queryUuid: 'query-1',
                deliveryCount: 2,
                reason: 'unknown',
            },
        );
        expect(message.ack).toHaveBeenCalledOnce();
    });

    it('logs an unclaimed job termination', async () => {
        const message = jobMessage(STREAM_CONFIGS.warehouse.subjects.query);
        asyncQueryService.runAsyncWarehouseQueryFromHistory.mockResolvedValueOnce(
            false,
        );
        await buildWorker().handleMessage(message);
        expect(Logger.warn).toHaveBeenCalledWith(
            'NATS query message disposition',
            {
                queryUuid: 'query-1',
                deliveryCount: 1,
                action: 'term',
                reason: 'not claimed',
            },
        );
        expect(message.term).toHaveBeenCalledOnce();
    });

    it('logs invalid message termination without its contents', async () => {
        const message = jobMessage(STREAM_CONFIGS.warehouse.subjects.query);
        message.data = codec.encode('{');
        await buildWorker().handleMessage(message);
        expect(Logger.warn).toHaveBeenCalledWith(
            'NATS query message disposition',
            {
                queryUuid: null,
                deliveryCount: 1,
                action: 'term',
                reason: 'invalid message',
            },
        );
        expect(message.term).toHaveBeenCalledOnce();
    });

    it('does not log redelivery for a first delivery', async () => {
        await buildWorker().handleMessage(
            jobMessage(STREAM_CONFIGS.warehouse.subjects.query),
        );
        expect(Logger.warn).not.toHaveBeenCalled();
    });

    it('runs a DuckDB job published on the dedicated DuckDB stream', async () => {
        const message = jobMessage(STREAM_CONFIGS.duckdb.subjects.query);

        await buildWorker().handleMessage(message, 'worker-1');

        expect(
            asyncQueryService.runAsyncDuckdbQueryFromHistory,
        ).toHaveBeenCalledWith('query-1', 'worker-1', undefined);
        expect(queryHistoryModel.getByQueryUuid).not.toHaveBeenCalled();
        expect(message.ack).toHaveBeenCalled();
    });

    it.each([
        ['dedicated DuckDB', () => STREAM_CONFIGS.duckdb.subjects],
        ['pre-aggregate', () => STREAM_CONFIGS['pre-aggregate'].subjects],
    ])(
        'runs an external source job from the %s stream on its own runner',
        async (_, subjects) => {
            const message = jobMessage(subjects().externalSource);

            await buildWorker().handleMessage(message, 'worker-1');

            expect(
                asyncQueryService.runAsyncExternalSourceQueryFromHistory,
            ).toHaveBeenCalledWith('query-1', 'worker-1', undefined);
            expect(
                asyncQueryService.runAsyncDuckdbQueryFromHistory,
            ).not.toHaveBeenCalled();
            expect(message.ack).toHaveBeenCalled();
        },
    );

    it('fails the query and drops the job when it has no runner for the subject', async () => {
        const message = jobMessage('pre_aggregate.not_a_subject.jobs');

        await buildWorker().handleMessage(message, 'worker-1');

        expect(
            asyncQueryService.markClaimedQueryAsErrored,
        ).toHaveBeenCalledWith(
            'query-1',
            expect.stringContaining('cannot run'),
        );
        expect(Logger.warn).toHaveBeenCalledWith(
            'NATS query message disposition',
            {
                queryUuid: 'query-1',
                action: 'term',
                deliveryCount: 1,
                reason: 'unexpected subject',
            },
        );
        expect(message.term).toHaveBeenCalled();
        expect(message.ack).not.toHaveBeenCalled();
    });

    it('runs a DuckDB job that rode the pre-aggregate stream', async () => {
        const message = jobMessage(
            STREAM_CONFIGS['pre-aggregate'].subjects.duckdb,
        );

        await buildWorker().handleMessage(message, 'worker-1');

        expect(
            asyncQueryService.runAsyncDuckdbQueryFromHistory,
        ).toHaveBeenCalledWith('query-1', 'worker-1', undefined);
        expect(
            asyncQueryService.runAsyncPreAggregateQueryFromHistory,
        ).not.toHaveBeenCalled();
        expect(queryHistoryModel.getByQueryUuid).not.toHaveBeenCalled();
        expect(message.ack).toHaveBeenCalled();
    });

    it.each([
        { stream: 'pre-aggregate', concurrency: 1, disabled: '', loops: 25 },
        { stream: 'duckdb', concurrency: 10, disabled: '', loops: 40 },
        { stream: 'duckdb', concurrency: 1, disabled: 'all', loops: 1 },
        { stream: 'warehouse', concurrency: 1, disabled: '', loops: 1 },
    ] as const)(
        'starts $loops $stream fetch loops at concurrency $concurrency (disabled=$disabled)',
        async ({ stream, concurrency, disabled, loops }) => {
            vi.stubEnv('COMPOSER_DUCKDB_OPT_DISABLE', disabled);
            const messages = Promise.withResolvers<JsMsg[]>();
            const fetch = vi.fn(() => messages.promise);
            const natsClient = {
                jetstream: () => ({
                    consumers: { get: async () => ({ fetch }) },
                }),
            };
            const worker = buildWorker({
                natsClient: natsClient as unknown as NatsClient,
                streams: [stream],
                workerConcurrency: concurrency,
            });

            await worker.run();
            try {
                expect(fetch).toHaveBeenCalledTimes(loops);
            } finally {
                const stopped = worker.stop();
                messages.resolve([]);
                await stopped;
                vi.unstubAllEnvs();
            }
        },
    );

    it('keeps materializations capped while a DuckDB query runs', async () => {
        const { subjects } = STREAM_CONFIGS['pre-aggregate'];
        const worker = buildWorker();
        const first = Promise.withResolvers<boolean>();
        asyncQueryService.runAsyncWarehouseQueryFromHistory.mockReturnValueOnce(
            first.promise,
        );
        const materialization = worker.handleMessage(
            jobMessage(subjects.materialization),
        );
        const queued = worker.handleMessage(
            jobMessage(subjects.materialization),
        );

        try {
            const duckdb = jobMessage(subjects.duckdb);
            await worker.handleMessage(duckdb);
            expect(duckdb.ack).toHaveBeenCalledOnce();
            await vi.waitFor(() =>
                expect(
                    asyncQueryService.runAsyncWarehouseQueryFromHistory,
                ).toHaveBeenCalledOnce(),
            );
        } finally {
            first.resolve(true);
            await Promise.all([materialization, queued]);
        }
        expect(
            asyncQueryService.runAsyncWarehouseQueryFromHistory,
        ).toHaveBeenCalledTimes(2);
    });

    it.each(['warehouse', 'duckdb', 'pre-aggregate'] as const)(
        'fails a %s query that failed before its claim and terminates the job',
        async (kind) => {
            const message = jobMessage(STREAM_CONFIGS[kind].subjects.query);
            const runner = {
                warehouse: asyncQueryService.runAsyncWarehouseQueryFromHistory,
                duckdb: asyncQueryService.runAsyncDuckdbQueryFromHistory,
                'pre-aggregate':
                    asyncQueryService.runAsyncPreAggregateQueryFromHistory,
            }[kind];
            runner.mockRejectedValueOnce(new Error('pool acquire timeout'));
            await buildWorker().handleMessage(message, 'worker-1');
            expect(
                queryHistoryModel.updateUnclaimedQueryToError,
            ).toHaveBeenCalledExactlyOnceWith(
                'query-1',
                'This query failed to start. Try again.',
            );
            expect(Logger.warn).toHaveBeenCalledWith(
                'NATS query message disposition',
                {
                    queryUuid: 'query-1',
                    action: 'term',
                    deliveryCount: 1,
                    reason: 'Error',
                },
            );
            expect(message.term).toHaveBeenCalledOnce();
            expect(message.nak).not.toHaveBeenCalled();
        },
    );

    describe('when the status write does not land', () => {
        beforeEach(() => {
            asyncQueryService.runAsyncWarehouseQueryFromHistory.mockRejectedValueOnce(
                new Error('pool acquire timeout'),
            );
        });

        it('logs the stranded query after one attempt and still terminates the job', async () => {
            queryHistoryModel.updateUnclaimedQueryToError.mockRejectedValue(
                new Error('database unreachable'),
            );
            const message = jobMessage(STREAM_CONFIGS.warehouse.subjects.query);

            await buildWorker().handleMessage(message, 'worker-1');

            expect(
                queryHistoryModel.updateUnclaimedQueryToError,
            ).toHaveBeenCalledOnce();
            expect(Logger.error).toHaveBeenCalledWith(
                'NATS query status write failed',
                { queryUuid: 'query-1', error: 'database unreachable' },
            );
            expect(message.term).toHaveBeenCalledOnce();
            expect(message.nak).not.toHaveBeenCalled();
        });

        it('keeps the delivery in progress while the write waits', async () => {
            vi.useFakeTimers();
            const write = Promise.withResolvers<number>();
            queryHistoryModel.updateUnclaimedQueryToError.mockReturnValueOnce(
                write.promise,
            );
            const message = jobMessage(STREAM_CONFIGS.warehouse.subjects.query);

            const handled = buildWorker().handleMessage(message, 'worker-1');
            await vi.advanceTimersByTimeAsync(12_000);

            expect(message.working).toHaveBeenCalledTimes(2);
            expect(message.term).not.toHaveBeenCalled();

            write.resolve(1);
            await handled;
            vi.useRealTimers();

            expect(message.term).toHaveBeenCalledOnce();
        });
    });

    it('terminates a job on a subject it does not know', async () => {
        const message = jobMessage('pre_aggregate.unknown.jobs');

        await buildWorker().handleMessage(message, 'worker-1');

        expect(
            asyncQueryService.runAsyncDuckdbQueryFromHistory,
        ).not.toHaveBeenCalled();
        expect(message.term).toHaveBeenCalled();
    });
});
