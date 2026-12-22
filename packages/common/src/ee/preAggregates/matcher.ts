import { parseAllReferences } from '../../compiler/exploreCompiler';
import {
    findTablesWithMetricInflation,
    getJoinedTables,
    isInflationProofMetric,
} from '../../compiler/joinInflation';
import { getReferencedDimension } from '../../compiler/referenceLookup';
import type { Explore } from '../../types/explore';
import {
    convertFieldRefToFieldId,
    isCustomBinDimension,
    isCustomSqlDimension,
    isGrainMetric,
    MetricType,
    type CustomDimension,
    type CustomSqlDimension,
    type FieldId,
} from '../../types/field';
import {
    FilterOperator,
    flattenFilterGroup,
    getCurrentPeriodBounds,
    isAndFilterGroup,
    isFilterGroup,
    UnitOfTime,
    type DateFilterSettings,
    type FilterGroup,
    type FilterGroupItem,
    type FilterRule,
    type MetricFilterRule,
} from '../../types/filter';
import type { MetricQuery } from '../../types/metricQuery';
import {
    PreAggregateMissReason,
    type PreAggregateDef,
    type PreAggregateMatchMiss,
} from '../../types/preAggregate';
import { TimeFrames } from '../../types/timeFrames';
import assertUnreachable from '../../utils/assertUnreachable';
import { getMetricsMapFromTables } from '../../utils/fields';
import {
    createFilterRuleFromModelRequiredFilterRule,
    reduceRequiredDimensionFiltersToFilterRules,
} from '../../utils/filters';
import { getItemId } from '../../utils/item';
import {
    getMetricRepresentation,
    PreAggregateMetricRepresentationKind,
} from './metricRepresentation';
import {
    getDimensionBaseName,
    getDimensionReferences,
    getMetricReferences,
} from './references';
import {
    getEffectiveDimensionTimeFrame,
    getPreAggregateGranularityRank,
    getTimeFrameDerivability,
    TimeFrameDerivability,
} from './timeFrameDerivability';

export type PreAggregateMatchResult =
    | { hit: true; preAggregateName: string; miss: null }
    | { hit: false; preAggregateName: null; miss: PreAggregateMatchMiss };

const getDimensionsByFieldId = (
    explore: Explore,
): Map<FieldId, Explore['tables'][string]['dimensions'][string]> => {
    const dimensionsByFieldId = new Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >();

    Object.values(explore.tables).forEach((table) => {
        Object.values(table.dimensions).forEach((dimension) => {
            dimensionsByFieldId.set(getItemId(dimension), dimension);
        });
    });

    return dimensionsByFieldId;
};

const dimensionFieldIdMatchesDef = (
    fieldId: FieldId,
    explore: Explore,
    defDimensions: Set<string>,
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >,
): boolean => {
    const dimension = dimensionsByFieldId.get(fieldId);
    if (!dimension) {
        return false;
    }

    return getDimensionReferences({
        dimension,
        baseTable: explore.baseTable,
    }).some((reference) => defDimensions.has(reference));
};

const filterDimensionFieldIdMatchesDef = (
    fieldId: FieldId,
    explore: Explore,
    preAggregateDef: PreAggregateDef,
    defDimensions: Set<string>,
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >,
): boolean => {
    if (
        !dimensionFieldIdMatchesDef(
            fieldId,
            explore,
            defDimensions,
            dimensionsByFieldId,
        )
    ) {
        return false;
    }

    if (!preAggregateDef.timeDimension || !preAggregateDef.granularity) {
        return true;
    }

    const dimension = dimensionsByFieldId.get(fieldId);
    if (!dimension) {
        return false;
    }

    const targetsPreAggregateTimeDimension = getDimensionReferences({
        dimension,
        baseTable: explore.baseTable,
    }).includes(preAggregateDef.timeDimension);

    return (
        !targetsPreAggregateTimeDimension ||
        getTimeFrameDerivability(
            getEffectiveDimensionTimeFrame(dimension),
            preAggregateDef.granularity,
        ) === TimeFrameDerivability.DERIVABLE
    );
};

const extractDimensionFilterFieldIds = (
    metricQuery: MetricQuery,
): FieldId[] => {
    if (!metricQuery.filters.dimensions) {
        return [];
    }

    return flattenFilterGroup(metricQuery.filters.dimensions)
        .filter((rule) => !rule.disabled)
        .map((rule) => rule.target)
        .filter(
            (target): target is { fieldId: FieldId } =>
                !!target &&
                typeof target === 'object' &&
                'fieldId' in target &&
                typeof target.fieldId === 'string',
        )
        .map((target) => target.fieldId);
};

export const getActiveCustomDimensions = (
    metricQuery: MetricQuery,
): CustomDimension[] => {
    const activeFieldIds = new Set([
        ...metricQuery.dimensions,
        ...extractDimensionFilterFieldIds(metricQuery),
    ]);

    return (metricQuery.customDimensions || []).filter((customDimension) =>
        activeFieldIds.has(getItemId(customDimension)),
    );
};

// Field ids referenced by the base model's sql_filter. ${TABLE}.col raw
// references and ${lightdash.*} attributes are not field references.
const extractSqlFilterFieldIds = (explore: Explore): FieldId[] => {
    const uncompiledSqlWhere =
        explore.tables[explore.baseTable]?.uncompiledSqlWhere;
    if (!uncompiledSqlWhere) {
        return [];
    }

    return parseAllReferences(uncompiledSqlWhere, explore.baseTable)
        .filter((ref) => ref.refName !== 'TABLE')
        .map((ref) => getItemId({ table: ref.refTable, name: ref.refName }));
};

const getPreAggregateFilterTargetReferences = (
    filter: MetricFilterRule,
    baseTable: string,
): Set<string> =>
    new Set(
        filter.target.fieldRef.includes('.')
            ? [filter.target.fieldRef]
            : [
                  filter.target.fieldRef,
                  `${baseTable}.${filter.target.fieldRef}`,
              ],
    );

const dimensionMatchesPreAggregateFilterTarget = ({
    dimension,
    preAggregateFilter,
    explore,
}: {
    dimension: Explore['tables'][string]['dimensions'][string];
    preAggregateFilter: MetricFilterRule;
    explore: Explore;
}): boolean => {
    const preAggregateReferences = getPreAggregateFilterTargetReferences(
        preAggregateFilter,
        explore.baseTable,
    );

    return getDimensionReferences({
        dimension,
        baseTable: explore.baseTable,
    }).some((reference) => preAggregateReferences.has(reference));
};

