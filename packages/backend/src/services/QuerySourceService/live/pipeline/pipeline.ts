import {
    assertUnreachable,
    QuerySourceType,
    UnexpectedServerError,
    type ApiSourceQuery,
    type ItemsMap,
    type QueryNodeId,
    type ResultColumns,
} from '@lightdash/common';
import { assertLiveResultComplete, toLiveResult } from '../explores/build';
import type { CompiledLiveQuery } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';
import { tooManyRowsError } from '../query/rows';
import type { LiveQueryResult } from '../query/run';
import { regroupLiveRows, type LiveRegroup } from './regroup';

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
};

/**
 * The composer step over the fetches' rows: pass-through returns the one
 * fetch it reads as it is; regroup groups its rows by fewer or coarser
 * dimensions, combining each metric by its additivity.
 */
export type LiveComposeNode =
    | { kind: 'pass_through'; nodeId: QueryNodeId; reads: QueryNodeId }
    | ({
          kind: 'regroup';
          nodeId: QueryNodeId;
          reads: QueryNodeId;
      } & LiveRegroup);

/** A query on a live source explore as vendor fetches and one composer step. */
export type LivePipeline = {
    fetches: LiveFetchNode[];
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
}: {
    nodeId: QueryNodeId;
    /** What the user calls what this fetch reads, such as the explore's label. */
    title: string;
    connectionUuid: string;
    compiled: CompiledLiveQuery;
    needsEveryRow: boolean;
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
});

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
        throw refuseLiveQuery(
            'live_source.refused.row_limit',
            `${tooManyRowsError({ label, maxRows }).message} "${fetch.query.title}" was cut off.`,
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

/** Runs the composer step over the rows of every fetch, by node id. */
export const runLiveCompose = (
    { compose }: LivePipeline,
    rowsByNodeId: Record<QueryNodeId, LiveRows>,
): LiveRows => {
    const rows = rowsByNodeId[compose.reads];
    if (!rows) {
        throw new UnexpectedServerError(
            `Live pipeline fetch "${compose.reads}" returned no rows`,
        );
    }
    switch (compose.kind) {
        case 'pass_through':
            return rows;
        case 'regroup':
            return regroupLiveRows(rows, compose);
        default:
            return assertUnreachable(compose, 'Unknown live composer step');
    }
};

/**
 * Reads every fetch's result, complete or refused, before the composer step
 * sees any of them, then runs it.
 */
export const composeLiveFetches = ({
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
}): LiveRows => {
    const { compose } = pipeline;
    // Regrouping would total only the rows it reads: the fetch must refuse
    // when cut short, and hand over every row, unsorted and unsliced
    if (compose.kind === 'regroup') {
        const fetch = pipeline.fetches.find(
            ({ query }) => query.nodeId === compose.reads,
        );
        if (
            fetch &&
            (!fetch.needsEveryRow ||
                fetch.compiled.localSorts.length > 0 ||
                fetch.compiled.limit < fetch.compiled.requestLimit)
        ) {
            throw new UnexpectedServerError(
                `Live pipeline regroups fetch "${compose.reads}", which doesn't read every row`,
            );
        }
    }
    const rowsByNodeId = Object.fromEntries(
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
    return runLiveCompose(pipeline, rowsByNodeId);
};
