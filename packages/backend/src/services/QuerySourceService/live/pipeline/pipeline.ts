import {
    assertUnreachable,
    FilterOperator,
    getItemMap,
    getLiveNativeDialect,
    ParameterError,
    QuerySourceType,
    UnexpectedServerError,
    type ApiConnectorType,
    type ApiSourceQuery,
    type Explore,
    type FieldId,
    type ItemsMap,
    type MetricQuery,
    type QueryNodeId,
    type ResultColumns,
} from '@lightdash/common';
import { compileLiveMetricQuery, toLiveResult } from '../explores/build';
import { getLiveExplore, type CompiledLiveQuery } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';
import { tooManyRowsError } from '../query/rows';
import type { LiveQueryResult } from '../query/run';
import type { LiveJoin } from './join';
import { runLiveRegroup } from './localSql';
import type { LiveRegroup } from './regroupPlan';
import type { LiveSqlColumn } from './sql';

/**
 * A vendor fetch: an api node whose request the integration compiled from a
 * metric query, so its rows can be read back as the query's fields.
 */
export type LiveFetchNode = {
    query: ApiSourceQuery & { nodeId: QueryNodeId; title: string };
    compiled: CompiledLiveQuery;
    /**
     * The local step combines, filters or sorts this fetch's rows, so a
     * fetch the API cut short refuses the query instead of answering from
     * the rows it read. A pass-through fetch returns its first rows.
     */
    needsEveryRow: boolean;
    /**
     * Fields the vendor filters on, named when the fetch is refused for
     * having more rows than one query reads.
     */
    narrowBy?: string[];
};

/**
 * A vendor fetch that runs after another: it reads the records whose
 * `key.to` field equals one of the `key.from` values in the rows of the
 * fetch it depends on, so it compiles only once those rows are read.
 * The local step joins its rows to them. It always reads every row it needs.
 */
export type LiveDependentFetchNode = {
    nodeId: QueryNodeId;
    title: string;
    connectionUuid: string;
    /** The explore of the one table the fetch reads. */
    explore: Explore;
    /**
     * The fetch's query before the key filter, with no sorts: no metrics on
     * a Records table; a report's metrics at the query's grain.
     */
    metricQuery: MetricQuery;
    key: { reads: QueryNodeId; from: FieldId; to: FieldId };
    timezone: string;
    now: Date;
    /** See `LiveFetchNode.narrowBy`. */
    narrowBy?: string[];
};

/**
 * The local step over the fetches' rows: pass-through returns the one
 * fetch it reads as it is; regroup runs one DuckDB query over the fetches'
 * rows (`runLiveRegroup`): it joins the rows of the fetches its joins
 * read, adds `derive` columns, filters, bins, groups by fewer or coarser
 * dimensions combining each metric by its additivity, adds `compute`
 * columns, then filters the metrics, sorts and limits.
 */
export type LiveLocalStep =
    | { kind: 'pass_through'; nodeId: QueryNodeId; reads: QueryNodeId }
    | ({
          kind: 'regroup';
          nodeId: QueryNodeId;
          reads: QueryNodeId;
          joins?: LiveJoin[];
          /** Columns each fetched row gains, such as custom dimensions. */
          derive?: LiveSqlColumn[];
          /** Columns each regrouped row gains, such as metrics of metrics. */
          compute?: LiveSqlColumn[];
      } & LiveRegroup);

/**
 * A query on a live source explore as vendor fetches and one local step.
 * Dependent fetches run after the fetches they depend on.
 */
export type LivePipeline = {
    fetches: LiveFetchNode[];
    dependentFetches?: LiveDependentFetchNode[];
    local: LiveLocalStep;
};

/** Rows keyed by field id, as a live explore query returns them. */
export type LiveRows = {
    rows: Record<string, unknown>[];
    columns: ResultColumns;
};

/** A vendor fetch on the live source behind `connectionUuid`. */
export const toLiveFetchNode = ({
    nodeId,
    title,
    connectionUuid,
    integration,
    compiled,
    needsEveryRow,
    narrowBy,
}: {
    nodeId: QueryNodeId;
    /** What the user calls what this fetch reads, such as the explore's label. */
    title: string;
    connectionUuid: string;
    /** The source's integration, whose own language the request is in. */
    integration: ApiConnectorType;
    compiled: CompiledLiveQuery;
    needsEveryRow: boolean;
    narrowBy?: string[];
}): LiveFetchNode => ({
    query: {
        sourceType: QuerySourceType.API,
        nodeId,
        title,
        connectionUuid,
        payload: {
            kind: 'query',
            query: compiled.query,
            dialect: getLiveNativeDialect(integration),
        },
        limit: compiled.requestLimit,
    },
    compiled,
    needsEveryRow,
    ...(narrowBy && narrowBy.length > 0 ? { narrowBy } : {}),
});

