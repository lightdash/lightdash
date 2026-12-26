import {
    AMPLITUDE_PATHS,
    ApiConnectorType,
    DimensionType,
    LIVE_INTEGRATION_CATALOG,
    UnexpectedServerError,
    WarehouseQueryError,
} from '@lightdash/common';
import { z } from 'zod';
import {
    refuseLiveQuery,
    type LiveColumn,
    type LiveRunArgs,
    type LiveRunResult,
    type LiveRuntime,
} from '../../sdk';
import {
    AMPLITUDE_CHART_ID,
    AMPLITUDE_EVENT_PROPERTY_PREFIX,
    AMPLITUDE_PROPERTY_NAME,
    toAmplitudeSavedChartPath,
} from './api';

const LABEL = LIVE_INTEGRATION_CATALOG[ApiConnectorType.AMPLITUDE].messageLabel;

/** Rows one query may return; Amplitude returns every row in one call. */
export const AMPLITUDE_MAX_QUERY_ROWS = 5_000;
/** One call per event and metric; segmentation takes up to 10 events. */
export const AMPLITUDE_MAX_EVENTS = 10;
export const AMPLITUDE_CALLS_PER_QUERY = 20;
/** Group values Amplitude returns per segmentation call; its own maximum is 20,000. */
const SEGMENTATION_GROUP_LIMIT = 1_000;
export const AMPLITUDE_MAX_FUNNEL_STEPS = 10;
const DEFAULT_CONVERSION_WINDOW_DAYS = 30;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const dateSchema = z.string().regex(ISO_DATE, 'Use YYYY-MM-DD');
const intervalSchema = z.union([z.literal(1), z.literal(7), z.literal(30)]);
/** Event segmentation also reads by hour. */
const HOURLY = -3_600_000;
const segmentationIntervalSchema = z.union([z.literal(HOURLY), intervalSchema]);
const eventSchema = z.string().min(1).max(1_024);
const propertySchema = z
    .string()
    .regex(AMPLITUDE_PROPERTY_NAME, 'Unknown user property');

const segmentSchema = z
    .object({
        prop: propertySchema,
        op: z.enum(['is', 'is not']),
        values: z.array(z.string()).min(1),
    })
    .strict();

/** A funnel step, counted from 1. */
const stepSchema = z.number().int().min(1).max(AMPLITUDE_MAX_FUNNEL_STEPS);

const stepFilterSchema = segmentSchema.extend({ step: stepSchema }).strict();

const rangeFields = {
    start: dateSchema,
    end: dateSchema,
    segments: z.array(segmentSchema).max(10).optional(),
};

export const AMPLITUDE_SEGMENTATION_METRICS = {
    totals: 'event_count',
    uniques: 'unique_users',
    average: 'events_per_user',
    pct_dau: 'percent_of_active_users',
} as const;
export type AmplitudeSegmentationMetric =
    keyof typeof AMPLITUDE_SEGMENTATION_METRICS;

export const AMPLITUDE_USER_METRICS = {
    active: 'active_users',
    new: 'new_users',
} as const;

/** The fields that hold an event name, which suggest the project's events. */
export const AMPLITUDE_EVENT_COLUMNS = [
    'event_type',
    'step_event',
    'start_event',
    'return_event',
] as const;
export type AmplitudeEventColumn = (typeof AMPLITUDE_EVENT_COLUMNS)[number];

export const AMPLITUDE_SESSION_METRICS = {
    average: 'average_session_length_seconds',
    peruser: 'sessions_per_user',
} as const;

/** The columns each kind of saved chart reads, as dimensions and metrics. */
export const AMPLITUDE_SAVED_CHART_COLUMNS = {
    segmentation: {
        dimensions: ['date', 'series_index', 'series_label'],
        metrics: ['value'],
    },
    funnel: {
        dimensions: [
            'segment_index',
            'group_value',
            'step_number',
            'step_event',
        ],
        metrics: [
            'users',
            'conversion_rate',
            'step_conversion_rate',
            'average_time_to_convert_seconds',
        ],
    },
    retention: {
        dimensions: ['segment_index', 'date', 'period'],
        metrics: ['retained_users', 'cohort_users', 'retention_rate'],
    },
} as const;
export type AmplitudeSavedChartType =
    keyof typeof AMPLITUDE_SAVED_CHART_COLUMNS;