const matchesPreAggregateFilterTarget = ({
    queryFilterRule,
    preAggregateFilter,
    explore,
    dimensionsByFieldId,
}: {
    queryFilterRule: FilterRule;
    preAggregateFilter: MetricFilterRule;
    explore: Explore;
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >;
}): boolean => {
    const queryFieldId = queryFilterRule.target.fieldId;
    const queryDimension = dimensionsByFieldId.get(queryFieldId);
    if (!queryDimension) {
        return false;
    }

    return dimensionMatchesPreAggregateFilterTarget({
        dimension: queryDimension,
        preAggregateFilter,
        explore,
    });
};

const isValueSubset = (
    queryValues: unknown[] | undefined,
    preAggregateValues: unknown[] | undefined,
): boolean => {
    if (!queryValues || queryValues.length === 0) {
        return false;
    }
    if (!preAggregateValues || preAggregateValues.length === 0) {
        return false;
    }

    return queryValues.every((queryValue) =>
        preAggregateValues.some((preAggregateValue) =>
            Object.is(queryValue, preAggregateValue),
        ),
    );
};

const hasFilterValues = (values: unknown[] | undefined): values is unknown[] =>
    Array.isArray(values) && values.length > 0;

type Range = {
    lower?: { value: number; inclusive: boolean };
    upper?: { value: number; inclusive: boolean };
};

const getRangeForFilter = (
    filter: FilterRule<FilterOperator, unknown>,
    toComparableValue: (value: unknown) => number | null,
): Range | null => {
    switch (filter.operator) {
        case FilterOperator.GREATER_THAN: {
            const value = toComparableValue(filter.values?.[0]);
            return value === null
                ? null
                : { lower: { value, inclusive: false } };
        }
        case FilterOperator.GREATER_THAN_OR_EQUAL: {
            const value = toComparableValue(filter.values?.[0]);
            return value === null
                ? null
                : { lower: { value, inclusive: true } };
        }
        case FilterOperator.LESS_THAN: {
            const value = toComparableValue(filter.values?.[0]);
            return value === null
                ? null
                : { upper: { value, inclusive: false } };
        }
        case FilterOperator.LESS_THAN_OR_EQUAL: {
            const value = toComparableValue(filter.values?.[0]);
            return value === null
                ? null
                : { upper: { value, inclusive: true } };
        }
        case FilterOperator.IN_BETWEEN: {
            const lower = toComparableValue(filter.values?.[0]);
            const upper = toComparableValue(filter.values?.[1]);
            return lower === null || upper === null
                ? null
                : {
                      lower: { value: lower, inclusive: true },
                      upper: { value: upper, inclusive: true },
                  };
        }
        default:
            return null;
    }
};

const isLowerBoundNarrowerOrEqual = (
    query: Range['lower'],
    preAggregate: Range['lower'],
): boolean => {
    if (!preAggregate) {
        return true;
    }
    if (!query) {
        return false;
    }

    if (query.value > preAggregate.value) {
        return true;
    }
    if (query.value < preAggregate.value) {
        return false;
    }

    return preAggregate.inclusive || !query.inclusive;
};

const isUpperBoundNarrowerOrEqual = (
    query: Range['upper'],
    preAggregate: Range['upper'],
): boolean => {
    if (!preAggregate) {
        return true;
    }
    if (!query) {
        return false;
    }

    if (query.value < preAggregate.value) {
        return true;
    }
    if (query.value > preAggregate.value) {
        return false;
    }

    return preAggregate.inclusive || !query.inclusive;
};

const isRangeSubset = (
    queryRange: Range | null,
    preAggregateRange: Range | null,
): boolean =>
    !!queryRange &&
    !!preAggregateRange &&
    isLowerBoundNarrowerOrEqual(queryRange.lower, preAggregateRange.lower) &&
    isUpperBoundNarrowerOrEqual(queryRange.upper, preAggregateRange.upper);

const containsComparableValue = (range: Range, value: number): boolean => {
    let satisfiesLower = true;
    if (range.lower) {
        satisfiesLower = range.lower.inclusive
            ? value >= range.lower.value
            : value > range.lower.value;
    }

    let satisfiesUpper = true;
    if (range.upper) {
        satisfiesUpper = range.upper.inclusive
            ? value <= range.upper.value
            : value < range.upper.value;
    }

    return satisfiesLower && satisfiesUpper;
};

const getUnitOrder = (unit: UnitOfTime): number =>
    [
        UnitOfTime.milliseconds,
        UnitOfTime.seconds,
        UnitOfTime.minutes,
        UnitOfTime.hours,
        UnitOfTime.days,
        UnitOfTime.weeks,
        UnitOfTime.months,
        UnitOfTime.quarters,
        UnitOfTime.years,
    ].indexOf(unit);

const getDateFilterSettings = (
    filterRule: FilterRule | MetricFilterRule,
): DateFilterSettings | undefined =>
    filterRule.settings as DateFilterSettings | undefined;

const getDateFilterUnitOfTime = (
    filterRule: FilterRule | MetricFilterRule,
): UnitOfTime =>
    getDateFilterSettings(filterRule)?.unitOfTime || UnitOfTime.days;

const isCompletedDateFilter = (
    filterRule: FilterRule | MetricFilterRule,
): boolean => !!getDateFilterSettings(filterRule)?.completed;

// Subset order of the "in the current" range for one unit:
// whole period ⊇ to date ⊇ to date excluding today
const getCurrentPeriodBoundOrder = (
    filterRule: FilterRule | MetricFilterRule,
): number => {
    const bounds = getCurrentPeriodBounds(getDateFilterSettings(filterRule));
    if (!bounds.toDate) return 0;
    return bounds.excludeToday ? 2 : 1;
};

