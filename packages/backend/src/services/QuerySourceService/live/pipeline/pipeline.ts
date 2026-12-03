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
import type { LiveQueryResult } from '../query/run';

/**
 * A vendor fetch: an api node whose request the integration compiled from a
 * metric query, so its rows can be read back as the query's fields.
 */
export type LiveFetchNode = {
    query: ApiSourceQuery & { nodeId: QueryNodeId };
    compiled: CompiledLiveQuery;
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
    connectionUuid,
    compiled,
}: {
    nodeId: QueryNodeId;
    connectionUuid: string;
    compiled: CompiledLiveQuery;
}): LiveFetchNode => ({
    query: {
        sourceType: QuerySourceType.API,
        nodeId,
        connectionUuid,
        payload: { kind: 'query', query: compiled.query },
        limit: compiled.requestLimit,
    },
    compiled,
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
