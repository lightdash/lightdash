import {
    DimensionType,
    getStatsigCumulativeExposuresPath,
    getStatsigExperimentPath,
    getStatsigGateRulePulseResultsPath,
    getStatsigGateRulesPath,
    getStatsigPulseMetricResultPath,
    getStatsigPulseResultsPath,
    ParameterError,
    STATSIG_ID,
    STATSIG_PATHS,
    type ApiConnectorType,
} from '@lightdash/common';
import { z } from 'zod';
import {
    assertMaxRows,
    readRowsWithinCap,
    type LiveColumn,
    type LiveRunArgs,
    type LiveRunResult,
    type LiveRuntime,
} from '../../sdk';
import {
    STATSIG_CALLS_PER_QUERY,
    STATSIG_EVENTS_MAX_DAYS,
    STATSIG_EVENTS_PAGE_SIZE,
    STATSIG_EXPOSURE_COUNT_BATCH,
    STATSIG_MAX_QUERY_ROWS,
    STATSIG_METRIC_VALUES_MAX_DAYS,
    STATSIG_PAGE_SIZE,
} from './api';

const LABEL = 'Statsig';

/** Paging stops short of the 30-second call timeout. */
const MAX_READ_MS = 25_000;

const EXPERIMENT_COLUMNS = [
    'id',
    'name',
    'status',
    'id_type',
    'hypothesis',
    'description',
    'team',
    'tags',
    'creator_name',
    'created_date',
    'last_modified_date',
    'start_date',
    'end_date',
    'control_group_id',
    'targeting_gate_id',
    'primary_metrics',
    'health_check_status',
    'is_stale',
    'url',
    'allocation',
    'duration',
    'target_exposures',
] as const;

export const EXPERIMENT_STATUSES = [
    'active',
    'setup',
    'decision_made',
    'abandoned',
    'archived',
    'experiment_stopped',
    'assignment_stopped',
] as const;

const RESULT_COLUMNS = [
    'experiment_id',
    'results_date',
    'test_group',
    'test_group_id',
    'control_group',
    'control_group_id',
    'metric_id',
    'metric_name',
    'metric_role',
    'directionality',
    'result_error',
    'sprt_decision',
    'sprt_statsigness',
    'test_mean',
    'control_mean',
    'test_units',
    'control_units',
    'absolute_change',
    'percent_change',
    'confidence_interval_lower',
    'confidence_interval_upper',
    'percent_confidence_interval_lower',
    'percent_confidence_interval_upper',
    'p_value',
    'sequential_testing_p_value',
    'chance_to_beat',
    'expected_loss',
    'relative_topline_impact',
    'projected_relative_topline_impact',
] as const;

/** The metric columns a dimension or gate rule result shares with Pulse results. */
const SHARED_RESULT_COLUMNS = [
    'metric_id',
    'metric_name',
    'directionality',
    'result_error',
    'test_mean',
    'control_mean',
    'test_units',
    'control_units',
    'absolute_change',
    'percent_change',
    'confidence_interval_lower',
    'confidence_interval_upper',
    'percent_confidence_interval_lower',
    'percent_confidence_interval_upper',
    'p_value',
] as const satisfies readonly ResultColumn[];

const DIMENSION_RESULT_COLUMNS = [
    'experiment_id',
    'results_date',
    'test_group',
    'test_group_id',
    'control_group',
    'control_group_id',
    'dimension',
    'dimension_value',
    ...SHARED_RESULT_COLUMNS,
] as const;

const RULE_RESULT_COLUMNS = [
    'gate_id',
    'rule_id',
    'rule_name',
    'pass_percentage',
    'results_date',
    ...SHARED_RESULT_COLUMNS,
] as const;

const EVENT_COLUMNS = [
    'timestamp',
    'event_name',
    'user_id',
    'value',
    'sdk_type',
    'sdk_version',
] as const;

const EXPOSURE_COLUMNS = [
    'experiment_id',
    'group_id',
    'group_name',
    'date',
    'exposures',
] as const;

const GATE_COLUMNS = [
    'id',
    'name',
    'description',
    'status',
    'type',
    'type_reason',
    'id_type',
    'owner_name',
    'creator_name',
    'team',
    'tags',
    'is_enabled',
    'created_date',
    'last_modified_date',
    'url',
    'checks_per_hour',
    'exposures_past_day',
    'exposures_past_7_days',
] as const;

export const GATE_TYPES = [
    'TEMPORARY',
    'PERMANENT',
    'STALE',
    'TEMPLATE',
] as const;

export const GATE_TYPE_REASONS = [
    'NONE',
    'STALE_PROBABLY_LAUNCHED',
    'STALE_PROBABLY_UNLAUNCHED',
    'STALE_PROBABLY_FORGOTTEN',
    'STALE_NO_RULES',
    'STALE_PROBABLY_DEAD_CHECK',
    'STALE_EMPTY_CHECKS',
    'STALE_ALL_TRUE',
    'STALE_ALL_FALSE',
] as const;

const METRIC_VALUE_COLUMNS = [
    'date',
    'metric_name',
    'metric_type',
    'display_name',
    'unit_type',
    'value',
    'numerator',
    'denominator',
    'input_rows',
] as const;

