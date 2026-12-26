import {
    FilterOperator,
    ParameterError,
    type Explore,
    type FieldId,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import {
    getActiveFilterRules,
    getApiName,
    getLiveDefinitionName,
    getLiveExplore,
    resolveAbsoluteDateRange,
    toFieldCombinationIssue,
    toLiveQueryError,
    type LiveCompiledRequest,
} from '../../sdk';
import {
    AMPLITUDE_CHART_ID,
    AMPLITUDE_INTERVALS,
    AMPLITUDE_MAX_HOURLY_DAYS,
    isAmplitudeUserProperty,
    toAmplitudeEventProperty,
} from './api';
import {
    AMPLITUDE_CALLS_PER_QUERY,
    AMPLITUDE_EVENT_COLUMNS,
    AMPLITUDE_MAX_EVENTS,
    AMPLITUDE_MAX_FUNNEL_STEPS,
    AMPLITUDE_SEGMENTATION_METRICS,
    AMPLITUDE_SESSION_METRICS,
    AMPLITUDE_USER_METRICS,
    DEFAULT_CONVERSION_WINDOW_DAYS,
    type AmplitudeEventColumn,
    type AmplitudeRequest,
    type AmplitudeSavedChartType,
} from './run';

const refuse = (fieldId: FieldId | null, message: string) =>
    toLiveQueryError([toFieldCombinationIssue(fieldId, message)]);

const INTERVALS = AMPLITUDE_INTERVALS;
type Interval = (typeof INTERVALS)[keyof typeof INTERVALS];
const HOURLY = INTERVALS.hour;

const toApiKey = <T extends Record<string, string>>(
    columns: T,
    apiName: string,
): keyof T | undefined =>
    (Object.keys(columns) as (keyof T)[]).find(
        (key) => columns[key] === apiName,
    );

type Segment = { prop: string; op: 'is' | 'is not'; values: string[] };

/**
 * Splits a query's selected fields and filters into what one Amplitude
 * report takes, refusing what it can't express.
 */
const readQuery = (
    explore: Explore,
    metricQuery: MetricQuery,
    today: string,
) => {
    const apiSource = getLiveExplore(explore);
    const apiName = (fieldId: FieldId) => getApiName(apiSource, fieldId);
    const { startDate, endDate, otherFilters } = resolveAbsoluteDateRange({
        dateRange: apiSource.dateRange ?? undefined,
        filters: metricQuery.filters.dimensions,
        today,
    });
    const rules = getActiveFilterRules(otherFilters);
    const segments: Segment[] = [];
    const eventPropertyFilters: Segment[] = [];
    const eventFilters = new Map<
        string,
        { rule: FilterRule; values: string[] }
    >();
    rules.forEach((rule) => {
        const name = apiName(rule.target.fieldId);
        const values = (rule.values ?? []).map(String);
        const op =
            rule.operator === FilterOperator.NOT_EQUALS ? 'is not' : 'is';
        if (isAmplitudeUserProperty(name)) {
            segments.push({ prop: name, op, values });
            return;
        }
        const eventProperty = toAmplitudeEventProperty(name);
        if (eventProperty !== null) {
            eventPropertyFilters.push({ prop: eventProperty, op, values });
            return;
        }
        if (eventFilters.has(name)) {
            throw refuse(
                rule.target.fieldId,
                `Filter "${rule.target.fieldId}" once: Amplitude reads one list of values for it.`,
            );
        }
        eventFilters.set(name, { rule, values });
    });

    const dimensions = metricQuery.dimensions.map((fieldId) => ({
        fieldId,
        name: apiName(fieldId),
    }));
    const dateGrains = dimensions.filter(({ name }) =>
        Object.hasOwn(INTERVALS, name),
    );
    if (dateGrains.length > 1) {
        throw refuse(
            dateGrains[1].fieldId,
            `"${dateGrains[0].fieldId}" can't be combined with "${dateGrains[1].fieldId}": Amplitude reports one date grain per query.`,
        );
    }
    const properties = dimensions.filter(
        ({ name }) =>
            isAmplitudeUserProperty(name) ||
            toAmplitudeEventProperty(name) !== null,
    );
    if (properties.length > 1) {
        throw refuse(
            properties[1].fieldId,
            `"${properties[0].fieldId}" can't be combined with "${properties[1].fieldId}": a query groups by one user or event property at a time.`,
        );
    }
    const property = properties[0]?.name ?? null;
    const metrics = metricQuery.metrics.map(apiName);
    if (metrics.length === 0) {
        throw new ParameterError('Pick at least one Amplitude metric.');
    }
    const grain = dateGrains[0];
    return {
        start: startDate,
        end: endDate,
        segments,
        eventFilters,
        dimensions,
        metrics,
        interval: grain
            ? (INTERVALS[grain.name as keyof typeof INTERVALS] as Interval)
            : null,
        groupBy:
            property !== null && isAmplitudeUserProperty(property)
                ? property
                : null,
        eventPropertyFilters,
        eventGroupBy:
            property === null ? null : toAmplitudeEventProperty(property),
    };
};

type ReadQuery = ReturnType<typeof readQuery>;

const rangeOf = ({ start, end, segments }: ReadQuery) => ({
    start,
    end,
    ...(segments.length > 0 ? { segments } : {}),
});

/** Days from start to end, both included. */
const countDays = (start: string, end: string) =>
    Math.round(
        (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) /
            86_400_000,
    ) + 1;

/** Refuses a range longer than Amplitude reads by hour. */
const assertHourlyRange = (query: ReadQuery) => {
    if (query.interval !== HOURLY) return;
    const hour = query.dimensions.find(({ name }) => name === 'hour');
    const days = countDays(query.start, query.end);
    if (days > AMPLITUDE_MAX_HOURLY_DAYS) {
        throw refuse(
            hour?.fieldId ?? null,
            `Amplitude reads at most ${AMPLITUDE_MAX_HOURLY_DAYS} days by hour, and the Date filter covers ${days}: filter Date to ${AMPLITUDE_MAX_HOURLY_DAYS} days or fewer, or use Date instead of Date hour.`,
        );
    }
};

/** Refuses selected fields the report can't group by. */
const assertDimensions = (
    query: ReadQuery,
    allowed: (name: string) => boolean,
    reason: string,
) => {
    const other = query.dimensions.find(({ name }) => !allowed(name));
    if (other) {
        throw refuse(other.fieldId, `"${other.fieldId}" ${reason}`);
    }
};

const toSegmentation = (query: ReadQuery): AmplitudeRequest => {
    assertDimensions(
        query,
        (name) =>
            name === 'event_type' ||
            Object.hasOwn(INTERVALS, name) ||
            isAmplitudeUserProperty(name) ||
            toAmplitudeEventProperty(name) !== null,
        "can't be grouped by in Amplitude event segmentation.",
    );
    assertHourlyRange(query);
    const events = query.eventFilters.get('event_type')?.values ?? ['_all'];
    if (events.length > AMPLITUDE_MAX_EVENTS) {
        throw refuse(
            null,
            `Filter Event to at most ${AMPLITUDE_MAX_EVENTS} events: Amplitude reads one at a time.`,
        );
    }
    const hasEventDimension = query.dimensions.some(
        ({ name }) => name === 'event_type',
    );
    if (events.length > 1 && !hasEventDimension) {
        throw refuse(
            null,
            "Add Event to the dimensions to compare several events: Amplitude counts unique users per event, and they can't be added together.",
        );
    }
    if (events.length * query.metrics.length > AMPLITUDE_CALLS_PER_QUERY) {
        throw refuse(
            null,
            `Amplitude reads one event and metric per call: pick fewer events or metrics, at most ${AMPLITUDE_CALLS_PER_QUERY} pairs.`,
        );
    }
    return {
        endpoint: 'segmentation',
        ...rangeOf(query),
        interval: query.interval,
        events,
        metrics: query.metrics.map((metric) => {
            const key = toApiKey(AMPLITUDE_SEGMENTATION_METRICS, metric);
            if (!key) throw new ParameterError(`Unknown metric "${metric}"`);
            return key;
        }),
        groupBy: query.groupBy,
        ...(query.eventPropertyFilters.length > 0
            ? { eventFilters: query.eventPropertyFilters }
            : {}),
        ...(query.eventGroupBy ? { eventGroupBy: query.eventGroupBy } : {}),
    };
};

/** Refuses event properties outside event segmentation and funnels, which alone read them. */
const assertNoEventProperties = (query: ReadQuery) => {
    if (query.eventPropertyFilters.length > 0 || query.eventGroupBy) {
        throw refuse(
            null,
            'Event properties filter and group Amplitude Events and Funnel only.',
        );
    }
};

const toUsers = (query: ReadQuery): AmplitudeRequest => {
    if (query.interval === null || query.interval === HOURLY) {
        throw refuse(
            null,
            'Add Date, Date week or Date month: Amplitude counts active users per day, week or month.',
        );
    }
    return {
        endpoint: 'users',
        ...rangeOf(query),
        interval: query.interval,
        metrics: query.metrics.map((metric) => {
            const key = toApiKey(AMPLITUDE_USER_METRICS, metric);
            if (!key) throw new ParameterError(`Unknown metric "${metric}"`);
            return key;
        }),
        groupBy: query.groupBy,
    };
};

/**
 * The step event property fields apply to: the Event property step filter,
 * or step 1 without one.
 */
const toPropertyStep = (query: ReadQuery, steps: string[]): number => {
    const filter = query.eventFilters.get('property_step');
    if (!filter) return 1;
    const step = Number(filter.values[0]);
    if (
        filter.values.length !== 1 ||
        !Number.isInteger(step) ||
        step < 1 ||
        step > steps.length
    ) {
        throw refuse(
            filter.rule.target.fieldId,
            `Set Event property step to one step of the funnel, from 1 to ${steps.length}.`,
        );
    }
    return step;
};

const toFunnel = (query: ReadQuery): AmplitudeRequest => {
    assertDimensions(
        query,
        (name) =>
            name === 'step_number' ||
            name === 'step_event' ||
            isAmplitudeUserProperty(name) ||
            toAmplitudeEventProperty(name) !== null,
        'only filters a funnel: Amplitude computes it over the whole date range.',
    );
    const steps = query.eventFilters.get('step_event')?.values ?? [];
    if (steps.length < 2 || steps.length > AMPLITUDE_MAX_FUNNEL_STEPS) {
        throw refuse(
            null,
            `Filter Step event to the funnel steps in order, from 2 to ${AMPLITUDE_MAX_FUNNEL_STEPS} events.`,
        );
    }
    const window = query.eventFilters.get('conversion_window_days');
    const conversionWindowDays = window
        ? Number(window.values[0])
        : DEFAULT_CONVERSION_WINDOW_DAYS;
    if (
        !Number.isInteger(conversionWindowDays) ||
        conversionWindowDays < 1 ||
        conversionWindowDays > 366 ||
        (window?.values.length ?? 1) > 1
    ) {
        throw refuse(
            window?.rule.target.fieldId ?? null,
            'Set the conversion window to one whole number of days, from 1 to 366.',
        );
    }
    const usesEventProperties =
        query.eventPropertyFilters.length > 0 || query.eventGroupBy !== null;
    if (!usesEventProperties && query.eventFilters.has('property_step')) {
        throw refuse(
            query.eventFilters.get('property_step')!.rule.target.fieldId,
            'Event property step only says which step the event property filters and dimension apply to: add an event property filter or dimension, or remove it.',
        );
    }
    const step = usesEventProperties ? toPropertyStep(query, steps) : null;
    return {
        endpoint: 'funnel',
        ...rangeOf(query),
        steps,
        conversionWindowDays,
        groupBy: query.groupBy,
        ...(step !== null && query.eventPropertyFilters.length > 0
            ? {
                  stepFilters: query.eventPropertyFilters.map((filter) => ({
                      step,
                      ...filter,
                  })),
              }
            : {}),
        ...(step !== null && query.eventGroupBy
            ? { stepGroupBy: { step, prop: query.eventGroupBy } }
            : {}),
    };
};

const RETENTION_UNITS = {
    days_after: 1,
    weeks_after: 7,
    months_after: 30,
} as const;
type RetentionUnit = (typeof RETENTION_UNITS)[keyof typeof RETENTION_UNITS];

const toRetention = (
    query: ReadQuery,
    explore: Explore,
    metricQuery: MetricQuery,
): AmplitudeRequest => {
    assertDimensions(
        query,
        (name) => name === 'period' || Object.hasOwn(INTERVALS, name),
        'only filters retention.',
    );
    const periodIds = metricQuery.dimensions.filter(
        (fieldId) =>
            query.dimensions.find((d) => d.fieldId === fieldId)?.name ===
            'period',
    );
    const unitOf = (fieldId: FieldId) =>
        Object.entries(RETENTION_UNITS).find(([name]) =>
            fieldId.endsWith(`_${name}`),
        )?.[1];
    if (periodIds.length !== 1 || !unitOf(periodIds[0])) {
        throw refuse(
            periodIds[1] ?? null,
            'Add one of Days, Weeks or Months after start: it sets the retention grain.',
        );
    }
    const interval = unitOf(periodIds[0]) as RetentionUnit;
    if (query.interval !== null && query.interval !== interval) {
        throw refuse(
            periodIds[0],
            'Match the cohort grain to the retention period: Amplitude uses one grain for both.',
        );
    }
    const single = (name: string, fallback: string) => {
        const filter = query.eventFilters.get(name);
        if (filter && filter.values.length !== 1) {
            throw refuse(
                filter.rule.target.fieldId,
                `Filter "${filter.rule.target.fieldId}" to one event.`,
            );
        }
        return filter?.values[0] ?? fallback;
    };
    return {
        endpoint: 'retention',
        ...rangeOf(query),
        interval,
        startEvent: single('start_event', '_new'),
        returnEvent: single('return_event', '_active'),
        byCohort: query.interval !== null,
    };
};

const toSessions = (query: ReadQuery): AmplitudeRequest => {
    if (query.segments.length > 0) {
        throw refuse(
            null,
            "Amplitude's session reports can't be filtered by user property.",
        );
    }
    if (query.interval !== 1) {
        throw refuse(null, 'Add Date: Amplitude reports sessions per day.');
    }
    return {
        endpoint: 'sessions',
        start: query.start,
        end: query.end,
        metrics: query.metrics.map((metric) => {
            const key = toApiKey(AMPLITUDE_SESSION_METRICS, metric);
            if (!key) throw new ParameterError(`Unknown metric "${metric}"`);
            return key;
        }),
    };
};

const SAVED_CHART_TYPES = {
    saved_segmentation: 'segmentation',
    saved_funnel: 'funnel',
    saved_retention: 'retention',
} as const;

/**
 * A saved chart query: the chart its Chart ID filter names, and the
 * columns to read. Amplitude computes the chart as saved, so only the
 * chart id filters it.
 */
const toSavedChart = (
    explore: Explore,
    metricQuery: MetricQuery,
    chartType: AmplitudeSavedChartType,
): AmplitudeRequest => {
    const apiSource = getLiveExplore(explore);
    const apiName = (fieldId: FieldId) => getApiName(apiSource, fieldId);
    const rules = getActiveFilterRules(metricQuery.filters.dimensions);
    const chartRules = rules.filter(
        (rule) => apiName(rule.target.fieldId) === 'chart_id',
    );
    const chartIds = chartRules.flatMap((rule) =>
        (rule.values ?? []).map(String),
    );
    if (
        chartRules.length !== 1 ||
        chartIds.length !== 1 ||
        !AMPLITUDE_CHART_ID.test(chartIds[0])
    ) {
        throw refuse(
            chartRules[0]?.target.fieldId ?? null,
            "Filter Chart ID (equals) to one saved chart: the last part of the chart's URL in Amplitude, such as yw8qnhzr.",
        );
    }
    const other = rules.find((rule) => !chartRules.includes(rule));
    if (other) {
        throw refuse(
            other.target.fieldId,
            `"${other.target.fieldId}" can't filter a saved chart: Amplitude computes it as saved. Change the chart in Amplitude instead.`,
        );
    }
    const dimensions = metricQuery.dimensions.map((fieldId) => ({
        fieldId,
        name: apiName(fieldId),
    }));
    const chartIdDimension = dimensions.find(({ name }) => name === 'chart_id');
    if (chartIdDimension) {
        throw refuse(
            chartIdDimension.fieldId,
            `"${chartIdDimension.fieldId}" only filters a saved chart.`,
        );
    }
    if (metricQuery.metrics.length === 0) {
        throw new ParameterError('Pick at least one Amplitude metric.');
    }
    return {
        endpoint: 'saved_chart',
        chartId: chartIds[0],
        chartType,
        dimensions: dimensions.map(({ name }) => name),
        metrics: metricQuery.metrics.map(apiName),
    };
};

const isEventColumn = (name: string): name is AmplitudeEventColumn =>
    (AMPLITUDE_EVENT_COLUMNS as readonly string[]).includes(name);

/**
 * The event field a metric-less query reads alone, as a filter's value
 * search does: Amplitude's reports need a metric, so its event list
 * answers instead. Null for any other query.
 */
const toEventNames = (
    explore: Explore,
    metricQuery: MetricQuery,
): AmplitudeRequest | null => {
    if (metricQuery.metrics.length > 0 || metricQuery.dimensions.length !== 1) {
        return null;
    }
    const name = getApiName(getLiveExplore(explore), metricQuery.dimensions[0]);
    return isEventColumn(name)
        ? { endpoint: 'event_names', column: name }
        : null;
};

/**
 * Compiles a metric query on an Amplitude explore into one Dashboard API
 * report. Amplitude can't sort, so every sort runs on the returned rows.
 */
export const compileAmplitudeQuery = ({
    explore,
    metricQuery,
    today,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    today: string;
}): LiveCompiledRequest => {
    const eventNames = toEventNames(explore, metricQuery);
    if (eventNames) {
        return {
            query: JSON.stringify(eventNames),
            localSorts: metricQuery.sorts,
        };
    }
    const definition = getLiveDefinitionName(explore);
    if (Object.hasOwn(SAVED_CHART_TYPES, definition)) {
        return {
            query: JSON.stringify(
                toSavedChart(
                    explore,
                    metricQuery,
                    SAVED_CHART_TYPES[
                        definition as keyof typeof SAVED_CHART_TYPES
                    ],
                ),
            ),
            localSorts: metricQuery.sorts,
        };
    }
    const query = readQuery(explore, metricQuery, today);
    const request = (() => {
        if (definition !== 'events' && definition !== 'funnel') {
            assertNoEventProperties(query);
        }
        switch (definition) {
            case 'events':
                return toSegmentation(query);
            case 'users':
                return toUsers(query);
            case 'funnel':
                return toFunnel(query);
            case 'retention':
                return toRetention(query, explore, metricQuery);
            case 'sessions':
                return toSessions(query);
            default:
                throw new ParameterError(
                    `"${explore.name}" isn't an Amplitude explore`,
                );
        }
    })();
    return {
        query: JSON.stringify(request),
        localSorts: metricQuery.sorts,
    };
};
