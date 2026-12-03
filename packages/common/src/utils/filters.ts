import dayjs from 'dayjs';
import { isNil } from 'es-toolkit/compat';
import moment from 'moment';
import { v4 as uuidv4 } from 'uuid';
import { type AnyType } from '../types/any';
import {
    DashboardTileTypes,
    type DashboardAvailableFilters,
    type DashboardTile,
} from '../types/dashboard';
import { type Explore } from '../types/explore';
import {
    convertFieldRefToFieldId,
    DimensionType,
    isCustomSqlDimension,
    isDimension,
    isFilterableDimension,
    isTableCalculation,
    MetricType,
    TableCalculationType,
    type CompiledField,
    type CustomDimension,
    type CustomSqlDimension,
    type DashboardFilterableField,
    type Dimension,
    type Field,
    type FilterableDimension,
    type FilterableField,
    type FilterableItem,
    type ItemsMap,
    type TableCalculation,
} from '../types/field';
import {
    FilterGroupOperator,
    FilterOperator,
    FilterType,
    isAndFilterGroup,
    isFilterGroup,
    isFilterRule,
    isJoinModelRequiredFilter,
    toDashboardFieldTarget,
    UnitOfTime,
    type AndFilterGroup,
    type DashboardFieldTarget,
    type DashboardFilterRule,
    type DashboardFilters,
    type DateFilterRule,
    type FieldTarget,
    type FilterDashboardToRule,
    type FilterGroup,
    type FilterGroupItem,
    type FilterRule,
    type Filters,
    type ModelRequiredFilterRule,
    type OrFilterGroup,
    type TimeBasedOverrideMap,
} from '../types/filter';
import { type MetricQuery } from '../types/metricQuery';
import { type ResultColumn } from '../types/results';
import { TimeFrames } from '../types/timeFrames';
import assertUnreachable from './assertUnreachable';
import { getDimensionMapFromTables, getMetricsMapFromTables } from './fields';
import { formatDate, shouldShiftItemTimezone } from './formatting';
import { getItemId, getItemType, isDateItem } from './item';

export const getFilterRulesFromGroup = (
    filterGroup: FilterGroup | undefined,
): FilterRule[] => {
    if (filterGroup) {
        const items: FilterGroupItem[] | undefined = isAndFilterGroup(
            filterGroup,
        )
            ? filterGroup.and
            : filterGroup.or;
        return (items ?? []).reduce<FilterRule[]>(
            (sum, item) =>
                isFilterGroup(item)
                    ? [...sum, ...getFilterRulesFromGroup(item)]
                    : [...sum, item],
            [],
        );
    }
    return [];
};

export const getTotalFilterRules = (filters: Filters): FilterRule[] => [
    ...getFilterRulesFromGroup(filters.dimensions),
    ...getFilterRulesFromGroup(filters.metrics),
    ...getFilterRulesFromGroup(filters.tableCalculations),
];

export type FilterExpression = {
    operator: FilterGroupOperator;
    items: Array<FilterRule | FilterExpression>;
};

export const isFilterExpression = (
    item: FilterRule | FilterExpression,
): item is FilterExpression => 'items' in item;

const getFilterGroupExpression = (
    group: FilterGroup,
    includeRule: (rule: FilterRule) => boolean,
): FilterExpression | undefined => {
    const operator = isAndFilterGroup(group)
        ? FilterGroupOperator.and
        : FilterGroupOperator.or;
    const groupItems = isAndFilterGroup(group) ? group.and : group.or;
    // Persisted groups can lack their items array; treat them as empty
    const items = (groupItems ?? []).flatMap<FilterRule | FilterExpression>(
        (item) => {
            if (isFilterGroup(item)) {
                const expression = getFilterGroupExpression(item, includeRule);
                return expression ? [expression] : [];
            }
            return includeRule(item) ? [item] : [];
        },
    );

    return items.length > 0 ? { operator, items } : undefined;
};

export const getFilterExpression = (
    filters: Filters,
    includeRule: (rule: FilterRule) => boolean = () => true,
): FilterExpression | undefined => {
    const groups = [
        filters.dimensions,
        filters.metrics,
        filters.tableCalculations,
    ].flatMap((group) => {
        if (!group) return [];
        const expression = getFilterGroupExpression(group, includeRule);
        return expression ? [expression] : [];
    });

    if (groups.length === 0) return undefined;
    if (groups.length === 1) return groups[0];

    return {
        operator: FilterGroupOperator.and,
        items: groups.flatMap((group) =>
            group.operator === FilterGroupOperator.and ? group.items : [group],
        ),
    };
};

export const countTotalFilterRules = (filters: Filters): number =>
    getTotalFilterRules(filters).length;

export const hasNestedGroups = (filters: Filters): boolean => {
    const hasGroups = (filterGroup: FilterGroup): boolean => {
        const items = isAndFilterGroup(filterGroup)
            ? filterGroup.and
            : filterGroup.or;
        return items.some(isFilterGroup);
    };
    return (
        (!!filters.dimensions && hasGroups(filters.dimensions)) ||
        (!!filters.metrics && hasGroups(filters.metrics)) ||
        (!!filters.tableCalculations && hasGroups(filters.tableCalculations))
    );
};

export const getItemsFromFilterGroup = (
    filterGroup: FilterGroup | undefined,
): FilterGroupItem[] => {
    if (filterGroup) {
        return isAndFilterGroup(filterGroup) ? filterGroup.and : filterGroup.or;
    }
    return [];
};

export const getFilterGroupItemsPropertyName = (
    filterGroup: FilterGroup | undefined,
): 'and' | 'or' => {
    if (filterGroup) {
        return isAndFilterGroup(filterGroup) ? 'and' : 'or';
    }
    return 'and';
};

export const getFilterTypeFromItemType = (
    type: DimensionType | MetricType | TableCalculationType,
): FilterType => {
    switch (type) {
        case DimensionType.STRING:
        case MetricType.STRING:
        case TableCalculationType.STRING:
            return FilterType.STRING;
        case DimensionType.NUMBER:
        case MetricType.NUMBER:
        case MetricType.PERCENTILE:
        case MetricType.MEDIAN:
        case MetricType.AVERAGE:
        case MetricType.COUNT:
        case MetricType.COUNT_DISTINCT:
        case MetricType.SUM:
        case MetricType.SUM_DISTINCT:
        case MetricType.AVERAGE_DISTINCT:
        case MetricType.MIN:
        case MetricType.MAX:
        case MetricType.PERCENT_OF_PREVIOUS:
        case MetricType.PERCENT_OF_TOTAL:
        case MetricType.RUNNING_TOTAL:
        case TableCalculationType.NUMBER:
            return FilterType.NUMBER;
        case DimensionType.TIMESTAMP:
        case MetricType.TIMESTAMP:
        case DimensionType.DATE:
        case MetricType.DATE:
        case TableCalculationType.DATE:
        case TableCalculationType.TIMESTAMP:
            return FilterType.DATE;
        case DimensionType.BOOLEAN:
        case MetricType.BOOLEAN:
        case TableCalculationType.BOOLEAN:
            return FilterType.BOOLEAN;
        default: {
            return assertUnreachable(
                type,
                `No filter type found for field type: ${type}`,
            );
        }
    }
};

export const getFilterTypeFromItem = (item: FilterableField): FilterType => {
    const type = getItemType(item);
    return getFilterTypeFromItemType(type);
};

export const timeframeToUnitOfTime = (timeframe: TimeFrames) => {
    switch (timeframe) {
        case TimeFrames.MILLISECOND:
            return UnitOfTime.milliseconds;
        case TimeFrames.SECOND:
            return UnitOfTime.seconds;
        case TimeFrames.MINUTE:
            return UnitOfTime.minutes;
        case TimeFrames.HOUR:
            return UnitOfTime.hours;
        case TimeFrames.DAY:
            return UnitOfTime.days;
        case TimeFrames.WEEK:
            return UnitOfTime.weeks;
        case TimeFrames.MONTH:
            return UnitOfTime.months;
        case TimeFrames.QUARTER:
            return UnitOfTime.quarters;
        case TimeFrames.YEAR:
            return UnitOfTime.years;
        default:
            return undefined;
    }
};

export const supportsSingleValue = (
    filterType: FilterType,
    filterOperator: FilterOperator,
) =>
    [FilterType.STRING, FilterType.NUMBER].includes(filterType) &&
    [
        FilterOperator.EQUALS,
        FilterOperator.NOT_EQUALS,
        FilterOperator.STARTS_WITH,
        FilterOperator.ENDS_WITH,
        FilterOperator.INCLUDE,
        FilterOperator.NOT_INCLUDE,
    ].includes(filterOperator);

export const isWithValueFilter = (filterOperator: FilterOperator) =>
    filterOperator !== FilterOperator.NULL &&
    filterOperator !== FilterOperator.NOT_NULL &&
    filterOperator !== FilterOperator.IN_PERIOD_TO_DATE;

/**
 * An "empty" dashboard filter is active (not disabled), uses a value-requiring
 * operator, and has no value set — an unset default control the viewer fills in
 * at runtime. It must not override chart-level filters until a value is picked.
 *
 * IN_THE_CURRENT / NOT_IN_THE_CURRENT are excluded: they compile from
 * settings.unitOfTime, not values, so a value-less one is still an active
 * filter. `values` uses Array.isArray to tolerate hand-authored YAML where
 * `values:` / `values: ~` parses to JS `null` instead of `[]`.
 */
