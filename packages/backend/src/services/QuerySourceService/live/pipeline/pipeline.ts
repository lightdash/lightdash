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
 * The composer step over the fetches' rows. Pass-through for now: it returns
 * the one fetch it reads as it is.
 */
export type LiveComposeNode = {
    kind: 'pass_through';
    nodeId: QueryNodeId;
    reads: QueryNodeId;
};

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
    switch (compose.kind) {
        case 'pass_through': {
            const rows = rowsByNodeId[compose.reads];
            if (!rows) {
                throw new UnexpectedServerError(
                    `Live pipeline fetch "${compose.reads}" returned no rows`,
                );
            }
            return rows;
        }
        default:
            return assertUnreachable(
                compose.kind,
                'Unknown live composer step',
            );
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
