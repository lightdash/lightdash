import {
    DEFAULT_FILTER_CASE_SENSITIVE,
    DimensionType,
    FilterOperator,
    flattenFilterGroup,
    getApiSourceLocalBins,
    getItemId,
    getItemLabelWithoutTableName,
    getItemMap,
    isAndFilterGroup,
    isDimension,
    isFilterRule,
    isMetric,
    JoinRelationship,
    MetricType,
    UnexpectedServerError,
    type CompiledDimension,
    type CompiledExploreJoin,
    type CompiledMetric,
    type CustomBinDimension,
    type Explore,
    type FieldId,
    type FilterGroup,
    type FilterRule,
    type Metric,
    type MetricQuery,
    type QueryNodeId,
} from '@lightdash/common';
import { compileLiveMetricQuery, toResultColumnType } from '../explores/build';
import { assertLiveQuery, getLiveExplore } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';
import { getLiveIntegration } from '../registry';
import { isLiveRowFilterOperator, type LiveRowFilter } from './filter';
import type { LiveJoin } from './join';
import {
    toLiveFetchNode,
    toOrList,
    type LiveFetchNode,
    type LiveLocalStep,
    type LivePipeline,
} from './pipeline';
import {
    getLiveRegroupParts,
    toLiveRegroupMetrics,
    type LiveRegroupMetric,
    type LiveRowAggregate,
} from './regroupPlan';
import {
    toLiveSqlColumnRef,
    toLiveSqlTypedRef,
    type LiveSqlColumn,
} from './sql';

const VENDOR_NODE_ID = 'vendor';
const LOCAL_STEP_ID = 'local';

const unique = (fieldIds: FieldId[]) => [...new Set(fieldIds)];

/**
 * Up to three fields of the table the vendor filters on, named when its
 * fetch has more rows than one query reads: a date first, then the fields
 * the query groups by, then the rest.
 */
export const getNarrowingFields = (
    explore: Explore,
    table: string,
    groupBy: FieldId[],
): string[] => {
    const apiSource = getLiveExplore(explore);
    const filterable = Object.values(
        explore.tables[table]?.dimensions ?? {},
    ).filter(
        (dimension) =>
            !dimension.hidden &&
            !dimension.timeIntervalBaseDimensionName &&
            (apiSource.fields[getItemId(dimension)]?.filterOperators.length ??
                0) > 0,
    );
    const date = filterable.find(
        ({ type }) =>
            type === DimensionType.DATE || type === DimensionType.TIMESTAMP,
    );
    const grouped = filterable.filter((dimension) =>
        groupBy.includes(getItemId(dimension)),
    );
    return [
        ...new Set(
            [...(date ? [date] : []), ...grouped, ...filterable].map(
                ({ label }) => label,
            ),
        ),
    ].slice(0, 3);
};

/** Metric types the local step computes from records, by SQL function. */
const ROW_AGGREGATES: Partial<Record<MetricType, LiveRowAggregate>> = {
    [MetricType.COUNT]: 'count',
    [MetricType.COUNT_DISTINCT]: 'count_distinct',
    [MetricType.SUM]: 'sum',
    [MetricType.MIN]: 'min',
    [MetricType.MAX]: 'max',
    [MetricType.AVERAGE]: 'average',
};

/**
 * A metric the local step computes from records by its SQL function,
 * reading the dimension of its table over the same column, which the fetch
 * selects.
 */
const toLiveRowMetric = (
    explore: Explore,
    metric: Metric,
    aggregate: LiveRowAggregate,
): LiveRegroupMetric => {
    const apiSource = getLiveExplore(explore);
    const apiNameOf = (fieldId: FieldId) => apiSource.fields[fieldId]?.apiName;
    const fieldId = getItemId(metric);
    const { recordCount } = getLiveIntegration(apiSource.integration).query;
    const column = apiNameOf(fieldId);
    // A count the vendor keeps beside the records counts their ids
    const reads =
        recordCount && column === recordCount.column
            ? recordCount.reads
            : column;
    const dimension = Object.values(
        explore.tables[metric.table]?.dimensions ?? {},
    ).find(
        (item) => !item.timeInterval && apiNameOf(getItemId(item)) === reads,
    );
    // Stored fields from older versions can read a column no dimension
    // reads any more, such as a count the vendor once computed
    if (!dimension) {
        throw refuseLiveQuery(
            'live_source.refused.unknown_field',
            `${metric.label} isn't available from this live source any more. Remove it from the chart.`,
        );
    }
    return {
        fieldId,
        combine: 'aggregate',
        aggregate,
        reads: getItemId(dimension),
        type:
            aggregate === 'min' || aggregate === 'max'
                ? dimension.type
                : DimensionType.NUMBER,
    };
};

const toLiveRowFilter = (
    explore: Explore,
    rule: FilterRule,
): LiveRowFilter | null =>
    isLiveRowFilterOperator(rule.operator)
        ? {
              fieldId: rule.target.fieldId,
              operator: rule.operator,
              values: rule.values ?? [],
              caseSensitive:
                  explore.caseSensitive ?? DEFAULT_FILTER_CASE_SENSITIVE,
          }
        : null;

/**
 * Splits the dimension filters of a Records query: a top-level rule the
 * vendor can't apply to its field, and the local step can, filters the
 * fetched records instead. Everything else goes to the vendor, which
 * applies it or refuses as before. Date fields and fields shown by label
 * stay with the vendor, which reads them its own way.
 */
const splitDimensionFilters = (
    explore: Explore,
    group: FilterGroup | undefined,
): { vendor: FilterGroup | undefined; where: LiveRowFilter[] } => {
    if (!group || !isAndFilterGroup(group)) {
        return { vendor: group, where: [] };
    }
    const apiSource = getLiveExplore(explore);
    const itemsMap = getItemMap(explore);
    const where: LiveRowFilter[] = [];
    const kept = group.and.filter((item) => {
        if (!isFilterRule(item) || item.disabled) return true;
        const field = itemsMap[item.target.fieldId];
        const rule = apiSource.fields[item.target.fieldId];
        if (
            !field ||
            !rule ||
            !isDimension(field) ||
            field.type === DimensionType.DATE ||
            field.type === DimensionType.TIMESTAMP ||
            rule.valueLabels ||
            rule.filterOperators.includes(item.operator)
        ) {
            return true;
        }
        const filter = toLiveRowFilter(explore, item);
        if (!filter) return true;
        where.push(filter);
        return false;
    });
    return { vendor: { ...group, and: kept }, where };
};

/**
 * Whether the vendor counts the records the query reads in one call: the
 * query reads only its record count, with no dimensions or metric filters,
 * and filters the vendor applies all.
 */
const isVendorRecordCount = (
    explore: Explore,
    metricQuery: MetricQuery,
    metrics: Metric[],
): boolean => {
    const apiSource = getLiveExplore(explore);
    const { recordCount } = getLiveIntegration(apiSource.integration).query;
    return (
        recordCount !== undefined &&
        metricQuery.dimensions.length === 0 &&
        metrics.every(
            (metric) =>
                apiSource.fields[getItemId(metric)]?.apiName ===
                recordCount.column,
        ) &&
        (!metricQuery.filters.metrics ||
            flattenFilterGroup(metricQuery.filters.metrics).length === 0) &&
        splitDimensionFilters(explore, metricQuery.filters.dimensions).where
            .length === 0
    );
};

/**
 * The query's metrics the local step computes from records: on a
 * Records source, a metric typed as a SQL function over a column. Null when
 * there are none, so the vendor answers the query as before, or when the
 * vendor counts the records itself. Each reads the dimension over the same
 * column, which the fetch selects.
 */