const isRelativeDateFilterEquivalentOrNarrower = (
    queryFilterRule: FilterRule,
    preAggregateFilter: MetricFilterRule,
): boolean => {
    if (queryFilterRule.operator !== preAggregateFilter.operator) {
        return false;
    }

    switch (preAggregateFilter.operator) {
        case FilterOperator.IN_THE_PAST:
        case FilterOperator.IN_THE_NEXT: {
            const preAggregateUnit =
                getDateFilterUnitOfTime(preAggregateFilter);
            const queryUnit = getDateFilterUnitOfTime(queryFilterRule);
            const preAggregateCompleted =
                isCompletedDateFilter(preAggregateFilter);
            const queryCompleted = isCompletedDateFilter(queryFilterRule);
            const preAggregateValue = Number(preAggregateFilter.values?.[0]);
            const queryValue = Number(queryFilterRule.values?.[0]);

            return (
                preAggregateUnit === queryUnit &&
                preAggregateCompleted === queryCompleted &&
                Number.isFinite(preAggregateValue) &&
                Number.isFinite(queryValue) &&
                queryValue <= preAggregateValue
            );
        }
        case FilterOperator.IN_THE_CURRENT:
        case FilterOperator.NOT_IN_THE_CURRENT: {
            const preAggregateUnit =
                getDateFilterUnitOfTime(preAggregateFilter);
            const queryUnit = getDateFilterUnitOfTime(queryFilterRule);
            const preAggregateUnitOrder = getUnitOrder(preAggregateUnit);
            const queryUnitOrder = getUnitOrder(queryUnit);

            if (preAggregateUnitOrder === -1 || queryUnitOrder === -1) {
                return false;
            }

            const preAggregateBoundOrder =
                getCurrentPeriodBoundOrder(preAggregateFilter);
            const queryBoundOrder = getCurrentPeriodBoundOrder(queryFilterRule);

            return preAggregateFilter.operator === FilterOperator.IN_THE_CURRENT
                ? queryUnitOrder <= preAggregateUnitOrder &&
                      queryBoundOrder >= preAggregateBoundOrder
                : queryUnitOrder >= preAggregateUnitOrder &&
                      queryBoundOrder <= preAggregateBoundOrder;
        }
        case FilterOperator.NOT_IN_THE_PAST:
            return (
                getDateFilterUnitOfTime(queryFilterRule) ===
                    getDateFilterUnitOfTime(preAggregateFilter) &&
                isCompletedDateFilter(queryFilterRule) ===
                    isCompletedDateFilter(preAggregateFilter) &&
                isValueSubset(queryFilterRule.values, preAggregateFilter.values)
            );
        default:
            return false;
    }
};

const isStringFilterEquivalentOrNarrower = (
    queryFilterRule: FilterRule,
    preAggregateFilter: MetricFilterRule,
): boolean => {
    const preAggregateValue = String(preAggregateFilter.values?.[0] ?? '');

    switch (preAggregateFilter.operator) {
        case FilterOperator.EQUALS:
            return (
                queryFilterRule.operator === FilterOperator.EQUALS &&
                isValueSubset(queryFilterRule.values, preAggregateFilter.values)
            );
        case FilterOperator.INCLUDE:
            switch (queryFilterRule.operator) {
                case FilterOperator.EQUALS:
                    return (
                        hasFilterValues(queryFilterRule.values) &&
                        queryFilterRule.values.every((value) =>
                            String(value).includes(preAggregateValue),
                        )
                    );
                case FilterOperator.INCLUDE:
                case FilterOperator.STARTS_WITH:
                case FilterOperator.ENDS_WITH:
                    return String(queryFilterRule.values?.[0] ?? '').includes(
                        preAggregateValue,
                    );
                default:
                    return false;
            }
        case FilterOperator.STARTS_WITH:
            switch (queryFilterRule.operator) {
                case FilterOperator.EQUALS:
                    return (
                        hasFilterValues(queryFilterRule.values) &&
                        queryFilterRule.values.every((value) =>
                            String(value).startsWith(preAggregateValue),
                        )
                    );
                case FilterOperator.STARTS_WITH:
                    return String(queryFilterRule.values?.[0] ?? '').startsWith(
                        preAggregateValue,
                    );
                default:
                    return false;
            }
        case FilterOperator.ENDS_WITH:
            switch (queryFilterRule.operator) {
                case FilterOperator.EQUALS:
                    return (
                        hasFilterValues(queryFilterRule.values) &&
                        queryFilterRule.values.every((value) =>
                            String(value).endsWith(preAggregateValue),
                        )
                    );
                case FilterOperator.ENDS_WITH:
                    return String(queryFilterRule.values?.[0] ?? '').endsWith(
                        preAggregateValue,
                    );
                default:
                    return false;
            }
        case FilterOperator.NULL:
        case FilterOperator.NOT_NULL:
            return queryFilterRule.operator === preAggregateFilter.operator;
        case FilterOperator.NOT_EQUALS:
        case FilterOperator.NOT_INCLUDE:
            return (
                queryFilterRule.operator === preAggregateFilter.operator &&
                isValueSubset(queryFilterRule.values, preAggregateFilter.values)
            );
        default:
            return false;
    }
};

const isNumberFilterEquivalentOrNarrower = (
    queryFilterRule: FilterRule,
    preAggregateFilter: MetricFilterRule,
): boolean => {
    if (preAggregateFilter.operator === FilterOperator.EQUALS) {
        return (
            queryFilterRule.operator === FilterOperator.EQUALS &&
            isValueSubset(queryFilterRule.values, preAggregateFilter.values)
        );
    }

    if (
        preAggregateFilter.operator === FilterOperator.NULL ||
        preAggregateFilter.operator === FilterOperator.NOT_NULL
    ) {
        return queryFilterRule.operator === preAggregateFilter.operator;
    }

    if (
        preAggregateFilter.operator === FilterOperator.NOT_EQUALS ||
        preAggregateFilter.operator === FilterOperator.NOT_IN_BETWEEN
    ) {
        return (
            queryFilterRule.operator === preAggregateFilter.operator &&
            isValueSubset(queryFilterRule.values, preAggregateFilter.values)
        );
    }

    const toComparableValue = (value: unknown): number | null => {
        const comparableValue = Number(value);
        return Number.isFinite(comparableValue) ? comparableValue : null;
    };

    const preAggregateRange = getRangeForFilter(
        preAggregateFilter,
        toComparableValue,
    );
    if (!preAggregateRange) {
        return false;
    }

    if (queryFilterRule.operator === FilterOperator.EQUALS) {
        return (
            hasFilterValues(queryFilterRule.values) &&
            queryFilterRule.values.every((value) => {
                const comparableValue = toComparableValue(value);
                return (
                    comparableValue !== null &&
                    containsComparableValue(preAggregateRange, comparableValue)
                );
            })
        );
    }

    return isRangeSubset(
        getRangeForFilter(queryFilterRule, toComparableValue),
        preAggregateRange,
    );
};

