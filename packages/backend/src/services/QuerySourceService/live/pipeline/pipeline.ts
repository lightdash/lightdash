import {
    assertUnreachable,
    FilterOperator,
    ParameterError,
    QuerySourceType,
    UnexpectedServerError,
    type ApiSourceQuery,
    type Explore,
    type FieldId,
    type ItemsMap,
    type MetricQuery,
    type QueryNodeId,
    type ResultColumns,
} from '@lightdash/common';
import {
    assertLiveResultComplete,
    compileLiveMetricQuery,
    toLiveResult,
} from '../explores/build';
import type { CompiledLiveQuery } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';
import { tooManyRowsError } from '../query/rows';
import type { LiveQueryResult } from '../query/run';
import { joinLiveRows, type LiveJoin } from './join';
import { finishLiveRows, groupLiveRows, type LiveRegroup } from './regroup';
import { addLiveSqlColumns, type LiveSqlColumn } from './sql';

/**
 * A vendor fetch: an api node whose request the integration compiled from a
 * metric query, so its rows can be read back as the query's fields.
 */
export type LiveFetchNode = {
    query: ApiSourceQuery & { nodeId: QueryNodeId; title: string };
    compiled: CompiledLiveQuery;
    /**
     * The composer step combines this fetch's rows (regroups, joins), so a
     * fetch the API cut short refuses the query instead of totalling the
     * rows it read. A pass-through fetch keeps today's rule: only rows
     * sorted on our side need every row.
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
 * Composer joins its rows to them. It always reads every row it needs.
 */
export type LiveDependentFetchNode = {
    nodeId: QueryNodeId;
    title: string;
    connectionUuid: string;
    /** The explore of the one table the fetch reads. */
    explore: Explore;
    /** The fetch's query before the key filter: no metrics, no sorts. */
    metricQuery: MetricQuery;
    key: { reads: QueryNodeId; from: FieldId; to: FieldId };
    timezone: string;
    now: Date;
    /** See `LiveFetchNode.narrowBy`. */
    narrowBy?: string[];
};

/**
 * The composer step over the fetches' rows: pass-through returns the one
 * fetch it reads as it is; regroup groups its rows by fewer or coarser
 * dimensions, combining each metric by its additivity, after joining the
 * rows of the fetches its joins read. DuckDB adds `derive` columns to the
 * rows before they regroup, and `compute` columns to the regrouped rows
 * before they are filtered, sorted and limited.
 */
export type LiveComposeNode =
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
 * A query on a live source explore as vendor fetches and one composer step.
 * Dependent fetches run after the fetches they depend on.
 */
export type LivePipeline = {
    fetches: LiveFetchNode[];
    dependentFetches?: LiveDependentFetchNode[];
    compose: LiveComposeNode;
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
    compiled,
    needsEveryRow,
    narrowBy,
}: {
    nodeId: QueryNodeId;
    /** What the user calls what this fetch reads, such as the explore's label. */
    title: string;
    connectionUuid: string;
    compiled: CompiledLiveQuery;
    needsEveryRow: boolean;
    narrowBy?: string[];
}): LiveFetchNode => ({
    query: {
        sourceType: QuerySourceType.API,
        nodeId,
        title,
        connectionUuid,
        payload: { kind: 'query', query: compiled.query },
        limit: compiled.requestLimit,
    },
    compiled,
    needsEveryRow,
    ...(narrowBy && narrowBy.length > 0 ? { narrowBy } : {}),
});

/** "A", "A or B", "A, B or C". */
const toOrList = (items: string[]) =>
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
 * The rows one fetch hands the composer step: every row the query needs, or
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
    assertLiveResultComplete({
        compiled: fetch.compiled,
        hasMoreRows: result.hasMoreRows,
        label,
        maxRows,
    });
    return toLiveResult({
        compiled: fetch.compiled,
        rows: result.rows,
        fields,
    });
};