/** "A", "A or B", "A, B or C". */
export const toOrList = (items: string[]) =>
    items.length > 1
        ? `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`
        : (items[0] ?? '');

/**
 * A refusal for too many rows, naming the fields that would narrow the
 * fetch; any other error as it is.
 */
export const toNarrowedRowLimitError = (
    fetch: Pick<LiveFetchNode, 'narrowBy'>,
    error: unknown,
): unknown => {
    if (
        !(error instanceof ParameterError) ||
        error.data?.liveSourceErrorCode !== 'live_source.refused.row_limit' ||
        !fetch.narrowBy?.length
    ) {
        return error;
    }
    return refuseLiveQuery(
        'live_source.refused.row_limit',
        `${error.message} Filter by ${toOrList(fetch.narrowBy)} to narrow it.`,
    );
};

/**
 * The rows one fetch hands the local step: every row the query needs, or
 * a refusal, read back as the query's fields.
 */
export const toLiveFetchRows = ({
    fetch,
    result,
    fields,
    label,
    maxRows,
}: {
    fetch: LiveFetchNode;
    result: LiveQueryResult;
    fields: ItemsMap;
    label: string;
    maxRows: number;
}): LiveRows => {
    if (fetch.needsEveryRow && result.hasMoreRows) {
        throw toNarrowedRowLimitError(
            fetch,
            refuseLiveQuery(
                'live_source.refused.row_limit',
                `${tooManyRowsError({ label, maxRows }).message} "${fetch.query.title}" was cut off.`,
            ),
        );
    }
    return toLiveResult({
        compiled: fetch.compiled,
        rows: result.rows,
        fields,
    });
};

/**
 * Runs the local step over the rows of every fetch, by node id: a regroup
 * runs as SQL, with Composer or without it.
 */
export const runLiveLocalStep = (
    { local }: LivePipeline,
    rowsByNodeId: Record<QueryNodeId, LiveRows>,
): Promise<LiveRows> => {
    switch (local.kind) {
        case 'pass_through': {
            const rows = rowsByNodeId[local.reads];
            if (!rows) {
                throw new UnexpectedServerError(
                    `Live pipeline fetch "${local.reads}" returned no rows`,
                );
            }
            return Promise.resolve(rows);
        }
        case 'regroup':
            return runLiveRegroup(local, rowsByNodeId);
        default:
            return assertUnreachable(local, 'Unknown live local step');
    }
};

/** A fetch the local step combines must read every row it needs. */
const assertReadsEveryRow = (fetch: LiveFetchNode) => {
    // Combining would total only the rows it reads: the fetch must refuse
    // when cut short, and hand over every row, unsorted and unsliced
    if (
        !fetch.needsEveryRow ||
        fetch.compiled.localSorts.length > 0 ||
        fetch.compiled.limit < fetch.compiled.requestLimit
    ) {
        throw new UnexpectedServerError(
            `Live pipeline combines fetch "${fetch.query.nodeId}", which doesn't read every row`,
        );
    }
};

/**
 * Reads every fetch's result, complete or refused, before the local step
 * sees any of them.
 */
const readLiveFetches = ({
    pipeline,
    resultsByNodeId,
    fields,
    label,
    maxRows,
}: {
    pipeline: LivePipeline;
    resultsByNodeId: Record<QueryNodeId, LiveQueryResult>;
    fields: ItemsMap;
    label: string;
    maxRows: number;
}): Record<QueryNodeId, LiveRows> => {
    const { local } = pipeline;
    const read = pipeline.fetches.find(
        ({ query }) => query.nodeId === local.reads,
    );
    if (read && local.kind === 'regroup') assertReadsEveryRow(read);
    // Rows the vendor can't sort or filter itself go through the local step
    if (
        read &&
        local.kind === 'pass_through' &&
        (read.compiled.localSorts.length > 0 ||
            read.compiled.localFilters.length > 0)
    ) {
        throw new UnexpectedServerError(
            `Live pipeline passes fetch "${read.query.nodeId}" through, which needs the local step`,
        );
    }
    return Object.fromEntries(
        pipeline.fetches.map((fetch) => {
            const result = resultsByNodeId[fetch.query.nodeId];
            if (!result) {
                throw new UnexpectedServerError(
                    `Live pipeline fetch "${fetch.query.nodeId}" has no result`,
                );
            }
            return [
                fetch.query.nodeId,
                toLiveFetchRows({ fetch, result, fields, label, maxRows }),
            ];
        }),
    );
};

/**
 * Reads every fetch's result, complete or refused, then runs the local
 * step. For pipelines without dependent fetches.
 */