const getLiveRowMetrics = (
    explore: Explore,
    metricQuery: MetricQuery,
): LiveRegroupMetric[] | null => {
    const apiSource = getLiveExplore(explore);
    const { kind } = getLiveIntegration(apiSource.integration).model.catalog;
    const table = explore.tables[explore.baseTable];
    if (kind !== 'records' || !table) return null;
    const metrics = metricQuery.metrics.map((fieldId) => {
        const metric = Object.values(table.metrics).find(
            (item) => getItemId(item) === fieldId,
        );
        if (!metric) {
            throw new UnexpectedServerError(
                `Live explore "${explore.name}" has no metric "${fieldId}"`,
            );
        }
        return metric;
    });
    const aggregates = metrics.map((metric) => ({
        metric,
        aggregate: ROW_AGGREGATES[metric.type],
    }));
    const computed = aggregates.find(({ aggregate }) => aggregate);
    if (!computed || isVendorRecordCount(explore, metricQuery, metrics)) {
        return null;
    }
    const vendorValue = aggregates.find(({ aggregate }) => !aggregate);
    if (vendorValue) {
        throw refuseLiveQuery(
            'live_source.refused.field_combination',
            `${vendorValue.metric.label} can't be queried with ${computed.metric.label}. Query them separately.`,
        );
    }
    return aggregates.flatMap(({ metric, aggregate }) =>
        aggregate ? [toLiveRowMetric(explore, metric, aggregate)] : [],
    );
};

/**
 * Metric filters of a Records query, which the local step applies to
 * the metrics it computes: rules ANDed at the top level, with operators it
 * applies. Anything else refuses.
 */
const toHavingFilters = (
    explore: Explore,
    group: FilterGroup | undefined,
): LiveRowFilter[] => {
    if (!group || flattenFilterGroup(group).length === 0) return [];
    const refuse = () =>
        refuseLiveQuery(
            'live_source.refused.metric_filter',
            'Metric filters on this live source can only be combined with "and", using comparisons such as "is", "greater than" or "is null". Change or remove the metric filters.',
        );
    if (!isAndFilterGroup(group)) throw refuse();
    return group.and.flatMap((item) => {
        if (!isFilterRule(item)) throw refuse();
        if (item.disabled) return [];
        const filter = toLiveRowFilter(explore, item);
        if (!filter) throw refuse();
        return [filter];
    });
};

/**
 * A Records query with metrics: the vendor sends records, every one the
 * query needs, with the dimensions it groups by and the columns its metrics
 * read; the local step filters what the vendor couldn't, bins them,
 * computes each metric by its SQL function, filters the metrics, then
 * sorts and limits.
 */
const planRowMetrics = ({
    explore,
    metricQuery,
    metrics,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    metrics: LiveRegroupMetric[];
    timezone: string;
    now: Date;
}): LivePipeline => {
    const apiSource = getLiveExplore(explore);
    const having = toHavingFilters(explore, metricQuery.filters.metrics);
    const { vendor, where } = splitDimensionFilters(
        explore,
        metricQuery.filters.dimensions,
    );
    const bins = getApiSourceLocalBins(apiSource, metricQuery);
    const binIds = new Set(bins.map(({ id }) => id));
    const fetchQuery: MetricQuery = {
        ...metricQuery,
        dimensions: unique([
            ...metricQuery.dimensions.filter((fieldId) => !binIds.has(fieldId)),
            ...bins.map(({ dimensionId }) => dimensionId),
            ...getLiveRegroupParts(metrics),
            ...where.map(({ fieldId }) => fieldId),
        ]),
        filters: { dimensions: vendor },
        metrics: [],
        customDimensions: [],
        // Sorted and limited after the metrics are computed, over every record
        sorts: [],
        limit: getLiveIntegration(apiSource.integration).query.limits.maxRows,
    };
    return {
        fetches: [
            toLiveFetchNode({
                nodeId: VENDOR_NODE_ID,
                title: explore.label,
                connectionUuid: apiSource.connectionUuid,
                compiled: compileLiveMetricQuery({
                    explore,
                    metricQuery: fetchQuery,
                    timezone,
                    now,
                    readsEveryRow: true,
                }),
                needsEveryRow: true,
                narrowBy: getNarrowingFields(
                    explore,
                    explore.baseTable,
                    metricQuery.dimensions,
                ),
            }),
        ],
        local: {
            kind: 'regroup',
            nodeId: LOCAL_STEP_ID,
            reads: VENDOR_NODE_ID,
            groupBy: metricQuery.dimensions,
            bins,
            metrics,
            ...(where.length > 0 ? { where } : {}),
            ...(having.length > 0 ? { having } : {}),
            sorts: metricQuery.sorts,
            limit: metricQuery.limit,
        },
    };
};

/**
 * Bins a Reports source can't group by: the vendor reports at the binned
 * dimension's grain, with every row, and the local step bins and
 * regroups them. Metrics that can't be combined across the binned
 * dimension refuse; the vendor is never asked again at another grain.
 */
const planLocalBins = ({
    explore,
    metricQuery,
    bins,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    bins: CustomBinDimension[];
    timezone: string;
    now: Date;
}): LivePipeline => {
    const apiSource = getLiveExplore(explore);
    // The vendor would filter totals at its grain, not the regrouped one
    if (
        metricQuery.filters.metrics &&
        flattenFilterGroup(metricQuery.filters.metrics).length > 0
    ) {
        throw refuseLiveQuery(
            'live_source.refused.metric_filter',
            "Metric filters can't be combined with custom dimensions on live sources yet. Remove the metric filters or the custom dimension.",
        );
    }
    const binIds = new Set(bins.map(({ id }) => id));
    const binnedIds = unique(bins.map(({ dimensionId }) => dimensionId));
    // Binned away: a dimension the query reads only through its bins
    const regroupedAway = binnedIds.filter(
        (fieldId) => !metricQuery.dimensions.includes(fieldId),
    );
    const itemsMap = getItemMap(explore);
    const metrics = toLiveRegroupMetrics({
        explore,
        metricIds: metricQuery.metrics,
        across:
            regroupedAway.length > 0
                ? regroupedAway
                      .map((fieldId) =>
                          itemsMap[fieldId]
                              ? getItemLabelWithoutTableName(itemsMap[fieldId])
                              : fieldId,
                      )
                      .join(' and ')
                : null,
    });
    const fetchQuery: MetricQuery = {
        ...metricQuery,
        dimensions: unique([
            ...metricQuery.dimensions.filter((fieldId) => !binIds.has(fieldId)),
            ...binnedIds,
        ]),
        metrics: unique([
            ...metricQuery.metrics,
            ...getLiveRegroupParts(metrics),
        ]),
        customDimensions: [],
        // Sorted and limited after regrouping, over every row
        sorts: [],
        limit: getLiveIntegration(apiSource.integration).query.limits.maxRows,
    };
    return {
        fetches: [
            toLiveFetchNode({
                nodeId: VENDOR_NODE_ID,
                title: explore.label,
                connectionUuid: apiSource.connectionUuid,
                compiled: compileLiveMetricQuery({
                    explore,
                    metricQuery: fetchQuery,
                    timezone,
                    now,
                    readsEveryRow: true,
                }),
                needsEveryRow: true,
                narrowBy: getNarrowingFields(
                    explore,
                    explore.baseTable,
                    metricQuery.dimensions,
                ),
            }),
        ],
        local: {
            kind: 'regroup',
            nodeId: LOCAL_STEP_ID,
            reads: VENDOR_NODE_ID,
            groupBy: metricQuery.dimensions,
            bins,
            metrics,
            sorts: metricQuery.sorts,
            limit: metricQuery.limit,
        },
    };
};

/** A join of the explore, as the local step runs it from a dependent fetch. */
type LivePlannedJoin = {
    table: string;
    nodeId: QueryNodeId;
    join: LiveJoin;
};

