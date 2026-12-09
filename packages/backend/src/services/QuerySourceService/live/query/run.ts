import { ParameterError } from '@lightdash/common';
import type { MeteredLiveSource } from '../calls';
import { parseLiveRequest } from '../integration';
import type { LiveColumn } from '../types';

export type LiveQueryResult = {
    columns: LiveColumn[];
    rows: Record<string, unknown>[];
    /**
     * True when the API had rows past the ones read. A query the local
     * step sorts or filters is refused then, see `toLiveFetchRows`.
     */
    hasMoreRows: boolean;
    /** Bytes the API reports reading, or null when it doesn't report them. */
    bytesRead: number | null;
};

/** Reads one query written in the integration's request language and runs it. */
export const runLiveRequest = async (
    {
        integration,
        settings,
        runtime,
    }: Pick<MeteredLiveSource, 'integration' | 'settings' | 'runtime'>,
    { query, limit }: { query: string; limit: number },
): Promise<LiveQueryResult> => {
    if (!Number.isInteger(limit) || limit < 1) {
        throw new ParameterError('limit must be a positive number of rows');
    }
    const request = parseLiveRequest(integration, query);
    const result = await integration.query.run({
        settings,
        request,
        limit,
        runtime,
    });
    return { bytesRead: null, ...result };
};
