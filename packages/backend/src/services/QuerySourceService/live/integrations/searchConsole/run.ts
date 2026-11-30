import {
    ApiConnectorType,
    DimensionType,
    LIVE_INTEGRATION_CATALOG,
} from '@lightdash/common';
import { z } from 'zod';
import {
    assertMaxRows,
    readRowsWithinCap,
    refuseLiveQuery,
    type LiveRunArgs,
    type LiveRunResult,
} from '../../sdk';
import { SEARCH_CONSOLE_SITES_PATH } from './api';

const LABEL =
    LIVE_INTEGRATION_CATALOG[ApiConnectorType.SEARCH_CONSOLE].messageLabel;

/** Rows the Search Analytics API returns per call, paged with `startRow`. */
export const SEARCH_CONSOLE_PAGE_ROWS = 25_000;

/** Pages one query reads at most, for a sort the API can't apply. */
export const SEARCH_CONSOLE_MAX_PAGES = 4;

/**
 * The most rows one query can ask for: one fewer than its pages hold, so
 * asking for one more row detects truncation.
 */
export const SEARCH_CONSOLE_MAX_QUERY_ROWS =
    SEARCH_CONSOLE_PAGE_ROWS * SEARCH_CONSOLE_MAX_PAGES - 1;

const DIMENSIONS = [
    'date',
    'query',
    'page',
    'country',
    'device',
    'searchAppearance',
] as const;
const METRICS = ['clicks', 'impressions', 'ctr', 'position'] as const;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A Search Analytics query, as compile writes it and agents send it. */
export const searchConsoleRequestSchema = z
    .object({
        startDate: z.string().regex(ISO_DATE, 'Use YYYY-MM-DD'),
        endDate: z.string().regex(ISO_DATE, 'Use YYYY-MM-DD'),
        dimensions: z
            .array(z.enum(DIMENSIONS))
            .max(DIMENSIONS.length)
            .optional(),
        type: z
            .enum(['web', 'image', 'video', 'news', 'discover', 'googleNews'])
            .optional(),
        dimensionFilterGroups: z
            .array(
                z
                    .object({
                        groupType: z.literal('and').optional(),
                        filters: z.array(
                            z
                                .object({
                                    dimension: z.enum(DIMENSIONS),
                                    operator: z
                                        .enum([
                                            'equals',
                                            'notEquals',
                                            'contains',
                                            'notContains',
                                            'includingRegex',
                                            'excludingRegex',
                                        ])
                                        .optional(),
                                    expression: z.string(),
                                })
                                .strict(),
                        ),
                    })
                    .strict(),
            )
            .optional(),
        aggregationType: z.enum(['auto', 'byPage', 'byProperty']).optional(),
        dataState: z.enum(['final', 'all']).optional(),
        // Agents often copy the API's own row limit; the smaller limit wins.
        rowLimit: z.number().int().positive().optional(),
        /** Set by compile: the sort applied after reading every row, named when there are too many. */
        sortedBy: z.string().max(200).optional(),
    })
    .strict()
    .refine((request) => request.startDate <= request.endDate, {
        message: 'startDate must not be after endDate',
    });

export type SearchConsoleRequest = z.infer<typeof searchConsoleRequestSchema>;

const responseSchema = z.object({
    rows: z
        .array(
            z.object({
                keys: z.array(z.string()).optional(),
                clicks: z.number(),
                impressions: z.number(),
                ctr: z.number(),
                position: z.number(),
            }),
        )
        .optional(),
});

// The guarded fetch decodes the path once before sending it, so the site is
// encoded twice to reach Google encoded once.
export const getSearchConsoleQueryPath = (siteUrl: string) =>
    `${SEARCH_CONSOLE_SITES_PATH}${encodeURIComponent(
        encodeURIComponent(siteUrl),
    )}/searchAnalytics/query`;

const rowSchema = responseSchema.shape.rows.unwrap().element;
type SearchConsoleRow = z.infer<typeof rowSchema>;

const formatCount = (count: number) => count.toLocaleString('en-US');

/**
 * Runs one Search Analytics query, asking for one row more than the limit,
 * a page of 25,000 rows at a time with `startRow`.
 */
export const runSearchConsoleQuery = async ({
    settings,
    request: { rowLimit: requestLimit, sortedBy, ...request },
    limit,
    runtime,
}: LiveRunArgs<
    ApiConnectorType.SEARCH_CONSOLE,
    SearchConsoleRequest
>): Promise<LiveRunResult> => {
    assertMaxRows(limit, SEARCH_CONSOLE_MAX_QUERY_ROWS);
    const rowLimit = Math.min(limit, requestLimit ?? limit);
    const dimensions = request.dimensions ?? [];
    const read = await readRowsWithinCap({
        label: LABEL,
        requestedRows: rowLimit,
        maxRows: SEARCH_CONSOLE_MAX_QUERY_ROWS,
        pageSize: SEARCH_CONSOLE_PAGE_ROWS,
        maxPages: SEARCH_CONSOLE_MAX_PAGES,
        fetchPage: async ({ limit: pageLimit, cursor }) => {
            const startRow = Number(cursor ?? 0);
            const { rows: pageRows = [] } = await runtime.fetch(
                {
                    method: 'POST',
                    path: getSearchConsoleQueryPath(settings.siteUrl),
                    body: { ...request, rowLimit: pageLimit, startRow },
                },
                responseSchema,
            );
            return {
                rows: pageRows,
                // A full page may have more after it
                ...(pageRows.length === pageLimit
                    ? { nextCursor: String(startRow + pageRows.length) }
                    : {}),
            };
        },
    });
    const rows = read.rows as SearchConsoleRow[];
    // Compile reads every row it can only when it sorts on our side: for any
    // sort but clicks, and for any sort of rows grouped by date, which the
    // API returns by date
    if (rowLimit === SEARCH_CONSOLE_MAX_QUERY_ROWS && read.hasMoreRows) {
        const readAll = `${LABEL} read ${formatCount(
            SEARCH_CONSOLE_MAX_PAGES,
        )} pages (${formatCount(
            SEARCH_CONSOLE_MAX_QUERY_ROWS + 1,
        )} rows) and there are more`;
        throw refuseLiveQuery(
            'live_source.refused.row_limit',
            dimensions.includes('date')
                ? `${LABEL} returns rows grouped by date in date order, so sorting them has to read every row: ${readAll}. Narrow the date range or filters, remove the date to get the top rows by clicks in one call, or get the top pages first and then query those pages by day.`
                : `Sorting by ${
                      sortedBy ?? 'anything but clicks'
                  } has to read every row, since ${LABEL} returns rows by clicks: ${readAll}. Sort by clicks (descending) to get the top rows in one call, or narrow the date range or filters.`,
        );
    }
    return {
        columns: [
            ...dimensions.map((name) => ({
                name,
                type:
                    name === 'date' ? DimensionType.DATE : DimensionType.STRING,
            })),
            { name: 'search_type', type: DimensionType.STRING },
            ...METRICS.map((name) => ({ name, type: DimensionType.NUMBER })),
        ],
        rows: rows.map((row) => ({
            ...Object.fromEntries(
                dimensions.map((dimension, index) => [
                    dimension,
                    row.keys?.[index] ?? null,
                ]),
            ),
            // Not an API dimension: every row has the type the request read
            search_type: request.type ?? 'web',
            clicks: row.clicks,
            impressions: row.impressions,
            ctr: row.ctr,
            position: row.position,
        })),
        hasMoreRows: read.hasMoreRows,
    };
};
