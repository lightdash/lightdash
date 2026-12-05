import {
    DimensionType,
    FilterOperator,
    getItemId,
    getItemLabelWithoutTableName,
    getItemMap,
    isAndFilterGroup,
    isDimension,
    isFilterGroup,
    isMetric,
    JoinRelationship,
    MetricType,
    ParameterError,
    UnitOfTime,
    type Explore,
    type FilterGroup,
    type FilterGroupItem,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import {
    getApiName,
    getLiveDateRange,
    getLiveDefinitionName,
    getLiveExplore,
    getLiveExploreApiName,
    refuseLiveQuery,
    toAbsoluteDateRange,
    toFieldCombinationIssue,
    toLiveQueryError,
    type LiveCompiledRequest,
} from '../../sdk';
import { findSalesforceObject, toSalesforceObject } from './api';
import {
    parseSalesforceExpression,
    type SalesforceColumnType,
    type SalesforceCondition,
    type SalesforceFilter,
    type SalesforceRequest,
    type SalesforceValueType,
} from './soql';

// Placeholder for the open side of a one-sided date filter; never sent
const EARLIEST_DATE = '1900-01-01';

const COLUMN_TYPE: Partial<Record<DimensionType, SalesforceColumnType>> = {
    [DimensionType.STRING]: 'string',
    [DimensionType.NUMBER]: 'number',
    [DimensionType.BOOLEAN]: 'boolean',
    [DimensionType.DATE]: 'date',
    [DimensionType.TIMESTAMP]: 'timestamp',
};

const addDays = (isoDate: string, days: number) => {
    const date = new Date(`${isoDate}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
};

const addMonths = (isoDate: string, months: number) => {
    const date = new Date(`${isoDate}T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + months);
    return date.toISOString().slice(0, 10);
};

/** The last day of the current period, which may be in the future. */
const getCurrentPeriodEnd = (rule: FilterRule, start: string) => {
    const settings: { unitOfTime?: UnitOfTime } = rule.settings ?? {};
    switch (settings.unitOfTime ?? UnitOfTime.days) {
        case UnitOfTime.weeks:
            return addDays(start, 6);
        case UnitOfTime.months:
            return addDays(addMonths(start, 1), -1);
        case UnitOfTime.quarters:
            return addDays(addMonths(start, 3), -1);
        case UnitOfTime.years:
            return addDays(addMonths(start, 12), -1);
        default:
            return start;
    }
};

/**
 * A date filter as `field >= start AND field < day after end`. Dates in
 * Salesforce can be in the future (a close date), so "after" and "this
 * quarter" don't stop at today. Date and time fields compare in UTC.
 */
const toDateConditions = (
    rule: FilterRule,
    field: string,
    valueType: 'date' | 'datetime',
    today: string,
): SalesforceCondition[] => {
    const { startDate, endDate } = toAbsoluteDateRange(
        getLiveDateRange({
            rule,
            defaultDays: 30,
            today,
            earliestDate: EARLIEST_DATE,
        }),
        today,
    );
    const isOpenEnded =
        rule.operator === FilterOperator.GREATER_THAN ||
        rule.operator === FilterOperator.GREATER_THAN_OR_EQUAL;
    const end =
        rule.operator === FilterOperator.IN_THE_CURRENT
            ? getCurrentPeriodEnd(rule, startDate)
            : endDate;
    const toValue = (date: string) =>
        valueType === 'datetime' ? `${date}T00:00:00Z` : date;
    return [
        ...(startDate === EARLIEST_DATE
            ? []
            : [
                  {
                      field,
                      operator: 'gte' as const,
                      values: [toValue(startDate)],
                      valueType,
                  },
              ]),
        ...(isOpenEnded
            ? []
            : [
                  {
                      field,
                      operator: 'lt' as const,
                      values: [toValue(addDays(end, 1))],
                      valueType,
                  },
              ]),
    ];
};

const all = (conditions: SalesforceFilter[]): SalesforceFilter =>
    conditions.length === 1 ? conditions[0] : { and: conditions };
const any = (conditions: SalesforceFilter[]): SalesforceFilter =>
    conditions.length === 1 ? conditions[0] : { or: conditions };

/** One filter rule as SOQL conditions. Expects a rule that passed the shared check. */
const toRuleFilter = ({
    rule,
    apiName,
    type,
    today,
}: {
    rule: FilterRule;
    apiName: string;
    /** The dimension's type, or `metric` for a HAVING filter. */
    type: DimensionType | 'metric';
    today: string;
}): SalesforceFilter => {
    const expression = parseSalesforceExpression(apiName);
    if (
        !expression ||
        (expression.kind === 'aggregate' && type !== 'metric') ||
        (expression.kind === 'date' && expression.fn !== 'DAY_ONLY')
    ) {
        throw new ParameterError(
            `"${rule.target.fieldId}" can't be filtered on Salesforce; filter by its date instead.`,
        );
    }
    // A day of a date and time filters the date and time itself
    const isDay = expression.kind === 'date';
    const field = isDay ? expression.field : apiName;
    const values = rule.values ?? [];

    if (rule.operator === FilterOperator.NULL) {
        return { field, operator: 'is_null', values: [], valueType: 'string' };
    }
    if (rule.operator === FilterOperator.NOT_NULL) {
        return { field, operator: 'not_null', values: [], valueType: 'string' };
    }
    if (type === DimensionType.DATE || type === DimensionType.TIMESTAMP) {
        const valueType =
            isDay || type === DimensionType.TIMESTAMP ? 'datetime' : 'date';
        return all(toDateConditions(rule, field, valueType, today));
    }
    if (type === DimensionType.BOOLEAN) {
        return {
            field,
            operator: 'eq',
            values: [String(values[0]) === 'true'],
            valueType: 'boolean',
        };
    }
    const valueType: SalesforceValueType =
        type === DimensionType.NUMBER || type === 'metric'
            ? 'number'
            : 'string';
    const texts = values.map((value) =>
        valueType === 'number' ? String(Number(value)) : String(value),
    );
    if (valueType === 'number' && values.some((value) => value === '')) {
        throw new ParameterError(`"${rule.target.fieldId}" needs a number.`);
    }
    const condition = (
        operator: SalesforceCondition['operator'],
        conditionValues: string[],
    ): SalesforceCondition => ({
        field,
        operator,
        values: conditionValues,
        valueType,
    });
    switch (rule.operator) {
        case FilterOperator.EQUALS:
            return texts.length === 1
                ? condition('eq', texts)
                : condition('in', texts);
        case FilterOperator.NOT_EQUALS:
            return texts.length === 1
                ? condition('neq', texts)
                : condition('not_in', texts);
        case FilterOperator.GREATER_THAN:
            return condition('gt', texts.slice(0, 1));
        case FilterOperator.GREATER_THAN_OR_EQUAL:
            return condition('gte', texts.slice(0, 1));
        case FilterOperator.LESS_THAN:
            return condition('lt', texts.slice(0, 1));
        case FilterOperator.LESS_THAN_OR_EQUAL:
            return condition('lte', texts.slice(0, 1));
        case FilterOperator.IN_BETWEEN:
            if (texts.length !== 2) {
                throw new ParameterError(
                    `"between" on "${rule.target.fieldId}" needs two numbers.`,
                );
            }
            return all([
                condition('gte', [texts[0]]),
                condition('lte', [texts[1]]),
            ]);
        case FilterOperator.INCLUDE:
            return any(texts.map((text) => condition('contains', [text])));
        case FilterOperator.NOT_INCLUDE:
            return all(texts.map((text) => condition('not_contains', [text])));
        case FilterOperator.STARTS_WITH:
            return any(texts.map((text) => condition('starts_with', [text])));
        case FilterOperator.ENDS_WITH:
            return any(texts.map((text) => condition('ends_with', [text])));
        default:
            throw new ParameterError(
                `"${rule.target.fieldId}" can't be filtered with "${rule.operator}" on Salesforce.`,
            );
    }
};

/** The SOQL total of each metric type over one field. */
const SOQL_AGGREGATES: Partial<Record<MetricType, string>> = {
    [MetricType.COUNT]: 'COUNT',
    [MetricType.COUNT_DISTINCT]: 'COUNT_DISTINCT',
    [MetricType.SUM]: 'SUM',
    [MetricType.AVERAGE]: 'AVG',
    [MetricType.MIN]: 'MIN',
    [MetricType.MAX]: 'MAX',
};

const FIELD_REF = /^\$\{\s*([A-Za-z0-9_]+)\s*\}$/;

const JOIN_ON =
    /^\s*\$\{\s*(\w+)\.(\w+)\s*\}\s*=\s*\$\{\s*(\w+)\.(\w+)\s*\}\s*$/;

/**
 * The relationship a lookup field reads its parent record through, by
 * Salesforce's naming: AccountId reads Account, Region__c reads Region__r.
 */
const toRelationshipName = (lookup: string): string | undefined => {
    if (lookup.includes('.')) return undefined;
    if (lookup.endsWith('__c')) return `${lookup.slice(0, -3)}__r`;
    return lookup.length > 2 && lookup.endsWith('Id')
        ? lookup.slice(0, -2)
        : undefined;
};

/** A joined table SOQL reads through a lookup of the base object. */
type SalesforceLookup = {
    /** The base object's lookup field, such as AccountId. */
    field: string;
    /** Its relationship, such as Account. */
    relationship: string;
    /** An inner join keeps only records whose lookup is set. */
    isInner: boolean;
};

/**
 * How SOQL reads a joined table: through the lookup the join matches to
 * the joined record's Id, a many-to-one join. Anything else refuses, naming
 * the joined table: the local step doesn't join Salesforce tables.
 */
const toSalesforceLookup = (
    explore: Explore,
    table: string,
): SalesforceLookup => {
    const apiSource = getLiveExplore(explore);
    const joinedLabel = explore.tables[table]?.label ?? table;
    const baseLabel =
        explore.tables[explore.baseTable]?.label ?? explore.baseTable;
    const refuse = (reason: string) =>
        refuseLiveQuery(
            'live_source.refused.join',
            `${joinedLabel} can't be joined on Salesforce: ${reason}.`,
        );
    const join = explore.joinedTables.find((each) => each.table === table);
    if (!join) throw refuse(`it isn't joined to ${baseLabel}`);
    if (
        join.relationship === JoinRelationship.ONE_TO_MANY ||
        join.relationship === JoinRelationship.MANY_TO_MANY
    ) {
        throw refuse(
            `SOQL reads the one record a lookup points to, not records pointing at ${baseLabel}`,
        );
    }
    if (join.type && join.type !== 'left' && join.type !== 'inner') {
        throw refuse(`SOQL can't run a ${join.type} join`);
    }
    const match = JOIN_ON.exec(join.sqlOn);
    const sides = match
        ? [
              { table: match[1], name: match[2] },
              { table: match[3], name: match[4] },
          ]
        : [];
    const base = sides.find((side) => side.table === explore.baseTable);
    const joined = sides.find((side) => side.table === table);
    const baseField = base && explore.tables[base.table]?.dimensions[base.name];
    const joinedField =
        joined && explore.tables[joined.table]?.dimensions[joined.name];
    if (!baseField || !joinedField || base === joined) {
        throw refuse(
            `a join must match a field of ${baseLabel} with a field of ${joinedLabel}, with "="`,
        );
    }
    const lookupField = getApiName(apiSource, getItemId(baseField));
    const relationship = toRelationshipName(lookupField);
    if (
        getApiName(apiSource, getItemId(joinedField)) !== 'Id' ||
        relationship === undefined
    ) {
        throw refuse(
            `SOQL joins through a lookup field of ${baseLabel} matched to the record ID of ${joinedLabel}`,
        );
    }
    // Only a lookup named for the joined object is known to point at it
    const joinedObject = findSalesforceObject(
        explore.tables[table].sqlTable.replace(/^["`]|["`]$/g, ''),
    );
    if (relationship !== joinedObject) {
        throw refuse(
            `SOQL follows a lookup named for the object it reads, such as AccountId for Accounts, and ${baseField.label} isn't one`,
        );
    }
    return {
        field: lookupField,
        relationship,
        isInner: join.type === 'inner',
    };
};

/** A joined table's field read through its lookup, such as Account.Industry. */
const toLookupExpression = (
    explore: Explore,
    fieldId: string,
    table: string,
    lookups: Map<string, SalesforceLookup>,
): string => {
    const apiSource = getLiveExplore(explore);
    const item = getItemMap(explore)[fieldId];
    const label = item ? getItemLabelWithoutTableName(item) : fieldId;
    const joinedLabel = explore.tables[table]?.label ?? table;
    const refuse = (reason: string) =>
        refuseLiveQuery(
            'live_source.refused.join',
            `${joinedLabel} ${label} can't run on Salesforce: ${reason}.`,
        );
    const lookup = lookups.get(table) ?? toSalesforceLookup(explore, table);
    lookups.set(table, lookup);
    if (apiSource.fields[fieldId]?.local) {
        throw refuse("SOQL runs a joined table's own fields only");
    }
    const expression = parseSalesforceExpression(
        getApiName(apiSource, fieldId),
    );
    if (!expression || expression.kind === 'aggregate') {
        throw refuse(
            `SOQL totals ${explore.tables[explore.baseTable]?.label ?? explore.baseTable}, so totals of ${joinedLabel} can't run`,
        );
    }
    if (expression.field.includes('.')) {
        throw refuse(
            'SOQL follows one lookup here, and this reads through two',
        );
    }
    // The joined record's ID is the lookup itself, which SOQL can group by
    if (expression.kind === 'field' && expression.field === 'Id') {
        return lookup.field;
    }
    const path = `${lookup.relationship}.${expression.field}`;
    return expression.kind === 'date' ? `${expression.fn}(${path})` : path;
};

/**
 * A field's SOQL expression. A field stored YAML composes from other fields
 * runs in SOQL when SOQL can say it: a dimension naming another dimension,
 * a total (SUM, COUNT, COUNT_DISTINCT, AVG, MIN, MAX) of one field, or a
 * metric naming another metric. Anything else refuses, naming the field;
 * the planner computes those in the local step instead.
 */
const toSoqlExpression = (
    explore: Explore,
    fieldId: string,
    lookups: Map<string, SalesforceLookup>,
    seen: string[] = [],
): string => {
    const apiSource = getLiveExplore(explore);
    const owner = getItemMap(explore)[fieldId];
    if (owner && 'table' in owner && owner.table !== explore.baseTable) {
        return toLookupExpression(explore, fieldId, owner.table, lookups);
    }
    const sql = Object.hasOwn(apiSource.fields, fieldId)
        ? apiSource.fields[fieldId].local?.sql
        : undefined;
    if (sql === undefined) return getApiName(apiSource, fieldId);
    const itemsMap = getItemMap(explore);
    const item = itemsMap[fieldId];
    const label = item ? getItemLabelWithoutTableName(item) : fieldId;
    const refuse = (reason: string) =>
        refuseLiveQuery(
            'live_source.refused.custom_sql',
            `${label} can't run on Salesforce: ${reason}. SOQL runs a field, a date grain, or a total of one field.`,
        );
    const name = FIELD_REF.exec(sql.trim())?.[1];
    if (name === undefined) {
        throw refuse(`SOQL can't compute ${sql.trim()}`);
    }
    const table = explore.tables[explore.baseTable];
    const readDimension = table?.dimensions[name];
    const read = readDimension ?? table?.metrics[name];
    if (!read) throw refuse(`it reads "${name}", which it doesn't have`);
    const readsMetric = readDimension === undefined;
    const readId = getItemId(read);
    if (readId === fieldId || seen.includes(readId)) {
        throw refuse(`it reads itself through ${read.label}`);
    }
    const inner = toSoqlExpression(explore, readId, lookups, [
        ...seen,
        fieldId,
    ]);
    if (!item || isDimension(item)) {
        if (readsMetric) {
            throw refuse(`it reads ${read.label}, which is a metric`);
        }
        return inner;
    }
    const aggregate = isMetric(item) ? SOQL_AGGREGATES[item.type] : undefined;
    if (aggregate) {
        const expression = parseSalesforceExpression(inner);
        if (readsMetric || expression?.kind !== 'field') {
            throw refuse(
                `SOQL can't take ${aggregate} of ${read.label}, which isn't a field`,
            );
        }
        return `${aggregate}(${expression.field})`;
    }
    if (!readsMetric) {
        throw refuse(
            `it is type ${item.type}, so it reads a metric, not ${read.label}`,
        );
    }
    return inner;
};

/** The record field a SOQL total reads: Amount for SUM(Amount). */
export const getSalesforceTotalField = (apiName: string) => {
    const expression = parseSalesforceExpression(apiName);
    return expression?.kind === 'aggregate' ? expression.field : undefined;
};

/**
 * Whether SOQL computes a field stored YAML composes; the local step
 * computes the rest.
 */
export const salesforceExpresses = (
    explore: Explore,
    fieldId: string,
): boolean => {
    try {
        toSoqlExpression(explore, fieldId, new Map());
        return true;
    } catch (error) {
        if (error instanceof ParameterError) return false;
        throw error;
    }
};

const isActive = (rule: FilterRule) =>
    !rule.disabled &&
    (rule.operator === FilterOperator.NULL ||
        rule.operator === FilterOperator.NOT_NULL ||
        (rule.values ?? []).length > 0);

const hasActiveRule = (group: FilterGroup | undefined): boolean =>
    !!group &&
    (isAndFilterGroup(group) ? group.and : group.or).some((item) =>
        isFilterGroup(item) ? hasActiveRule(item) : isActive(item),
    );

/** A filter group as a SOQL condition tree; null when nothing applies. */
const toGroupFilter = (
    group: FilterGroup | undefined,
    toRule: (rule: FilterRule) => SalesforceFilter,
): SalesforceFilter | null => {
    if (!group) return null;
    const items: FilterGroupItem[] = isAndFilterGroup(group)
        ? group.and
        : group.or;
    const filters = items.flatMap((item): SalesforceFilter[] => {
        if (isFilterGroup(item)) {
            const nested = toGroupFilter(item, toRule);
            return nested ? [nested] : [];
        }
        return isActive(item) ? [toRule(item)] : [];
    });
    if (filters.length === 0) return null;
    return isAndFilterGroup(group) ? all(filters) : any(filters);
};

/**
 * Compiles a metric query on a Salesforce explore into one SOQL request:
 * with metrics, an aggregate query Salesforce groups, totals, filters
 * (HAVING), sorts and limits itself; without, or when the local step totals
 * them (`listsRecords`), a list of records. `today` is in UTC.
 */
export const compileSalesforceQuery = ({
    explore,
    metricQuery,
    today,
    listsRecords = false,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    today: string;
    /** See `LiveCompileArgs.listsRecords`. */
    listsRecords?: boolean;
}): LiveCompiledRequest => {
    const itemsMap = getItemMap(explore);
    // The joined tables the query reads, each through its lookup
    const lookups = new Map<string, SalesforceLookup>();
    const apiName = (fieldId: string) =>
        toSoqlExpression(explore, fieldId, lookups);
    const dimensionOf = (fieldId: string) => {
        const item = itemsMap[fieldId];
        return item && isDimension(item) ? item : undefined;
    };
    const typeOf = (fieldId: string): DimensionType =>
        dimensionOf(fieldId)?.type ?? DimensionType.STRING;
    const isAggregate = metricQuery.metrics.length > 0 && !listsRecords;

    if (isAggregate) {
        const timestamps = metricQuery.dimensions.filter(
            (fieldId) => typeOf(fieldId) === DimensionType.TIMESTAMP,
        );
        if (timestamps.length > 0) {
            throw toLiveQueryError(
                timestamps.map((fieldId) =>
                    toFieldCombinationIssue(
                        fieldId,
                        `Salesforce can't total by ${
                            dimensionOf(fieldId)?.label ?? fieldId
                        }, a date and time. Use its day, month, quarter or year.`,
                    ),
                ),
            );
        }
        const recordIds = metricQuery.dimensions.filter(
            (fieldId) => apiName(fieldId) === 'Id',
        );
        if (recordIds.length > 0) {
            // SOQL can't GROUP BY Id, and each record would be its own row
            throw toLiveQueryError(
                recordIds.map((fieldId) =>
                    toFieldCombinationIssue(
                        fieldId,
                        'Each record is its own row, so totals by Record ID are always one record. Remove Record ID, or remove the totals to list records.',
                    ),
                ),
            );
        }
        if (
            metricQuery.dimensions.length === 0 &&
            hasActiveRule(metricQuery.filters.metrics)
        ) {
            throw toLiveQueryError([
                toFieldCombinationIssue(
                    null,
                    'Salesforce filters metrics only when they are split by a dimension. Add a dimension, or filter the records instead.',
                ),
            ]);
        }
    }

    const where = toGroupFilter(metricQuery.filters.dimensions, (rule) =>
        toRuleFilter({
            rule,
            apiName: apiName(rule.target.fieldId),
            type: typeOf(rule.target.fieldId),
            today,
        }),
    );
    const having = isAggregate
        ? toGroupFilter(metricQuery.filters.metrics, (rule) =>
              toRuleFilter({
                  rule,
                  apiName: apiName(rule.target.fieldId),
                  type: 'metric',
                  today,
              }),
          )
        : null;

    /**
     * A metric's column: its total, or on listed records the field it
     * totals, a number unless counted.
     */
    const toMetricColumn = (fieldId: string) => {
        const name = apiName(fieldId);
        const expression = parseSalesforceExpression(name);
        if (isAggregate || expression?.kind !== 'aggregate') {
            return { name, type: 'number' as const };
        }
        return {
            name: expression.field,
            type: expression.fn.startsWith('COUNT')
                ? ('string' as const)
                : ('number' as const),
        };
    };
    const columns = [
        ...metricQuery.dimensions.map((fieldId) => ({
            name: apiName(fieldId),
            type: COLUMN_TYPE[typeOf(fieldId)] ?? ('string' as const),
        })),
        ...metricQuery.metrics.map(toMetricColumn),
    ];
    const sorts = metricQuery.sorts.map(({ fieldId, descending }) => ({
        name: apiName(fieldId),
        descending,
    }));
    // A join that always applies holds whether or not its fields are read
    explore.joinedTables
        .filter(({ always, table }) => always && !lookups.has(table))
        .forEach(({ table }) =>
            lookups.set(table, toSalesforceLookup(explore, table)),
        );
    // An inner join keeps only the records whose lookup is set
    const lookupFilters: SalesforceFilter[] = [...lookups.values()]
        .filter(({ isInner }) => isInner)
        .map(({ field }) => ({
            field,
            operator: 'not_null',
            values: [],
            valueType: 'string',
        }));
    const request: SalesforceRequest = {
        // A discovered object's explore names it; a declared one is named for it
        object:
            getLiveExploreApiName(explore) ??
            toSalesforceObject(getLiveDefinitionName(explore)),
        kind: isAggregate ? 'aggregate' : 'records',
        columns,
        where:
            lookupFilters.length > 0
                ? all([...(where ? [where] : []), ...lookupFilters])
                : where,
        having,
        sorts,
    };
    // A column per selected field, which SOQL names by its expression
    const fieldIdsByColumn: Record<string, string> = {};
    [
        ...metricQuery.dimensions.map((fieldId) => ({
            fieldId,
            column: apiName(fieldId),
        })),
        ...metricQuery.metrics.map((fieldId) => ({
            fieldId,
            column: toMetricColumn(fieldId).name,
        })),
    ].forEach(({ fieldId, column }) => {
        const other = fieldIdsByColumn[column];
        if (other !== undefined) {
            const labelOf = (id: string) =>
                itemsMap[id] ? getItemLabelWithoutTableName(itemsMap[id]) : id;
            throw refuseLiveQuery(
                'live_source.refused.field_combination',
                `${labelOf(other)} and ${labelOf(fieldId)} both read ${column} on Salesforce. Query one of them.`,
            );
        }
        fieldIdsByColumn[column] = fieldId;
    });
    return {
        query: JSON.stringify(request),
        localSorts: [],
        fieldIdsByColumn,
    };
};