/** One Amplitude Dashboard API report, as compile writes it and agents send it. */
export const amplitudeRequestSchema = z
    .discriminatedUnion('endpoint', [
        z
            .object({
                endpoint: z.literal('segmentation'),
                ...rangeFields,
                /** Null reads totals over the whole range. */
                interval: segmentationIntervalSchema.nullable(),
                /** `_all` counts every event, `_active` every active one. */
                events: z.array(eventSchema).min(1).max(AMPLITUDE_MAX_EVENTS),
                metrics: z
                    .array(
                        z.enum(
                            Object.keys(AMPLITUDE_SEGMENTATION_METRICS) as [
                                AmplitudeSegmentationMetric,
                                ...AmplitudeSegmentationMetric[],
                            ],
                        ),
                    )
                    .min(1),
                groupBy: propertySchema.nullable(),
                /** Event property filters, applied to every event. */
                eventFilters: z.array(segmentSchema).max(10).optional(),
                /** One event property to group every event by, instead of a user property. */
                eventGroupBy: propertySchema.nullable().optional(),
            })
            .strict(),
        z
            .object({
                endpoint: z.literal('users'),
                ...rangeFields,
                interval: intervalSchema,
                metrics: z.array(z.enum(['active', 'new'])).min(1),
                groupBy: propertySchema.nullable(),
            })
            .strict(),
        z
            .object({
                endpoint: z.literal('funnel'),
                ...rangeFields,
                steps: z
                    .array(eventSchema)
                    .min(2, 'A funnel needs at least two steps')
                    .max(AMPLITUDE_MAX_FUNNEL_STEPS),
                conversionWindowDays: z.number().int().min(1).max(366),
                /** One user property to break each step down by. */
                groupBy: propertySchema.nullable().optional(),
                /** Event property filters on one step each, ANDed per step. */
                stepFilters: z
                    .array(stepFilterSchema)
                    .max(AMPLITUDE_MAX_FUNNEL_STEPS * 10)
                    .optional(),
                /** One step's event property to break the funnel down by, instead of a user property. */
                stepGroupBy: z
                    .object({ step: stepSchema, prop: propertySchema })
                    .strict()
                    .nullable()
                    .optional(),
            })
            .strict(),
        z
            .object({
                endpoint: z.literal('retention'),
                ...rangeFields,
                interval: intervalSchema,
                /** An event, or `_new` for new users and `_active` for any active user. */
                startEvent: eventSchema,
                /** An event, or `_all` or `_active` for any event. */
                returnEvent: eventSchema,
                /** True reads one row per cohort and period; false the combined curve. */
                byCohort: z.boolean(),
            })
            .strict(),
        z
            .object({
                endpoint: z.literal('sessions'),
                start: dateSchema,
                end: dateSchema,
                metrics: z.array(z.enum(['average', 'peruser'])).min(1),
            })
            .strict(),
        z
            .object({
                /** A chart saved in Amplitude, computed as saved. */
                endpoint: z.literal('saved_chart'),
                /** The id in the chart's URL. */
                chartId: z
                    .string()
                    .regex(AMPLITUDE_CHART_ID, 'Unknown chart id'),
                /** The kind of chart the explore reads; another kind is refused. */
                chartType: z.enum(['segmentation', 'funnel', 'retention']),
                /** The columns to group rows by; the chart's other groupings must be single. */
                dimensions: z.array(z.string()).max(4),
                metrics: z.array(z.string()).min(1).max(4),
            })
            .strict(),
        z
            .object({
                /** The project's event names, as filter value suggestions. */
                endpoint: z.literal('event_names'),
                /** The event field the names fill. */
                column: z.enum(AMPLITUDE_EVENT_COLUMNS),
            })
            .strict(),
    ])
    .refine(
        (request) =>
            request.endpoint !== 'saved_chart' ||
            [
                ...request.dimensions.map((name) =>
                    (
                        AMPLITUDE_SAVED_CHART_COLUMNS[request.chartType]
                            .dimensions as readonly string[]
                    ).includes(name),
                ),
                ...request.metrics.map((name) =>
                    (
                        AMPLITUDE_SAVED_CHART_COLUMNS[request.chartType]
                            .metrics as readonly string[]
                    ).includes(name),
                ),
            ].every(Boolean),
        { message: "Read only the columns of the chart's type" },
    )
    .refine(
        (request) =>
            request.endpoint === 'event_names' ||
            request.endpoint === 'saved_chart' ||
            request.start <= request.end,
        {
            message: 'The date range starts after it ends',
        },
    )
    .refine(
        (request) =>
            request.endpoint !== 'segmentation' ||
            !request.groupBy ||
            !request.eventGroupBy,
        { message: 'Group by one user or event property, not both' },
    )
    .refine(
        (request) =>
            request.endpoint !== 'funnel' ||
            [
                ...(request.stepFilters ?? []),
                ...(request.stepGroupBy ? [request.stepGroupBy] : []),
            ].every(({ step }) => step <= request.steps.length),
        {
            message:
                'Event property filters and groups name a step the funnel has',
        },
    )
    .refine(
        (request) =>
            request.endpoint !== 'funnel' ||
            !request.groupBy ||
            !request.stepGroupBy,
        { message: 'Group a funnel by one user or event property, not both' },
    )
    .refine(
        (request) =>
            request.endpoint !== 'segmentation' ||
            request.events.length * request.metrics.length <=
                AMPLITUDE_CALLS_PER_QUERY,
        {
            message: `Amplitude reads one event and metric per call: keep events × metrics to ${AMPLITUDE_CALLS_PER_QUERY} or fewer`,
        },
    );

export type AmplitudeRequest = z.infer<typeof amplitudeRequestSchema>;

/** Amplitude takes dates as YYYYMMDD. */
const toAmplitudeDate = (date: string) => date.replaceAll('-', '');

const toEventObject = (
    eventType: string,
    {
        groupBy,
        eventFilters,
        eventGroupBy,
    }: {
        groupBy?: string | null;
        eventFilters?: z.infer<typeof segmentSchema>[];
        eventGroupBy?: string | null;
    } = {},
) => ({
    event_type: eventType,
    ...(eventFilters?.length
        ? {
              filters: eventFilters.map(({ prop, op, values }) => ({
                  subprop_type: 'event',
                  subprop_key: prop,
                  subprop_op: op,
                  subprop_value: values,
              })),
          }
        : {}),
    ...(groupBy ? { group_by: [{ type: 'user', value: groupBy }] } : {}),
    ...(eventGroupBy
        ? { group_by: [{ type: 'event', value: eventGroupBy }] }
        : {}),
});