type ExperimentColumn = (typeof EXPERIMENT_COLUMNS)[number];
type ResultColumn = (typeof RESULT_COLUMNS)[number];
type ExposureColumn = (typeof EXPOSURE_COLUMNS)[number];
type GateColumn = (typeof GATE_COLUMNS)[number];
type MetricValueColumn = (typeof METRIC_VALUE_COLUMNS)[number];
type DimensionResultColumn = (typeof DIMENSION_RESULT_COLUMNS)[number];
type RuleResultColumn = (typeof RULE_RESULT_COLUMNS)[number];
type EventColumn = (typeof EVENT_COLUMNS)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const statsigId = z.string().regex(STATSIG_ID, {
    message:
        'Use the Statsig ID, the name in lowercase with underscores, like checkout_test',
});
const metricId = z.string().regex(/^[^:]{1,200}::[^:]{1,100}$/, {
    message:
        "Use Statsig's metric ID, the metric's name and type, like dau::user",
});
const columns = <T extends readonly [string, ...string[]]>(values: T) =>
    z.array(z.enum(values)).min(1);

export const statsigRequestSchema = z.discriminatedUnion('kind', [
    z
        .object({
            kind: z.literal('experiments'),
            columns: columns(EXPERIMENT_COLUMNS),
            // Statsig takes at most 100 IDs a call
            ids: z.array(statsigId).min(1).max(100).optional(),
            status: z.enum(EXPERIMENT_STATUSES).optional(),
        })
        .strict(),
    z
        .object({
            kind: z.literal('experiment_results'),
            columns: columns(RESULT_COLUMNS),
            experimentId: statsigId,
            /** One day's results; absent, the whole experiment's. */
            date: isoDate.optional(),
        })
        .strict(),
    z
        .object({
            kind: z.literal('experiment_exposures'),
            columns: columns(EXPOSURE_COLUMNS),
            experimentId: statsigId,
        })
        .strict(),
    z
        .object({
            kind: z.literal('gates'),
            columns: columns(GATE_COLUMNS),
            type: z.enum(GATE_TYPES).optional(),
            typeReason: z.enum(GATE_TYPE_REASONS).optional(),
        })
        .strict(),
    z
        .object({
            kind: z.literal('experiment_dimension_results'),
            columns: columns(DIMENSION_RESULT_COLUMNS),
            experimentId: statsigId,
            /** Statsig's metric ID, its name and type: `dau::user`. */
            metricId,
            testGroupId: statsigId,
            date: isoDate.optional(),
        })
        .strict(),
    z
        .object({
            kind: z.literal('gate_rule_results'),
            columns: columns(RULE_RESULT_COLUMNS),
            gateId: statsigId,
            /** One rule; absent, every rule of the gate. */
            ruleId: statsigId.optional(),
        })
        .strict(),
    z
        .object({
            kind: z.literal('recent_events'),
            columns: columns(EVENT_COLUMNS),
            start: isoDate,
            end: isoDate,
            eventName: z.string().min(1).max(200).optional(),
        })
        .strict(),
    z
        .object({
            kind: z.literal('metric_values'),
            columns: columns(METRIC_VALUE_COLUMNS),
            start: isoDate,
            end: isoDate,
            metricName: z.string().min(1).optional(),
            metricType: z.string().min(1).optional(),
        })
        .strict(),
]);

export type StatsigRequest = z.infer<typeof statsigRequestSchema>;

/** Every day from start to end, both included. */
export const getDays = (start: string, end: string): string[] => {
    const days: string[] = [];
    const day = new Date(`${start}T00:00:00Z`);
    const last = new Date(`${end}T00:00:00Z`);
    while (day <= last) {
        days.push(day.toISOString().slice(0, 10));
        day.setUTCDate(day.getUTCDate() + 1);
    }
    return days;
};

/** Refuses a day the calendar doesn't have, such as 2026-02-30. */
const assertRealDay = (value: string) => {
    if (new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
        throw new ParameterError(`${value} isn't a real day.`);
    }
};

/** Refuses a range of days that is backwards, unreal or longer than `maxDays`. */
const assertDays = (
    start: string,
    end: string,
    maxDays: number,
    why: string,
) => {
    assertRealDay(start);
    assertRealDay(end);
    if (start > end) {
        throw new ParameterError('The date range ends before it starts.');
    }
    if (getDays(start, end).length > maxDays) {
        throw new ParameterError(
            `${why}, so a query reads at most ${maxDays} days. Shorten the date range.`,
        );
    }
};

/** Refuses a metric value range Statsig would take too many calls for. */
export const assertMetricValueDays = (start: string, end: string) =>
    assertDays(
        start,
        end,
        STATSIG_METRIC_VALUES_MAX_DAYS,
        'Statsig returns metric values one day a call',
    );

/** Refuses an event window longer than Statsig's Logs Explorer reads. */
export const assertEventDays = (start: string, end: string) =>
    assertDays(
        start,
        end,
        STATSIG_EVENTS_MAX_DAYS,
        "Statsig's Logs Explorer reads one window of events",
    );

// Read helpers: Statsig leaves out or nulls what an item doesn't have
const toText = (value: string | null | undefined) =>
    value === undefined || value === null || value === '' ? null : value;
const toNumber = (value: number | null | undefined) =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;
/** A millisecond timestamp as its UTC day. */
const toDay = (value: number | null | undefined) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0
        ? new Date(value).toISOString().slice(0, 10)
        : null;
const toIsoDay = (value: string | null | undefined) =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)
        ? value.slice(0, 10)
        : null;
const joinList = (values: (string | null | undefined)[] | null | undefined) => {
    const list = (values ?? []).filter(
        (value): value is string => typeof value === 'string' && value !== '',
    );
    return list.length > 0 ? list.join(', ') : null;
};

const paginationSchema = z
    .object({ nextPage: z.string().nullish() })
    .passthrough()
    .nullish();

const pageSchema = <T extends z.ZodTypeAny>(item: T) =>
    z.object({ data: z.array(item), pagination: paginationSchema });

const ownerSchema = z
    .object({ ownerName: z.string().nullish() })
    .passthrough()
    .nullish();

