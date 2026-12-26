import { Ability, subject } from '@casl/ability';
import {
    AgentActorSurface,
    AgentCapability,
    AiAccessRefusalReason,
    AiAccessRefusedError,
    ChartType,
    DashboardTileTypes,
    DimensionType,
    DownloadFileType,
    FeatureFlags,
    FeatureNotEnabledError,
    FieldReferenceError,
    FieldType,
    FilterOperator,
    ForbiddenError,
    GoogleSheetsQuotaError,
    GoogleSheetsSupersededError,
    GoogleSheetsTransientError,
    InvalidUser,
    LightdashPage,
    MAX_DELIVERY_QUERIES,
    MetricType,
    NotEnoughResults,
    PartialFailureType,
    PersistentDownloadFileAccessMode,
    QueryExecutionContext,
    QueryHistoryStatus,
    QuerySourceType,
    RequestMethod,
    SchedulerFormat,
    SchedulerJobStatus,
    SchedulerResourceType,
    sleep,
    ThresholdOperator,
    UnexpectedGoogleSheetsError,
    VizAggregationOptions,
    VizIndexType,
    WarehouseConnectionError,
    WarehouseQueryError,
    XlsxExportContent,
    type Account,
    type CapturedQuery,
    type CompileProjectPayload,
    type CreateSchedulerAndTargets,
    type DashboardParameterControl,
    type DashboardParameters,
    type DashboardScheduler,
    type DeliveryCaptureManifest,
    type DownloadAsyncQueryResultsPayload,
    type EmailNotificationPayload,
    type ExportContentPayload,
    type ExportDocumentPdfPayload,
    type Filters,
    type GsheetsNotificationPayload,
    type LearnSandboxCommandPayload,
    type MetricQuery,
    type NotificationPayloadBase,
    type ParameterInteractivityOptions,
    type ParametersValuesMap,
    type PossibleAbilities,
    type ReadyQueryResultsPage,
    type ScheduledDeliveryPayload,
    type SchedulerAndTargets,
    type SchedulerIndexCatalogJobPayload,
    type SendNowScheduler,
    type UploadGsheetPayload,
} from '@lightdash/common';
import {
    SNOWFLAKE_PRIVATE_KEY_UNREADABLE_MESSAGE,
    SnowflakePrivateKeyError,
} from '@lightdash/warehouses';
import ExecutionContext from 'node-execution-context';
import { writeFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import type { Mock } from 'vitest';
import { analyticsMock } from '../analytics/LightdashAnalytics.mock';
import { fromJwt, fromSession } from '../auth/account';
import {
    buildAccount,
    defaultSessionUser,
    defaultUserAttributes,
} from '../auth/account/account.mock';
import { managedExecutionFixture } from '../auth/agentConnectionGrants/managedExecution.mock';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import { PreAggregateMaterializationService } from '../ee/services/PreAggregateMaterializationService/PreAggregateMaterializationService';
import type { ExecutionContextInfo } from '../logging/winston';
import { QueryPollingTimeoutError } from '../models/QueryHistoryModel/QueryHistoryModel';
import { AGENT_SUMMARY_REFUSED_MESSAGE } from '../services/AgentPermissionService/agentWorkAuthority';
import {
    agentExecutionContext,
    createAgentExecutionContext,
} from '../services/AiAccessService/agentExecutionContext';
import { WorkbookExportHelper } from '../services/ExcelService/WorkbookExportHelper';
import { user as projectUser } from '../services/ProjectService/ProjectService.mock';
import { SchedulerDeliveryError } from './SchedulerDeliveryError';
import SchedulerTask, {
    buildItemMapFromColumns,
    buildSchedulerLogContext,
    computeGsheetsPacingDelayMs,
    dedupeArtifactFilename,
    GSHEET_UPLOAD_MAX_ATTEMPTS,
    GSHEET_UPLOAD_QUOTA_BRIDGE_SCHEDULE_MS,
    GSHEETS_WRITES_PER_APP_ITEM,
    GSHEETS_WRITES_PER_MINUTE_BUDGET,
    processSequentiallyWithPacing,
    retryTransientGoogleSheetsWrite,
    setSchedulerJobLogContext,
} from './SchedulerTask';
import {
    resultsWithOneRow,
    resultsWithTwoDecreasingRows,
    resultsWithTwoIncreasingRows,
    thresholdIncreasedByMock,
    thresholdLessThanMock,
} from './SchedulerTask.mock';

vi.mock('@lightdash/common', async () => ({
    ...(await vi.importActual<typeof import('@lightdash/common')>(
        '@lightdash/common',
    )),
    // Skip real backoff delays so the retry loop runs instantly.
    sleep: vi.fn().mockResolvedValue(undefined),
}));

describe('buildSchedulerLogContext', () => {
    it('returns null when no attribution fields are set', () => {
        expect(buildSchedulerLogContext({})).toBeNull();
    });

    it('returns null when only nullish values are passed', () => {
        expect(
            buildSchedulerLogContext({
                jobId: undefined,
                savedSqlUuid: null,
            }),
        ).toBeNull();
    });

    it('includes only populated fields', () => {
        expect(
            buildSchedulerLogContext({
                jobId: 'job-1',
                schedulerUuid: 'sched-1',
            }),
        ).toEqual({
            job_id: 'job-1',
            scheduler_uuid: 'sched-1',
        });
    });

    it('stringifies a jobId that arrives as a BigInt at runtime', () => {
        expect(
            buildSchedulerLogContext({
                jobId: BigInt(4482031),
            }),
        ).toEqual({ job_id: '4482031' });
    });

    it('omits a null savedSqlUuid', () => {
        expect(
            buildSchedulerLogContext({
                jobId: 'job-1',
                savedSqlUuid: null,
            }),
        ).toEqual({ job_id: 'job-1' });
    });
});

describe('setSchedulerJobLogContext', () => {
    it('skips the updater entirely when no attribution fields are set', () => {
        const update = vi.fn();
        setSchedulerJobLogContext({}, update);
        expect(update).not.toHaveBeenCalled();
    });

    it('writes through the default ExecutionContext updater', () => {
        const initial: ExecutionContextInfo = {};
        ExecutionContext.run(() => {
            setSchedulerJobLogContext({
                jobId: 'job-42',
                schedulerUuid: 'sched-42',
                schedulerName: 'Weekly sync',
            });
            const ctx = ExecutionContext.get<ExecutionContextInfo>();
            expect(ctx.scheduler).toEqual({
                job_id: 'job-42',
                scheduler_uuid: 'sched-42',
                scheduler_name: 'Weekly sync',
            });
        }, initial);
    });

    it('is a no-op when called outside an ExecutionContext', () => {
        expect(ExecutionContext.exists()).toBe(false);
        expect(() =>
            setSchedulerJobLogContext({ jobId: 'job-1' }),
        ).not.toThrow();
    });
});

describe('isPositiveThresholdAlert', () => {
    it('should return false if there are no results or no thresholds', () => {
        expect(
            SchedulerTask.isPositiveThresholdAlert([thresholdLessThanMock], []),
        ).toBe(false);

        expect(
            SchedulerTask.isPositiveThresholdAlert([], resultsWithOneRow),
        ).toBe(false);
    });
    it('should throw error if operation requires second row but there isnt one', () => {
        expect(() =>
            SchedulerTask.isPositiveThresholdAlert(
                [thresholdIncreasedByMock],
                resultsWithOneRow,
            ),
        ).toThrowError(NotEnoughResults);
    });
    it('should return true if condition match', () => {
        expect(
            SchedulerTask.isPositiveThresholdAlert(
                [thresholdLessThanMock],
                resultsWithOneRow,
            ),
        ).toBe(true);
    });

    it('should test threshold INCREASED_BY', () => {
        const increasedByRevenue = (value: number) => [
            {
                operator: ThresholdOperator.INCREASED_BY,
                fieldId: 'revenue',
                value,
            },
        ];

        const lowValues = [0.1, 1, 2, 5, 8, 9]; // From 0.1% to 9%
        lowValues.forEach((value) => {
            expect(
                SchedulerTask.isPositiveThresholdAlert(
                    increasedByRevenue(value),
                    resultsWithTwoIncreasingRows,
                ),
            ).toBe(true);
        });
        const highValues = [10, 10.1, 15, 50, 100]; // From 10% to 100%
        highValues.forEach((value) => {
            expect(
                SchedulerTask.isPositiveThresholdAlert(
                    increasedByRevenue(value),
                    resultsWithTwoIncreasingRows,
                ),
            ).toBe(false);
        });

        // Test decrease

        expect(
            SchedulerTask.isPositiveThresholdAlert(
                increasedByRevenue(0.05),
                resultsWithTwoDecreasingRows,
            ),
        ).toBe(false);
        expect(
            SchedulerTask.isPositiveThresholdAlert(
                increasedByRevenue(0.8),
                resultsWithTwoDecreasingRows,
            ),
        ).toBe(false);
    });
    it('should test threshold DECREASED_BY', () => {
        const decreasedByRevenue = (value: number) => [
            {
                operator: ThresholdOperator.DECREASED_BY,
                fieldId: 'revenue',
                value,
            },
        ];

        const lowValues = [0.1, 1, 2, 5, 8, 9]; // From 0.1% to 9%
        lowValues.forEach((value) => {
            expect(
                SchedulerTask.isPositiveThresholdAlert(
                    decreasedByRevenue(value),
                    resultsWithTwoDecreasingRows,
                ),
            ).toBe(true);
        });
        const highValues = [10, 10.1, 15, 50, 100]; // From 10% to 100%
        highValues.forEach((value) => {
            expect(
                SchedulerTask.isPositiveThresholdAlert(
                    decreasedByRevenue(value),
                    resultsWithTwoDecreasingRows,
                ),
            ).toBe(false);
        });
    });
});

describe('evaluateThreshold', () => {
    it('should return diagnostic fields when GREATER_THAN is met', () => {
        const result = SchedulerTask.evaluateThreshold(
            [
                {
                    operator: ThresholdOperator.GREATER_THAN,
                    fieldId: 'm',
                    value: 50,
                },
            ],
            [{ m: 100 }],
        );
        expect(result).toMatchObject({
            met: true,
            fieldId: 'm',
            operator: ThresholdOperator.GREATER_THAN,
            thresholdValue: 50,
            rowCount: 1,
            evaluatedRawValue: 100,
            evaluatedParsedValue: 100,
        });
        expect(result.previousRawValue).toBeUndefined();
        expect(result.previousParsedValue).toBeUndefined();
    });

    it('should return diagnostic fields when GREATER_THAN is not met', () => {
        const result = SchedulerTask.evaluateThreshold(
            [
                {
                    operator: ThresholdOperator.GREATER_THAN,
                    fieldId: 'm',
                    value: 200,
                },
            ],
            [{ m: 100 }],
        );
        expect(result).toMatchObject({
            met: false,
            fieldId: 'm',
            operator: ThresholdOperator.GREATER_THAN,
            thresholdValue: 200,
            rowCount: 1,
            evaluatedRawValue: 100,
            evaluatedParsedValue: 100,
        });
        expect(result.previousRawValue).toBeUndefined();
        expect(result.previousParsedValue).toBeUndefined();
    });

    it('should return diagnostic fields when LESS_THAN is met', () => {
        const result = SchedulerTask.evaluateThreshold(
            [
                {
                    operator: ThresholdOperator.LESS_THAN,
                    fieldId: 'm',
                    value: 200,
                },
            ],
            [{ m: 100 }],
        );
        expect(result).toMatchObject({
            met: true,
            fieldId: 'm',
            operator: ThresholdOperator.LESS_THAN,
            thresholdValue: 200,
            rowCount: 1,
            evaluatedRawValue: 100,
            evaluatedParsedValue: 100,
        });
        expect(result.previousRawValue).toBeUndefined();
        expect(result.previousParsedValue).toBeUndefined();
    });

    it('should return diagnostic fields when LESS_THAN is not met', () => {
        const result = SchedulerTask.evaluateThreshold(
            [
                {
                    operator: ThresholdOperator.LESS_THAN,
                    fieldId: 'm',
                    value: 50,
                },
            ],
            [{ m: 100 }],
        );
        expect(result).toMatchObject({
            met: false,
            fieldId: 'm',
            operator: ThresholdOperator.LESS_THAN,
            thresholdValue: 50,
            rowCount: 1,
            evaluatedRawValue: 100,
            evaluatedParsedValue: 100,
        });
        expect(result.previousRawValue).toBeUndefined();
        expect(result.previousParsedValue).toBeUndefined();
    });

    it('should return previous values when INCREASED_BY is met', () => {
        const result = SchedulerTask.evaluateThreshold(
            [
                {
                    operator: ThresholdOperator.INCREASED_BY,
                    fieldId: 'm',
                    value: 10,
                },
            ],
            [{ m: 120 }, { m: 100 }],
        );
        expect(result).toMatchObject({
            met: true,
            fieldId: 'm',
            operator: ThresholdOperator.INCREASED_BY,
            thresholdValue: 10,
            rowCount: 2,
            evaluatedRawValue: 120,
            evaluatedParsedValue: 120,
            previousRawValue: 100,
            previousParsedValue: 100,
        });
    });

    it('should return previous values when INCREASED_BY is not met', () => {
        const result = SchedulerTask.evaluateThreshold(
            [
                {
                    operator: ThresholdOperator.INCREASED_BY,
                    fieldId: 'm',
                    value: 50,
                },
            ],
            [{ m: 120 }, { m: 100 }],
        );
        expect(result).toMatchObject({
            met: false,
            fieldId: 'm',
            operator: ThresholdOperator.INCREASED_BY,
            thresholdValue: 50,
            rowCount: 2,
            evaluatedRawValue: 120,
            evaluatedParsedValue: 120,
            previousRawValue: 100,
            previousParsedValue: 100,
        });
    });

    it('should return previous values when DECREASED_BY is met', () => {
        const result = SchedulerTask.evaluateThreshold(
            [
                {
                    operator: ThresholdOperator.DECREASED_BY,
                    fieldId: 'm',
                    value: 10,
                },
            ],
            [{ m: 50 }, { m: 100 }],
        );
        expect(result).toMatchObject({
            met: true,
            fieldId: 'm',
            operator: ThresholdOperator.DECREASED_BY,
            thresholdValue: 10,
            rowCount: 2,
            evaluatedRawValue: 50,
            evaluatedParsedValue: 50,
            previousRawValue: 100,
            previousParsedValue: 100,
        });
    });

    it('should return previous values when DECREASED_BY is not met', () => {
        const result = SchedulerTask.evaluateThreshold(
            [
                {
                    operator: ThresholdOperator.DECREASED_BY,
                    fieldId: 'm',
                    value: 50,
                },
            ],
            [{ m: 90 }, { m: 100 }],
        );
        expect(result).toMatchObject({
            met: false,
            fieldId: 'm',
            operator: ThresholdOperator.DECREASED_BY,
            thresholdValue: 50,
            rowCount: 2,
            evaluatedRawValue: 90,
            evaluatedParsedValue: 90,
            previousRawValue: 100,
            previousParsedValue: 100,
        });
    });

    it('should return diagnostic fields when results are empty', () => {
        const result = SchedulerTask.evaluateThreshold(
            [
                {
                    operator: ThresholdOperator.GREATER_THAN,
                    fieldId: 'm',
                    value: 50,
                },
            ],
            [],
        );
        expect(result).toMatchObject({
            met: false,
            fieldId: 'm',
            operator: ThresholdOperator.GREATER_THAN,
            thresholdValue: 50,
            rowCount: 0,
            evaluatedRawValue: undefined,
            evaluatedParsedValue: null,
        });
    });

    it('should return null diagnostic fields when thresholds are empty', () => {
        const result = SchedulerTask.evaluateThreshold([], [{ m: 100 }]);
        expect(result).toMatchObject({
            met: false,
            fieldId: null,
            operator: null,
            thresholdValue: null,
            rowCount: 1,
            evaluatedRawValue: undefined,
            evaluatedParsedValue: null,
        });
    });

    it('should throw NotEnoughResults when INCREASED_BY has only one row', () => {
        expect(() =>
            SchedulerTask.evaluateThreshold(
                [
                    {
                        operator: ThresholdOperator.INCREASED_BY,
                        fieldId: 'm',
                        value: 5,
                    },
                ],
                [{ m: 100 }],
            ),
        ).toThrow(NotEnoughResults);
    });

    it('should throw NotEnoughResults when DECREASED_BY has only one row', () => {
        expect(() =>
            SchedulerTask.evaluateThreshold(
                [
                    {
                        operator: ThresholdOperator.DECREASED_BY,
                        fieldId: 'm',
                        value: 5,
                    },
                ],
                [{ m: 100 }],
            ),
        ).toThrow(NotEnoughResults);
    });

    it('should throw FieldReferenceError when fieldId is unknown', () => {
        expect(() =>
            SchedulerTask.evaluateThreshold(
                [
                    {
                        operator: ThresholdOperator.GREATER_THAN,
                        fieldId: 'unknown',
                        value: 5,
                    },
                ],
                [{ m: 100 }],
            ),
        ).toThrow(FieldReferenceError);
    });
});

describe('retryTransientGoogleSheetsWrite', () => {
    it('writes once and resolves when the upload succeeds', async () => {
        const write = vi.fn().mockResolvedValue(undefined);

        await retryTransientGoogleSheetsWrite(write);

        expect(write).toHaveBeenCalledTimes(1);
    });

    it('retries a transient Google error and succeeds without re-running the query', async () => {
        const write = vi
            .fn()
            .mockRejectedValueOnce(new GoogleSheetsTransientError())
            .mockResolvedValueOnce(undefined);

        await retryTransientGoogleSheetsWrite(write);

        // The query is not part of `write` — only the upload step retries.
        expect(write).toHaveBeenCalledTimes(2);
    });

    it('gives up after the max attempts when the transient error persists', async () => {
        const write = vi.fn().mockRejectedValue(new GoogleSheetsQuotaError());

        await expect(retryTransientGoogleSheetsWrite(write)).rejects.toThrow(
            GoogleSheetsQuotaError,
        );
        expect(write).toHaveBeenCalledTimes(GSHEET_UPLOAD_MAX_ATTEMPTS);
    });

    it('does not retry a non-transient error', async () => {
        const write = vi
            .fn()
            .mockRejectedValue(new ForbiddenError('no access'));

        await expect(retryTransientGoogleSheetsWrite(write)).rejects.toThrow(
            ForbiddenError,
        );
        expect(write).toHaveBeenCalledTimes(1);
    });

    it('reports each upcoming retry attempt via onRetry', async () => {
        const write = vi
            .fn()
            .mockRejectedValueOnce(new GoogleSheetsTransientError())
            .mockRejectedValueOnce(new GoogleSheetsTransientError())
            .mockResolvedValueOnce(undefined);
        const onRetry = vi.fn().mockResolvedValue(undefined);

        await retryTransientGoogleSheetsWrite(write, onRetry);

        expect(onRetry.mock.calls).toEqual([[2], [3]]);
    });

    it('honors a Retry-After hint on a quota error instead of the default linear backoff', async () => {
        vi.mocked(sleep).mockClear();
        const write = vi
            .fn()
            .mockRejectedValueOnce(
                new GoogleSheetsQuotaError('quota', { retryAfterMs: 5000 }),
            )
            .mockResolvedValueOnce(undefined);

        await retryTransientGoogleSheetsWrite(write);

        expect(vi.mocked(sleep)).toHaveBeenCalledWith(5000);
    });

    it('caps an honored Retry-After so one huge value cannot stall the job', async () => {
        vi.mocked(sleep).mockClear();
        const write = vi
            .fn()
            .mockRejectedValueOnce(
                new GoogleSheetsQuotaError('quota', { retryAfterMs: 600000 }),
            )
            .mockResolvedValueOnce(undefined);

        await retryTransientGoogleSheetsWrite(write);

        expect(vi.mocked(sleep)).toHaveBeenCalledWith(30000);
    });

    it('falls back to the default linear backoff when the quota error carries no Retry-After', async () => {
        vi.mocked(sleep).mockClear();
        const write = vi
            .fn()
            .mockRejectedValueOnce(new GoogleSheetsQuotaError())
            .mockResolvedValueOnce(undefined);

        await retryTransientGoogleSheetsWrite(write);

        expect(vi.mocked(sleep)).toHaveBeenCalledWith(2000);
    });

    // The app branch's background syncs have nobody watching, unlike the
    // interactive ad-hoc export flow (default schedule) — they can afford to
    // wait out a full quota-window refill (~60s) when Google gives no
    // Retry-After to follow.
    describe('with the app branch quota-bridge schedule', () => {
        it('reaches a cumulative wait of at least 65s across attempts when Google never sends Retry-After', async () => {
            vi.mocked(sleep).mockClear();
            const write = vi
                .fn()
                .mockRejectedValue(new GoogleSheetsQuotaError());

            await expect(
                retryTransientGoogleSheetsWrite(
                    write,
                    undefined,
                    GSHEET_UPLOAD_QUOTA_BRIDGE_SCHEDULE_MS,
                ),
            ).rejects.toThrow(GoogleSheetsQuotaError);

            const cumulativeWaitMs = vi
                .mocked(sleep)
                .mock.calls.reduce((sum, [ms]) => sum + (ms as number), 0);
            expect(cumulativeWaitMs).toBeGreaterThanOrEqual(65000);
            expect(write).toHaveBeenCalledTimes(
                GSHEET_UPLOAD_QUOTA_BRIDGE_SCHEDULE_MS.length + 1,
            );
        });

        it('still honors a Retry-After hint ahead of the quota-bridge schedule, capped at the ceiling', async () => {
            vi.mocked(sleep).mockClear();
            const write = vi
                .fn()
                .mockRejectedValueOnce(
                    new GoogleSheetsQuotaError('quota', {
                        retryAfterMs: 5000,
                    }),
                )
                .mockResolvedValueOnce(undefined);

            await retryTransientGoogleSheetsWrite(
                write,
                undefined,
                GSHEET_UPLOAD_QUOTA_BRIDGE_SCHEDULE_MS,
            );

            // Not the schedule's first entry (2000) — the honored hint wins.
            expect(vi.mocked(sleep)).toHaveBeenCalledWith(5000);
        });
    });
});

describe('computeGsheetsPacingDelayMs', () => {
    // A small sync makes 4 writes (GoogleDriveClient test "makes 4 write
    // requests for a small sync").
    it('counts 4 writes per app item', () => {
        expect(GSHEETS_WRITES_PER_APP_ITEM).toBe(4);
    });

    it('spreads writesPerItem writes across a minute at the given budget', () => {
        // 60_000 * 3 / 55, rounded up so the sustained rate never exceeds budget.
        expect(computeGsheetsPacingDelayMs(3, 55)).toBe(3273);
    });

    it('defaults to GSHEETS_WRITES_PER_MINUTE_BUDGET when no budget is given', () => {
        expect(computeGsheetsPacingDelayMs(3)).toBe(
            Math.ceil((60_000 * 3) / GSHEETS_WRITES_PER_MINUTE_BUDGET),
        );
    });
});

describe('processSequentiallyWithPacing', () => {
    it('never sleeps when the pacing delay is 0, regardless of item count', async () => {
        const sleepFn = vi.fn().mockResolvedValue(undefined);
        const processItem = vi.fn().mockResolvedValue(undefined);

        await processSequentiallyWithPacing([1, 2, 3], 0, processItem, sleepFn);

        expect(sleepFn).not.toHaveBeenCalled();
        expect(processItem).toHaveBeenCalledTimes(3);
    });

    it('never sleeps before the first item, only between items', async () => {
        const sleepFn = vi.fn().mockResolvedValue(undefined);
        const processItem = vi.fn().mockResolvedValue(undefined);

        await processSequentiallyWithPacing(
            [1, 2, 3],
            100,
            processItem,
            sleepFn,
        );

        expect(sleepFn).toHaveBeenCalledTimes(2);
        expect(sleepFn).toHaveBeenCalledWith(100);
    });

    it('processes items in order, one at a time', async () => {
        const order: number[] = [];
        const sleepFn = vi.fn().mockResolvedValue(undefined);

        await processSequentiallyWithPacing(
            [1, 2, 3],
            50,
            async (item) => {
                order.push(item);
            },
            sleepFn,
        );

        expect(order).toEqual([1, 2, 3]);
    });
});

describe('buildItemMapFromColumns', () => {
    it('maps a string column to a DIMENSION with STRING type', () => {
        const result = buildItemMapFromColumns([
            { key: 'name', label: 'Full Name', type: 'string' },
        ]);
        expect(result.name).toMatchObject({
            name: 'name',
            label: 'Full Name',
            fieldType: FieldType.DIMENSION,
            type: DimensionType.STRING,
        });
    });

    it('maps a number column to a METRIC with NUMBER type', () => {
        const result = buildItemMapFromColumns([
            { key: 'revenue', type: 'number' },
        ]);
        expect(result.revenue).toMatchObject({
            name: 'revenue',
            label: 'revenue',
            fieldType: FieldType.METRIC,
            type: MetricType.NUMBER,
        });
    });

    it('maps date, timestamp, and boolean column types correctly', () => {
        const result = buildItemMapFromColumns([
            { key: 'd', type: 'date' },
            { key: 'ts', type: 'timestamp' },
            { key: 'flag', type: 'boolean' },
        ]);
        expect(result.d).toMatchObject({
            type: DimensionType.DATE,
        });
        expect(result.ts).toMatchObject({
            type: DimensionType.TIMESTAMP,
        });
        expect(result.flag).toMatchObject({
            type: DimensionType.BOOLEAN,
        });
    });

    it('falls back to STRING type when column type is undefined', () => {
        const result = buildItemMapFromColumns([{ key: 'misc' }]);
        expect(result.misc).toMatchObject({
            fieldType: FieldType.DIMENSION,
            type: DimensionType.STRING,
        });
    });

    it('uses key as label when label is absent', () => {
        const result = buildItemMapFromColumns([{ key: 'col1' }]);
        expect(result.col1).toMatchObject({ label: 'col1' });
    });
});

describe('dedupeArtifactFilename', () => {
    it('leaves the first occurrence untouched', () => {
        const used = new Map<string, number>();
        expect(dedupeArtifactFilename('csv-Q_A-2026.csv', used)).toBe(
            'csv-Q_A-2026.csv',
        );
    });

    it('suffixes repeats before the extension', () => {
        const used = new Map<string, number>();
        dedupeArtifactFilename('csv-Q_A-2026.csv', used);
        expect(dedupeArtifactFilename('csv-Q_A-2026.csv', used)).toBe(
            'csv-Q_A-2026 (2).csv',
        );
        expect(dedupeArtifactFilename('csv-Q_A-2026.csv', used)).toBe(
            'csv-Q_A-2026 (3).csv',
        );
    });

    it('appends the suffix at the end when there is no extension', () => {
        const used = new Map<string, number>();
        dedupeArtifactFilename('report', used);
        expect(dedupeArtifactFilename('report', used)).toBe('report (2)');
    });
});

describe('uploadGsheetFromQuery', () => {
    // SchedulerTask has 20+ constructor dependencies. We create minimal mocks
    // for only the services touched by the rows branch.

    const makeTask = (
        overrides: Partial<ConstructorParameters<typeof SchedulerTask>[0]> = {},
    ) => {
        const stub = {} as ConstructorParameters<typeof SchedulerTask>[0];
        const task = new SchedulerTask({
            ...stub,
            ...overrides,
        });
        return task;
    };

    it('calls createNewSheet with payload.title and appendToSheet with payload rows — never calls executeMetricQueryAndGetResults', async () => {
        const mockCreateNewSheet = vi.fn().mockResolvedValue({
            spreadsheetId: 'sheet-123',
            spreadsheetUrl: 'https://sheets.example.com/sheet-123',
        });
        const mockAppendToSheet = vi.fn().mockResolvedValue(undefined);
        const mockGetRefreshToken = vi.fn().mockResolvedValue('refresh-token');
        const mockGetAccountByUserUuid = vi.fn().mockResolvedValue({
            user: { id: 'user-1' },
        });
        const mockLogSchedulerJob = vi.fn().mockResolvedValue(undefined);
        const mockTrackAccount = vi.fn();
        const mockTrack = vi.fn();
        const mockExecuteMetricQueryAndGetResults = vi.fn();

        const task = makeTask({
            googleDriveClient: {
                isEnabled: true,
                createNewSheet: mockCreateNewSheet,
                appendToSheet: mockAppendToSheet,
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['googleDriveClient'],
            userService: {
                getRefreshToken: mockGetRefreshToken,
                getAccountByUserUuid: mockGetAccountByUserUuid,
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['userService'],
            schedulerService: {
                logSchedulerJob: mockLogSchedulerJob,
                updateGsheetExportProgress: vi
                    .fn()
                    .mockResolvedValue(undefined),
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['schedulerService'],
            analytics: {
                trackAccount: mockTrackAccount,
                track: mockTrack,
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['analytics'],
            asyncQueryService: {
                executeMetricQueryAndGetResults:
                    mockExecuteMetricQueryAndGetResults,
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['asyncQueryService'],
            lightdashConfig: {
                scheduler: lightdashConfigMock.scheduler,
                query: {},
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['lightdashConfig'],
        });

        const payload = {
            source: 'rows' as const,
            userUuid: 'user-1',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            title: 'My App Export',
            columns: [
                { key: 'name', label: 'Name', type: 'string' as const },
                { key: 'amount', type: 'number' as const },
            ],
            rows: [
                { name: 'Alice', amount: 100 },
                { name: 'Bob', amount: 200 },
            ],
        };

        // Access protected method via cast
        await (
            task as unknown as {
                uploadGsheetFromQuery(
                    jobId: string,
                    scheduledTime: Date,
                    payload: UploadGsheetPayload,
                ): Promise<void>;
            }
        ).uploadGsheetFromQuery('job-1', new Date(), payload);

        expect(mockCreateNewSheet).toHaveBeenCalledWith(
            'refresh-token',
            'My App Export',
        );
        expect(mockAppendToSheet).toHaveBeenCalledTimes(1);
        expect(mockAppendToSheet.mock.calls[0][2]).toEqual(payload.rows);
        expect(mockExecuteMetricQueryAndGetResults).not.toHaveBeenCalled();
    });

    it('passes selected parameter values to the exported metric query', async () => {
        const queryError = new Error('query failed');
        const mockExecuteMetricQueryAndGetResults = vi
            .fn()
            .mockRejectedValue(queryError);
        const task = makeTask({
            lightdashConfig: lightdashConfigMock,
            googleDriveClient: {
                isEnabled: true,
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['googleDriveClient'],
            userService: {
                getAccountByUserUuid: vi.fn().mockResolvedValue({
                    user: { id: 'user-1' },
                }),
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['userService'],
            schedulerService: {
                logSchedulerJob: vi.fn().mockResolvedValue(undefined),
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['schedulerService'],
            analytics: {
                trackAccount: vi.fn(),
                track: vi.fn(),
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['analytics'],
            asyncQueryService: {
                executeMetricQueryAndGetResults:
                    mockExecuteMetricQueryAndGetResults,
            } as unknown as ConstructorParameters<
                typeof SchedulerTask
            >[0]['asyncQueryService'],
        });
        const parameters = { currency: 'EUR' };
        const payload = {
            source: 'metricQuery',
            userUuid: 'user-1',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            exploreId: 'orders',
            metricQuery: {} as MetricQuery,
            showTableNames: true,
            columnOrder: [],
            parameters,
        } as UploadGsheetPayload;

        await expect(
            (
                task as unknown as {
                    uploadGsheetFromQuery(
                        jobId: string,
                        scheduledTime: Date,
                        jobPayload: UploadGsheetPayload,
                    ): Promise<void>;
                }
            ).uploadGsheetFromQuery('job-1', new Date(), payload),
        ).rejects.toThrow(queryError);

        expect(mockExecuteMetricQueryAndGetResults).toHaveBeenCalledWith(
            expect.objectContaining({ parameters }),
            expect.anything(),
        );
    });
});

type TaskDeps = ConstructorParameters<typeof SchedulerTask>[0];

class TestSchedulerTask extends SchedulerTask {
    public downloadResultsForTest(payload: DownloadAsyncQueryResultsPayload) {
        return this.downloadAsyncQueryResults(
            'download-job',
            new Date(),
            payload,
        );
    }

    public exportContentForTest(
        payload: ExportContentPayload,
        overrideAccount?: Account,
    ) {
        return this.exportContent(
            'export-job',
            new Date(),
            payload,
            overrideAccount,
        );
    }

    public sendEmailNotificationForTest(
        jobId: string,
        notification: EmailNotificationPayload,
    ) {
        return this.sendEmailNotification(jobId, notification);
    }
}

// The sales control sets every other tile; the ops control takes tile-1
const valueType = { type: 'string', multiple: false } as const;
const sharedStatusControls: DashboardParameterControl[] = [
    {
        id: 'sales',
        label: 'Sales',
        value: 'placed',
        valueType,
        parameters: { 'orders.status': { except: ['tile-1'] } },
    },
    {
        id: 'ops',
        label: 'Ops',
        value: 'returned',
        valueType,
        parameters: { 'orders.status': { only: ['tile-1'] } },
    },
];

const makeTaskWithDeps = (overrides: Partial<TaskDeps> = {}) =>
    new TestSchedulerTask({ ...({} as TaskDeps), ...overrides });

const asDep = <K extends keyof TaskDeps>(value: unknown): TaskDeps[K] =>
    value as TaskDeps[K];

test('downloads as the verified PAT owner and preserves creator-only file access', async () => {
    const reference = { uuid: 'token-1', rotatedAt: null };
    const account = { authentication: { type: 'pat' } };
    const restore = vi.fn().mockResolvedValue(account);
    const download = vi.fn();
    const task = makeTaskWithDeps({
        userService: asDep<'userService'>({
            getAccountForScheduledPatDownload: restore,
        }),
        asyncQueryService: asDep<'asyncQueryService'>({ download }),
        schedulerService: asDep<'schedulerService'>({
            logSchedulerJob: vi.fn(),
        }),
    });
    const payload = {
        projectUuid: 'project',
        userUuid: 'user',
        organizationUuid: 'org',
        queryUuid: 'query',
    };
    await task.downloadResultsForTest({
        ...payload,
        personalAccessToken: reference,
    });
    expect(restore).toHaveBeenCalledWith('user', 'org', reference);
    expect(download).toHaveBeenCalledWith({
        ...payload,
        account,
        accessMode: PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
    });
});

test.each([false, true])(
    'restores catalog annotations using execution-time metadata when requested: %s',
    async (refreshMetadataBeforeIndex) => {
        const currentMetadata = {
            prevCatalogItemsWithTags: [
                { name: 'orders', catalogTags: [{ tagUuid: 'manual-tag' }] },
            ],
            prevCatalogItemsWithIcons: [{ name: 'orders', icon: 'sparkles' }],
            prevMetricTreeEdges: [{ source: 'count', target: 'total' }],
            prevMetricsTreeNodes: [{ name: 'count', xPosition: 100 }],
        };
        const catalog = {
            getIndexCatalogMetadata: vi.fn().mockResolvedValue(currentMetadata),
            indexCatalog: vi.fn().mockResolvedValue({ catalogFieldMap: {} }),
            migrateCatalogItemTags: vi.fn(),
            migrateCatalogItemIcons: vi.fn(),
            migrateMetricsTreeEdges: vi.fn(),
            migrateMetricsTreeNodes: vi.fn(),
            setChartUsages: vi.fn(),
        };
        const payload = {
            projectUuid: 'project-1',
            organizationUuid: 'org-1',
            userUuid: 'user-1',
            prevCatalogItemsWithTags: [],
            prevCatalogItemsWithIcons: [],
            prevMetricTreeEdges: [],
            prevMetricsTreeNodes: [],
            refreshMetadataBeforeIndex,
        };
        const task = makeTaskWithDeps({
            catalogService: asDep<'catalogService'>(catalog),
            schedulerService: asDep<'schedulerService'>({
                logSchedulerJob: vi.fn(),
            }),
        });

        await (
            task as unknown as {
                indexCatalog(
                    jobId: string,
                    scheduledTime: Date,
                    data: SchedulerIndexCatalogJobPayload,
                ): Promise<void>;
            }
        ).indexCatalog('catalog-job', new Date(), payload);

        const expected = refreshMetadataBeforeIndex ? currentMetadata : payload;
        expect(catalog.migrateCatalogItemTags).toHaveBeenCalledWith(
            payload.projectUuid,
            expected.prevCatalogItemsWithTags,
        );
        expect(catalog.migrateCatalogItemIcons).toHaveBeenCalledWith(
            payload.projectUuid,
            expected.prevCatalogItemsWithIcons,
        );
        expect(catalog.migrateMetricsTreeEdges).toHaveBeenCalledWith(
            payload.projectUuid,
            expected.prevMetricTreeEdges,
        );
        expect(catalog.migrateMetricsTreeNodes).toHaveBeenCalledWith(
            payload.projectUuid,
            expected.prevMetricsTreeNodes,
        );
        if (refreshMetadataBeforeIndex) {
            expect(catalog.getIndexCatalogMetadata).toHaveBeenCalledWith(
                payload.projectUuid,
            );
            expect(
                catalog.getIndexCatalogMetadata.mock.invocationCallOrder[0],
            ).toBeLessThan(catalog.indexCatalog.mock.invocationCallOrder[0]);
        } else {
            expect(catalog.getIndexCatalogMetadata).not.toHaveBeenCalled();
        }
    },
);

describe('PDF content export', () => {
    const payload: ExportContentPayload = {
        resourceType: SchedulerResourceType.DASHBOARD,
        resourceUuid: 'dashboard-1',
        format: SchedulerFormat.PDF,
        options: {},
        userUuid: 'user-1',
        projectUuid: 'project-1',
        organizationUuid: 'org-1',
        schedulerUuid: undefined,
        selectedTabs: ['tab-1'],
        parameters: { region: 'APAC' },
    };

    const fileLink = 'https://lightdash.example/api/v1/file/abc';

    const setup = (storageEnabled = true) => {
        const logSchedulerJob = vi.fn();
        const getNotificationPageData = vi.fn().mockResolvedValue({
            pdfFile: { source: fileLink, fileName: 'export.pdf' },
        });
        const createPersistentUrl = vi.fn().mockResolvedValue(fileLink);
        const task = makeTaskWithDeps({
            schedulerService: asDep<'schedulerService'>({ logSchedulerJob }),
            fileStorageClient: asDep<'fileStorageClient'>({
                isEnabled: () => storageEnabled,
            }),
            persistentDownloadFileService:
                asDep<'persistentDownloadFileService'>({ createPersistentUrl }),
        });
        Object.assign(task, { getNotificationPageData });
        return {
            task,
            logSchedulerJob,
            getNotificationPageData,
            createPersistentUrl,
        };
    };

    it('uses the scheduled PDF path and records a downloadable PDF result', async () => {
        const { task, logSchedulerJob, getNotificationPageData } = setup();
        await task.exportContentForTest(payload);

        expect(getNotificationPageData).toHaveBeenCalledWith(
            expect.objectContaining({
                format: SchedulerFormat.PDF,
                selectedTabs: ['tab-1'],
            }),
            'export-job',
            false,
            undefined,
            expect.objectContaining({ parameters: payload.parameters }),
            undefined,
            undefined,
            PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
        );
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: SchedulerJobStatus.COMPLETED,
                details: expect.objectContaining({
                    url: fileLink,
                    fileType: SchedulerFormat.PDF,
                    numFailures: 0,
                }),
            }),
        );
    });

    it('fails when the renderer does not produce a PDF', async () => {
        const { task, getNotificationPageData } = setup();
        getNotificationPageData.mockResolvedValue({});
        await expect(task.exportContentForTest(payload)).rejects.toThrow(
            'Dashboard PDF export failed',
        );
    });

    it('renders embed exports with the embed token instead of a user session', async () => {
        const {
            task,
            logSchedulerJob,
            getNotificationPageData,
            createPersistentUrl,
        } = setup();
        const exportEmbedDashboardPdf = vi
            .fn()
            .mockResolvedValue({ fileName: 'embed.pdf' });
        Object.assign(task, { unfurlService: { exportEmbedDashboardPdf } });
        const jwtAccount = { isJwtUser: () => true } as unknown as Account;

        await task.exportContentForTest(
            { ...payload, userUuid: 'external::viewer', encodedJwt: 'jwt' },
            jwtAccount,
        );

        expect(getNotificationPageData).not.toHaveBeenCalled();
        expect(exportEmbedDashboardPdf).toHaveBeenCalledWith(
            expect.objectContaining({
                projectUuid: 'project-1',
                dashboardUuid: 'dashboard-1',
                embedToken: 'jwt',
                externalId: 'external::viewer',
                selectedTabs: ['tab-1'],
                parameters: payload.parameters,
            }),
        );
        expect(createPersistentUrl).toHaveBeenCalledExactlyOnceWith({
            s3Key: 'embed.pdf',
            fileType: 'pdf',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            createdByUserUuid: null,
            accessMode: PersistentDownloadFileAccessMode.SIGNED,
            source: 'dashboard',
        });
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: SchedulerJobStatus.COMPLETED,
                details: expect.objectContaining({ url: fileLink }),
            }),
        );
    });

    // The payload goes through the job queue as JSON
    const queued = (
        dateZoomGranularity: ExportContentPayload['dateZoomGranularity'],
    ): ExportContentPayload =>
        JSON.parse(
            JSON.stringify({
                ...payload,
                format: SchedulerFormat.IMAGE,
                dateZoomGranularity,
            }),
        );

    it.each([
        ['omitted', undefined, null],
        ['null', null, ''],
        ['a granularity', 'Quarter', 'quarter'],
    ])(
        'renders with date zoom %s',
        async (_, dateZoomGranularity, expected) => {
            const unfurlImage = vi
                .fn()
                .mockResolvedValue({ imageUrl: 'http://image' });
            const task = makeTaskWithDeps({
                schedulerService: asDep<'schedulerService'>({
                    logSchedulerJob: vi.fn(),
                }),
                unfurlService: asDep<'unfurlService'>({ unfurlImage }),
                fileStorageClient: asDep<'fileStorageClient'>({
                    isEnabled: () => false,
                }),
                lightdashConfig: asDep<'lightdashConfig'>({
                    scheduler: lightdashConfigMock.scheduler,
                    siteUrl: 'http://localhost:8090',
                }),
            });
            Object.assign(task, {
                getChartOrDashboard: vi.fn().mockResolvedValue({
                    url: 'http://localhost:8090/dashboard',
                    minimalUrl: 'http://localhost:8090/minimal',
                    pageType: LightdashPage.DASHBOARD,
                    details: { name: 'Dashboard' },
                    organizationUuid: 'org-1',
                    projectUuid: 'project-1',
                }),
            });

            await task.exportContentForTest(queued(dateZoomGranularity));

            expect(
                new URL(unfurlImage.mock.calls[0][0].url).searchParams.get(
                    'dateZoom',
                ),
            ).toBe(expected);
        },
    );

    it.each([undefined, null, 'Quarter'])(
        'passes date zoom %s on to embed exports',
        async (dateZoomGranularity) => {
            const { task } = setup();
            const exportEmbedDashboardImage = vi
                .fn()
                .mockResolvedValue('embed.png');
            Object.assign(task, {
                unfurlService: { exportEmbedDashboardImage },
            });

            await task.exportContentForTest(
                { ...queued(dateZoomGranularity), encodedJwt: 'jwt' },
                { isJwtUser: () => true } as unknown as Account,
            );

            expect(
                exportEmbedDashboardImage.mock.calls[0][0].dateZoomGranularity,
            ).toBe(dateZoomGranularity);
        },
    );

    it('renders embed image exports with the embed token instead of a user session', async () => {
        const {
            task,
            logSchedulerJob,
            getNotificationPageData,
            createPersistentUrl,
        } = setup();
        const exportEmbedDashboardImage = vi
            .fn()
            .mockResolvedValue('embed.png');
        Object.assign(task, { unfurlService: { exportEmbedDashboardImage } });
        const jwtAccount = { isJwtUser: () => true } as unknown as Account;

        await task.exportContentForTest(
            {
                ...payload,
                format: SchedulerFormat.IMAGE,
                userUuid: 'external::viewer',
                encodedJwt: 'jwt',
            },
            jwtAccount,
        );

        expect(getNotificationPageData).not.toHaveBeenCalled();
        expect(exportEmbedDashboardImage).toHaveBeenCalledWith(
            expect.objectContaining({
                dashboardUuid: 'dashboard-1',
                embedToken: 'jwt',
                externalId: 'external::viewer',
                selectedTabs: ['tab-1'],
            }),
        );
        expect(createPersistentUrl).toHaveBeenCalledExactlyOnceWith({
            s3Key: 'embed.png',
            fileType: 'image',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            createdByUserUuid: null,
            accessMode: PersistentDownloadFileAccessMode.SIGNED,
            source: 'dashboard',
        });
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: SchedulerJobStatus.COMPLETED,
                details: expect.objectContaining({
                    url: fileLink,
                    fileType: SchedulerFormat.IMAGE,
                }),
            }),
        );
    });

    it.each([
        [SchedulerFormat.PDF, true],
        [SchedulerFormat.PDF, false],
        [SchedulerFormat.IMAGE, true],
        [SchedulerFormat.IMAGE, false],
    ] as const)(
        'passes live values for %s when embed interactivity is %s',
        async (format, enabled) => {
            const tileParameters = {
                'tile-1': {
                    parameters: { region: 'US' },
                    excludedParameterKeys: [],
                },
            };
            const { task } = setup();
            const render = vi
                .fn()
                .mockResolvedValue(
                    format === SchedulerFormat.PDF
                        ? { fileName: 'file.pdf' }
                        : 'url',
                );
            Object.assign(task, {
                unfurlService: {
                    exportEmbedDashboardPdf: render,
                    exportEmbedDashboardImage: render,
                },
            });
            const account = {
                isJwtUser: () => true,
                access: { parameters: { enabled } },
            } as unknown as Account;
            await task.exportContentForTest(
                { ...payload, format, encodedJwt: 'jwt', tileParameters },
                account,
            );
            expect(render).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    tileParameters: enabled ? tileParameters : undefined,
                }),
            );
        },
    );

    it('renders an embed export with only the tile values the token allows', async () => {
        const { task } = setup();
        const render = vi.fn().mockResolvedValue('url');
        Object.assign(task, {
            unfurlService: { exportEmbedDashboardImage: render },
        });
        const account = {
            isJwtUser: () => true,
            access: {
                parameters: { enabled: true, allowedParameters: ['region'] },
            },
        } as unknown as Account;
        await task.exportContentForTest(
            {
                ...payload,
                format: SchedulerFormat.IMAGE,
                encodedJwt: 'jwt',
                tileParameters: {
                    'tile-1': {
                        parameters: { region: 'US', status: 'injected' },
                        excludedParameterKeys: ['status'],
                    },
                },
            },
            account,
        );
        expect(render).toHaveBeenCalledWith(
            expect.objectContaining({
                tileParameters: {
                    'tile-1': {
                        parameters: { region: 'US' },
                        excludedParameterKeys: [],
                    },
                },
            }),
        );
    });

    it('links a document PDF to its creator only', async () => {
        const { task, logSchedulerJob, createPersistentUrl } = setup();
        Object.assign(task, {
            unfurlService: {
                exportDocumentPdf: vi.fn().mockResolvedValue({
                    pdfFile: { fileName: 'document.pdf' },
                    numFailures: 1,
                }),
            },
        });

        await (
            task as unknown as {
                exportDocumentPdf(
                    jobId: string,
                    scheduledTime: Date,
                    payload: ExportDocumentPdfPayload,
                ): Promise<void>;
            }
        ).exportDocumentPdf('document-job', new Date(), {
            userUuid: 'user-1',
            projectUuid: 'project-1',
            organizationUuid: 'org-1',
            documentUuid: 'document-1',
            versionUuid: 'version-1',
            documentName: 'Weekly',
        });

        expect(createPersistentUrl).toHaveBeenCalledExactlyOnceWith({
            s3Key: 'document.pdf',
            fileType: 'pdf',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            createdByUserUuid: 'user-1',
            accessMode: PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
            source: 'other',
        });
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: SchedulerJobStatus.COMPLETED,
                details: expect.objectContaining({
                    url: fileLink,
                    numFailures: 1,
                }),
            }),
        );
    });

    it('rejects exports without storage before rendering a local-only file', async () => {
        const { task, getNotificationPageData } = setup(false);
        await expect(task.exportContentForTest(payload)).rejects.toThrow(
            'Cloud storage is not enabled',
        );
        expect(getNotificationPageData).not.toHaveBeenCalled();
    });

    it('rejects embed image exports without storage so links can expire', async () => {
        const { task } = setup(false);
        const exportEmbedDashboardImage = vi.fn();
        Object.assign(task, { unfurlService: { exportEmbedDashboardImage } });
        const jwtAccount = { isJwtUser: () => true } as unknown as Account;

        await expect(
            task.exportContentForTest(
                {
                    ...payload,
                    format: SchedulerFormat.IMAGE,
                    encodedJwt: 'jwt',
                },
                jwtAccount,
            ),
        ).rejects.toThrow('Cloud storage is not enabled');
        expect(exportEmbedDashboardImage).not.toHaveBeenCalled();
    });
});