/** Every Dashboard API parameter is a query parameter; funnels repeat `e`. */
const toRawQuery = (params: [string, string | number][]) =>
    params
        .map(
            ([key, value]) =>
                `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`,
        )
        .join('&');

const rangeParams = (request: {
    start: string;
    end: string;
    segments?: z.infer<typeof segmentSchema>[];
}): [string, string][] => [
    ['start', toAmplitudeDate(request.start)],
    ['end', toAmplitudeDate(request.end)],
    ...(request.segments?.length
        ? [['s', JSON.stringify(request.segments)] as [string, string]]
        : []),
];

const get = <T>(
    runtime: LiveRuntime,
    path: string,
    params: [string, string | number][],
    schema: z.ZodType<T>,
) =>
    runtime.fetch(
        { method: 'GET', path, rawQuery: toRawQuery(params), body: undefined },
        schema,
    );

const numberSchema = z.number().nullable().catch(null);

const seriesResponseSchema = z.object({
    data: z.object({
        series: z.array(z.array(numberSchema)),
        seriesLabels: z.array(z.unknown()).optional(),
        seriesMeta: z.array(z.unknown()).optional(),
        // Segmentation collapses to [{ value }]; /users to bare numbers
        seriesCollapsed: z
            .array(
                z.array(
                    z.union([
                        z
                            .object({ value: numberSchema })
                            .transform(({ value }) => value),
                        numberSchema,
                    ]),
                ),
            )
            .optional(),
        xValues: z.array(z.string()),
    }),
});
type SeriesData = z.infer<typeof seriesResponseSchema>['data'];

const funnelResponseSchema = z.object({
    data: z.array(
        z.object({
            /** The group's user property value, when grouped by `g`. */
            groupValue: z.unknown().optional(),
            /** `byProp` is the group's event property value, when a step groups. */
            meta: z
                .object({ byProp: z.unknown().optional() })
                .passthrough()
                .optional(),
            events: z.array(z.string()).optional(),
            cumulativeRaw: z.array(numberSchema),
            cumulative: z.array(numberSchema).optional(),
            stepByStep: z.array(numberSchema).optional(),
            avgTransTimes: z.array(numberSchema).optional(),
        }),
    ),
});

const retentionEntrySchema = z.object({
    count: numberSchema,
    outof: numberSchema,
});
const retentionResponseSchema = z.object({
    data: z.object({
        series: z.array(
            z.object({
                dates: z.array(z.string()).optional(),
                /** Each cohort's ISO start date, in the order of `dates`. */
                datetimes: z.array(z.string()).optional(),
                values: z
                    .record(z.string(), z.array(retentionEntrySchema))
                    .optional(),
                combined: z.array(retentionEntrySchema).optional(),
            }),
        ),
    }),
});

/**
 * A group's label: the docs show plain strings, so a string anywhere in
 * the label (a [segment, value] pair, say) is the group value.
 */
const toGroupLabel = (label: unknown): string | null => {
    if (typeof label === 'string') return label;
    if (Array.isArray(label)) {
        const value = [...label].reverse().find((v) => typeof v === 'string');
        return typeof value === 'string' ? value : null;
    }
    return null;
};

/**
 * Each group's label, or null for the unlabeled all-zero series Amplitude
 * returns when there is nothing to group. Any other group without a label
 * would merge into another's row, so that fails instead.
 */
const getGroupLabels = (
    data: SeriesData,
    groupBy: string | null,
): (string | null)[] => {
    if (!groupBy) return [];
    return data.series.map((values, index) => {
        const label = toGroupLabel(
            data.seriesLabels?.[index] ?? data.seriesMeta?.[index],
        );
        if (label === null && values.some((value) => value)) {
            throw new UnexpectedServerError(
                `${LABEL} returned a group without a ${groupBy} label`,
            );
        }
        return label;
    });
};

/** Whether a grouped series is Amplitude's placeholder for no groups. */
const isEmptyGroup = (labels: (string | null)[], index: number) =>
    labels.length > 0 && labels[index] === null;

/**
 * Runs calls one after another: Amplitude limits the cost of the queries
 * running at once per project, and a few long ranges in parallel exceed it.
 */
const inSequence = <T>(tasks: (() => Promise<T>)[]): Promise<T[]> =>
    tasks.reduce<Promise<T[]>>(
        async (done, task) => [...(await done), await task()],
        Promise.resolve([]),
    );

const toIsoDate = (value: string): string | null => {
    const iso = value.slice(0, 10);
    return ISO_DATE.test(iso) ? iso : null;
};

const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
];