const experimentSchema = z
    .object({
        id: z.string(),
        name: z.string().nullish(),
        status: z.string().nullish(),
        idType: z.string().nullish(),
        hypothesis: z.string().nullish(),
        description: z.string().nullish(),
        team: z.string().nullish(),
        tags: z.array(z.string()).nullish(),
        creatorName: z.string().nullish(),
        createdTime: z.number().nullish(),
        lastModifiedTime: z.number().nullish(),
        startTime: z.number().nullish(),
        endTime: z.number().nullish(),
        controlGroupID: z.string().nullish(),
        targetingGateID: z.string().nullish(),
        primaryMetrics: z
            .array(z.object({ name: z.string().nullish() }).passthrough())
            .nullish(),
        healthCheckStatus: z.string().nullish(),
        isStale: z.boolean().nullish(),
        permalink: z.string().nullish(),
        allocation: z.number().nullish(),
        duration: z.number().nullish(),
        targetExposures: z.number().nullish(),
        groups: z
            .array(
                z
                    .object({
                        id: z.string(),
                        name: z.string().nullish(),
                        isControl: z.boolean().nullish(),
                    })
                    .passthrough(),
            )
            .nullish(),
    })
    .passthrough();
type StatsigExperiment = z.infer<typeof experimentSchema>;

const readExperimentColumn = (
    experiment: StatsigExperiment,
    column: ExperimentColumn,
): unknown => {
    switch (column) {
        case 'id':
            return experiment.id;
        case 'name':
            return toText(experiment.name);
        case 'status':
            return toText(experiment.status);
        case 'id_type':
            return toText(experiment.idType);
        case 'hypothesis':
            return toText(experiment.hypothesis);
        case 'description':
            return toText(experiment.description);
        case 'team':
            return toText(experiment.team);
        case 'tags':
            return joinList(experiment.tags);
        case 'creator_name':
            return toText(experiment.creatorName);
        case 'created_date':
            return toDay(experiment.createdTime);
        case 'last_modified_date':
            return toDay(experiment.lastModifiedTime);
        case 'start_date':
            return toDay(experiment.startTime);
        case 'end_date':
            return toDay(experiment.endTime);
        case 'control_group_id':
            return toText(experiment.controlGroupID);
        case 'targeting_gate_id':
            return toText(experiment.targetingGateID);
        case 'primary_metrics':
            return joinList(experiment.primaryMetrics?.map(({ name }) => name));
        case 'health_check_status':
            return toText(experiment.healthCheckStatus);
        case 'is_stale':
            return experiment.isStale ?? null;
        case 'url':
            return toText(experiment.permalink);
        case 'allocation':
            return toNumber(experiment.allocation);
        case 'duration':
            return toNumber(experiment.duration);
        case 'target_exposures':
            return toNumber(experiment.targetExposures);
        default:
            return null;
    }
};

const gateSchema = z
    .object({
        id: z.string(),
        name: z.string().nullish(),
        description: z.string().nullish(),
        status: z.string().nullish(),
        type: z.string().nullish(),
        typeReason: z.string().nullish(),
        idType: z.string().nullish(),
        owner: ownerSchema,
        creatorName: z.string().nullish(),
        team: z.string().nullish(),
        tags: z.array(z.string()).nullish(),
        isEnabled: z.boolean().nullish(),
        createdTime: z.number().nullish(),
        lastModifiedTime: z.number().nullish(),
        permalink: z.string().nullish(),
        checksPerHour: z.number().nullish(),
    })
    .passthrough();
type StatsigGate = z.infer<typeof gateSchema>;

const readGateColumn = (gate: StatsigGate, column: GateColumn): unknown => {
    switch (column) {
        case 'id':
            return gate.id;
        case 'name':
            return toText(gate.name);
        case 'description':
            return toText(gate.description);
        case 'status':
            return toText(gate.status);
        case 'type':
            return toText(gate.type);
        case 'type_reason':
            return toText(gate.typeReason);
        case 'id_type':
            return toText(gate.idType);
        case 'owner_name':
            return toText(gate.owner?.ownerName);
        case 'creator_name':
            return toText(gate.creatorName);
        case 'team':
            return toText(gate.team);
        case 'tags':
            return joinList(gate.tags);
        case 'is_enabled':
            return gate.isEnabled ?? null;
        case 'created_date':
            return toDay(gate.createdTime);
        case 'last_modified_date':
            return toDay(gate.lastModifiedTime);
        case 'url':
            return toText(gate.permalink);
        case 'checks_per_hour':
            return toNumber(gate.checksPerHour);
        default:
            return null;
    }
};

const intervalSchema = z
    .object({ lower: z.number().nullish(), upper: z.number().nullish() })
    .nullish();

const metricResultSchema = z
    .object({
        metricID: z.string().nullish(),
        metricName: z.string().nullish(),
        directionality: z.string().nullish(),
        error: z.string().nullish(),
        absoluteChange: z.number().nullish(),
        confidenceInterval: intervalSchema,
        percentChange: z.number().nullish(),
        percentConfidenceInterval: intervalSchema,
        testMean: z.number().nullish(),
        controlMean: z.number().nullish(),
        testUnits: z.number().nullish(),
        controlUnits: z.number().nullish(),
        pValue: z.number().nullish(),
        sequentialTestingPValue: z.number().nullish(),
        chanceToBeat: z.number().nullish(),
        expectedLoss: z.number().nullish(),
        sprtDecision: z.string().nullish(),
        sprtStatsigness: z.string().nullish(),
        relativeToplineImpact: z.number().nullish(),
        projectedRelativeToplineImpact: z.number().nullish(),
    })
    .passthrough();
