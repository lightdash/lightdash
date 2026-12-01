import { type AnyType } from './any';
import { type DimensionType } from './field';

export enum FilterType {
    STRING = 'string',
    NUMBER = 'number',
    DATE = 'date',
    BOOLEAN = 'boolean',
}

export enum FilterOperator {
    NULL = 'isNull',
    NOT_NULL = 'notNull',
    EQUALS = 'equals',
    NOT_EQUALS = 'notEquals',
    STARTS_WITH = 'startsWith',
    ENDS_WITH = 'endsWith',
    INCLUDE = 'include',
    NOT_INCLUDE = 'doesNotInclude',
    LESS_THAN = 'lessThan',
    LESS_THAN_OR_EQUAL = 'lessThanOrEqual',
    GREATER_THAN = 'greaterThan',
    GREATER_THAN_OR_EQUAL = 'greaterThanOrEqual',
    IN_THE_PAST = 'inThePast',
    NOT_IN_THE_PAST = 'notInThePast',
    IN_THE_NEXT = 'inTheNext',
    IN_THE_CURRENT = 'inTheCurrent',
    NOT_IN_THE_CURRENT = 'notInTheCurrent',
    IN_BETWEEN = 'inBetween',
    NOT_IN_BETWEEN = 'notInBetween',
    IN_PERIOD_TO_DATE = 'inPeriodToDate',
}

/**
 * Date filter operators whose boundaries are relative to "now" and therefore
 * must be evaluated at query time, not baked in at compile time.
 */
const RELATIVE_DATE_FILTER_OPERATORS: ReadonlySet<FilterOperator> = new Set([
    FilterOperator.IN_THE_PAST,
    FilterOperator.NOT_IN_THE_PAST,
    FilterOperator.IN_THE_NEXT,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.NOT_IN_THE_CURRENT,
    FilterOperator.IN_PERIOD_TO_DATE,
]);

export const isRelativeDateFilterOperator = (
    operator: FilterOperator,
): boolean => RELATIVE_DATE_FILTER_OPERATORS.has(operator);

export type BaseFilterRule<O = FilterOperator, V = unknown> = {
    /** Unique identifier for the filter rule */
    id: string;
    /** Filter operator */
    operator: O;
    /** Values to filter by */
    values?: V[];
    /**
     * For the `equals` operator on string fields, also match rows where the
     * field is null (compiles to `field IN (...) OR field IS NULL`). Lets users
     * combine null with selected values in a single "is" rule.
     */
    includeNull?: boolean;
};

export enum UnitOfTime {
    milliseconds = 'milliseconds',
    seconds = 'seconds',
    minutes = 'minutes',
    hours = 'hours',
    days = 'days',
    weeks = 'weeks',
    months = 'months',
    quarters = 'quarters',
    years = 'years',
}

export const getUnitsOfTimeGreaterOrEqual = (
    unit: UnitOfTime,
): UnitOfTime[] => {
    const unitsInOrder: UnitOfTime[] = [
        UnitOfTime.milliseconds,
        UnitOfTime.seconds,
        UnitOfTime.minutes,
        UnitOfTime.hours,
        UnitOfTime.days,
        UnitOfTime.weeks,
        UnitOfTime.months,
        UnitOfTime.quarters,
        UnitOfTime.years,
    ];
    const index = unitsInOrder.indexOf(unit);
    if (index === -1) {
        // return the original array if the unit is not found
        return unitsInOrder;
    }
    return unitsInOrder.slice(index);
};

/** "To date" bounds only narrow units coarser than a day */
export const unitOfTimeSupportsToDate = (unit: UnitOfTime): boolean =>
    getUnitsOfTimeGreaterOrEqual(UnitOfTime.weeks).includes(unit);

export type CurrentPeriodBounds = { toDate: boolean; excludeToday: boolean };

export const getCurrentPeriodBounds = (
    settings: DateFilterSettings | undefined,
): CurrentPeriodBounds => {
    const toDate =
        settings?.toDate === true &&
        unitOfTimeSupportsToDate(settings.unitOfTime ?? UnitOfTime.days);
    return { toDate, excludeToday: toDate && settings?.excludeToday === true };
};

export type FieldTarget = {
    /** Field ID to filter on */
    fieldId: string;
};

export interface FilterRule<
    O = FilterOperator,
    T = FieldTarget,
    V = AnyType,
    S = AnyType,