const isDateFilterEquivalentOrNarrower = (
    queryFilterRule: FilterRule,
    preAggregateFilter: MetricFilterRule,
): boolean => {
    if (
        preAggregateFilter.operator === FilterOperator.IN_THE_PAST ||
        preAggregateFilter.operator === FilterOperator.NOT_IN_THE_PAST ||
        preAggregateFilter.operator === FilterOperator.IN_THE_NEXT ||
        preAggregateFilter.operator === FilterOperator.IN_THE_CURRENT ||
        preAggregateFilter.operator === FilterOperator.NOT_IN_THE_CURRENT
    ) {
        return isRelativeDateFilterEquivalentOrNarrower(
            queryFilterRule,
            preAggregateFilter,
        );
    }

    if (preAggregateFilter.operator === FilterOperator.EQUALS) {
        return (
            queryFilterRule.operator === FilterOperator.EQUALS &&
            isValueSubset(queryFilterRule.values, preAggregateFilter.values)
        );
    }

    if (
        preAggregateFilter.operator === FilterOperator.NULL ||
        preAggregateFilter.operator === FilterOperator.NOT_NULL
    ) {
        return queryFilterRule.operator === preAggregateFilter.operator;
    }

    if (
        preAggregateFilter.operator === FilterOperator.NOT_EQUALS ||
        preAggregateFilter.operator === FilterOperator.NOT_IN_BETWEEN
    ) {
        return (
            queryFilterRule.operator === preAggregateFilter.operator &&
            isValueSubset(queryFilterRule.values, preAggregateFilter.values)
        );
    }

    const toComparableValue = (value: unknown): number | null => {
        if (value === undefined || value === null) {
            return null;
        }
        const comparableValue = new Date(String(value)).getTime();
        return Number.isFinite(comparableValue) ? comparableValue : null;
    };

    const preAggregateRange = getRangeForFilter(
        preAggregateFilter,
        toComparableValue,
    );
    if (!preAggregateRange) {
        return false;
    }

    if (queryFilterRule.operator === FilterOperator.EQUALS) {
        return (
            hasFilterValues(queryFilterRule.values) &&
            queryFilterRule.values.every((value) => {
                const comparableValue = toComparableValue(value);
                return (
                    comparableValue !== null &&
                    containsComparableValue(preAggregateRange, comparableValue)
                );
            })
        );
    }

    return isRangeSubset(
        getRangeForFilter(queryFilterRule, toComparableValue),
        preAggregateRange,
    );
};

const isBooleanFilterEquivalentOrNarrower = (
    queryFilterRule: FilterRule,
    preAggregateFilter: MetricFilterRule,
): boolean => {
    if (
        preAggregateFilter.operator === FilterOperator.NULL ||
        preAggregateFilter.operator === FilterOperator.NOT_NULL
    ) {
        return queryFilterRule.operator === preAggregateFilter.operator;
    }

    return (
        queryFilterRule.operator === preAggregateFilter.operator &&
        isValueSubset(queryFilterRule.values, preAggregateFilter.values)
    );
};

const isFilterRuleEquivalentOrNarrower = ({
    queryFilterRule,
    preAggregateFilter,
    explore,
    dimensionsByFieldId,
}: {
    queryFilterRule: FilterRule;
    preAggregateFilter: MetricFilterRule;
    explore: Explore;
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >;
}): boolean => {
    if (queryFilterRule.disabled) {
        return false;
    }
    if (
        !matchesPreAggregateFilterTarget({
            queryFilterRule,
            preAggregateFilter,
            explore,
            dimensionsByFieldId,
        })
    ) {
        return false;
    }

    const queryDimension = dimensionsByFieldId.get(
        queryFilterRule.target.fieldId,
    );
    if (!queryDimension) {
        return false;
    }

    switch (queryDimension.type) {
        case 'string':
            return isStringFilterEquivalentOrNarrower(
                queryFilterRule,
                preAggregateFilter,
            );
        case 'number':
            return isNumberFilterEquivalentOrNarrower(
                queryFilterRule,
                preAggregateFilter,
            );
        case 'date':
        case 'timestamp':
            return isDateFilterEquivalentOrNarrower(
                queryFilterRule,
                preAggregateFilter,
            );
        case 'boolean':
            return isBooleanFilterEquivalentOrNarrower(
                queryFilterRule,
                preAggregateFilter,
            );
        default:
            return false;
    }
};

const filterGroupImpliesPreAggregateFilter = ({
    filterGroup,
    preAggregateFilter,
    explore,
    dimensionsByFieldId,
}: {
    filterGroup: FilterGroup | undefined;
    preAggregateFilter: MetricFilterRule;
    explore: Explore;
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >;
}): boolean => {
    if (!filterGroup) {
        return false;
    }

    const groupItems: FilterGroupItem[] = isAndFilterGroup(filterGroup)
        ? filterGroup.and
        : filterGroup.or;

    if (groupItems.length === 0) {
        return false;
    }

    if (isAndFilterGroup(filterGroup)) {
        return groupItems.some((item) =>
            isFilterGroup(item)
                ? filterGroupImpliesPreAggregateFilter({
                      filterGroup: item,
                      preAggregateFilter,
                      explore,
                      dimensionsByFieldId,
                  })
                : isFilterRuleEquivalentOrNarrower({
                      queryFilterRule: item,
                      preAggregateFilter,
                      explore,
                      dimensionsByFieldId,
                  }),
        );
    }

    return groupItems.every((item) =>
        isFilterGroup(item)
            ? filterGroupImpliesPreAggregateFilter({
                  filterGroup: item,
                  preAggregateFilter,
                  explore,
                  dimensionsByFieldId,
              })
            : isFilterRuleEquivalentOrNarrower({
                  queryFilterRule: item,
                  preAggregateFilter,
                  explore,
                  dimensionsByFieldId,
              }),
    );
};

const getUnsatisfiedPreAggregateFilterMiss = ({
    metricQuery,
    explore,
    preAggregateDef,
    dimensionsByFieldId,
}: {
    metricQuery: MetricQuery;
    explore: Explore;
    preAggregateDef: PreAggregateDef;
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >;
}): Extract<
    PreAggregateMatchMiss,
    { reason: PreAggregateMissReason.PRE_AGGREGATE_FILTER_NOT_SATISFIED }