type StatsigMetricResult = z.infer<typeof metricResultSchema>;

const pulseResponseSchema = z.object({
    data: z.object({
        ds: z.string().nullish(),
        controlGroupID: z.string().nullish(),
        comparisons: z.array(
            z
                .object({
                    testGroupID: z.string(),
                    primaryMetrics: z.array(metricResultSchema).nullish(),
                    secondaryMetrics: z.array(metricResultSchema).nullish(),
                    otherMetrics: z.array(metricResultSchema).nullish(),
                })
                .passthrough(),
        ),
    }),
});

const experimentResponseSchema = z.object({ data: experimentSchema });

/** What one result row knows besides its metric. */
type ResultContext = {
    experimentId: string;
    resultsDate: string | null;
    testGroupId: string;
    controlGroupId: string;
    groupNames: Map<string, string>;
    role: 'primary' | 'secondary' | 'other';
};

type SharedResultColumn = (typeof SHARED_RESULT_COLUMNS)[number];

const isSharedResultColumn = (column: string): column is SharedResultColumn =>
    (SHARED_RESULT_COLUMNS as readonly string[]).includes(column);

/** A column of one metric's result, the same in every kind of Pulse result. */
const readMetricColumn = (
    result: StatsigMetricResult,
    column: SharedResultColumn,
): unknown => {
    switch (column) {
        case 'metric_id':
            return toText(result.metricID);
        case 'metric_name':
            return toText(result.metricName);
        case 'directionality':
            return toText(result.directionality);
        case 'result_error':
            return toText(result.error);
        case 'test_mean':
            return toNumber(result.testMean);
        case 'control_mean':
            return toNumber(result.controlMean);
        case 'test_units':
            return toNumber(result.testUnits);
        case 'control_units':
            return toNumber(result.controlUnits);
        case 'absolute_change':
            return toNumber(result.absoluteChange);
        case 'percent_change':
            return toNumber(result.percentChange);
        case 'confidence_interval_lower':
            return toNumber(result.confidenceInterval?.lower);
        case 'confidence_interval_upper':
            return toNumber(result.confidenceInterval?.upper);
        case 'percent_confidence_interval_lower':
            return toNumber(result.percentConfidenceInterval?.lower);
        case 'percent_confidence_interval_upper':
            return toNumber(result.percentConfidenceInterval?.upper);
        case 'p_value':
            return toNumber(result.pValue);
        default:
            return null;
    }
};

const readResultColumn = (
    result: StatsigMetricResult,
    context: ResultContext,
    column: ResultColumn,
): unknown => {
    if (isSharedResultColumn(column)) return readMetricColumn(result, column);
    switch (column) {
        case 'experiment_id':
            return context.experimentId;
        case 'results_date':
            return context.resultsDate;
        case 'test_group':
            return context.groupNames.get(context.testGroupId) ?? null;
        case 'test_group_id':
            return context.testGroupId;
        case 'control_group':
            return context.groupNames.get(context.controlGroupId) ?? null;
        case 'control_group_id':
            return context.controlGroupId;
        case 'metric_role':
            return context.role;
        case 'sprt_decision':
            return toText(result.sprtDecision);
        case 'sprt_statsigness':
            return toText(result.sprtStatsigness);
        case 'sequential_testing_p_value':
            return toNumber(result.sequentialTestingPValue);
        case 'chance_to_beat':
            return toNumber(result.chanceToBeat);
        case 'expected_loss':
            return toNumber(result.expectedLoss);
        case 'relative_topline_impact':
            return toNumber(result.relativeToplineImpact);
        case 'projected_relative_topline_impact':
            return toNumber(result.projectedRelativeToplineImpact);
        default:
            return null;
    }
};

const dimensionResultResponseSchema = z.object({
    data: z.object({
        ds: z.string().nullish(),
        dimensionResults: z
            .array(
                z
                    .object({
                        dimension: z.string().nullish(),
                        dimension_value: z.string().nullish(),
                        metric: metricResultSchema,
                    })
                    .passthrough(),
            )
            .nullish(),
    }),
});

const gateRulesResponseSchema = z.object({
    data: z.array(
        z
            .object({
                rules: z
                    .array(
                        z
                            .object({
                                id: z.string(),
                                name: z.string().nullish(),
                                passPercentage: z.number().nullish(),
                            })
                            .passthrough(),
                    )
                    .nullish(),
            })
            .passthrough(),
    ),
});

const rulePulseResponseSchema = z.object({
    data: z.object({
        ds: z.string().nullish(),
        monitoringMetrics: z.array(metricResultSchema).nullish(),
    }),
});

const exposureCountResponseSchema = z.object({
    data: z.object({
        gates: z
            .array(
                z
                    .object({
                        id: z.string(),
                        pastDay: z.number().nullish(),
                        past7Days: z.number().nullish(),
                    })
                    .passthrough(),
            )
            .nullish(),
    }),
});

const eventSchema = z
    .object({
        timestamp: z.string().nullish(),
        event_name: z.string().nullish(),
        user_id: z.string().nullish(),
        value: z.union([z.string(), z.number()]).nullish(),
        sdk_type: z.string().nullish(),
        sdk_version: z.string().nullish(),
    })
    .passthrough();

const eventsPageSchema = z.object({
    data: z.array(eventSchema),
    pagination: z
        .object({
            next_cursor: z.string().nullish(),
            has_more: z.boolean().nullish(),
        })
        .passthrough()
        .nullish(),
});

const exposuresResponseSchema = z.object({
    data: z.array(
        z
            .object({
                groupID: z.string(),
                groupName: z.string().nullish(),
                results: z
                    .array(
                        z
                            .object({
                                date: z.string().nullish(),
                                exposures: z.number().nullish(),
                            })
                            .passthrough(),
                    )
                    .nullish(),
            })
            .passthrough(),
    ),
});