export const isEmptyDashboardFilterRule = (filter: {
    operator: FilterOperator;
    values?: unknown[] | null;
    disabled?: boolean;
    includeNull?: boolean;
}): boolean =>
    filter.disabled !== true &&
    isWithValueFilter(filter.operator) &&
    filter.operator !== FilterOperator.IN_THE_CURRENT &&
    filter.operator !== FilterOperator.NOT_IN_THE_CURRENT &&
    filter.includeNull !== true &&
    (!Array.isArray(filter.values) || filter.values.length === 0);

export const getFilterRuleWithDefaultValue = <T extends FilterRule>(
    filterType: FilterType,
    field: FilterableField | undefined,
    filterRule: T,
    values?: AnyType[] | null,
    timezone?: string,
): T => {
    const filterRuleDefaults: Partial<FilterRule> = {};

    if (
        ![
            FilterOperator.NULL,
            FilterOperator.NOT_NULL,
            FilterOperator.IN_PERIOD_TO_DATE,
        ].includes(filterRule.operator) &&
        values !== null
    ) {
        switch (filterType) {
            case FilterType.DATE: {
                const value = values ? values[0] : undefined;

                // equals/notEquals match any of the values (see
                // renderDateOrTimestampFilterSql), so keep the whole list.
                // Every other date operator takes a single value.
                const keepsMultipleDateValues =
                    !!values &&
                    values.length > 1 &&
                    (filterRule.operator === FilterOperator.EQUALS ||
                        filterRule.operator === FilterOperator.NOT_EQUALS);

                const isTimestamp =
                    !field ||
                    (isCustomSqlDimension(field)
                        ? field.dimensionType
                        : field.type) === DimensionType.TIMESTAMP;
                if (
                    filterRule.operator === FilterOperator.IN_THE_PAST ||
                    filterRule.operator === FilterOperator.NOT_IN_THE_PAST ||
                    filterRule.operator === FilterOperator.IN_THE_NEXT ||
                    filterRule.operator === FilterOperator.IN_THE_CURRENT ||
                    filterRule.operator === FilterOperator.NOT_IN_THE_CURRENT
                ) {
                    const numberValue =
                        value === undefined || typeof value !== 'number'
                            ? 1
                            : value;
                    const defaultUnitOfTime =
                        isDimension(field) && field.timeInterval
                            ? timeframeToUnitOfTime(field.timeInterval)
                            : UnitOfTime.days;
                    filterRuleDefaults.values = [numberValue];
                    filterRuleDefaults.settings = {
                        unitOfTime: defaultUnitOfTime,
                        completed: false,
                    } as DateFilterRule['settings'];
                } else if (isTimestamp) {
                    // NOTE: Using .format() makes this a standard ISO string
                    const toTimestampValue = (rawValue: AnyType) =>
                        rawValue !== undefined && typeof rawValue !== 'number'
                            ? dayjs(rawValue).format()
                            : dayjs().format();

                    filterRuleDefaults.values = keepsMultipleDateValues
                        ? (values ?? []).map(toTimestampValue)
                        : [toTimestampValue(value)];
                } else {
                    const fieldTimeInterval =
                        isDimension(field) && field.timeInterval
                            ? field.timeInterval
                            : undefined;

                    // Shift TIMESTAMP-base time-interval dims into the project
                    // TZ before extracting the date. Plain DATE / DATE-base
                    // intervals are calendar values and must not be shifted.
                    const effectiveZone = shouldShiftItemTimezone(field)
                        ? timezone || 'UTC'
                        : 'UTC';

                    const toDateValue = (rawValue: AnyType) => {
                        const valueIsDate =
                            rawValue !== undefined &&
                            typeof rawValue !== 'number';

                        if (valueIsDate) {
                            return formatDate(
                                moment
                                    .utc(rawValue)
                                    .tz(effectiveZone)
                                    .format('YYYY-MM-DD'),
                                // For QUARTER, we don't want to use the field's time interval(YYYY-[Q]Q) because the date is already in the correct format when generating the SQL
                                fieldTimeInterval === TimeFrames.QUARTER
                                    ? undefined
                                    : fieldTimeInterval, // Use the field's time interval if it has one
                                false,
                            );
                        }

                        const defaultTimeIntervalValues: Record<
                            string,
                            moment.Moment
                        > = {
                            [TimeFrames.DAY]: moment(),
                            [TimeFrames.WEEK]: moment().startOf('week'),
                            [TimeFrames.QUARTER]: moment().startOf('quarter'),
                            [TimeFrames.MONTH]: moment().startOf('month'),
                            [TimeFrames.YEAR]: moment().startOf('year'),
                        };

                        const defaultDate =
                            fieldTimeInterval &&
                            defaultTimeIntervalValues[fieldTimeInterval]
                                ? defaultTimeIntervalValues[fieldTimeInterval]
                                : moment();

                        return formatDate(defaultDate, undefined, false);
                    };

                    filterRuleDefaults.values = keepsMultipleDateValues
                        ? (values ?? []).map(toDateValue)
                        : [toDateValue(value)];
                }
                break;
            }
            case FilterType.BOOLEAN: {
                // No default value: an unset boolean filter is a no-op until the
                // user picks true/false (see renderBooleanFilterSql)
                filterRuleDefaults.values = values !== undefined ? values : [];
                break;
            }
            default:
                break;
        }
    }
    if (filterRule.operator === FilterOperator.IN_PERIOD_TO_DATE) {
        filterRuleDefaults.settings = {
            unitOfTime: UnitOfTime.years,
            completed: false,
        } as DateFilterRule['settings'];
    }
    return {
        ...filterRule,
        values: values !== undefined && values !== null ? values : [],
        settings: undefined,
        ...filterRuleDefaults,
    };
};

export const getFilterRuleFromFieldWithDefaultValue = <T extends FilterRule>(
    field: FilterableField,
    filterRule: T,
    values?: AnyType[] | null,
    timezone?: string,
): T =>
    getFilterRuleWithDefaultValue(
        getFilterTypeFromItem(field),
        field,
        filterRule,
        values,
        timezone,
    );

// Quick filters created from a cell/chart value are either inclusive or exclusive
export type QuickFilterOperator =
    | FilterOperator.EQUALS
    | FilterOperator.NOT_EQUALS;

export const createFilterRuleFromField = (
    field: FilterableField,
    value?: AnyType,
    timezone?: string,
    operator: QuickFilterOperator = FilterOperator.EQUALS,
): FilterRule => {
    const isExclude = operator === FilterOperator.NOT_EQUALS;
    let ruleOperator: FilterOperator = operator;
    if (value === null) {
        ruleOperator = isExclude
            ? FilterOperator.NOT_NULL
            : FilterOperator.NULL;
    }
    return getFilterRuleFromFieldWithDefaultValue(
        field,
        {
            id: uuidv4(),
            target: {
                fieldId: getItemId(field),
            },
            operator: ruleOperator,
        },
        // isNil, not truthiness: false and 0 are real filter values
        isNil(value) ? [] : [value],
        timezone,
    );
};

type MatchableField = Field | CustomSqlDimension;

const getMatchType = (field: MatchableField) =>
    isCustomSqlDimension(field) ? field.dimensionType : field.type;

/** A chart custom dimension's id has no table prefix, so a filter targets it by id and table. */
export const isCustomDimensionFilterTarget =
    (target: { fieldId: string; tableName?: string }) =>
    (customDimension: Pick<CustomSqlDimension, 'id' | 'table'>) =>
        customDimension.id === target.fieldId &&
        customDimension.table === target.tableName;

// Chart custom SQL dimensions have no label or table label: they match on their id and table
export const matchFieldExact = (a: MatchableField) => (b: MatchableField) =>
    isCustomSqlDimension(a) || isCustomSqlDimension(b)
        ? isCustomSqlDimension(a) &&
          isCustomSqlDimension(b) &&
          isCustomDimensionFilterTarget({ fieldId: a.id, tableName: a.table })(
              b,
          )
        : a.type === b.type && a.name === b.name && a.table === b.table;

type DashboardFieldWithWeekStart = Field &
    Pick<FilterableDimension, 'filterStartOfWeek'>;

const matchDashboardFilterableField =
    (a: DashboardFieldWithWeekStart | CustomSqlDimension) =>
    (b: DashboardFieldWithWeekStart | CustomSqlDimension) =>
        isCustomSqlDimension(a) || isCustomSqlDimension(b)
            ? matchFieldExact(a)(b) && getMatchType(a) === getMatchType(b)
            : matchFieldExact(a)(b) &&
              a.label === b.label &&
              a.tableLabel === b.tableLabel &&
              (a.filterStartOfWeek === undefined ||
                  b.filterStartOfWeek === undefined ||
                  a.filterStartOfWeek === b.filterStartOfWeek);

export const getDashboardFilterableFieldKey = (
    field: DashboardFieldWithWeekStart | CustomSqlDimension,
): string =>
    isCustomSqlDimension(field)
        ? `${field.id}::${field.table}::${field.dimensionType}`
        : `${getItemId(field)}::${field.tableLabel}::${field.label}${
              field.filterStartOfWeek === undefined
                  ? ''
                  : `::${field.filterStartOfWeek}`
          }`;

/** A chart custom dimension has no table label: its table name stands in. */
export const getDashboardFilterableFieldTableLabel = (
    field: DashboardFilterableField,
): string => (isCustomSqlDimension(field) ? field.table : field.tableLabel);

