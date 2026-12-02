import {
    FilterOperator,
    ParameterError,
    type Explore,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import {
    getActiveFilterRules,
    getApiName,
    getLiveDateRange,
    getLiveDefinitionName,
    getLiveExplore,
    splitDateRangeFilter,
    toAbsoluteDateRange,
    type LiveCompiledRequest,
} from '../../sdk';
import {
    EXPERIMENT_STATUSES,
    GATE_TYPE_REASONS,
    GATE_TYPES,
    type StatsigRequest,
} from './run';

type StatsigKind = StatsigRequest['kind'];

const KINDS: readonly StatsigKind[] = [
    'experiments',
    'experiment_results',
    'experiment_exposures',
    'gates',
    'metric_values',
    'experiment_dimension_results',
    'gate_rule_results',
    'recent_events',
];

const toKind = (explore: Explore): StatsigKind => {
    const name = getLiveDefinitionName(explore);
    const kind = KINDS.find((item) => item === name);
    if (!kind) {
        throw new ParameterError(`"${explore.name}" isn't a Statsig explore.`);
    }
    return kind;
};

const getYesterday = (today: string) => {
    const day = new Date(`${today}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() - 1);
    return day.toISOString().slice(0, 10);
};

type CompileArgs = {
    explore: Explore;
    metricQuery: MetricQuery;
    today: string;
};

/** The filters of a query by the API name of the field each is on. */
const readFilters = (
    explore: Explore,
    rules: FilterRule[],
): Map<string, FilterRule> => {
    const apiSource = getLiveExplore(explore);
    const byField = new Map<string, FilterRule>();
    rules.forEach((rule) => {
        const field = getApiName(apiSource, rule.target.fieldId);
        if (rule.operator !== FilterOperator.EQUALS) {
            throw new ParameterError(
                `"${rule.target.fieldId}" can't use "${rule.operator}" on Statsig.`,
            );
        }
        if (byField.has(field)) {
            throw new ParameterError(
                `Filter "${rule.target.fieldId}" one time; Statsig takes one filter on it.`,
            );
        }
        byField.set(field, rule);
    });
    return byField;
};

const toValues = (rule: FilterRule | undefined) =>
    (rule?.values ?? []).map((value) => String(value).trim());

/** The one value a Statsig filter takes. */
const toOneValue = (rule: FilterRule | undefined): string | undefined => {
    if (!rule) return undefined;
    const values = toValues(rule);
    if (values.length !== 1) {
        throw new ParameterError(
            `Filter "${rule.target.fieldId}" with one value; Statsig takes one.`,
        );
    }
    return values[0];
};

const toEnumValue = <T extends string>(
    rule: FilterRule | undefined,
    allowed: readonly T[],
): T | undefined => {
    const value = toOneValue(rule);
    if (value === undefined) return undefined;
    const match = allowed.find((item) => item === value);
    if (!match) {
        throw new ParameterError(
            `Statsig has no "${value}" for "${rule?.target.fieldId}". Use one of ${allowed.join(', ')}.`,
        );
    }
    return match;
};

/** The experiment a per-experiment explore reads; the query must name one. */
const toExperimentId = (filters: Map<string, FilterRule>) => {
    const experimentId = toOneValue(filters.get('experiment_id'));
    if (!experimentId) {
        throw new ParameterError(
            'Filter Experiment ID with one experiment: Statsig reads results and exposures one experiment at a time.',
        );
    }
    return experimentId;
};

/** A filter a per-item explore needs, with one value. */
const toRequiredValue = (
    filters: Map<string, FilterRule>,
    field: string,
    message: string,
) => {
    const value = toOneValue(filters.get(field));
    if (!value) throw new ParameterError(message);
    return value;
};

const toColumns = (explore: Explore, metricQuery: MetricQuery) => {
    const apiSource = getLiveExplore(explore);
    return [...metricQuery.dimensions, ...metricQuery.metrics].map((fieldId) =>
        getApiName(apiSource, fieldId),
    );
};

/** A date filter on the date of a day's results is one day. */
const toResultsDate = (rule: FilterRule | undefined) => {
    const value = toOneValue(rule);
    return value === undefined ? undefined : value.slice(0, 10);
};

