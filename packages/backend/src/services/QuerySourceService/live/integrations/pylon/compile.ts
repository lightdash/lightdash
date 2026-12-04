import {
    DimensionType,
    FilterOperator,
    flattenFilterGroup,
    getItemMap,
    isDimension,
    mergeApiSourceDateRules,
    ParameterError,
    type ApiSourceExplore,
    type Explore,
    type FilterGroup,
    type FilterRule,
    type MetricQuery,
    type SortField,
} from '@lightdash/common';
import {
    getApiName,
    getLiveDateRange,
    getLiveDefinitionName,
    getLiveExplore,
    getLiveExploreApiName,
    refuseLiveQuery,
    splitDateRangeFilter,
    toAbsoluteDateRange,
    type LiveCompiledRequest,
} from '../../sdk';
import { PYLON_CREATED_TIME_FILTERS } from './catalog';
import {
    isPylonCustomFieldColumn,
    readPylonCustomFieldSlug,
    toPylonCustomFieldValueType,
} from './customFields';
import { PYLON_CUSTOM_OBJECT_FILTER_FIELDS } from './customObjects';
import {
    type PylonFilter,
    type PylonFilterLeaf,
    type PylonLocalFilter,
    type PylonRequest,
} from './run';

/** Before Pylon existed, for open-ended date filters. */
const PYLON_EARLIEST_DATE = '2021-01-01';

type PylonKind = PylonRequest['kind'];

/** Each field's name in Pylon's search filters, where it differs. */
const FILTER_FIELDS: Record<PylonKind, Record<string, string>> = {
    issues: {
        title: 'subject',
        type: 'issue_type',
        assignee_email: 'assignee_email',
        resolved_at: 'resolved_at',
        touches: 'number_of_touches',
    },
    accounts: {
        id: 'account_id',
        domain: 'domains',
        last_customer_activity_at: 'last_customer_activity_at',
    },
    contacts: {},
    custom_objects: PYLON_CUSTOM_OBJECT_FILTER_FIELDS,
};

/** Fields whose "is empty" filter is on the ID Pylon stores. */
const SET_FILTER_FIELDS: Record<string, string> = {
    assignee_email: 'assignee_id',
};

const SORT_FIELDS: Record<PylonKind, Record<string, string>> = {
    issues: { created_at: 'created_at', updated_at: 'updated_at' },
    accounts: {
        name: 'name',
        created_at: 'created_at',
        last_customer_activity_at: 'last_customer_activity_at',
    },
    contacts: {},
    custom_objects: {},
};

const DATE_FIELDS = new Set([
    'created_at',
    'updated_at',
    'resolved_at',
    'last_customer_activity_at',
    'last_vendor_activity_at',
]);