describe('compileProject', () => {
    it('enqueues custom-field replacement after a successful preview compile without waiting for it', async () => {
        const replaceCustomFields = vi.fn(
            () =>
                new Promise<never>(() => {
                    // Intentionally left pending to verify fire-and-forget.
                }),
        );
        const generateValidation = vi.fn();
        const task = makeTaskWithDeps({
            userService: asDep<'userService'>({
                getSessionByUserUuid: vi.fn().mockResolvedValue({
                    userUuid: 'user-1',
                    organizationUuid: 'org-1',
                }),
            }),
            projectService: asDep<'projectService'>({
                compileProject: vi.fn().mockResolvedValue(undefined),
            }),
            schedulerService: asDep<'schedulerService'>({
                logSchedulerJob: vi.fn().mockResolvedValue(undefined),
            }),
            schedulerClient: asDep<'schedulerClient'>({
                generateValidation,
                replaceCustomFields,
            }),
        });
        const payload: CompileProjectPayload = {
            createdByUserUuid: 'user-1',
            userUuid: 'user-1',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            requestMethod: RequestMethod.WEB_APP,
            jobUuid: 'compile-job-1',
            isPreview: true,
            validateAfterCompile: false,
        };

        await (
            task as unknown as {
                compileProject(
                    jobId: string,
                    scheduledTime: Date,
                    compilePayload: CompileProjectPayload,
                ): Promise<void>;
            }
        ).compileProject('scheduler-job-1', new Date(), payload);

        expect(generateValidation).not.toHaveBeenCalled();
        expect(replaceCustomFields).toHaveBeenCalledWith({
            userUuid: 'user-1',
            projectUuid: 'project-1',
            organizationUuid: 'org-1',
        });
    });

    it('does not enqueue custom-field replacement when compilation fails', async () => {
        const compileError = new Error('compile failed');
        const replaceCustomFields = vi.fn();
        const task = makeTaskWithDeps({
            userService: asDep<'userService'>({
                getSessionByUserUuid: vi.fn().mockResolvedValue({
                    userUuid: 'user-1',
                    organizationUuid: 'org-1',
                }),
            }),
            projectService: asDep<'projectService'>({
                compileProject: vi.fn().mockRejectedValue(compileError),
            }),
            schedulerService: asDep<'schedulerService'>({
                logSchedulerJob: vi.fn().mockResolvedValue(undefined),
            }),
            schedulerClient: asDep<'schedulerClient'>({ replaceCustomFields }),
        });
        const payload: CompileProjectPayload = {
            createdByUserUuid: 'user-1',
            userUuid: 'user-1',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            requestMethod: RequestMethod.WEB_APP,
            jobUuid: 'compile-job-1',
            isPreview: false,
        };

        await expect(
            (
                task as unknown as {
                    compileProject(
                        jobId: string,
                        scheduledTime: Date,
                        compilePayload: CompileProjectPayload,
                    ): Promise<void>;
                }
            ).compileProject('scheduler-job-1', new Date(), payload),
        ).rejects.toThrow(compileError);

        expect(replaceCustomFields).not.toHaveBeenCalled();
    });
});

describe('learnSandboxCommand', () => {
    it('runs the command through LearnSandboxService', async () => {
        const runCommand = vi.fn().mockResolvedValue(undefined);
        const task = makeTaskWithDeps({
            schedulerService: asDep<'schedulerService'>({
                logSchedulerJob: vi.fn().mockResolvedValue(undefined),
            }),
            learnSandboxService: asDep<'learnSandboxService'>({
                runCommand,
            }),
        });
        const payload: LearnSandboxCommandPayload = {
            commandUuid: 'command-1',
            projectUuid: 'project-1',
            organizationUuid: 'org-1',
            userUuid: 'user-1',
        };

        await (
            task as unknown as {
                learnSandboxCommand(
                    jobId: string,
                    scheduledTime: Date,
                    commandPayload: LearnSandboxCommandPayload,
                ): Promise<void>;
            }
        ).learnSandboxCommand('scheduler-job-1', new Date(), payload);

        expect(runCommand).toHaveBeenCalledWith(payload);
    });

    it('propagates errors from the sandbox run', async () => {
        const runError = new Error('sandbox run failed');
        const task = makeTaskWithDeps({
            schedulerService: asDep<'schedulerService'>({
                logSchedulerJob: vi.fn().mockResolvedValue(undefined),
            }),
            learnSandboxService: asDep<'learnSandboxService'>({
                runCommand: vi.fn().mockRejectedValue(runError),
            }),
        });
        const payload: LearnSandboxCommandPayload = {
            commandUuid: 'command-1',
            projectUuid: 'project-1',
            organizationUuid: 'org-1',
            userUuid: 'user-1',
        };

        await expect(
            (
                task as unknown as {
                    learnSandboxCommand(
                        jobId: string,
                        scheduledTime: Date,
                        commandPayload: LearnSandboxCommandPayload,
                    ): Promise<void>;
                }
            ).learnSandboxCommand('scheduler-job-1', new Date(), payload),
        ).rejects.toThrow(runError);
    });
});

describe('embed dashboard bulk export authorization context', () => {
    it.each([
        { format: SchedulerFormat.CSV, permissionsMode: 'default' as const },
        { format: SchedulerFormat.XLSX, permissionsMode: 'default' as const },
        { format: SchedulerFormat.CSV, permissionsMode: 'roles' as const },
        { format: SchedulerFormat.XLSX, permissionsMode: 'roles' as const },
    ] as const)(
        'passes the dashboard context to both tile downloads for $format in $permissionsMode mode',
        async ({ format, permissionsMode }) => {
            const base = buildAccount({ accountType: 'jwt' });
            const { projectUuid } = base.embed;
            const { organizationUuid } = base.embed.organization;
            const dashboardUuid = 'test-dashboard-uuid';
            const account = fromJwt({
                decodedToken: {
                    content: {
                        type: 'dashboard',
                        dashboardUuid,
                        canExportDashboardCsv: permissionsMode === 'default',
                        canExportCsv: false,
                    },
                    writeActions: {
                        userUuid: defaultSessionUser.userUuid,
                        writeSpaceUuids: ['space-1'],
                        permissionsMode,
                    },
                },
                embed: base.embed,
                content: base.access.content,
                userAttributes: defaultUserAttributes,
                source: 'embed-jwt',
                embedWriteUser: {
                    ...defaultSessionUser,
                    ability: new Ability<PossibleAbilities>([
                        {
                            action: 'view',
                            subject: 'EmbedDashboardCsvExport',
                            conditions: { projectUuid, organizationUuid },
                        },
                    ]),
                },
            });
            expect(
                account.user.ability.can(
                    'manage',
                    subject('ExportCsv', {
                        projectUuid,
                        organizationUuid,
                        metadata: { dashboardUuid },
                    }),
                ),
            ).toBe(true);
            expect(
                account.user.ability.can(
                    'export',
                    subject('Dashboard', {
                        projectUuid,
                        organizationUuid,
                        type: 'csv',
                    }),
                ),
            ).toBe(false);

            const downloadSyncQueryResults = vi.fn().mockResolvedValue({
                fileUrl: 'https://files.example/tile.csv',
            });
            const logSchedulerJob = vi.fn();
            const getAccountByUserUuid = vi.fn();
            const createZipDownloadUrl = vi
                .fn()
                .mockResolvedValue('https://files.example/dashboard.zip');
            const task = makeTaskWithDeps({
                lightdashConfig: lightdashConfigMock,
                analytics: asDep<'analytics'>({ trackAccount: vi.fn() }),
                fileStorageClient: asDep<'fileStorageClient'>({
                    isEnabled: () => true,
                }),
                featureFlagModel: asDep<'featureFlagModel'>({
                    get: vi.fn().mockResolvedValue({ enabled: false }),
                }),
                userService: asDep<'userService'>({ getAccountByUserUuid }),
                schedulerService: asDep<'schedulerService'>({
                    logSchedulerJob,
                    dashboardModel: {
                        getByIdOrSlug: vi.fn().mockResolvedValue({
                            uuid: dashboardUuid,
                            projectUuid,
                            organizationUuid,
                            filters: {
                                dimensions: [],
                                metrics: [],
                                tableCalculations: [],
                            },
                            tabs: [],
                            tiles: [
                                {
                                    uuid: 'chart-tile',
                                    type: DashboardTileTypes.SAVED_CHART,
                                    x: 0,
                                    y: 0,
                                    w: 6,
                                    h: 6,
                                    properties: { savedChartUuid: 'chart-1' },
                                },
                                {
                                    uuid: 'sql-tile',
                                    type: DashboardTileTypes.SQL_CHART,
                                    x: 6,
                                    y: 0,
                                    w: 6,
                                    h: 6,
                                    properties: { savedSqlUuid: 'sql-1' },
                                },
                            ],
                        }),
                    },
                    savedChartModel: {
                        get: vi.fn().mockResolvedValue({
                            name: 'Chart',
                            chartConfig: {
                                type: ChartType.CARTESIAN,
                                config: {},
                            },
                            tableConfig: { columnOrder: [] },
                        }),
                    },
                }),
                asyncQueryService: asDep<'asyncQueryService'>({
                    executeAsyncDashboardChartQuery: vi
                        .fn()
                        .mockResolvedValue({ queryUuid: 'chart-query' }),
                    executeAsyncDashboardSqlChartQuery: vi
                        .fn()
                        .mockResolvedValue({ queryUuid: 'sql-query' }),
                    savedSqlModel: {
                        getByUuid: vi.fn().mockResolvedValue({
                            name: 'SQL chart',
                            config: {},
                        }),
                    },
                    downloadSyncQueryResults,
                }),
            });
            Object.assign(task, {
                createZipDownloadUrl,
                getChartOrDashboard: vi.fn().mockResolvedValue({
                    url: 'http://localhost/dashboard',
                    minimalUrl: 'http://localhost/minimal/dashboard',
                    pageType: LightdashPage.DASHBOARD,
                    details: { name: 'Dashboard' },
                    projectUuid,
                    organizationUuid,
                }),
            });
            await task.exportContentForTest(
                {
                    resourceType: SchedulerResourceType.DASHBOARD,
                    resourceUuid: dashboardUuid,
                    format,
                    options: { formatted: true, limit: 'table' },
                    userUuid: account.user.id,
                    projectUuid,
                    organizationUuid,
                    schedulerUuid: undefined,
                    encodedJwt: 'embed-jwt',
                },
                account,
            );

            expect(getAccountByUserUuid).not.toHaveBeenCalled();
            expect(downloadSyncQueryResults).toHaveBeenCalledTimes(2);
            for (const queryUuid of ['chart-query', 'sql-query']) {
                expect(downloadSyncQueryResults).toHaveBeenCalledWith(
                    expect.objectContaining({
                        account,
                        queryUuid,
                        type:
                            format === SchedulerFormat.XLSX
                                ? DownloadFileType.XLSX
                                : DownloadFileType.CSV,
                    }),
                    expect.any(Object),
                    dashboardUuid,
                );
            }
            expect(createZipDownloadUrl).toHaveBeenCalledWith(
                expect.objectContaining({
                    files: expect.any(Array),
                    createdByUserUuid: null,
                }),
            );
            expect(logSchedulerJob).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    status: SchedulerJobStatus.COMPLETED,
                    details: expect.objectContaining({ numFailures: 0 }),
                }),
            );
        },
    );
});