/** `${base.field} = ${joined.field}`: the one join condition the local step runs. */
const JOIN_ON =
    /^\s*\$\{\s*(\w+)\.(\w+)\s*\}\s*=\s*\$\{\s*(\w+)\.(\w+)\s*\}\s*$/;

/**
 * The explore of one of its tables, as that table's fetch compiles. The
 * explore's default date range applies only to the table its field is on:
 * a joined table's fetch reads the records the keys name, whenever made.
 */
const toTableExplore = (explore: Explore, table: string): Explore => {
    const apiSource = getLiveExplore(explore);
    const dateRangeTable = apiSource.dateRange
        ? getItemMap(explore)[apiSource.dateRange.fieldId]
        : undefined;
    return {
        ...explore,
        baseTable: table,
        tables: { [table]: explore.tables[table] },
        joinedTables: [],
        apiSource: {
            ...apiSource,
            dateRange:
                dateRangeTable &&
                'table' in dateRangeTable &&
                dateRangeTable.table === table
                    ? apiSource.dateRange
                    : null,
        },
    };
};

const getTableLabel = (explore: Explore, table: string) =>
    explore.tables[table]?.label ?? table;

/**
 * How the local step runs a join of the explore: the base table's key equals the
 * joined table's, which the joined table's fetch can filter by. Joins that
 * repeat base rows, chain through another joined table or compare anything
 * else refuse.
 */
const toLivePlannedJoin = (
    explore: Explore,
    join: CompiledExploreJoin,
): LivePlannedJoin => {
    const apiSource = getLiveExplore(explore);
    const joinedLabel = getTableLabel(explore, join.table);
    const refuse = (reason: string) =>
        refuseLiveQuery(
            'live_source.refused.join',
            `${joinedLabel} can't be joined on this live source: ${reason}.`,
        );
    const match = JOIN_ON.exec(join.sqlOn);
    if (!match) {
        throw refuse('a join must match one field of each table, with "="');
    }
    const [, leftTable, leftName, rightTable, rightName] = match;
    const sides = [
        { table: leftTable, name: leftName },
        { table: rightTable, name: rightName },
    ];
    const base = sides.find(({ table }) => table === explore.baseTable);
    const joined = sides.find(({ table }) => table === join.table);
    if (!base || !joined || base === joined) {
        throw refuse(
            `a join must match a field of ${getTableLabel(explore, explore.baseTable)} with a field of ${joinedLabel}`,
        );
    }
    const toFieldId = ({ table, name }: { table: string; name: string }) => {
        const dimension = explore.tables[table]?.dimensions[name];
        if (!dimension) {
            throw refuse(`it has no field "${table}.${name}"`);
        }
        return getItemId(dimension);
    };
    if (
        join.relationship === JoinRelationship.ONE_TO_MANY ||
        join.relationship === JoinRelationship.MANY_TO_MANY
    ) {
        throw refuse("joins that repeat rows aren't supported yet");
    }
    const type = join.type ?? 'left';
    if (type !== 'left' && type !== 'inner') {
        throw refuse(`${type} joins aren't supported, only left and inner`);
    }
    const right = toFieldId(joined);
    if (
        !apiSource.fields[right]?.filterOperators.includes(
            FilterOperator.EQUALS,
        )
    ) {
        throw refuse(`it can't be looked up by ${joined.name}`);
    }
    const nodeId = `join_${join.table}`;
    return {
        table: join.table,
        nodeId,
        join: { reads: nodeId, on: { left: toFieldId(base), right }, type },
    };
};

/** The joins a query reads, which only Records sources run. */
const toLivePlannedJoins = (
    explore: Explore,
    joins: CompiledExploreJoin[],
): LivePlannedJoin[] => {
    const { integration } = getLiveExplore(explore);
    if (
        joins.length > 0 &&
        getLiveIntegration(integration).model.catalog.kind !== 'records'
    ) {
        throw refuseLiveQuery(
            'live_source.refused.join',
            "Joined tables can't be queried on this live source. Remove the joined table's fields.",
        );
    }
    return joins.map((join) => toLivePlannedJoin(explore, join));
};

/** Field ids a filter group's rules read, however they nest. */
const getFilterFieldIds = (group: FilterGroup | undefined): FieldId[] =>
    group ? flattenFilterGroup(group).map(({ target }) => target.fieldId) : [];

/**
 * The joined tables a query reads: tables of the fields it selects,
 * filters or sorts by, and joins that always apply. Lightdash joins no
 * other table.
 */
const getQueriedJoins = (
    explore: Explore,
    metricQuery: MetricQuery,
): CompiledExploreJoin[] => {
    if (explore.joinedTables.length === 0) return [];
    const itemsMap = getItemMap(explore);
    const bins = getApiSourceLocalBins(getLiveExplore(explore), metricQuery);
    const tables = new Set(
        [
            ...metricQuery.dimensions,
            ...metricQuery.metrics,
            ...bins.map(({ dimensionId }) => dimensionId),
            ...getFilterFieldIds(metricQuery.filters.dimensions),
            ...getFilterFieldIds(metricQuery.filters.metrics),
            ...metricQuery.sorts.map(({ fieldId }) => fieldId),
        ].flatMap((fieldId) => {
            const item = itemsMap[fieldId];
            return item && 'table' in item ? [item.table] : [];
        }),
    );
    return explore.joinedTables.filter(
        (join) => join.always || tables.has(join.table),
    );
};

/**
 * Splits the dimension filters of a joined query: rules on joined tables'
 * fields filter the joined rows in the local step, after the join, as
 * SQL's WHERE does; the rest go to the base fetch.
 */
const splitJoinedFilters = (
    explore: Explore,
    group: FilterGroup | undefined,
): { base: FilterGroup | undefined; joined: LiveRowFilter[] } => {
    const itemsMap = getItemMap(explore);
    const isJoined = (fieldId: FieldId) => {
        const item = itemsMap[fieldId];
        return !!item && 'table' in item && item.table !== explore.baseTable;
    };
    if (!group || !getFilterFieldIds(group).some(isJoined)) {
        return { base: group, joined: [] };
    }
    const refuse = (message: string) =>
        refuseLiveQuery('live_source.refused.join', message);
    if (!isAndFilterGroup(group)) {
        throw refuse(
            'Filters on joined tables can only be combined with "and". Change the filters.',
        );
    }
    const apiSource = getLiveExplore(explore);
    const joined: LiveRowFilter[] = [];
    const base = group.and.filter((item) => {
        if (!isFilterRule(item)) {
            if (getFilterFieldIds(item).some(isJoined)) {
                throw refuse(
                    'Filters on joined tables can only be combined with "and". Change the filters.',
                );
            }
            return true;
        }
        if (!isJoined(item.target.fieldId)) return true;
        if (item.disabled) return false;
        const field = itemsMap[item.target.fieldId];
        const filter = toLiveRowFilter(explore, item);
        if (
            !filter ||
            !isDimension(field) ||
            field.type === DimensionType.DATE ||
            field.type === DimensionType.TIMESTAMP ||
            apiSource.fields[item.target.fieldId]?.valueLabels
        ) {
            throw refuse(
                `${getItemLabelWithoutTableName(field)} can't be filtered that way on a joined table. Change or remove the filter.`,
            );
        }
        joined.push(filter);
        return false;
    });
    return { base: { ...group, and: base }, joined };
};

/**
 * The fetches of a Records query that reads joined tables: the base
 * table's, with the `vendor` filters, then each joined table's, for the
 * records whose key matches the base records'. Each reads the `needed`
 * fields of its table and every record, unsorted: the local step joins,
 * sorts and limits.
 */
