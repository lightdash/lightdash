import { ParameterError } from '@lightdash/common';
import { readRowsWithinCap } from './rows';

const rowsOf = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ index }));

/** An API with `total` rows, handing them out by offset. */
const pagedApi = (total: number) =>
    vi.fn(
        async ({
            limit,
            cursor,
        }: {
            limit: number;
            cursor: string | undefined;
        }) => {
            const start = Number(cursor ?? 0);
            const end = Math.min(start + limit, total);
            return {
                rows: rowsOf(end - start),
                ...(end < total ? { nextCursor: String(end) } : {}),
            };
        },
    );

const limits = { label: 'Source', pageSize: 100, maxPages: 3, maxRows: 300 };

describe('readRowsWithinCap', () => {
    it('returns everything when the API has fewer rows than asked for', async () => {
        const fetchPage = pagedApi(150);
        const result = await readRowsWithinCap({
            ...limits,
            requestedRows: 200,
            fetchPage,
        });
        expect(result.rows).toHaveLength(150);
        expect(result.hasMoreRows).toBe(false);
        expect(fetchPage).toHaveBeenCalledTimes(2);
    });

    it('marks a result the requested limit cut off', async () => {
        const fetchPage = pagedApi(1_000);
        const result = await readRowsWithinCap({
            ...limits,
            requestedRows: 150,
            fetchPage,
        });
        expect(result.rows).toHaveLength(150);
        expect(result.hasMoreRows).toBe(true);
        expect(fetchPage).toHaveBeenLastCalledWith({
            limit: 51,
            cursor: '100',
        });
    });

    it('refuses when the pages run out before the end', async () => {
        await expect(
            readRowsWithinCap({
                ...limits,
                requestedRows: 300,
                fetchPage: pagedApi(1_000),
            }),
        ).rejects.toThrow(
            new ParameterError(
                'This Source query has more than 300 rows, the most one query can read, so its result would be incomplete. Narrow the date range, add a filter or remove a dimension.',
                {
                    liveSourceErrorCode: 'live_source.refused.row_limit',
                    liveSourceErrorCodes: ['live_source.refused.row_limit'],
                },
            ),
        );
    });

    it('refuses a request past the cap once the cap is passed', async () => {
        await expect(
            readRowsWithinCap({
                label: 'Source',
                pageSize: 301,
                maxPages: 1,
                maxRows: 300,
                requestedRows: 500,
                fetchPage: pagedApi(1_000),
            }),
        ).rejects.toThrow(ParameterError);
    });

    it('allows a request past the cap when the rows fit', async () => {
        const result = await readRowsWithinCap({
            label: 'Source',
            pageSize: 301,
            maxPages: 1,
            maxRows: 300,
            requestedRows: 500,
            fetchPage: pagedApi(300),
        });
        expect(result.rows).toHaveLength(300);
        expect(result.hasMoreRows).toBe(false);
    });

    it('refuses from the first page when its total is past the cap', async () => {
        const fetchPage = vi.fn(async () => ({
            rows: rowsOf(100),
            nextCursor: '100',
            totalRows: 5_000,
        }));
        await expect(
            readRowsWithinCap({ ...limits, requestedRows: 301, fetchPage }),
        ).rejects.toThrow('more than 300 rows');
        expect(fetchPage).toHaveBeenCalledTimes(1);
    });

    it('keeps paging when the total fits under the cap', async () => {
        const fetchPage = vi.fn(
            async ({ cursor }: { limit: number; cursor: string | undefined }) =>
                cursor
                    ? { rows: rowsOf(50), totalRows: 150 }
                    : { rows: rowsOf(100), nextCursor: '100', totalRows: 150 },
        );
        const result = await readRowsWithinCap({
            ...limits,
            requestedRows: 301,
            fetchPage,
        });
        expect(result.rows).toHaveLength(150);
        expect(fetchPage).toHaveBeenCalledTimes(2);
    });

    it('stops when the time runs out, naming the pages read', async () => {
        let clock = 0;
        const fetchPage = vi.fn(
            async (request: { limit: number; cursor: string | undefined }) => {
                clock += 8_000;
                return pagedApi(10_000)(request);
            },
        );
        await expect(
            readRowsWithinCap({
                ...limits,
                maxPages: 10,
                maxRows: 999,
                requestedRows: 1_000,
                maxReadMs: 20_000,
                now: () => clock,
                fetchPage,
            }),
        ).rejects.toThrow(
            'Source read 3 pages (300 rows), as many as fit in the time one query may take, and there are more, so the result would be incomplete. Add a filter that narrows the query, such as a shorter date range.',
        );
        expect(fetchPage).toHaveBeenCalledTimes(3);
    });

    it('names the pages read when they run out', async () => {
        await expect(
            readRowsWithinCap({
                ...limits,
                requestedRows: 300,
                maxReadMs: 20_000,
                fetchPage: pagedApi(1_000),
            }),
        ).rejects.toThrow(
            'Source read 3 pages (300 rows) and there are more, so the result would be incomplete. Add a filter that narrows the query, such as a shorter date range.',
        );
    });
});
