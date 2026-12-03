import { getErrorMessage, QueryExecutionContext } from '@lightdash/common';
import { trace } from '@opentelemetry/api';
import * as Sentry from '@sentry/node';
import { StringCodec, type Consumer, type JsMsg } from 'nats';
import pLimit from 'p-limit';
import { z } from 'zod';
import { type NatsClient } from '../clients/NatsClient';
import Logger from '../logging/logger';
import { type QueryHistoryModel } from '../models/QueryHistoryModel/QueryHistoryModel';
import {
    noopOrganizationNameResolver,
    type OrganizationNameResolver,
} from '../sentry/organizationNameResolver';
import { type AsyncQueryService } from '../services/AsyncQueryService/AsyncQueryService';
import { isComposerDuckdbOptEnabled } from '../services/AsyncQueryService/composerDuckdbOptimizations';
import type { QueryCompletionNotifier } from '../services/AsyncQueryService/QueryCompletionNotifier';
import { continueTrace, traceSpan } from '../tracing/tracing';
import { startEventLoopStallDetector } from './eventLoopStallDetector';
import {
    STREAM_CONFIGS,
    type AsyncQueryJobPayload,
    type NatsTraceProperties,
    type NatsWorkerStream,
    type StreamConfig,
} from './natsConfig';

const asyncQueryTagsSchema = z
    .object({
        query_context: z.enum(QueryExecutionContext),
    })
    .catchall(z.string());

const asyncQueryPayloadSchema: z.ZodType<AsyncQueryJobPayload> = z.object({
    queryUuid: z.string().min(1),
    queryTags: asyncQueryTagsSchema.optional(),
});

const asyncQueryEnvelopeSchema = z.object({
    jobId: z.string().min(1),
    payload: asyncQueryPayloadSchema,
    traceHeader: z.string().optional(),
    baggageHeader: z.string().optional(),
    otelTraceparent: z.string().optional(),
    otelBaggage: z.string().optional(),
    sentryMessageId: z.string().optional(),
});

type ParsedMessage = {
    jobId?: string;
    payload: AsyncQueryJobPayload;
    trace: NatsTraceProperties;
};

type NatsWorkerArgs = {
    natsClient: NatsClient;
    asyncQueryService: AsyncQueryService;
    queryHistoryModel: QueryHistoryModel;
    streams: NatsWorkerStream[];
    workerConcurrency: number;
    duckdbWaitHeadroom?: number;
    queryCompletionNotifier?: QueryCompletionNotifier;
    resolveOrganizationName?: OrganizationNameResolver;
};

const FETCH_EXPIRES_MS = 30 * 1000;
const ACK_PROGRESS_INTERVAL_MS = 5 * 1000;
const UNCLAIMED_QUERY_ERROR = 'This query failed to start. Try again.';

const isDuckdbQuerySubject = (subject: string) =>
    subject === STREAM_CONFIGS.duckdb.subjects.query ||
    subject === STREAM_CONFIGS['pre-aggregate']?.subjects.duckdb;

export class NatsWorker {
    private readonly asyncQueryService: AsyncQueryService;

    private readonly natsClient: NatsClient;

    private readonly queryHistoryModel: QueryHistoryModel;

    private readonly codec = StringCodec();

    private readonly activeConfigs: StreamConfig[];

    private consumePromise: Promise<void> | undefined;

    private readonly workerConcurrency: number;

    private readonly duckdbWaitHeadroom: number;

    private readonly queryCompletionNotifier?: QueryCompletionNotifier;

    private readonly runMaterialization: ReturnType<typeof pLimit>;

    private readonly resolveOrganizationName: OrganizationNameResolver;

    private readonly runningQueries = new Map<symbol, string>();

    public isRunning = false;

    public async isHealthy(): Promise<boolean> {
        if (!this.isRunning) return false;
        return this.natsClient.isHealthy();
    }

    constructor(args: NatsWorkerArgs) {
        this.natsClient = args.natsClient;
        this.asyncQueryService = args.asyncQueryService;
        this.queryHistoryModel = args.queryHistoryModel;
        this.workerConcurrency = args.workerConcurrency;
        this.duckdbWaitHeadroom =
            args.duckdbWaitHeadroom ??
            (isComposerDuckdbOptEnabled('event_wait')
                ? Math.max(args.workerConcurrency * 3, 24)
                : 0);
        this.queryCompletionNotifier = args.queryCompletionNotifier;
        this.runMaterialization = pLimit(this.workerConcurrency);
        this.resolveOrganizationName =
            args.resolveOrganizationName ?? noopOrganizationNameResolver;
        this.activeConfigs = args.streams
            .filter((s) => STREAM_CONFIGS[s] !== undefined)
            .map((s) => STREAM_CONFIGS[s]);
    }