const toRecordsJoinFetches = ({
    explore,
    metricQuery,
    joins,
    needed,
    vendor,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    joins: LivePlannedJoin[];
    needed: FieldId[];
    vendor: FilterGroup | undefined;
    timezone: string;
    now: Date;
}): Pick<LivePipeline, 'fetches' | 'dependentFetches'> => {
    const apiSource = getLiveExplore(explore);
    const integration = getLiveIntegration(apiSource.integration);
    const itemsMap = getItemMap(explore);
    const neededOf = (table: string) =>
        needed.filter((fieldId) => {
            const item = itemsMap[fieldId];
            return !!item && 'table' in item && item.table === table;
        });
    const { maxRows } = integration.query.limits;
    const toFetchQuery = (
        table: string,
        keys: FieldId[],
        filters: FilterGroup | undefined,
    ): MetricQuery => ({
        ...metricQuery,
        exploreName: explore.name,
        dimensions: unique([...neededOf(table), ...keys]),
        metrics: [],
        filters: filters ? { dimensions: filters } : {},
        customDimensions: [],
        tableCalculations: [],
        sorts: [],
        limit: maxRows,
    });
    return {
        fetches: [
            toLiveFetchNode({
                nodeId: VENDOR_NODE_ID,
                title: getTableLabel(explore, explore.baseTable),
                connectionUuid: apiSource.connectionUuid,
                compiled: compileLiveMetricQuery({
                    explore: toTableExplore(explore, explore.baseTable),
                    metricQuery: toFetchQuery(
                        explore.baseTable,
                        joins.map(({ join }) => join.on.left),
                        vendor,
                    ),
                    timezone,
                    now,
                    readsEveryRow: true,
                }),
                needsEveryRow: true,
                narrowBy: getNarrowingFields(
                    explore,
                    explore.baseTable,
                    metricQuery.dimensions,
                ),
            }),
        ],
        dependentFetches: joins.map(({ table, nodeId, join }) => ({
            nodeId,
            title: getTableLabel(explore, table),
            connectionUuid: apiSource.connectionUuid,
            explore: toTableExplore(explore, table),
            metricQuery: toFetchQuery(table, [join.on.right], undefined),
            key: {
                reads: VENDOR_NODE_ID,
                from: join.on.left,
                to: join.on.right,
            },
            timezone,
            now,
            narrowBy: getNarrowingFields(
                explore,
                table,
                metricQuery.dimensions,
            ),
        })),
    };
};

/**
 * A Records query that reads joined tables: the base table's fetch runs
 * first, then each joined table's fetch, for the records whose key matches
 * the base records'. The local step joins them, filters, bins, computes
 * each metric by its SQL function, filters the metrics, sorts and limits.
 * Every fetch reads every record it needs or refuses.
 */
const planRecordsJoins = ({
    explore,
    metricQuery,
    joins: queried,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    joins: CompiledExploreJoin[];
    timezone: string;
    now: Date;
}): LivePipeline => {
    const apiSource = getLiveExplore(explore);
    const joins = toLivePlannedJoins(explore, queried);
    const itemsMap = getItemMap(explore);
    const metrics = metricQuery.metrics.map((fieldId) => {
        const metric = itemsMap[fieldId];
        if (!metric || !isMetric(metric)) {
            throw new UnexpectedServerError(
                `Live explore "${explore.name}" has no metric "${fieldId}"`,
            );
        }
        const aggregate = ROW_AGGREGATES[metric.type];
        if (!aggregate) {
            throw refuseLiveQuery(
                'live_source.refused.join',
                `${metric.label} can't be queried with joined tables. Remove it or the joined table's fields.`,
            );
        }
        return toLiveRowMetric(explore, metric, aggregate);
    });
    const having = toHavingFilters(explore, metricQuery.filters.metrics);
    const { base: baseFilters, joined: joinedWhere } = splitJoinedFilters(
        explore,
        metricQuery.filters.dimensions,
    );
    const { vendor, where } = splitDimensionFilters(explore, baseFilters);
    const bins = getApiSourceLocalBins(apiSource, metricQuery);
    const binIds = new Set(bins.map(({ id }) => id));
    const needed = unique([
        ...metricQuery.dimensions.filter((fieldId) => !binIds.has(fieldId)),
        ...bins.map(({ dimensionId }) => dimensionId),
        ...getLiveRegroupParts(metrics),
        ...where.map(({ fieldId }) => fieldId),
        ...joinedWhere.map(({ fieldId }) => fieldId),
    ]);
    return {
        ...toRecordsJoinFetches({
            explore,
            metricQuery,
            joins,
            needed,
            vendor,
            timezone,
            now,
        }),
        local: {
            kind: 'regroup',
            nodeId: LOCAL_STEP_ID,
            reads: VENDOR_NODE_ID,
            joins: joins.map(({ join }) => join),
            groupBy: metricQuery.dimensions,
            bins,
            metrics,
            where: [...where, ...joinedWhere],
            ...(having.length > 0 ? { having } : {}),
            sorts: metricQuery.sorts,
            limit: metricQuery.limit,
        },
    };
};

/**
 * A joined report's explore, as its fetch compiles: when it reads the same
 * date column as the base report, it covers the same dates, by default and
 * by the base report's date filters, so the reports line up.
 */
const toJoinedReportExplore = (
    explore: Explore,
    table: string,
    baseFilters: FilterGroup | undefined,
): { explore: Explore; dateRules: FilterRule[] } => {
    const tableExplore = toTableExplore(explore, table);
    const apiSource = getLiveExplore(explore);
    const { dateRange } = apiSource;
    const dateColumn = dateRange
        ? apiSource.fields[dateRange.fieldId]?.apiName
        : undefined;
    const date = Object.values(explore.tables[table]?.dimensions ?? {}).find(
        (dimension) =>
            !dimension.timeIntervalBaseDimensionName &&
            dateColumn !== undefined &&
            apiSource.fields[getItemId(dimension)]?.apiName === dateColumn,
    );
    if (!dateRange || !date) return { explore: tableExplore, dateRules: [] };
    const dateFieldId = getItemId(date);
    const dateRules =
        baseFilters && isAndFilterGroup(baseFilters)
            ? baseFilters.and.flatMap((item) =>
                  isFilterRule(item) &&
                  !item.disabled &&
                  item.target.fieldId === dateRange.fieldId
                      ? [
                            {
                                ...item,
                                id: `${item.id}_${table}`,
                                target: { fieldId: dateFieldId },
                            },
                        ]
                      : [],
              )
            : [];
    return {
        explore: {
            ...tableExplore,
            apiSource: {
                ...getLiveExplore(tableExplore),
                dateRange: { ...dateRange, fieldId: dateFieldId },
            },
        },
        dateRules,
    };
};

/**
 * Splits the dimension filters of a joined Reports query by the table whose
 * fields each top-level rule reads: each report's fetch applies its own.
 * Rules on both tables at once refuse, as do "is null" rules on the joined
 * table, which its fetch can't tell from a row without a match.
 */
const splitReportFilters = (
    explore: Explore,
    group: FilterGroup | undefined,
): { base: FilterGroup | undefined; joined: FilterRule[] } => {
    const itemsMap = getItemMap(explore);
    const isJoined = (fieldId: FieldId) => {
        const item = itemsMap[fieldId];
        return !!item && 'table' in item && item.table !== explore.baseTable;
    };
    if (!group || !getFilterFieldIds(group).some(isJoined)) {
        return { base: group, joined: [] };
    }
    const refuse = (message: string) =>
        refuseLiveQuery('live_source.refused.join', message);
    const refuseCombined = () =>
        refuse(
            'Filters on joined tables can only be combined with "and". Change the filters.',
        );
    if (!isAndFilterGroup(group)) throw refuseCombined();
    const joined: FilterRule[] = [];
    const base = group.and.filter((item) => {
        if (!isFilterRule(item)) {
            if (getFilterFieldIds(item).some(isJoined)) throw refuseCombined();
            return true;
        }
        if (!isJoined(item.target.fieldId)) return true;
        if (item.disabled) return false;
        if (
            item.operator === FilterOperator.NULL ||
            item.operator === FilterOperator.NOT_NULL
        ) {
            const field = itemsMap[item.target.fieldId];
            throw refuse(
                `${getItemLabelWithoutTableName(field)} can't be filtered by "is null" or "is not null" on a joined table. Change or remove the filter.`,
            );
        }
        joined.push(item);
        return false;
    });
    return { base: { ...group, and: base }, joined };
};