/** Each tile's chart custom SQL dimensions as indexes into one list; one entry per id, table and type. */
export const getAvailableCustomDimensionFilters = (
    tiles: { tileUuid: string; customDimensions: CustomSqlDimension[] }[],
): Required<
    Pick<
        DashboardAvailableFilters,
        'allFilterableCustomDimensions' | 'savedQueryCustomDimensionFilters'
    >
> => {
    const allFilterableCustomDimensions: CustomSqlDimension[] = [];
    const indexByKey: Record<string, number> = {};
    const savedQueryCustomDimensionFilters = tiles.reduce<
        Record<string, number[]>
    >((acc, { tileUuid, customDimensions }) => {
        if (customDimensions.length === 0) return acc;
        acc[tileUuid] = customDimensions.map((dimension) => {
            const key = getDashboardFilterableFieldKey(dimension);
            if (!(key in indexByKey)) {
                indexByKey[key] = allFilterableCustomDimensions.length;
                allFilterableCustomDimensions.push(dimension);
            }
            return indexByKey[key];
        });
        return acc;
    }, {});
    return { allFilterableCustomDimensions, savedQueryCustomDimensionFilters };
};

/** The field a dashboard filter displays: an explicitly targeted tile carries its own explore's labels. */
export const getDashboardFilterField = <T extends ItemsMap[string]>(
    itemsMap: Record<string, T>,
    rule: {
        target: FieldTarget;
        tileTargets?: DashboardFilterRule['tileTargets'];
    },
    fieldsByTile?: Record<string, DashboardFilterableField[]>,
): T | DashboardFilterableField | undefined => {
    for (const [tileUuid, target] of Object.entries(rule.tileTargets ?? {})) {
        if (target && target.fieldId === rule.target.fieldId) {
            const field = fieldsByTile?.[tileUuid]?.find(
                (candidate) => getItemId(candidate) === target.fieldId,
            );
            if (field) return field;
        }
    }
    return itemsMap[rule.target.fieldId];
};

export const matchFieldByTypeAndName =
    (a: MatchableField) => (b: MatchableField) =>
        getMatchType(a) === getMatchType(b) && a.name === b.name;

export const matchFieldByType = (a: MatchableField) => (b: MatchableField) =>
    getMatchType(a) === getMatchType(b);

export const isTileFilterable = (tile: DashboardTile) =>
    ![
        DashboardTileTypes.MARKDOWN,
        DashboardTileTypes.LOOM,
        DashboardTileTypes.DATA_APP,
        DashboardTileTypes.COMPOSER_CHART,
    ].includes(tile.type);

const isChartTile = (tile: Pick<DashboardTile, 'type'>): boolean =>
    tile.type === DashboardTileTypes.SAVED_CHART ||
    tile.type === DashboardTileTypes.SQL_CHART;

/**
 * Tab scoping is emulated by excluding (`tileTargets[uuid] = false`) every
 * chart tile on the other tabs, so a newly added tile — absent from every
 * tileTargets — auto-applies filters that were scoped away from its tab.
 * Infer the tab scope instead: when a filter already excludes every chart
 * tile on the new tile's tab, exclude the new tile too. Tabs with no chart
 * tiles keep the auto-apply default (there is no configuration to infer from).
 */
export const excludeTilesFromTabScopedFilters = (
    dashboardFilters: DashboardFilters,
    newTiles: Array<Pick<DashboardTile, 'uuid' | 'type' | 'tabUuid'>>,
    existingTiles: Array<Pick<DashboardTile, 'uuid' | 'type' | 'tabUuid'>>,
): DashboardFilters => {
    const newChartTiles = newTiles.filter(
        (tile) => isChartTile(tile) && tile.tabUuid,
    );
    if (newChartTiles.length === 0) return dashboardFilters;

    const existingChartTileUuidsByTab = existingTiles
        .filter((tile) => isChartTile(tile) && tile.tabUuid)
        .reduce<Record<string, string[]>>((acc, tile) => {
            acc[tile.tabUuid!] = [...(acc[tile.tabUuid!] ?? []), tile.uuid];
            return acc;
        }, {});

    let hasChanges = false;
    const excludeFromRules = (rules: DashboardFilterRule[]) =>
        rules.map((rule) => {
            const excludedTiles = newChartTiles.filter((tile) => {
                const tabTileUuids =
                    existingChartTileUuidsByTab[tile.tabUuid!] ?? [];
                return (
                    tabTileUuids.length > 0 &&
                    tabTileUuids.every(
                        (uuid) => rule.tileTargets?.[uuid] === false,
                    )
                );
            });
            if (excludedTiles.length === 0) return rule;
            hasChanges = true;
            return {
                ...rule,
                tileTargets: {
                    ...rule.tileTargets,
                    ...Object.fromEntries(
                        excludedTiles.map((tile) => [
                            tile.uuid,
                            false as const,
                        ]),
                    ),
                },
            };
        });

    const next: DashboardFilters = {
        dimensions: excludeFromRules(dashboardFilters.dimensions),
        metrics: excludeFromRules(dashboardFilters.metrics),
        tableCalculations: excludeFromRules(dashboardFilters.tableCalculations),
    };
    return hasChanges ? next : dashboardFilters;
};

const getDefaultTileTargets = (
    field: DashboardFilterableField | Field,
    availableTileFilters: Record<
        string,
        DashboardFilterableField[] | undefined
    >,
) =>
    Object.entries(availableTileFilters).reduce<
        Record<string, DashboardFieldTarget>
    >((acc, [tileUuid, availableFilters]) => {
        if (!availableFilters) return acc;

        const filterableField = availableFilters.find(
            matchDashboardFilterableField(field),
        );
        if (!filterableField) return acc;

        return {
            ...acc,
            [tileUuid]: {
                fieldId: getItemId(filterableField),
                tableName: filterableField.table,
            },
        };
    }, {});

/** A shared query field with incompatible labels, week boundaries or types must not auto-apply. */
const getMismatchedTileExclusions = (
    field: DashboardFilterableField | Field,
    availableTileFilters: Record<
        string,
        DashboardFilterableField[] | undefined
    >,
) =>
    Object.entries(availableTileFilters).reduce<Record<string, false>>(
        (acc, [tileUuid, availableFilters]) => {
            if (!availableFilters) return acc;
            const sameQueryField = availableFilters.some(
                matchFieldExact(field),
            );
            const matchingField = availableFilters.some(
                matchDashboardFilterableField(field),
            );
            return sameQueryField && !matchingField
                ? { ...acc, [tileUuid]: false }
                : acc;
        },
        {},
    );

export const applyDefaultTileTargets = (
    filterRule: DashboardFilterRule<
        FilterOperator,
        DashboardFieldTarget,
        AnyType,
        AnyType
    >,
    field: DashboardFilterableField,
    availableTileFilters: Record<
        string,
        DashboardFilterableField[] | undefined
    >,
) => {
    if (!filterRule.tileTargets) {
        return {
            ...filterRule,
            tileTargets: getDefaultTileTargets(field, availableTileFilters),
        };
    }
    return filterRule;
};

export const createDashboardFilterRuleFromField = ({
    field,
    availableTileFilters,
    isTemporary,
    value,
}: {
    field: Exclude<FilterableItem, TableCalculation> | CompiledField;
    availableTileFilters: Record<
        string,
        DashboardFilterableField[] | undefined
    >;
    isTemporary: boolean;
    value?: unknown;
}): FilterDashboardToRule =>
    getFilterRuleFromFieldWithDefaultValue(
        field,
        {
            id: uuidv4(),
            operator:
                value === null ? FilterOperator.NULL : FilterOperator.EQUALS,
            target: {
                fieldId: getItemId(field),
                tableName: field.table,
                fieldName: field.name,
            },
            tileTargets: {
                ...getMismatchedTileExclusions(field, availableTileFilters),
                ...getDefaultTileTargets(field, availableTileFilters),
            },
            disabled: !isTemporary,
            label: undefined,
        },
        !isNil(value) ? [value] : null, // When `null`, don't set default value if no value is provided
    );

const getDefaultTileSqlTargets = (
    column: ResultColumn,
    availableTileColumns: Record<string, ResultColumn[] | undefined>,
) =>
    Object.entries(availableTileColumns).reduce<
        Record<string, DashboardFieldTarget>
    >((acc, [tileUuid, availableColumns]) => {
        if (!availableColumns) return acc;

        const filterableField = availableColumns.find(
            (target) => target.reference === column.reference,
        );
        if (!filterableField) return acc;

        return {
            ...acc,
            [tileUuid]: {
                fieldId: filterableField.reference,
                tableName: `sql_chart`,
                isSqlColumn: true,
                fallbackType: filterableField.type,
            },
        };
    }, {});

export const createDashboardFilterRuleFromSqlColumn = ({
    column,
    availableTileColumns,
    isTemporary,
    value,
}: {
    column: ResultColumn;
    availableTileColumns: Record<string, ResultColumn[]>;
    isTemporary: boolean;
    value?: unknown;
}): DashboardFilterRule =>
    getFilterRuleWithDefaultValue(
        getFilterTypeFromItemType(column.type),
        undefined,
        {
            id: uuidv4(),
            operator:
                value === null ? FilterOperator.NULL : FilterOperator.EQUALS,
            target: {
                fieldId: column.reference,
                tableName: 'sql_chart',
                isSqlColumn: true,
                fallbackType: column.type,
            },
            tileTargets: getDefaultTileSqlTargets(column, availableTileColumns),
            disabled: !isTemporary,
            label: undefined,
        },
        !isNil(value) ? [value] : null, // When `null`, don't set default value if no value is provided
    );