const addDays = (date: string, days: number) => {
    const value = new Date(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
};

/**
 * A cohort's start date from its label, for responses without `datetimes`:
 * "Oct 20, 2026", "Nov 2026", or "Aug 15" without a year, where the year is
 * the one that puts the cohort inside the queried range.
 */
export const toRetentionCohortDate = (
    label: string,
    start: string,
    end: string,
): string | null => {
    const iso = toIsoDate(label);
    if (iso) return iso;
    const pad = (n: number) => String(n).padStart(2, '0');
    const monthOnly = /^([A-Z][a-z]{2})\s+(\d{4})$/.exec(label.trim());
    if (monthOnly) {
        const index = MONTHS.indexOf(monthOnly[1]);
        return index < 0 ? null : `${monthOnly[2]}-${pad(index + 1)}-01`;
    }
    const match = /^([A-Z][a-z]{2})\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(
        label.trim(),
    );
    const month = match ? MONTHS.indexOf(match[1]) : -1;
    if (!match || month < 0) return null;
    const toDate = (year: number) =>
        `${year}-${pad(month + 1)}-${pad(Number(match[2]))}`;
    if (match[3]) return toDate(Number(match[3]));
    const endYear = Number(end.slice(0, 4));
    // A week or month cohort may start a little before the range does
    const candidates = [endYear, endYear - 1, endYear - 2].map(toDate);
    return (
        candidates.find((date) => date <= end && date >= addDays(start, -31)) ??
        null
    );
};

/** Amplitude's names for every event, as people read them. */
const EVENT_LABELS: Record<string, string> = {
    _all: 'All events',
    _active: 'Any active event',
};
const toEventLabel = (event: string) => EVENT_LABELS[event] ?? event;

export const AMPLITUDE_DATE_COLUMNS = {
    [HOURLY]: 'hour',
    1: 'date',
    7: 'week',
    30: 'month',
} as const;

const ISO_HOUR = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

/** An hourly x value, `2026-10-20T05:00:00` in the project time zone, as is. */
const toIsoHour = (value: string): string | null =>
    ISO_HOUR.test(value) ? value : null;

type Row = Record<string, unknown>;

/** Rows keyed by their dimensions, so each call's metric lands on the same row. */
const mergeRows = () => {
    const rows = new Map<string, Row>();
    return {
        set: (dimensions: Row, metric: string, value: number | null) => {
            const key = JSON.stringify(dimensions);
            const row = rows.get(key) ?? { ...dimensions };
            row[metric] = value;
            rows.set(key, row);
        },
        rows: () => [...rows.values()],
    };
};

const runSegmentation = async (
    request: Extract<AmplitudeRequest, { endpoint: 'segmentation' }>,
    runtime: LiveRuntime,
) => {
    const dateColumn =
        request.interval === null
            ? null
            : AMPLITUDE_DATE_COLUMNS[request.interval];
    // A row column per group: the user property, or `event.<name>`
    const groupColumn =
        request.groupBy ??
        (request.eventGroupBy
            ? `${AMPLITUDE_EVENT_PROPERTY_PREFIX}${request.eventGroupBy}`
            : null);
    const merged = mergeRows();
    const pairs = request.events.flatMap((event) =>
        request.metrics.map((metric) => ({ event, metric })),
    );
    const responses = await inSequence(
        pairs.map(
            ({ event, metric }) =>
                () =>
                    get(
                        runtime,
                        AMPLITUDE_PATHS.segmentation,
                        [
                            [
                                'e',
                                JSON.stringify(toEventObject(event, request)),
                            ],
                            ['m', metric],
                            ...rangeParams(request),
                            // Without a date grain, read daily and keep the collapsed totals
                            ['i', request.interval ?? 1],
                            ...(groupColumn
                                ? [
                                      ['limit', SEGMENTATION_GROUP_LIMIT] as [
                                          string,
                                          number,
                                      ],
                                  ]
                                : []),
                        ],
                        seriesResponseSchema,
                    ),
        ),
    );
    responses.forEach(({ data }, index) => {
        const { event, metric } = pairs[index];
        const column = AMPLITUDE_SEGMENTATION_METRICS[metric];
        const labels = getGroupLabels(data, groupColumn);
        data.series.forEach((values, seriesIndex) => {
            if (isEmptyGroup(labels, seriesIndex)) return;
            const base: Row = {
                event_type: toEventLabel(event),
                ...(groupColumn ? { [groupColumn]: labels[seriesIndex] } : {}),
            };
            if (!dateColumn) {
                merged.set(
                    base,
                    column,
                    data.seriesCollapsed?.[seriesIndex]?.[0] ?? null,
                );
                return;
            }
            const toX = request.interval === HOURLY ? toIsoHour : toIsoDate;
            values.forEach((value, x) => {
                merged.set(
                    { [dateColumn]: toX(data.xValues[x] ?? ''), ...base },
                    column,
                    value,
                );
            });
        });
    });
    return {
        // Amplitude drops the groups past its limit without saying so
        truncated:
            groupColumn !== null &&
            responses.some(
                ({ data }) => data.series.length >= SEGMENTATION_GROUP_LIMIT,
            ),
        columns: [
            ...(dateColumn
                ? [
                      {
                          name: dateColumn,
                          type:
                              request.interval === HOURLY
                                  ? DimensionType.TIMESTAMP
                                  : DimensionType.DATE,
                      },
                  ]
                : []),
            { name: 'event_type', type: DimensionType.STRING },
            ...(groupColumn
                ? [{ name: groupColumn, type: DimensionType.STRING }]
                : []),
            ...request.metrics.map((metric) => ({
                name: AMPLITUDE_SEGMENTATION_METRICS[metric],
                type: DimensionType.NUMBER,
            })),
        ],
        rows: merged.rows(),
    };
};

const runUsers = async (
    request: Extract<AmplitudeRequest, { endpoint: 'users' }>,
    runtime: LiveRuntime,
) => {
    const dateColumn = AMPLITUDE_DATE_COLUMNS[request.interval];
    const merged = mergeRows();
    const responses = await inSequence(
        request.metrics.map(
            (metric) => () =>
                get(
                    runtime,
                    AMPLITUDE_PATHS.users,
                    [
                        ['m', metric],
                        ...rangeParams(request),
                        ['i', request.interval],
                        ...(request.groupBy
                            ? [['g', request.groupBy] as [string, string]]
                            : []),
                    ],
                    seriesResponseSchema,
                ),
        ),
    );
    responses.forEach(({ data }, index) => {
        const column = AMPLITUDE_USER_METRICS[request.metrics[index]];
        const labels = getGroupLabels(data, request.groupBy);
        data.series.forEach((values, seriesIndex) => {
            if (isEmptyGroup(labels, seriesIndex)) return;
            values.forEach((value, x) => {
                merged.set(
                    {
                        [dateColumn]: toIsoDate(data.xValues[x] ?? ''),
                        ...(request.groupBy
                            ? { [request.groupBy]: labels[seriesIndex] }
                            : {}),
                    },
                    column,
                    value,
                );
            });
        });
    });
    return {
        columns: [
            { name: dateColumn, type: DimensionType.DATE },
            ...(request.groupBy
                ? [{ name: request.groupBy, type: DimensionType.STRING }]
                : []),
            ...request.metrics.map((metric) => ({
                name: AMPLITUDE_USER_METRICS[metric],
                type: DimensionType.NUMBER,
            })),
        ],
        rows: merged.rows(),
    };
};

/** Group values Amplitude returns per funnel; also its maximum. */
const FUNNEL_GROUP_LIMIT = 1_000;

const FUNNEL_COLUMNS: LiveColumn[] = [
    { name: 'step_number', type: DimensionType.NUMBER },
    { name: 'step_event', type: DimensionType.STRING },
    { name: 'users', type: DimensionType.NUMBER },
    { name: 'conversion_rate', type: DimensionType.NUMBER },
    { name: 'step_conversion_rate', type: DimensionType.NUMBER },
    { name: 'average_time_to_convert_seconds', type: DimensionType.NUMBER },
];

const toSeconds = (milliseconds: number | null | undefined) =>
    milliseconds === null || milliseconds === undefined
        ? null
        : milliseconds / 1_000;

type FunnelGroup = z.infer<typeof funnelResponseSchema>['data'][number];

/** One row per step of one funnel, or of one group's funnel. */
const toFunnelRows = (
    steps: string[],
    funnel: FunnelGroup | undefined,
    base: Row,
): Row[] =>
    steps.map((step, index) => ({
        ...base,
        step_number: index + 1,
        step_event: step,
        users: funnel?.cumulativeRaw[index] ?? null,
        conversion_rate: funnel?.cumulative?.[index] ?? null,
        step_conversion_rate: funnel?.stepByStep?.[index] ?? null,
        // Amplitude reports milliseconds; the first step has no time to it
        average_time_to_convert_seconds:
            index === 0 ? null : toSeconds(funnel?.avgTransTimes?.[index]),
    }));

const runFunnel = async (
    request: Extract<AmplitudeRequest, { endpoint: 'funnel' }>,
    runtime: LiveRuntime,
) => {
    const { stepGroupBy } = request;
    // `g` takes user properties only; a step's event object groups by its
    // event property, and labels each group in `meta.byProp`
    const groupBy =
        request.groupBy ??
        (stepGroupBy
            ? `${AMPLITUDE_EVENT_PROPERTY_PREFIX}${stepGroupBy.prop}`
            : null);
    const { data } = await get(
        runtime,
        AMPLITUDE_PATHS.funnels,
        [
            ...request.steps.map((step, index): [string, string] => [
                'e',
                JSON.stringify(
                    toEventObject(step, {
                        eventFilters: (request.stepFilters ?? [])
                            .filter((filter) => filter.step === index + 1)
                            .map(({ prop, op, values }) => ({
                                prop,
                                op,
                                values,
                            })),
                        eventGroupBy:
                            stepGroupBy?.step === index + 1
                                ? stepGroupBy.prop
                                : null,
                    }),
                ),
            ]),
            ...rangeParams(request),
            ['mode', 'ordered'],
            ['n', 'active'],
            ['cs', request.conversionWindowDays * 86_400],
            ...(request.groupBy
                ? [['g', request.groupBy] as [string, string]]
                : []),
            ...(groupBy
                ? [['limit', FUNNEL_GROUP_LIMIT] as [string, number]]
                : []),
        ],
        funnelResponseSchema,
    );
    if (!groupBy) {
        return {
            columns: FUNNEL_COLUMNS,
            rows: toFunnelRows(request.steps, data[0], {}),
        };
    }
    // Grouped, Amplitude returns one funnel per property value
    const rows = data.flatMap((funnel) => {
        const label = toGroupLabel(
            stepGroupBy ? funnel.meta?.byProp : funnel.groupValue,
        );
        if (label === null) {
            throw new UnexpectedServerError(
                `${LABEL} returned a funnel group without a ${groupBy} value`,
            );
        }
        return toFunnelRows(request.steps, funnel, { [groupBy]: label });
    });
    return {
        // Amplitude drops the groups past its limit without saying so
        truncated: data.length >= FUNNEL_GROUP_LIMIT,
        columns: [
            { name: groupBy, type: DimensionType.STRING },
            ...FUNNEL_COLUMNS,
        ],
        rows,
    };
};

const RETENTION_METRIC_COLUMNS: LiveColumn[] = [
    { name: 'retained_users', type: DimensionType.NUMBER },
    { name: 'cohort_users', type: DimensionType.NUMBER },
    { name: 'retention_rate', type: DimensionType.NUMBER },
];

/** Index 0 is the cohort's size; index N + 1 is N periods after the start. */
const toRetentionRows = (
    entries: z.infer<typeof retentionEntrySchema>[],
    base: Row,
): Row[] =>
    // Like Amplitude's charts, this keeps periods it marks incomplete: some of
    // the cohort hasn't had the whole period yet, so their counts may still grow
    entries.slice(1).map(({ count, outof }, period) => ({
        ...base,
        period,
        retained_users: count,
        cohort_users: outof,
        retention_rate:
            count !== null && outof !== null && outof > 0
                ? count / outof
                : null,
    }));

const runRetention = async (
    request: Extract<AmplitudeRequest, { endpoint: 'retention' }>,
    runtime: LiveRuntime,
) => {
    const { data } = await get(
        runtime,
        AMPLITUDE_PATHS.retention,
        [
            ['se', JSON.stringify(toEventObject(request.startEvent))],
            ['re', JSON.stringify(toEventObject(request.returnEvent))],
            ['rm', 'nday'],
            ...rangeParams(request),
            ['i', request.interval],
        ],
        retentionResponseSchema,
    );
    const [series] = data.series;
    const cohortColumn = AMPLITUDE_DATE_COLUMNS[request.interval];
    const rows = request.byCohort
        ? Object.entries(series?.values ?? {})
              .map(([label, entries]) => {
                  const index = series?.dates?.indexOf(label) ?? -1;
                  const datetime =
                      index >= 0 ? series?.datetimes?.[index] : undefined;
                  return {
                      cohort:
                          (datetime && toIsoDate(datetime)) ||
                          toRetentionCohortDate(
                              label,
                              request.start,
                              request.end,
                          ),
                      entries,
                  };
              })
              .sort((a, b) => (a.cohort ?? '').localeCompare(b.cohort ?? ''))
              .flatMap(({ cohort, entries }) =>
                  toRetentionRows(entries, { [cohortColumn]: cohort }),
              )
        : toRetentionRows(series?.combined ?? [], {});
    return {
        columns: [
            ...(request.byCohort
                ? [{ name: cohortColumn, type: DimensionType.DATE }]
                : []),
            { name: 'period', type: DimensionType.NUMBER },
            ...RETENTION_METRIC_COLUMNS,
        ],
        rows,
    };
};

const runSessions = async (
    request: Extract<AmplitudeRequest, { endpoint: 'sessions' }>,
    runtime: LiveRuntime,
) => {
    const merged = mergeRows();
    const responses = await inSequence(
        request.metrics.map(
            (metric) => () =>
                get(
                    runtime,
                    metric === 'average'
                        ? AMPLITUDE_PATHS.sessionLength
                        : AMPLITUDE_PATHS.sessionsPerUser,
                    rangeParams(request),
                    seriesResponseSchema,
                ),
        ),
    );
    responses.forEach(({ data }, index) => {
        const column = AMPLITUDE_SESSION_METRICS[request.metrics[index]];
        (data.series[0] ?? []).forEach((value, x) => {
            merged.set(
                { date: toIsoDate(data.xValues[x] ?? '') },
                column,
                value,
            );
        });
    });
    return {
        columns: [
            { name: 'date', type: DimensionType.DATE },
            ...request.metrics.map((metric) => ({
                name: AMPLITUDE_SESSION_METRICS[metric],
                type: DimensionType.NUMBER,
            })),
        ],
        rows: merged.rows(),
    };
};

const eventListSchema = z.object({
    data: z.array(
        z
            .object({
                value: z.string(),
                deleted: z.boolean().optional(),
            })
            .passthrough(),
    ),
});

/**
 * The project's event names, sorted, for an event field's suggestions:
 * every name Amplitude's event list returns, as queries send it. Deleted
 * events can't be queried, so they're left out.
 */
const runEventNames = async (
    request: Extract<AmplitudeRequest, { endpoint: 'event_names' }>,
    runtime: LiveRuntime,
) => {
    const { data } = await get(
        runtime,
        AMPLITUDE_PATHS.eventsList,
        [],
        eventListSchema,
    );
    const names = [
        ...new Set(
            data.filter(({ deleted }) => !deleted).map(({ value }) => value),
        ),
    ].sort((a, b) => a.localeCompare(b));
    return {
        columns: [{ name: request.column, type: DimensionType.STRING }],
        rows: names.map((name) => ({ [request.column]: name })),
    };
};

/** Amplitude's query types, by the kind of chart each saved chart is. */
const SAVED_CHART_QUERY_TYPES: Record<string, AmplitudeSavedChartType> = {
    SEGMENTATION: 'segmentation',
    MULTI_SEGMENTATION: 'segmentation',
    EVENT_SEGMENTATION: 'segmentation',
    FUNNEL: 'funnel',
    RETENTION: 'retention',
};

const savedChartResponseSchema = z.object({
    data: z.unknown(),
    perQueryMetadata: z
        .array(z.object({ queryType: z.string() }).passthrough())
        .optional(),
});

// A saved segmentation's points are numbers, or `{ value }` for uniques
const savedPointSchema = z.union([
    z.object({ value: numberSchema }).transform(({ value }) => value),
    numberSchema,
]);
const savedSegmentationSchema = z.object({
    series: z.array(z.array(savedPointSchema)),
    seriesCollapsed: z.array(z.array(savedPointSchema)).optional(),
    seriesLabels: z.array(z.unknown()).optional(),
    xValues: z.array(z.string()),
});
const savedRetentionSchema = retentionResponseSchema.shape.data.extend({
    seriesLabels: z.array(z.unknown()).optional(),
});

const toChartName = (type: AmplitudeSavedChartType) =>
    ({
        segmentation: 'Event Segmentation',
        funnel: 'Funnel Analysis',
        retention: 'Retention Analysis',
    })[type];

/** The kind of a saved chart, from the query types Amplitude ran for it. */
const getSavedChartType = (
    chartId: string,
    response: z.infer<typeof savedChartResponseSchema>,
): AmplitudeSavedChartType => {
    const queryTypes = [
        ...new Set(
            (response.perQueryMetadata ?? []).map(({ queryType }) => queryType),
        ),
    ];
    const types = [
        ...new Set(queryTypes.map((type) => SAVED_CHART_QUERY_TYPES[type])),
    ];
    if (types.length !== 1 || types[0] === undefined) {
        throw refuseLiveQuery(
            'live_source.refused.unknown_value',
            `${LABEL} chart ${chartId} is ${
                queryTypes.length > 0
                    ? `a ${queryTypes.join(', ')} chart`
                    : 'a chart of an unknown type'
            }: saved chart explores read Event Segmentation, Funnel Analysis and Retention Analysis charts.`,
        );
    }
    return types[0];
};

const parseSavedChart = <T>(schema: z.ZodType<T>, data: unknown): T => {
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
        throw new UnexpectedServerError(
            `${LABEL} returned a saved chart in an unexpected shape`,
        );
    }
    return parsed.data;
};