const addDay = (isoDate: string) => {
    const date = new Date(`${isoDate}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
};

/** The days a date filter covers, both ends included. */
const toDateRange = (rule: FilterRule, today: string) =>
    toAbsoluteDateRange(
        getLiveDateRange({
            rule,
            defaultDays: 30,
            today,
            earliestDate: PYLON_EARLIEST_DATE,
        }),
        today,
    );

/** Whole UTC days, as Pylon's [start, end) time range. */
const toTimeRange = (
    field: string,
    { startDate, endDate }: { startDate: string; endDate: string },
): PylonFilterLeaf => ({
    field,
    operator: 'time_range',
    values: [`${startDate}T00:00:00Z`, `${addDay(endDate)}T00:00:00Z`],
});

/**
 * The creation days an issue search covers. Pylon reports as it happens, so
 * the default is the last `defaultDays` up to today. An issue is created on
 * or before the day it is updated or resolved, so a filter on those dates
 * covers every creation day up to its end instead.
 */
const getCreatedRange = ({
    createdRule,
    otherDateRules,
    defaultDays,
    today,
}: {
    createdRule: FilterRule | null;
    otherDateRules: FilterRule[];
    defaultDays: number;
    today: string;
}): { startDate: string; endDate: string } => {
    if (createdRule) {
        return toDateRange(createdRule, today);
    }
    if (otherDateRules.length > 0) {
        const endDates = otherDateRules.map(
            (rule) => toDateRange(rule, today).endDate,
        );
        return {
            startDate: PYLON_EARLIEST_DATE,
            endDate: endDates.reduce((min, date) => (date < min ? date : min)),
        };
    }
    return toAbsoluteDateRange(
        { start: { daysAgo: defaultDays - 1 }, end: { daysAgo: 0 } },
        today,
    );
};

const toNumber = (value: unknown, label: string, { signed = false } = {}) => {
    const number = Number(value);
    if (!Number.isFinite(number) || (!signed && number < 0)) {
        throw new ParameterError(
            signed
                ? `${label} must be a number.`
                : `${label} must be a number of 0 or more.`,
        );
    }
    return number;
};

/** Several values of a one-value operator: any of them, or none of them. */
const anyOrNone = (
    leaves: PylonFilterLeaf[],
    isNegative: boolean,
): PylonFilter =>
    leaves.length === 1
        ? leaves[0]
        : { operator: isNegative ? 'and' : 'or', subfilters: leaves };

/** One Pylon filter per rule. Expects a query that passed the shared check. */
const toPylonFilter = (
    kind: PylonKind,
    apiName: string,
    rule: FilterRule,
    { today, isDate, label }: { today: string; isDate: boolean; label: string },
): PylonFilter => {
    const values = (rule.values ?? []).map(String);
    // A custom field is filtered by its slug
    const field =
        readPylonCustomFieldSlug(apiName) ??
        FILTER_FIELDS[kind][apiName] ??
        apiName;
    if (isDate) {
        return toTimeRange(field, toDateRange(rule, today));
    }
    switch (rule.operator) {
        case FilterOperator.EQUALS:
        case FilterOperator.NOT_EQUALS: {
            const isNegative = rule.operator === FilterOperator.NOT_EQUALS;
            if (apiName === 'touches') {
                return anyOrNone(
                    values.map((value) => ({
                        field,
                        operator: 'equals',
                        value: String(toNumber(value, 'Touches')),
                    })),
                    false,
                );
            }
            return {
                field,
                operator: isNegative ? 'not_in' : 'in',
                values: values.map((value) => value.trim()),
            };
        }
        case FilterOperator.INCLUDE:
        case FilterOperator.NOT_INCLUDE: {
            const isNegative = rule.operator === FilterOperator.NOT_INCLUDE;
            return anyOrNone(
                values.map((value) => ({
                    field,
                    operator: isNegative
                        ? 'string_does_not_contain'
                        : 'string_contains',
                    value,
                })),
                isNegative,
            );
        }
        case FilterOperator.NULL:
        case FilterOperator.NOT_NULL:
            return {
                field: SET_FILTER_FIELDS[apiName] ?? field,
                operator:
                    rule.operator === FilterOperator.NULL
                        ? 'is_unset'
                        : 'is_set',
            };
        case FilterOperator.GREATER_THAN:
        case FilterOperator.LESS_THAN:
            return {
                field,
                operator:
                    rule.operator === FilterOperator.GREATER_THAN
                        ? 'greater_than'
                        : 'less_than',
                // Custom number fields can hold negative values
                value: String(
                    toNumber(values[0], label, {
                        signed: isPylonCustomFieldColumn(apiName),
                    }),
                ),
            };
        default:
            throw new ParameterError(
                `"${rule.target.fieldId}" can't use "${rule.operator}" on Pylon.`,
            );
    }
};

/**
 * Filtered here on the rows read: Pylon's first-response search filter
 * measures business hours, not the calendar minutes the column reports.
 */
const FIRST_RESPONSE = 'first_response_minutes';

/**
 * Null checks Pylon's search accepts without applying, so they are also
 * applied here; by the ID Pylon stores.
 */
const LOCAL_NULL_COLUMNS: Record<
    string,
    Extract<PylonLocalFilter, { operator: 'is_null' | 'is_not_null' }>['column']
> = {
    account_id: 'account_id',
    assignee_email: 'assignee_id',
};

const toFirstResponseFilter = (rule: FilterRule): PylonLocalFilter => {
    if (
        rule.operator !== FilterOperator.GREATER_THAN &&
        rule.operator !== FilterOperator.LESS_THAN
    ) {
        throw new ParameterError(
            `"${rule.target.fieldId}" can't use "${rule.operator}" on Pylon.`,
        );
    }
    return {
        column: FIRST_RESPONSE,
        operator:
            rule.operator === FilterOperator.GREATER_THAN
                ? 'greater_than'
                : 'less_than',
        value: toNumber(rule.values?.[0], 'First response'),
    };
};

/** The filter a rule needs on the rows read, if any. */
const toLocalFilter = (
    apiName: string,
    rule: FilterRule,
): PylonLocalFilter | null => {
    if (apiName === FIRST_RESPONSE) return toFirstResponseFilter(rule);
    const nullColumn = LOCAL_NULL_COLUMNS[apiName];
    if (
        nullColumn &&
        (rule.operator === FilterOperator.NULL ||
            rule.operator === FilterOperator.NOT_NULL)
    ) {
        return {
            column: nullColumn,
            operator:
                rule.operator === FilterOperator.NULL
                    ? 'is_null'
                    : 'is_not_null',
        };
    }
    return null;
};