/**
 * A Reports query that reads a joined report: each report is fetched at the
 * query's grain plus the join key, with every row, the joined one for the
 * keys the base report's rows hold. The local step joins them and
 * regroups by the query's dimensions, each metric by its additivity: one
 * the query doesn't group by the join key for is combined across the key,
 * and refuses when it can't be. Metric filters, sorts and the limit apply
 * to the regrouped rows.
 */
const planReportsJoins = ({
    explore,
    metricQuery,
    joins: queried,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    joins: CompiledExploreJoin[];
    timezone: string;
    now: Date;
}): LivePipeline => {
    const apiSource = getLiveExplore(explore);
    const integration = getLiveIntegration(apiSource.integration);
    const refuse = (message: string) =>
        refuseLiveQuery('live_source.refused.join', message);
    if (queried.length > 1) {
        throw refuse(
            `Only one joined table can be queried at a time on this live source. Remove the fields of ${toOrList(
                queried
                    .slice(1)
                    .map(({ table }) => getTableLabel(explore, table)),
            )}.`,
        );
    }
    const {
        table: joinedTable,
        nodeId,
        join,
    } = toLivePlannedJoin(explore, queried[0]);
    if (getApiSourceLocalBins(apiSource, metricQuery).length > 0) {
        throw refuse(
            "Custom dimensions can't be queried with joined tables yet. Remove the custom dimension or the joined table's fields.",
        );
    }
    const itemsMap = getItemMap(explore);
    const tableOf = (fieldId: FieldId) => {
        const item = itemsMap[fieldId];
        return item && 'table' in item ? item.table : undefined;
    };
    const labelOf = (fieldId: FieldId) =>
        itemsMap[fieldId]
            ? getItemLabelWithoutTableName(itemsMap[fieldId])
            : fieldId;
    const having = toHavingFilters(explore, metricQuery.filters.metrics);
    const metricIds = unique([
        ...metricQuery.metrics,
        ...having.map(({ fieldId }) => fieldId),
    ]);
    const { base: baseFilters, joined: joinedRules } = splitReportFilters(
        explore,
        metricQuery.filters.dimensions,
    );
    const joinedReport = toJoinedReportExplore(
        explore,
        joinedTable,
        baseFilters,
    );
    // A filtered joined report drops rows without a match, as SQL's WHERE
    const type = joinedRules.length > 0 ? 'inner' : join.type;
    // Grouped by the key, each group joins one row of each report
    const keyGrouped =
        metricQuery.dimensions.includes(join.on.left) ||
        (type === 'inner' && metricQuery.dimensions.includes(join.on.right));
    const { maxRows } = integration.query.limits;
    const sides = [
        {
            table: explore.baseTable,
            explore: toTableExplore(explore, explore.baseTable),
            key: join.on.left,
            filters: baseFilters,
        },
        {
            table: joinedTable,
            explore: joinedReport.explore,
            key: join.on.right,
            filters:
                joinedRules.length + joinedReport.dateRules.length > 0
                    ? {
                          id: `${nodeId}_filters`,
                          and: [...joinedReport.dateRules, ...joinedRules],
                      }
                    : undefined,
        },
    ].map((side) => {
        const metrics = toLiveRegroupMetrics({
            explore: side.explore,
            metricIds: metricIds.filter(
                (fieldId) => tableOf(fieldId) === side.table,
            ),
            across: keyGrouped ? null : labelOf(side.key),
        });
        // Every row at the query's grain and the key: the local step sorts and limits
        const fetchQuery: MetricQuery = {
            ...metricQuery,
            exploreName: explore.name,
            dimensions: unique([
                ...metricQuery.dimensions.filter(
                    (fieldId) => tableOf(fieldId) === side.table,
                ),
                side.key,
            ]),
            metrics: unique([
                ...metrics
                    .filter(({ combine }) => combine !== 'ratio')
                    .map(({ fieldId }) => fieldId),
                ...getLiveRegroupParts(metrics),
            ]),
            filters: side.filters ? { dimensions: side.filters } : {},
            customDimensions: [],
            tableCalculations: [],
            additionalMetrics: [],
            sorts: [],
            limit: maxRows,
        };
        // What each report is asked must be something it can answer
        assertLiveQuery(side.explore, fetchQuery);
        return { ...side, metrics, fetchQuery };
    });
    const [base, joined] = sides;
    return {
        fetches: [
            toLiveFetchNode({
                nodeId: VENDOR_NODE_ID,
                title: getTableLabel(explore, base.table),
                connectionUuid: apiSource.connectionUuid,
                compiled: compileLiveMetricQuery({
                    explore: base.explore,
                    metricQuery: base.fetchQuery,
                    timezone,
                    now,
                    readsEveryRow: true,
                }),
                needsEveryRow: true,
                narrowBy: getNarrowingFields(
                    explore,
                    base.table,
                    metricQuery.dimensions,
                ),
            }),
        ],
        dependentFetches: [
            {
                nodeId,
                title: getTableLabel(explore, joined.table),
                connectionUuid: apiSource.connectionUuid,
                explore: joined.explore,
                metricQuery: joined.fetchQuery,
                key: {
                    reads: VENDOR_NODE_ID,
                    from: join.on.left,
                    to: join.on.right,
                },
                timezone,
                now,
                narrowBy: getNarrowingFields(
                    explore,
                    joined.table,
                    metricQuery.dimensions,
                ),
            },
        ],
        local: {
            kind: 'regroup',
            nodeId: LOCAL_STEP_ID,
            reads: VENDOR_NODE_ID,
            joins: [{ ...join, type }],
            groupBy: metricQuery.dimensions,
            bins: [],
            metrics: [...base.metrics, ...joined.metrics],
            ...(having.length > 0 ? { having } : {}),
            sorts: metricQuery.sorts,
            limit: metricQuery.limit,
            output: [...metricQuery.dimensions, ...metricQuery.metrics],
        },
    };
};

const FIELD_REF = /\$\{\s*([A-Za-z0-9_]+)\s*\}/g;

const getLocalSql = (explore: Explore, fieldId: FieldId) => {
    const { fields } = getLiveExplore(explore);
    return Object.hasOwn(fields, fieldId)
        ? fields[fieldId].local?.sql
        : undefined;
};

/** The SQL the local step runs for a field; undefined for the vendor's fields. */
type LocalSqlOf = (fieldId: FieldId) => string | undefined;

/** Whether the query reads a field the local step computes. */
const readsLocalFields = (
    explore: Explore,
    metricQuery: MetricQuery,
    localSqlOf: LocalSqlOf,
) =>
    [
        ...metricQuery.dimensions,
        ...metricQuery.metrics,
        ...getApiSourceLocalBins(getLiveExplore(explore), metricQuery).map(
            ({ dimensionId }) => dimensionId,
        ),
    ].some((fieldId) => localSqlOf(fieldId) !== undefined);

/**
 * Whether the vendor answers a query without metrics with one row per
 * record, as it lists them, rather than one per group of its dimensions: a
 * Records source, or one that totals records itself, when the local step
 * computes none of the fields it reads.
 */