> | null => {
    const preAggregateFilters = preAggregateDef.filters || [];
    const unsatisfiedFilter = preAggregateFilters.find(
        (preAggregateFilter) =>
            !filterGroupImpliesPreAggregateFilter({
                filterGroup: metricQuery.filters.dimensions,
                preAggregateFilter,
                explore,
                dimensionsByFieldId,
            }),
    );

    if (!unsatisfiedFilter) {
        return null;
    }

    return {
        reason: PreAggregateMissReason.PRE_AGGREGATE_FILTER_NOT_SATISFIED,
        fieldId: convertFieldRefToFieldId(
            unsatisfiedFilter.target.fieldRef,
            explore.baseTable,
        ),
    };
};

// Mirrors the check order in getMissForDef: a def that failed a later check
// came closer to matching, so its miss reason is more actionable.
const missCloseness: Record<PreAggregateMissReason, number> = {
    // Query-level reasons resolved before the per-definition loop.
    [PreAggregateMissReason.NO_PRE_AGGREGATES_DEFINED]: 0,
    [PreAggregateMissReason.CUSTOM_SQL_METRIC]: 0,
    [PreAggregateMissReason.CUSTOM_METRIC_PRESENT]: 0,
    [PreAggregateMissReason.TABLE_CALCULATION_PRESENT]: 0,
    [PreAggregateMissReason.USER_BYPASS]: 0,
    [PreAggregateMissReason.EXPLORE_RESOLUTION_ERROR]: 0,
    [PreAggregateMissReason.NO_ACTIVE_MATERIALIZATION]: 0,
    [PreAggregateMissReason.PERSONAL_CREDENTIALS]: 0,
    [PreAggregateMissReason.METRIC_NOT_IN_PRE_AGGREGATE]: 0,
    [PreAggregateMissReason.NON_ADDITIVE_METRIC]: 1,
    [PreAggregateMissReason.NON_ADDITIVE_METRIC_REQUIRES_EXACT_MATCH]: 1,
    [PreAggregateMissReason.DEDUPLICATED_METRIC_REQUIRES_EXACT_MATCH]: 1,
    [PreAggregateMissReason.CUSTOM_DIMENSION_PRESENT]: 2,
    [PreAggregateMissReason.DIMENSION_NOT_IN_PRE_AGGREGATE]: 2,
    [PreAggregateMissReason.FILTER_DIMENSION_NOT_IN_PRE_AGGREGATE]: 3,
    [PreAggregateMissReason.SQL_FILTER_FIELD_NOT_IN_PRE_AGGREGATE]: 4,
    [PreAggregateMissReason.PRE_AGGREGATE_FILTER_NOT_SATISFIED]: 5,
    [PreAggregateMissReason.GRANULARITY_TOO_FINE]: 6,
    [PreAggregateMissReason.TIME_FRAME_NOT_DERIVABLE]: 6,
};

const isRawTimeInterval = (timeInterval: TimeFrames | undefined): boolean =>
    !timeInterval || timeInterval === TimeFrames.RAW;

/**
 * Tables whose metrics the materialisation computes through the primary-key
 * deduplication CTE. The materialisation joins every table its fields
 * reference; a metric on the "one" side of a one-to-many join among them is
 * right at the definition's own grain but can't be summed across the "many"
 * side's dimensions, so it must be served on an exact match only.
 */
const getDeduplicatedMetricTables = ({
    explore,
    defDimensions,
    defMetrics,
    dimensionsByFieldId,
    metricsByFieldId,
}: {
    explore: Explore;
    defDimensions: ReadonlySet<string>;
    defMetrics: ReadonlySet<string>;
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >;
    metricsByFieldId: ReturnType<typeof getMetricsMapFromTables>;
}): ReadonlySet<string> => {
    const referencedTables = new Set<string>([explore.baseTable]);
    const addFieldTables = (field: {
        table: string;
        tablesReferences?: string[];
    }) =>
        (field.tablesReferences?.length
            ? field.tablesReferences
            : [field.table]
        ).forEach((table) => referencedTables.add(table));
    dimensionsByFieldId.forEach((dimension) => {
        if (
            getDimensionReferences({
                dimension,
                baseTable: explore.baseTable,
            }).some((reference) => defDimensions.has(reference))
        ) {
            addFieldTables(dimension);
        }
    });
    Object.values(metricsByFieldId).forEach((metric) => {
        if (
            getMetricReferences({
                metric,
                baseTable: explore.baseTable,
            }).some((reference) => defMetrics.has(reference))
        ) {
            addFieldTables(metric);
        }
    });
    const joinedTables = new Set([
        ...referencedTables,
        ...getJoinedTables(explore, Array.from(referencedTables)),
    ]);
    try {
        return findTablesWithMetricInflation({
            baseTable: explore.baseTable,
            joinedTables,
            possibleJoins: explore.joinedTables,
            tables: explore.tables,
        }).tablesWithMetricInflation;
    } catch {
        // A join the explore can't describe: fall back to treating every
        // metric as re-aggregable, the behaviour before this check existed.
        return new Set();
    }
};

// Exact match (see docs/pre-aggregates/CONTEXT.md): selected dimensions
// set-equal to the definition's, time dimension at exactly its granularity.
const isExactDimensionSetMatch = ({
    metricQuery,
    explore,
    preAggregateDef,
    defDimensions,
    dimensionsByFieldId,
    customDimensionIds,
}: {
    metricQuery: MetricQuery;
    explore: Explore;
    preAggregateDef: PreAggregateDef;
    defDimensions: ReadonlySet<string>;
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >;
    customDimensionIds: ReadonlySet<string>;
}): boolean => {
    const coveredDefDimensions = new Set<string>();

    for (const fieldId of metricQuery.dimensions) {
        if (customDimensionIds.has(fieldId)) {
            // eslint-disable-next-line no-continue
            continue;
        }

        const dimension = dimensionsByFieldId.get(fieldId);
        if (!dimension) {
            return false;
        }

        const matchedReferences = getDimensionReferences({
            dimension,
            baseTable: explore.baseTable,
        }).filter((reference) => defDimensions.has(reference));
        if (matchedReferences.length === 0) {
            return false;
        }

        const isDefTimeDimension =
            !!preAggregateDef.timeDimension &&
            !!preAggregateDef.granularity &&
            getDimensionBaseName(dimension) === preAggregateDef.timeDimension;
        if (isDefTimeDimension) {
            if (
                getEffectiveDimensionTimeFrame(dimension) !==
                preAggregateDef.granularity
            ) {
                return false;
            }
        } else if (!isRawTimeInterval(dimension.timeInterval)) {
            // A truncated variant is exact only when truncation is an
            // identity on the stored raw values (e.g. day alias of a DATE).
            const baseDimension = dimensionsByFieldId.get(
                convertFieldRefToFieldId(
                    `${dimension.table}.${getDimensionBaseName(dimension)}`,
                    explore.baseTable,
                ),
            );
            if (
                !baseDimension ||
                getEffectiveDimensionTimeFrame(dimension) !==
                    getEffectiveDimensionTimeFrame(baseDimension)
            ) {
                return false;
            }
        }

        matchedReferences.forEach((reference) =>
            coveredDefDimensions.add(reference),
        );
    }

    return [...defDimensions].every((reference) =>
        coveredDefDimensions.has(reference),
    );
};