const metricValueSchema = z
    .object({
        value: z.number().nullish(),
        unitType: z.string().nullish(),
        numerator: z.number().nullish(),
        denominator: z.number().nullish(),
        inputRows: z.number().nullish(),
        metricName: z.string().nullish(),
        metricType: z.string().nullish(),
        displayName: z.string().nullish(),
    })
    .passthrough();

const NUMBER_COLUMNS = new Set<string>([
    'allocation',
    'duration',
    'target_exposures',
    'checks_per_hour',
    'test_mean',
    'control_mean',
    'test_units',
    'control_units',
    'absolute_change',
    'percent_change',
    'confidence_interval_lower',
    'confidence_interval_upper',
    'percent_confidence_interval_lower',
    'percent_confidence_interval_upper',
    'p_value',
    'sequential_testing_p_value',
    'chance_to_beat',
    'expected_loss',
    'relative_topline_impact',
    'projected_relative_topline_impact',
    'exposures',
    'exposures_past_day',
    'exposures_past_7_days',
    'pass_percentage',
    'value',
    'numerator',
    'denominator',
    'input_rows',
]);

const DATE_COLUMNS = new Set<string>([
    'created_date',
    'last_modified_date',
    'start_date',
    'end_date',
    'results_date',
    'date',
]);

const BOOLEAN_COLUMNS = new Set<string>(['is_stale', 'is_enabled']);

const TIMESTAMP_COLUMNS = new Set<string>(['timestamp']);

/** Column types by name; `strings` are text whatever other explores call them. */
const toColumns = (
    names: readonly string[],
    strings: ReadonlySet<string> = new Set(),
): LiveColumn[] =>
    names.map((name) => {
        if (strings.has(name)) return { name, type: DimensionType.STRING };
        if (NUMBER_COLUMNS.has(name)) {
            return { name, type: DimensionType.NUMBER };
        }
        if (DATE_COLUMNS.has(name)) return { name, type: DimensionType.DATE };
        if (TIMESTAMP_COLUMNS.has(name)) {
            return { name, type: DimensionType.TIMESTAMP };
        }
        if (BOOLEAN_COLUMNS.has(name)) {
            return { name, type: DimensionType.BOOLEAN };
        }
        return { name, type: DimensionType.STRING };
    });

const pick = <C extends string>(
    names: readonly C[],
    read: (column: C) => unknown,
) => Object.fromEntries(names.map((name) => [name, read(name)]));

/** Rows of one answer that isn't paged: the limit cuts it. */
const withinLimit = (rows: Record<string, unknown>[], limit: number) => ({
    rows: rows.slice(0, limit),
    hasMoreRows: rows.length > limit,
});

/** Reads a page-numbered list, one page a call, up to the row cap. */
const readPages = <T>({
    runtime,
    path,
    query,
    schema,
    limit,
    toRow,
}: {
    runtime: LiveRuntime;
    path: string;
    query: Record<string, string>;
    schema: z.ZodType<T>;
    limit: number;
    toRow: (item: T) => Record<string, unknown>;
}) =>
    readRowsWithinCap({
        label: LABEL,
        requestedRows: limit,
        maxRows: STATSIG_MAX_QUERY_ROWS,
        pageSize: STATSIG_PAGE_SIZE,
        maxPages: STATSIG_CALLS_PER_QUERY,
        fetchPage: async ({ cursor }) => {
            const page = Number(cursor ?? '1');
            const { data, pagination } = await runtime.fetch(
                {
                    method: 'GET',
                    path,
                    query: {
                        ...query,
                        // Statsig's pages are a fixed size; the cap trims the last one
                        limit: String(STATSIG_PAGE_SIZE),
                        page: String(page),
                    },
                    body: undefined,
                },
                pageSchema(schema),
            );
            return {
                rows: data.map(toRow),
                nextCursor:
                    pagination?.nextPage && data.length > 0
                        ? String(page + 1)
                        : undefined,
            };
        },
    });

type RunArgs<K extends StatsigRequest['kind']> = {
    request: Extract<StatsigRequest, { kind: K }>;
    limit: number;
    runtime: LiveRuntime;
};

const runExperiments = async ({
    request,
    limit,
    runtime,
}: RunArgs<'experiments'>): Promise<LiveRunResult> => {
    const result = await readPages({
        runtime,
        path: STATSIG_PATHS.experiments,
        query: {
            ...(request.ids ? { ids: request.ids.join(',') } : {}),
            ...(request.status ? { status: request.status } : {}),
        },
        schema: experimentSchema,
        limit,
        toRow: (experiment) =>
            pick(request.columns, (column) =>
                readExperimentColumn(experiment, column),
            ),
    });
    return { columns: toColumns(request.columns), ...result };
};

const EXPOSURE_COUNT_COLUMNS = new Set<GateColumn>([
    'exposures_past_day',
    'exposures_past_7_days',
]);

/**
 * Reads exposure counts for gates, 25 a call. Statsig takes the gate IDs as
 * a repeated parameter.
 */