/** Every row of a saved segmentation: per point, or the chart's totals without Date. */
const toSavedSegmentationRows = (data: unknown, byDate: boolean): Row[] => {
    const chart = parseSavedChart(savedSegmentationSchema, data);
    return chart.series.flatMap((values, index) => {
        const base = {
            series_index: index + 1,
            series_label: toGroupLabel(chart.seriesLabels?.[index]),
        };
        if (!byDate) {
            return [
                {
                    ...base,
                    value: chart.seriesCollapsed?.[index]?.[0] ?? null,
                },
            ];
        }
        return values.map((value, x) => {
            const label = chart.xValues[x] ?? '';
            const date = ISO_DATE.test(label) ? label : null;
            if (date === null) {
                throw refuseLiveQuery(
                    'live_source.refused.unknown_value',
                    `${LABEL} returned "${label.slice(0, 40)}" as a period: saved segmentation reads charts by day, week or month, not by hour or in real time.`,
                );
            }
            return { ...base, date, value };
        });
    });
};

const toSavedFunnelRows = (data: unknown): Row[] =>
    parseSavedChart(funnelResponseSchema.shape.data, data).flatMap((funnel) => {
        const segment = funnel.meta?.segmentIndex;
        return toFunnelRows(
            funnel.events ??
                funnel.cumulativeRaw.map((_, index) => `Step ${index + 1}`),
            funnel,
            {
                segment_index: typeof segment === 'number' ? segment + 1 : 1,
                group_value:
                    toGroupLabel(funnel.groupValue) ||
                    toGroupLabel(funnel.meta?.byProp) ||
                    null,
            },
        );
    });

