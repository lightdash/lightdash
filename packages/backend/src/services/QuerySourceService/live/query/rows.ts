import { type ParameterError } from '@lightdash/common';
import { refuseLiveQuery } from './refuse';

/**
 * The error every live data source gives when a query has more rows than one
 * query can read: answering from part of the rows would sort and total wrong.
 */
export const tooManyRowsError = ({
    label,
    maxRows,
}: {
    label: string;
    maxRows: number;
}): ParameterError =>
    refuseLiveQuery(
        'live_source.refused.row_limit',
        `This ${label} query has more than ${maxRows.toLocaleString(
            'en-US',
        )} rows, the most one query can read, so its result would be incomplete. Narrow the date range, add a filter or remove a dimension.`,
    );

type ApiSourcePage = {
    rows: Record<string, unknown>[];
    /** Where the next page starts, when there is one. */
    nextCursor?: string;
    /** Every row the query matches, when the API says. */
    totalRows?: number;
};

/** The refusal once paging stopped with rows left: it names what was read. */
const pagesReadError = ({
    label,
    pages,
    rows,
    outOfTime,
}: {
    label: string;
    pages: number;
    rows: number;
    outOfTime: boolean;
}): ParameterError =>
    refuseLiveQuery(
        'live_source.refused.row_limit',
        `${label} read ${pages.toLocaleString('en-US')} ${
            pages === 1 ? 'page' : 'pages'
        } (${rows.toLocaleString('en-US')} rows)${
            outOfTime ? ', as many as fit in the time one query may take,' : ''
        } and there are more, so the result would be incomplete. Add a filter that narrows the query, such as a shorter date range.`,
    );

/**
 * Reads one row past the limit, over as many pages as a query may fetch, to
 * tell a full result from a cut-off one. Rows past what a query can read would
 * sort and total as if they didn't exist, so that query is refused instead of
 * answered from part of its rows: as soon as a page's total shows it, or when
 * the pages or the time run out.
 */
export const readRowsWithinCap = async ({
    label,
    requestedRows,
    maxRows,
    pageSize,
    maxPages,
    maxReadMs,
    now = Date.now,
    fetchPage,
}: {
    label: string;
    requestedRows: number;
    /** The most rows one query can read. */
    maxRows: number;
    pageSize: number;
    maxPages: number;
    /**
     * How long paging may go on. With it, a refusal names the pages read,
     * for APIs that give no total to refuse from up front.
     */
    maxReadMs?: number;
    now?: () => number;
    fetchPage: (request: {
        limit: number;
        cursor: string | undefined;
    }) => Promise<ApiSourcePage>;
}): Promise<{
    rows: Record<string, unknown>[];
    hasMoreRows: boolean;
}> => {
    const rowLimit = Math.min(requestedRows, maxRows);
    const isCapped = rowLimit < requestedRows;
    const startedAt = now();
    const rows: Record<string, unknown>[] = [];
    let cursor: string | undefined;
    let hasMore = false;
    let pages = 0;
    let outOfTime = false;
    while (pages < maxPages) {
        // eslint-disable-next-line no-await-in-loop
        const result = await fetchPage({
            limit: Math.min(pageSize, rowLimit + 1 - rows.length),
            cursor,
        });
        pages += 1;
        rows.push(...result.rows);
        cursor = result.nextCursor;
        hasMore = cursor !== undefined;
        // The total already says the rows won't fit: no more calls
        if (isCapped && (result.totalRows ?? 0) > rowLimit) {
            throw tooManyRowsError({ label, maxRows });
        }
        if (!hasMore || rows.length > rowLimit) {
            break;
        }
        if (maxReadMs !== undefined && now() - startedAt >= maxReadMs) {
            outOfTime = true;
            break;
        }
    }

    const ranOutOfPages = hasMore && rows.length <= rowLimit;
    const hitTheCap = rows.length > rowLimit && isCapped;
    if (ranOutOfPages || hitTheCap) {
        throw maxReadMs === undefined
            ? tooManyRowsError({ label, maxRows })
            : pagesReadError({ label, pages, rows: rows.length, outOfTime });
    }

    return {
        rows: rows.slice(0, rowLimit),
        hasMoreRows: rows.length > rowLimit,
    };
};