const getGranularityMissForDef = (
    dimensionFieldIds: readonly FieldId[],
    explore: Explore,
    preAggregateDef: PreAggregateDef,
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >,
): Extract<
    PreAggregateMatchMiss,
    {
        reason:
            | PreAggregateMissReason.GRANULARITY_TOO_FINE
            | PreAggregateMissReason.TIME_FRAME_NOT_DERIVABLE;
    }
> | null => {
    if (!preAggregateDef.timeDimension || !preAggregateDef.granularity) {
        return null;
    }

    for (const dimensionFieldId of dimensionFieldIds) {
        const dimension = dimensionsByFieldId.get(dimensionFieldId);
        const queryGranularity = dimension
            ? getEffectiveDimensionTimeFrame(dimension)
            : undefined;
        const matchesPreAggregateTimeDimension =
            !!dimension &&
            !!queryGranularity &&
            getDimensionBaseName(dimension) === preAggregateDef.timeDimension;
        const derivability = queryGranularity
            ? getTimeFrameDerivability(
                  queryGranularity,
                  preAggregateDef.granularity,
              )
            : TimeFrameDerivability.DERIVABLE;

        if (
            matchesPreAggregateTimeDimension &&
            derivability !== TimeFrameDerivability.DERIVABLE
        ) {
            if (
                derivability ===
                TimeFrameDerivability.QUERY_GRANULARITY_TOO_FINE
            ) {
                return {
                    reason: PreAggregateMissReason.GRANULARITY_TOO_FINE,
                    fieldId: dimensionFieldId,
                    queryGranularity,
                    preAggregateGranularity: preAggregateDef.granularity,
                    preAggregateTimeDimension: preAggregateDef.timeDimension,
                };
            }

            return {
                reason: PreAggregateMissReason.TIME_FRAME_NOT_DERIVABLE,
                fieldId: dimensionFieldId,
                queryGranularity,
                preAggregateGranularity: preAggregateDef.granularity,
                preAggregateTimeDimension: preAggregateDef.timeDimension,
            };
        }
    }

    return null;
};

const getSqlCustomDimensionMissForDef = ({
    customDimension,
    explore,
    preAggregateDef,
    defDimensions,
    dimensionsByFieldId,
}: {
    customDimension: CustomSqlDimension;
    explore: Explore;
    preAggregateDef: PreAggregateDef;
    defDimensions: Set<string>;
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >;
}): PreAggregateMatchMiss | null => {
    const refs = parseAllReferences(customDimension.sql, customDimension.table);
    // Opaque SQL (no ${refs}) and ${TABLE}.col reference raw columns that don't
    // exist in the materialized table, so coverage can't be verified
    if (refs.length === 0 || refs.some(({ refName }) => refName === 'TABLE')) {
        return {
            reason: PreAggregateMissReason.DIMENSION_NOT_IN_PRE_AGGREGATE,
            fieldId: getItemId(customDimension),
        };
    }

    for (const { refTable, refName } of refs) {
        const dimension = getReferencedDimension(
            refTable,
            refName,
            explore.tables,
        );
        const fieldId = dimension ? getItemId(dimension) : null;
        if (
            !fieldId ||
            !dimensionFieldIdMatchesDef(
                fieldId,
                explore,
                defDimensions,
                dimensionsByFieldId,
            )
        ) {
            return {
                reason: PreAggregateMissReason.DIMENSION_NOT_IN_PRE_AGGREGATE,
                fieldId: getItemId(customDimension),
            };
        }

        const granularityMiss = getGranularityMissForDef(
            [fieldId],
            explore,
            preAggregateDef,
            dimensionsByFieldId,
        );
        if (granularityMiss) {
            return granularityMiss;
        }
    }

    return null;
};