describe('uploadGsheets — pivot routing', () => {
    const validPivotDetails: NonNullable<
        ReadyQueryResultsPage['pivotDetails']
    > = {
        totalColumnCount: 1,
        indexColumn: [
            {
                reference: 'orders_order_date',
                type: VizIndexType.TIME,
            },
        ],
        valuesColumns: [
            {
                referenceField: 'orders_count',
                pivotColumnName: 'orders_count_any_complete',
                aggregation: VizAggregationOptions.ANY,
                pivotValues: [
                    {
                        referenceField: 'orders_status',
                        value: 'complete',
                    },
                ],
            },
        ],
        groupByColumns: [{ reference: 'orders_status' }],
        sortBy: [],
        originalColumns: {},
    };
    const itemMap = buildItemMapFromColumns([
        { key: 'orders_order_date', type: 'date' },
        { key: 'orders_status', type: 'string' },
        { key: 'orders_count', type: 'number' },
    ]);
    const flatRows = [{ orders_order_date: '2026-08-04' }];
    const pivotedRows = [
        {
            orders_order_date: '2026-08-04',
            orders_count_any_complete: 42,
        },
    ];

    const makeChart = (hasPivotConfig: boolean) => ({
        uuid: 'chart-1',
        projectUuid: 'project-1',
        chartConfig: {
            type: ChartType.TABLE,
            config: {},
        },
        metricQuery: {
            dimensions: ['orders_order_date', 'orders_status'],
            metrics: ['orders_count'],
            filters: {},
            sorts: [],
            limit: 500,
            tableCalculations: [],
            additionalMetrics: [],
        },
        pivotConfig: hasPivotConfig
            ? { columns: ['orders_status'] }
            : undefined,
        tableConfig: {
            columnOrder: ['orders_order_date', 'orders_status', 'orders_count'],
        },
    });

    const setup = ({
        source,
        hasPivotConfig,
        pivotDetails,
        schedulerFilters,
        schedulerParameters,
        schedulerParameterControlValues,
        dashboardParameters,
        parameterControls,
        queryPollingTimeout = lightdashConfigMock.scheduler.queryPollingTimeout,
        tileCount = 1,
    }: {
        source: 'saved-chart' | 'dashboard';
        hasPivotConfig: boolean;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
        schedulerFilters?: Filters;
        schedulerParameters?: ParametersValuesMap;
        schedulerParameterControlValues?: DashboardScheduler['parameterControlValues'];
        dashboardParameters?: DashboardParameters;
        parameterControls?: DashboardParameterControl[];
        queryPollingTimeout?: number;
        tileCount?: number;
    }) => {
        const appendToSheet = vi.fn().mockResolvedValue(undefined);
        const appendCsvToSheet = vi.fn().mockResolvedValue(undefined);
        const uploadMetadata = vi.fn().mockResolvedValue(undefined);
        const logSchedulerJob = vi.fn().mockResolvedValue(undefined);
        const executeSavedChartQueryAndGetResults = vi.fn().mockResolvedValue({
            rows: pivotDetails ? pivotedRows : flatRows,
            fields: itemMap,
            pivotDetails,
            displayTimezone: null,
        });
        const executeDashboardChartQueryAndGetResults = vi
            .fn()
            .mockResolvedValue({
                rows: pivotDetails ? pivotedRows : flatRows,
                fields: itemMap,
                pivotDetails,
                displayTimezone: null,
            });
        const chart = makeChart(hasPivotConfig);
        const dashboardUuid = source === 'dashboard' ? 'dashboard-1' : null;
        const scheduler = {
            schedulerUuid: 'scheduler-1',
            name: 'Daily sync',
            createdBy: 'user-1',
            format: SchedulerFormat.GSHEETS,
            savedChartUuid: source === 'saved-chart' ? chart.uuid : null,
            dashboardUuid,
            savedSqlUuid: null,
            cron: '0 7 * * *',
            timezone: 'UTC',
            options: { gdriveId: 'sheet-1' },
            thresholds: undefined,
            filters: schedulerFilters,
            parameters: schedulerParameters,
            parameterControlValues: schedulerParameterControlValues,
        };
        const task = makeTaskWithDeps({
            googleDriveClient: asDep<'googleDriveClient'>({
                isEnabled: true,
                uploadMetadata,
                createNewTab: vi.fn().mockResolvedValue('Chart'),
                appendToSheet,
                appendCsvToSheet,
            }),
            schedulerService: asDep<'schedulerService'>({
                schedulerModel: {
                    getSchedulerAndTargets: vi
                        .fn()
                        .mockResolvedValue(scheduler),
                },
                savedChartModel: {
                    get: vi.fn().mockResolvedValue(chart),
                },
                getSchedulerDefaultTimezone: vi.fn().mockResolvedValue('UTC'),
                logSchedulerJob,
            }),
            userService: asDep<'userService'>({
                getSessionByUserUuid: vi.fn().mockResolvedValue({}),
                getAccountByUserUuid: vi.fn().mockResolvedValue({
                    user: { email: 'demo@lightdash.com' },
                    organization: { organizationUuid: 'org-1' },
                }),
                getRefreshToken: vi.fn().mockResolvedValue('refresh-token'),
            }),
            asyncQueryService: asDep<'asyncQueryService'>({
                executeSavedChartQueryAndGetResults,
                executeDashboardChartQueryAndGetResults,
            }),
            dashboardService: asDep<'dashboardService'>({
                getByIdOrSlug: vi.fn().mockResolvedValue({
                    uuid: dashboardUuid,
                    projectUuid: 'project-1',
                    filters: {
                        dimensions: [],
                        metrics: [],
                        tableCalculations: [],
                    },
                    tiles: Array.from({ length: tileCount }, (_, i) => ({
                        uuid: `tile-${i + 1}`,
                        type: DashboardTileTypes.SAVED_CHART,
                        properties: {
                            title: tileCount === 1 ? 'Chart' : `Chart ${i + 1}`,
                            savedChartUuid:
                                tileCount === 1 ? chart.uuid : `chart-${i + 1}`,
                        },
                    })),
                    displayTimezone: null,
                    parameters: dashboardParameters,
                    organizationUuid: 'org-1',
                    config: {
                        isDateZoomDisabled: false,
                        parameterControls,
                    },
                }),
            }),
            projectService: asDep<'projectService'>({
                projectParametersModel: { find: vi.fn().mockResolvedValue([]) },
            }),
            analytics: asDep<'analytics'>({ track: vi.fn() }),
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: {
                    ...lightdashConfigMock.scheduler,
                    queryPollingTimeout,
                },
                siteUrl: 'http://localhost:8090',
            }),
        });

        const run = (draft?: SendNowScheduler) =>
            (
                task as unknown as {
                    uploadGsheets(
                        jobId: string,
                        notification: GsheetsNotificationPayload,
                    ): Promise<void>;
                }
            ).uploadGsheets('job-1', {
                ...(draft
                    ? { scheduler: draft }
                    : {
                          schedulerUuid: scheduler.schedulerUuid,
                          jobGroup: 'scheduled_delivery',
                      }),
                scheduledTime: new Date('2026-08-04T07:00:00Z'),
                userUuid: 'user-1',
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
            });

        return {
            appendToSheet,
            appendCsvToSheet,
            uploadMetadata,
            logSchedulerJob,
            executeSavedChartQueryAndGetResults,
            executeDashboardChartQueryAndGetResults,
            run,
        };
    };

    it('writes an unsaved chart and its filters to the draft tab and reports the upload outcome', async () => {
        const {
            run,
            executeSavedChartQueryAndGetResults,
            appendToSheet,
            uploadMetadata,
            logSchedulerJob,
        } = setup({
            source: 'saved-chart',
            hasPivotConfig: false,
            pivotDetails: null,
        });
        const draft: SendNowScheduler = {
            savedChartUuid: 'chart-1',
            savedSqlUuid: null,
            appUuid: null,
            appName: null,
            dashboardUuid: null,
            name: 'Draft sync',
            createdBy: 'user-1',
            enabled: true,
            includeLinks: false,
            format: SchedulerFormat.GSHEETS,
            targets: [],
            useCachedResults: true,
            options: {
                gdriveId: 'draft-sheet',
                gdriveName: 'Draft',
                gdriveOrganizationName: '',
                url: '',
                tabName: 'Draft tab',
            },
            filters: {
                dimensions: {
                    id: 'filters',
                    and: [
                        {
                            id: 'filter',
                            target: { fieldId: 'orders_status' },
                            operator: FilterOperator.EQUALS,
                            values: ['complete'],
                        },
                    ],
                },
            },
        };
        await run(draft);
        expect(executeSavedChartQueryAndGetResults).toHaveBeenCalledWith(
            expect.objectContaining({
                schedulerFilters: draft.filters,
                invalidateCache: false,
            }),
            expect.anything(),
        );
        expect(appendToSheet.mock.calls[0].slice(0, 6)).toEqual([
            'refresh-token',
            'draft-sheet',
            flatRows,
            itemMap,
            false,
            'Draft tab',
        ]);
        expect(uploadMetadata).toHaveBeenCalledWith(
            'refresh-token',
            'draft-sheet',
            'One-time sync',
            undefined,
            expect.not.stringContaining('scheduler_uuid'),
        );
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({
                jobId: 'job-1',
                jobGroup: 'job-1',
                status: SchedulerJobStatus.COMPLETED,
                schedulerUuid: undefined,
            }),
        );

        appendToSheet.mockRejectedValueOnce(
            new Error('Spreadsheet access revoked'),
        );
        await expect(run(draft)).rejects.toThrow('Spreadsheet access revoked');
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: SchedulerJobStatus.ERROR,
                details: expect.objectContaining({
                    error: 'Spreadsheet access revoked',
                }),
            }),
        );
    });

    it('skips a superseded dashboard tab and still writes the other tabs and the metadata tab', async () => {
        const result = setup({
            source: 'dashboard',
            hasPivotConfig: false,
            pivotDetails: null,
            tileCount: 3,
        });
        let call = 0;
        result.appendToSheet.mockImplementation(async () => {
            call += 1;
            if (call === 2) {
                throw new GoogleSheetsSupersededError(
                    'A newer run took over the tab "Chart 2", so this run stopped.',
                );
            }
        });

        await result.run();

        expect(result.appendToSheet).toHaveBeenCalledTimes(3);
        expect(result.uploadMetadata).toHaveBeenCalledWith(
            'refresh-token',
            'sheet-1',
            expect.any(String),
            ['Chart 1', 'Chart 2', 'Chart 3'],
        );
        expect(result.logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: SchedulerJobStatus.COMPLETED }),
        );
    });

    // One tab: a newer run of the same sync took over the tab. Not a
    // failure, so no retry, no email and the sync stays on, but the run
    // does not claim to have completed either.
    it('logs a superseded saved-chart run without failing the delivery', async () => {
        const result = setup({
            source: 'saved-chart',
            hasPivotConfig: false,
            pivotDetails: null,
        });
        result.appendToSheet.mockRejectedValue(
            new GoogleSheetsSupersededError('A newer run took over the tab'),
        );

        await expect(result.run()).resolves.toBeUndefined();
        expect(result.logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: SchedulerJobStatus.ERROR,
                details: expect.objectContaining({
                    superseded: true,
                    error: 'A newer run took over the tab',
                }),
            }),
        );
        expect(result.logSchedulerJob).not.toHaveBeenCalledWith(
            expect.objectContaining({ status: SchedulerJobStatus.COMPLETED }),
        );
        expect(result.uploadMetadata).not.toHaveBeenCalled();
    });

    it.each(['saved-chart', 'dashboard'] as const)(
        'writes the %s metadata tab only after the data write succeeds',
        async (source) => {
            const ok = setup({
                source,
                hasPivotConfig: false,
                pivotDetails: null,
            });
            await ok.run();
            expect(ok.uploadMetadata).toHaveBeenCalledOnce();
            expect(
                ok.uploadMetadata.mock.invocationCallOrder[0],
            ).toBeGreaterThan(ok.appendToSheet.mock.invocationCallOrder[0]);

            const failed = setup({
                source,
                hasPivotConfig: false,
                pivotDetails: null,
            });
            failed.appendToSheet.mockRejectedValue(
                new Error('Internal error encountered.'),
            );
            await failed.run().catch(() => undefined);
            expect(failed.appendToSheet).toHaveBeenCalled();
            expect(failed.uploadMetadata).not.toHaveBeenCalled();
        },
    );

    it.each(['saved-chart', 'dashboard'] as const)(
        'exports flat %s results when stale pivot config has no SQL pivot details',
        async (source) => {
            const result = setup({
                source,
                hasPivotConfig: true,
                pivotDetails: null,
            });

            await result.run();

            expect(result.appendToSheet).toHaveBeenCalledOnce();
            expect(result.appendCsvToSheet).not.toHaveBeenCalled();
        },
    );

    it.each(['saved-chart', 'dashboard'] as const)(
        'exports pivoted %s results when SQL pivot details exist',
        async (source) => {
            const result = setup({
                source,
                hasPivotConfig: true,
                pivotDetails: validPivotDetails,
            });

            await result.run();

            expect(result.appendCsvToSheet).toHaveBeenCalledOnce();
            expect(result.appendToSheet).not.toHaveBeenCalled();
        },
    );

    it('keeps non-pivoted saved-chart results on the flat writer', async () => {
        const result = setup({
            source: 'saved-chart',
            hasPivotConfig: false,
            pivotDetails: null,
        });

        await result.run();

        expect(result.appendToSheet).toHaveBeenCalledOnce();
        expect(result.appendCsvToSheet).not.toHaveBeenCalled();
        expect(result.logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: 'completed' }),
        );
    });

    it('runs a saved-chart sync with the delivery filter overrides', async () => {
        const schedulerFilters: Filters = {
            dimensions: {
                id: 'delivery',
                and: [
                    {
                        id: 'status-rule',
                        target: { fieldId: 'orders_status' },
                        operator: FilterOperator.EQUALS,
                        values: ['shipped'],
                    },
                ],
            },
        };
        const result = setup({
            source: 'saved-chart',
            hasPivotConfig: false,
            pivotDetails: null,
            schedulerFilters,
        });

        await result.run();

        expect(result.executeSavedChartQueryAndGetResults).toHaveBeenCalledWith(
            expect.objectContaining({ chartUuid: 'chart-1', schedulerFilters }),
            expect.anything(),
        );
    });

    it('runs a dashboard sync with the delivery parameter overrides', async () => {
        const result = setup({
            source: 'dashboard',
            hasPivotConfig: false,
            pivotDetails: null,
            dashboardParameters: {
                'orders.status': {
                    parameterName: 'orders.status',
                    value: 'placed',
                },
                'orders.region': {
                    parameterName: 'orders.region',
                    value: 'EU',
                },
            },
            schedulerParameters: { 'orders.status': 'shipped' },
        });

        await result.run();

        expect(
            result.executeDashboardChartQueryAndGetResults,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                parameters: {
                    'orders.status': 'shipped',
                    'orders.region': 'EU',
                },
            }),
            expect.anything(),
        );
    });

    it.each(['saved-chart', 'dashboard'] as const)(
        'waits for the %s query with the configured scheduler polling timeout',
        async (source) => {
            const result = setup({
                source,
                hasPivotConfig: false,
                pivotDetails: null,
                queryPollingTimeout: 20 * 60 * 1000,
            });

            await result.run();

            const execute =
                source === 'saved-chart'
                    ? result.executeSavedChartQueryAndGetResults
                    : result.executeDashboardChartQueryAndGetResults;
            expect(execute).toHaveBeenCalledOnce();
            expect(execute.mock.calls[0][1]).toEqual({
                initialBackoffMs: 2000,
                maxBackoffMs: 5000,
                timeoutMs: 20 * 60 * 1000,
                source: 'scheduler',
            });
        },
    );

    describe('saved parameter controls', () => {
        it('runs each tile with the control that sets it', async () => {
            const result = setup({
                source: 'dashboard',
                hasPivotConfig: false,
                pivotDetails: null,
                dashboardParameters: {
                    'orders.status': {
                        parameterName: 'orders.status',
                        value: 'placed',
                    },
                },
                parameterControls: sharedStatusControls,
            });
            await result.run();
            expect(
                result.executeDashboardChartQueryAndGetResults.mock.calls[0][0]
                    .parameters,
            ).toEqual({ 'orders.status': 'returned' });
        });

        describe('delivery values by control', () => {
            const runTiles = async (
                options: Pick<
                    Parameters<typeof setup>[0],
                    'schedulerParameters' | 'schedulerParameterControlValues'
                >,
            ) => {
                const result = setup({
                    source: 'dashboard',
                    hasPivotConfig: false,
                    pivotDetails: null,
                    dashboardParameters: {
                        'orders.status': {
                            parameterName: 'orders.status',
                            value: 'placed',
                        },
                    },
                    parameterControls: sharedStatusControls,
                    tileCount: 2,
                    ...options,
                });
                await result.run();
                return Object.fromEntries(
                    result.executeDashboardChartQueryAndGetResults.mock.calls.map(
                        ([args]) => [args.tileUuid, args.parameters],
                    ),
                );
            };
            const controlValues = {
                sales: 'shipped',
                ops: 'completed',
                deleted: 'ignored',
            };

            it('gives two controls on one parameter their own values', async () => {
                await expect(
                    runTiles({
                        schedulerParameterControlValues: controlValues,
                    }),
                ).resolves.toEqual({
                    'tile-1': { 'orders.status': 'completed' },
                    'tile-2': { 'orders.status': 'shipped' },
                });
            });

            it('keeps the saved value of a control with no entry', async () => {
                await expect(
                    runTiles({
                        schedulerParameterControlValues: { ops: 'completed' },
                    }),
                ).resolves.toEqual({
                    'tile-1': { 'orders.status': 'completed' },
                    'tile-2': { 'orders.status': 'placed' },
                });
            });

            it('a delivery value by control beats one by parameter name', async () => {
                await expect(
                    runTiles({
                        schedulerParameters: { 'orders.status': 'by-name' },
                        schedulerParameterControlValues: controlValues,
                    }),
                ).resolves.toEqual({
                    'tile-1': { 'orders.status': 'completed' },
                    'tile-2': { 'orders.status': 'shipped' },
                });
            });

            it('without the field, runs as before', async () => {
                await expect(runTiles({})).resolves.toEqual({
                    'tile-1': { 'orders.status': 'returned' },
                    'tile-2': { 'orders.status': 'placed' },
                });
            });
        });
    });
});

describe('dashboard image and PDF live tile parameters', () => {
    it.each([
        [SchedulerFormat.IMAGE, false],
        [SchedulerFormat.PDF, false],
        [SchedulerFormat.PDF, true],
    ] as const)(
        'forwards tile values for %s, page per tab %s',
        async (format, pagePerTab) => {
            const tileParameters = {
                'tile-1': {
                    parameters: { region: 'US' },
                    excludedParameterKeys: [],
                },
            };
            const unfurlImage = vi.fn().mockResolvedValue({
                imageUrl: 'image',
                pdfFile: { fileName: 'pdf' },
            });
            const unfurlPdfCssPaged = vi.fn().mockResolvedValue({
                pdfFile: { fileName: 'pdf' },
                pdfPageCount: 1,
            });
            const task = makeTaskWithDeps({
                unfurlService: asDep<'unfurlService'>({
                    unfurlImage,
                    unfurlPdfCssPaged,
                }),
                fileStorageClient: asDep<'fileStorageClient'>({
                    isEnabled: () => false,
                }),
                persistentDownloadFileService:
                    asDep<'persistentDownloadFileService'>({
                        createPersistentUrl: vi.fn(),
                    }),
                lightdashConfig: asDep<'lightdashConfig'>({
                    scheduler: lightdashConfigMock.scheduler,
                    siteUrl: 'http://localhost:8090',
                }),
                analytics: asDep<'analytics'>({ trackAccount: vi.fn() }),
            });
            Object.assign(task, {
                getChartOrDashboard: vi.fn().mockResolvedValue({
                    url: 'http://localhost:8090/dashboard',
                    minimalUrl: 'http://localhost:8090/minimal',
                    pageType: LightdashPage.DASHBOARD,
                    details: { name: 'Dashboard' },
                    organizationUuid: 'org-1',
                    projectUuid: 'project-1',
                }),
            });
            await (
                task as unknown as {
                    getNotificationPageData(
                        ...args: unknown[]
                    ): Promise<unknown>;
                }
            ).getNotificationPageData(
                {
                    name: 'Export',
                    createdBy: 'user-1',
                    format,
                    savedChartUuid: null,
                    dashboardUuid: 'dashboard-1',
                    appUuid: null,
                    options: { pagePerTab },
                    filters: [],
                },
                'job',
                false,
                undefined,
                { tileParameters },
            );
            expect(
                pagePerTab ? unfurlPdfCssPaged : unfurlImage,
            ).toHaveBeenCalledWith(expect.objectContaining({ tileParameters }));
        },
    );
});

describe('delivery PDF file links', () => {
    it.each([
        [SchedulerFormat.PDF, false],
        [SchedulerFormat.PDF, true],
        [SchedulerFormat.IMAGE, false],
        [SchedulerFormat.IMAGE, true],
    ] as const)(
        'links the stored PDF for %s, page per tab %s, with the channel lifetime',
        async (format, pagePerTab) => {
            const createPersistentUrl = vi
                .fn()
                .mockResolvedValue('https://lightdash.example/api/v1/file/x');
            const task = makeTaskWithDeps({
                unfurlService: asDep<'unfurlService'>({
                    unfurlImage: vi.fn().mockResolvedValue({
                        imageUrl: 'image',
                        pdfFile: { fileName: 'single.pdf' },
                    }),
                    unfurlPdfCssPaged: vi.fn().mockResolvedValue({
                        pdfFile: { fileName: 'paged.pdf' },
                        pdfPageCount: 2,
                    }),
                }),
                fileStorageClient: asDep<'fileStorageClient'>({
                    isEnabled: () => false,
                }),
                persistentDownloadFileService:
                    asDep<'persistentDownloadFileService'>({
                        createPersistentUrl,
                    }),
                lightdashConfig: asDep<'lightdashConfig'>({
                    scheduler: lightdashConfigMock.scheduler,
                    siteUrl: 'http://localhost:8090',
                }),
            });
            Object.assign(task, {
                getChartOrDashboard: vi.fn().mockResolvedValue({
                    url: 'http://localhost:8090/dashboard',
                    minimalUrl: 'http://localhost:8090/minimal',
                    pageType: LightdashPage.DASHBOARD,
                    details: { name: 'Dashboard' },
                    organizationUuid: 'org-1',
                    projectUuid: 'project-1',
                }),
            });
            const page = await (
                task as unknown as {
                    getNotificationPageData(
                        ...args: unknown[]
                    ): Promise<PageData>;
                }
            ).getNotificationPageData(
                {
                    name: 'Delivery',
                    createdBy: 'user-1',
                    format,
                    savedChartUuid: null,
                    dashboardUuid: 'dashboard-1',
                    appUuid: null,
                    options:
                        format === SchedulerFormat.IMAGE
                            ? { withPdf: true, pagePerTab }
                            : { pagePerTab },
                    filters: [],
                },
                'job',
                false,
                3600,
            );

            const fileName = pagePerTab ? 'paged.pdf' : 'single.pdf';
            expect(createPersistentUrl).toHaveBeenCalledWith({
                s3Key: fileName,
                fileType: 'pdf',
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
                createdByUserUuid: 'user-1',
                accessMode: PersistentDownloadFileAccessMode.SIGNED,
                expirationSeconds: 3600,
                source: 'scheduler',
            });
            expect(page.pdfFile).toEqual({
                fileName,
                source: 'https://lightdash.example/api/v1/file/x',
            });
        },
    );
});

describe('dashboard CSV delivery — saved parameter controls', () => {
    const run = async ({
        exportParameters,
        tileParameters,
        embedParametersEnabled,
        embedParameters = embedParametersEnabled === undefined
            ? undefined
            : { enabled: embedParametersEnabled },
        legacyDashboard = false,
        schedulerParameters,
        schedulerParameterControlValues,
    }: {
        schedulerParameters?: ParametersValuesMap;
        schedulerParameterControlValues?: DashboardScheduler['parameterControlValues'];
        exportParameters?: ParametersValuesMap;
        tileParameters?: ExportContentPayload['tileParameters'];
        embedParametersEnabled?: boolean;
        embedParameters?: ParameterInteractivityOptions;
        legacyDashboard?: boolean;
    }) => {
        const executeAsyncDashboardChartQuery = vi
            .fn()
            .mockRejectedValue(new Error('stop after the query request'));
        const task = makeTaskWithDeps({
            schedulerService: asDep<'schedulerService'>({
                dashboardModel: {
                    getByIdOrSlug: vi.fn().mockResolvedValue({
                        uuid: 'dashboard-1',
                        organizationUuid: 'org-1',
                        projectUuid: 'project-1',
                        filters: {
                            dimensions: [],
                            metrics: [],
                            tableCalculations: [],
                        },
                        tabs: [],
                        tiles: ['tile-1', 'tile-2'].map((uuid, index) => ({
                            uuid,
                            type: DashboardTileTypes.SAVED_CHART,
                            x: 0,
                            y: index,
                            properties: {
                                title: uuid,
                                savedChartUuid: `chart-${uuid}`,
                            },
                        })),
                        parameters: {
                            'orders.status': {
                                parameterName: 'orders.status',
                                value: 'placed',
                            },
                        },
                        config: {
                            isDateZoomDisabled: false,
                            parameterControls: legacyDashboard
                                ? undefined
                                : sharedStatusControls,
                        },
                    }),
                },
                savedChartModel: {
                    get: vi.fn().mockResolvedValue({
                        chartConfig: { type: ChartType.TABLE, config: {} },
                    }),
                },
            }),
            asyncQueryService: asDep<'asyncQueryService'>({
                executeAsyncDashboardChartQuery,
            }),
            projectService: asDep<'projectService'>({
                projectParametersModel: { find: vi.fn().mockResolvedValue([]) },
            }),
            fileStorageClient: asDep<'fileStorageClient'>({
                isEnabled: () => false,
            }),
            analytics: asDep<'analytics'>({ trackAccount: vi.fn() }),
            slackClient: asDep<'slackClient'>({ isEnabled: false }),
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'http://localhost:8090',
            }),
        });
        Object.assign(task, {
            getChartOrDashboard: vi.fn().mockResolvedValue({
                url: 'http://localhost:8090/dashboard',
                minimalUrl: 'http://localhost:8090/minimal',
                pageType: LightdashPage.DASHBOARD,
                details: { name: 'Dashboard', description: undefined },
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
            }),
        });
        await (
            task as unknown as {
                getNotificationPageData(...args: unknown[]): Promise<unknown>;
            }
        ).getNotificationPageData(
            {
                name: 'Daily CSV',
                createdBy: 'user-1',
                format: SchedulerFormat.CSV,
                savedChartUuid: null,
                dashboardUuid: 'dashboard-1',
                appUuid: null,
                options: {},
                filters: [],
                parameters: schedulerParameters,
                parameterControlValues: schedulerParameterControlValues,
            },
            'job-1',
            false,
            undefined,
            { parameters: exportParameters, tileParameters },
            undefined,
            {
                user: { id: 'user-1' },
                isJwtUser: () => embedParameters !== undefined,
                access: { parameters: embedParameters },
                organization: { organizationUuid: 'org-1' },
            },
        );
        return Object.fromEntries(
            executeAsyncDashboardChartQuery.mock.calls.map(([args]) => [
                args.tileUuid,
                args.parameters,
            ]),
        );
    };

    it('runs each tile with the control that sets it', async () => {
        await expect(run({})).resolves.toEqual({
            'tile-1': { 'orders.status': 'returned' },
            'tile-2': { 'orders.status': 'placed' },
        });
    });

    it('a delivery value by control applies to the tiles that control sets', async () => {
        await expect(
            run({
                schedulerParameterControlValues: {
                    sales: 'shipped',
                    ops: 'completed',
                    deleted: 'ignored',
                },
            }),
        ).resolves.toEqual({
            'tile-1': { 'orders.status': 'completed' },
            'tile-2': { 'orders.status': 'shipped' },
        });
    });

    it('a delivery value by control beats one by parameter name on its tiles only', async () => {
        await expect(
            run({
                schedulerParameters: { 'orders.status': 'by-name' },
                schedulerParameterControlValues: { ops: 'completed' },
            }),
        ).resolves.toEqual({
            'tile-1': { 'orders.status': 'completed' },
            'tile-2': { 'orders.status': 'by-name' },
        });
    });

    it('an exported value applies to every control that sets the key', async () => {
        await expect(
            run({
                exportParameters: { 'orders.status': 'shipped' },
            }),
        ).resolves.toEqual({
            'tile-1': { 'orders.status': 'shipped' },
            'tile-2': { 'orders.status': 'shipped' },
        });
    });

    it('uses the current value of each tile for an export', async () => {
        const tileParameters = {
            'tile-1': {
                parameters: { 'orders.status': 'first' },
                excludedParameterKeys: [],
            },
            'tile-2': {
                parameters: { 'orders.status': 'second' },
                excludedParameterKeys: [],
            },
            'unknown-tile': {
                parameters: { 'orders.status': 'ignored' },
                excludedParameterKeys: [],
            },
        };
        await expect(run({ tileParameters })).resolves.toEqual({
            'tile-1': { 'orders.status': 'first' },
            'tile-2': { 'orders.status': 'second' },
        });
    });

    it('uses current values from a legacy dashboard', async () => {
        await expect(
            run({
                legacyDashboard: true,
                tileParameters: {
                    'tile-1': {
                        parameters: { 'orders.status': 'first' },
                        excludedParameterKeys: [],
                    },
                    'tile-2': {
                        parameters: {},
                        excludedParameterKeys: ['orders.status'],
                    },
                },
            }),
        ).resolves.toEqual({
            'tile-1': { 'orders.status': 'first' },
            'tile-2': {},
        });
    });

    it('ignores per-tile values for embeds without parameter interactivity', async () => {
        await expect(
            run({
                embedParametersEnabled: false,
                tileParameters: {
                    'tile-1': {
                        parameters: { 'orders.status': 'injected' },
                        excludedParameterKeys: [],
                    },
                },
            }),
        ).resolves.toEqual({
            'tile-1': { 'orders.status': 'returned' },
            'tile-2': { 'orders.status': 'placed' },
        });
    });

    describe('embed export parameters', () => {
        const everyTile = (parameters: ParametersValuesMap) => ({
            'tile-1': parameters,
            'tile-2': parameters,
        });

        it('layers saved values, then token values, then the viewer values', async () => {
            await expect(
                run({
                    legacyDashboard: true,
                    embedParameters: {
                        enabled: true,
                        values: { 'orders.status': 'token', region: 'EU' },
                    },
                    exportParameters: { region: 'US', channel: 'web' },
                }),
            ).resolves.toEqual(
                everyTile({
                    'orders.status': 'token',
                    region: 'US',
                    channel: 'web',
                }),
            );
        });

        it('drops a viewer value the token does not allow', async () => {
            await expect(
                run({
                    legacyDashboard: true,
                    embedParameters: {
                        enabled: true,
                        allowedParameters: ['region'],
                    },
                    exportParameters: {
                        region: 'US',
                        'orders.status': 'injected',
                    },
                }),
            ).resolves.toEqual(
                everyTile({ 'orders.status': 'placed', region: 'US' }),
            );
        });

        it('keeps token values but drops viewer values without interactivity', async () => {
            await expect(
                run({
                    legacyDashboard: true,
                    embedParameters: {
                        enabled: false,
                        values: { region: 'EU' },
                    },
                    exportParameters: {
                        region: 'US',
                        'orders.status': 'injected',
                    },
                }),
            ).resolves.toEqual(
                everyTile({ 'orders.status': 'placed', region: 'EU' }),
            );
        });

        it('runs each tile with its own picked value of a parameter the token allows', async () => {
            await expect(
                run({
                    embedParameters: {
                        enabled: true,
                        allowedParameters: ['orders.status'],
                    },
                    tileParameters: {
                        'tile-1': {
                            parameters: { 'orders.status': 'first' },
                            excludedParameterKeys: [],
                        },
                        'tile-2': {
                            parameters: { 'orders.status': 'second' },
                            excludedParameterKeys: [],
                        },
                    },
                }),
            ).resolves.toEqual({
                'tile-1': { 'orders.status': 'first' },
                'tile-2': { 'orders.status': 'second' },
            });
        });

        it('runs each tile with its own allowed value on a dashboard without saved controls', async () => {
            const tileParameters = {
                'tile-1': {
                    parameters: {
                        'orders.status': 'first',
                        region: 'injected',
                    },
                    excludedParameterKeys: ['orders.status'],
                },
            };
            const embedParameters = {
                enabled: true,
                allowedParameters: ['orders.status'],
            };
            await expect(
                run({
                    legacyDashboard: true,
                    embedParameters,
                    tileParameters,
                }),
            ).resolves.toEqual({
                'tile-1': { 'orders.status': 'first' },
                'tile-2': { 'orders.status': 'placed' },
            });
        });

        it('ignores a tile value the token does not allow and the viewer exclusions', async () => {
            await expect(
                run({
                    embedParameters: {
                        enabled: true,
                        allowedParameters: ['region'],
                        values: { 'orders.status': 'token' },
                    },
                    tileParameters: {
                        'tile-1': {
                            parameters: {
                                region: 'US',
                                'orders.status': 'injected',
                            },
                            excludedParameterKeys: ['orders.status'],
                        },
                    },
                }),
            ).resolves.toEqual({
                'tile-1': { 'orders.status': 'token', region: 'US' },
                'tile-2': { 'orders.status': 'token' },
            });
        });

        it('ignores a tile value for a saved control the token does not allow', async () => {
            await expect(
                run({
                    embedParameters: {
                        enabled: true,
                        allowedParameters: ['region'],
                    },
                    tileParameters: {
                        'tile-1': {
                            parameters: { 'orders.status': 'injected' },
                            excludedParameterKeys: ['orders.status'],
                        },
                        'tile-2': {
                            parameters: {},
                            excludedParameterKeys: ['orders.status'],
                        },
                    },
                }),
            ).resolves.toEqual({
                'tile-1': { 'orders.status': 'returned' },
                'tile-2': { 'orders.status': 'placed' },
            });
        });

        it('ignores tile values and keeps token values without interactivity', async () => {
            await expect(
                run({
                    embedParameters: {
                        enabled: false,
                        values: { region: 'EU' },
                    },
                    tileParameters: {
                        'tile-1': {
                            parameters: {
                                region: 'US',
                                'orders.status': 'injected',
                            },
                            excludedParameterKeys: ['orders.status'],
                        },
                    },
                }),
            ).resolves.toEqual({
                'tile-1': { 'orders.status': 'returned', region: 'EU' },
                'tile-2': { 'orders.status': 'placed', region: 'EU' },
            });
        });

        it('takes the tile values as sent when the viewer may change every parameter', async () => {
            await expect(
                run({
                    embedParameters: { enabled: true },
                    tileParameters: {
                        'tile-1': {
                            parameters: { 'orders.status': 'first' },
                            excludedParameterKeys: [],
                        },
                        'tile-2': {
                            parameters: {},
                            excludedParameterKeys: ['orders.status'],
                        },
                    },
                }),
            ).resolves.toEqual({
                'tile-1': { 'orders.status': 'first' },
                'tile-2': {},
            });
        });

        it('a non-embed export replaces the saved values with the exported ones', async () => {
            await expect(
                run({
                    legacyDashboard: true,
                    exportParameters: { region: 'US' },
                }),
            ).resolves.toEqual(everyTile({ region: 'US' }));
        });
    });
});