> extends BaseFilterRule<O, V> {
    /** Unique identifier for the filter */
    id: string;
    /** Target field for the filter */
    target: T;
    /** Additional settings for date/time filters */
    settings?: S;
    /** Whether this filter is disabled */
    disabled?: boolean;
    /** Whether this filter is required */
    required?: boolean;
    /**
     * Overrides the field/explore case-sensitivity for this rule only.
     * Used by internal features like autocomplete search that must always
     * match case-insensitively regardless of the field's configured setting.
     */
    caseSensitive?: boolean;
}

/** Filter rule for metrics, targeting fields by reference */
export interface MetricFilterRule extends FilterRule<
    FilterOperator,
    {
        /** Field reference to filter on (e.g., 'table_name.field_name') */ fieldRef: string;
    }
> {}

type JoinModelRequiredFilterTarget = {
    fieldRef: string;
    tableName: string;
};

export interface JoinModelRequiredFilterRule extends FilterRule<
    FilterOperator,
    JoinModelRequiredFilterTarget
> {}

export type ModelRequiredFilterRule =
    | MetricFilterRule // Keeping backwards compatibility with existing filters
    | JoinModelRequiredFilterRule;

export const isJoinModelRequiredFilter = (
    filter: ModelRequiredFilterRule,
): filter is JoinModelRequiredFilterRule => 'tableName' in filter.target;

export type DashboardFieldTarget = {
    fieldId: string;
    tableName: string;
    isSqlColumn?: boolean; // If true, fieldId is a SQL column name and tableName is redundant
    fallbackType?: DimensionType; // Used to infer filter type when field/column is not available
};

export const isDashboardFieldTarget = (
    target: unknown,
): target is DashboardFieldTarget =>
    target !== null &&
    typeof target === 'object' &&
    'fieldId' in target &&
    'tableName' in target;

export type DashboardSourceFieldTarget = { fieldId: string; tableName: string };

// Index-signature literal, not an intersection or Record: see DashboardTileTargets
export type DashboardTileFieldTarget = {
    fieldId: string;
    tableName: string;
    isSqlColumn?: boolean;
    fallbackType?: DimensionType;
    /** Merged-chart tiles: per source id, its field or false; unlisted sources match by field */
    sources?: { [sourceId: string]: DashboardSourceFieldTarget | false };
};

// DashboardFieldTarget stays listed so the API schema keeps it in the union
export type DashboardTileTarget =
    | DashboardTileFieldTarget
    | DashboardFieldTarget
    | false;

export const getDashboardTileSources = (
    target: DashboardTileTarget | undefined,
): DashboardTileFieldTarget['sources'] =>
    target && 'sources' in target ? target.sources : undefined;

export const hasDashboardTileSources = (target: DashboardTileTarget): boolean =>
    Object.keys(getDashboardTileSources(target) ?? {}).length > 0;

/** Per-source fields belong to the tile's field: kept only while it stays the same. */
export const keepDashboardTileSources = <T extends DashboardTileFieldTarget>(
    current: DashboardTileTarget | undefined,
    next: T,
): T =>
    current &&
    hasDashboardTileSources(current) &&
    next.sources === undefined &&
    current.fieldId === next.fieldId &&
    current.tableName === next.tableName
        ? { ...next, sources: getDashboardTileSources(current) }
        : next;

/** Rule targets never carry per-source fields. */
export const toDashboardFieldTarget = ({
    sources,
    ...target
}: DashboardTileFieldTarget): DashboardFieldTarget => target;

/**
 * Deliberately an index-signature literal, not `Record<string, ...>`. When
 * TSOA first resolves `Record<string, DashboardTileTarget>` inside a mapped
 * type (e.g. `Omit<DashboardFilterRule, 'id'>` in content-as-code types), it
 * caches an EMPTY model under the shared `Record_string.DashboardTileTarget_`
 * name, and request validation then strips every tileTargets entry from
 * bodies — silently breaking dashboard filters on SQL chart tiles. The
 * index-signature form resolves correctly in every context.
 */
export type DashboardTileTargets = {
    [tileUuid: string]: DashboardTileTarget;
};

export type DashboardFilterRule<
    O = FilterOperator,
    T extends DashboardFieldTarget = DashboardFieldTarget,
    V = AnyType,
    S = AnyType,