const NO_VALUE_OPERATORS = [FilterOperator.NULL, FilterOperator.NOT_NULL];

/** Rules that filter: enabled, with values unless they check for empty. */
const getFilteringRules = (group: FilterGroup | undefined): FilterRule[] =>
    (group ? flattenFilterGroup(group) : []).filter(
        (rule) =>
            !rule.disabled &&
            (NO_VALUE_OPERATORS.includes(rule.operator) ||
                (rule.values ?? []).length > 0),
    );

/** Pylon sorts by one field it knows; any other order is ours. */
const toSort = (
    kind: PylonKind,
    sorts: SortField[],
    apiName: (fieldId: string) => string,
): Pick<PylonRequest, 'sort'> & { localSorts: SortField[] } => {
    const [first, ...others] = sorts;
    if (!first) {
        return kind === 'issues'
            ? { sort: { field: 'created_at', order: 'desc' }, localSorts: [] }
            : { localSorts: [] };
    }
    const field =
        others.length === 0
            ? SORT_FIELDS[kind][apiName(first.fieldId)]
            : undefined;
    return field
        ? {
              sort: { field, order: first.descending ? 'desc' : 'asc' },
              localSorts: [],
          }
        : { localSorts: sorts };
};

/** What an explore searches: a fixed kind, or a custom object type by its slug. */
const toKind = (explore: Explore): Pick<PylonRequest, 'kind' | 'type'> => {
    const name = getLiveDefinitionName(explore);
    if (name === 'issues' || name === 'accounts' || name === 'contacts') {
        return { kind: name };
    }
    const type = getLiveExploreApiName(explore);
    if (type !== null) {
        return { kind: 'custom_objects', type };
    }
    throw new ParameterError(`"${explore.name}" isn't a Pylon explore.`);
};

/**
 * Compiles a metric query on a Pylon explore into one search. Issues always
 * search a range of creation days: the last 30 up to today without a date
 * filter. `today` is in UTC, the time zone Pylon reports in.
 */
const CREATED_TIME = 'created_time';

// A value's time of day, when it has one
const TIME_OF_DAY = /[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)/;

/** Whether a filter value names a moment other than the start of a day. */
const hasTimeOfDay = (value: unknown) => {
    const text = value instanceof Date ? value.toISOString() : String(value);
    const time = TIME_OF_DAY.exec(text)?.[1];
    return time !== undefined && /[1-9]/.test(time);
};

/**
 * Filters on Created time as the Created range Pylon searches by: the same
 * moment at day grain. Merged with any Created filter into one range, and
 * refused when they don't make one.
 */
const toCreatedRange = (
    apiSource: ApiSourceExplore,
    metricQuery: MetricQuery,
    createdFieldId: string,
): FilterGroup | undefined => {
    const group = metricQuery.filters.dimensions;
    const createdTimeId = Object.keys(apiSource.fields).find(
        (fieldId) => apiSource.fields[fieldId].apiName === CREATED_TIME,
    );
    if (
        !group ||
        createdTimeId === undefined ||
        !flattenFilterGroup(group).some(
            (rule) => !rule.disabled && rule.target.fieldId === createdTimeId,
        )
    ) {
        return group;
    }
    const timed = flattenFilterGroup(group).find(
        (rule) =>
            !rule.disabled &&
            rule.target.fieldId === createdTimeId &&
            (rule.values ?? []).some(hasTimeOfDay),
    );
    const partDay = flattenFilterGroup(group).find(
        (rule) =>
            !rule.disabled &&
            rule.target.fieldId === createdTimeId &&
            !PYLON_CREATED_TIME_FILTERS.includes(rule.operator),
    );
    if (partDay) {
        throw refuseLiveQuery(
            'live_source.refused.date_operator',
            'Pylon searches Created time by whole days, so a filter that splits a day, such as "after", "on or before", "equals" or "between" a moment, can\'t run. Use "in the last", "in the current", "on or after" or "before" a date.',
        );
    }
    if (timed) {
        throw refuseLiveQuery(
            'live_source.refused.date_grain',
            'Pylon searches Created time by whole days, so a time of day would be ignored. Filter by a date without a time, such as 2026-11-01.',
        );
    }
    // The shared check allows only a top-level AND group here
    const items = 'and' in group ? group.and : (group.or ?? []);
    const retargeted: MetricQuery = {
        ...metricQuery,
        filters: {
            ...metricQuery.filters,
            dimensions: {
                id: group.id,
                and: items.map((item) =>
                    'target' in item && item.target.fieldId === createdTimeId
                        ? { ...item, target: { fieldId: createdFieldId } }
                        : item,
                ),
            },
        },
    };
    const merged = mergeApiSourceDateRules(apiSource, retargeted).filters
        .dimensions;
    const createdRules = merged
        ? flattenFilterGroup(merged).filter(
              (rule) =>
                  !rule.disabled && rule.target.fieldId === createdFieldId,
          )
        : [];
    if (createdRules.length > 1) {
        throw refuseLiveQuery(
            'live_source.refused.date_range',
            "Created time and Created filter the same day range on Pylon, and these filters don't make one range. Filter Created once.",
        );
    }
    return merged;
};