/** The rows a composer step reads, with the rows its joins read joined on. */
const getComposeRows = (
    compose: LiveComposeNode,
    rowsByNodeId: Record<QueryNodeId, LiveRows>,
): LiveRows => {
    const rows = rowsByNodeId[compose.reads];
    if (!rows) {
        throw new UnexpectedServerError(
            `Live pipeline fetch "${compose.reads}" returned no rows`,
        );
    }
    if (compose.kind !== 'regroup') return rows;
    return joinLiveRows(
        rows,
        (compose.joins ?? []).map((join) => {
            const joined = rowsByNodeId[join.reads];
            if (!joined) {
                throw new UnexpectedServerError(
                    `Live pipeline fetch "${join.reads}" returned no rows`,
                );
            }
            return { join, rows: joined };
        }),
    );
};

const hasSqlColumns = (compose: LiveComposeNode) =>
    compose.kind === 'regroup' &&
    ((compose.derive ?? []).length > 0 || (compose.compute ?? []).length > 0);

/**
 * Runs the composer step over the rows of every fetch, by node id. For
 * steps without SQL columns, which run with `runLivePipeline`.
 */
export const runLiveCompose = (
    { compose }: LivePipeline,
    rowsByNodeId: Record<QueryNodeId, LiveRows>,
): LiveRows => {
    if (hasSqlColumns(compose)) {
        throw new UnexpectedServerError(
            'Live composer step has SQL columns, which run with runLivePipeline',
        );
    }
    const rows = getComposeRows(compose, rowsByNodeId);
    switch (compose.kind) {
        case 'pass_through':
            return rows;
        case 'regroup':
            return finishLiveRows(groupLiveRows(rows, compose), compose);
        default:
            return assertUnreachable(compose, 'Unknown live composer step');
    }
};

/**
 * Runs the composer step, with its SQL columns: DuckDB adds the derived
 * columns to the rows before they regroup, and the computed ones to the
 * regrouped rows before they are filtered, sorted and limited.
 */
const runLiveComposeWithSql = async (
    pipeline: LivePipeline,
    rowsByNodeId: Record<QueryNodeId, LiveRows>,
): Promise<LiveRows> => {
    const { compose } = pipeline;
    if (compose.kind !== 'regroup' || !hasSqlColumns(compose)) {
        return runLiveCompose(pipeline, rowsByNodeId);
    }
    const derived = await addLiveSqlColumns(
        getComposeRows(compose, rowsByNodeId),
        compose.derive ?? [],
    );
    const grouped = groupLiveRows(derived, compose);
    const computed = await addLiveSqlColumns(grouped, compose.compute ?? []);
    return finishLiveRows({ ...computed, binIds: grouped.binIds }, compose);
};

/** A fetch the composer step combines must read every row it needs. */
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
 * Reads every fetch's result, complete or refused, before the composer step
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
    const { compose } = pipeline;
    if (compose.kind === 'regroup') {
        const fetch = pipeline.fetches.find(
            ({ query }) => query.nodeId === compose.reads,
        );
        if (fetch) assertReadsEveryRow(fetch);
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
 * Reads every fetch's result, complete or refused, then runs the composer
 * step. For pipelines without dependent fetches or SQL columns.
 */
export const composeLiveFetches = (args: {
    pipeline: LivePipeline;
    resultsByNodeId: Record<QueryNodeId, LiveQueryResult>;
    fields: ItemsMap;
    label: string;
    maxRows: number;
}): LiveRows => {
    if ((args.pipeline.dependentFetches ?? []).length > 0) {
        throw new UnexpectedServerError(
            'Live pipeline has dependent fetches, which run with runLivePipeline',
        );
    }
    return runLiveCompose(args.pipeline, readLiveFetches(args));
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
    return toLiveFetchNode({
        nodeId: dependent.nodeId,
        title: dependent.title,
        connectionUuid: dependent.connectionUuid,
        compiled: compileLiveMetricQuery({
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
        }),
        needsEveryRow: true,
        narrowBy: dependent.narrowBy,
    });
};

/**
 * Runs a pipeline from its fetches' results: reads them, complete or
 * refused, runs each dependent fetch through `runFetch` with the keys of
 * the rows it depends on, refusing one cut short, then runs the composer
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
    return runLiveComposeWithSql(pipeline, {
        ...rowsByNodeId,
        ...Object.fromEntries(dependentRows),
    });
};