> = FilterRule<O, T, V, S> & {
    tileTargets?: DashboardTileTargets;
    label: undefined | string;
    singleValue?: boolean;
    /**
     * Dashboard filters sharing a requiredGroupId form an "any-one required"
     * group: the dashboard is locked until at least one member has a value.
     */
    requiredGroupId?: string;
    /**
     * Tab UUIDs where this filter is locked. When the active tab is in this
     * list, viewers see the filter but cannot change it, and URL / embed
     * filter overrides targeting the same field are ignored on that tab.
     * Empty or omitted means the filter is not locked anywhere.
     */
    lockedTabUuids?: string[];
    /** Id of a DashboardConfig.controlSections entry; unsectioned if absent or dangling. */
    sectionId?: string;
};

export type FilterDashboardToRule = DashboardFilterRule & {
    target: {
        fieldName: string;
    };
};

export type DashboardFilterRuleOverride = Omit<
    DashboardFilterRule,
    | 'tileTargets'
    | 'lockedTabUuids'
    | 'required'
    | 'requiredGroupId'
    | 'sectionId'
>;

export type DateFilterSettings = {
    /** Original field before a dashboard tile target override. */
    sourceTarget?: DashboardFieldTarget;
    /** Calendar period selected on a coarser dashboard source field. */
    selectedPeriod?:
        | UnitOfTime.weeks
        | UnitOfTime.months
        | UnitOfTime.quarters
        | UnitOfTime.years;
    /** Time unit for relative date filters */
    unitOfTime?: UnitOfTime;
    /** For date filters, whether to include completed periods */
    completed?: boolean;
    /** For "in the current" filters, end the range at today instead of the end of the period */
    toDate?: boolean;
    /** With `toDate`, end the range at yesterday instead of today. Ignored unless `toDate` is true */
    excludeToday?: boolean;
};

export type DateFilterRule = FilterRule<
    FilterOperator,
    unknown,
    AnyType,
    DateFilterSettings
>;

export const isDateFilterRule = (
    filter: FilterRule<FilterOperator, FieldTarget | unknown, AnyType, AnyType>,
): filter is DateFilterRule =>
    'unitOfTime' in (filter.settings || {}) ||
    'selectedPeriod' in (filter.settings || {}) ||
    'completed' in (filter.settings || {}) ||
    'toDate' in (filter.settings || {});

export type FilterGroupItem = FilterGroup | FilterRule;

export type OrFilterGroup = {
    /** Unique identifier for the filter group */
    id: string;
    /** Array of filters or nested groups combined with OR logic */
    or: Array<FilterGroupItem>;
};

export type AndFilterGroup = {
    /** Unique identifier for the filter group */
    id: string;
    /** Array of filters or nested groups combined with AND logic */
    and: Array<FilterGroupItem>;
};

export type FilterGroup = OrFilterGroup | AndFilterGroup;

export type Filters = {
    /** Dimension filter group */
    dimensions?: FilterGroup;
    /** Metric filter group */
    metrics?: FilterGroup;
    /** Table calculation filter group */
    tableCalculations?: FilterGroup;
};

export type DashboardFilters = {
    dimensions: DashboardFilterRule[];
    metrics: DashboardFilterRule[];
    tableCalculations: DashboardFilterRule[];
};

export type DashboardFiltersFromSearchParam = {
    dimensions: (Omit<DashboardFilterRule, 'tileTargets'> & {
        tileTargets?: (string | DashboardTileTargets)[];
    })[];
    metrics: (Omit<DashboardFilterRule, 'tileTargets'> & {
        tileTargets?: (string | DashboardTileTargets)[];
    })[];
    tableCalculations: (Omit<DashboardFilterRule, 'tileTargets'> & {
        tileTargets?: (string | DashboardTileTargets)[];
    })[];
};

/* Utils */

export const isOrFilterGroup = (
    value: FilterGroupItem,
): value is OrFilterGroup => 'or' in value;

export const isAndFilterGroup = (
    value: FilterGroupItem,
): value is AndFilterGroup => 'and' in value;

export const isFilterGroup = (value: FilterGroupItem): value is FilterGroup =>
    isOrFilterGroup(value) || isAndFilterGroup(value);

export const isFilterRule = (
    value: BaseFilterRule | FilterGroupItem,
): value is FilterRule =>
    'id' in value && 'target' in value && 'operator' in value;