    public async run(): Promise<void> {
        // Streams and consumers are ensured during NatsWorkerApp startup.
        const jetStream = this.natsClient.jetstream();
        this.isRunning = true;

        const workerLoops = (
            await Promise.all(
                this.activeConfigs.map(async (config) => {
                    const consumer = await jetStream.consumers.get(
                        config.streamName,
                        config.durableName,
                    );

                    const headroom =
                        config === STREAM_CONFIGS['pre-aggregate'] ||
                        config === STREAM_CONFIGS.duckdb
                            ? this.duckdbWaitHeadroom
                            : 0;
                    return Array.from(
                        { length: this.workerConcurrency + headroom },
                        (_, i) =>
                            this.spawnWorkerLoop(
                                consumer,
                                `${config.durableName}-${i + 1}`,
                            ),
                    );
                }),
            )
        ).flat();

        const streamNames = this.activeConfigs.map((c) => c.streamName);
        Logger.info(
            `NATS worker started. streams=${streamNames.join(',')}, concurrency=${this.workerConcurrency}`,
        );

        const stopStallDetector = startEventLoopStallDetector(() => [
            ...new Set(this.runningQueries.values()),
        ]);
        this.consumePromise = Promise.allSettled(workerLoops)
            .then(() => undefined)
            .finally(() => {
                stopStallDetector();
                this.isRunning = false;
            });
    }

    public async stop(): Promise<void> {
        this.isRunning = false;
        await this.consumePromise;
    }

    public async handleMessage(
        message: JsMsg,
        workerId?: string,
    ): Promise<void> {
        const workerLabel = workerId ?? 'unknown';
        const parsed = this.parseMessage(message);
        const queryUuid = parsed?.payload.queryUuid ?? null;
        if (message.info.deliveryCount > 1) {
            Logger.warn('NATS query message redelivered', {
                queryUuid,
                deliveryCount: message.info.deliveryCount,
                reason: 'unknown',
            });
        }

        const runQuery = this.getQueryRunner(message.subject);
        if (!runQuery) {
            Logger.error(
                `Worker ${workerLabel} received async query job on unexpected subject "${message.subject}"`,
            );
            // The job is delivered once, so fail the row rather than leave it queued
            if (queryUuid) {
                await this.asyncQueryService
                    .markClaimedQueryAsErrored(
                        queryUuid,
                        'The worker that received this query cannot run it yet. Try again shortly.',
                    )
                    .catch(() => undefined);
            }
            NatsWorker.logMessageAction(
                message,
                queryUuid,
                'term',
                'unexpected subject',
            );
            message.term();
            return;
        }

        const runId = Symbol('query run');
        if (queryUuid) this.runningQueries.set(runId, queryUuid);
        try {
            await this.handleQueryMessage(
                message,
                workerLabel,
                runQuery,
                parsed,
            );
        } finally {
            this.runningQueries.delete(runId);
        }
    }

    private static logMessageAction(
        message: JsMsg,
        queryUuid: string | null,
        action: 'term',
        reason: string,
    ): void {
        Logger.warn('NATS query message disposition', {
            queryUuid,
            action,
            deliveryCount: message.info.deliveryCount,
            reason,
        });
    }