const toSavedRetentionRows = (data: unknown, byCohort: boolean): Row[] =>
    parseSavedChart(savedRetentionSchema, data).series.flatMap(
        (series, index) => {
            const base = { segment_index: index + 1 };
            if (!byCohort) return toRetentionRows(series.combined ?? [], base);
            return Object.entries(series.values ?? {})
                .map(([label, entries]) => {
                    const at = series.dates?.indexOf(label) ?? -1;
                    const datetime =
                        at >= 0 ? series.datetimes?.[at] : undefined;
                    return {
                        date: (datetime && toIsoDate(datetime)) || null,
                        entries,
                    };
                })
                .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
                .flatMap(({ date, entries }) =>
                    toRetentionRows(entries, { ...base, date }),
                );
        },
    );

/** The saved chart columns that aren't numbers. */
const SAVED_CHART_COLUMN_TYPES: Record<string, DimensionType> = {
    date: DimensionType.DATE,
    series_label: DimensionType.STRING,
    group_value: DimensionType.STRING,
    step_event: DimensionType.STRING,
};

const SAVED_CHART_LABELS: Record<string, string> = {
    date: 'Date',
    series_index: 'Series',
    series_label: 'Series label',
    segment_index: 'Segment',
    group_value: 'Group value',
    step_number: 'Step number',
    step_event: 'Step event',
    period: 'Periods after start',
};