const readGateExposureCounts = async (
    runtime: LiveRuntime,
    gateIds: string[],
) => {
    const counts = new Map<
        string,
        { pastDay: number | null; past7Days: number | null }
    >();
    for (
        let start = 0;
        start < gateIds.length;
        start += STATSIG_EXPOSURE_COUNT_BATCH
    ) {
        const batch = gateIds.slice(
            start,
            start + STATSIG_EXPOSURE_COUNT_BATCH,
        );
        // eslint-disable-next-line no-await-in-loop
        const { data } = await runtime.fetch(
            {
                method: 'GET',
                path: STATSIG_PATHS.exposureCount,
                rawQuery: batch
                    .map((id) => `gates=${encodeURIComponent(id)}`)
                    .join('&'),
                body: undefined,
            },
            exposureCountResponseSchema,
        );
        (data.gates ?? []).forEach(({ id, pastDay, past7Days }) =>
            counts.set(id, {
                pastDay: toNumber(pastDay),
                past7Days: toNumber(past7Days),
            }),
        );
    }
    return counts;
};

const runGates = async ({
    request,
    limit,
    runtime,
}: RunArgs<'gates'>): Promise<LiveRunResult> => {
    const gateIds: string[] = [];
    const result = await readPages({
        runtime,
        path: STATSIG_PATHS.gates,
        query: {
            ...(request.type ? { type: request.type } : {}),
            ...(request.typeReason ? { typeReason: request.typeReason } : {}),
        },
        schema: gateSchema,
        limit,
        toRow: (gate) => {
            gateIds.push(gate.id);
            return pick(request.columns, (column) =>
                readGateColumn(gate, column),
            );
        },
    });
    if (!request.columns.some((column) => EXPOSURE_COUNT_COLUMNS.has(column))) {
        return { columns: toColumns(request.columns), ...result };
    }
    // Exposure counts take a call for each 25 gates, after the list's pages
    const ids = gateIds.slice(0, result.rows.length);
    const listCalls = Math.max(
        1,
        Math.ceil(gateIds.length / STATSIG_PAGE_SIZE),
    );
    const countCalls = Math.ceil(ids.length / STATSIG_EXPOSURE_COUNT_BATCH);
    if (listCalls + countCalls > STATSIG_CALLS_PER_QUERY) {
        throw new ParameterError(
            `Statsig counts exposures for 25 gates a call, so a query with exposure counts reads at most ${(STATSIG_CALLS_PER_QUERY - listCalls) * STATSIG_EXPOSURE_COUNT_BATCH} gates. Filter Type or Type reason, or lower the row limit.`,
        );
    }
    const counts = await readGateExposureCounts(runtime, ids);
    const rows = result.rows.map((row, index) => {
        const count = counts.get(ids[index]);
        return {
            ...row,
            ...(request.columns.includes('exposures_past_day')
                ? { exposures_past_day: count?.pastDay ?? null }
                : {}),
            ...(request.columns.includes('exposures_past_7_days')
                ? { exposures_past_7_days: count?.past7Days ?? null }
                : {}),
        };
    });
    return { columns: toColumns(request.columns), ...result, rows };
};

/**
 * Reads an experiment for its control group and the names of its groups.
 * Statsig names the control group, or marks it; the first group is its
 * default control.
 */
const readExperimentGroups = async (
    runtime: LiveRuntime,
    experimentId: string,
) => {
    const { data: experiment } = await runtime.fetch(
        {
            method: 'GET',
            path: getStatsigExperimentPath(experimentId),
            body: undefined,
        },
        experimentResponseSchema,
    );
    const groups = experiment.groups ?? [];
    const controlGroupId =
        experiment.controlGroupID ??
        groups.find(({ isControl }) => isControl)?.id ??
        groups[0]?.id;
    if (!controlGroupId) {
        throw new ParameterError(
            `The Statsig experiment ${experimentId} has no groups yet, so it has no results.`,
        );
    }
    const groupNames = new Map(
        groups.flatMap(({ id, name }) => (name ? [[id, name] as const] : [])),
    );
    return { controlGroupId, groupNames };
};

/**
 * Pulse compares each test group with one control group, which the call
 * names, so the experiment is read first for its control group and the
 * names of its groups.
 */
const runExperimentResults = async ({
    request,
    limit,
    runtime,
}: RunArgs<'experiment_results'>): Promise<LiveRunResult> => {
    if (request.date) assertRealDay(request.date);
    const { controlGroupId, groupNames } = await readExperimentGroups(
        runtime,
        request.experimentId,
    );
    const { data } = await runtime.fetch(
        {
            method: 'GET',
            path: getStatsigPulseResultsPath(request.experimentId),
            query: {
                control: controlGroupId,
                ...(request.date ? { date: request.date } : {}),
            },
            body: undefined,
        },
        pulseResponseSchema,
    );
    const resultsDate = toIsoDay(data.ds) ?? request.date ?? null;
    const rows = data.comparisons.flatMap((comparison) => {
        const context = {
            experimentId: request.experimentId,
            resultsDate,
            testGroupId: comparison.testGroupID,
            controlGroupId: data.controlGroupID ?? controlGroupId,
            groupNames,
        };
        const roles = [
            ['primary', comparison.primaryMetrics],
            ['secondary', comparison.secondaryMetrics],
            ['other', comparison.otherMetrics],
        ] as const;
        return roles.flatMap(([role, results]) =>
            (results ?? []).map((result) =>
                pick(request.columns, (column) =>
                    readResultColumn(result, { ...context, role }, column),
                ),
            ),
        );
    });
    return { columns: toColumns(request.columns), ...withinLimit(rows, limit) };
};

/**
 * One metric's Pulse result for one test group, by Statsig's own
 * dimensions. The experiment is read first for its control group.
 */