/**
 * `rule` on the first of `supportedOperators` when it uses another one, with
 * that operator's default values; `rule` itself when any operator goes.
 */
export const getSupportedFilterRule = (
    field: FilterableField,
    rule: FilterRule,
    supportedOperators: FilterOperator[] | undefined,
    timezone?: string,
): FilterRule =>
    !supportedOperators?.length || supportedOperators.includes(rule.operator)
        ? rule
        : getFilterRuleFromFieldWithDefaultValue(
              field,
              { ...rule, operator: supportedOperators[0] },
              [],
              timezone,
          );

type AddFilterRuleArgs = {
    filters: Filters;
    field: FilterableField;
    /** Override the display field's id when it represents another source. */
    targetFieldId?: string;
    value?: AnyType;
    timezone?: string;
    operator?: QuickFilterOperator;
    /** The operators the explore runs on `field`; the first one replaces any other. */
    supportedOperators?: FilterOperator[];
};

export const addFilterRule = ({
    filters,
    field,
    targetFieldId,
    value,
    timezone,
    operator,
    supportedOperators,
}: AddFilterRuleArgs): Filters => {
    const groupKey = ((f: AnyType) => {
        if (isDimension(f) || isCustomSqlDimension(f)) {
            return 'dimensions';
        }
        if (isTableCalculation(f)) {
            return 'tableCalculations';
        }
        return 'metrics';
    })(field);
    const group = filters[groupKey];
    const createdRule = getSupportedFilterRule(
        field,
        createFilterRuleFromField(field, value, timezone, operator),
        supportedOperators,
        timezone,
    );
    const rule = targetFieldId
        ? {
              ...createdRule,
              target: {
                  ...createdRule.target,
                  fieldId: targetFieldId,
              },
          }
        : createdRule;
    return {
        ...filters,
        [groupKey]: {
            id: uuidv4(),
            ...group,
            [getFilterGroupItemsPropertyName(group)]: [
                ...getItemsFromFilterGroup(group),
                rule,
            ],
        },
    };
};

/**
 * Takes a filter group and flattens it by merging nested groups into the parent group if they are the same filter group type
 * @param filterGroup - The filter group to flatten
 * @returns Flattened filter group
 */
const flattenSameFilterGroupType = (filterGroup: FilterGroup): FilterGroup => {
    const items = getItemsFromFilterGroup(filterGroup);

    return {
        id: filterGroup.id,
        [getFilterGroupItemsPropertyName(filterGroup)]: items.reduce<
            FilterGroupItem[]
        >((acc, item) => {
            if (isFilterGroup(item)) {
                const flatGroup = flattenSameFilterGroupType(item);

                // If the parent group is the same type as the current group, we merge the current group items into the parent group
                if (
                    getFilterGroupItemsPropertyName(flatGroup) ===
                    getFilterGroupItemsPropertyName(filterGroup)
                ) {
                    return [...acc, ...getItemsFromFilterGroup(flatGroup)];
                }

                // If the parent group is not the same type as the current group, we just add the current group as an item
                return [...acc, flatGroup];
            }

            return [...acc, item];
        }, []),
    } as FilterGroup;
};

/**
 * Checks if a dimension value is an invalid date before it is added to the filter
 * @param item - The field to compare against the value
 * @param value - The value to check
 * @returns True if the value is an invalid date, false otherwise
 */
export const isDimensionValueInvalidDate = (
    item: FilterableField,
    value: AnyType,
) => isDateItem(item) && value.raw === 'Invalid Date'; // Message from moment.js when it can't parse a date

/**
 * Takes a filter group and build a filters object from it based on the field type
 * @param filterGroup - The filter group to extract filters from
 * @param fields - Fields to compare against the filter group items to determine types
 * @returns Filters object with dimensions, metrics, and table calculations
 */
export const getFiltersFromGroup = (
    filterGroup: FilterGroup,
    fields: ItemsMap[string][],
): Filters => {
    const flatFilterGroup = flattenSameFilterGroupType(filterGroup);
    const items = getItemsFromFilterGroup(flatFilterGroup);

    return items.reduce<Filters>((accumulator, item) => {
        if (isFilterRule(item)) {
            // when filter group item is a filter rule, we find the field it's targeting
            const fieldInRule = fields.find(
                (field) => getItemId(field) === item.target.fieldId,
            );

            // determine the type of the field and add the rule it to the correct filters object property
            // always keep the parent filter group type (AND/OR) when adding the filter rules
            if (fieldInRule) {
                if (
                    isDimension(fieldInRule) ||
                    isCustomSqlDimension(fieldInRule)
                ) {
                    accumulator.dimensions = {
                        id: uuidv4(),
                        ...accumulator.dimensions,
                        [getFilterGroupItemsPropertyName(flatFilterGroup)]: [
                            ...getItemsFromFilterGroup(accumulator.dimensions),
                            item,
                        ],
                    } as FilterGroup;
                } else if (isTableCalculation(fieldInRule)) {
                    accumulator.tableCalculations = {
                        id: uuidv4(),
                        ...accumulator.tableCalculations,
                        [getFilterGroupItemsPropertyName(flatFilterGroup)]: [
                            ...getItemsFromFilterGroup(
                                accumulator.tableCalculations,
                            ),
                            item,
                        ],
                    } as FilterGroup;
                } else {
                    accumulator.metrics = {
                        id: uuidv4(),
                        ...accumulator.metrics,
                        [getFilterGroupItemsPropertyName(flatFilterGroup)]: [
                            ...getItemsFromFilterGroup(accumulator.metrics),
                            item,
                        ],
                    } as FilterGroup;
                }
            }
        }

        if (isFilterGroup(item)) {
            // when filter group item is a filter group, we need to recursively call this function to extract filters objects from the nested group
            // then we add each field type filter group - from nested filters group - into the correct parent filters object property keeping the parent filter group type (AND/OR)
            const filters = getFiltersFromGroup(item, fields);

            if (filters.dimensions) {
                accumulator.dimensions = {
                    id: uuidv4(),
                    ...accumulator.dimensions,
                    [getFilterGroupItemsPropertyName(flatFilterGroup)]: [
                        ...getItemsFromFilterGroup(accumulator.dimensions),
                        // Preserve the original group ID so React can maintain
                        // stable keys and avoid unmounting/remounting nested
                        // FilterGroupForm components on every filter edit
                        { ...filters.dimensions, id: item.id },
                    ],
                } as FilterGroup;
            }

            if (filters.metrics) {
                accumulator.metrics = {
                    id: uuidv4(),
                    ...accumulator.metrics,
                    [getFilterGroupItemsPropertyName(flatFilterGroup)]: [
                        ...getItemsFromFilterGroup(accumulator.metrics),
                        { ...filters.metrics, id: item.id },
                    ],
                } as FilterGroup;
            }

            if (filters.tableCalculations) {
                accumulator.tableCalculations = {
                    id: uuidv4(),
                    ...accumulator.tableCalculations,
                    [getFilterGroupItemsPropertyName(flatFilterGroup)]: [
                        ...getItemsFromFilterGroup(
                            accumulator.tableCalculations,
                        ),
                        { ...filters.tableCalculations, id: item.id },
                    ],
                } as FilterGroup;
            }
        }

        return accumulator;
    }, {} as Filters);
};

export const deleteFilterRuleFromGroup = (
    filterGroup: FilterGroup,
    id: string,
) => {
    const items = getItemsFromFilterGroup(filterGroup);

    // If the filter group contains the rule we want to delete, we remove it
    if (items.some((rule) => rule.id === id)) {
        return {
            id: filterGroup.id,
            [getFilterGroupItemsPropertyName(filterGroup)]: items.filter(
                (rule) => rule.id !== id,
            ),
        } as FilterGroup;
    }

    const groupGroups = items.filter(isFilterGroup);
    const groupItems = items.filter(isFilterRule);

    // If the filter group contains nested groups, we recursively call this function on each nested group
    const newGroups: FilterGroup[] = groupGroups.map((group) =>
        deleteFilterRuleFromGroup(group, id),
    );

    return {
        id: filterGroup.id,
        [getFilterGroupItemsPropertyName(filterGroup)]: [
            ...groupItems,
            ...newGroups,
        ],
    } as FilterGroup;
};

export const getDashboardFilterRulesForTile = (
    tileUuid: string,
    rules: DashboardFilterRule[],
    needsExplicitTileOverride: boolean = false, // If true, we don't apply the default tile targets to the filter rule'
): DashboardFilterRule[] =>
    rules
        // Skip disabled and unset (empty) filters — neither applies to a tile.
        .filter((rule) => !rule.disabled && !isEmptyDashboardFilterRule(rule))
        .map((filter) => {
            const tileConfig = filter.tileTargets?.[tileUuid];

            // If the config is false, we remove this filter
            if (tileConfig === false) {
                return null;
            }
            // If the tile isn't in the tileTarget overrides,
            // we return the filter and don't treat this tile
            // differently.
            if (tileConfig === undefined) {
                // If needs explicit override, we remove this filter
                if (needsExplicitTileOverride) {
                    return null;
                }
                return filter;
            }

            return {
                ...filter,
                ...(tileConfig.fieldId !== filter.target.fieldId && {
                    settings: {
                        ...filter.settings,
                        sourceTarget:
                            filter.settings?.sourceTarget ?? filter.target,
                    },
                }),
                target: toDashboardFieldTarget(tileConfig),
            };
        })
        .filter((f): f is DashboardFilterRule => f !== null);