const compileRequest = ({
    explore,
    metricQuery,
    today,
}: CompileArgs): StatsigRequest => {
    const kind = toKind(explore);
    const columns = toColumns(explore, metricQuery);
    if (kind === 'metric_values' || kind === 'recent_events') {
        const { dateRange } = getLiveExplore(explore);
        if (!dateRange) {
            throw new ParameterError(`"${explore.name}" has no date range.`);
        }
        const { dateRule, otherFilters } = splitDateRangeFilter(
            metricQuery.filters.dimensions,
            dateRange.fieldId,
        );
        const filters = readFilters(
            explore,
            getActiveFilterRules(otherFilters),
        );
        const { startDate, endDate } =
            kind === 'recent_events' && !dateRule
                ? // Recent events default to today and yesterday: today's
                  // events are the ones a query most often wants
                  { startDate: getYesterday(today), endDate: today }
                : toAbsoluteDateRange(
                      getLiveDateRange({
                          rule: dateRule,
                          defaultDays: dateRange.defaultDays,
                          today,
                      }),
                      today,
                  );
        if (kind === 'recent_events') {
            const eventName = toOneValue(filters.get('event_name'));
            return {
                kind,
                columns,
                start: startDate,
                end: endDate,
                ...(eventName ? { eventName } : {}),
            } as StatsigRequest;
        }
        const metricName = toOneValue(filters.get('metric_name'));
        const metricType = toOneValue(filters.get('metric_type'));
        return {
            kind,
            columns,
            start: startDate,
            end: endDate,
            ...(metricName ? { metricName } : {}),
            ...(metricType ? { metricType } : {}),
        } as StatsigRequest;
    }
    const filters = readFilters(
        explore,
        getActiveFilterRules(metricQuery.filters.dimensions),
    );
    switch (kind) {
        case 'experiments': {
            const ids = toValues(filters.get('id'));
            const status = toEnumValue(
                filters.get('status'),
                EXPERIMENT_STATUSES,
            );
            return {
                kind,
                columns,
                ...(ids.length > 0 ? { ids } : {}),
                ...(status ? { status } : {}),
            } as StatsigRequest;
        }
        case 'experiment_results': {
            const date = toResultsDate(filters.get('results_date'));
            return {
                kind,
                columns,
                experimentId: toExperimentId(filters),
                ...(date ? { date } : {}),
            } as StatsigRequest;
        }
        case 'experiment_exposures':
            return {
                kind,
                columns,
                experimentId: toExperimentId(filters),
            } as StatsigRequest;
        case 'gates': {
            const type = toEnumValue(filters.get('type'), GATE_TYPES);
            const typeReason = toEnumValue(
                filters.get('type_reason'),
                GATE_TYPE_REASONS,
            );
            return {
                kind,
                columns,
                ...(type ? { type } : {}),
                ...(typeReason ? { typeReason } : {}),
            } as StatsigRequest;
        }
        case 'experiment_dimension_results': {
            const date = toResultsDate(filters.get('results_date'));
            return {
                kind,
                columns,
                experimentId: toExperimentId(filters),
                metricId: toRequiredValue(
                    filters,
                    'metric_id',
                    'Filter Metric ID with one metric, its name and type like dau::user: Statsig breaks down one metric at a time. Experiment results lists the metric IDs.',
                ),
                testGroupId: toRequiredValue(
                    filters,
                    'test_group_id',
                    'Filter Test group ID with one test group: Statsig breaks down one test group against control at a time. Experiment results lists the test group IDs.',
                ),
                ...(date ? { date } : {}),
            } as StatsigRequest;
        }
        case 'gate_rule_results': {
            const ruleId = toOneValue(filters.get('rule_id'));
            return {
                kind,
                columns,
                gateId: toRequiredValue(
                    filters,
                    'gate_id',
                    'Filter Gate ID with one gate: Statsig reads rule results one gate at a time.',
                ),
                ...(ruleId ? { ruleId } : {}),
            } as StatsigRequest;
        }
        default:
            throw new ParameterError(
                `"${explore.name}" isn't a Statsig explore.`,
            );
    }
};

/**
 * Compiles a metric query on a Statsig explore into one request. Statsig
 * sorts nothing a query asks for, so every sort is applied to the rows
 * read. `today` is in UTC, the time zone Statsig reports in.
 */
export const compileStatsigQuery = (
    args: CompileArgs,
): LiveCompiledRequest => ({
    query: JSON.stringify(compileRequest(args)),
    localSorts: args.metricQuery.sorts,
});