export const listsLiveRecords = (
    explore: Explore,
    metricQuery: MetricQuery,
): boolean => {
    const integration = getLiveIntegration(getLiveExplore(explore).integration);
    const { totalsRecords } = integration.query;
    if (integration.model.catalog.kind !== 'records' && !totalsRecords) {
        return false;
    }
    return !readsLocalFields(explore, metricQuery, (fieldId) =>
        totalsRecords?.expresses(explore, fieldId)
            ? undefined
            : getLocalSql(explore, fieldId),
    );
};

/**
 * Whether a vendor that totals records itself must list them for the local
 * step: for a composed dimension, a bin, or a total of composed SQL. Metrics
 * of metrics compute from the totals the vendor returns.
 */
const readsRecords = (
    explore: Explore,
    metricQuery: MetricQuery,
    localSqlOf: LocalSqlOf,
): boolean => {
    if (getApiSourceLocalBins(getLiveExplore(explore), metricQuery).length) {
        return true;
    }
    const itemsMap = getItemMap(explore);
    const needsRecords = (fieldId: FieldId, seen: FieldId[]): boolean => {
        const sql = localSqlOf(fieldId);
        if (sql === undefined) return false;
        const item = itemsMap[fieldId];
        if (!item || !isMetric(item) || ROW_AGGREGATES[item.type]) return true;
        // A metric reading itself is refused when the local step is planned
        if (seen.includes(fieldId)) return false;
        const table = explore.tables[item.table];
        return [...sql.matchAll(FIELD_REF)].some(([, name]) => {
            const metric =
                table && Object.hasOwn(table.metrics, name)
                    ? table.metrics[name]
                    : undefined;
            return (
                metric !== undefined &&
                needsRecords(getItemId(metric), [...seen, fieldId])
            );
        });
    };
    return [...metricQuery.dimensions, ...metricQuery.metrics].some((fieldId) =>
        needsRecords(fieldId, []),
    );
};

/**
 * A query reading fields stored YAML computes from other fields. The
 * vendor sends the fields they read: on a Records source every record, on
 * a Reports source rows at the grain of every dimension they read. DuckDB
 * computes each custom dimension, and each custom metric's input, on every
 * row; the rows regroup, Records metrics by their SQL function and Reports
 * metrics by their column, custom metrics by their type; then DuckDB
 * computes the metrics over other metrics. Filters on custom fields were
 * refused by the shared check.
 */