describe('dashboard CSV and XLSX delivery with a composer chart tile', () => {
    const statusFilter = {
        id: 'status-filter',
        label: undefined,
        target: { fieldId: 'orders_status', tableName: 'orders' },
        operator: FilterOperator.EQUALS,
        values: ['placed'],
    };
    const emptyFilters = { dimensions: [], metrics: [], tableCalculations: [] };
    const dashboard = {
        uuid: 'dashboard-1',
        name: 'Dashboard',
        organizationUuid: 'org-1',
        projectUuid: 'project-1',
        filters: { ...emptyFilters, dimensions: [statusFilter] },
        parameters: {},
        tabs: [],
        tiles: [
            {
                uuid: 'composer-tile',
                type: DashboardTileTypes.COMPOSER_CHART,
                x: 0,
                y: 1,
                properties: {
                    title: '',
                    composerChartUuid: 'composer-chart-1',
                    chartName: 'Composer',
                },
            },
            {
                uuid: 'classic-tile',
                type: DashboardTileTypes.SAVED_CHART,
                x: 0,
                y: 0,
                properties: { title: 'Classic', savedChartUuid: 'chart-1' },
            },
        ],
        config: { isDateZoomDisabled: false },
    };
    const runResults = (chartStageQueryUuid: string | null) => ({
        queries: [
            {
                nodeId: 'orders',
                sourceType: QuerySourceType.SEMANTIC_LAYER,
                queryUuid: 'orders-q',
            },
            {
                nodeId: 'result',
                sourceType: QuerySourceType.PYTHON,
                queryUuid: 'terminal-q',
            },
        ],
        chartStageQueryUuid,
        fields: {
            orders_total_order_amount: {
                fieldType: FieldType.METRIC,
                type: MetricType.SUM,
                name: 'total_order_amount',
                label: 'Total order amount',
                table: 'orders',
                tableLabel: 'Orders',
                sql: '',
                hidden: false,
            },
        },
    });
    const account = {
        user: { id: 'user-1', type: 'registered' },
        isJwtUser: () => false,
        organization: { organizationUuid: 'org-1' },
    };

    const setupDelivery = ({
        run,
        download = async ({ queryUuid }: { queryUuid: string }) => ({
            fileUrl: `https://files/${queryUuid}`,
        }),
    }: {
        run: Mock;
        download?: (args: { queryUuid: string }) => Promise<unknown>;
    }) => {
        const downloadSyncQueryResults = vi.fn(download);
        const task = makeTaskWithDeps({
            schedulerService: asDep<'schedulerService'>({
                dashboardModel: {
                    getByIdOrSlug: vi.fn(async () =>
                        structuredClone(dashboard),
                    ),
                },
                savedChartModel: {
                    get: vi.fn().mockResolvedValue({
                        name: 'Classic',
                        chartConfig: { type: ChartType.TABLE, config: {} },
                        tableConfig: { columnOrder: [] },
                    }),
                },
                logSchedulerJob: vi.fn(),
            }),
            asyncQueryService: asDep<'asyncQueryService'>({
                executeAsyncDashboardChartQuery: vi
                    .fn()
                    .mockResolvedValue({ queryUuid: 'classic-q' }),
                downloadSyncQueryResults,
            }),
            composerChartService: asDep<'composerChartService'>({
                run,
                get: vi.fn().mockResolvedValue({
                    name: 'Composer',
                    pipeline: { terminalNodeId: 'result' },
                }),
            }),
            userService: asDep<'userService'>({
                getAccountByUserUuid: vi.fn().mockResolvedValue(account),
            }),
            projectService: asDep<'projectService'>({
                projectParametersModel: {
                    find: vi.fn().mockResolvedValue([]),
                },
            }),
            featureFlagModel: asDep<'featureFlagModel'>({
                get: vi.fn().mockResolvedValue({ enabled: false }),
            }),
            fileStorageClient: asDep<'fileStorageClient'>({
                isEnabled: () => true,
            }),
            analytics: asDep<'analytics'>({ trackAccount: vi.fn() }),
            slackClient: asDep<'slackClient'>({ isEnabled: false }),
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'http://localhost:8090',
            }),
        });
        const createZipDownloadUrl = vi.fn().mockResolvedValue('zip-url');
        Object.assign(task, {
            createZipDownloadUrl,
            getChartOrDashboard: vi.fn().mockResolvedValue({
                url: 'http://localhost:8090/dashboard',
                minimalUrl: 'http://localhost:8090/minimal',
                pageType: LightdashPage.DASHBOARD,
                details: { name: 'Dashboard', description: undefined },
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
            }),
        });
        const deliver = (format: SchedulerFormat) =>
            (
                task as unknown as {
                    getNotificationPageData(
                        ...args: unknown[]
                    ): Promise<NotificationPayloadBase['page']>;
                }
            ).getNotificationPageData(
                {
                    name: 'Daily export',
                    createdBy: 'user-1',
                    format,
                    savedChartUuid: null,
                    dashboardUuid: 'dashboard-1',
                    appUuid: null,
                    options: {},
                    filters: [{ ...statusFilter, values: ['shipped'] }],
                    parameters: { region: 'EU' },
                },
                'job-1',
                false,
                undefined,
                undefined,
                undefined,
                account,
            );
        const exportZip = () =>
            (
                task as unknown as {
                    exportCsvDashboard(...args: unknown[]): Promise<void>;
                }
            ).exportCsvDashboard('job-1', new Date(), {
                dashboardUuid: 'dashboard-1',
                dashboardFilters: dashboard.filters,
                dateZoomGranularity: undefined,
                selectedTabs: null,
                userUuid: 'user-1',
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
            });
        return {
            deliver,
            exportZip,
            createZipDownloadUrl,
            downloadSyncQueryResults,
        };
    };

    const fileNames = (page: NotificationPayloadBase['page']) =>
        page.csvUrls?.map(({ filename }) => filename);

    it.each([SchedulerFormat.CSV, SchedulerFormat.XLSX])(
        'delivers the rows the composer tile draws, in layout order (%s)',
        async (format) => {
            const { deliver, downloadSyncQueryResults } = setupDelivery({
                run: vi.fn().mockResolvedValue(runResults('stage-q')),
            });
            const page = await deliver(format);
            expect(fileNames(page)).toEqual(['Classic', 'Composer']);
            expect(page.csvUrls?.[1].path).toBe('https://files/stage-q');
            expect(page.failures).toBeUndefined();
            // The split stage has no governed labels of its own
            expect(downloadSyncQueryResults).toHaveBeenCalledWith(
                expect.objectContaining({
                    queryUuid: 'stage-q',
                    customLabels: {
                        orders_total_order_amount: 'Total order amount',
                    },
                }),
                expect.anything(),
            );
        },
    );

    it('delivers the terminal node when the run has no chart stage', async () => {
        const { deliver } = setupDelivery({
            run: vi.fn().mockResolvedValue(runResults(null)),
        });
        const page = await deliver(SchedulerFormat.CSV);
        expect(page.csvUrls?.[1].path).toBe('https://files/terminal-q');
    });

    it("runs the tile as a scheduled delivery with the schedule's filters and parameters", async () => {
        const run = vi.fn().mockResolvedValue(runResults(null));
        const { deliver } = setupDelivery({ run });
        await deliver(SchedulerFormat.CSV);
        expect(run).toHaveBeenCalledWith(
            account,
            'project-1',
            'composer-chart-1',
            {
                dashboardUuid: 'dashboard-1',
                tileUuid: 'composer-tile',
                dashboardFilters: expect.objectContaining({
                    dimensions: [
                        expect.objectContaining({
                            id: 'status-filter',
                            values: ['shipped'],
                        }),
                    ],
                }),
                parameters: { region: 'EU' },
                excludedParameterKeys: [],
                invalidateCache: true,
                dateZoom: null,
            },
            QueryExecutionContext.SCHEDULED_DELIVERY,
        );
    });

    it.each([
        ['the run errors', new Error('Python node raised ValueError')],
        [
            'the creator lacks the flag',
            new FeatureNotEnabledError(FeatureFlags.ComposerCharts),
        ],
    ])(
        'ships the other tiles and reports the composer tile when %s',
        async (_, error) => {
            const { deliver } = setupDelivery({
                run: vi.fn().mockRejectedValue(error),
            });
            const page = await deliver(SchedulerFormat.CSV);
            expect(fileNames(page)).toEqual(['Classic']);
            expect(page.failures).toEqual([
                {
                    type: PartialFailureType.DASHBOARD_COMPOSER_CHART,
                    composerChartUuid: 'composer-chart-1',
                    chartName: 'Composer',
                    tileUuid: 'composer-tile',
                    error: expect.any(String),
                },
            ]);
        },
    );

    it('says a flag-off composer tile is not included', async () => {
        const { deliver } = setupDelivery({
            run: vi
                .fn()
                .mockRejectedValue(
                    new FeatureNotEnabledError(FeatureFlags.ComposerCharts),
                ),
        });
        const page = await deliver(SchedulerFormat.CSV);
        expect(page.failures?.[0]).toMatchObject({
            error: expect.stringMatching(/not included/i),
        });
    });

    it('reports a composer tile that times out as its own partial failure', async () => {
        const { deliver } = setupDelivery({
            run: vi.fn().mockResolvedValue(runResults(null)),
            download: async ({ queryUuid }) => {
                if (queryUuid === 'terminal-q') {
                    throw new QueryPollingTimeoutError(180_000);
                }
                return { fileUrl: `https://files/${queryUuid}` };
            },
        });
        const page = await deliver(SchedulerFormat.XLSX);
        expect(fileNames(page)).toEqual(['Classic']);
        expect(page.failures).toEqual([
            expect.objectContaining({
                type: PartialFailureType.DASHBOARD_COMPOSER_CHART,
                tileUuid: 'composer-tile',
                error: 'Timed out after 180s waiting for the query to finish',
            }),
        ]);
    });

    it('adds the composer tile to the on-demand dashboard CSV zip', async () => {
        const run = vi.fn().mockResolvedValue(runResults('stage-q'));
        const { exportZip, createZipDownloadUrl } = setupDelivery({ run });
        await exportZip();
        expect(run.mock.calls[0][4]).toBe(QueryExecutionContext.CSV);
        expect(createZipDownloadUrl.mock.calls[0][0].files).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    chartName: 'Composer',
                    localPath: 'https://files/stage-q',
                }),
            ]),
        );
    });
});

describe('uploadGsheets — SQL chart values', () => {
    it('preserves numbers and booleans while retaining text, blank, and date values', async () => {
        const row = {
            orders_any_complete: 42,
            rate: -0.125,
            zero: 0,
            active: true,
            inactive: false,
            numericText: '000042',
            nullValue: null,
            missingValue: undefined,
            date: new Date('2026-09-30T12:00:00Z'),
        };
        const appendCsvToSheet = vi.fn().mockResolvedValue(undefined);
        const uploadMetadata = vi.fn().mockResolvedValue(undefined);
        const task = makeTaskWithDeps({
            googleDriveClient: asDep<'googleDriveClient'>({
                isEnabled: true,
                uploadMetadata,
                appendCsvToSheet,
            }),
            schedulerService: asDep<'schedulerService'>({
                schedulerModel: {
                    getSchedulerAndTargets: vi.fn().mockResolvedValue({
                        schedulerUuid: 'scheduler-1',
                        name: 'SQL chart sync',
                        createdBy: 'user-1',
                        format: SchedulerFormat.GSHEETS,
                        savedChartUuid: null,
                        dashboardUuid: null,
                        savedSqlUuid: 'sql-chart-1',
                        appUuid: null,
                        cron: '0 7 * * *',
                        timezone: 'UTC',
                        options: { gdriveId: 'sheet-1', tabName: 'Results' },
                    }),
                },
                getSchedulerDefaultTimezone: vi.fn().mockResolvedValue('UTC'),
                logSchedulerJob: vi.fn().mockResolvedValue(undefined),
            }),
            userService: asDep<'userService'>({
                getSessionByUserUuid: vi.fn().mockResolvedValue({}),
                getAccountByUserUuid: vi.fn().mockResolvedValue({
                    user: { email: 'demo@lightdash.com' },
                    organization: { organizationUuid: 'org-1' },
                }),
                getRefreshToken: vi.fn().mockResolvedValue('refresh-token'),
            }),
            asyncQueryService: asDep<'asyncQueryService'>({
                savedSqlModel: {
                    getByUuid: vi.fn().mockResolvedValue({
                        slug: 'sql-chart',
                        project: { projectUuid: 'project-1' },
                    }),
                },
                executeSqlChartQueryAndGetResults: vi.fn().mockResolvedValue({
                    rows: [row],
                }),
            }),
            analytics: asDep<'analytics'>({ track: vi.fn() }),
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'http://localhost:8090',
            }),
        });

        await (
            task as unknown as {
                uploadGsheets(
                    jobId: string,
                    notification: GsheetsNotificationPayload,
                ): Promise<void>;
            }
        ).uploadGsheets('job-1', {
            schedulerUuid: 'scheduler-1',
            scheduledTime: new Date('2026-09-30T07:00:00Z'),
            jobGroup: 'scheduled_delivery',
            userUuid: 'user-1',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
        });

        expect(appendCsvToSheet).toHaveBeenCalledExactlyOnceWith(
            'refresh-token',
            'sheet-1',
            [
                Object.keys(row),
                [
                    42,
                    -0.125,
                    0,
                    true,
                    false,
                    '000042',
                    '',
                    '',
                    '2026-09-30T12:00:00.000Z',
                ],
            ],
            'Results',
        );
        // The metadata tab is written only after the data is in.
        expect(uploadMetadata.mock.invocationCallOrder[0]).toBeGreaterThan(
            appendCsvToSheet.mock.invocationCallOrder[0],
        );
    });
});

describe('handleScheduledDelivery execution identity', () => {
    const persistedScheduler = {
        schedulerUuid: 'scheduler-1',
        slug: 'scheduler',
        name: 'scheduler',
        createdAt: new Date('2026-08-03T09:00:00Z'),
        updatedAt: new Date('2026-08-03T09:00:00Z'),
        createdBy: 'scheduler-owner',
        createdByName: 'Scheduler Owner',
        format: SchedulerFormat.CSV,
        cron: '0 9 * * *',
        savedChartUuid: 'chart-1',
        savedChartName: 'Chart',
        dashboardUuid: null,
        dashboardName: null,
        savedSqlUuid: null,
        savedSqlName: null,
        appUuid: null,
        appName: null,
        options: { formatted: true, limit: 'table' },
        enabled: true,
        includeLinks: true,
        plainTextEmail: false,
        useCachedResults: false,
        targets: [],
    } as SchedulerAndTargets;

    const setup = (scheduler = persistedScheduler) => {
        const pauseDeliveryWithoutTargets = vi.fn().mockResolvedValue(true);
        const logSchedulerJob = vi.fn();
        const getSessionByUserUuid = vi.fn(async (userUuid: string) => ({
            userUuid,
        }));
        const getAccountByUserUuid = vi.fn(async (userUuid: string) => ({
            userUuid,
        }));
        const setSchedulerEnabled = vi.fn().mockResolvedValue(undefined);
        const canRunJobsAs = vi.fn().mockResolvedValue(true);
        const task = makeTaskWithDeps({
            schedulerService: asDep<'schedulerService'>({
                schedulerModel: {
                    getSchedulerAndTargets: vi
                        .fn()
                        .mockResolvedValue(scheduler),
                    pauseDeliveryWithoutTargets,
                },
                logSchedulerJob,
                setSchedulerEnabled,
            }),
            userService: asDep<'userService'>({
                getSessionByUserUuid,
                getAccountByUserUuid,
                canRunJobsAs,
            }),
            analytics: asDep<'analytics'>({ track: vi.fn() }),
        });

        const run = (executionUserUuid?: string) =>
            (
                task as unknown as {
                    handleScheduledDelivery(
                        jobId: string,
                        scheduledTime: Date,
                        payload: ScheduledDeliveryPayload,
                        isFinalAttempt: boolean,
                    ): Promise<void>;
                }
            ).handleScheduledDelivery(
                'job-1',
                new Date('2026-08-03T10:00:00Z'),
                {
                    schedulerUuid: persistedScheduler.schedulerUuid,
                    organizationUuid: 'org-1',
                    projectUuid: 'project-1',
                    userUuid: 'job-actor',
                    executionUserUuid,
                },
                true,
            );

        return {
            task,
            run,
            logSchedulerJob,
            pauseDeliveryWithoutTargets,
            getSessionByUserUuid,
            getAccountByUserUuid,
            setSchedulerEnabled,
            canRunJobsAs,
        };
    };

    it('skips preparation and pauses a persisted empty delivery independently of the execution user', async () => {
        const {
            run,
            pauseDeliveryWithoutTargets,
            logSchedulerJob,
            getAccountByUserUuid,
        } = setup();
        await run('triggering-user');
        expect(pauseDeliveryWithoutTargets).toHaveBeenCalledExactlyOnceWith(
            persistedScheduler.schedulerUuid,
            new Date('2026-08-03T10:00:00Z'),
            undefined,
            {
                actorUserUuid: null,
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
            },
        );
        expect(getAccountByUserUuid).not.toHaveBeenCalled();
        expect(logSchedulerJob).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                status: SchedulerJobStatus.COMPLETED,
                details: expect.objectContaining({
                    partialFailures: [
                        { type: PartialFailureType.MISSING_TARGETS },
                    ],
                }),
            }),
        );
    });

    it('keeps the existing owner-authorized pause for an empty threshold alert', async () => {
        const { run, setSchedulerEnabled, pauseDeliveryWithoutTargets } = setup(
            {
                ...persistedScheduler,
                thresholds: [thresholdLessThanMock],
            },
        );
        await run('triggering-user');
        expect(setSchedulerEnabled).toHaveBeenCalledExactlyOnceWith(
            { userUuid: persistedScheduler.createdBy },
            persistedScheduler.schedulerUuid,
            false,
            'The delivery has no recipients or destinations.',
        );
        expect(pauseDeliveryWithoutTargets).not.toHaveBeenCalled();
    });

    const withTargets = {
        ...persistedScheduler,
        targets: [{ recipient: 'recipient@example.org' }],
    } as SchedulerAndTargets;
    it.each([
        ['triggering-user', 'triggering-user'],
        [undefined, 'scheduler-owner'],
    ])(
        'prepares persisted runs as the triggerer or owner (%s)',
        async (triggerer, expected) => {
            const { run, getSessionByUserUuid, getAccountByUserUuid } =
                setup(withTargets);
            const stop = new Error('stop at account lookup');
            getAccountByUserUuid.mockRejectedValueOnce(stop);
            await expect(run(triggerer)).rejects.toBe(stop);
            expect(getSessionByUserUuid).toHaveBeenCalledExactlyOnceWith(
                expected,
            );
            expect(getAccountByUserUuid).toHaveBeenCalledExactlyOnceWith(
                expected,
            );
        },
    );

    it('skips a queued delivery whose user may no longer run jobs', async () => {
        const { run, canRunJobsAs, getAccountByUserUuid, logSchedulerJob } =
            setup(withTargets);
        canRunJobsAs.mockResolvedValueOnce(false);

        await run();

        expect(canRunJobsAs).toHaveBeenCalledExactlyOnceWith({
            userUuid: 'scheduler-owner',
        });
        expect(getAccountByUserUuid).not.toHaveBeenCalled();
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: SchedulerJobStatus.ERROR,
                details: expect.objectContaining({
                    error: expect.stringContaining('deactivated'),
                }),
            }),
        );
    });

    it('ignores an execution-user override on an inline client payload', async () => {
        const { task, getSessionByUserUuid, getAccountByUserUuid } = setup();

        const stop = new Error('stop at account lookup');
        getAccountByUserUuid.mockRejectedValueOnce(stop);
        await expect(
            (
                task as unknown as {
                    handleScheduledDelivery(
                        jobId: string,
                        scheduledTime: Date,
                        payload: ScheduledDeliveryPayload,
                        isFinalAttempt: boolean,
                    ): Promise<void>;
                }
            ).handleScheduledDelivery(
                'job-1',
                new Date('2026-08-03T10:00:00Z'),
                {
                    ...withTargets,
                    schedulerUuid: undefined,
                    createdBy: 'authenticated-caller',
                    organizationUuid: 'org-1',
                    projectUuid: 'project-1',
                    userUuid: 'authenticated-caller',
                    executionUserUuid: 'forged-user',
                } as unknown as ScheduledDeliveryPayload,
                true,
            ),
        ).rejects.toBe(stop);

        expect(getSessionByUserUuid).toHaveBeenCalledTimes(1);
        expect(getSessionByUserUuid).toHaveBeenCalledWith(
            'authenticated-caller',
        );
        expect(getAccountByUserUuid).toHaveBeenCalledWith(
            'authenticated-caller',
        );
    });
});

const APP_ROW = {
    project_uuid: 'project-1',
    organization_uuid: 'org-1',
    name: 'Sales App',
    description: 'Sales overview',
};

const readyItem = (
    overrides: Partial<Extract<CapturedQuery, { status: 'ready' }>> = {},
): CapturedQuery => ({
    status: 'ready',
    captureKey: 'v1:key-1',
    label: 'Revenue by month',
    exploreName: 'orders',
    queryUuid: 'query-1',
    order: 0,
    rowCount: 42,
    limitReached: false,
    ...overrides,
});

const errorItem = (
    overrides: Partial<Extract<CapturedQuery, { status: 'error' }>> = {},
): CapturedQuery => ({
    status: 'error',
    captureKey: 'v1:key-err',
    label: 'Broken query',
    exploreName: null,
    queryUuid: null,
    order: 9,
    error: 'Query timed out',
    ...overrides,
});

const manifestOf = (
    items: CapturedQuery[],
    overflowCount = 0,
): DeliveryCaptureManifest => ({ version: 1, items, overflowCount });

const appScheduler = (
    overrides: Partial<CreateSchedulerAndTargets> = {},
): CreateSchedulerAndTargets =>
    ({
        name: 'App delivery',
        createdBy: 'user-1',
        format: SchedulerFormat.CSV,
        cron: '0 9 * * *',
        timezone: 'UTC',
        savedChartUuid: null,
        dashboardUuid: null,
        savedSqlUuid: null,
        appUuid: 'app-1',
        appName: 'Sales App',
        options: { formatted: true, limit: 'table' },
        enabled: true,
        includeLinks: true,
        plainTextEmail: false,
        useCachedResults: false,
        targets: [],
        ...overrides,
    }) as CreateSchedulerAndTargets;

type PageData = NotificationPayloadBase['page'];

const callGetNotificationPageData = (
    task: SchedulerTask,
    scheduler: CreateSchedulerAndTargets,
    appCaptureManifest?: DeliveryCaptureManifest,
    expirationSecondsOverride?: number,
): Promise<PageData> =>
    (
        task as unknown as {
            getNotificationPageData(
                scheduler: CreateSchedulerAndTargets,
                jobId: string,
                isFinalAttempt: boolean,
                expirationSecondsOverride?: number,
                exportOptions?: undefined,
                appCaptureManifest?: DeliveryCaptureManifest,
            ): Promise<PageData>;
        }
    ).getNotificationPageData(
        scheduler,
        'job-1',
        false,
        expirationSecondsOverride,
        undefined,
        appCaptureManifest,
    );