export const compilePylonQuery = ({
    explore,
    metricQuery,
    today,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    today: string;
}): LiveCompiledRequest => {
    const { kind, type } = toKind(explore);
    const apiSource = getLiveExplore(explore);
    const apiName = (fieldId: string) => getApiName(apiSource, fieldId);
    const itemsMap = getItemMap(explore);
    const dimensionOf = (fieldId: string) => {
        const item = itemsMap[fieldId];
        return item && isDimension(item) ? item : undefined;
    };
    const labelOf = (fieldId: string) =>
        dimensionOf(fieldId)?.label ?? apiName(fieldId);
    // Fixed date fields, and custom fields of a date type
    const isDateField = (fieldId: string) =>
        DATE_FIELDS.has(apiName(fieldId)) ||
        (readPylonCustomFieldSlug(apiName(fieldId)) !== null &&
            dimensionOf(fieldId)?.type === DimensionType.DATE);
    // Typed custom fields asked for, so the run reads them as their type
    const customFieldTypes = Object.fromEntries(
        metricQuery.dimensions.flatMap((fieldId) => {
            const dimensionType = dimensionOf(fieldId)?.type;
            const valueType =
                readPylonCustomFieldSlug(apiName(fieldId)) !== null &&
                dimensionType
                    ? toPylonCustomFieldValueType(dimensionType)
                    : null;
            return valueType ? [[apiName(fieldId), valueType]] : [];
        }),
    );
    const { dateRange } = apiSource;
    const dimensionFilters = dateRange
        ? toCreatedRange(apiSource, metricQuery, dateRange.fieldId)
        : metricQuery.filters.dimensions;
    const { dateRule, otherFilters } = dateRange
        ? splitDateRangeFilter(dimensionFilters, dateRange.fieldId)
        : { dateRule: null, otherFilters: dimensionFilters };
    const rules = getFilteringRules(otherFilters);
    const isFirstResponse = (rule: FilterRule) =>
        apiName(rule.target.fieldId) === FIRST_RESPONSE;
    // Only issue search needs filters applied on the rows read
    const localFilters =
        kind === 'issues'
            ? rules.flatMap(
                  (rule) =>
                      toLocalFilter(apiName(rule.target.fieldId), rule) ?? [],
              )
            : [];
    // Only rules ANDed at the top bound every row's dates
    const topLevelRules =
        otherFilters && 'and' in otherFilters
            ? otherFilters.and.filter(
                  (item): item is FilterRule => 'target' in item,
              )
            : [];
    const otherDateRules = getFilteringRules({
        id: 'dates',
        and: topLevelRules,
    }).filter((rule) => DATE_FIELDS.has(apiName(rule.target.fieldId)));
    const filters: PylonFilter[] = [
        ...(dateRange
            ? [
                  toTimeRange(
                      apiName(dateRange.fieldId),
                      getCreatedRange({
                          createdRule: dateRule,
                          otherDateRules,
                          defaultDays: dateRange.defaultDays,
                          today,
                      }),
                  ),
              ]
            : []),
        // Null checks go to Pylon too, to read fewer rows if it applies them
        ...rules
            .filter((rule) => !isFirstResponse(rule))
            .map((rule) =>
                toPylonFilter(kind, apiName(rule.target.fieldId), rule, {
                    today,
                    isDate: isDateField(rule.target.fieldId),
                    label: labelOf(rule.target.fieldId),
                }),
            ),
    ];
    const { localSorts, ...sort } = toSort(kind, metricQuery.sorts, apiName);
    const request: PylonRequest = {
        kind,
        ...(type !== undefined ? { type } : {}),
        filters,
        columns: metricQuery.dimensions.map(apiName),
        ...(Object.keys(customFieldTypes).length > 0
            ? { customFieldTypes }
            : {}),
        ...(localFilters.length > 0 ? { localFilters } : {}),
        ...sort,
    };
    return { query: JSON.stringify(request), localSorts };
};