const planLocalFields = ({
    explore,
    metricQuery,
    joins: queried,
    timezone,
    now,
    localSqlOf = (fieldId) => getLocalSql(explore, fieldId),
    listsRecords = false,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    joins: CompiledExploreJoin[];
    timezone: string;
    now: Date;
    /** Defaults to every field stored YAML composes. */
    localSqlOf?: LocalSqlOf;
    /**
     * A vendor that totals records itself lists them instead, one row each,
     * each total read as the field it totals.
     */
    listsRecords?: boolean;
}): LivePipeline => {
    const apiSource = getLiveExplore(explore);
    const integration = getLiveIntegration(apiSource.integration);
    const joins = toLivePlannedJoins(explore, queried);
    const isRecords =
        listsRecords || integration.model.catalog.kind === 'records';
    const itemsMap = getItemMap(explore);
    const labelOf = (fieldId: FieldId) =>
        itemsMap[fieldId]
            ? getItemLabelWithoutTableName(itemsMap[fieldId])
            : fieldId;
    const refuse = (fieldId: FieldId, reason: string) =>
        refuseLiveQuery(
            'live_source.refused.custom_sql',
            `${labelOf(fieldId)} can't be computed on this live source: ${reason}.`,
        );
    const bins = getApiSourceLocalBins(apiSource, metricQuery);
    const binIds = new Set(bins.map(({ id }) => id));

    const derive = new Map<FieldId, LiveSqlColumn>();
    const compute = new Map<FieldId, LiveSqlColumn>();
    const regroupMetrics = new Map<FieldId, LiveRegroupMetric>();
    const vendorDimensions = new Set<FieldId>();
    // Reports metrics a custom metric reads row by row
    const rowMetrics = new Set<FieldId>();
    // Vendor metrics the query or a metric of metrics reads, regrouped
    const vendorMetrics = new Set<FieldId>();

    /** A field of the table `owner` belongs to, by name, as custom SQL reads it. */
    const fieldNamed = (
        owner: FieldId,
        name: string,
    ): CompiledDimension | CompiledMetric | undefined => {
        const item = itemsMap[owner];
        const table =
            explore.tables[
                item && 'table' in item ? item.table : explore.baseTable
            ];
        return (
            (table && Object.hasOwn(table.dimensions, name)
                ? table.dimensions[name]
                : undefined) ??
            (table && Object.hasOwn(table.metrics, name)
                ? table.metrics[name]
                : undefined)
        );
    };
    /** A vendor field as custom SQL reads it: typed as the field is. */
    const toTypedRef = (field: CompiledDimension | CompiledMetric) =>
        toLiveSqlTypedRef(
            getItemId(field),
            toResultColumnType(field, itemsMap),
        );

    /** SQL over each fetched row, for custom dimensions and metric inputs. */
    const toRowSql = (owner: FieldId, sql: string, seen: FieldId[]): string =>
        sql.replace(FIELD_REF, (_whole, name: string) => {
            const field = fieldNamed(owner, name);
            if (!field)
                throw refuse(
                    owner,
                    `it reads "${name}", which it doesn't have`,
                );
            const fieldId = getItemId(field);
            if (seen.includes(fieldId)) {
                throw refuse(owner, `it reads itself through "${name}"`);
            }
            const localSql = localSqlOf(fieldId);
            if (!isMetric(field)) {
                if (localSql === undefined) {
                    vendorDimensions.add(fieldId);
                    return toTypedRef(field);
                }
                return `(${toRowSql(owner, localSql, [...seen, fieldId])})`;
            }
            if (isRecords || localSql !== undefined) {
                throw refuse(
                    owner,
                    `it reads ${field.label} on every row, which is a metric`,
                );
            }
            rowMetrics.add(fieldId);
            return toTypedRef(field);
        });

    const deriveDimension = (fieldId: FieldId, seen: FieldId[] = []) => {
        const sql = localSqlOf(fieldId);
        if (sql === undefined || derive.has(fieldId)) return;
        derive.set(fieldId, {
            fieldId,
            sql: toRowSql(fieldId, sql, [...seen, fieldId]),
            label: labelOf(fieldId),
        });
    };

    const useMetric = (fieldId: FieldId, seen: FieldId[] = []): void => {
        const metric = itemsMap[fieldId];
        if (!metric || !isMetric(metric)) {
            throw new UnexpectedServerError(
                `Live explore "${explore.name}" has no metric "${fieldId}"`,
            );
        }
        const sql = localSqlOf(fieldId);
        if (sql === undefined) {
            vendorMetrics.add(fieldId);
            return;
        }
        if (seen.includes(fieldId)) {
            throw refuse(seen[0], `it reads itself through ${metric.label}`);
        }
        const aggregate = ROW_AGGREGATES[metric.type];
        if (aggregate) {
            if (regroupMetrics.has(fieldId)) return;
            const input = `${fieldId}__input`;
            derive.set(input, {
                fieldId: input,
                sql: toRowSql(fieldId, sql, [fieldId]),
                label: metric.label,
            });
            regroupMetrics.set(fieldId, {
                fieldId,
                combine: 'aggregate',
                aggregate,
                reads: input,
                type: DimensionType.NUMBER,
            });
            return;
        }
        if (compute.has(fieldId)) return;
        // A metric of metrics: computed once the rows regroup
        const groupSql = (
            owner: FieldId,
            text: string,
            path: FieldId[],
        ): string =>
            text.replace(FIELD_REF, (_whole, name: string) => {
                const field = fieldNamed(owner, name);
                if (!field) {
                    throw refuse(
                        owner,
                        `it reads "${name}", which it doesn't have`,
                    );
                }
                const refId = getItemId(field);
                if (!isMetric(field)) {
                    if (!metricQuery.dimensions.includes(refId)) {
                        throw refuse(
                            owner,
                            `it reads ${field.label}, which the query doesn't group by`,
                        );
                    }
                    return localSqlOf(refId) === undefined
                        ? toTypedRef(field)
                        : toLiveSqlColumnRef(refId);
                }
                if (path.includes(refId)) {
                    throw refuse(
                        owner,
                        `it reads itself through ${field.label}`,
                    );
                }
                const refSql = localSqlOf(refId);
                if (refSql !== undefined && !ROW_AGGREGATES[field.type]) {
                    return `(${groupSql(owner, refSql, [...path, refId])})`;
                }
                useMetric(refId, path);
                return toTypedRef(field);
            });
        compute.set(fieldId, {
            fieldId,
            sql: groupSql(fieldId, sql, [...seen, fieldId]),
            label: metric.label,
        });
    };

    metricQuery.dimensions.forEach((fieldId) => deriveDimension(fieldId));
    bins.forEach(({ dimensionId }) => deriveDimension(dimensionId));
    metricQuery.metrics.forEach((fieldId) => useMetric(fieldId));

    const fetchedDimensions = unique([
        ...metricQuery.dimensions.filter(
            (fieldId) => !binIds.has(fieldId) && !derive.has(fieldId),
        ),
        ...bins
            .map(({ dimensionId }) => dimensionId)
            .filter((fieldId) => !derive.has(fieldId)),
        ...vendorDimensions,
    ]);
    const vendorMetricIds = [...vendorMetrics];
    // On listed records, the metric whose column lists each total's field
    const listedFields = new Map<string, FieldId>();
    /**
     * A total the vendor would compute, from listed records: reading a
     * dimension over the field it totals, or the total's own column, which
     * lists that field, once per field.
     */
    const toListedTotal = (
        metric: Metric,
        aggregate: LiveRowAggregate,
    ): LiveRegroupMetric => {
        const fieldId = getItemId(metric);
        const apiNameOf = (id: FieldId) => apiSource.fields[id]?.apiName;
        const totalApiName = apiNameOf(fieldId);
        const recordField =
            totalApiName === undefined
                ? undefined
                : integration.query.totalsRecords?.reads(totalApiName);
        if (recordField === undefined) {
            throw new UnexpectedServerError(
                `Live explore "${explore.name}" can't list the field "${fieldId}" totals`,
            );
        }
        const dimension = Object.values(
            explore.tables[metric.table]?.dimensions ?? {},
        ).find(
            (item) =>
                !item.timeInterval &&
                apiNameOf(getItemId(item)) === recordField,
        );
        const reads =
            (dimension && getItemId(dimension)) ??
            listedFields.get(recordField) ??
            fieldId;
        listedFields.set(recordField, reads);
        return {
            fieldId,
            combine: 'aggregate',
            aggregate,
            reads,
            type:
                dimension && (aggregate === 'min' || aggregate === 'max')
                    ? dimension.type
                    : DimensionType.NUMBER,
        };
    };
    let vendorRegroup: LiveRegroupMetric[];
    if (isRecords) {
        vendorRegroup = vendorMetricIds.map((fieldId) => {
            const metric = itemsMap[fieldId] as Metric;
            const aggregate = ROW_AGGREGATES[metric.type];
            if (!aggregate) {
                throw refuseLiveQuery(
                    'live_source.refused.field_combination',
                    `${metric.label} can't be queried with custom fields. Query them separately.`,
                );
            }
            return listsRecords
                ? toListedTotal(metric, aggregate)
                : toLiveRowMetric(explore, metric, aggregate);
        });
    } else {
        // Dimensions fetched only for what custom fields read regroup away
        const regroupedAway = fetchedDimensions.filter(
            (fieldId) => !metricQuery.dimensions.includes(fieldId),
        );
        vendorRegroup = toLiveRegroupMetrics({
            explore,
            metricIds: vendorMetricIds,
            across:
                regroupedAway.length > 0
                    ? regroupedAway.map(labelOf).join(' and ')
                    : null,
        });
    }
    const allMetrics = [...vendorRegroup, ...regroupMetrics.values()];

    const having = toHavingFilters(explore, metricQuery.filters.metrics);
    // Rules on joined tables' fields filter the rows once they are joined
    const { base: baseFilters, joined: joinedWhere } =
        joins.length > 0
            ? splitJoinedFilters(explore, metricQuery.filters.dimensions)
            : { base: metricQuery.filters.dimensions, joined: [] };
    const { vendor, where } = isRecords
        ? splitDimensionFilters(explore, baseFilters)
        : { vendor: baseFilters, where: [] };
    const allWhere = [...where, ...joinedWhere];
    const local: LiveLocalStep = {
        kind: 'regroup',
        nodeId: LOCAL_STEP_ID,
        reads: VENDOR_NODE_ID,
        ...(joins.length > 0 ? { joins: joins.map(({ join }) => join) } : {}),
        derive: [...derive.values()],
        groupBy: metricQuery.dimensions,
        bins,
        metrics: allMetrics,
        ...(allWhere.length > 0 ? { where: allWhere } : {}),
        compute: [...compute.values()],
        ...(having.length > 0 ? { having } : {}),
        sorts: metricQuery.sorts,
        limit: metricQuery.limit,
        output: [...metricQuery.dimensions, ...metricQuery.metrics],
    };
    if (joins.length > 0) {
        return {
            ...toRecordsJoinFetches({
                explore,
                metricQuery,
                joins,
                needed: unique([
                    ...fetchedDimensions,
                    ...getLiveRegroupParts(vendorRegroup),
                    ...allWhere.map(({ fieldId }) => fieldId),
                ]),
                vendor,
                timezone,
                now,
            }),
            local,
        };
    }
    // Listed records read a total's field through the total itself
    const vendorParts = getLiveRegroupParts(vendorRegroup);
    const isListedTotal = (fieldId: FieldId) =>
        listsRecords && isMetric(itemsMap[fieldId]);
    const fetchQuery: MetricQuery = {
        ...metricQuery,
        dimensions: unique([
            ...fetchedDimensions,
            ...(isRecords
                ? vendorParts.filter((fieldId) => !isListedTotal(fieldId))
                : []),
            ...where.map(({ fieldId }) => fieldId),
        ]),
        metrics: isRecords
            ? unique(vendorParts.filter(isListedTotal))
            : unique([
                  ...vendorRegroup
                      .filter(({ combine }) => combine !== 'ratio')
                      .map(({ fieldId }) => fieldId),
                  ...getLiveRegroupParts(vendorRegroup),
                  ...rowMetrics,
              ]),
        filters: vendor ? { dimensions: vendor } : {},
        customDimensions: [],
        tableCalculations: [],
        additionalMetrics: [],
        // Sorted and limited after the local step, over every row
        sorts: [],
        limit: integration.query.limits.maxRows,
    };
    // What the vendor is asked must be something it can answer
    assertLiveQuery(explore, fetchQuery);
    return {
        fetches: [
            toLiveFetchNode({
                nodeId: VENDOR_NODE_ID,
                title: explore.label,
                connectionUuid: apiSource.connectionUuid,
                compiled: compileLiveMetricQuery({
                    explore,
                    metricQuery: fetchQuery,
                    timezone,
                    now,
                    ...(listsRecords ? { listsRecords } : {}),
                }),
                needsEveryRow: true,
                ...(listsRecords
                    ? {
                          narrowBy: getNarrowingFields(
                              explore,
                              explore.baseTable,
                              metricQuery.dimensions,
                          ),
                      }
                    : {}),
            }),
        ],
        local,
    };
};

/**
 * A query the vendor answers but can't sort, or can't be trusted to
 * filter: it sends every row the query reads, with the fields those
 * filters read, and the local step filters, sorts and limits them. Each
 * row stays a row.
 */