describe('getNotificationPageData — app CSV/XLSX branch', () => {
    const setup = ({
        download,
        fileStorageEnabled = false,
        rerun,
        rerunAppliedLimit = 10000,
        queryRowCount = 100,
        getQueryHistory,
    }: {
        download?: (args: { queryUuid: string }) => Promise<{
            fileUrl: string;
            s3FileUrl?: string;
        }>;
        fileStorageEnabled?: boolean;
        rerun?: (args: {
            queryUuid: string;
        }) => Promise<
            | { outcome: 'executed'; queryUuid: string; appliedLimit: number }
            | { outcome: 'noImprovementPossible' }
        >;
        // Default rerun outcome's applied limit, when `rerun` isn't overridden.
        rerunAppliedLimit?: number;
        // Default getAsyncQueryHistory row count, when `getQueryHistory` isn't overridden.
        queryRowCount?: number | null;
        getQueryHistory?: (args: {
            queryUuid: string;
        }) => Promise<{ totalRowCount: number | null }>;
    } = {}) => {
        const downloadSyncQueryResults = vi.fn(
            download ??
                (async ({ queryUuid }: { queryUuid: string }) => ({
                    fileUrl: `https://files.example.com/${queryUuid}`,
                    s3FileUrl: `s3://bucket/${queryUuid}`,
                })),
        );
        const executeAsyncUnboundedRerunFromQueryHistory = vi.fn(
            rerun ??
                (async ({ queryUuid }: { queryUuid: string }) => ({
                    outcome: 'executed' as const,
                    queryUuid: `${queryUuid}-rerun`,
                    appliedLimit: rerunAppliedLimit,
                })),
        );
        const getAsyncQueryHistory = vi.fn(
            getQueryHistory ?? (async () => ({ totalRowCount: queryRowCount })),
        );
        const findAppByUuid = vi.fn().mockResolvedValue(APP_ROW);
        const trackAccount = vi.fn();
        const task = makeTaskWithDeps({
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'https://lightdash.example.com',
                headlessBrowser: {
                    internalLightdashHost: 'http://lightdash-dev:3000',
                },
                query: {},
            }),
            schedulerService: asDep<'schedulerService'>({
                appModel: { findAppByUuid },
            }),
            userService: asDep<'userService'>({
                getAccountByUserUuid: vi.fn().mockResolvedValue({
                    user: { id: 'user-id-1' },
                    organization: { organizationUuid: 'org-1' },
                }),
            }),
            analytics: asDep<'analytics'>({ trackAccount, track: vi.fn() }),
            fileStorageClient: asDep<'fileStorageClient'>({
                isEnabled: () => fileStorageEnabled,
            }),
            asyncQueryService: asDep<'asyncQueryService'>({
                downloadSyncQueryResults,
                executeAsyncUnboundedRerunFromQueryHistory,
                getAsyncQueryHistory,
            }),
            slackClient: asDep<'slackClient'>({ isEnabled: false }),
        });
        return {
            task,
            downloadSyncQueryResults,
            executeAsyncUnboundedRerunFromQueryHistory,
            getAsyncQueryHistory,
            findAppByUuid,
            trackAccount,
        };
    };

    it('downloads every ready query and names the files after the capture labels', async () => {
        const { task, downloadSyncQueryResults } = setup();

        const page = await callGetNotificationPageData(
            task,
            appScheduler(),
            manifestOf([
                readyItem({
                    captureKey: 'v1:a',
                    label: 'Revenue by month',
                    queryUuid: 'query-a',
                    order: 0,
                }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Orders by status',
                    queryUuid: 'query-b',
                    order: 1,
                }),
                readyItem({
                    captureKey: 'v1:c',
                    label: 'Top customers',
                    queryUuid: 'query-c',
                    order: 2,
                }),
            ]),
            604800,
        );

        expect(downloadSyncQueryResults).toHaveBeenCalledTimes(3);
        expect(downloadSyncQueryResults.mock.calls[0][0]).toMatchObject({
            projectUuid: 'project-1',
            queryUuid: 'query-a',
            type: DownloadFileType.CSV,
            accessMode: PersistentDownloadFileAccessMode.SIGNED,
            onlyRaw: false,
            expirationSecondsOverride: 604800,
        });
        expect(page.csvUrls).toHaveLength(3);
        expect(page.csvUrls?.map((file) => file.chartName)).toEqual([
            'Revenue by month',
            'Orders by status',
            'Top customers',
        ]);
        page.csvUrls?.forEach((file) => {
            expect(file.truncated).toBe(false);
        });
        expect(page.csvUrls?.[0].filename).toMatch(
            /^csv-Revenue by month-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-\d{4}\.csv$/,
        );
        expect(page.csvUrls?.[0].path).toBe(
            'https://files.example.com/query-a',
        );
        expect(page.csvUrls?.[0].localPath).toBe('s3://bucket/query-a');
        expect(page.failures ?? []).toEqual([]);
        expect(page.notices ?? []).toEqual([]);
    });

    it('passes onlyRaw when the scheduler asks for unformatted values', async () => {
        const { task, downloadSyncQueryResults } = setup();

        await callGetNotificationPageData(
            task,
            appScheduler({ options: { formatted: false, limit: 'table' } }),
            manifestOf([readyItem()]),
        );

        expect(downloadSyncQueryResults.mock.calls[0][0]).toMatchObject({
            onlyRaw: true,
        });
    });

    it('requests XLSX downloads for an XLSX scheduler', async () => {
        const { task, downloadSyncQueryResults } = setup();

        const page = await callGetNotificationPageData(
            task,
            appScheduler({
                format: SchedulerFormat.XLSX,
                options: { formatted: true, limit: 'table' },
            }),
            manifestOf([readyItem({ label: 'Revenue' })]),
        );

        expect(downloadSyncQueryResults.mock.calls[0][0]).toMatchObject({
            type: DownloadFileType.XLSX,
        });
        expect(page.csvUrls?.[0].filename).toMatch(
            /^xlsx-Revenue-[\d-]+\.xlsx$/,
        );
    });

    it('merges the files into a single workbook when the layout is workbook', async () => {
        const { task } = setup({ fileStorageEnabled: true });
        const createWorkbookDownloadUrl = vi.fn().mockResolvedValue({
            url: 'https://lightdash.example.com/api/v1/file/abc',
            s3FileUrl: 'https://files.example.com/workbook.xlsx',
            numFileFailures: 0,
        });
        (task as unknown as Record<string, unknown>).createWorkbookDownloadUrl =
            createWorkbookDownloadUrl;

        const page = await callGetNotificationPageData(
            task,
            appScheduler({
                format: SchedulerFormat.XLSX,
                options: {
                    formatted: true,
                    limit: 'table',
                    xlsxFileLayout: 'workbook',
                },
            }),
            manifestOf([
                readyItem({ label: 'Revenue', queryUuid: 'query-a' }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Orders',
                    queryUuid: 'query-b',
                    order: 1,
                }),
            ]),
        );

        expect(createWorkbookDownloadUrl).toHaveBeenCalledTimes(1);
        expect(
            createWorkbookDownloadUrl.mock.calls[0][0].files.map(
                (file: { chartName?: string }) => file.chartName,
            ),
        ).toEqual(['Revenue', 'Orders']);
        expect(createWorkbookDownloadUrl.mock.calls[0][0]).toMatchObject({
            workbookNameBase: 'Sales App',
        });
        expect(page.csvUrls).toEqual([
            {
                filename: 'Sales App',
                path: 'https://lightdash.example.com/api/v1/file/abc',
                localPath: 'https://files.example.com/workbook.xlsx',
                truncated: false,
            },
        ]);
    });

    it('delivers the ready queries and reports render-stage failures for the errored ones', async () => {
        const { task, downloadSyncQueryResults } = setup();

        const page = await callGetNotificationPageData(
            task,
            appScheduler(),
            manifestOf([
                readyItem({ label: 'Revenue', queryUuid: 'query-a' }),
                errorItem({
                    captureKey: 'v1:boom',
                    label: 'Broken query',
                    error: 'Query timed out',
                }),
            ]),
        );

        expect(downloadSyncQueryResults).toHaveBeenCalledTimes(1);
        expect(page.csvUrls).toHaveLength(1);
        expect(page.failures).toEqual([
            {
                type: PartialFailureType.APP_QUERY,
                stage: 'render',
                captureKey: 'v1:boom',
                label: 'Broken query',
                error: 'Query timed out',
            },
        ]);
    });

    it('reports a download-stage failure and still delivers the rest', async () => {
        const { task } = setup({
            download: async ({ queryUuid }) => {
                if (queryUuid === 'query-b') {
                    throw new Error('storage unavailable');
                }
                return { fileUrl: `https://files.example.com/${queryUuid}` };
            },
        });

        const page = await callGetNotificationPageData(
            task,
            appScheduler(),
            manifestOf([
                readyItem({ label: 'Revenue', queryUuid: 'query-a' }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Orders',
                    queryUuid: 'query-b',
                    order: 1,
                }),
            ]),
        );

        expect(page.csvUrls).toHaveLength(1);
        expect(page.csvUrls?.[0].chartName).toBe('Revenue');
        expect(page.failures).toEqual([
            {
                type: PartialFailureType.APP_QUERY,
                stage: 'download',
                captureKey: 'v1:b',
                label: 'Orders',
                error: 'storage unavailable',
            },
        ]);
    });

    it('throws when every download fails', async () => {
        const { task } = setup({
            download: async () => {
                throw new Error('storage unavailable');
            },
        });

        await expect(
            callGetNotificationPageData(
                task,
                appScheduler(),
                manifestOf([
                    readyItem({ queryUuid: 'query-a' }),
                    readyItem({
                        captureKey: 'v1:b',
                        queryUuid: 'query-b',
                        order: 1,
                    }),
                ]),
            ),
        ).rejects.toThrow(/all app delivery downloads failed/i);
    });

    it('reports dropped queries as a capture overflow failure', async () => {
        const { task } = setup();

        const page = await callGetNotificationPageData(
            task,
            appScheduler(),
            manifestOf([readyItem()], 2),
        );

        expect(page.failures).toEqual([
            {
                type: PartialFailureType.APP_CAPTURE_OVERFLOW,
                droppedCount: 2,
            },
        ]);
    });

    it('reports a limit-reached query as a notice, never as a failure', async () => {
        const { task } = setup();

        const page = await callGetNotificationPageData(
            task,
            appScheduler(),
            manifestOf([
                readyItem({ label: 'Revenue', rowCount: 500 }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Orders',
                    queryUuid: 'query-b',
                    order: 1,
                    rowCount: 5000,
                    limitReached: true,
                }),
            ]),
        );

        expect(page.notices).toEqual([
            { type: 'limit_reached', label: 'Orders', rowCount: 5000 },
        ]);
        expect(page.failures ?? []).toEqual([]);
        expect(page.csvUrls).toHaveLength(2);
    });

    it('drops the limit notice when that query never made it into a file', async () => {
        const { task } = setup({
            download: async ({ queryUuid }) => {
                if (queryUuid === 'query-b') {
                    throw new Error('storage unavailable');
                }
                return { fileUrl: `https://files.example.com/${queryUuid}` };
            },
        });

        const page = await callGetNotificationPageData(
            task,
            appScheduler(),
            manifestOf([
                readyItem({ label: 'Revenue', queryUuid: 'query-a' }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Orders',
                    queryUuid: 'query-b',
                    order: 1,
                    rowCount: 5000,
                    limitReached: true,
                }),
            ]),
        );

        expect(page.csvUrls).toHaveLength(1);
        expect(page.notices ?? []).toEqual([]);
        expect(page.failures).toEqual([
            {
                type: PartialFailureType.APP_QUERY,
                stage: 'download',
                captureKey: 'v1:b',
                label: 'Orders',
                error: 'storage unavailable',
            },
        ]);
    });

    describe('limit: all — unbounded rerun of limit-hit queries', () => {
        const manifestWithOneLimitHit = () =>
            manifestOf([
                readyItem({
                    label: 'Revenue',
                    queryUuid: 'query-a',
                    rowCount: 42,
                    limitReached: false,
                }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Orders',
                    queryUuid: 'query-b',
                    order: 1,
                    rowCount: 5000,
                    limitReached: true,
                }),
            ]);

        it('re-runs only limit-reached entries, leaving under-limit entries untouched', async () => {
            const { task, executeAsyncUnboundedRerunFromQueryHistory } =
                setup();

            await callGetNotificationPageData(
                task,
                appScheduler({ options: { formatted: true, limit: 'all' } }),
                manifestWithOneLimitHit(),
            );

            expect(
                executeAsyncUnboundedRerunFromQueryHistory,
            ).toHaveBeenCalledTimes(1);
            expect(
                executeAsyncUnboundedRerunFromQueryHistory.mock.calls[0][0],
            ).toMatchObject({
                projectUuid: 'project-1',
                queryUuid: 'query-b',
            });
        });

        it('never re-runs anything when the scheduler limit is table', async () => {
            const { task, executeAsyncUnboundedRerunFromQueryHistory } =
                setup();

            await callGetNotificationPageData(
                task,
                appScheduler(),
                manifestWithOneLimitHit(),
            );

            expect(
                executeAsyncUnboundedRerunFromQueryHistory,
            ).not.toHaveBeenCalled();
        });

        // Pins the row-count-vs-applied-limit check: the default fixture's
        // rerun applies a limit of 10000 and reports 100 rows back, so the
        // rerun is genuinely complete (rowCount < appliedLimit).
        it('downloads the rerun queryUuid, and drops the limit notice, when the rerun genuinely completes', async () => {
            const { task, downloadSyncQueryResults, getAsyncQueryHistory } =
                setup();

            const page = await callGetNotificationPageData(
                task,
                appScheduler({ options: { formatted: true, limit: 'all' } }),
                manifestWithOneLimitHit(),
            );

            expect(downloadSyncQueryResults).toHaveBeenCalledTimes(2);
            expect(downloadSyncQueryResults.mock.calls[1][0]).toMatchObject({
                queryUuid: 'query-b-rerun',
            });
            expect(getAsyncQueryHistory).toHaveBeenCalledWith(
                expect.objectContaining({ queryUuid: 'query-b-rerun' }),
            );
            expect(page.csvUrls).toHaveLength(2);
            expect(page.notices ?? []).toEqual([]);
            expect(page.failures ?? []).toEqual([]);
        });

        // Wide-query case: the export's cell-based cap (e.g. floor(cells /
        // columns) for a 25-column query) can land at or below the query's
        // own already-captured limit. Rerunning would return no more rows,
        // so the service reports 'noImprovementPossible' and the worker must
        // not execute a second query at all.
        it('never downloads a rerun result when the export limit would not improve on the captured query (wide-query case)', async () => {
            const {
                task,
                downloadSyncQueryResults,
                executeAsyncUnboundedRerunFromQueryHistory,
            } = setup({
                rerun: async () => ({ outcome: 'noImprovementPossible' }),
            });

            const page = await callGetNotificationPageData(
                task,
                appScheduler({ options: { formatted: true, limit: 'all' } }),
                manifestWithOneLimitHit(),
            );

            expect(
                executeAsyncUnboundedRerunFromQueryHistory,
            ).toHaveBeenCalledTimes(1);
            expect(downloadSyncQueryResults).toHaveBeenCalledTimes(2);
            expect(
                downloadSyncQueryResults.mock.calls.map(
                    (call) => (call[0] as { queryUuid: string }).queryUuid,
                ),
            ).toEqual(['query-a', 'query-b']);
            expect(page.csvUrls).toHaveLength(2);
            expect(page.notices).toEqual([
                { type: 'limit_reached', label: 'Orders', rowCount: 5000 },
            ]);
            expect(page.failures ?? []).toEqual([]);
        });

        // The rerun executes and downloads fine, but the fresh result still
        // hit its own (larger) row cap — a bigger file, but still
        // truthfully truncated, so the notice must survive.
        it('keeps the limit-reached notice when the unbounded rerun itself hits the export cap', async () => {
            const { task, downloadSyncQueryResults } = setup({
                rerunAppliedLimit: 8000,
                queryRowCount: 8000,
            });

            const page = await callGetNotificationPageData(
                task,
                appScheduler({ options: { formatted: true, limit: 'all' } }),
                manifestWithOneLimitHit(),
            );

            expect(downloadSyncQueryResults.mock.calls[1][0]).toMatchObject({
                queryUuid: 'query-b-rerun',
            });
            expect(page.csvUrls).toHaveLength(2);
            expect(page.notices).toEqual([
                { type: 'limit_reached', label: 'Orders', rowCount: 5000 },
            ]);
            expect(page.failures ?? []).toEqual([]);
        });

        it('delivers the capped file and keeps the notice when the rerun fails, reporting an APP_QUERY rerun failure', async () => {
            const { task, downloadSyncQueryResults } = setup({
                rerun: async () => {
                    throw new Error('warehouse timeout');
                },
            });

            const page = await callGetNotificationPageData(
                task,
                appScheduler({ options: { formatted: true, limit: 'all' } }),
                manifestWithOneLimitHit(),
            );

            // The capped item still downloads under its original queryUuid.
            expect(downloadSyncQueryResults.mock.calls[1][0]).toMatchObject({
                queryUuid: 'query-b',
            });
            expect(page.csvUrls).toHaveLength(2);
            expect(page.notices).toEqual([
                { type: 'limit_reached', label: 'Orders', rowCount: 5000 },
            ]);
            expect(page.failures).toEqual([
                {
                    type: PartialFailureType.APP_QUERY,
                    stage: 'rerun',
                    captureKey: 'v1:b',
                    label: 'Orders',
                    error: expect.stringContaining('warehouse timeout'),
                },
            ]);
        });

        it('falls back to the capped download when the rerun succeeded but its own download fails, reporting a rerun failure', async () => {
            const { task, downloadSyncQueryResults } = setup({
                download: async ({ queryUuid }) => {
                    if (queryUuid === 'query-b-rerun') {
                        throw new Error('poll timeout');
                    }
                    return {
                        fileUrl: `https://files.example.com/${queryUuid}`,
                    };
                },
            });

            const page = await callGetNotificationPageData(
                task,
                appScheduler({ options: { formatted: true, limit: 'all' } }),
                manifestWithOneLimitHit(),
            );

            // The rerun result download is attempted first, then the
            // fallback to the still-valid capped original.
            expect(downloadSyncQueryResults).toHaveBeenCalledTimes(3);
            expect(downloadSyncQueryResults.mock.calls[1][0]).toMatchObject({
                queryUuid: 'query-b-rerun',
            });
            expect(downloadSyncQueryResults.mock.calls[2][0]).toMatchObject({
                queryUuid: 'query-b',
            });
            expect(page.csvUrls).toHaveLength(2);
            expect(page.notices).toEqual([
                { type: 'limit_reached', label: 'Orders', rowCount: 5000 },
            ]);
            expect(page.failures).toEqual([
                {
                    type: PartialFailureType.APP_QUERY,
                    stage: 'rerun',
                    captureKey: 'v1:b',
                    label: 'Orders',
                    error: expect.stringContaining('poll timeout'),
                },
            ]);
        });

        it('reports a single download failure, not a double-counted rerun failure, when both the rerun result and the capped fallback fail to download', async () => {
            const { task, downloadSyncQueryResults } = setup({
                download: async ({ queryUuid }) => {
                    if (queryUuid === 'query-b-rerun') {
                        throw new Error('poll timeout');
                    }
                    if (queryUuid === 'query-b') {
                        throw new Error('capped result also gone');
                    }
                    return {
                        fileUrl: `https://files.example.com/${queryUuid}`,
                    };
                },
            });

            const page = await callGetNotificationPageData(
                task,
                appScheduler({ options: { formatted: true, limit: 'all' } }),
                manifestWithOneLimitHit(),
            );

            expect(downloadSyncQueryResults).toHaveBeenCalledTimes(3);
            expect(page.csvUrls).toHaveLength(1);
            expect(page.csvUrls?.[0].chartName).toBe('Revenue');
            // No notice (the item never shipped) and no extra 'rerun'
            // failure alongside the 'download' one.
            expect(page.notices ?? []).toEqual([]);
            expect(page.failures).toEqual([
                {
                    type: PartialFailureType.APP_QUERY,
                    stage: 'download',
                    captureKey: 'v1:b',
                    label: 'Orders',
                    error: expect.stringContaining('poll timeout'),
                },
            ]);
        });
    });

    it('throws when the render captured no successful queries', async () => {
        const { task, downloadSyncQueryResults } = setup();

        await expect(
            callGetNotificationPageData(
                task,
                appScheduler(),
                manifestOf([errorItem()]),
            ),
        ).rejects.toThrow(/captured no successful queries/i);
        expect(downloadSyncQueryResults).not.toHaveBeenCalled();
    });

    it('throws when no capture manifest was provided', async () => {
        const { task } = setup();

        await expect(
            callGetNotificationPageData(task, appScheduler()),
        ).rejects.toThrow(/requires a capture manifest/i);
    });

    it('suffixes filenames that collide once sanitized', async () => {
        const { task } = setup();

        const page = await callGetNotificationPageData(
            task,
            appScheduler(),
            manifestOf([
                readyItem({ label: 'Q/A', queryUuid: 'query-a' }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Q:A',
                    queryUuid: 'query-b',
                    order: 1,
                }),
            ]),
        );

        const filenames = page.csvUrls?.map((file) => file.filename) ?? [];
        expect(filenames[0]).toMatch(/^csv-Q_A-[\d-]+\.csv$/);
        expect(filenames[1]).toMatch(/^csv-Q_A-[\d-]+ \(2\)\.csv$/);
    });
});

const gsheetsAppScheduler = (overrides: Record<string, unknown> = {}) => ({
    schedulerUuid: 'scheduler-1',
    name: 'Daily app sync',
    createdBy: 'user-1',
    format: SchedulerFormat.GSHEETS,
    savedChartUuid: null,
    dashboardUuid: null,
    savedSqlUuid: null,
    appUuid: 'app-1',
    appName: 'Sales App',
    cron: '0 7 * * *',
    timezone: 'UTC',
    options: { gdriveId: 'sheet-1', showFilters: false },
    thresholds: undefined,
    filters: undefined,
    ...overrides,
});

describe('uploadGsheets — app branch', () => {
    const setup = ({
        manifest = manifestOf([readyItem()]),
        captureAppDeliveryManifest: captureOverride,
        getRawAsyncQueryResults: getRawOverride,
    }: {
        manifest?: DeliveryCaptureManifest;
        captureAppDeliveryManifest?: Mock;
        getRawAsyncQueryResults?: (args: { queryUuid: string }) => Promise<{
            rows: Record<string, unknown>[];
            fields: Record<string, unknown>;
            displayTimezone: string | null;
            metricQuery?: MetricQuery;
        }>;
    } = {}) => {
        const scheduler = gsheetsAppScheduler();
        const captureAppDeliveryManifest =
            captureOverride ?? vi.fn().mockResolvedValue(manifest);
        const createNewTab = vi.fn().mockResolvedValue(undefined);
        const appendCsvToSheet = vi.fn().mockResolvedValue(undefined);
        const uploadMetadata = vi.fn().mockResolvedValue(undefined);
        const logSchedulerJob = vi.fn().mockResolvedValue(undefined);
        const getRawAsyncQueryResults = vi.fn(
            getRawOverride ??
                (async () => ({
                    rows: [{ orders_id: 1, orders_status: 'complete' }],
                    fields: {},
                    displayTimezone: null,
                    metricQuery: {
                        exploreName: 'orders',
                        dimensions: ['orders_id', 'orders_status'],
                        metrics: [],
                        filters: {},
                        sorts: [],
                        limit: 500,
                        tableCalculations: [],
                    },
                })),
        );

        const task = makeTaskWithDeps({
            googleDriveClient: asDep<'googleDriveClient'>({
                isEnabled: true,
                createNewTab,
                appendCsvToSheet,
                uploadMetadata,
            }),
            schedulerService: asDep<'schedulerService'>({
                schedulerModel: {
                    getSchedulerAndTargets: vi
                        .fn()
                        .mockResolvedValue(scheduler),
                },
                getSchedulerDefaultTimezone: vi.fn().mockResolvedValue('UTC'),
                appModel: {
                    findAppByUuid: vi.fn().mockResolvedValue(APP_ROW),
                },
                logSchedulerJob,
            }),
            userService: asDep<'userService'>({
                getSessionByUserUuid: vi.fn().mockResolvedValue({}),
                getAccountByUserUuid: vi.fn().mockResolvedValue({
                    user: { email: 'demo@lightdash.com' },
                    organization: { organizationUuid: 'org-1' },
                }),
                getRefreshToken: vi.fn().mockResolvedValue('refresh-token'),
            }),
            asyncQueryService: asDep<'asyncQueryService'>({
                getRawAsyncQueryResults,
            }),
            unfurlService: asDep<'unfurlService'>({
                captureAppDeliveryManifest,
            }),
            analytics: asDep<'analytics'>({ track: vi.fn() }),
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'https://lightdash.example.com',
                headlessBrowser: {
                    internalLightdashHost: 'http://lightdash-dev:3000',
                },
            }),
        });

        const run = () =>
            (
                task as unknown as {
                    uploadGsheets(
                        jobId: string,
                        notification: {
                            schedulerUuid: string;
                            scheduledTime: Date;
                            jobGroup: string;
                            userUuid: string;
                            organizationUuid: string;
                            projectUuid: string;
                        },
                    ): Promise<void>;
                }
            ).uploadGsheets('job-1', {
                schedulerUuid: scheduler.schedulerUuid,
                scheduledTime: new Date('2026-08-04T07:00:00Z'),
                jobGroup: 'scheduled_delivery',
                userUuid: 'user-1',
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
            });

        return {
            scheduler,
            run,
            captureAppDeliveryManifest,
            createNewTab,
            appendCsvToSheet,
            uploadMetadata,
            logSchedulerJob,
            getRawAsyncQueryResults,
        };
    };

    it('creates one tab per ready item and writes the metadata tab with the frequency, source link and tab list', async () => {
        const {
            run,
            createNewTab,
            appendCsvToSheet,
            uploadMetadata,
            logSchedulerJob,
        } = setup({
            manifest: manifestOf([
                readyItem({
                    captureKey: 'v1:a',
                    label: 'Revenue by month',
                    queryUuid: 'query-a',
                    order: 0,
                }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Orders by status',
                    queryUuid: 'query-b',
                    order: 1,
                }),
            ]),
        });

        await run();

        // appendCsvToSheet creates the tab itself — a separate explicit
        // createNewTab call would just be a second write against the quota.
        expect(createNewTab).not.toHaveBeenCalled();
        expect(appendCsvToSheet).toHaveBeenCalledTimes(2);
        expect(appendCsvToSheet.mock.calls[0][3]).toBe('Revenue by month');
        expect(appendCsvToSheet.mock.calls[1][3]).toBe('Orders by status');
        expect(uploadMetadata).toHaveBeenCalledWith(
            'refresh-token',
            'sheet-1',
            expect.any(String),
            ['Revenue by month', 'Orders by status'],
            expect.stringContaining('/apps/app-1/view'),
        );
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: 'completed' }),
        );
    });

    // A network-level failure is classified transient by the client; the task
    // must report it as retryable so the worker never disables the sync.
    it('reports a persistent transient Google error as a retryable delivery failure', async () => {
        const { run, appendCsvToSheet } = setup();
        appendCsvToSheet.mockRejectedValue(
            new GoogleSheetsTransientError(
                'request to https://oauth2.googleapis.com/token failed, reason: socket hang up',
            ),
        );

        await expect(run()).rejects.toMatchObject({
            name: 'SchedulerDeliveryError',
            policy: { type: 'retry' },
        } satisfies Partial<SchedulerDeliveryError>);
    });

    it('keeps a Sheets delivery retryable when its BigQuery table is temporarily missing', async () => {
        const { run, getRawAsyncQueryResults } = setup();
        getRawAsyncQueryResults.mockRejectedValue(
            new WarehouseQueryError(
                'Not found: Table example:dataset.daily_orders',
            ),
        );

        await expect(run()).rejects.toMatchObject({
            name: 'SchedulerDeliveryError',
            policy: { type: 'retry' },
        } satisfies Partial<SchedulerDeliveryError>);
    });

    it('reports an unreadable Snowflake key as a non-retryable delivery failure', async () => {
        const { run, getRawAsyncQueryResults } = setup();
        const error = new WarehouseConnectionError(
            `Snowflake error: ${SNOWFLAKE_PRIVATE_KEY_UNREADABLE_MESSAGE}`,
        );
        error.cause = new SnowflakePrivateKeyError(
            SNOWFLAKE_PRIVATE_KEY_UNREADABLE_MESSAGE,
        );
        getRawAsyncQueryResults.mockRejectedValue(error);

        await expect(run()).rejects.toMatchObject({
            name: 'SchedulerDeliveryError',
            policy: {
                type: 'pauseImmediately',
                reason: 'The delivery could not connect to the warehouse. Check the project connection.',
            },
        } satisfies Partial<SchedulerDeliveryError>);
    });

    it('reports an unexpected Google error as a non-retryable delivery failure', async () => {
        const { run, appendCsvToSheet } = setup();
        appendCsvToSheet.mockRejectedValue(
            new UnexpectedGoogleSheetsError('Unknown object'),
        );

        await expect(run()).rejects.toMatchObject({
            name: 'SchedulerDeliveryError',
            policy: {
                type: 'pauseImmediately',
                reason: 'Google Sheets rejected the upload.',
            },
        } satisfies Partial<SchedulerDeliveryError>);
    });

    // A newer run of the same sync took over one tab and writes it. The other
    // tabs and the metadata tab still go on.
    it('skips a superseded app tab and still writes the other tabs and the metadata tab', async () => {
        const { run, appendCsvToSheet, uploadMetadata, logSchedulerJob } =
            setup({
                manifest: manifestOf([
                    readyItem({
                        captureKey: 'v1:a',
                        label: 'Tab 1',
                        queryUuid: 'query-a',
                        order: 0,
                    }),
                    readyItem({
                        captureKey: 'v1:b',
                        label: 'Tab 2',
                        queryUuid: 'query-b',
                        order: 1,
                    }),
                    readyItem({
                        captureKey: 'v1:c',
                        label: 'Tab 3',
                        queryUuid: 'query-c',
                        order: 2,
                    }),
                ]),
            });
        appendCsvToSheet.mockImplementation(
            async (
                _token: string,
                _id: string,
                _rows: unknown,
                tab: string,
            ) => {
                if (tab === 'Tab 2') {
                    throw new GoogleSheetsSupersededError(
                        'A newer run took over the tab "Tab 2", so this run stopped.',
                    );
                }
            },
        );

        await run();

        expect(appendCsvToSheet.mock.calls.map((call) => call[3])).toEqual([
            'Tab 1',
            'Tab 2',
            'Tab 3',
        ]);
        expect(uploadMetadata).toHaveBeenCalledOnce();
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: SchedulerJobStatus.COMPLETED }),
        );
    });

    // The data is in; the metadata tab only says when it was synced.
    it('logs a failed metadata write after the data is in as a warning, and completes', async () => {
        const { run, appendCsvToSheet, uploadMetadata, logSchedulerJob } =
            setup();
        uploadMetadata.mockRejectedValue(
            new UnexpectedGoogleSheetsError('Unknown object'),
        );

        await expect(run()).resolves.toBeUndefined();
        expect(appendCsvToSheet).toHaveBeenCalledOnce();
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: SchedulerJobStatus.COMPLETED }),
        );
    });

    // The metadata tab must list what was actually written, not the raw
    // capture labels — a duplicate label is sanitized and suffixed before it
    // becomes a real tab name.
    it('lists the actual sanitized+suffixed tab names in the metadata tab for duplicate labels', async () => {
        const { run, uploadMetadata } = setup({
            manifest: manifestOf([
                readyItem({
                    captureKey: 'v1:a',
                    label: 'Revenue',
                    queryUuid: 'query-a',
                    order: 0,
                }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Revenue',
                    queryUuid: 'query-b',
                    order: 1,
                }),
            ]),
        });

        await run();

        expect(uploadMetadata).toHaveBeenCalledWith(
            'refresh-token',
            'sheet-1',
            expect.any(String),
            ['Revenue (c9ea)', 'Revenue (73b6)'],
            expect.stringContaining('/apps/app-1/view'),
        );
    });

    it('pages rows for each ready item via the completed query, unbounded', async () => {
        const { run, getRawAsyncQueryResults } = setup({
            manifest: manifestOf([readyItem({ queryUuid: 'query-xyz' })]),
        });

        await run();

        expect(getRawAsyncQueryResults).toHaveBeenCalledTimes(1);
        expect(getRawAsyncQueryResults.mock.calls[0][0]).toMatchObject({
            projectUuid: 'project-1',
            queryUuid: 'query-xyz',
        });
        // Same unbounded row bound the chart/dashboard gsheets branches use —
        // no maxRows cap, unlike the AI-augmentation caller of this method.
        expect(getRawAsyncQueryResults.mock.calls[0][0]).not.toHaveProperty(
            'maxRows',
        );
    });

    it('prepends the current query filters with their AND/OR relationships', async () => {
        const { scheduler, run, appendCsvToSheet } = setup({
            getRawAsyncQueryResults: async () => ({
                rows: [{ orders_status: 'complete' }],
                fields: {
                    orders_status: {
                        name: 'status',
                        label: 'Order status',
                        type: DimensionType.STRING,
                        table: 'orders',
                        tableLabel: 'Orders',
                        fieldType: FieldType.DIMENSION,
                        sql: '${TABLE}.status',
                        hidden: false,
                    },
                    customers_id: {
                        name: 'id',
                        label: 'Customer id',
                        type: DimensionType.NUMBER,
                        table: 'customers',
                        tableLabel: 'Customers',
                        fieldType: FieldType.DIMENSION,
                        sql: '${TABLE}.id',
                        hidden: false,
                    },
                    customers_created_raw: {
                        name: 'created_raw',
                        label: 'Customers created raw',
                        type: DimensionType.TIMESTAMP,
                        table: 'customers',
                        tableLabel: 'Customers',
                        fieldType: FieldType.DIMENSION,
                        sql: '${TABLE}.created_at',
                        hidden: false,
                    },
                    customers_last_name: {
                        name: 'last_name',
                        label: 'Customers last name',
                        type: DimensionType.STRING,
                        table: 'customers',
                        tableLabel: 'Customers',
                        fieldType: FieldType.DIMENSION,
                        sql: '${TABLE}.last_name',
                        hidden: false,
                    },
                    orders_total_revenue: {
                        name: 'total_revenue',
                        label: 'Total revenue',
                        type: DimensionType.NUMBER,
                        table: 'orders',
                        tableLabel: 'Orders',
                        fieldType: FieldType.METRIC,
                        sql: '${TABLE}.total_revenue',
                        hidden: false,
                    },
                },
                displayTimezone: null,
                metricQuery: {
                    exploreName: 'orders',
                    dimensions: ['orders_status'],
                    metrics: ['orders_total_revenue'],
                    filters: {
                        dimensions: {
                            id: 'group-1',
                            and: [
                                {
                                    id: 'filter-1',
                                    target: { fieldId: 'customers_id' },
                                    operator: FilterOperator.EQUALS,
                                    values: [40],
                                },
                                {
                                    id: 'group-2',
                                    or: [
                                        {
                                            id: 'filter-2',
                                            target: {
                                                fieldId:
                                                    'customers_created_raw',
                                            },
                                            operator: FilterOperator.NOT_NULL,
                                        },
                                        {
                                            id: 'filter-3',
                                            target: {
                                                fieldId: 'customers_last_name',
                                            },
                                            operator: FilterOperator.NOT_NULL,
                                        },
                                    ],
                                },
                            ],
                        },
                        metrics: {
                            id: 'group-3',
                            and: [
                                {
                                    id: 'filter-4',
                                    target: {
                                        fieldId: 'orders_total_revenue',
                                    },
                                    operator: FilterOperator.GREATER_THAN,
                                    values: [0],
                                },
                            ],
                        },
                    },
                    sorts: [],
                    limit: 500,
                    tableCalculations: [],
                },
            }),
        });
        scheduler.options.showFilters = true;

        await run();

        expect(appendCsvToSheet.mock.calls[0][2]).toEqual([
            ['Active filters'],
            [
                'Customer id is 40 AND ' +
                    '(Customers created raw is not null OR ' +
                    'Customers last name is not null) AND ' +
                    'Total revenue is greater than 0',
            ],
            [],
            ['orders_status'],
            ['complete'],
        ]);
    });

    it('sanitizes colons out of tab names, same as the chart/dashboard branches', async () => {
        const { run, createNewTab, appendCsvToSheet } = setup({
            manifest: manifestOf([
                readyItem({ label: 'Sales:Q1', queryUuid: 'query-a' }),
            ]),
        });

        await run();

        expect(createNewTab).not.toHaveBeenCalled();
        expect(appendCsvToSheet.mock.calls[0][3]).toBe('Sales.Q1');
    });

    // Suffixes are derived from each item's own captureKey, not from
    // iteration order, so identity can't drift if the set/order of same-
    // labeled items changes between runs (see the reversed-order test below).
    it('suffixes both occurrences of a duplicate label with a stable, captureKey-derived tag', async () => {
        const { run, appendCsvToSheet } = setup({
            manifest: manifestOf([
                readyItem({
                    captureKey: 'v1:a',
                    label: 'Revenue',
                    queryUuid: 'query-a',
                    order: 0,
                }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Revenue',
                    queryUuid: 'query-b',
                    order: 1,
                }),
            ]),
        });

        await run();

        expect(appendCsvToSheet.mock.calls[0][3]).toBe('Revenue (c9ea)');
        expect(appendCsvToSheet.mock.calls[1][3]).toBe('Revenue (73b6)');
    });

    it('keeps duplicate-label tab names stable across a re-run with reversed item order', async () => {
        const forwardRun = setup({
            manifest: manifestOf([
                readyItem({
                    captureKey: 'v1:a',
                    label: 'Revenue',
                    queryUuid: 'query-a',
                    order: 0,
                }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Revenue',
                    queryUuid: 'query-b',
                    order: 1,
                }),
            ]),
        });
        await forwardRun.run();

        // Same two items, reversed order and swapped `order` fields — as if
        // the app declared them in a different sequence on the next sync.
        const reversedRun = setup({
            manifest: manifestOf([
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Revenue',
                    queryUuid: 'query-b',
                    order: 0,
                }),
                readyItem({
                    captureKey: 'v1:a',
                    label: 'Revenue',
                    queryUuid: 'query-a',
                    order: 1,
                }),
            ]),
        });
        await reversedRun.run();

        const forwardTabNames = forwardRun.appendCsvToSheet.mock.calls.map(
            (call) => call[3],
        );
        const reversedTabNames = reversedRun.appendCsvToSheet.mock.calls.map(
            (call) => call[3],
        );
        // query-a's tab name is identical whether it's processed first or
        // second, and likewise for query-b — the suffix tracks the query,
        // not its position in this run's list.
        expect(forwardTabNames).toEqual(['Revenue (c9ea)', 'Revenue (73b6)']);
        expect(reversedTabNames).toEqual(['Revenue (73b6)', 'Revenue (c9ea)']);
        expect(new Set(forwardTabNames)).toEqual(new Set(reversedTabNames));
    });

    it('keeps the plain sanitized name for a label that is unique this run, even when other labels collide', async () => {
        const { run, appendCsvToSheet } = setup({
            manifest: manifestOf([
                readyItem({
                    captureKey: 'v1:a',
                    label: 'Revenue',
                    queryUuid: 'query-a',
                    order: 0,
                }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Revenue',
                    queryUuid: 'query-b',
                    order: 1,
                }),
                readyItem({
                    captureKey: 'v1:c',
                    label: 'Orders',
                    queryUuid: 'query-c',
                    order: 2,
                }),
            ]),
        });

        await run();

        expect(appendCsvToSheet.mock.calls[2][3]).toBe('Orders');
    });

    // Manifest items already known to have failed at render time never get a
    // tab attempt — same as the dashboard branch pre-filtering chartTiles down
    // to tiles with a live savedChartUuid before it starts iterating.
    // A capture error is a runtime query failure (like a dashboard tile whose
    // query throws), not a missing widget — gsheets has no partial-failure
    // channel to report it silently, so any error item fails the whole sync
    // instead of shipping a "successful" run quietly missing that tab.
    it('fails the whole sync when the manifest contains any error items, naming them in the message', async () => {
        const { run, createNewTab, appendCsvToSheet, logSchedulerJob } = setup({
            manifest: manifestOf([
                readyItem({
                    captureKey: 'v1:a',
                    label: 'Revenue',
                    queryUuid: 'query-a',
                    order: 0,
                }),
                errorItem({
                    captureKey: 'v1:err',
                    label: 'Broken query',
                    order: 1,
                }),
            ]),
        });

        await expect(run()).rejects.toThrow(/Broken query/);
        expect(createNewTab).not.toHaveBeenCalled();
        expect(appendCsvToSheet).not.toHaveBeenCalled();
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: 'error' }),
        );
    });

    it('names every error item when there is more than one', async () => {
        const { run } = setup({
            manifest: manifestOf([
                errorItem({
                    captureKey: 'v1:a',
                    label: 'Broken A',
                    order: 0,
                }),
                errorItem({
                    captureKey: 'v1:b',
                    label: 'Broken B',
                    order: 1,
                }),
            ]),
        });

        await expect(run()).rejects.toThrow(/Broken A.*Broken B/s);
    });

    it('throws when the capture render returns no items at all', async () => {
        const { run, createNewTab } = setup({
            manifest: manifestOf([]),
        });

        await expect(run()).rejects.toThrow(/captured no successful queries/i);
        expect(createNewTab).not.toHaveBeenCalled();
    });

    // Overflow queries are dropped silently at capture time — gsheets has no
    // partial-failure channel to report that, so a dropped query would
    // otherwise be missing a tab forever with nothing to say why.
    it('fails the whole sync when the capture manifest overflowed, naming the dropped count and the cap', async () => {
        const { run, createNewTab, appendCsvToSheet } = setup({
            manifest: manifestOf([readyItem()], 3),
        });

        await expect(run()).rejects.toThrow(
            new RegExp(`3 queries.*${MAX_DELIVERY_QUERIES}`, 's'),
        );
        expect(createNewTab).not.toHaveBeenCalled();
        expect(appendCsvToSheet).not.toHaveBeenCalled();
    });

    it('does not fail when the capture manifest has no overflow', async () => {
        const { run, appendCsvToSheet } = setup({
            manifest: manifestOf([readyItem()], 0),
        });

        await expect(run()).resolves.toBeUndefined();
        expect(appendCsvToSheet).toHaveBeenCalledTimes(1);
    });

    // Capture is fail-closed: a rejected render fails the whole gsheets task
    // and rides its existing retry/notify-and-disable path — no partial sync.
    it('fails the whole sync when the delivery capture render fails', async () => {
        const { run, createNewTab, appendCsvToSheet, logSchedulerJob } = setup({
            captureAppDeliveryManifest: vi
                .fn()
                .mockRejectedValue(
                    new Error('App delivery capture missing or malformed'),
                ),
        });

        await expect(run()).rejects.toThrow(
            /App delivery capture missing or malformed/i,
        );
        expect(createNewTab).not.toHaveBeenCalled();
        expect(appendCsvToSheet).not.toHaveBeenCalled();
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: 'error' }),
        );
    });

    // Any failure processing an attempted ready item (not a pre-known render
    // error) fails the whole sync too — matching the dashboard branch's
    // reduce().catch(rethrow), not the CSV app path's per-item partial
    // failures (gsheets has no notification payload to carry those through).
    it('fails the whole sync when a ready item fails during processing, and never attempts later items', async () => {
        const { run, appendCsvToSheet } = setup({
            manifest: manifestOf([
                readyItem({
                    captureKey: 'v1:a',
                    label: 'Fetched fine',
                    queryUuid: 'query-a',
                    order: 0,
                }),
                readyItem({
                    captureKey: 'v1:b',
                    label: 'Broken during fetch',
                    queryUuid: 'query-b',
                    order: 1,
                }),
                readyItem({
                    captureKey: 'v1:c',
                    label: 'Never attempted',
                    queryUuid: 'query-c',
                    order: 2,
                }),
            ]),
            getRawAsyncQueryResults: async ({ queryUuid }) => {
                if (queryUuid === 'query-b') {
                    throw new Error('results file missing');
                }
                return {
                    rows: [{ orders_id: 1 }],
                    fields: {},
                    displayTimezone: null,
                };
            },
        });

        await expect(run()).rejects.toThrow(/results file missing/i);
        // The first item's tab was already written before the second item
        // failed; sequential processing stops there and the third item is
        // never attempted.
        expect(appendCsvToSheet).toHaveBeenCalledTimes(1);
        expect(appendCsvToSheet.mock.calls[0][3]).toBe('Fetched fine');
    });

    // gaxios only retries when a request opts into `retry`/`retryConfig`,
    // which our calls never do — retryTransientGoogleSheetsWrite is the only
    // backoff a Google Sheets write gets, so the app branch's writes must go
    // through it the same as the ad-hoc gsheet export paths already do.
    it('retries a quota error on the sheet write and still completes the sync', async () => {
        const { run, appendCsvToSheet, logSchedulerJob } = setup({
            manifest: manifestOf([readyItem()]),
        });
        appendCsvToSheet
            .mockRejectedValueOnce(new GoogleSheetsQuotaError())
            .mockResolvedValueOnce(undefined);

        await run();

        expect(appendCsvToSheet).toHaveBeenCalledTimes(2);
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: 'completed' }),
        );
    });

    it('retries a quota error on the metadata write and still completes the sync', async () => {
        const { run, uploadMetadata, logSchedulerJob } = setup({
            manifest: manifestOf([readyItem()]),
        });
        uploadMetadata
            .mockRejectedValueOnce(new GoogleSheetsQuotaError())
            .mockResolvedValueOnce(undefined);

        await run();

        expect(uploadMetadata).toHaveBeenCalledTimes(2);
        expect(logSchedulerJob).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: 'completed' }),
        );
    });

    // Proactive pacing (writes(N) = 3N + 3 vs GSHEETS_WRITES_PER_MINUTE_BUDGET)
    // — a large manifest bursting every write instantly would blow the
    // per-minute quota before any single write even fails, so item
    // processing is spaced apart up front rather than relying solely on
    // reactive retry.
    describe('write-quota pacing', () => {
        const manyReadyItems = (count: number) =>
            Array.from({ length: count }, (_, i) =>
                readyItem({
                    captureKey: `v1:item-${i}`,
                    label: `Query ${i}`,
                    queryUuid: `query-${i}`,
                    order: i,
                }),
            );

        it('adds zero pacing delay for a small manifest under the budget', async () => {
            vi.mocked(sleep).mockClear();
            const { run } = setup({
                manifest: manifestOf(manyReadyItems(2)),
            });

            await run();

            // 2 items -> 3*2+3=9 planned writes, nowhere near the 55 budget —
            // no retries either, so sleep should never be called at all.
            expect(vi.mocked(sleep)).not.toHaveBeenCalled();
        });

        it('engages pacing with the computed delay for a 20-query manifest', async () => {
            vi.mocked(sleep).mockClear();
            const { run } = setup({
                manifest: manifestOf(manyReadyItems(20)),
            });

            await run();

            // 20 items -> 3*20+3=63 planned writes, over the 55 budget.
            const expectedDelay = computeGsheetsPacingDelayMs(
                GSHEETS_WRITES_PER_APP_ITEM,
            );
            const pacingCalls = vi
                .mocked(sleep)
                .mock.calls.filter(([ms]) => ms === expectedDelay);
            // Pacing sleeps between items only: 19 gaps for 20 items.
            expect(pacingCalls).toHaveLength(19);
        });

        it('keeps the sustained write rate under budget for a 50-query manifest (MAX_DELIVERY_QUERIES)', async () => {
            vi.mocked(sleep).mockClear();
            const { run } = setup({
                manifest: manifestOf(manyReadyItems(50)),
            });

            await run();

            const expectedDelay = computeGsheetsPacingDelayMs(
                GSHEETS_WRITES_PER_APP_ITEM,
            );
            const pacingCalls = vi
                .mocked(sleep)
                .mock.calls.filter(([ms]) => ms === expectedDelay);
            expect(pacingCalls).toHaveLength(49);

            // The delay actually used keeps the sustained item-write rate at
            // or under the budget, by construction of the pacing formula.
            const sustainedWritesPerMinute =
                (60_000 / expectedDelay) * GSHEETS_WRITES_PER_APP_ITEM;
            expect(sustainedWritesPerMinute).toBeLessThanOrEqual(
                GSHEETS_WRITES_PER_MINUTE_BUDGET,
            );
        });
    });
});