export const getTabUuidsForFilterRules = (
    dashboardTiles: DashboardTile[] | undefined,
    filters: DashboardFilters,
    filterableFieldsByTileUuid:
        | Record<string, FilterableDimension[]>
        | undefined,
): Record<string, string[]> => {
    if (!dashboardTiles) return {};
    return dashboardTiles.reduce<Record<string, string[]>>((acc, tile) => {
        if (!tile.tabUuid || !isTileFilterable(tile)) {
            return acc;
        }

        const filterIdsForTile = getDashboardFilterRulesForTile(
            tile.uuid,
            filters.dimensions,
        )
            .filter((filterRule) => {
                const tileConfig = filterRule.tileTargets?.[tile.uuid];
                // TODO: Move this fallback logic to the getDashboardFilterRulesForTile function
                if (tileConfig === undefined && filterableFieldsByTileUuid) {
                    return filterableFieldsByTileUuid[tile.uuid]?.some(
                        (f) => getItemId(f) === filterRule.target.fieldId,
                    );
                }
                // Apply filter to tile
                return !!tileConfig;
            })
            .map((tileFilter) => tileFilter.id);

        // Set filter id as key and tile tab uuids as values
        filterIdsForTile.forEach((filterId) => {
            if (!acc[filterId]) {
                acc[filterId] = [];
            }
            if (tile.tabUuid && !acc[filterId].includes(tile.tabUuid)) {
                acc[filterId].push(tile.tabUuid);
            }
        });
        return acc;
    }, {});
};

export const getDashboardFilterRulesForTileAndReferences = (
    tileUuid: string,
    references: string[],
    rules: DashboardFilterRule[],
): DashboardFilterRule[] =>
    getDashboardFilterRulesForTile(tileUuid, rules, true).filter(
        (f) => f.target.isSqlColumn && references.includes(f.target.fieldId),
    );

/**
 * Filter dashboard filter rules to those whose target field id is actually
 * present in the explore.
 *
 * Previously this matched by `target.tableName` against the explore's joined
 * table aliases. That diverged from the UI's "is this filter applicable to
 * this tile?" check, which matches by field id (see TileFilterConfiguration's
 * `selectedField` computation). When a filter rule's `target.tableName` is
 * stale (e.g. the dbt model was renamed since the filter was created) but
 * `target.fieldId` still resolves against the explore, the UI rendered the
 * filter as applied while the server silently dropped it — resulting in
 * unfiltered data on dashboards (notably a PII leak risk for org-scoping
 * filters). Matching by field id makes both checks use the same source of
 * truth.
 */
export const getDashboardFilterRulesForTables = (
    availableFieldIds: string[],
    rules: DashboardFilterRule[],
): DashboardFilterRule[] =>
    rules.filter(
        (f) =>
            // Unset (empty) filters don't apply, so they must not appear in the
            // applied-filters set that callers diff against chart-level filters.
            availableFieldIds.includes(f.target.fieldId) &&
            !isEmptyDashboardFilterRule(f),
    );

export const getDashboardFilterRulesForTileAndTables = (
    tileUuid: string,
    availableFieldIds: string[],
    rules: DashboardFilterRule[],
): DashboardFilterRule[] =>
    getDashboardFilterRulesForTables(
        availableFieldIds,
        getDashboardFilterRulesForTile(tileUuid, rules),
    );

export const getDashboardFiltersForTileAndTables = (
    tileUuid: string,
    availableFieldIds: string[],
    dashboardFilters: DashboardFilters,
): DashboardFilters => ({
    dimensions: getDashboardFilterRulesForTileAndTables(
        tileUuid,
        availableFieldIds,
        dashboardFilters.dimensions,
    ),
    metrics: getDashboardFilterRulesForTileAndTables(
        tileUuid,
        availableFieldIds,
        dashboardFilters.metrics,
    ),
    tableCalculations: getDashboardFilterRulesForTileAndTables(
        tileUuid,
        availableFieldIds,
        dashboardFilters.tableCalculations,
    ),
});

export const getDashboardFiltersForTile = (
    tileUuid: string,
    dashboardFilters: DashboardFilters,
    dashboardTemporaryFilters?: DashboardFilters,
): DashboardFilters => ({
    dimensions: getDashboardFilterRulesForTile(tileUuid, [
        ...dashboardFilters.dimensions,
        ...(dashboardTemporaryFilters?.dimensions ?? []),
    ]),
    metrics: getDashboardFilterRulesForTile(tileUuid, [
        ...dashboardFilters.metrics,
        ...(dashboardTemporaryFilters?.metrics ?? []),
    ]),
    tableCalculations: getDashboardFilterRulesForTile(tileUuid, [
        ...dashboardFilters.tableCalculations,
        ...(dashboardTemporaryFilters?.tableCalculations ?? []),
    ]),
});

// When a dashboard has no tabs, the lock toggle stores the dashboard uuid as
// a sentinel in lockedTabUuids — so any non-empty list means "locked".
export const isFilterLockedOnTab = (
    rule: Pick<DashboardFilterRule, 'lockedTabUuids'>,
    tabUuid: string | undefined,
    hasTabs: boolean,
): boolean => {
    if (!rule.lockedTabUuids || rule.lockedTabUuids.length === 0) return false;
    if (!hasTabs) return true;
    if (!tabUuid) return false;
    return rule.lockedTabUuids.includes(tabUuid);
};

const buildLockedTargetKeysForTab = (
    rules: DashboardFilterRule[],
    tabUuid: string | undefined,
    hasTabs: boolean,
): Set<string> => {
    const keys = new Set<string>();
    rules.forEach((rule) => {
        if (isFilterLockedOnTab(rule, tabUuid, hasTabs)) {
            keys.add(`${rule.target.tableName}::${rule.target.fieldId}`);
        }
    });
    return keys;
};

const dropRulesTargetingLockedFields = (
    overrideRules: DashboardFilterRule[],
    lockedKeys: Set<string>,
): { kept: DashboardFilterRule[]; droppedCount: number } => {
    if (lockedKeys.size === 0) {
        return { kept: overrideRules, droppedCount: 0 };
    }
    let droppedCount = 0;
    const kept = overrideRules.filter((rule) => {
        const key = `${rule.target.tableName}::${rule.target.fieldId}`;
        if (lockedKeys.has(key)) {
            droppedCount += 1;
            return false;
        }
        return true;
    });
    return { kept, droppedCount };
};

export type StripOverridesForLockedFiltersResult = {
    filters: DashboardFilters;
    droppedCount: number;
};

/**
 * Drop override rules that target a field whose saved filter is locked on the
 * given tab. For tab-less dashboards (`hasTabs=false`) any non-empty
 * `lockedTabUuids` is treated as a dashboard-wide lock. For tabbed dashboards
 * `tabUuid` is required to decide; when undefined nothing is stripped.
 */
export const stripOverridesForLockedFiltersOnTab = (
    saved: DashboardFilters,
    overrides: DashboardFilters,
    tabUuid: string | undefined,
    hasTabs: boolean,
): StripOverridesForLockedFiltersResult => {
    const dimensions = dropRulesTargetingLockedFields(
        overrides.dimensions,
        buildLockedTargetKeysForTab(saved.dimensions, tabUuid, hasTabs),
    );
    const metrics = dropRulesTargetingLockedFields(
        overrides.metrics,
        buildLockedTargetKeysForTab(saved.metrics, tabUuid, hasTabs),
    );
    const tableCalculations = dropRulesTargetingLockedFields(
        overrides.tableCalculations,
        buildLockedTargetKeysForTab(saved.tableCalculations, tabUuid, hasTabs),
    );
    return {
        filters: {
            dimensions: dimensions.kept,
            metrics: metrics.kept,
            tableCalculations: tableCalculations.kept,
        },
        droppedCount:
            dimensions.droppedCount +
            metrics.droppedCount +
            tableCalculations.droppedCount,
    };
};

const combineFilterGroups = (
    a: FilterGroup | undefined,
    b: FilterGroup | undefined,
): FilterGroup => ({
    id: uuidv4(),
    and: [a, b].filter((f): f is FilterGroup => !!f),
});

export const addFiltersToMetricQuery = (
    metricQuery: MetricQuery,
    filters: Filters,
): MetricQuery => ({
    ...metricQuery,
    filters: {
        dimensions: combineFilterGroups(
            metricQuery.filters?.dimensions,
            filters.dimensions,
        ),
        metrics: combineFilterGroups(
            metricQuery.filters?.metrics,
            filters.metrics,
        ),
        tableCalculations: combineFilterGroups(
            metricQuery.filters?.tableCalculations,
            filters.tableCalculations,
        ),
    },
});

/**
 * Pairs each saved rule with at most one override: by id first, then the first
 * unmatched override on the same field (an override authored against a rule
 * the chart has since recreated). Mirrors getDashboardDimensionOverrideMatches.
 */