export const runLiveLocalStepOnFetches = (args: {
    pipeline: LivePipeline;
    resultsByNodeId: Record<QueryNodeId, LiveQueryResult>;
    fields: ItemsMap;
    label: string;
    maxRows: number;
}): Promise<LiveRows> => {
    if ((args.pipeline.dependentFetches ?? []).length > 0) {
        throw new UnexpectedServerError(
            'Live pipeline has dependent fetches, which run with runLivePipeline',
        );
    }
    return runLiveLocalStep(args.pipeline, readLiveFetches(args));
};

/** The `key.to` values a dependent fetch reads: the distinct keys in `rows`. */
const getDependentKeys = (
    { key }: LiveDependentFetchNode,
    rows: LiveRows,
): string[] => [
    ...new Set(
        rows.rows.flatMap((row) => {
            const value = row[key.from];
            return value === null || value === undefined ? [] : [String(value)];
        }),
    ),
];

/**
 * A dependent fetch compiled for the keys it reads, which filter its
 * records to those equal to one of them. With no keys it compiles
 * unfiltered, for its columns only: there is nothing to read.
 */
const toDependentFetchNode = (
    dependent: LiveDependentFetchNode,
    keys: string[],
): LiveFetchNode => {
    const { metricQuery, key } = dependent;
    const keyRules =
        keys.length > 0
            ? [
                  {
                      id: `${dependent.nodeId}_key`,
                      target: { fieldId: key.to },
                      operator: FilterOperator.EQUALS,
                      values: keys,
                  },
              ]
            : [];
    const existing = metricQuery.filters.dimensions;
    const compiled = compileLiveMetricQuery({
        explore: dependent.explore,
        metricQuery: {
            ...metricQuery,
            filters: {
                ...metricQuery.filters,
                dimensions: {
                    id: `${dependent.nodeId}_filters`,
                    and: existing ? [existing, ...keyRules] : keyRules,
                },
            },
        },
        timezone: dependent.timezone,
        now: dependent.now,
        readsEveryRow: true,
    });
    // The local step filters only the rows it regroups, not a joined table's
    if (compiled.localFilters.length > 0) {
        throw refuseLiveQuery(
            'live_source.refused.join',
            `"${dependent.title}" can't be filtered on ${compiled.localFilters
                .map(({ target }) => {
                    const item = getItemMap(dependent.explore)[target.fieldId];
                    return item && 'label' in item
                        ? item.label
                        : target.fieldId;
                })
                .join(
                    ', ',
                )} when it's joined. Remove the filter or query it on its own.`,
        );
    }
    return toLiveFetchNode({
        nodeId: dependent.nodeId,
        title: dependent.title,
        connectionUuid: dependent.connectionUuid,
        integration: getLiveExplore(dependent.explore).integration,
        compiled,
        needsEveryRow: true,
        narrowBy: dependent.narrowBy,
    });
};

/**
 * Runs a pipeline from its fetches' results: reads them, complete or
 * refused, runs each dependent fetch through `runFetch` with the keys of
 * the rows it depends on, refusing one cut short, then runs the local
 * step over all of them.
 */
export const runLivePipeline = async ({
    pipeline,
    resultsByNodeId,
    runFetch,
    fields,
    label,
    maxRows,
}: {
    pipeline: LivePipeline;
    resultsByNodeId: Record<QueryNodeId, LiveQueryResult>;
    runFetch: (fetch: LiveFetchNode) => Promise<LiveQueryResult>;
    fields: ItemsMap;
    label: string;
    maxRows: number;
}): Promise<LiveRows> => {
    const rowsByNodeId = readLiveFetches({
        pipeline,
        resultsByNodeId,
        fields,
        label,
        maxRows,
    });
    const dependentRows = await Promise.all(
        (pipeline.dependentFetches ?? []).map(
            async (dependent): Promise<[QueryNodeId, LiveRows]> => {
                const rows = rowsByNodeId[dependent.key.reads];
                if (!rows) {
                    throw new UnexpectedServerError(
                        `Live pipeline fetch "${dependent.nodeId}" depends on "${dependent.key.reads}", which no fetch reads`,
                    );
                }
                const keys = getDependentKeys(dependent, rows);
                // Nothing to look up: an empty fetch, never a call
                if (keys.length === 0) {
                    const { compiled } = toDependentFetchNode(dependent, []);
                    return [
                        dependent.nodeId,
                        toLiveResult({ compiled, rows: [], fields }),
                    ];
                }
                const fetch = toDependentFetchNode(dependent, keys);
                assertReadsEveryRow(fetch);
                const result = await runFetch(fetch).catch((error) => {
                    throw toNarrowedRowLimitError(fetch, error);
                });
                return [
                    dependent.nodeId,
                    toLiveFetchRows({
                        fetch,
                        result,
                        fields,
                        label,
                        maxRows,
                    }),
                ];
            },
        ),
    );
    return runLiveLocalStep(pipeline, {
        ...rowsByNodeId,
        ...Object.fromEntries(dependentRows),
    });
};