describe('captureAppDeliveryQueries', () => {
    const setup = () => {
        const captureAppDeliveryManifest = vi
            .fn()
            .mockResolvedValue(manifestOf([readyItem()]));
        const task = makeTaskWithDeps({
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'https://lightdash.example.com',
                headlessBrowser: {
                    internalLightdashHost: 'http://lightdash-dev:3000',
                },
            }),
            schedulerService: asDep<'schedulerService'>({
                appModel: {
                    findAppByUuid: vi.fn().mockResolvedValue(APP_ROW),
                },
            }),
            unfurlService: asDep<'unfurlService'>({
                captureAppDeliveryManifest,
            }),
        });
        return { task, captureAppDeliveryManifest };
    };

    const call = (task: SchedulerTask, scheduler: CreateSchedulerAndTargets) =>
        (
            task as unknown as {
                captureAppDeliveryQueries(
                    scheduler: CreateSchedulerAndTargets,
                    jobId: string,
                ): Promise<DeliveryCaptureManifest>;
            }
        ).captureAppDeliveryQueries(scheduler, 'job-9');

    it('renders the minimal app page in delivery capture mode', async () => {
        const { task, captureAppDeliveryManifest } = setup();

        const manifest = await call(task, appScheduler());

        expect(manifest.items).toHaveLength(1);
        const args = captureAppDeliveryManifest.mock.calls[0][0];
        expect(args.authUserUuid).toBe('user-1');
        expect(args.contextId).toBe('job-9');
        const url = new URL(args.url);
        expect(url.origin).toBe('http://lightdash-dev:3000');
        expect(url.pathname).toBe('/minimal/projects/project-1/apps/app-1');
        expect(url.searchParams.get('captureMode')).toBe('delivery');
        expect(url.searchParams.get('state')).toBeNull();
    });

    it('seeds the capture render with the scheduler app state', async () => {
        const { task, captureAppDeliveryManifest } = setup();

        await call(
            task,
            appScheduler({
                appState: { tab: 'revenue' },
            } as Partial<CreateSchedulerAndTargets>),
        );

        const url = new URL(captureAppDeliveryManifest.mock.calls[0][0].url);
        expect(url.searchParams.get('state')).toBe('{"tab":"revenue"}');
        expect(url.searchParams.get('captureMode')).toBe('delivery');
    });
});

describe('handleScheduledDelivery — app delivery capture', () => {
    const setup = ({
        manifest = manifestOf([readyItem()]),
        page,
    }: {
        manifest?: DeliveryCaptureManifest;
        page?: Partial<PageData>;
    } = {}) => {
        const captureAppDeliveryManifest = vi.fn().mockResolvedValue(manifest);
        const generateJobsForSchedulerTargets = vi.fn().mockResolvedValue([]);
        const track = vi.fn();
        const task = makeTaskWithDeps({
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'https://lightdash.example.com',
                headlessBrowser: {
                    internalLightdashHost: 'http://lightdash-dev:3000',
                },
                persistentDownloadUrls: { expirationSeconds: 3600 },
            }),
            schedulerService: asDep<'schedulerService'>({
                logSchedulerJob: vi.fn().mockResolvedValue(undefined),
                appModel: {
                    findAppByUuid: vi.fn().mockResolvedValue(APP_ROW),
                },
            }),
            organizationSettingsModel: asDep<'organizationSettingsModel'>({
                get: vi.fn().mockResolvedValue({
                    scheduledDeliveryExpirationSecondsEmail: 100,
                    scheduledDeliveryExpirationSecondsSlack: 200,
                    scheduledDeliveryExpirationSecondsMsTeams: null,
                    scheduledDeliveryExpirationSecondsGoogleChat: null,
                    scheduledDeliveryExpirationSeconds: null,
                }),
            }),
            userService: asDep<'userService'>({
                getSessionByUserUuid: vi.fn().mockResolvedValue({}),
                canRunJobsAs: vi.fn().mockResolvedValue(true),
                getAccountByUserUuid: vi.fn().mockResolvedValue({
                    user: { id: 'user-id-1' },
                    organization: { organizationUuid: 'org-1' },
                }),
            }),
            analytics: asDep<'analytics'>({ track }),
            schedulerClient: asDep<'schedulerClient'>({
                generateJobsForSchedulerTargets,
            }),
            unfurlService: asDep<'unfurlService'>({
                captureAppDeliveryManifest,
            }),
        });
        const getNotificationPageData = vi.fn().mockResolvedValue({
            url: 'https://lightdash.example.com/app',
            details: { name: 'Sales App', description: undefined },
            pageType: 'app',
            organizationUuid: 'org-1',
            csvUrls: [],
            ...page,
        });
        (task as unknown as Record<string, unknown>).getNotificationPageData =
            getNotificationPageData;
        return {
            task,
            captureAppDeliveryManifest,
            getNotificationPageData,
            generateJobsForSchedulerTargets,
            track,
        };
    };

    const run = (task: SchedulerTask, scheduler: CreateSchedulerAndTargets) =>
        (
            task as unknown as {
                handleScheduledDelivery(
                    jobId: string,
                    scheduledTime: Date,
                    payload: ScheduledDeliveryPayload,
                    isFinalAttempt: boolean,
                ): Promise<void>;
            }
        ).handleScheduledDelivery(
            'job-1',
            new Date('2026-07-30T09:00:00Z'),
            {
                ...scheduler,
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
                userUuid: 'user-1',
            } as unknown as ScheduledDeliveryPayload,
            true,
        );

    test.each([
        new ForbiddenError(AGENT_SUMMARY_REFUSED_MESSAGE),
        new AiAccessRefusedError(AiAccessRefusalReason.NEEDS_SIGN_IN),
        new InvalidUser('Person is no longer in the organisation'),
    ])(
        'keeps the stored message and existing parent partial failure on %s',
        async (error) => {
            const { task, generateJobsForSchedulerTargets } = setup();
            Object.assign(task, {
                schedulerAiAugmentation: {
                    runForDelivery: vi.fn().mockRejectedValue(error),
                    assertDeliveryAllowed: vi.fn(),
                },
            });
            await run(
                task,
                appScheduler({
                    message: 'Stored message',
                    targets: [{ recipient: 'recipient@example.com' }],
                }),
            );
            const [, delivery, page, , , pages] =
                generateJobsForSchedulerTargets.mock.calls[0];
            expect(delivery.message).toBe('Stored message');
            expect(page.failures).toContainEqual({
                type: PartialFailureType.AI_AUGMENTATION,
                error: error.message,
            });
            expect(pages.email.failures).toEqual(page.failures);
        },
    );

    test.each(['Stored message', undefined])(
        'passes summary authority and original message %s to fanout',
        async (message) => {
            const { task, generateJobsForSchedulerTargets } = setup();
            const marker = {
                userUuid: 'execution-user',
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
            };
            const runForDelivery = vi.fn().mockResolvedValue({
                message: 'AI summary',
                agentWork: marker,
            });
            Object.assign(task, {
                schedulerAiAugmentation: {
                    runForDelivery,
                    assertDeliveryAllowed: vi.fn(),
                },
            });
            await run(
                task,
                appScheduler({
                    createdBy: 'execution-user',
                    message,
                    targets: [{ recipient: 'recipient@example.com' }],
                }),
            );
            expect(runForDelivery).toHaveBeenCalledWith(
                expect.objectContaining({ createdBy: 'execution-user' }),
            );
            expect(
                generateJobsForSchedulerTargets.mock.calls[0][1].message,
            ).toBe('AI summary');
            expect(generateJobsForSchedulerTargets.mock.calls[0][6]).toEqual({
                agentWork: marker,
                aiSummaryOriginalMessage: message ?? null,
            });
        },
    );

    test.each([null, { message: 'Summary without checks', agentWork: null }])(
        'does not pass child authority for %j',
        async (summary) => {
            const { task, generateJobsForSchedulerTargets } = setup();
            Object.assign(task, {
                schedulerAiAugmentation: {
                    runForDelivery: vi.fn().mockResolvedValue(summary),
                    assertDeliveryAllowed: vi.fn(),
                },
            });
            await run(
                task,
                appScheduler({
                    message: 'Stored message',
                    targets: [{ recipient: 'recipient@example.com' }],
                }),
            );
            expect(
                generateJobsForSchedulerTargets.mock.calls[0][1].message,
            ).toBe(summary?.message ?? 'Stored message');
            expect(
                generateJobsForSchedulerTargets.mock.calls[0][6],
            ).toBeUndefined();
        },
    );

    test('marks a saved delivery with its execution user rather than its owner or trace user', async () => {
        const { task, generateJobsForSchedulerTargets } = setup();
        const marker = {
            userUuid: 'execution-user',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
        };
        const runForDelivery = vi
            .fn()
            .mockResolvedValue({ message: 'AI summary', agentWork: marker });
        Object.assign(task, {
            schedulerAiAugmentation: {
                runForDelivery,
                assertDeliveryAllowed: vi.fn(),
            },
        });
        Object.assign(task['schedulerService'], {
            schedulerModel: {
                getSchedulerAndTargets: vi.fn().mockResolvedValue({
                    ...appScheduler({
                        createdBy: 'owner',
                        message: 'Stored message',
                        targets: [{ recipient: 'recipient@example.com' }],
                    }),
                    schedulerUuid: 'scheduler-1',
                }),
            },
        });
        await task['handleScheduledDelivery'](
            'job-1',
            new Date('2026-07-30T09:00:00Z'),
            {
                schedulerUuid: 'scheduler-1',
                userUuid: 'trace-user',
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
                executionUserUuid: 'execution-user',
            },
            true,
        );
        expect(runForDelivery).toHaveBeenCalledWith(
            expect.objectContaining({ createdBy: 'execution-user' }),
        );
        expect(generateJobsForSchedulerTargets.mock.calls[0][4].userUuid).toBe(
            'trace-user',
        );
        expect(generateJobsForSchedulerTargets.mock.calls[0][6]).toEqual({
            agentWork: marker,
            aiSummaryOriginalMessage: 'Stored message',
        });
    });

    // Bookkeeping runs after the notification jobs are queued, so a throw
    // there must not fail the job — with maxAttempts > 1 the retry would queue
    // a second set of them and recipients would get the delivery twice.
    it('completes without rethrowing when post-enqueue bookkeeping fails', async () => {
        const generateJobsForSchedulerTargets = vi
            .fn()
            .mockResolvedValue([
                { target: 'a@b.com', jobId: 'target-job-1', type: 'email' },
            ]);
        const track = vi.fn();
        const logSchedulerJob = vi
            .fn()
            .mockResolvedValueOnce(undefined) // STARTED
            .mockRejectedValue(new Error('scheduler log write failed'));
        const task = makeTaskWithDeps({
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'https://lightdash.example.com',
                headlessBrowser: {
                    internalLightdashHost: 'http://lightdash-dev:3000',
                },
                persistentDownloadUrls: { expirationSeconds: 3600 },
            }),
            schedulerService: asDep<'schedulerService'>({
                logSchedulerJob,
                appModel: {
                    findAppByUuid: vi.fn().mockResolvedValue(APP_ROW),
                },
            }),
            organizationSettingsModel: asDep<'organizationSettingsModel'>({
                get: vi.fn().mockResolvedValue({}),
            }),
            userService: asDep<'userService'>({
                getSessionByUserUuid: vi.fn().mockResolvedValue({}),
                canRunJobsAs: vi.fn().mockResolvedValue(true),
                getAccountByUserUuid: vi.fn().mockResolvedValue({
                    user: { id: 'user-id-1' },
                    organization: { organizationUuid: 'org-1' },
                }),
            }),
            analytics: asDep<'analytics'>({ track }),
            schedulerClient: asDep<'schedulerClient'>({
                generateJobsForSchedulerTargets,
            }),
            unfurlService: asDep<'unfurlService'>({
                captureAppDeliveryManifest: vi
                    .fn()
                    .mockResolvedValue(manifestOf([readyItem()])),
            }),
        });
        (task as unknown as Record<string, unknown>).getNotificationPageData =
            vi.fn().mockResolvedValue({
                url: 'https://lightdash.example.com/app',
                details: { name: 'Sales App', description: undefined },
                pageType: 'app',
                organizationUuid: 'org-1',
                csvUrls: [],
            });

        await expect(
            run(task, appScheduler({ targets: [{ recipient: 'a@b.com' }] })),
        ).resolves.toBeUndefined();

        // The retry budget must only cover the pre-enqueue phase.
        expect(generateJobsForSchedulerTargets).toHaveBeenCalledTimes(1);
        expect(
            track.mock.calls.some(
                ([event]) => event.event === 'scheduler_job.failed',
            ),
        ).toBe(false);
    });

    it('captures the app render exactly once across two expiration groups', async () => {
        const { task, captureAppDeliveryManifest, getNotificationPageData } =
            setup();

        await run(
            task,
            appScheduler({
                targets: [{ recipient: 'a@b.com' }, { channel: 'C123' }],
            }),
        );

        expect(getNotificationPageData).toHaveBeenCalledTimes(2);
        expect(captureAppDeliveryManifest).toHaveBeenCalledTimes(1);
        const manifests = getNotificationPageData.mock.calls.map(
            (call) => call[5],
        );
        expect(manifests[0]).toBeDefined();
        expect(manifests[0]).toBe(manifests[1]);
    });

    it('does not capture for an image-format app delivery', async () => {
        const { task, captureAppDeliveryManifest, getNotificationPageData } =
            setup();

        await run(
            task,
            appScheduler({
                format: SchedulerFormat.IMAGE,
                options: {},
                targets: [{ recipient: 'a@b.com' }],
            }),
        );

        expect(captureAppDeliveryManifest).not.toHaveBeenCalled();
        expect(getNotificationPageData.mock.calls[0][5]).toBeUndefined();
    });

    it('does not capture for a dashboard CSV delivery', async () => {
        const { task, captureAppDeliveryManifest } = setup();

        await run(
            task,
            appScheduler({
                appUuid: null,
                appName: null,
                dashboardUuid: 'dashboard-1',
                targets: [{ recipient: 'a@b.com' }],
            }),
        );

        expect(captureAppDeliveryManifest).not.toHaveBeenCalled();
    });

    describe('dashboard delivery where charts failed', () => {
        const chartFailure = (chartName: string) => ({
            type: PartialFailureType.DASHBOARD_SQL_CHART as const,
            savedSqlUuid: `${chartName}-uuid`,
            chartName,
            tileUuid: `${chartName}-tile`,
            error: "Query cancelled on user's request",
        });
        const dashboardScheduler = () =>
            appScheduler({
                appUuid: null,
                appName: null,
                dashboardUuid: 'dashboard-1',
                targets: [{ recipient: 'a@b.com' }],
            });
        const finalLog = (task: SchedulerTask) =>
            (task['schedulerService'].logSchedulerJob as Mock).mock.calls
                .map(([log]) => log)
                .filter((log) => log.status !== SchedulerJobStatus.STARTED);

        it('records the run as failed when no chart was delivered, and still notifies', async () => {
            const failures = [chartFailure('a'), chartFailure('b')];
            const { task, generateJobsForSchedulerTargets } = setup({
                page: {
                    pageType: LightdashPage.DASHBOARD,
                    csvUrls: [],
                    failures,
                },
            });

            await run(task, dashboardScheduler());

            expect(generateJobsForSchedulerTargets).toHaveBeenCalledTimes(1);
            expect(finalLog(task)).toEqual([
                expect.objectContaining({
                    status: SchedulerJobStatus.ERROR,
                    details: expect.objectContaining({
                        error: 'All 2 charts in this delivery failed',
                        partialFailures: failures,
                    }),
                }),
            ]);
        });

        it('records a partial failure when another channel delivered its export', async () => {
            const failures = [chartFailure('a')];
            const { task, getNotificationPageData } = setup();
            const base = {
                url: 'https://lightdash.example.com/dashboard',
                details: { name: 'Sales', description: undefined },
                pageType: LightdashPage.DASHBOARD,
                organizationUuid: 'org-1',
            };
            // Email (expiry 100) exports first and fails; Slack (200) succeeds
            getNotificationPageData
                .mockResolvedValueOnce({ ...base, csvUrls: [], failures })
                .mockResolvedValueOnce({
                    ...base,
                    csvUrls: [
                        {
                            path: 'https://lightdash.example.com/a.csv',
                            filename: 'a',
                            localPath: 's3://bucket/a.csv',
                            truncated: false,
                        },
                    ],
                });

            await run(
                task,
                appScheduler({
                    appUuid: null,
                    appName: null,
                    dashboardUuid: 'dashboard-1',
                    targets: [{ recipient: 'a@b.com' }, { channel: 'C123' }],
                }),
            );

            expect(getNotificationPageData).toHaveBeenCalledTimes(2);
            const [log] = finalLog(task);
            expect(log.status).toBe(SchedulerJobStatus.COMPLETED);
            expect(log.details.partialFailures).toEqual(failures);
            expect(log.details.error).toBeUndefined();
        });

        it('records a partial failure when at least one chart was delivered', async () => {
            const failures = [chartFailure('a')];
            const { task } = setup({
                page: {
                    pageType: LightdashPage.DASHBOARD,
                    csvUrls: [
                        {
                            path: 'https://lightdash.example.com/b.csv',
                            filename: 'b',
                            localPath: 's3://bucket/b.csv',
                            truncated: false,
                        },
                    ],
                    failures,
                },
            });

            await run(task, dashboardScheduler());

            const [log] = finalLog(task);
            expect(log.status).toBe(SchedulerJobStatus.COMPLETED);
            expect(log.details.partialFailures).toEqual(failures);
            expect(log.details.error).toBeUndefined();
        });
    });

    const completedEvent = (track: Mock) =>
        track.mock.calls
            .map(([event]) => event)
            .find(
                (event: { event: string }) =>
                    event.event === 'scheduler_job.completed',
            );

    it('describes the app delivery payload on the completed event', async () => {
        const { task, track } = setup({
            manifest: manifestOf(
                [readyItem(), readyItem({ order: 1 }), errorItem()],
                2,
            ),
            page: {
                csvUrls: [
                    {
                        filename: 'csv-Revenue.csv',
                        path: 'https://files.example.com/revenue.csv',
                        localPath: 'https://files.example.com/revenue.csv',
                        chartName: 'Revenue',
                        truncated: false,
                    },
                ],
                failures: [
                    {
                        type: PartialFailureType.APP_QUERY,
                        stage: 'render',
                        captureKey: 'v1:key-err',
                        label: 'Broken query',
                        error: 'Query timed out',
                    },
                    {
                        type: PartialFailureType.APP_QUERY,
                        stage: 'download',
                        captureKey: 'v1:key-1',
                        label: 'Orders',
                        error: 'storage unavailable',
                    },
                ],
                notices: [
                    {
                        type: 'limit_reached',
                        label: 'Sessions',
                        rowCount: 5000,
                    },
                ],
            },
        });

        await run(task, appScheduler({ targets: [{ recipient: 'a@b.com' }] }));

        expect(completedEvent(track).properties).toMatchObject({
            capturedQueryCount: 3,
            deliveredFileCount: 1,
            renderFailureCount: 1,
            downloadFailureCount: 1,
            noticeCount: 1,
            captureOverflow: true,
        });
    });

    it('omits the app delivery counts for a non-app delivery', async () => {
        const { task, track } = setup();

        await run(
            task,
            appScheduler({
                appUuid: null,
                appName: null,
                dashboardUuid: 'dashboard-1',
                targets: [{ recipient: 'a@b.com' }],
            }),
        );

        expect(completedEvent(track).properties).not.toHaveProperty(
            'capturedQueryCount',
        );
    });

    const trackedEvent = (track: Mock, name: string) =>
        track.mock.calls
            .map(([event]) => event)
            .find((event: { event: string }) => event.event === name);

    it.each([true, false])(
        'tags started and completed events with useCachedResults %s',
        async (useCachedResults) => {
            const { task, track } = setup();

            await run(
                task,
                appScheduler({
                    useCachedResults,
                    targets: [{ recipient: 'a@b.com' }],
                }),
            );

            expect(
                trackedEvent(track, 'scheduler_job.started').properties,
            ).toMatchObject({ useCachedResults });
            expect(completedEvent(track).properties).toMatchObject({
                useCachedResults,
            });
        },
    );

    it('tags the failed event with useCachedResults', async () => {
        const { task, track, getNotificationPageData } = setup();
        getNotificationPageData.mockRejectedValue(new Error('render failed'));

        await expect(
            run(
                task,
                appScheduler({
                    useCachedResults: true,
                    targets: [{ recipient: 'a@b.com' }],
                }),
            ),
        ).rejects.toThrow('render failed');

        expect(
            trackedEvent(track, 'scheduler_job.failed').properties,
        ).toMatchObject({ useCachedResults: true });
    });
});