const planLocalRows = ({
    explore,
    metricQuery,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    timezone: string;
    now: Date;
}): LivePipeline => {
    const apiSource = getLiveExplore(explore);
    const compiled = compileLiveMetricQuery({
        explore,
        metricQuery: {
            ...metricQuery,
            // Sorted and limited by the local step, over every row
            sorts: [],
            limit: getLiveIntegration(apiSource.integration).query.limits
                .maxRows,
        },
        timezone,
        now,
        readsEveryRow: true,
    });
    return {
        fetches: [
            toLiveFetchNode({
                nodeId: VENDOR_NODE_ID,
                title: explore.label,
                connectionUuid: apiSource.connectionUuid,
                compiled,
                needsEveryRow: true,
                narrowBy: getNarrowingFields(
                    explore,
                    explore.baseTable,
                    metricQuery.dimensions,
                ),
            }),
        ],
        local: {
            kind: 'regroup',
            nodeId: LOCAL_STEP_ID,
            reads: VENDOR_NODE_ID,
            keepsRows: true,
            groupBy: metricQuery.dimensions,
            bins: [],
            metrics: metricQuery.metrics.map((fieldId) => ({
                fieldId,
                combine: 'only',
            })),
            sorts: metricQuery.sorts,
            limit: metricQuery.limit,
        },
    };
};

/** One vendor fetch answering the whole query, returned as the vendor sent it. */
const planPassThrough = ({
    explore,
    metricQuery,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    timezone: string;
    now: Date;
}): LivePipeline => ({
    fetches: [
        toLiveFetchNode({
            nodeId: VENDOR_NODE_ID,
            title: explore.label,
            connectionUuid: getLiveExplore(explore).connectionUuid,
            compiled: compileLiveMetricQuery({
                explore,
                metricQuery,
                timezone,
                now,
            }),
            needsEveryRow: false,
        }),
    ],
    local: {
        kind: 'pass_through',
        nodeId: LOCAL_STEP_ID,
        reads: VENDOR_NODE_ID,
    },
});

/**
 * Adds the filters the fetch a regroup reads couldn't apply, such as
 * Pylon's first response, to the rows the local step reads, whatever
 * planned it. The fetch reads the fields they filter on.
 */
const withFetchFilters = (
    explore: Explore,
    pipeline: LivePipeline,
): LivePipeline => {
    const { local } = pipeline;
    if (local.kind !== 'regroup') return pipeline;
    const fetch = pipeline.fetches.find(
        ({ query }) => query.nodeId === local.reads,
    );
    const filters = (fetch?.compiled.localFilters ?? []).map((rule) => {
        const filter = toLiveRowFilter(explore, rule);
        if (!filter) {
            throw new UnexpectedServerError(
                `Live explore "${explore.name}" filters "${rule.target.fieldId}" on our side with "${rule.operator}", which the local step can't apply`,
            );
        }
        return filter;
    });
    return filters.length > 0
        ? {
              ...pipeline,
              local: { ...local, where: [...(local.where ?? []), ...filters] },
          }
        : pipeline;
};

/**
 * Splits a query on a live source explore into vendor fetches and a local
 * step. On a Records source, metrics typed as SQL functions are computed in
 * the local step from the records one fetch reads. Otherwise the vendor
 * answers what it can group by itself in one fetch, passed through; bins it
 * can't group by are regrouped in the local step. A vendor that totals
 * records itself (`totalsRecords`) answers in one fetch what it can say whole,
 * joined tables included; the rest computes in the local step from its
 * totals, or from the records it lists, joined fields among them. Refusals
 * come first, from the shared check (`getApiSourceQueryIssues`).
 */
const planQuery = ({
    explore,
    metricQuery,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    timezone: string;
    now: Date;
}): LivePipeline => {
    const joins = getQueriedJoins(explore, metricQuery);
    const integration = getLiveIntegration(getLiveExplore(explore).integration);
    const { totalsRecords } = integration.query;
    if (totalsRecords) {
        const localSqlOf: LocalSqlOf = (fieldId) =>
            totalsRecords.expresses(explore, fieldId)
                ? undefined
                : getLocalSql(explore, fieldId);
        // The vendor answers what it can say whole
        if (!readsLocalFields(explore, metricQuery, localSqlOf)) {
            return planPassThrough({ explore, metricQuery, timezone, now });
        }
        // Its one request follows the joins too, reading joined fields
        // through lookups as its own, so the local step joins nothing; its
        // compile refuses a join it can't follow
        return readsRecords(explore, metricQuery, localSqlOf)
            ? planLocalFields({
                  explore,
                  metricQuery,
                  joins: [],
                  timezone,
                  now,
                  listsRecords: true,
              })
            : planLocalFields({
                  explore,
                  metricQuery,
                  joins: [],
                  timezone,
                  now,
                  localSqlOf,
              });
    }
    if (
        readsLocalFields(explore, metricQuery, (fieldId) =>
            getLocalSql(explore, fieldId),
        )
    ) {
        return planLocalFields({ explore, metricQuery, joins, timezone, now });
    }
    if (joins.length > 0) {
        const { kind } = getLiveIntegration(getLiveExplore(explore).integration)
            .model.catalog;
        return kind === 'reports'
            ? planReportsJoins({ explore, metricQuery, joins, timezone, now })
            : planRecordsJoins({ explore, metricQuery, joins, timezone, now });
    }
    const rowMetrics = getLiveRowMetrics(explore, metricQuery);
    if (rowMetrics) {
        return planRowMetrics({
            explore,
            metricQuery,
            metrics: rowMetrics,
            timezone,
            now,
        });
    }
    const bins = getApiSourceLocalBins(getLiveExplore(explore), metricQuery);
    if (bins.length > 0) {
        return planLocalBins({ explore, metricQuery, bins, timezone, now });
    }
    const compiled = compileLiveMetricQuery({
        explore,
        metricQuery,
        timezone,
        now,
    });
    if (compiled.localSorts.length > 0 || compiled.localFilters.length > 0) {
        return planLocalRows({ explore, metricQuery, timezone, now });
    }
    return {
        fetches: [
            toLiveFetchNode({
                nodeId: VENDOR_NODE_ID,
                title: explore.label,
                connectionUuid: getLiveExplore(explore).connectionUuid,
                compiled,
                // The pass-through step returns the fetch as the vendor sent it
                needsEveryRow: false,
            }),
        ],
        local: {
            kind: 'pass_through',
            nodeId: LOCAL_STEP_ID,
            reads: VENDOR_NODE_ID,
        },
    };
};

/** `planQuery`, with the filters its fetch couldn't apply run by the local step. */
export const planLiveQuery = (args: {
    explore: Explore;
    metricQuery: MetricQuery;
    timezone: string;
    now: Date;
}): LivePipeline => withFetchFilters(args.explore, planQuery(args));

/** The one fetch of a plan the async query path runs as a single api call. */
export const getSingleLiveFetch = ({
    fetches,
}: LivePipeline): LiveFetchNode => {
    if (fetches.length !== 1) {
        throw new UnexpectedServerError(
            `Live queries run one vendor fetch, this plan has ${fetches.length}`,
        );
    }
    return fetches[0];
};

/**
 * A plan whose live query must return every row it matches, because SQL
 * reads all of them: its fetch refuses when cut short, naming the fields
 * that narrow it, instead of answering from part of the rows.
 */
export const readEveryLiveRow = (
    explore: Explore,
    pipeline: LivePipeline,
): LivePipeline => ({
    ...pipeline,
    fetches: pipeline.fetches.map((fetch) => ({
        ...fetch,
        needsEveryRow: true,
        narrowBy:
            fetch.narrowBy ??
            getNarrowingFields(explore, explore.baseTable, []),
    })),
});