const runExperimentDimensionResults = async ({
    request,
    limit,
    runtime,
}: RunArgs<'experiment_dimension_results'>): Promise<LiveRunResult> => {
    if (request.date) assertRealDay(request.date);
    const { controlGroupId, groupNames } = await readExperimentGroups(
        runtime,
        request.experimentId,
    );
    if (request.testGroupId === controlGroupId) {
        throw new ParameterError(
            `${request.testGroupId} is the experiment's control group. Filter Test group ID with a test group: Statsig compares it with control.`,
        );
    }
    const { data } = await runtime.fetch(
        {
            method: 'GET',
            path: getStatsigPulseMetricResultPath(request.experimentId),
            query: {
                control: controlGroupId,
                test: request.testGroupId,
                metricID: request.metricId,
                ...(request.date ? { date: request.date } : {}),
            },
            body: undefined,
        },
        dimensionResultResponseSchema,
    );
    const resultsDate = toIsoDay(data.ds) ?? request.date ?? null;
    const rows = (data.dimensionResults ?? []).map((item) =>
        pick(request.columns, (column: DimensionResultColumn) => {
            if (isSharedResultColumn(column)) {
                return readMetricColumn(item.metric, column);
            }
            switch (column) {
                case 'experiment_id':
                    return request.experimentId;
                case 'results_date':
                    return resultsDate;
                case 'test_group':
                    return groupNames.get(request.testGroupId) ?? null;
                case 'test_group_id':
                    return request.testGroupId;
                case 'control_group':
                    return groupNames.get(controlGroupId) ?? null;
                case 'control_group_id':
                    return controlGroupId;
                case 'dimension':
                    return toText(item.dimension);
                case 'dimension_value':
                    return toText(item.dimension_value);
                default:
                    return null;
            }
        }),
    );
    return { columns: toColumns(request.columns), ...withinLimit(rows, limit) };
};

/**
 * Pulse results of a gate's rules, units that pass each rule against those
 * that fail it: the gate's rules first, then one call for each rule read.
 */
const runGateRuleResults = async ({
    request,
    limit,
    runtime,
}: RunArgs<'gate_rule_results'>): Promise<LiveRunResult> => {
    const { data } = await runtime.fetch(
        {
            method: 'GET',
            path: getStatsigGateRulesPath(request.gateId),
            body: undefined,
        },
        gateRulesResponseSchema,
    );
    const rules = data
        .flatMap((item) => item.rules ?? [])
        .filter((rule) => !request.ruleId || rule.id === request.ruleId);
    if (request.ruleId && rules.length === 0) {
        throw new ParameterError(
            `The Statsig gate ${request.gateId} has no rule ${request.ruleId}.`,
        );
    }
    if (rules.length + 1 > STATSIG_CALLS_PER_QUERY) {
        throw new ParameterError(
            `The Statsig gate ${request.gateId} has ${rules.length} rules, and each takes a call. Filter Rule ID with one rule.`,
        );
    }
    const rows: Record<string, unknown>[] = [];
    // One rule a call, in turn, so the source's rate limits pace them
    for (const rule of rules) {
        // eslint-disable-next-line no-await-in-loop
        const { data: pulse } = await runtime.fetch(
            {
                method: 'GET',
                path: getStatsigGateRulePulseResultsPath(
                    request.gateId,
                    rule.id,
                ),
                body: undefined,
            },
            rulePulseResponseSchema,
        );
        const resultsDate = toIsoDay(pulse.ds);
        (pulse.monitoringMetrics ?? []).forEach((result) =>
            rows.push(
                pick(request.columns, (column: RuleResultColumn) => {
                    if (isSharedResultColumn(column)) {
                        return readMetricColumn(result, column);
                    }
                    switch (column) {
                        case 'gate_id':
                            return request.gateId;
                        case 'rule_id':
                            return rule.id;
                        case 'rule_name':
                            return toText(rule.name);
                        case 'pass_percentage':
                            return toNumber(rule.passPercentage);
                        case 'results_date':
                            return resultsDate;
                        default:
                            return null;
                    }
                }),
            ),
        );
    }
    return { columns: toColumns(request.columns), ...withinLimit(rows, limit) };
};