describe('app delivery target senders', () => {
    const senderPage = (
        overrides: Partial<PageData> = {},
    ): PageData & { notices?: PageData['notices'] } => ({
        url: 'https://lightdash.example.com/projects/project-1/apps/app-1/view',
        details: { name: 'Sales App', description: 'Sales overview' },
        pageType: LightdashPage.APP,
        organizationUuid: 'org-1',
        csvUrls: [
            {
                filename: 'csv-Revenue-2026-07-30.csv',
                path: 'https://files.example.com/revenue.csv',
                localPath: 'https://files.example.com/revenue.csv',
                chartName: 'Revenue',
                truncated: false,
            },
        ],
        failures: [
            {
                type: PartialFailureType.APP_QUERY,
                stage: 'download',
                captureKey: 'v1:b',
                label: 'Orders',
                error: 'storage unavailable',
            },
        ],
        notices: [{ type: 'limit_reached', label: 'Sessions', rowCount: 5000 }],
        ...overrides,
    });

    const senderBaseDeps = (): Partial<TaskDeps> => ({
        analytics: asDep<'analytics'>({ track: vi.fn() }),
        schedulerService: asDep<'schedulerService'>({
            logSchedulerJob: vi.fn().mockResolvedValue(undefined),
            getSchedulerDefaultTimezone: vi.fn().mockResolvedValue('UTC'),
        }),
        organizationSettingsModel: asDep<'organizationSettingsModel'>({
            get: vi.fn().mockResolvedValue({}),
        }),
        lightdashConfig: asDep<'lightdashConfig'>({
            scheduler: lightdashConfigMock.scheduler,
            siteUrl: 'https://lightdash.example.com',
            persistentDownloadUrls: { expirationSeconds: 604800 },
        }),
    });

    const notificationOf = (
        scheduler: CreateSchedulerAndTargets,
        page: PageData,
        target: Record<string, string>,
    ) =>
        ({
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            userUuid: 'user-1',
            scheduledTime: new Date('2026-07-30T09:00:00Z'),
            jobGroup: 'job-1',
            scheduler,
            page,
            ...target,
        }) as unknown as never;

    const sendMethods = [
        'sendSlackNotification',
        'sendEmailNotification',
        'sendMsTeamsNotification',
        'sendGoogleChatNotification',
        'sendSlackBatchNotification',
        'sendEmailBatchNotification',
        'sendMsTeamsBatchNotification',
        'sendGoogleChatBatchNotification',
    ] as const;

    const setupSummarySender = () => {
        const calls: string[] = [];
        const send = vi.fn(async (..._args: unknown[]) => {
            calls.push('send');
            return { ts: '111' };
        });
        const check = vi.fn(async () => {
            calls.push('check');
        });
        const person = vi.fn();
        const task = makeTaskWithDeps({
            ...senderBaseDeps(),
            schedulerAiAugmentation: asDep<'schedulerAiAugmentation'>({
                runForDelivery: vi.fn(),
                assertDeliveryAllowed: check,
            }),
            userService: asDep<'userService'>({
                getSessionByUserUuid: person,
                getAccountByUserUuid: person,
            }),
            analytics: asDep<'analytics'>({
                track: ({ event }: { event: string }) => calls.push(event),
            }),
            schedulerService: asDep<'schedulerService'>({
                logSchedulerJob: async ({ status }: { status: string }) => {
                    calls.push(`log:${status}`);
                },
                getSchedulerDefaultTimezone: async () => {
                    calls.push('timezone');
                    return 'UTC';
                },
            }),
            organizationSettingsModel: asDep<'organizationSettingsModel'>({
                get: async () => {
                    calls.push('settings');
                    return {};
                },
            }),
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'https://example.com',
                persistentDownloadUrls: { expirationSeconds: 604800 },
                microsoftTeams: { enabled: true },
            }),
            slackClient: asDep<'slackClient'>({
                isEnabled: true,
                postMessage: send,
            }),
            emailClient: asDep<'emailClient'>({
                sendDashboardCsvNotificationEmail: send,
            }),
            emailWhitelabelService: asDep<'emailWhitelabelService'>({
                resolveSenderIdentity: async () => {
                    calls.push('sender');
                    return null;
                },
            }),
            msTeamsClient: asDep<'msTeamsClient'>({
                postCsvsWithWebhook: send,
            }),
            googleChatClient: asDep<'googleChatClient'>({
                postCsvsWithWebhook: send,
            }),
        });
        const target = {
            channel: 'C123',
            recipient: 'recipient@example.com',
            webhook: 'https://example.com/teams',
            googleChatWebhook: 'https://example.com/chat',
        };
        const payload = {
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            userUuid: 'trace-user',
            schedulerUuid: 'scheduler-1',
            scheduledTime: new Date('2026-07-30T09:00:00Z'),
            jobGroup: 'job-1',
            scheduler: {
                ...appScheduler({ message: 'Generated report text' }),
                schedulerUuid: 'scheduler-1',
            },
            page: senderPage({ failures: [] }),
            targets: [target],
            ...target,
        };
        return { task, calls, send, check, person, payload };
    };

    describe.each(sendMethods)('%s summary authority', (method) => {
        test.each([
            'allowed',
            'refused',
            'error',
            'malformed',
            'null message',
            'missing runner',
            'wrong organisation',
            'wrong project',
        ])(
            '%s still delivers and selects the safe message',
            async (scenario) => {
                const { task, send, check, payload } = setupSummarySender();
                const refusal = new AiAccessRefusedError(
                    AiAccessRefusalReason.AGENT_USER_NOT_ALLOWED,
                );
                const marker = {
                    userUuid: 'execution-user',
                    organizationUuid: 'org-1',
                    projectUuid: 'project-1',
                };
                if (scenario === 'refused' || scenario === 'null message')
                    check.mockRejectedValue(refusal);
                if (scenario === 'error')
                    check.mockRejectedValue(
                        new Error('private connection detail'),
                    );
                if (scenario === 'missing runner')
                    Object.assign(task, { schedulerAiAugmentation: undefined });
                const notification = {
                    ...payload,
                    agentWork:
                        scenario === 'malformed'
                            ? null
                            : {
                                  ...marker,
                                  ...(scenario === 'wrong organisation'
                                      ? { organizationUuid: 'other' }
                                      : {}),
                                  ...(scenario === 'wrong project'
                                      ? { projectUuid: 'other' }
                                      : {}),
                              },
                    aiSummaryOriginalMessage:
                        scenario === 'null message' ? null : 'Stored message',
                };
                const result = await task[method](
                    'job-1',
                    notification as never,
                );
                if (method.includes('Batch'))
                    expect(result).toMatchObject({ failed: 0, succeeded: 1 });
                expect(send).toHaveBeenCalledOnce();
                const output = JSON.stringify(send.mock.calls);
                expect(output).not.toContain('private connection detail');
                if (scenario === 'allowed') {
                    expect(check).toHaveBeenCalledWith(marker);
                    expect(output).toContain('Generated report text');
                    expect(output).not.toContain('Stored message');
                } else {
                    expect(output).not.toContain('Generated report text');
                    if (scenario === 'null message')
                        expect(output).not.toContain('Stored message');
                    else expect(output).toContain('Stored message');
                    const failureText =
                        scenario === 'refused' || scenario === 'null message'
                            ? AGENT_SUMMARY_REFUSED_MESSAGE
                            : 'The summary could not be verified.';
                    expect(output).not.toContain(refusal.message);
                    expect(output).toContain(
                        method.includes('Slack')
                            ? 'AI summary could not be generated'
                            : failureText,
                    );
                }
                expect(notification.scheduler.message).toBe(
                    'Generated report text',
                );
                expect(notification.page.failures).toEqual([]);
            },
        );
    });

    test.each(sendMethods)(
        '%s preserves no-marker calls and synchronous start',
        async (method) => {
            const { task, calls, send, check, person, payload } =
                setupSummarySender();
            const pending = task[method]('job-1', payload as never);
            expect(calls).toEqual([
                'scheduler_notification_job.started',
                'log:started',
            ]);
            await pending;
            const single = [
                'scheduler_notification_job.started',
                'log:started',
                'settings',
                'timezone',
                ...(method.includes('Email') ? ['sender'] : []),
                'send',
                'scheduler_notification_job.completed',
                'log:completed',
            ];
            expect(calls).toEqual(
                method.includes('Batch')
                    ? [
                          'scheduler_notification_job.started',
                          'log:started',
                          ...single,
                          'scheduler_notification_job.completed',
                          'log:completed',
                      ]
                    : single,
            );
            expect(send).toHaveBeenCalledOnce();
            expect(check).not.toHaveBeenCalled();
            expect(person).not.toHaveBeenCalled();
        },
    );

    it('posts an app csv delivery to Slack with the files and the limit notice', async () => {
        const postMessage = vi.fn().mockResolvedValue({ ts: '111' });
        const task = makeTaskWithDeps({
            ...senderBaseDeps(),
            slackClient: asDep<'slackClient'>({ isEnabled: true, postMessage }),
        });
        const page = senderPage();

        await (
            task as unknown as {
                sendSlackNotification(
                    jobId: string,
                    notification: never,
                ): Promise<void>;
            }
        ).sendSlackNotification(
            'job-1',
            notificationOf(appScheduler(), page, { channel: 'C123' }),
        );

        expect(postMessage).toHaveBeenCalledTimes(1);
        const blocks = JSON.stringify(postMessage.mock.calls[0][0].blocks);
        // Recipients see the query label, not the timestamped download name.
        expect(blocks).toContain(':black_small_square: Revenue');
        expect(blocks).not.toContain('csv-Revenue-2026-07-30.csv');
        expect(blocks).toContain(
            'Sessions reached its query limit; additional rows may exist (5000 rows delivered)',
        );
        expect(blocks).toContain('Orders');
    });

    describe('csv file attachments in the Slack thread', () => {
        const sendToSlack = async (
            scheduler: CreateSchedulerAndTargets,
            page: PageData,
        ) => {
            const postMessage = vi.fn().mockResolvedValue({ ts: '111' });
            const postFileToThread = vi.fn().mockResolvedValue(undefined);
            const task = makeTaskWithDeps({
                ...senderBaseDeps(),
                slackClient: asDep<'slackClient'>({
                    isEnabled: true,
                    postMessage,
                    postFileToThread,
                }),
            });
            await (
                task as unknown as {
                    sendSlackNotification(
                        jobId: string,
                        notification: never,
                    ): Promise<void>;
                }
            ).sendSlackNotification(
                'job-1',
                notificationOf(scheduler, page, { channel: 'C123' }),
            );
            return { postMessage, postFileToThread };
        };

        const attachingScheduler = (
            overrides: Partial<CreateSchedulerAndTargets> = {},
        ) =>
            appScheduler({
                options: {
                    formatted: true,
                    limit: 'table',
                    asAttachment: true,
                },
                ...overrides,
            });

        beforeEach(() => {
            vi.stubGlobal(
                'fetch',
                vi.fn(async (url: string) =>
                    url.includes('missing')
                        ? new Response('gone', { status: 404 })
                        : new Response(`rows from ${url}`),
                ),
            );
        });

        afterEach(() => {
            vi.unstubAllGlobals();
        });

        it('uploads every csv file into the thread of the delivery message', async () => {
            const page = senderPage({
                csvUrls: [
                    {
                        filename: 'csv-Revenue-2026-07-30.csv',
                        path: 'https://files.example.com/revenue.csv?sig=1',
                        localPath: 'https://files.example.com/revenue.csv',
                        chartName: 'Revenue',
                        truncated: false,
                    },
                    {
                        filename: 'csv-Orders-2026-07-30.csv',
                        path: 'https://files.example.com/orders.csv?sig=1',
                        localPath: 'https://files.example.com/orders.csv',
                        chartName: 'Orders',
                        truncated: false,
                    },
                ],
            });

            const { postFileToThread } = await sendToSlack(
                attachingScheduler(),
                page,
            );

            expect(postFileToThread).toHaveBeenCalledTimes(2);
            const [first, second] = postFileToThread.mock.calls.map(
                (call) => call[0],
            );
            expect(first).toMatchObject({
                organizationUuid: 'org-1',
                channelId: 'C123',
                threadTs: '111',
                filename: 'csv-Revenue-2026-07-30.csv',
                title: 'Revenue',
                fileType: 'csv',
            });
            expect(first.file.toString()).toBe(
                'rows from https://files.example.com/revenue.csv',
            );
            expect(second.filename).toBe('csv-Orders-2026-07-30.csv');
        });

        it('adds the csv extension to dashboard files that are named after their chart', async () => {
            const page = senderPage({
                csvUrls: [
                    {
                        filename: 'Revenue by method?',
                        path: 'https://files.example.com/revenue.csv?sig=1',
                        localPath: 'https://files.example.com/revenue.csv',
                        chartName: 'Revenue by method?',
                        truncated: false,
                    },
                ],
            });

            const { postFileToThread } = await sendToSlack(
                attachingScheduler(),
                page,
            );

            expect(postFileToThread.mock.calls[0][0]).toMatchObject({
                filename: 'Revenue by method?.csv',
                title: 'Revenue by method?',
            });
        });

        it('uploads the chart csv with the chart name as the file title', async () => {
            const page = senderPage({
                pageType: LightdashPage.CHART,
                details: { name: 'Revenue by method', description: '' },
                csvUrls: undefined,
                failures: undefined,
                notices: undefined,
                csvUrl: {
                    filename: 'csv-Revenue-by-method-2026-07-30.csv',
                    path: 'https://files.example.com/revenue.csv?sig=1',
                    localPath: 'https://files.example.com/revenue.csv',
                    truncated: false,
                },
            });

            const { postFileToThread } = await sendToSlack(
                attachingScheduler({
                    appUuid: null,
                    appName: null,
                    savedChartUuid: 'chart-1',
                }),
                page,
            );

            expect(postFileToThread).toHaveBeenCalledTimes(1);
            expect(postFileToThread.mock.calls[0][0]).toMatchObject({
                threadTs: '111',
                filename: 'csv-Revenue-by-method-2026-07-30.csv',
                title: 'Revenue by method',
            });
        });

        it('keeps the link-only message when the attachment option is off', async () => {
            const { postMessage, postFileToThread } = await sendToSlack(
                appScheduler(),
                senderPage(),
            );

            expect(postMessage).toHaveBeenCalledTimes(1);
            expect(postFileToThread).not.toHaveBeenCalled();
        });

        it('uploads xlsx files typed as xlsx', async () => {
            const page = senderPage({
                csvUrls: [
                    {
                        filename: 'Revenue',
                        path: 'https://files.example.com/revenue.xlsx?sig=1',
                        localPath: 'https://files.example.com/revenue.xlsx',
                        chartName: 'Revenue',
                        truncated: false,
                    },
                ],
            });

            const { postFileToThread } = await sendToSlack(
                attachingScheduler({ format: SchedulerFormat.XLSX }),
                page,
            );

            expect(postFileToThread).toHaveBeenCalledTimes(1);
            expect(postFileToThread.mock.calls[0][0]).toMatchObject({
                filename: 'Revenue.xlsx',
                title: 'Revenue',
                fileType: 'xlsx',
            });
        });

        it('uploads the single workbook when the dashboard xlsx layout is workbook', async () => {
            const page = senderPage({
                csvUrls: [
                    {
                        filename: 'Sales App',
                        path: 'https://files.example.com/workbook.xlsx?sig=1',
                        localPath: 'https://files.example.com/workbook.xlsx',
                        truncated: false,
                    },
                ],
            });

            const { postFileToThread } = await sendToSlack(
                attachingScheduler({
                    format: SchedulerFormat.XLSX,
                    options: {
                        formatted: true,
                        limit: 'table',
                        asAttachment: true,
                        xlsxFileLayout: 'workbook',
                    },
                }),
                page,
            );

            expect(postFileToThread).toHaveBeenCalledTimes(1);
            expect(postFileToThread.mock.calls[0][0]).toMatchObject({
                filename: 'Sales App.xlsx',
                title: 'Sales App',
                fileType: 'xlsx',
            });
        });

        it('skips empty results and carries on after a file that fails to download', async () => {
            const page = senderPage({
                csvUrls: [
                    {
                        filename: 'csv-Empty-2026-07-30.csv',
                        path: '#no-results',
                        localPath: '#no-results',
                        chartName: 'Empty',
                        truncated: false,
                    },
                    {
                        filename: 'csv-Missing-2026-07-30.csv',
                        path: 'https://files.example.com/missing.csv?sig=1',
                        localPath: 'https://files.example.com/missing.csv',
                        chartName: 'Missing',
                        truncated: false,
                    },
                    {
                        filename: 'csv-Orders-2026-07-30.csv',
                        path: 'https://files.example.com/orders.csv?sig=1',
                        localPath: 'https://files.example.com/orders.csv',
                        chartName: 'Orders',
                        truncated: false,
                    },
                ],
            });

            const { postMessage, postFileToThread } = await sendToSlack(
                attachingScheduler(),
                page,
            );

            expect(postMessage).toHaveBeenCalledTimes(1);
            expect(postFileToThread).toHaveBeenCalledTimes(1);
            expect(postFileToThread.mock.calls[0][0].filename).toBe(
                'csv-Orders-2026-07-30.csv',
            );
        });
    });

    it('sends an app csv delivery by email with its failures and notices', async () => {
        const sendDashboardCsvNotificationEmail = vi
            .fn()
            .mockResolvedValue(undefined);
        const task = makeTaskWithDeps({
            ...senderBaseDeps(),
            emailClient: asDep<'emailClient'>({
                sendDashboardCsvNotificationEmail,
            }),
            emailWhitelabelService: asDep<'emailWhitelabelService'>({
                resolveSenderIdentity: vi.fn().mockResolvedValue(null),
            }),
        });
        const page = senderPage();

        await (
            task as unknown as {
                sendEmailNotification(
                    jobId: string,
                    notification: never,
                ): Promise<void>;
            }
        ).sendEmailNotification(
            'job-1',
            notificationOf(appScheduler(), page, {
                recipient: 'recipient@example.com',
            }),
        );

        expect(sendDashboardCsvNotificationEmail).toHaveBeenCalledTimes(1);
        const args = sendDashboardCsvNotificationEmail.mock.calls[0];
        expect(args[0]).toBe('recipient@example.com');
        expect(args[7]).toEqual(page.csvUrls);
        expect(args[14]).toEqual(page.failures);
        expect(args[15]).toEqual(page.notices);
        // isApp — drives the app-aware headline in the template.
        expect(args[17]).toBe(true);
    });

    it.each([
        ['a PDF delivery', { format: SchedulerFormat.PDF }],
        ['an image delivery with a PDF', { format: SchedulerFormat.IMAGE }],
        [
            'a data alert',
            {
                format: SchedulerFormat.IMAGE,
                savedChartUuid: 'chart-1',
                thresholds: [
                    {
                        fieldId: 'orders_total',
                        operator: ThresholdOperator.GREATER_THAN,
                        value: 1,
                    },
                ],
            },
        ],
    ] satisfies [string, Partial<CreateSchedulerAndTargets>][])(
        'attaches %s by its storage key, not by its link',
        async (_label, overrides) => {
            const getFileStream = vi.fn();
            const sendImageNotificationEmail = vi
                .fn()
                .mockResolvedValue(undefined);
            const task = makeTaskWithDeps({
                ...senderBaseDeps(),
                emailClient: asDep<'emailClient'>({
                    sendImageNotificationEmail,
                }),
                emailWhitelabelService: asDep<'emailWhitelabelService'>({
                    resolveSenderIdentity: vi.fn().mockResolvedValue(null),
                }),
                fileStorageClient: asDep<'fileStorageClient'>({
                    isEnabled: () => true,
                    getFileStream,
                }),
            });
            const page = senderPage({
                pageType: LightdashPage.DASHBOARD,
                imageUrl: 'https://lightdash.example.com/image',
                pdfFile: {
                    source: 'https://unreachable.example/api/v1/file/x',
                    fileName: 'report.pdf',
                },
            });

            await task.sendEmailNotificationForTest(
                'job-1',
                notificationOf(
                    appScheduler({
                        appUuid: null,
                        appName: null,
                        dashboardUuid: 'dashboard-1',
                        ...overrides,
                    }),
                    page,
                    { recipient: 'recipient@example.com' },
                ),
            );

            // The email client streams it from storage at send time.
            expect(getFileStream).not.toHaveBeenCalled();
            expect(sendImageNotificationEmail.mock.calls[0][11]).toBe(
                'report.pdf',
            );
        },
    );

    it('sends an inline plain-text dashboard email without a cron', async () => {
        const sendDashboardCsvNotificationEmail = vi
            .fn()
            .mockResolvedValue(undefined);
        const task = makeTaskWithDeps({
            ...senderBaseDeps(),
            emailClient: asDep<'emailClient'>({
                sendDashboardCsvNotificationEmail,
            }),
            emailWhitelabelService: asDep<'emailWhitelabelService'>({
                resolveSenderIdentity: vi.fn().mockResolvedValue(null),
            }),
        });
        const scheduler: SendNowScheduler = {
            ...appScheduler({
                appUuid: null,
                appName: null,
                dashboardUuid: 'dashboard-1',
                plainTextEmail: true,
            }),
            savedChartUuid: null,
            dashboardUuid: 'dashboard-1',
            savedSqlUuid: null,
            appUuid: null,
            cron: undefined,
            selectedTabs: null,
        };

        const notification: EmailNotificationPayload = {
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            userUuid: 'user-1',
            scheduledTime: new Date('2026-07-30T09:00:00Z'),
            jobGroup: 'job-1',
            scheduler,
            page: senderPage(),
            recipient: 'recipient@example.com',
        };

        await task.sendEmailNotificationForTest('job-1', notification);

        expect(sendDashboardCsvNotificationEmail).toHaveBeenCalledTimes(1);
        expect(sendDashboardCsvNotificationEmail.mock.calls[0][18]).toEqual({
            cadence: undefined,
        });
    });

    it('posts an app xlsx delivery to the MS Teams webhook', async () => {
        const postCsvsWithWebhook = vi.fn().mockResolvedValue(undefined);
        const task = makeTaskWithDeps({
            ...senderBaseDeps(),
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'https://lightdash.example.com',
                persistentDownloadUrls: { expirationSeconds: 604800 },
                microsoftTeams: { enabled: true },
            }),
            msTeamsClient: asDep<'msTeamsClient'>({ postCsvsWithWebhook }),
        });
        const page = senderPage();

        await (
            task as unknown as {
                sendMsTeamsNotification(
                    jobId: string,
                    notification: never,
                ): Promise<void>;
            }
        ).sendMsTeamsNotification(
            'job-1',
            notificationOf(
                appScheduler({ format: SchedulerFormat.XLSX }),
                page,
                { webhook: 'https://webhook.example.com/teams' },
            ),
        );

        expect(postCsvsWithWebhook).toHaveBeenCalledTimes(1);
        expect(postCsvsWithWebhook.mock.calls[0][0]).toMatchObject({
            webhookUrl: 'https://webhook.example.com/teams',
            csvUrls: page.csvUrls,
            failures: page.failures,
            notices: page.notices,
        });
    });

    // Adaptive Card text renders markdown, not HTML, so the footer link must be
    // a markdown link and the sender's message must reach the card.
    it('sends the delivery message and a markdown footer link to MS Teams', async () => {
        const postCsvsWithWebhook = vi.fn().mockResolvedValue(undefined);
        const task = makeTaskWithDeps({
            ...senderBaseDeps(),
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'https://lightdash.example.com',
                persistentDownloadUrls: { expirationSeconds: 604800 },
                microsoftTeams: { enabled: true },
            }),
            msTeamsClient: asDep<'msTeamsClient'>({ postCsvsWithWebhook }),
        });
        const page = senderPage();

        await (
            task as unknown as {
                sendMsTeamsNotification(
                    jobId: string,
                    notification: never,
                ): Promise<void>;
            }
        ).sendMsTeamsNotification(
            'job-1',
            notificationOf(
                appScheduler({ message: 'Numbers for the Monday standup' }),
                page,
                { webhook: 'https://webhook.example.com/teams' },
            ),
        );

        expect(postCsvsWithWebhook.mock.calls[0][0]).toMatchObject({
            message: 'Numbers for the Monday standup',
            footer: expect.stringContaining(
                `[scheduled delivery](${page.url})`,
            ),
        });
        expect(postCsvsWithWebhook.mock.calls[0][0].footer).not.toContain(
            '<a href',
        );
    });

    it('posts a dashboard xlsx delivery to the Google Chat webhook', async () => {
        const postCsvsWithWebhook = vi.fn().mockResolvedValue(undefined);
        const task = makeTaskWithDeps({
            ...senderBaseDeps(),
            googleChatClient: asDep<'googleChatClient'>({
                postCsvsWithWebhook,
            }),
        });
        const page = senderPage({ pageType: LightdashPage.DASHBOARD });

        await (
            task as unknown as {
                sendGoogleChatNotification(
                    jobId: string,
                    notification: never,
                ): Promise<void>;
            }
        ).sendGoogleChatNotification(
            'job-1',
            notificationOf(
                appScheduler({
                    format: SchedulerFormat.XLSX,
                    appUuid: null,
                    appName: null,
                    dashboardUuid: 'dashboard-1',
                }),
                page,
                { googleChatWebhook: 'https://webhook.example.com/chat' },
            ),
        );

        expect(postCsvsWithWebhook).toHaveBeenCalledTimes(1);
        expect(postCsvsWithWebhook.mock.calls[0][0]).toMatchObject({
            webhookUrl: 'https://webhook.example.com/chat',
            csvUrls: page.csvUrls,
        });
    });

    it('posts an app xlsx delivery to the Google Chat webhook', async () => {
        const postCsvsWithWebhook = vi.fn().mockResolvedValue(undefined);
        const task = makeTaskWithDeps({
            ...senderBaseDeps(),
            googleChatClient: asDep<'googleChatClient'>({
                postCsvsWithWebhook,
            }),
        });
        const page = senderPage();

        await (
            task as unknown as {
                sendGoogleChatNotification(
                    jobId: string,
                    notification: never,
                ): Promise<void>;
            }
        ).sendGoogleChatNotification(
            'job-1',
            notificationOf(
                appScheduler({ format: SchedulerFormat.XLSX }),
                page,
                { googleChatWebhook: 'https://webhook.example.com/chat' },
            ),
        );

        expect(postCsvsWithWebhook).toHaveBeenCalledTimes(1);
        expect(postCsvsWithWebhook.mock.calls[0][0]).toMatchObject({
            webhookUrl: 'https://webhook.example.com/chat',
            csvUrls: page.csvUrls,
            failures: page.failures,
            notices: page.notices,
        });
    });
});

describe('dashboard export download filenames', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const callCreateZipDownloadUrl = (
        task: SchedulerTask,
        zipNameBase: string,
    ) =>
        (
            task as unknown as {
                createZipDownloadUrl: (args: {
                    files: { entryNameBase: string; localPath: string }[];
                    fileType: SchedulerFormat.CSV | SchedulerFormat.XLSX;
                    zipNameBase: string;
                    organizationUuid: string;
                    projectUuid: string;
                    createdByUserUuid: string | null;
                    accessMode: PersistentDownloadFileAccessMode;
                }) => Promise<string>;
            }
        ).createZipDownloadUrl({
            files: [
                {
                    entryNameBase: 'Revenue',
                    localPath: 'https://files.example.com/revenue.csv',
                },
            ],
            fileType: SchedulerFormat.CSV,
            zipNameBase,
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            createdByUserUuid: 'user-1',
            accessMode: PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
        });

    it('uploads the zip with the dashboard name as the download filename', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response('a,b\n1,2\n')),
        );
        const uploadZip = vi
            .fn()
            .mockResolvedValue('https://files.example.com/export.zip');
        const task = makeTaskWithDeps({
            fileStorageClient: asDep<'fileStorageClient'>({
                isEnabled: () => true,
                uploadZip,
            }),
            persistentDownloadFileService:
                asDep<'persistentDownloadFileService'>({
                    createPersistentUrl: vi
                        .fn()
                        .mockResolvedValue(
                            'https://lightdash.example.com/api/v1/file/abc',
                        ),
                }),
        });

        await callCreateZipDownloadUrl(task, 'Q3 Revenue / Costs');

        expect(uploadZip).toHaveBeenCalledTimes(1);
        const [, storageKey, attachmentDownloadName] = uploadZip.mock.calls[0];
        expect(attachmentDownloadName).toBe('Q3 Revenue / Costs.zip');
        expect(storageKey).not.toContain('/');
        expect(storageKey).toMatch(/\.zip$/);
        expect(storageKey).not.toBe(attachmentDownloadName);
    });

    it('uploads the workbook with the dashboard name as the download filename', async () => {
        vi.spyOn(WorkbookExportHelper, 'createWorkbookFile').mockImplementation(
            async ({ outputPath }) => {
                await writeFile(outputPath, 'workbook');
                return { worksheetCount: 2, failedFileCount: 0 };
            },
        );
        const uploadExcel = vi.fn<TaskDeps['fileStorageClient']['uploadExcel']>(
            async (stream) => {
                expect(await text(stream)).toBe('workbook');
                return 'https://files.example.com/workbook.xlsx';
            },
        );
        const task = makeTaskWithDeps({
            fileStorageClient: asDep<'fileStorageClient'>({
                isEnabled: () => true,
                uploadExcel,
            }),
            persistentDownloadFileService:
                asDep<'persistentDownloadFileService'>({
                    createPersistentUrl: vi
                        .fn()
                        .mockResolvedValue(
                            'https://lightdash.example.com/api/v1/file/abc',
                        ),
                }),
        });

        const workbook = await (
            task as unknown as {
                createWorkbookDownloadUrl: (args: {
                    files: {
                        filename: string;
                        path: string;
                        localPath: string;
                        truncated: boolean;
                    }[];
                    workbookNameBase: string;
                    organizationUuid: string;
                    projectUuid: string;
                    createdByUserUuid: string;
                    accessMode: PersistentDownloadFileAccessMode;
                }) => Promise<{ url: string; s3FileUrl: string }>;
            }
        ).createWorkbookDownloadUrl({
            files: [
                {
                    filename: 'Revenue',
                    path: 'https://files.example.com/revenue.xlsx',
                    localPath: '/tmp/revenue.xlsx',
                    truncated: false,
                },
            ],
            workbookNameBase: 'Q3 Revenue / Costs',
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            createdByUserUuid: 'user-1',
            accessMode: PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR,
        });

        expect(workbook).toMatchObject({
            url: 'https://lightdash.example.com/api/v1/file/abc',
            s3FileUrl: 'https://files.example.com/workbook.xlsx',
        });
        expect(uploadExcel).toHaveBeenCalledTimes(1);
        const [, storageKey, attachmentDownloadName] =
            uploadExcel.mock.calls[0];
        expect(attachmentDownloadName).toBe('Q3 Revenue / Costs.xlsx');
        // The key stays storage-safe and timestamped, so it must differ.
        expect(storageKey).not.toContain('/');
        expect(storageKey).toMatch(/\.xlsx$/);
        expect(storageKey).not.toBe(attachmentDownloadName);
    });
});