export const getChartFilterRuleOverrideMatches = (
    savedRules: FilterRule[],
    overrides: FilterRule[],
): {
    overrideBySavedRuleId: Map<string, FilterRule>;
    appliedIds: Set<string>;
} => {
    const savedIds = new Set(savedRules.map((rule) => rule.id));
    const appliedIds = new Set<string>();
    const overrideBySavedRuleId = new Map<string, FilterRule>();
    savedRules.forEach((savedRule) => {
        const override =
            overrides.find((candidate) => candidate.id === savedRule.id) ??
            overrides.find(
                (candidate) =>
                    !savedIds.has(candidate.id) &&
                    !appliedIds.has(candidate.id) &&
                    candidate.target.fieldId === savedRule.target.fieldId,
            );
        if (override) {
            appliedIds.add(override.id);
            overrideBySavedRuleId.set(savedRule.id, override);
        }
    });
    return { overrideBySavedRuleId, appliedIds };
};

const replaceOverriddenRules = (
    group: FilterGroup,
    overrideBySavedRuleId: Map<string, FilterRule>,
): FilterGroup => {
    const items = getItemsFromFilterGroup(group).map(
        (item): FilterGroupItem => {
            if (isFilterGroup(item)) {
                return replaceOverriddenRules(item, overrideBySavedRuleId);
            }
            const override = overrideBySavedRuleId.get(item.id);
            if (!override) return item;
            // The saved rule owns identity, target and requirement flag; the
            // override only carries operator, values, settings and disabled.
            return {
                ...override,
                id: item.id,
                target: item.target,
                required: item.required,
            };
        },
    );
    return isAndFilterGroup(group)
        ? { id: group.id, and: items }
        : { id: group.id, or: items };
};

/** Drops the rules that `keep` rejects, and any group left empty by that. */
const pruneFilterGroup = (
    group: FilterGroup,
    keep: (rule: FilterRule) => boolean,
): FilterGroup | undefined => {
    const items = getItemsFromFilterGroup(group).reduce<FilterGroupItem[]>(
        (acc, item) => {
            if (isFilterGroup(item)) {
                const pruned = pruneFilterGroup(item, keep);
                return pruned ? [...acc, pruned] : acc;
            }
            return keep(item)
                ? [...acc, { ...item, required: undefined }]
                : acc;
        },
        [],
    );
    if (items.length === 0) return undefined;
    return isAndFilterGroup(group)
        ? { id: group.id, and: items }
        : { id: group.id, or: items };
};

/**
 * Scheduled-delivery overrides for one of a chart's saved filter groups. An
 * override replaces the saved rule it matches (see
 * getChartFilterRuleOverrideMatches) in place, so nested AND/OR structure is
 * kept; overrides matching nothing are ANDed on with `required` stripped, so a
 * delivery can narrow a chart but never widen a required filter away.
 */
export const applyChartFilterOverridesToFilterGroup = (
    savedGroup: FilterGroup | undefined,
    overrideGroup: FilterGroup | undefined,
): FilterGroup | undefined => {
    if (!overrideGroup) return savedGroup;
    const { overrideBySavedRuleId, appliedIds } =
        getChartFilterRuleOverrideMatches(
            getFilterRulesFromGroup(savedGroup),
            getFilterRulesFromGroup(overrideGroup),
        );
    const replaced = savedGroup
        ? replaceOverriddenRules(savedGroup, overrideBySavedRuleId)
        : undefined;
    const appended = pruneFilterGroup(
        overrideGroup,
        (rule) => !appliedIds.has(rule.id),
    );
    if (!appended) return replaced;
    return combineFilterGroups(replaced, appended);
};

/**
 * Whether any override would take the place of a saved rule (by id or field),
 * i.e. change what the chart author saved rather than only narrow it. Callers
 * gate this on the same permission that allows running ad-hoc explore queries.
 */
export const doChartFilterOverridesReplaceSavedRules = (
    savedFilters: Filters,
    overrides: Filters,
): boolean =>
    (['dimensions', 'metrics', 'tableCalculations'] as const).some(
        (section) =>
            getChartFilterRuleOverrideMatches(
                getFilterRulesFromGroup(savedFilters[section]),
                getFilterRulesFromGroup(overrides[section]),
            ).appliedIds.size > 0,
    );

export const applyChartFilterOverrides = (
    savedFilters: Filters,
    overrides: Filters,
): Filters => ({
    dimensions: applyChartFilterOverridesToFilterGroup(
        savedFilters.dimensions,
        overrides.dimensions,
    ),
    metrics: applyChartFilterOverridesToFilterGroup(
        savedFilters.metrics,
        overrides.metrics,
    ),
    tableCalculations: applyChartFilterOverridesToFilterGroup(
        savedFilters.tableCalculations,
        overrides.tableCalculations,
    ),
});

export const applyChartFilterOverridesToMetricQuery = (
    metricQuery: MetricQuery,
    overrides: Filters,
): MetricQuery => ({
    ...metricQuery,
    filters: applyChartFilterOverrides(metricQuery.filters, overrides),
});

/**
 * This function is used to override the chart filter with the dashboard filter
 * if the dashboard filter is a time or date dimension and the chart filter is a different granularity of the same dimension
 * or if the dashboard filter is the same dimension as the chart filter
 * Example:
 * Chart has a filter order_date_month; User applies Dashboard filter order_date_year
 * The chart filter will be overridden with the dashboard filter
 * set in the timeBasedOverrideMap so we know which metric filter to override
 * Another example:
 * Chart has a filter is_completed: true; User applies Dashboard filter is_completed: false
 * The chart filter will be overridden with the dashboard filter (is_completed: false)
 * @param item - The item to override
 * @param filterRulesList - The list of filter rules to check against
 * @param timeBasedOverrideMap - The map of overridden filters
 * @returns The overridden item
 */
const doesDashboardFilterOverrideChartFilter = (
    chartFilter: FilterRule,
    dashboardFilter: FilterRule,
    timeBasedOverrideMap: TimeBasedOverrideMap | undefined,
): boolean => {
    const overrideData = timeBasedOverrideMap?.[dashboardFilter.id];

    return (
        overrideData?.fieldsToChange.includes(chartFilter.target.fieldId) ||
        dashboardFilter.target.fieldId === chartFilter.target.fieldId
    );
};

const findAndOverrideChartFilter = (
    item: FilterGroupItem,
    filterRulesList: FilterRule[],
    timeBasedOverrideMap: TimeBasedOverrideMap | undefined,
): FilterGroupItem => {
    if (isFilterGroup(item)) {
        const overrideNested = (nested: FilterGroupItem) =>
            findAndOverrideChartFilter(
                nested,
                filterRulesList,
                timeBasedOverrideMap,
            );
        return isAndFilterGroup(item)
            ? { id: item.id, and: item.and.map(overrideNested) }
            : { id: item.id, or: item.or.map(overrideNested) };
    }

    const overridingDashboardFilter = filterRulesList.find((dashboardFilter) =>
        doesDashboardFilterOverrideChartFilter(
            item,
            dashboardFilter,
            timeBasedOverrideMap,
        ),
    );

    return overridingDashboardFilter
        ? {
              ...item,
              target: {
                  fieldId: overridingDashboardFilter.target.fieldId,
              },
              id: overridingDashboardFilter.id,
              values: overridingDashboardFilter.values,
              ...(overridingDashboardFilter.settings && {
                  settings: overridingDashboardFilter.settings,
              }),
              operator: overridingDashboardFilter.operator,
              // Set unconditionally: the chart rule's own includeNull and
              // disabled state must not survive being replaced by an active
              // dashboard rule.
              includeNull: overridingDashboardFilter.includeNull,
              disabled: overridingDashboardFilter.disabled,
          }
        : item;
};

export const overrideChartFilter = (
    filterGroup: AndFilterGroup | OrFilterGroup,
    filterRules: FilterRule[],
    timeBasedOverrideMap: TimeBasedOverrideMap | undefined,
): FilterGroup =>
    isAndFilterGroup(filterGroup)
        ? {
              id: filterGroup.id,
              and: filterGroup.and.map((item) =>
                  findAndOverrideChartFilter(
                      item,
                      filterRules,
                      timeBasedOverrideMap,
                  ),
              ),
          }
        : {
              id: filterGroup.id,
              or: filterGroup.or.map((item) =>
                  findAndOverrideChartFilter(
                      item,
                      filterRules,
                      timeBasedOverrideMap,
                  ),
              ),
          };

const getDeduplicatedFilterRules = (
    filterRules: FilterRule[],
    filterGroup?: FilterGroup,
): FilterRule[] => {
    const groupFilterRules = getFilterRulesFromGroup(filterGroup);
    return filterRules.filter(
        (rule) =>
            !groupFilterRules.some((groupRule) => groupRule.id === rule.id),
    );
};

/**
 * Merges dashboard filters with existing filters using override tracking
 * @param filterGroup - Existing filter group to override
 * @param filterRules - Dashboard filter rules to apply
 * @param timeBasedOverrideMap - Dictionary tracking time-based field relationships
 * @returns New combined filter group with overrides applied
 */
export const overrideFilterGroupWithFilterRules = (
    filterGroup: FilterGroup | undefined,
    filterRules: FilterRule[],
    timeBasedOverrideMap: TimeBasedOverrideMap | undefined,
): FilterGroup => {
    if (!filterGroup) {
        return {
            id: uuidv4(),
            and: filterRules,
        };
    }

    const overriddenGroup = overrideChartFilter(
        filterGroup,
        filterRules,
        timeBasedOverrideMap,
    );

    // deduplicate the dashboard filter rules from the ones used when overriding the chart filterGroup
    const deduplicatedRules = getDeduplicatedFilterRules(
        filterRules,
        overriddenGroup,
    );

    // if it's AND group we don't need to sub-group the rules - all can be in the same group
    // if it's OR group we need to sub-group the rules
    const overridenGroupItems = isAndFilterGroup(overriddenGroup)
        ? overriddenGroup.and
        : [overriddenGroup];

    return {
        id: uuidv4(),
        and: [...overridenGroupItems, ...deduplicatedRules],
    };
};