/**
 * A saved chart's rows at the chart's own grain, keeping the selected
 * columns. A grouping left out must hold one value, or rows would repeat.
 */
const runSavedChart = async (
    request: Extract<AmplitudeRequest, { endpoint: 'saved_chart' }>,
    runtime: LiveRuntime,
) => {
    const response = await runtime.fetch(
        {
            method: 'GET',
            path: toAmplitudeSavedChartPath(request.chartId),
            body: undefined,
        },
        savedChartResponseSchema,
    );
    const type = getSavedChartType(request.chartId, response);
    if (type !== request.chartType) {
        throw refuseLiveQuery(
            'live_source.refused.unknown_value',
            `${LABEL} chart ${request.chartId} is saved as ${toChartName(type)}: read it from Saved ${type}, not Saved ${request.chartType}.`,
        );
    }
    const selected = new Set(request.dimensions);
    const all = (() => {
        switch (type) {
            case 'segmentation':
                return toSavedSegmentationRows(
                    response.data,
                    selected.has('date'),
                );
            case 'funnel':
                return toSavedFunnelRows(response.data);
            default:
                return toSavedRetentionRows(
                    response.data,
                    selected.has('date'),
                );
        }
    })();
    const { dimensions } = AMPLITUDE_SAVED_CHART_COLUMNS[type];
    const keys = new Set(
        all.map((row) =>
            JSON.stringify(request.dimensions.map((name) => row[name])),
        ),
    );
    if (keys.size < all.length) {
        const missing = dimensions.filter(
            (name) =>
                !selected.has(name) &&
                name !== 'date' &&
                new Set(all.map((row) => JSON.stringify(row[name]))).size > 1,
        );
        throw refuseLiveQuery(
            'live_source.refused.field_combination',
            `${LABEL} chart ${request.chartId} has several values of ${missing
                .map((name) => SAVED_CHART_LABELS[name])
                .join(', ')}: add ${
                missing.length > 1 ? 'them' : 'it'
            } to the dimensions, or rows would repeat.`,
        );
    }
    const columns = [...request.dimensions, ...request.metrics];
    return {
        columns: columns.map((name) => ({
            name,
            type: SAVED_CHART_COLUMN_TYPES[name] ?? DimensionType.NUMBER,
        })),
        rows: all.map((row) =>
            Object.fromEntries(
                columns.map((name) => [name, row[name] ?? null]),
            ),
        ),
    };
};