const getMissForDef = ({
    metricQuery,
    explore,
    preAggregateDef,
    dimensionsByFieldId,
    metricsByFieldId,
    unoverriddenRequiredFilterTargetFieldIds,
    requiredFilterTargetFieldIds,
    sqlFilterFieldIds,
}: {
    metricQuery: MetricQuery;
    explore: Explore;
    preAggregateDef: PreAggregateDef;
    dimensionsByFieldId: Map<
        FieldId,
        Explore['tables'][string]['dimensions'][string]
    >;
    metricsByFieldId: ReturnType<typeof getMetricsMapFromTables>;
    unoverriddenRequiredFilterTargetFieldIds: readonly FieldId[];
    requiredFilterTargetFieldIds: ReadonlySet<FieldId>;
    sqlFilterFieldIds: readonly FieldId[];
}): PreAggregateMatchMiss | null => {
    const defDimensions = new Set(preAggregateDef.dimensions);
    if (
        preAggregateDef.timeDimension &&
        preAggregateDef.granularity &&
        !defDimensions.has(preAggregateDef.timeDimension)
    ) {
        defDimensions.add(preAggregateDef.timeDimension);
    }
    const activeCustomDimensions = getActiveCustomDimensions(metricQuery);
    const customDimensionIds = new Set(activeCustomDimensions.map(getItemId));
    const sqlCustomDimensionIds = new Set(
        activeCustomDimensions.filter(isCustomSqlDimension).map(getItemId),
    );

    let exactDimensionSetMatch: boolean | null = null;
    const isExactMatch = (): boolean => {
        if (exactDimensionSetMatch === null) {
            exactDimensionSetMatch = isExactDimensionSetMatch({
                metricQuery,
                explore,
                preAggregateDef,
                defDimensions,
                dimensionsByFieldId,
                customDimensionIds,
            });
        }
        return exactDimensionSetMatch;
    };

    const defMetrics = new Set(preAggregateDef.metrics);
    let deduplicatedMetricTables: ReadonlySet<string> | null = null;
    const isDeduplicatedMetric = (metric: {
        table: string;
        type: MetricType;
    }): boolean => {
        if (isInflationProofMetric(metric.type)) {
            return false;
        }
        if (deduplicatedMetricTables === null) {
            deduplicatedMetricTables = getDeduplicatedMetricTables({
                explore,
                defDimensions,
                defMetrics,
                dimensionsByFieldId,
                metricsByFieldId,
            });
        }
        return deduplicatedMetricTables.has(metric.table);
    };
    for (const metricFieldId of metricQuery.metrics) {
        const metric = metricsByFieldId[metricFieldId];
        if (!metric) {
            return {
                reason: PreAggregateMissReason.METRIC_NOT_IN_PRE_AGGREGATE,
                fieldId: metricFieldId,
            };
        }

        const isMetricInDef = getMetricReferences({
            metric,
            baseTable: explore.baseTable,
        }).some((reference) => defMetrics.has(reference));
        if (!isMetricInDef) {
            return {
                reason: PreAggregateMissReason.METRIC_NOT_IN_PRE_AGGREGATE,
                fieldId: metricFieldId,
            };
        }

        if (metric.type === MetricType.NUMBER) {
            // eslint-disable-next-line no-continue
            continue;
        }
        // Semi-additive and level of detail metrics need the raw rows.
        if (isGrainMetric(metric)) {
            return {
                reason: PreAggregateMissReason.NON_ADDITIVE_METRIC,
                fieldId: metricFieldId,
            };
        }
        const representation = getMetricRepresentation(metric.type);
        switch (representation.kind) {
            case PreAggregateMetricRepresentationKind.DIRECT:
            case PreAggregateMetricRepresentationKind.DECOMPOSED:
                if (isDeduplicatedMetric(metric) && !isExactMatch()) {
                    return {
                        reason: PreAggregateMissReason.DEDUPLICATED_METRIC_REQUIRES_EXACT_MATCH,
                        fieldId: metricFieldId,
                    };
                }
                break;
            case PreAggregateMetricRepresentationKind.EXACT_ONLY:
                if (!isExactMatch()) {
                    return {
                        reason: PreAggregateMissReason.NON_ADDITIVE_METRIC_REQUIRES_EXACT_MATCH,
                        fieldId: metricFieldId,
                    };
                }
                break;
            case PreAggregateMetricRepresentationKind.UNSUPPORTED:
                return {
                    reason: PreAggregateMissReason.NON_ADDITIVE_METRIC,
                    fieldId: metricFieldId,
                };
            default:
                return assertUnreachable(
                    representation,
                    'Unknown pre-aggregate metric representation',
                );
        }
    }

    for (const customDimension of activeCustomDimensions) {
        if (isCustomSqlDimension(customDimension)) {
            const miss = getSqlCustomDimensionMissForDef({
                customDimension,
                explore,
                preAggregateDef,
                defDimensions,
                dimensionsByFieldId,
            });
            if (miss) {
                return miss;
            }
        } else if (
            isCustomBinDimension(customDimension) &&
            !dimensionFieldIdMatchesDef(
                customDimension.dimensionId,
                explore,
                defDimensions,
                dimensionsByFieldId,
            )
        ) {
            return {
                reason: PreAggregateMissReason.DIMENSION_NOT_IN_PRE_AGGREGATE,
                fieldId: getItemId(customDimension),
            };
        }
    }

    const missingQueryDimensionFieldId = metricQuery.dimensions.find(
        (dimensionFieldId) =>
            !customDimensionIds.has(dimensionFieldId) &&
            !dimensionFieldIdMatchesDef(
                dimensionFieldId,
                explore,
                defDimensions,
                dimensionsByFieldId,
            ),
    );
    if (missingQueryDimensionFieldId) {
        return {
            reason: PreAggregateMissReason.DIMENSION_NOT_IN_PRE_AGGREGATE,
            fieldId: missingQueryDimensionFieldId,
        };
    }

    const filterDimensionFieldIds = [
        ...extractDimensionFilterFieldIds(metricQuery),
        ...unoverriddenRequiredFilterTargetFieldIds,
    ];
    const missingFilterDimensionFieldId = filterDimensionFieldIds.find(
        (dimensionFieldId) =>
            !sqlCustomDimensionIds.has(dimensionFieldId) &&
            !filterDimensionFieldIdMatchesDef(
                dimensionFieldId,
                explore,
                preAggregateDef,
                defDimensions,
                dimensionsByFieldId,
            ),
    );
    if (missingFilterDimensionFieldId) {
        return {
            reason: PreAggregateMissReason.FILTER_DIMENSION_NOT_IN_PRE_AGGREGATE,
            fieldId: missingFilterDimensionFieldId,
        };
    }

    // The model's sql_filter is applied at serve time against materialized
    // columns, so every field it references must be a covered dimension.
    const uncoveredSqlFilterFieldId = sqlFilterFieldIds.find(
        (fieldId) =>
            !filterDimensionFieldIdMatchesDef(
                fieldId,
                explore,
                preAggregateDef,
                defDimensions,
                dimensionsByFieldId,
            ),
    );
    if (uncoveredSqlFilterFieldId) {
        return {
            reason: PreAggregateMissReason.SQL_FILTER_FIELD_NOT_IN_PRE_AGGREGATE,
            fieldId: uncoveredSqlFilterFieldId,
        };
    }

    const overlappingRequiredFilter = preAggregateDef.filters?.find((filter) =>
        [...requiredFilterTargetFieldIds].some((fieldId) => {
            const dimension = dimensionsByFieldId.get(fieldId);
            return (
                !!dimension &&
                dimensionMatchesPreAggregateFilterTarget({
                    dimension,
                    preAggregateFilter: filter,
                    explore,
                })
            );
        }),
    );
    if (overlappingRequiredFilter) {
        return {
            reason: PreAggregateMissReason.PRE_AGGREGATE_FILTER_NOT_SATISFIED,
            fieldId: convertFieldRefToFieldId(
                overlappingRequiredFilter.target.fieldRef,
                explore.baseTable,
            ),
        };
    }

    const unsatisfiedPreAggregateFilterMiss =
        getUnsatisfiedPreAggregateFilterMiss({
            metricQuery,
            explore,
            preAggregateDef,
            dimensionsByFieldId,
        });
    if (unsatisfiedPreAggregateFilterMiss) {
        return unsatisfiedPreAggregateFilterMiss;
    }

    const granularityMiss = getGranularityMissForDef(
        metricQuery.dimensions,
        explore,
        preAggregateDef,
        dimensionsByFieldId,
    );
    if (granularityMiss) {
        return granularityMiss;
    }

    return null;
};