/** A Logs Explorer phrase that matches the text exactly, quoted. */
const toPhrase = (text: string) =>
    `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

const DAY_MS = 86_400_000;

/**
 * Custom events from Statsig's Logs Explorer over a window of UTC days,
 * newest first, paged by cursor. An event name is searched as a phrase,
 * which can also match other fields, so the rows read are then kept to
 * that event name exactly.
 */
const runRecentEvents = async ({
    request,
    limit,
    runtime,
}: RunArgs<'recent_events'>): Promise<LiveRunResult> => {
    assertEventDays(request.start, request.end);
    const startTs = Date.parse(`${request.start}T00:00:00Z`);
    const endTs = Math.min(
        Date.parse(`${request.end}T00:00:00Z`) + DAY_MS,
        Date.now(),
    );
    const result = await readRowsWithinCap({
        label: LABEL,
        requestedRows: limit,
        maxRows: STATSIG_MAX_QUERY_ROWS,
        pageSize: STATSIG_EVENTS_PAGE_SIZE,
        maxPages: STATSIG_CALLS_PER_QUERY,
        // A rare event name can take many pages of other events to find;
        // the refusal then names the pages read
        maxReadMs: MAX_READ_MS,
        fetchPage: async ({ cursor }) => {
            const { data, pagination } = await runtime.fetch(
                {
                    method: 'GET',
                    path: STATSIG_PATHS.logs,
                    query: {
                        source: 'events',
                        ...(request.eventName
                            ? { query: toPhrase(request.eventName) }
                            : {}),
                        start_ts: String(startTs),
                        end_ts: String(endTs),
                        limit: String(STATSIG_EVENTS_PAGE_SIZE),
                        ...(cursor ? { after: cursor } : {}),
                    },
                    body: undefined,
                },
                eventsPageSchema,
            );
            const events = request.eventName
                ? data.filter(
                      ({ event_name: eventName }) =>
                          eventName === request.eventName,
                  )
                : data;
            return {
                rows: events.map((event) =>
                    pick(request.columns, (column: EventColumn) => {
                        switch (column) {
                            case 'timestamp':
                                return toText(event.timestamp);
                            case 'event_name':
                                return toText(event.event_name);
                            case 'user_id':
                                return toText(event.user_id);
                            case 'value':
                                return event.value === undefined ||
                                    event.value === null ||
                                    event.value === ''
                                    ? null
                                    : String(event.value);
                            case 'sdk_type':
                                return toText(event.sdk_type);
                            case 'sdk_version':
                                return toText(event.sdk_version);
                            default:
                                return null;
                        }
                    }),
                ),
                nextCursor:
                    pagination?.has_more && pagination.next_cursor
                        ? pagination.next_cursor
                        : undefined,
            };
        },
    });
    return {
        columns: toColumns(request.columns, new Set(['value'])),
        ...result,
    };
};

const runExperimentExposures = async ({
    request,
    limit,
    runtime,
}: RunArgs<'experiment_exposures'>): Promise<LiveRunResult> => {
    const { data } = await runtime.fetch(
        {
            method: 'GET',
            path: getStatsigCumulativeExposuresPath(request.experimentId),
            body: undefined,
        },
        exposuresResponseSchema,
    );
    const rows = data.flatMap((group) =>
        (group.results ?? []).map((point) =>
            pick(request.columns, (column: ExposureColumn) => {
                switch (column) {
                    case 'experiment_id':
                        return request.experimentId;
                    case 'group_id':
                        return group.groupID;
                    case 'group_name':
                        return toText(group.groupName);
                    case 'date':
                        return toIsoDay(point.date);
                    case 'exposures':
                        return toNumber(point.exposures);
                    default:
                        return null;
                }
            }),
        ),
    );
    return { columns: toColumns(request.columns), ...withinLimit(rows, limit) };
};

/**
 * Metric values come one day a call, each day over its pages. The cursor
 * holds the day's position and the page: `3:1` is the fourth day's first
 * page.
 */
const runMetricValues = async ({
    request,
    limit,
    runtime,
}: RunArgs<'metric_values'>): Promise<LiveRunResult> => {
    assertMetricValueDays(request.start, request.end);
    const days = getDays(request.start, request.end);
    const result = await readRowsWithinCap({
        label: LABEL,
        requestedRows: limit,
        maxRows: STATSIG_MAX_QUERY_ROWS,
        pageSize: STATSIG_PAGE_SIZE,
        maxPages: STATSIG_CALLS_PER_QUERY,
        // Days with many metrics can use up the calls before the rows reach
        // the cap; the refusal then names the pages read, not a row count
        maxReadMs: MAX_READ_MS,
        fetchPage: async ({ cursor }) => {
            const [dayIndex, page] = (cursor ?? '0:1').split(':').map(Number);
            const date = days[dayIndex];
            const { data, pagination } = await runtime.fetch(
                {
                    method: 'GET',
                    path: STATSIG_PATHS.metricValues,
                    query: {
                        date,
                        ...(request.metricName
                            ? { metricName: request.metricName }
                            : {}),
                        ...(request.metricType
                            ? { metricType: request.metricType }
                            : {}),
                        limit: String(STATSIG_PAGE_SIZE),
                        page: String(page),
                    },
                    body: undefined,
                },
                pageSchema(metricValueSchema),
            );
            const hasNextPage =
                Boolean(pagination?.nextPage) && data.length > 0;
            const hasNextDay = dayIndex + 1 < days.length;
            let nextCursor: string | undefined;
            if (hasNextPage) nextCursor = `${dayIndex}:${page + 1}`;
            else if (hasNextDay) nextCursor = `${dayIndex + 1}:1`;
            return {
                rows: data.map((value) =>
                    pick(request.columns, (column: MetricValueColumn) => {
                        switch (column) {
                            case 'date':
                                return date;
                            case 'metric_name':
                                return toText(value.metricName);
                            case 'metric_type':
                                return toText(value.metricType);
                            case 'display_name':
                                return toText(value.displayName);
                            case 'unit_type':
                                return toText(value.unitType);
                            case 'value':
                                return toNumber(value.value);
                            case 'numerator':
                                return toNumber(value.numerator);
                            case 'denominator':
                                return toNumber(value.denominator);
                            case 'input_rows':
                                return toNumber(value.inputRows);
                            default:
                                return null;
                        }
                    }),
                ),
                nextCursor,
            };
        },
    });
    return { columns: toColumns(request.columns), ...result };
};

/** Runs one Statsig request: a list, one experiment's results, or metric values. */
export const runStatsigQuery = async ({
    request,
    limit,
    runtime,
}: LiveRunArgs<
    ApiConnectorType.STATSIG,
    StatsigRequest
>): Promise<LiveRunResult> => {
    assertMaxRows(limit, STATSIG_MAX_QUERY_ROWS);
    switch (request.kind) {
        case 'experiments':
            return runExperiments({ request, limit, runtime });
        case 'experiment_results':
            return runExperimentResults({ request, limit, runtime });
        case 'experiment_exposures':
            return runExperimentExposures({ request, limit, runtime });
        case 'gates':
            return runGates({ request, limit, runtime });
        case 'metric_values':
            return runMetricValues({ request, limit, runtime });
        case 'experiment_dimension_results':
            return runExperimentDimensionResults({ request, limit, runtime });
        case 'gate_rule_results':
            return runGateRuleResults({ request, limit, runtime });
        case 'recent_events':
            return runRecentEvents({ request, limit, runtime });
        default:
            throw new ParameterError('The Statsig request kind is unknown.');
    }
};