const runRequest = (
    request: AmplitudeRequest,
    runtime: LiveRuntime,
): Promise<{ columns: LiveColumn[]; rows: Row[]; truncated?: boolean }> => {
    switch (request.endpoint) {
        case 'segmentation':
            return runSegmentation(request, runtime);
        case 'users':
            return runUsers(request, runtime);
        case 'funnel':
            return runFunnel(request, runtime);
        case 'retention':
            return runRetention(request, runtime);
        case 'sessions':
            return runSessions(request, runtime);
        case 'event_names':
            return runEventNames(request, runtime);
        case 'saved_chart':
            return runSavedChart(request, runtime);
        default:
            throw new Error(`Unknown ${LABEL} endpoint`);
    }
};

/** The event names a report asks Amplitude for, built-in ones (`_all`) left out. */
const getRequestedEvents = (request: AmplitudeRequest): string[] => {
    switch (request.endpoint) {
        case 'segmentation':
            return request.events;
        case 'funnel':
            return request.steps;
        case 'retention':
            return [request.startEvent, request.returnEvent];
        default:
            return [];
    }
};

/**
 * Amplitude answers a name the project doesn't track with `Invalid <name>`.
 * That's the query's to fix, so it's a refusal saying where the names are,
 * not an Amplitude error we report.
 */
const toUnknownNameRefusal = (request: AmplitudeRequest, error: unknown) => {
    if (!(error instanceof WarehouseQueryError)) return null;
    if (
        request.endpoint === 'saved_chart' &&
        error.message.endsWith(': Chart not found.')
    ) {
        return refuseLiveQuery(
            'live_source.refused.unknown_value',
            `${LABEL} has no chart ${request.chartId} in this project. Copy the ID from the end of the chart's URL in ${LABEL}, from a chart saved in this source's project.`,
        );
    }
    const isInvalid = (name: string) =>
        error.message.endsWith(`: Invalid ${name}.`);
    const event = getRequestedEvents(request)
        .filter((name) => !name.startsWith('_'))
        .find(isInvalid);
    if (event !== undefined) {
        return refuseLiveQuery(
            'live_source.refused.unknown_value',
            `${LABEL} has no event named "${event}" in this project. Event names are case-sensitive raw names, not display names: copy them from Data > Events in ${LABEL} rather than trying other spellings.`,
        );
    }
    const groupBy = 'groupBy' in request ? request.groupBy : null;
    if (groupBy && isInvalid(`user property ${groupBy}`)) {
        return refuseLiveQuery(
            'live_source.refused.unknown_value',
            `${LABEL} has no user property "${groupBy}" in this project. Property names are case-sensitive raw names: copy them from Data > Properties in ${LABEL}.`,
        );
    }
    const eventProperty = /Invalid event property '(.+)'/.exec(
        error.message,
    )?.[1];
    if (eventProperty !== undefined) {
        return refuseLiveQuery(
            'live_source.refused.unknown_value',
            `${LABEL} has no event property "${eventProperty}" in this project. Property names are case-sensitive raw names: copy them from Data > Properties in ${LABEL}, or Refresh the source.`,
        );
    }
    return null;
};

/**
 * Runs one report: a call per event and metric for segmentation and active
 * users, one call otherwise. Amplitude returns every row at once, so rows
 * past the limit are dropped here.
 */
export const runAmplitudeQuery = async ({
    request,
    limit,
    runtime,
}: LiveRunArgs<
    ApiConnectorType.AMPLITUDE,
    AmplitudeRequest
>): Promise<LiveRunResult> => {
    const { columns, rows, truncated } = await runRequest(
        request,
        runtime,
    ).catch((error: unknown) => {
        throw toUnknownNameRefusal(request, error) ?? error;
    });
    const rowLimit = Math.min(limit, AMPLITUDE_MAX_QUERY_ROWS);
    return {
        columns,
        rows: rows.slice(0, rowLimit),
        hasMoreRows: rows.length > rowLimit || truncated === true,
    };
};

export { DEFAULT_CONVERSION_WINDOW_DAYS };