    private getQueryRunner(
        subject: string,
    ):
        | ((
              queryUuid: string,
              worker: string,
              queryTags?: AsyncQueryJobPayload['queryTags'],
          ) => Promise<boolean>)
        | null {
        if (subject === STREAM_CONFIGS.warehouse.subjects.query) {
            return (queryUuid, worker, queryTags) =>
                this.asyncQueryService.runAsyncWarehouseQueryFromHistory(
                    queryUuid,
                    worker,
                    queryTags,
                );
        }

        const preAgg = STREAM_CONFIGS['pre-aggregate'];
        if (isDuckdbQuerySubject(subject)) {
            return (queryUuid, worker, queryTags) =>
                this.asyncQueryService.runAsyncDuckdbQueryFromHistory(
                    queryUuid,
                    worker,
                    queryTags,
                );
        }

        if (
            subject === STREAM_CONFIGS.duckdb.subjects.externalSource ||
            (preAgg && subject === preAgg.subjects.externalSource)
        ) {
            return (queryUuid, worker, queryTags) =>
                this.asyncQueryService.runAsyncExternalSourceQueryFromHistory(
                    queryUuid,
                    worker,
                    queryTags,
                );
        }

        if (preAgg && subject === preAgg.subjects.query) {
            return (queryUuid, worker, queryTags) =>
                this.asyncQueryService.runAsyncPreAggregateQueryFromHistory(
                    queryUuid,
                    worker,
                    queryTags,
                );
        }

        if (preAgg && subject === preAgg.subjects.materialization) {
            return (queryUuid, worker, queryTags) =>
                this.asyncQueryService.runAsyncWarehouseQueryFromHistory(
                    queryUuid,
                    worker,
                    queryTags,
                );
        }

        return null;
    }

    private async handleQueryMessage(
        message: JsMsg,
        workerLabel: string,
        runQuery: (
            queryUuid: string,
            worker: string,
            queryTags?: AsyncQueryJobPayload['queryTags'],
        ) => Promise<boolean>,
        parsed: ParsedMessage | null,
    ): Promise<void> {
        if (!parsed) {
            NatsWorker.logMessageAction(
                message,
                null,
                'term',
                'invalid message',
            );
            message.term();
            return;
        }

        const jobMetadata = {
            jobId: parsed.jobId,
            queryUuid: parsed.payload.queryUuid,
            subject: message.subject,
        };

        Logger.info(
            `Worker ${workerLabel} started query job ${parsed.jobId ?? '<unknown>'} on ${message.subject}`,
            jobMetadata,
        );

        try {
            const run = () =>
                continueTrace(
                    {
                        sentryTrace: parsed.trace.traceHeader,
                        traceparent: parsed.trace.otelTraceparent,
                        baggage:
                            parsed.trace.otelBaggage ??
                            parsed.trace.baggageHeader,
                    },
                    () =>
                        Sentry.withIsolationScope(() =>
                            traceSpan(
                                {
                                    op: 'queue.process',
                                    name: 'queue_consumer',
                                    attributes: {
                                        'messaging.message.id':
                                            parsed.jobId ?? '',
                                        'messaging.destination.name':
                                            message.subject,
                                        'lightdash.queryUuid':
                                            parsed.payload.queryUuid,
                                    },
                                },
                                async () => {
                                    if (
                                        !isDuckdbQuerySubject(
                                            message.subject,
                                        ) ||
                                        !isComposerDuckdbOptEnabled(
                                            'db_collapse',
                                        ) ||
                                        typeof this.queryHistoryModel
                                            .claimQueuedDuckdbQuery !==
                                            'function'
                                    ) {
                                        await this.applyQuerySentryContext(
                                            parsed.payload.queryUuid,
                                        );
                                    }
                                    return runQuery(
                                        parsed.payload.queryUuid,
                                        workerLabel,
                                        parsed.payload.queryTags,
                                    );
                                },
                            ),
                        ),
                );
            const didRun = await NatsWorker.runWithAckProgress(message, () =>
                message.subject ===
                STREAM_CONFIGS['pre-aggregate']?.subjects.materialization
                    ? this.runMaterialization(run)
                    : run(),
            );

            if (!didRun) {
                NatsWorker.logMessageAction(
                    message,
                    parsed.payload.queryUuid,
                    'term',
                    'not claimed',
                );
                message.term();
                return;
            }

            message.ack();
            Logger.info(
                `Worker ${workerLabel} completed query job ${parsed.jobId ?? '<unknown>'} on ${message.subject}`,
                jobMetadata,
            );
        } catch (error) {
            Logger.error(
                `Worker ${workerLabel} failed query job ${parsed.jobId ?? '<unknown>'} on ${message.subject}: ${getErrorMessage(error)}`,
                { error, ...jobMetadata },
            );
            // The consumer delivers once, so a query failed before its claim would stay queued
            await NatsWorker.runWithAckProgress(message, () =>
                this.failUnclaimedQuery(parsed.payload.queryUuid),
            );
            NatsWorker.logMessageAction(
                message,
                parsed.payload.queryUuid,
                'term',
                error instanceof Error ? error.name : 'unknown error',
            );
            message.term();
        }
    }