const convertDashboardFilterRuleToFilterRule = (
    dashboardFilterRule: DashboardFilterRule,
): FilterRule => ({
    id: dashboardFilterRule.id,
    target: {
        // ...dashboardFilterRule.target,
        fieldId: dashboardFilterRule.target.fieldId,
    },
    operator: dashboardFilterRule.operator,
    values: dashboardFilterRule.values,
    ...(dashboardFilterRule.settings && {
        settings: dashboardFilterRule.settings,
    }),
    ...(dashboardFilterRule.disabled && {
        disabled: dashboardFilterRule.disabled,
    }),
    ...(dashboardFilterRule.includeNull === true && {
        includeNull: dashboardFilterRule.includeNull,
    }),
});

const getFieldIdWithoutTable = (fieldId: string, tableName: string) =>
    fieldId.replace(`${tableName}_`, '');

const getBaseTimeDimensionName = (
    timeDimension: Dimension,
): string | undefined => {
    if (timeDimension.isIntervalBase) return timeDimension.name;
    return timeDimension.timeIntervalBaseDimensionName;
};

/**
 * Tracks time-based metric filters that need overriding via external map
 * @param metricQueryDimensionFilters - Existing dimension filters in the query
 * @param dashboardFilterRule - Dashboard filter being applied
 * @param explore - Explore context for field relationships
 * @returns Filter rule with override data for external tracking
 */
export const trackWhichTimeBasedMetricFiltersToOverride = (
    metricQueryDimensionFilters: FilterGroup | undefined,
    dashboardFilterRule: DashboardFilterRule,
    explore?: Explore,
): {
    filter: DashboardFilterRule;
    overrideData?: {
        baseTimeDimensionName: string;
        fieldsToChange: string[];
    };
} => {
    if (!explore) return { filter: dashboardFilterRule };

    const baseDimension =
        explore.tables[dashboardFilterRule.target.tableName]?.dimensions[
            getFieldIdWithoutTable(
                dashboardFilterRule.target.fieldId,
                dashboardFilterRule.target.tableName,
            )
        ];

    const baseTimeDimensionName = baseDimension
        ? getBaseTimeDimensionName(baseDimension)
        : undefined;

    if (!baseTimeDimensionName) {
        return { filter: dashboardFilterRule };
    }

    const traverseFilterGroup = (
        filterGroup: FilterGroup | undefined,
    ): string[] => {
        if (!filterGroup) return [];

        return getItemsFromFilterGroup(filterGroup).reduce<string[]>(
            (acc, item) => {
                if (isFilterGroup(item)) {
                    return [...acc, ...traverseFilterGroup(item)];
                }

                if (isFilterRule(item)) {
                    const itemFieldId = getFieldIdWithoutTable(
                        item.target.fieldId,
                        dashboardFilterRule.target.tableName,
                    );
                    const itemDimension =
                        explore.tables[dashboardFilterRule.target.tableName]
                            ?.dimensions[itemFieldId];

                    const isTimeOrDateDimension =
                        itemDimension !== undefined &&
                        getBaseTimeDimensionName(itemDimension) ===
                            baseTimeDimensionName;

                    if (isTimeOrDateDimension) {
                        return [...acc, item.target.fieldId];
                    }
                }

                return acc;
            },
            [],
        );
    };

    const fieldsToChange = traverseFilterGroup(metricQueryDimensionFilters);

    return fieldsToChange.length > 0
        ? {
              filter: dashboardFilterRule,
              overrideData: {
                  baseTimeDimensionName,
                  fieldsToChange,
              },
          }
        : { filter: dashboardFilterRule };
};

export const getOverriddenChartFilterRuleIds = ({
    chartFilters,
    dashboardFilters,
    explore,
}: {
    chartFilters: Filters;
    dashboardFilters: DashboardFilters | undefined;
    explore: Explore | undefined;
}): Set<string> => {
    if (!dashboardFilters) {
        return new Set();
    }

    const timeBasedOverrideMap =
        dashboardFilters.dimensions.reduce<TimeBasedOverrideMap>(
            (overrideMap, dashboardFilter) => {
                const { overrideData } =
                    trackWhichTimeBasedMetricFiltersToOverride(
                        chartFilters.dimensions,
                        dashboardFilter,
                        explore,
                    );

                return overrideData
                    ? {
                          ...overrideMap,
                          [dashboardFilter.id]: overrideData,
                      }
                    : overrideMap;
            },
            {},
        );
    const getOverriddenRuleIds = (
        chartFilterGroup: FilterGroup | undefined,
        dashboardFilterRules: DashboardFilterRule[],
        overrideMap: TimeBasedOverrideMap | undefined,
    ) =>
        getItemsFromFilterGroup(chartFilterGroup)
            .filter(isFilterRule)
            .filter((chartFilter) =>
                dashboardFilterRules.some((dashboardFilter) =>
                    doesDashboardFilterOverrideChartFilter(
                        chartFilter,
                        dashboardFilter,
                        overrideMap,
                    ),
                ),
            )
            .map((filter) => filter.id);

    return new Set([
        ...getOverriddenRuleIds(
            chartFilters.dimensions,
            dashboardFilters.dimensions,
            timeBasedOverrideMap,
        ),
        ...getOverriddenRuleIds(
            chartFilters.metrics,
            dashboardFilters.metrics,
            undefined,
        ),
    ]);
};

/**
 * Adds dashboard filters to a metric query while tracking time-based overrides
 * @param metricQuery - The original metric query
 * @param dashboardFilters - Dashboard filters to apply
 * @param explore - Explore context for field validation
 * @returns Enhanced metric query with merged filters and override map
 */
export const addDashboardFiltersToMetricQuery = (
    metricQuery: MetricQuery,
    dashboardFilters: DashboardFilters,
    explore?: Explore,
): MetricQuery => {
    const timeBasedOverrideMap: TimeBasedOverrideMap = {};

    // Drop unset (empty) filters so they neither add a clause nor replace a
    // chart-level filter on the same field.
    const processedDimensionFilters = dashboardFilters.dimensions
        .filter((filter) => !isEmptyDashboardFilterRule(filter))
        .map((filter) => {
            const result = trackWhichTimeBasedMetricFiltersToOverride(
                metricQuery.filters?.dimensions,
                filter,
                explore,
            );
            if (result.overrideData) {
                timeBasedOverrideMap[filter.id] = result.overrideData;
            }
            return result.filter;
        })
        .map(convertDashboardFilterRuleToFilterRule);

    return {
        ...metricQuery,
        filters: {
            dimensions: overrideFilterGroupWithFilterRules(
                metricQuery.filters?.dimensions,
                processedDimensionFilters,
                timeBasedOverrideMap,
            ),
            metrics: overrideFilterGroupWithFilterRules(
                metricQuery.filters?.metrics,
                dashboardFilters.metrics
                    .filter((filter) => !isEmptyDashboardFilterRule(filter))
                    .map(convertDashboardFilterRuleToFilterRule),
                undefined,
            ),
            tableCalculations: overrideFilterGroupWithFilterRules(
                metricQuery.filters?.tableCalculations,
                dashboardFilters.tableCalculations
                    .filter((filter) => !isEmptyDashboardFilterRule(filter))
                    .map(convertDashboardFilterRuleToFilterRule),
                undefined,
            ),
        },
    };
};

// Dashboard pickers (getAvailableFiltersForSavedQueries) omit hidden fields, but a saved rule on a hidden field still applies, as in default_filters.
// Matching on field-id (not tableName) is the source of truth — see getDashboardFilterRulesForTables below for why.
export const getExecutableFilterFieldIds = (explore: Explore): string[] => [
    ...Object.entries(getDimensionMapFromTables(explore.tables))
        .filter(([, field]) => isFilterableDimension(field))
        .map(([fieldId]) => fieldId),
    ...Object.keys(getMetricsMapFromTables(explore.tables)),
];

/** Dimension rules a query can run: explore fields by id, the tile's own chart custom SQL dimensions by id and table. */
export const getDashboardDimensionRulesForExplore = (
    explore: Explore,
    rules: DashboardFilterRule[],
    chartCustomDimensions: CustomDimension[] = [],
): DashboardFilterRule[] => {
    const exploreFieldIds = getExecutableFilterFieldIds(explore);
    const customDimensions = chartCustomDimensions.filter(isCustomSqlDimension);
    return rules.filter(
        (rule) =>
            !isEmptyDashboardFilterRule(rule) &&
            (exploreFieldIds.includes(rule.target.fieldId) ||
                customDimensions.some(
                    isCustomDimensionFilterTarget(rule.target),
                )),
    );
};

/** Dashboard rules a query on this explore can run; only dimension rules may target the chart's custom dimensions. */
export const getDashboardFiltersForExplore = (
    explore: Explore,
    dashboardFilters: DashboardFilters,
    chartCustomDimensions: CustomDimension[] = [],
): DashboardFilters => {
    const exploreFieldIds = getExecutableFilterFieldIds(explore);
    return {
        dimensions: getDashboardDimensionRulesForExplore(
            explore,
            dashboardFilters.dimensions,
            chartCustomDimensions,
        ),
        metrics: getDashboardFilterRulesForTables(
            exploreFieldIds,
            dashboardFilters.metrics,
        ),
        tableCalculations: getDashboardFilterRulesForTables(
            exploreFieldIds,
            dashboardFilters.tableCalculations,
        ),
    };
};