export const isFilterTarget = (value: unknown): value is FieldTarget =>
    !!value && typeof value === 'object' && 'fieldId' in value;

export const isMetricFilterTarget = (
    value: unknown,
): value is { fieldRef: string } =>
    !!value && typeof value === 'object' && 'fieldRef' in value;

export const flattenFilterGroup = (filterGroup: FilterGroup): FilterRule[] => {
    // Explicitly checking for undefined filter groups (and || or), saved filter group somehow was undefined when saving
    const groupItems: FilterGroupItem[] | undefined = isAndFilterGroup(
        filterGroup,
    )
        ? filterGroup.and
        : filterGroup.or;

    return (groupItems || []).flatMap((item) => {
        if (isFilterGroup(item)) {
            return flattenFilterGroup(item);
        }

        return [item];
    });
};

export const getFilterRules = (filters: Filters): FilterRule[] => {
    const rules: FilterRule[] = [];

    if (filters.dimensions) {
        rules.push(...flattenFilterGroup(filters.dimensions));
    }
    if (filters.metrics) {
        rules.push(...flattenFilterGroup(filters.metrics));
    }
    if (filters.tableCalculations) {
        rules.push(...flattenFilterGroup(filters.tableCalculations));
    }
    return rules;
};

export const updateFieldIdInFilterGroupItem = (
    filterGroupItem: FilterGroupItem,
    previousName: string,
    newName: string,
): void => {
    if (isFilterGroup(filterGroupItem)) {
        // eslint-disable-next-line @typescript-eslint/no-use-before-define
        updateFieldIdInFilters(filterGroupItem, previousName, newName);
    } else if (filterGroupItem.target.fieldId === previousName) {
        // eslint-disable-next-line no-param-reassign
        filterGroupItem.target.fieldId = newName;
    }
};

export const updateFieldIdInFilters = (
    filterGroup: FilterGroup | undefined,
    previousName: string,
    newName: string,
): void => {
    if (filterGroup) {
        if (isOrFilterGroup(filterGroup)) {
            filterGroup.or.forEach((item) =>
                updateFieldIdInFilterGroupItem(item, previousName, newName),
            );
        } else if (isAndFilterGroup(filterGroup)) {
            filterGroup.and.forEach((item) =>
                updateFieldIdInFilterGroupItem(item, previousName, newName),
            );
        }
    }
};

export const removeFieldFromFilterGroup = (
    filterGroup: FilterGroup | undefined,
    fieldId: string,
): FilterGroup | undefined => {
    if (!filterGroup) {
        return undefined;
    }

    const removeFiltersGroupItems = (
        items: FilterGroupItem[],
    ): FilterGroupItem[] =>
        items.reduce<FilterGroupItem[]>((acc, item) => {
            if (isFilterGroup(item)) {
                const updatedGroup = removeFieldFromFilterGroup(item, fieldId); // remove field from filter groups recursively
                if (updatedGroup) {
                    acc.push(updatedGroup);
                }
            } else if (item.target.fieldId !== fieldId) {
                // keep filter rule if fieldId does not match
                acc.push(item);
            }
            return acc;
        }, []);

    if (isOrFilterGroup(filterGroup)) {
        const updatedItems = removeFiltersGroupItems(filterGroup.or);
        if (updatedItems.length === 0) {
            return undefined;
        }
        return {
            ...filterGroup,
            or: updatedItems,
        };
    }
    const updatedItems = removeFiltersGroupItems(filterGroup.and);
    if (updatedItems.length === 0) {
        return undefined;
    }
    return {
        ...filterGroup,
        and: updatedItems,
    };
};

type DashboardDimensionOverrideMatch = {
    savedFilterIndex: number;
    overrideIndex: number;
};

export const getDashboardDimensionOverrideMatches = (
    savedFilters: DashboardFilterRule[],
    overrides: DashboardFilterRuleOverride[],
): DashboardDimensionOverrideMatch[] => {
    const savedIds = new Set(savedFilters.map(({ id }) => id));
    const appliedOverrideIds = new Set<string>();

    return savedFilters.reduce<DashboardDimensionOverrideMatch[]>(
        (matches, savedFilter, savedFilterIndex) => {
            const exactMatchIndex = overrides.findIndex(
                ({ id }) => id === savedFilter.id,
            );
            const overrideIndex =
                exactMatchIndex >= 0
                    ? exactMatchIndex
                    : overrides.findIndex(
                          (override) =>
                              !savedIds.has(override.id) &&
                              !appliedOverrideIds.has(override.id) &&
                              override.target.fieldId ===
                                  savedFilter.target.fieldId &&
                              override.target.tableName ===
                                  savedFilter.target.tableName,
                      );

            if (overrideIndex >= 0) {
                appliedOverrideIds.add(overrides[overrideIndex].id);
                matches.push({ savedFilterIndex, overrideIndex });
            }

            return matches;
        },
        [],
    );
};

