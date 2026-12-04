import {
    DimensionType,
    FilterOperator,
    flattenFilterGroup,
    getItemMap,
    isDimension,
    ParameterError,
    UnitOfTime,
    type Explore,
    type FilterGroup,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import {
    getApiName,
    getCurrentPeriodDateRange,
    getLiveDateRange,
    getLiveExplore,
    getLiveExploreApiName,
    refuseLiveQuery,
    toAbsoluteDateRange,
    type LiveCompiledRequest,
} from '../../sdk';
import { SUPABASE_SET_FILTERS } from './catalog';
import { type SupabaseFilter, type SupabaseRequest } from './run';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A filter value as the column's type takes it; dates and times in UTC. */
const toValue = (value: unknown, type: DimensionType): string => {
    const text = value instanceof Date ? value.toISOString() : String(value);
    if (type === DimensionType.DATE) {
        if (ISO_DATE.test(text.slice(0, 10))) return text.slice(0, 10);
        const date = new Date(text);
        if (Number.isNaN(date.getTime())) {
            throw new ParameterError(`"${text}" isn't a date.`);
        }
        return date.toISOString().slice(0, 10);
    }
    if (type === DimensionType.TIMESTAMP) {
        const date = new Date(ISO_DATE.test(text) ? `${text}T00:00:00Z` : text);
        if (Number.isNaN(date.getTime())) {
            throw new ParameterError(`"${text}" isn't a date and time.`);
        }
        return date.toISOString();
    }
    return text;
};

/** "Contains" and friends as an ilike pattern, * being its wildcard. */
const toPattern = (operator: FilterOperator, value: string) => {
    switch (operator) {
        case FilterOperator.STARTS_WITH:
            return `${value}*`;
        case FilterOperator.ENDS_WITH:
            return `*${value}`;
        default:
            return `*${value}*`;
    }
};

const RANGE_OPERATORS: Partial<
    Record<FilterOperator, SupabaseFilter['operator']>
> = {
    [FilterOperator.GREATER_THAN]: 'gt',
    [FilterOperator.GREATER_THAN_OR_EQUAL]: 'gte',
    [FilterOperator.LESS_THAN]: 'lt',
    [FilterOperator.LESS_THAN_OR_EQUAL]: 'lte',
};

const SUB_DAY_UNITS = [
    UnitOfTime.milliseconds,
    UnitOfTime.seconds,
    UnitOfTime.minutes,
    UnitOfTime.hours,
];

const nextDay = (isoDate: string) =>
    new Date(Date.parse(`${isoDate}T00:00:00Z`) + 86_400_000)
        .toISOString()
        .slice(0, 10);

/**
 * "In the last" and "in the current" as whole UTC days, from the first day
 * up to the start of the day after the last: a gte and lt pair.
 */
const toRelativeDateFilters = (
    column: string,
    type: DimensionType,
    rule: FilterRule,
    today: string,
): SupabaseFilter[] => {
    const settings: { unitOfTime?: UnitOfTime } = rule.settings ?? {};
    const unit = settings.unitOfTime ?? UnitOfTime.days;
    if (SUB_DAY_UNITS.includes(unit)) {
        throw refuseLiveQuery(
            'live_source.refused.date_grain',
            `Supabase filters "${rule.operator === FilterOperator.IN_THE_CURRENT ? 'in the current' : 'in the last'}" by whole days, not ${unit}. Use days or longer, or "between" with dates and times.`,
        );
    }
    const { startDate, endDate } =
        rule.operator === FilterOperator.IN_THE_CURRENT
            ? getCurrentPeriodDateRange(rule, today)
            : toAbsoluteDateRange(
                  getLiveDateRange({ rule, defaultDays: 30, today }),
                  today,
              );
    return [
        { column, operator: 'gte', value: toValue(startDate, type) },
        { column, operator: 'lt', value: toValue(nextDay(endDate), type) },
    ];
};

/** One rule as Data API filters. Expects a query that passed the shared check. */
const toFilters = (
    column: string,
    type: DimensionType,
    rule: FilterRule,
    today: string,
): SupabaseFilter[] => {
    if (
        rule.operator === FilterOperator.IN_THE_PAST ||
        rule.operator === FilterOperator.IN_THE_CURRENT
    ) {
        return toRelativeDateFilters(column, type, rule, today);
    }
    const values = (rule.values ?? []).map((value) => toValue(value, type));
    const one = (operator: SupabaseFilter['operator']): SupabaseFilter[] =>
        values.length === 1
            ? [{ column, operator, value: values[0] }]
            : [
                  {
                      column,
                      operator: operator === 'eq' ? 'in' : 'not_in',
                      value: values,
                  },
              ];
    switch (rule.operator) {
        case FilterOperator.NULL:
            return [{ column, operator: 'is_null' }];
        case FilterOperator.NOT_NULL:
            return [{ column, operator: 'not_null' }];
        case FilterOperator.EQUALS:
            return one('eq');
        case FilterOperator.NOT_EQUALS:
            return one('neq');
        case FilterOperator.INCLUDE:
        case FilterOperator.STARTS_WITH:
        case FilterOperator.ENDS_WITH:
        case FilterOperator.NOT_INCLUDE: {
            const patterns = values.map((value) =>
                toPattern(rule.operator, value),
            );
            return [
                {
                    column,
                    operator:
                        rule.operator === FilterOperator.NOT_INCLUDE
                            ? 'not_ilike'
                            : 'ilike',
                    value: patterns.length === 1 ? patterns[0] : patterns,
                },
            ];
        }
        case FilterOperator.IN_BETWEEN: {
            const [start, end] = values;
            return [
                { column, operator: 'gte', value: start },
                { column, operator: 'lte', value: end },
            ];
        }
        default: {
            const operator = RANGE_OPERATORS[rule.operator];
            if (!operator) {
                throw new ParameterError(
                    `Supabase can't filter with "${rule.operator}".`,
                );
            }
            return [{ column, operator, value: values[0] }];
        }
    }
};

// "in the current" filters by its unit alone; a saved rule may have no values
const NO_VALUE_OPERATORS = [
    FilterOperator.NULL,
    FilterOperator.NOT_NULL,
    FilterOperator.IN_THE_CURRENT,
];

/** Rules that filter: enabled, with values unless they need none. */
const getFilteringRules = (group: FilterGroup | undefined): FilterRule[] =>
    (group ? flattenFilterGroup(group) : []).filter(
        (rule) =>
            !rule.disabled &&
            (NO_VALUE_OPERATORS.includes(rule.operator) ||
                (rule.values ?? []).length > 0),
    );

/**
 * Compiles a metric query on a Supabase explore into one read of the table
 * it stands for:
 * the selected columns, every filter ANDed, and the sorts, all applied by
 * the Data API; the other selected columns break ties when a read takes
 * more than one page.
 */
export const compileSupabaseQuery = ({
    explore,
    metricQuery,
    today,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    /** Today in UTC, as YYYY-MM-DD: relative dates count back from it. */
    today: string;
}): LiveCompiledRequest => {
    const apiSource = getLiveExplore(explore);
    const itemMap = getItemMap(explore);
    const apiName = (fieldId: string) => getApiName(apiSource, fieldId);
    const typeOf = (fieldId: string) => {
        const item = itemMap[fieldId];
        return item && isDimension(item) ? item.type : DimensionType.STRING;
    };
    const filters = getFilteringRules(metricQuery.filters.dimensions).flatMap(
        (rule) =>
            toFilters(
                apiName(rule.target.fieldId),
                typeOf(rule.target.fieldId),
                rule,
                today,
            ),
    );
    if (metricQuery.dimensions.length === 0) {
        throw new ParameterError('Pick at least one column of the table.');
    }
    const table = getLiveExploreApiName(explore);
    if (table === null) {
        throw new ParameterError('This explore reads no Supabase table.');
    }
    // Columns Postgres can't order (JSON, arrays, geometry, XML) only take set filters
    const isOrderable = (fieldId: string) =>
        (apiSource.fields[fieldId]?.filterOperators ?? []).some(
            (operator) => !SUPABASE_SET_FILTERS.includes(operator),
        );
    const sorted = new Set(metricQuery.sorts.map(({ fieldId }) => fieldId));
    const tieBreakers = metricQuery.dimensions
        .filter((fieldId) => !sorted.has(fieldId) && isOrderable(fieldId))
        .map(apiName);
    const request: SupabaseRequest = {
        table,
        select: metricQuery.dimensions.map(apiName),
        ...(filters.length > 0 ? { filters } : {}),
        ...(metricQuery.sorts.length > 0
            ? {
                  order: metricQuery.sorts.map(({ fieldId, descending }) => ({
                      column: apiName(fieldId),
                      ascending: !descending,
                  })),
              }
            : {}),
        ...(tieBreakers.length > 0 ? { tieBreakers } : {}),
    };
    return { query: JSON.stringify(request), localSorts: [] };
};