describe('connection compile jobs', () => {
    beforeEach(() => vi.stubEnv('IS_PULL_REQUEST', 'false'));
    afterEach(() => vi.unstubAllEnvs());
    const projectUuid = '11111111-1111-4111-8111-111111111111';
    const methods = [
        'compileProject',
        'validateProject',
        'replaceCustomFields',
        'materializePreAggregate',
    ] as const;
    const setup = (method: (typeof methods)[number]) => {
        const user = {
            ...projectUser,
            userUuid: 'user-1',
            organizationUuid: 'org-1',
        };
        const account = fromSession(user);
        const execution = {
            grantUuid: 'grant-1',
            revision: 1,
            subjectUserUuid: user.userUuid,
            organizationUuid: user.organizationUuid,
            clientId: 'lightdash-cli',
            resource: 'https://example.com/api',
            refreshFamilyUuid: 'family-1',
            scopes: ['read', 'write'],
            operation: {
                kind: 'rest' as const,
                key: 'ProjectController.refresh',
            },
        };
        const scope = createAgentExecutionContext({
            account,
            surface: AgentActorSurface.CLI,
            clientId: execution.clientId,
            agentUuid: null,
            agentIdentityEnabled: true,
            agentConnectionGrant: {
                grantUuid: execution.grantUuid,
                revision: execution.revision,
            },
            agentConnectionExecution: execution,
        });
        const assertActiveExecution = vi
            .fn()
            .mockResolvedValue({ account, scope });
        const scopes: unknown[] = [];
        const effect = vi.fn(async () => {
            scopes.push(agentExecutionContext.getStore());
            if (method === 'materializePreAggregate')
                return {
                    materializationUuid: 'materialization',
                    status: 'active',
                };
            if (method === 'validateProject') return [];
            return undefined;
        });
        const getSession = vi.fn().mockResolvedValue(user);
        const getAccount = vi.fn().mockResolvedValue(account);
        const children = {
            generateValidation: vi.fn(),
            replaceCustomFields: vi.fn(),
        };
        const storeValidation = vi.fn();
        const findFields = vi.fn().mockResolvedValue({});
        const task = new TestSchedulerTask({
            ...({} as TaskDeps),
            getAgentConnectionGrantService: () => ({ assertActiveExecution }),
            analytics: { track: vi.fn() },
            lightdashConfig: { preAggregates: { enabled: true } },
            userService: {
                getSessionByUserUuid: getSession,
                getAccountByUserUuid: getAccount,
            },
            projectService: {
                assertAgentConnectionEffect: vi.fn(),
                assertConnectionPreAggregateRefresh: vi.fn(),
                compileProject: effect,
                replaceCustomFields: effect,
                findReplaceableCustomFields: findFields,
                _markJobAsFailed: vi.fn(),
            },
            schedulerService: { logSchedulerJob: vi.fn() },
            schedulerClient: children,
            validationService: { generateValidation: effect, storeValidation },
            catalogService: {
                indexCatalog: effect,
                migrateCatalogItemTags: vi.fn(),
                migrateCatalogItemIcons: vi.fn(),
                migrateMetricsTreeEdges: vi.fn(),
                migrateMetricsTreeNodes: vi.fn(),
                setChartUsages: vi.fn(),
            },
            preAggregateMaterializationService: {
                materializePreAggregate: effect,
            },
        } as unknown as TaskDeps);
        const payload = {
            userUuid: user.userUuid,
            createdByUserUuid: user.userUuid,
            organizationUuid: user.organizationUuid,
            projectUuid,
            jobUuid: 'compile-1',
            requestMethod: RequestMethod.CLI,
            isPreview: false,
            syncContentAfterCompile: true,
            validationTargets: [],
            context: 'dbt_refresh',
            preAggregateDefinitionUuid: 'definition',
            trigger: 'compile',
            agentConnectionExecution: execution,
            agentConnectionEffect: method,
        };
        const run = (data: unknown = payload) =>
            (
                task as unknown as Record<
                    (typeof methods)[number],
                    (job: string, time: Date, data: unknown) => Promise<void>
                >
            )[method]('job-1', new Date(), data);
        return {
            run,
            task,
            payload,
            account,
            execution,
            scope,
            scopes,
            effect,
            getSession,
            getAccount,
            children,
            assertActiveExecution,
            storeValidation,
            findFields,
        };
    };
    const setupRealMaterialization = () => {
        const f = setup('materializePreAggregate');
        const model = {
            getPreAggregateDefinitionByUuid: vi.fn().mockResolvedValue({
                preAggregateDefinitionUuid: 'definition',
                preAggregateDefinition: {
                    name: 'orders_summary',
                    dimensions: ['orders_status'],
                    metrics: [],
                },
                materializationMetricQuery: {
                    metricQuery: {
                        exploreName: 'orders',
                        dimensions: ['orders_status'],
                        metrics: [],
                        filters: {},
                        sorts: [],
                        limit: 100,
                        tableCalculations: [],
                    },
                    metricComponents: {},
                    timeDimensionFieldId: null,
                    resolvedMaxRows: null,
                },
            }),
            insertInProgress: vi
                .fn()
                .mockResolvedValue({ materializationUuid: 'mat-1' }),
            markFailed: vi.fn(),
            attachQueryUuid: vi.fn(),
            promoteToActive: vi.fn().mockResolvedValue({ status: 'active' }),
        };
        const query = vi.fn().mockResolvedValue({ queryUuid: 'query-1' });
        const poll = vi.fn().mockResolvedValue({
            status: QueryHistoryStatus.READY,
            resultsFileName: 'query-1-results',
            resultsUpdatedAt: new Date(),
            totalRowCount: 2,
            columns: null,
        });
        const materialization = new PreAggregateMaterializationService({
            lightdashConfig: lightdashConfigMock,
            analytics: analyticsMock,
            preAggregateModel: model,
            projectModel: {},
            asyncQueryService: { executeAsyncMetricQuery: query },
            queryHistoryModel: { pollForQueryCompletion: poll },
            preAggregateResultsStorageClient: {
                getFileSize: vi.fn().mockResolvedValue(10),
                uploadResults: vi.fn(),
            },
        } as never);
        Object.assign(f.task, {
            preAggregateMaterializationService: materialization,
        });
        return { ...f, model, query, poll };
    };
    test.each(
        [4, 5, 6, 7].flatMap((failureAt) =>
            ['refusal', 'plain'].map((kind) => ({ failureAt, kind })),
        ),
    )(
        'real materialization propagates late check $failureAt: $kind',
        async ({ failureAt, kind }) => {
            const f = setupRealMaterialization();
            const error =
                kind === 'refusal'
                    ? new ForbiddenError('late refusal')
                    : new Error('late database failure');
            let calls = 0;
            f.assertActiveExecution.mockImplementation(async () => {
                calls += 1;
                if (calls === failureAt) throw error;
                return { account: f.account, scope: f.scope };
            });
            const payload = structuredClone(f.payload);
            if (kind === 'refusal')
                await expect(f.run(payload)).resolves.toBeUndefined();
            else await expect(f.run(payload)).rejects.toBe(error);
            expect(f.model.markFailed).toHaveBeenCalledWith({
                materializationUuid: 'mat-1',
                errorMessage: error.message,
            });
            expect(f.model.promoteToActive).not.toHaveBeenCalled();
            expect(
                f.task['schedulerService'].logSchedulerJob,
            ).toHaveBeenCalledWith(
                expect.objectContaining({ status: SchedulerJobStatus.ERROR }),
            );
            expect(
                f.task['schedulerService'].logSchedulerJob,
            ).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    status: SchedulerJobStatus.COMPLETED,
                }),
            );
            if (kind === 'plain') {
                const beforeRetry = calls;
                await expect(f.run(payload)).resolves.toBeUndefined();
                expect(calls).toBeGreaterThan(beforeRetry);
                expect(f.model.insertInProgress).toHaveBeenCalledTimes(2);
                expect(f.model.promoteToActive).toHaveBeenCalledOnce();
                for (const [execution] of f.assertActiveExecution.mock.calls)
                    expect(execution).toEqual(f.execution);
            }
            expect(f.getAccount).not.toHaveBeenCalled();
            expect(f.getSession).not.toHaveBeenCalled();
        },
    );
    test.each(
        [true, false].flatMap((bound) =>
            ['reported', 'thrown'].map((failure) => ({ bound, failure })),
        ),
    )(
        'real materialization keeps query failures as failed outcomes: bound=$bound failure=$failure',
        async ({ bound, failure }) => {
            const f = setupRealMaterialization();
            if (failure === 'reported')
                f.poll.mockResolvedValue({
                    status: QueryHistoryStatus.ERROR,
                    error: 'warehouse failure',
                });
            else f.query.mockRejectedValue(new Error('warehouse failure'));
            const {
                agentConnectionExecution,
                agentConnectionEffect,
                ...unbound
            } = f.payload;
            await expect(
                f.run(bound ? f.payload : unbound),
            ).resolves.toBeUndefined();
            expect(f.model.markFailed).toHaveBeenCalledWith({
                materializationUuid: 'mat-1',
                errorMessage: 'warehouse failure',
            });
            expect(
                f.task['schedulerService'].logSchedulerJob,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    status: SchedulerJobStatus.COMPLETED,
                    details: expect.objectContaining({
                        materializationStatus: 'failed',
                    }),
                }),
            );
            expect(
                f.task['schedulerService'].logSchedulerJob,
            ).not.toHaveBeenCalledWith(
                expect.objectContaining({ status: SchedulerJobStatus.ERROR }),
            );
            if (!bound) expect(f.assertActiveExecution).not.toHaveBeenCalled();
        },
    );

    test.each([
        ['replaceCustomFields', AgentCapability.ContentWrite],
        ['materializePreAggregate', AgentCapability.Query],
        ['validateProject', AgentCapability.DeployUpload],
    ] as const)(
        '%s uses the real current policy before the child effect',
        async (method, capability) => {
            const f = setup(method);
            const authority = managedExecutionFixture();
            Object.assign(f.task, {
                getAgentConnectionGrantService: () => authority.service,
            });
            const payload = {
                ...f.payload,
                userUuid: authority.user.userUuid,
                createdByUserUuid: authority.user.userUuid,
                organizationUuid: authority.grant.organizationUuid,
                projectUuid: authority.projectUuid,
                agentConnectionExecution: authority.execution,
            };
            await f.run(structuredClone(payload));
            expect(f.effect).toHaveBeenCalledOnce();
            f.effect.mockClear();
            authority.policy.allowedCapabilities = Object.values(
                AgentCapability,
            ).filter((value) => value !== capability);
            await f.run(structuredClone(payload));
            expect(f.effect).not.toHaveBeenCalled();
            expect(f.getSession).not.toHaveBeenCalled();
            expect(f.getAccount).not.toHaveBeenCalled();
        },
    );

    test('ordinary compile launches both child jobs before their promises settle', async () => {
        const f = setup('compileProject');
        const order: string[] = [];
        f.children.generateValidation.mockImplementation(() => {
            order.push('validation');
            return Promise.resolve().then(() => {
                order.push('validation settled');
            });
        });
        f.children.replaceCustomFields.mockImplementation(() => {
            order.push('replacement');
        });
        const {
            agentConnectionExecution: ignoredExecution,
            agentConnectionEffect: ignoredEffect,
            ...payload
        } = f.payload;
        await f.run(payload);
        expect(order).toEqual([
            'validation',
            'replacement',
            'validation settled',
        ]);
    });

    test.each(methods)(
        '%s terminalises non-refusal setup errors',
        async (method) => {
            const f = setup(method);
            f.assertActiveExecution.mockRejectedValueOnce(
                new Error('subject deleted'),
            );
            await expect(f.run()).resolves.toBeUndefined();
            expect(f.effect).not.toHaveBeenCalled();
            expect(f.getSession).not.toHaveBeenCalled();
            expect(f.getAccount).not.toHaveBeenCalled();
            expect(
                f.task['schedulerService'].logSchedulerJob,
            ).toHaveBeenCalledWith(
                expect.objectContaining({ status: SchedulerJobStatus.ERROR }),
            );
            if (method === 'compileProject')
                expect(
                    f.task['projectService']._markJobAsFailed,
                ).toHaveBeenCalledWith('compile-1');
        },
    );

    test.each(methods)(
        '%s retries every later plain revalidation failure with the same binding',
        async (method) => {
            const successful = setup(method);
            await successful.run();
            const validationCount =
                successful.assertActiveExecution.mock.calls.length;
            expect(validationCount).toBeGreaterThan(1);
            await Promise.all(
                Array.from(
                    { length: validationCount - 1 },
                    async (_, index) => {
                        const failureAt = index + 2;
                        const f = setup(method);
                        const error = new Error(
                            `revalidation ${failureAt} unavailable`,
                        );
                        let calls = 0;
                        f.assertActiveExecution.mockImplementation(async () => {
                            calls += 1;
                            if (calls === failureAt) throw error;
                            return { account: f.account, scope: f.scope };
                        });
                        const payload = structuredClone(f.payload);
                        await expect(f.run(payload)).rejects.toBe(error);
                        const callsBeforeRetry = calls;
                        await expect(f.run(payload)).resolves.toBeUndefined();
                        expect(calls).toBeGreaterThan(callsBeforeRetry);
                        expect(payload.agentConnectionExecution).toEqual(
                            f.execution,
                        );
                        expect(f.getSession).not.toHaveBeenCalled();
                        expect(f.getAccount).not.toHaveBeenCalled();
                        for (const [execution] of f.assertActiveExecution.mock
                            .calls as unknown[][])
                            expect(execution).toEqual(f.execution);
                    },
                ),
            );
        },
    );

    test.each(methods)(
        '%s restores a serialized connection and never reconstructs a session',
        async (method) => {
            const f = setup(method);
            await f.run(structuredClone(f.payload));
            expect(f.effect).toHaveBeenCalledOnce();
            expect(f.scopes[0]).toEqual(f.scope);
            expect(f.getSession).not.toHaveBeenCalled();
            expect(f.getAccount).not.toHaveBeenCalled();
            expect(f.assertActiveExecution).toHaveBeenCalledWith(
                f.execution,
                expect.objectContaining({
                    projectUuid,
                    recheckOperation: true,
                }),
            );
            if (method === 'compileProject') {
                expect(f.effect.mock.calls[0]).toEqual([
                    expect.objectContaining({
                        ability: f.account.user.ability,
                    }),
                    projectUuid,
                    RequestMethod.CLI,
                    'compile-1',
                    undefined,
                    // An agent's compile is never incremental.
                    undefined,
                ]);
                expect(f.children.generateValidation).toHaveBeenCalledWith(
                    expect.objectContaining({
                        agentConnectionExecution: f.execution,
                        agentConnectionEffect: 'validateProject',
                    }),
                );
                expect(f.children.replaceCustomFields).toHaveBeenCalledWith(
                    expect.objectContaining({
                        agentConnectionExecution: f.execution,
                        agentConnectionEffect: 'replaceCustomFields',
                    }),
                );
            }
            expect(agentExecutionContext.getStore()).toBeUndefined();
        },
    );
    test.each(
        methods.flatMap((method) =>
            ['revoked', 'expired', 'revised', 'disabled'].map((reason) => ({
                method,
                reason,
            })),
        ),
    )(
        '$method stops $reason work without retrying as a session',
        async ({ method, reason }) => {
            const f = setup(method);
            f.assertActiveExecution.mockRejectedValue(
                new ForbiddenError(reason),
            );
            await expect(
                f.run(structuredClone(f.payload)),
            ).resolves.toBeUndefined();
            expect(f.effect).not.toHaveBeenCalled();
            expect(f.getSession).not.toHaveBeenCalled();
            expect(f.getAccount).not.toHaveBeenCalled();
            expect(f.children.generateValidation).not.toHaveBeenCalled();
            expect(f.children.replaceCustomFields).not.toHaveBeenCalled();
        },
    );
    test('rechecks after compile before enqueuing either child', async () => {
        const f = setup('compileProject');
        f.effect.mockImplementation(async () => {
            f.assertActiveExecution.mockRejectedValue(
                new ForbiddenError('revoked'),
            );
        });
        await f.run();
        expect(f.effect).toHaveBeenCalledOnce();
        expect(f.children.generateValidation).not.toHaveBeenCalled();
        expect(f.children.replaceCustomFields).not.toHaveBeenCalled();
    });
    test('rechecks after validation before storing its result', async () => {
        const f = setup('validateProject');
        f.effect.mockImplementation(async () => {
            f.assertActiveExecution.mockRejectedValue(
                new ForbiddenError('expired'),
            );
            return [];
        });
        await f.run();
        expect(f.storeValidation).not.toHaveBeenCalled();
    });
    test('refuses a compile job whose envelope came from a read operation', async () => {
        const f = setup('compileProject');
        await f.run({
            ...f.payload,
            agentConnectionExecution: {
                ...f.execution,
                operation: {
                    kind: 'rest',
                    key: 'SqlRunnerController.getTables',
                },
            },
        });
        expect(f.effect).not.toHaveBeenCalled();
        expect(f.getSession).not.toHaveBeenCalled();
    });
    test('refuses a typed connection effect with a missing envelope', async () => {
        const f = setup('compileProject');
        await f.run({ ...f.payload, agentConnectionExecution: null });
        expect(f.effect).not.toHaveBeenCalled();
        expect(f.getSession).not.toHaveBeenCalled();
    });

    test('refuses an effect substituted on a bound payload', async () => {
        const f = setup('compileProject');
        await f.run({ ...f.payload, agentConnectionEffect: 'validateProject' });
        expect(f.effect).not.toHaveBeenCalled();
        expect(f.getSession).not.toHaveBeenCalled();
    });
});

describe('pre-aggregates gated on instance config', () => {
    const definition = (organizationUuid: string, suffix: string) => ({
        organizationUuid,
        projectUuid: `project-${suffix}`,
        createdByUserUuid: 'user-uuid',
        preAggregateDefinitionUuid: `definition-${suffix}`,
        refreshCron: '0 6 * * *',
        schedulerTimezone: 'UTC',
        preAggExploreName: `explore_${suffix}`,
    });
    const config = (enabled: boolean) =>
        asDep<'lightdashConfig'>({ preAggregates: { enabled } });

    it('schedules cron materializations for every organization when enabled', async () => {
        const schedulePreAggregateCronJobs = vi.fn(async () => []);
        const task = makeTaskWithDeps({
            preAggregateModel: asDep<'preAggregateModel'>({
                getProjectSchedulerDetailsForPreAggregates: vi.fn(async () => [
                    definition('org-a', 'a'),
                    definition('org-b', 'b'),
                ]),
            }),
            schedulerClient: asDep<'schedulerClient'>({
                schedulePreAggregateCronJobs,
            }),
            lightdashConfig: config(true),
        });

        await task['generateDailyPreAggregateMaterializationJobs'](new Date());

        expect(schedulePreAggregateCronJobs).toHaveBeenCalledTimes(2);
    });

    it('does not schedule cron materializations when infra is off', async () => {
        const getProjectSchedulerDetailsForPreAggregates = vi.fn(async () => [
            definition('org-a', 'a'),
        ]);
        const schedulePreAggregateCronJobs = vi.fn(async () => []);
        const task = makeTaskWithDeps({
            preAggregateModel: asDep<'preAggregateModel'>({
                getProjectSchedulerDetailsForPreAggregates,
            }),
            schedulerClient: asDep<'schedulerClient'>({
                schedulePreAggregateCronJobs,
            }),
            lightdashConfig: config(false),
        });

        await task['generateDailyPreAggregateMaterializationJobs'](new Date());

        expect(
            getProjectSchedulerDetailsForPreAggregates,
        ).not.toHaveBeenCalled();
        expect(schedulePreAggregateCronJobs).not.toHaveBeenCalled();
    });

    it('does not run a queued materialization when infra is off', async () => {
        const materializePreAggregate = vi.fn();
        const logSchedulerJob = vi.fn(async () => undefined);
        const task = makeTaskWithDeps({
            preAggregateMaterializationService:
                asDep<'preAggregateMaterializationService'>({
                    materializePreAggregate,
                }),
            schedulerService: asDep<'schedulerService'>({ logSchedulerJob }),
            lightdashConfig: config(false),
        });

        await task['materializePreAggregate']('job-uuid', new Date(), {
            organizationUuid: 'org-a',
            projectUuid: 'project-a',
            userUuid: 'user-uuid',
            preAggregateDefinitionUuid: 'definition-a',
            trigger: 'cron',
        });

        expect(materializePreAggregate).not.toHaveBeenCalled();
        expect(logSchedulerJob).not.toHaveBeenCalled();
    });
});

describe('scheduler useCachedResults', () => {
    const baseScheduler = {
        name: 'Daily report',
        createdBy: 'user-1',
        savedChartUuid: 'chart-1',
        savedSqlUuid: null,
        dashboardUuid: null,
        appUuid: null,
        appName: null,
        cron: '0 7 * * *',
        timezone: 'UTC',
        message: '',
        enabled: true,
        includeLinks: true,
        targets: [],
    };

    const runPageData = async (
        scheduler: Record<string, unknown>,
        deps: Partial<TaskDeps>,
    ) => {
        const task = makeTaskWithDeps({
            analytics: asDep<'analytics'>({
                track: vi.fn(),
                trackAccount: vi.fn(),
            }),
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'http://localhost:8090',
            }),
            fileStorageClient: asDep<'fileStorageClient'>({
                isEnabled: vi.fn().mockReturnValue(false),
            }),
            ...deps,
        });
        Object.assign(task, {
            getChartOrDashboard: vi.fn().mockResolvedValue({
                url: 'http://localhost:8090/projects/project-1/saved/chart-1',
                minimalUrl:
                    'http://localhost:3000/minimal/projects/project-1/saved/chart-1',
                pageType: LightdashPage.CHART,
                details: { name: 'Chart', description: undefined },
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
            }),
        });
        await (
            task as unknown as {
                getNotificationPageData(
                    scheduler: unknown,
                    jobId: string,
                    isFinalAttempt: boolean,
                ): Promise<unknown>;
            }
        ).getNotificationPageData(scheduler, 'job-1', true);
    };

    const runImageDelivery = async (useCachedResults: boolean | undefined) => {
        const unfurlImage = vi
            .fn()
            .mockResolvedValue({ imageUrl: 'http://image' });
        await runPageData(
            {
                ...baseScheduler,
                format: SchedulerFormat.IMAGE,
                options: {},
                useCachedResults,
            },
            { unfurlService: asDep<'unfurlService'>({ unfurlImage }) },
        );
        return new URL(unfurlImage.mock.calls[0][0].url);
    };

    const runCsvDelivery = async (useCachedResults: boolean | undefined) => {
        const executeAsyncSavedChartQuery = vi
            .fn()
            .mockResolvedValue({ queryUuid: 'query-1' });
        await runPageData(
            {
                ...baseScheduler,
                format: SchedulerFormat.CSV,
                options: { formatted: true, limit: 'table' },
                useCachedResults,
            },
            {
                userService: asDep<'userService'>({
                    getAccountByUserUuid: vi.fn().mockResolvedValue({
                        user: { id: 'user-1' },
                        organization: { organizationUuid: 'org-1' },
                    }),
                }),
                schedulerService: asDep<'schedulerService'>({
                    savedChartModel: {
                        get: vi.fn().mockResolvedValue({
                            name: 'Chart',
                            chartConfig: {
                                type: ChartType.CARTESIAN,
                                config: {},
                            },
                            pivotConfig: undefined,
                            tableConfig: { columnOrder: [] },
                        }),
                    },
                }),
                asyncQueryService: asDep<'asyncQueryService'>({
                    executeAsyncSavedChartQuery,
                    downloadSyncQueryResults: vi.fn().mockResolvedValue({
                        fileUrl: 'http://file',
                        s3FileUrl: 'http://s3-file',
                    }),
                }),
            },
        );
        return executeAsyncSavedChartQuery.mock.calls[0][0];
    };

    it('asks the headless page for cached results only when opted in', async () => {
        const optedIn = await runImageDelivery(true);
        const defaulted = await runImageDelivery(undefined);

        expect(optedIn.searchParams.get('useCachedResults')).toBe('true');
        expect(defaulted.searchParams.has('useCachedResults')).toBe(false);
    });

    it('reads the CSV query from cache only when opted in', async () => {
        expect((await runCsvDelivery(true)).invalidateCache).toBe(false);
        expect((await runCsvDelivery(false)).invalidateCache).toBe(true);
        expect((await runCsvDelivery(undefined)).invalidateCache).toBe(true);
    });

    it('reads the Google Sheets query from cache only when opted in', async () => {
        const runSync = async (useCachedResults: boolean) => {
            const executeSqlChartQueryAndGetResults = vi
                .fn()
                .mockResolvedValue({ rows: [{ a: 1 }] });
            const task = makeTaskWithDeps({
                googleDriveClient: asDep<'googleDriveClient'>({
                    isEnabled: true,
                    uploadMetadata: vi.fn().mockResolvedValue(undefined),
                    appendCsvToSheet: vi.fn().mockResolvedValue(undefined),
                }),
                schedulerService: asDep<'schedulerService'>({
                    schedulerModel: {
                        getSchedulerAndTargets: vi.fn().mockResolvedValue({
                            ...baseScheduler,
                            schedulerUuid: 'scheduler-1',
                            format: SchedulerFormat.GSHEETS,
                            savedChartUuid: null,
                            savedSqlUuid: 'sql-chart-1',
                            options: { gdriveId: 'sheet-1', tabName: 'Tab' },
                            useCachedResults,
                        }),
                    },
                    getSchedulerDefaultTimezone: vi
                        .fn()
                        .mockResolvedValue('UTC'),
                    logSchedulerJob: vi.fn().mockResolvedValue(undefined),
                }),
                userService: asDep<'userService'>({
                    getSessionByUserUuid: vi.fn().mockResolvedValue({}),
                    getAccountByUserUuid: vi.fn().mockResolvedValue({
                        user: { email: 'demo@lightdash.com' },
                        organization: { organizationUuid: 'org-1' },
                    }),
                    getRefreshToken: vi.fn().mockResolvedValue('token'),
                }),
                asyncQueryService: asDep<'asyncQueryService'>({
                    savedSqlModel: {
                        getByUuid: vi.fn().mockResolvedValue({
                            slug: 'sql-chart',
                            project: { projectUuid: 'project-1' },
                        }),
                    },
                    executeSqlChartQueryAndGetResults,
                }),
                analytics: asDep<'analytics'>({ track: vi.fn() }),
                lightdashConfig: asDep<'lightdashConfig'>({
                    scheduler: lightdashConfigMock.scheduler,
                    siteUrl: 'http://localhost:8090',
                }),
            });
            await (
                task as unknown as {
                    uploadGsheets(
                        jobId: string,
                        notification: GsheetsNotificationPayload,
                    ): Promise<void>;
                }
            ).uploadGsheets('job-1', {
                schedulerUuid: 'scheduler-1',
                scheduledTime: new Date('2026-09-30T07:00:00Z'),
                jobGroup: 'scheduled_delivery',
                userUuid: 'user-1',
                organizationUuid: 'org-1',
                projectUuid: 'project-1',
            });
            return executeSqlChartQueryAndGetResults.mock.calls[0][0];
        };

        expect((await runSync(true)).invalidateCache).toBe(false);
        expect((await runSync(false)).invalidateCache).toBe(true);
    });
});

describe('getNotificationPageData — chart XLSX delivery as a chart image', () => {
    const schedulerFilters = {
        dimensions: {
            id: 'root',
            and: [
                {
                    id: 'rule-1',
                    target: { fieldId: 'orders_status' },
                    operator: 'equals',
                    values: ['completed'],
                },
            ],
        },
    };

    const setup = (chartType: ChartType) => {
        const chart = {
            uuid: 'chart-1',
            name: 'Orders by month',
            description: undefined,
            organizationUuid: 'org-1',
            projectUuid: 'project-1',
            chartConfig: { type: chartType, config: {} },
            tableConfig: { columnOrder: [] },
            metricQuery: { dimensions: [], metrics: [], sorts: [] },
        };
        const downloadSyncQueryResults = vi.fn().mockResolvedValue({
            fileUrl: 'https://files.example.com/query-1',
            s3FileUrl: 's3://bucket/query-1',
        });
        const executeAsyncSavedChartQuery = vi
            .fn()
            .mockResolvedValue({ queryUuid: 'query-1' });
        const task = makeTaskWithDeps({
            lightdashConfig: asDep<'lightdashConfig'>({
                scheduler: lightdashConfigMock.scheduler,
                siteUrl: 'https://lightdash.example.com',
                headlessBrowser: {
                    internalLightdashHost: 'http://lightdash-dev:3000',
                },
                query: {},
            }),
            schedulerService: asDep<'schedulerService'>({
                savedChartModel: {
                    getSummary: vi.fn().mockResolvedValue(chart),
                    get: vi.fn().mockResolvedValue(chart),
                },
            }),
            userService: asDep<'userService'>({
                getAccountByUserUuid: vi.fn().mockResolvedValue({
                    user: { id: 'user-id-1' },
                    organization: { organizationUuid: 'org-1' },
                }),
            }),
            analytics: asDep<'analytics'>({
                trackAccount: vi.fn(),
                track: vi.fn(),
            }),
            fileStorageClient: asDep<'fileStorageClient'>({
                isEnabled: () => false,
            }),
            asyncQueryService: asDep<'asyncQueryService'>({
                downloadSyncQueryResults,
                executeAsyncSavedChartQuery,
            }),
            slackClient: asDep<'slackClient'>({ isEnabled: false }),
        });
        return { task, downloadSyncQueryResults };
    };

    const chartScheduler = (
        overrides: Partial<CreateSchedulerAndTargets> = {},
    ): CreateSchedulerAndTargets =>
        appScheduler({
            name: 'Chart delivery',
            appUuid: null,
            savedChartUuid: 'chart-1',
            format: SchedulerFormat.XLSX,
            options: {
                formatted: true,
                limit: 'table',
                xlsxContent: XlsxExportContent.CHART_IMAGE,
            },
            filters: schedulerFilters,
            ...overrides,
        } as Partial<CreateSchedulerAndTargets>);

    it("renders a non-table chart as an image with the delivery's filters", async () => {
        const { task, downloadSyncQueryResults } = setup(ChartType.CARTESIAN);

        await callGetNotificationPageData(task, chartScheduler());

        expect(downloadSyncQueryResults.mock.calls[0][0]).toMatchObject({
            queryUuid: 'query-1',
            type: DownloadFileType.XLSX,
            xlsxContent: XlsxExportContent.CHART_IMAGE,
            chartImageSchedulerFilters: schedulerFilters,
        });
    });

    it('exports a table chart as data rows', async () => {
        const { task, downloadSyncQueryResults } = setup(ChartType.TABLE);

        await callGetNotificationPageData(task, chartScheduler());

        const args = downloadSyncQueryResults.mock.calls[0][0];
        expect(args).not.toHaveProperty('xlsxContent');
        expect(args).not.toHaveProperty('chartImageSchedulerFilters');
    });

    it('exports data rows when the delivery asks for data', async () => {
        const { task, downloadSyncQueryResults } = setup(ChartType.CARTESIAN);

        await callGetNotificationPageData(
            task,
            chartScheduler({ options: { formatted: true, limit: 'table' } }),
        );

        expect(downloadSyncQueryResults.mock.calls[0][0]).not.toHaveProperty(
            'xlsxContent',
        );
    });
});