export const getHiddenFilterableFieldIds = (explore: Explore): string[] => [
    ...Object.entries(getDimensionMapFromTables(explore.tables))
        .filter(([, field]) => isFilterableDimension(field) && field.hidden)
        .map(([fieldId]) => fieldId),
    ...Object.entries(getMetricsMapFromTables(explore.tables))
        .filter(([, field]) => field.hidden)
        .map(([fieldId]) => fieldId),
];

export const applyDashboardFiltersForTile = ({
    tileUuid,
    metricQuery,
    dashboardFilters,
    explore,
}: {
    tileUuid: string;
    metricQuery: MetricQuery;
    dashboardFilters: DashboardFilters;
    explore: Explore;
}): {
    metricQuery: MetricQuery;
    appliedDashboardFilters: DashboardFilters;
} => {
    const appliedDashboardFilters = getDashboardFiltersForExplore(
        explore,
        getDashboardFiltersForTile(tileUuid, dashboardFilters),
        metricQuery.customDimensions,
    );
    return {
        metricQuery: addDashboardFiltersToMetricQuery(
            metricQuery,
            appliedDashboardFilters,
            explore,
        ),
        appliedDashboardFilters,
    };
};

export const createFilterRuleFromModelRequiredFilterRule = (
    filter: ModelRequiredFilterRule,
    tableName: string,
): FilterRule => ({
    id: filter.id,
    target: {
        fieldId: convertFieldRefToFieldId(filter.target.fieldRef, tableName),
    },
    operator: filter.operator,
    values: filter.values,
    ...(filter.settings?.unitOfTime && {
        settings: {
            unitOfTime: filter.settings.unitOfTime,
            ...(filter.settings.completed !== undefined && {
                completed: filter.settings.completed,
            }),
            ...(filter.settings.toDate !== undefined && {
                toDate: filter.settings.toDate,
            }),
            ...(filter.settings.excludeToday !== undefined && {
                excludeToday: filter.settings.excludeToday,
            }),
        },
    }),
    required: filter.required === undefined ? true : filter.required,
});

export const isFilterRuleInQuery = (
    dimension: Dimension,
    filterRule: FilterRule,
    dimensionsFilterGroup: FilterGroup | undefined,
    explore: Explore,
): undefined | boolean => {
    if (!dimensionsFilterGroup) return undefined;

    const getDimensionFromExplore = (fieldId: string): Dimension | undefined =>
        Object.values(explore.tables)
            .flatMap((table) => Object.values(table.dimensions))
            .find(
                (candidateDimension) =>
                    getItemId(candidateDimension) === fieldId,
            );

    const isCompatibleDerivedTimeDimension = (
        candidateDimension: Dimension,
    ): boolean => {
        const shouldAllowSiblingTimeDimensions =
            dimension.isIntervalBase || dimension.timeInterval !== undefined;

        if (!shouldAllowSiblingTimeDimensions) {
            return false;
        }

        const requiredBaseDimensionName = getBaseTimeDimensionName(dimension);
        const candidateBaseDimensionName =
            getBaseTimeDimensionName(candidateDimension);

        return (
            requiredBaseDimensionName !== undefined &&
            candidateBaseDimensionName === requiredBaseDimensionName &&
            candidateDimension.table === dimension.table &&
            getFilterTypeFromItem(candidateDimension) ===
                getFilterTypeFromItem(dimension)
        );
    };

    return getFilterRulesFromGroup(dimensionsFilterGroup).some((queryRule) => {
        if (queryRule.target.fieldId === filterRule.target.fieldId) {
            return true;
        }

        const queryDimension = getDimensionFromExplore(
            queryRule.target.fieldId,
        );
        return queryDimension
            ? isCompatibleDerivedTimeDimension(queryDimension)
            : false;
    });
};

export const reduceRequiredDimensionFiltersToFilterRules = (
    requiredFilters: ModelRequiredFilterRule[],
    filters: FilterGroup | undefined,
    explore: Explore,
): FilterRule[] => {
    const table = explore.tables[explore.baseTable];

    return requiredFilters.reduce<FilterRule[]>((acc, filter): FilterRule[] => {
        let dimension: Dimension | undefined;
        // This function already takes care of falling back to the base table if the fieldRef doesn't have 2 parts (falls back to base table name)
        const filterRule = createFilterRuleFromModelRequiredFilterRule(
            filter,
            table.name,
        );

        if (isJoinModelRequiredFilter(filter)) {
            const joinedTable = explore.tables[filter.target.tableName];

            if (joinedTable) {
                dimension = Object.values(joinedTable.dimensions).find(
                    (d) => getItemId(d) === filterRule.target.fieldId,
                );
            }
        } else {
            dimension = Object.values(table.dimensions).find(
                (tc) => getItemId(tc) === filterRule.target.fieldId,
            );
        }

        if (
            dimension &&
            !isFilterRuleInQuery(dimension, filterRule, filters, explore)
        ) {
            return [...acc, filterRule];
        }
        return acc;
    }, []);
};

export const resetRequiredFilterRules = (
    filterGroup: FilterGroup,
    requiredFiltersRef: string[],
): FilterGroup => {
    // Check if the input is a valid filter group
    if (!isFilterGroup(filterGroup)) return filterGroup;

    const filterGroupItems = isAndFilterGroup(filterGroup)
        ? filterGroup.and
        : filterGroup.or;

    // Iterate over each item in the filter group
    const updatedItems = filterGroupItems.map((filterGroupItem) => {
        // If the item is a filter rule, check if its id is not in the required filters reference
        if (
            isFilterRule(filterGroupItem) &&
            !requiredFiltersRef.includes(filterGroupItem.target.fieldId)
        ) {
            // Mark the filter rule as not required
            const newFilterRule: FilterGroupItem = {
                ...filterGroupItem,
                required: false,
            };
            return newFilterRule;
        }
        // If the item is a nested filter group, recursively call the function
        if (isFilterGroup(filterGroupItem)) {
            return resetRequiredFilterRules(
                filterGroupItem,
                requiredFiltersRef,
            );
        }

        return filterGroupItem;
    });

    return {
        ...filterGroup,
        [getFilterGroupItemsPropertyName(filterGroup)]: updatedItems,
    };
};

export type UnmetFilterRequirement =
    | { type: 'single'; filter: DashboardFilterRule }
    | { type: 'group'; groupId: string; filters: DashboardFilterRule[] };

export type FilterRequirementRule = {
    type: 'single' | 'group';
    /**
     * `requiredGroupId` for shared rules; the filter's own id for one-member
     * rules expressed via `required: true`.
     */
    id: string;
    members: DashboardFilterRule[];
};

/**
 * Unified view of filter requirements: every requirement is a rule, a set of
 * filters where at least one must be set. `required: true` is a one-member
 * rule; filters sharing a `requiredGroupId` form one rule. Rules are returned
 * in first-appearance order (dimensions before metrics). `required` wins when
 * hand-authored JSON sets both flags on the same filter.
 */
export const getFilterRequirementRules = (
    dashboardFilters: Pick<DashboardFilters, 'dimensions' | 'metrics'>,
): FilterRequirementRule[] => {
    const filterRules = [
        ...dashboardFilters.dimensions,
        ...dashboardFilters.metrics,
    ];

    const rules: FilterRequirementRule[] = [];
    const groupRulesById = new Map<string, FilterRequirementRule>();
    filterRules.forEach((filterRule) => {
        if (filterRule.required) {
            rules.push({
                type: 'single',
                id: filterRule.id,
                members: [filterRule],
            });
            return;
        }
        if (!filterRule.requiredGroupId) return;

        const existingRule = groupRulesById.get(filterRule.requiredGroupId);
        if (existingRule) {
            existingRule.members.push(filterRule);
            return;
        }
        const rule: FilterRequirementRule = {
            type: 'group',
            id: filterRule.requiredGroupId,
            members: [filterRule],
        };
        groupRulesById.set(filterRule.requiredGroupId, rule);
        rules.push(rule);
    });
    return rules;
};

/**
 * A rule only satisfies a requirement when it actually filters the query:
 * disabled rules and enabled rules with a value-requiring operator and no
 * values (e.g. a stale URL override) are both valueless. Value-less operators
 * like `isNull` / `inTheCurrent` still filter.
 */
export const isValuelessDashboardFilterRule = (
    rule: DashboardFilterRule,
): boolean => rule.disabled === true || isEmptyDashboardFilterRule(rule);

/** A rule is satisfied when any member actually filters the query */
export const isRequirementRuleSatisfied = (
    rule: FilterRequirementRule,
): boolean =>
    rule.members.some((member) => !isValuelessDashboardFilterRule(member));

/**
 * Unmet requirements over dimensions + metrics, derived from
 * `getFilterRequirementRules` so the dashboard lock and the requirement UIs
 * share a single rule derivation.
 */
export const getUnmetFilterRequirements = (
    dashboardFilters: DashboardFilters,
): UnmetFilterRequirement[] =>
    getFilterRequirementRules(dashboardFilters)
        .filter((rule) => !isRequirementRuleSatisfied(rule))
        .map<UnmetFilterRequirement>((rule) =>
            rule.type === 'single'
                ? { type: 'single', filter: rule.members[0] }
                : { type: 'group', groupId: rule.id, filters: rule.members },
        );