export const applyDimensionOverrides = (
    dashboardFilters: DashboardFilters,
    overrides: DashboardFilters | DashboardFilterRule[],
) => {
    const overrideArray =
        overrides instanceof Array ? overrides : overrides.dimensions;
    const matches = getDashboardDimensionOverrideMatches(
        dashboardFilters.dimensions,
        overrideArray,
    );
    const overrideIndexBySavedFilterIndex = new Map(
        matches.map(({ savedFilterIndex, overrideIndex }) => [
            savedFilterIndex,
            overrideIndex,
        ]),
    );
    const savedIds = new Set(dashboardFilters.dimensions.map((d) => d.id));
    const appliedOverrideIds = new Set(
        matches.map(({ overrideIndex }) => overrideArray[overrideIndex].id),
    );

    const overriddenDimensions = dashboardFilters.dimensions.map(
        (dimension, savedFilterIndex) => {
            const overrideIndex =
                overrideIndexBySavedFilterIndex.get(savedFilterIndex);
            if (overrideIndex === undefined) return dimension;

            const override = overrideArray[overrideIndex];
            return {
                ...override,
                // The saved dashboard owns identity, tile targeting, lock
                // state and requirement flags; the override only carries
                // value/operator. Forcing the id re-homes a field-matched
                // override onto the saved filter.
                id: dimension.id,
                tileTargets: dimension.tileTargets,
                lockedTabUuids: dimension.lockedTabUuids,
                required: dimension.required,
                requiredGroupId: dimension.requiredGroupId,
                sectionId: dimension.sectionId,
            };
        },
    );

    // Append overrides that matched no saved filter by id or field. Strip
    // requirement flags: like the matched branch above, overrides cannot
    // assert requirement metadata, so a stale or crafted rule can't inject
    // a required filter or satisfy a group.
    const newDimensions = overrideArray
        .filter((o) => !savedIds.has(o.id) && !appliedOverrideIds.has(o.id))
        .map((o) => ({
            ...o,
            required: undefined,
            requiredGroupId: undefined,
            sectionId: undefined,
        }));
    overriddenDimensions.push(...newDimensions);

    return overriddenDimensions;
};

export const applyMetricOverrides = (
    dashboardFilters: DashboardFilters,
    overrides: DashboardFilters | DashboardFilterRule[],
) => {
    const overrideArray =
        overrides instanceof Array ? overrides : overrides.metrics;

    // Match by id only; unmatched metric overrides are never appended.
    return dashboardFilters.metrics.map((metric) => {
        const override = overrideArray.find((o) => o.id === metric.id);
        if (override) {
            return {
                ...override,
                // Same ownership contract as applyDimensionOverrides: the
                // saved dashboard owns tile targeting, lock state and
                // requirement flags; the override only carries value/operator.
                tileTargets: metric.tileTargets,
                lockedTabUuids: metric.lockedTabUuids,
                required: metric.required,
                requiredGroupId: metric.requiredGroupId,
                sectionId: metric.sectionId,
            };
        }
        return metric;
    });
};

export const isDashboardFilterRule = (
    value: BaseFilterRule,
): value is DashboardFilterRule =>
    isFilterRule(value) && 'tableName' in value.target;

export enum FilterGroupOperator {
    and = 'and',
    or = 'or',
}

export const convertDashboardFiltersToFilters = (
    dashboardFilters: DashboardFilters,
): Filters => {
    const { dimensions, metrics, tableCalculations } = dashboardFilters;
    const filters: Filters = {};
    if (dimensions.length > 0) {
        filters.dimensions = {
            id: 'dashboard_dimension_filters',
            and: dimensions.map((dimension) => dimension),
        };
    }
    if (metrics.length > 0) {
        filters.metrics = {
            id: 'dashboard_dimension_metrics',
            and: metrics.map((metric) => metric),
        };
    }
    if (tableCalculations.length > 0) {
        filters.tableCalculations = {
            id: 'dashboard_tablecalculation_filters',
            and: tableCalculations.map((tableCalculation) => tableCalculation),
        };
    }
    return filters;
};