/**
 * Custom metrics the query actually uses: selected, filtered on or sorted by.
 * A chart keeps its custom metrics after they are deselected, and the query
 * builder leaves those out of the SQL, so they must not block a match.
 */
const getUsedAdditionalMetrics = (metricQuery: MetricQuery) => {
    const usedFieldIds = new Set<string>([
        ...metricQuery.metrics,
        ...(metricQuery.filters.metrics
            ? flattenFilterGroup(metricQuery.filters.metrics).map(
                  (rule) => rule.target.fieldId,
              )
            : []),
        ...metricQuery.sorts.map((sort) => sort.fieldId),
    ]);
    return (metricQuery.additionalMetrics ?? []).filter((metric) =>
        usedFieldIds.has(getItemId(metric)),
    );
};

export const findMatch = (
    metricQuery: MetricQuery,
    explore: Explore,
): PreAggregateMatchResult => {
    if (!explore.preAggregates || explore.preAggregates.length === 0) {
        return {
            hit: false,
            preAggregateName: null,
            miss: {
                reason: PreAggregateMissReason.NO_PRE_AGGREGATES_DEFINED,
            },
        };
    }

    // Table calculations never block a match: they are compiled on top of the
    // aggregated result and can only reference fields selected in the query,
    // which the per-definition checks below already require to be covered.
    const firstAdditionalMetric = getUsedAdditionalMetrics(metricQuery)[0];
    if (firstAdditionalMetric) {
        return {
            hit: false,
            preAggregateName: null,
            miss: {
                reason: PreAggregateMissReason.CUSTOM_METRIC_PRESENT,
                fieldId: getItemId(firstAdditionalMetric),
            },
        };
    }

    const dimensionsByFieldId = getDimensionsByFieldId(explore);
    const metricsByFieldId = getMetricsMapFromTables(explore.tables);
    const baseTable = explore.tables[explore.baseTable];
    const requiredModelFilters =
        baseTable.requiredFilters?.filter(
            (filter) => filter.required !== false,
        ) ?? [];
    const unoverriddenRequiredFilterTargetFieldIds =
        reduceRequiredDimensionFiltersToFilterRules(
            requiredModelFilters,
            metricQuery.filters.dimensions,
            explore,
        ).map((filter) => filter.target.fieldId);
    const requiredFilterTargetFieldIds = new Set(
        requiredModelFilters.map(
            (filter) =>
                createFilterRuleFromModelRequiredFilterRule(
                    filter,
                    baseTable.name,
                ).target.fieldId,
        ),
    );

    const sqlFilterFieldIds = extractSqlFilterFieldIds(explore);

    const matchedDefs: PreAggregateDef[] = [];
    // Surface the miss from the def that came closest to matching; ties keep
    // YAML definition order.
    let closestMiss: PreAggregateMatchMiss | null = null;
    let closestMissRank = -1;

    explore.preAggregates.forEach((preAggregateDef) => {
        const miss = getMissForDef({
            metricQuery,
            explore,
            preAggregateDef,
            dimensionsByFieldId,
            metricsByFieldId,
            unoverriddenRequiredFilterTargetFieldIds,
            requiredFilterTargetFieldIds,
            sqlFilterFieldIds,
        });

        if (!miss) {
            matchedDefs.push(preAggregateDef);
            return;
        }

        const missRank = missCloseness[miss.reason];
        if (missRank > closestMissRank) {
            closestMiss = miss;
            closestMissRank = missRank;
        }
    });

    if (matchedDefs.length === 0) {
        return {
            hit: false,
            preAggregateName: null,
            miss: closestMiss ?? {
                reason: PreAggregateMissReason.DIMENSION_NOT_IN_PRE_AGGREGATE,
                fieldId:
                    metricQuery.dimensions[0] ??
                    metricQuery.metrics[0] ??
                    'unknown',
            },
        };
    }

    // Defs without a time dimension have no time expansion, so treat them as coarsest.
    const getGranularityCoarseness = (def: PreAggregateDef): number =>
        def.granularity
            ? getPreAggregateGranularityRank(def.granularity)
            : Number.MAX_SAFE_INTEGER;

    // TODO: Prefer using materialized row count once available.
    const smallestMatchingDef = matchedDefs.reduce((best, current) => {
        if (current.dimensions.length !== best.dimensions.length) {
            return current.dimensions.length < best.dimensions.length
                ? current
                : best;
        }
        const currentCoarseness = getGranularityCoarseness(current);
        const bestCoarseness = getGranularityCoarseness(best);
        if (currentCoarseness !== bestCoarseness) {
            return currentCoarseness > bestCoarseness ? current : best;
        }
        return current.metrics.length < best.metrics.length ? current : best;
    });

    return {
        hit: true,
        preAggregateName: smallestMatchingDef.name,
        miss: null,
    };
};

/** Personal credentials only use external pre-aggregates: managed ones are built with another login. */
export const findMatchForPersonalCredentials = (
    metricQuery: MetricQuery,
    explore: Explore,
): PreAggregateMatchResult => {
    const external = explore.preAggregates?.filter(({ table }) => table) ?? [];
    const externalMatch = findMatch(metricQuery, {
        ...explore,
        preAggregates: external,
    });
    if (externalMatch.hit) return externalMatch;

    const hasOnlyManaged =
        external.length === 0 && !!explore.preAggregates?.length;
    if (hasOnlyManaged || findMatch(metricQuery, explore).hit) {
        return {
            hit: false,
            preAggregateName: null,
            miss: { reason: PreAggregateMissReason.PERSONAL_CREDENTIALS },
        };
    }
    return externalMatch;
};

export const applyUserBypass = (
    matchResult: PreAggregateMatchResult,
    cacheEnabled: boolean,
): PreAggregateMatchResult => {
    if (cacheEnabled || !matchResult.hit) return matchResult;
    return {
        hit: false,
        preAggregateName: null,
        miss: {
            reason: PreAggregateMissReason.USER_BYPASS,
            preAggregateName: matchResult.preAggregateName,
        },
    };
};