    // One attempt: a retry would hold this worker loop while the database is unreachable
    private async failUnclaimedQuery(queryUuid: string): Promise<void> {
        try {
            const updated =
                await this.queryHistoryModel.updateUnclaimedQueryToError(
                    queryUuid,
                    UNCLAIMED_QUERY_ERROR,
                );
            if (updated > 0 && isComposerDuckdbOptEnabled('event_wait')) {
                this.queryCompletionNotifier?.notify(queryUuid);
            }
        } catch (error) {
            Logger.error('NATS query status write failed', {
                queryUuid,
                error: getErrorMessage(error),
            });
        }
    }

    private async spawnWorkerLoop(
        consumer: Consumer,
        workerId: string,
    ): Promise<void> {
        Logger.info(
            `Async query worker ${workerId} spawned (concurrency=${this.workerConcurrency})`,
        );

        while (this.isRunning) {
            try {
                // eslint-disable-next-line no-await-in-loop -- intentionally sequential: fetch one message, process it, repeat
                const messages = await consumer.fetch({
                    max_messages: 1,
                    expires: FETCH_EXPIRES_MS,
                });
                // eslint-disable-next-line no-await-in-loop
                for await (const message of messages) {
                    await this.handleMessage(message, workerId); // eslint-disable-line no-await-in-loop
                }
            } catch (error) {
                if (!this.isRunning) break;
                Logger.error(
                    `Async query worker ${workerId} fetch error`,
                    error,
                );
            }
        }

        Logger.info(`Async query worker ${workerId} stopped`);
    }

    private parseMessage(message: JsMsg): ParsedMessage | null {
        try {
            const raw = JSON.parse(this.codec.decode(message.data)) as unknown;

            const parsedEnvelope = asyncQueryEnvelopeSchema.safeParse(raw);
            if (parsedEnvelope.success) {
                const value = parsedEnvelope.data;
                return {
                    jobId: value.jobId,
                    payload: value.payload,
                    trace: {
                        traceHeader: value.traceHeader,
                        baggageHeader: value.baggageHeader,
                        otelTraceparent: value.otelTraceparent,
                        otelBaggage: value.otelBaggage,
                        sentryMessageId: value.sentryMessageId,
                    },
                };
            }

            Logger.error(
                `Invalid async query message for subject "${message.subject}"`,
                parsedEnvelope.error,
            );
            return null;
        } catch (error) {
            Logger.error(
                `Unable to parse async query message for subject "${message.subject}"`,
                error,
            );
            return null;
        }
    }

    private async applyQuerySentryContext(queryUuid: string): Promise<void> {
        try {
            const queryHistory =
                await this.queryHistoryModel.getByQueryUuid(queryUuid);
            if (!queryHistory) return;

            const { organizationUuid, createdByUserUuid } = queryHistory;

            const organizationName = organizationUuid
                ? await this.resolveOrganizationName(organizationUuid).catch(
                      () => undefined,
                  )
                : undefined;

            if (createdByUserUuid) {
                Sentry.setUser({
                    id: createdByUserUuid,
                    organization: organizationUuid,
                });
            }

            Sentry.setTags({
                ...(organizationUuid && {
                    'organization.uuid': organizationUuid,
                }),
                ...(organizationName && {
                    'organization.name': organizationName,
                }),
            });

            // Sentry tags are error-scope only; stamp the same attribution on
            // the queue_consumer span so it's queryable in the trace backend.
            trace.getActiveSpan()?.setAttributes({
                ...(createdByUserUuid && { 'user.uuid': createdByUserUuid }),
                ...(organizationUuid && {
                    'organization.uuid': organizationUuid,
                }),
                ...(organizationName && {
                    'organization.name': organizationName,
                }),
            });
        } catch (error) {
            Logger.debug(
                `Failed to enrich Sentry context for query ${queryUuid}: ${getErrorMessage(error)}`,
            );
        }
    }

    static async runWithAckProgress<T>(
        message: JsMsg,
        handler: () => Promise<T>,
    ): Promise<T> {
        const interval = setInterval(() => {
            message.working();
        }, ACK_PROGRESS_INTERVAL_MS);

        try {
            return await handler();
        } finally {
            clearInterval(interval);
        }
    }
}