const isDashboardTileTargetFilterOverride = (
    filter: string | Record<string, DashboardTileTarget>,
): filter is Record<string, DashboardTileTarget> =>
    typeof filter === 'object' || typeof filter === 'boolean';

export const convertDashboardFiltersParamToDashboardFilters = (
    dashboardFilters: DashboardFiltersFromSearchParam,
): DashboardFilters =>
    Object.entries(dashboardFilters).reduce(
        (result, [key, value]) => ({
            ...result,
            [key]: value.map((f) => ({
                ...f,
                ...(f.tileTargets && {
                    tileTargets: f.tileTargets.reduce<
                        Record<string, DashboardTileTarget>
                    >((tileTargetsResult, tileTarget) => {
                        const targetName = Object.keys(tileTarget)[0];
                        const targetValue = Object.values(tileTarget)[0];
                        if (isDashboardTileTargetFilterOverride(tileTarget)) {
                            return {
                                ...tileTargetsResult,
                                ...{ [targetName]: targetValue },
                            };
                        }
                        return tileTargetsResult;
                    }, {}),
                }),
            })),
        }),
        { dimensions: [], metrics: [], tableCalculations: [] },
    );

export const compressDashboardFiltersToParam = (
    dashboardFilters: DashboardFilters,
): DashboardFiltersFromSearchParam =>
    Object.entries(dashboardFilters).reduce(
        (result, [key, value]) => ({
            ...result,
            [key]: value.map((f) => ({
                ...f,
                ...(f.tileTargets && {
                    tileTargets: Object.entries(f.tileTargets).reduce(
                        (
                            tileTargetsResult: Array<{
                                [tile: string]: DashboardTileTarget;
                            }>,
                            [tileTargetKey, tileTargetValue],
                        ) => {
                            // If the filter is not disabled for this tile
                            // AND the table and field match, we omit it.
                            // The filter will be automatically applied there
                            if (
                                tileTargetValue !== false &&
                                isDashboardFieldTarget(tileTargetValue) &&
                                !hasDashboardTileSources(tileTargetValue) &&
                                tileTargetValue.fieldId === f.target.fieldId &&
                                tileTargetValue.tableName === f.target.tableName
                            ) {
                                return tileTargetsResult;
                            }

                            return [
                                ...tileTargetsResult,
                                {
                                    [tileTargetKey]: tileTargetValue,
                                },
                            ];
                        },
                        [],
                    ),
                }),
            })),
        }),
        { dimensions: [], metrics: [], tableCalculations: [] },
    );

export const isFilterRuleDefinedForFieldId = (
    filterGroup: FilterGroup,
    fieldId: string,
    isInterval: boolean = false,
): boolean => {
    // Check if the filter group is an 'and' or 'or' group
    const filterGroupItems = isAndFilterGroup(filterGroup)
        ? filterGroup.and
        : filterGroup.or;

    // If the item is a filter rule, check if its id matches the provided filter rule id
    const isMatchingFieldId = (item: FilterGroupItem) => {
        if (!isFilterGroup(item)) {
            // If the item is not a filter group, check if it matches the fieldId
            return isInterval
                ? item.target.fieldId.startsWith(fieldId)
                : item.target.fieldId === fieldId;
        }
        return false;
    };
    const isFilterRulePresent = (
        item: OrFilterGroup | AndFilterGroup | FilterRule,
    ): boolean => {
        if (isMatchingFieldId(item)) {
            return true;
        }
        if (isFilterGroup(item)) {
            // If the item is a filter group, recursively check its items
            return isFilterRuleDefinedForFieldId(item, fieldId, isInterval);
        }
        return false;
    };
    // If the filter rule was not found in the filter group, return false
    return filterGroupItems.some(isFilterRulePresent);
};

/**
 * Type tracking time-based filter overrides using an external map instead of modifying filter rules
 * Maps dashboard filter rule IDs to their override configurations
 */
export type TimeBasedOverrideMap = Record<
    string,
    {
        baseTimeDimensionName: string;
        fieldsToChange: string[];
    }
>;
