import {
    ApiConnectorType,
    DimensionType,
    ParameterError,
} from '@lightdash/common';
import { z } from 'zod';
import {
    readRowsWithinCap,
    type LiveColumn,
    type LiveRunArgs,
    type LiveRunResult,
} from '../../sdk';
import { getGoogleAdsSearchPath, GOOGLE_ADS_MICROS_FIELDS } from './api';

// GoogleAdsService.Search returns 10,000 rows a page; asking for one more row
// than the limit keeps every query to one page and one operation.
const GOOGLE_ADS_MAX_ROWS = 10_000;
/** The most rows one query can ask for; one fewer than a page, to detect truncation. */
export const GOOGLE_ADS_MAX_QUERY_ROWS = GOOGLE_ADS_MAX_ROWS - 1;

const GAQL_FIELD = /^[a-z_]+(\.[a-z_]+)+$/;
const GAQL_SELECT_HEAD = /^SELECT\s/i;
const GAQL_FROM_CLAUSE = /\sFROM\s+[a-z_]+\b/gi;
const GAQL_TRAILING_LIMIT = /\sLIMIT\s+(\d+)$/i;
const GAQL_PARAMETERS = /\sPARAMETERS\s/i;
const DATE_COLUMNS = new Set([
    'segments.date',
    'segments.week',
    'segments.month',
    'segments.quarter',
]);

const responseSchema = z.object({
    results: z.array(z.record(z.string(), z.unknown())).optional(),
    nextPageToken: z.string().optional(),
});

/** One GAQL query, split into what `run` sends and reads back. */
export type GoogleAdsRequest = {
    /** The selected fields, in order; they name the result columns. */
    fields: string[];
    /** The query without its trailing LIMIT. */
    baseQuery: string;
    /** The query's own trailing LIMIT, when it has one. */
    queryLimit: number | undefined;
};

/**
 * The text between SELECT and the first FROM resource, or undefined when the
 * query doesn't start with SELECT fields FROM resource. Scans the trimmed
 * query once instead of matching it with one pattern.
 */
const readSelectList = (query: string): string | undefined => {
    const trimmed = query.trim();
    const head = GAQL_SELECT_HEAD.exec(trimmed);
    if (!head) {
        return undefined;
    }
    const listStart = head[0].length;
    const fromClause = new RegExp(GAQL_FROM_CLAUSE);
    // The whitespace after SELECT may also be the one before FROM
    fromClause.lastIndex = listStart - 1;
    for (
        let from = fromClause.exec(trimmed);
        from !== null;
        from = fromClause.exec(trimmed)
    ) {
        if (from.index > listStart) {
            return trimmed.slice(listStart, from.index);
        }
        // An empty list: look for a later FROM, which may overlap this one
        fromClause.lastIndex = from.index + 1;
    }
    return undefined;
};

/** The query's trailing LIMIT, read from the query without trailing whitespace. */
const readTrailingLimit = (query: string) => {
    const trimmed = query.trimEnd();
    const limit = GAQL_TRAILING_LIMIT.exec(trimmed);
    return limit
        ? {
              baseQuery: trimmed.slice(0, limit.index).trimEnd(),
              queryLimit: Number(limit[1]),
          }
        : { baseQuery: trimmed, queryLimit: undefined };
};

/** Reads one GAQL query, as compile writes it and as an agent may send it. */
export const parseGoogleAdsRequest = (query: string): GoogleAdsRequest => {
    const selectList = readSelectList(query);
    if (selectList === undefined) {
        throw new ParameterError(
            'The Google Ads request must be one GAQL query: SELECT fields FROM resource',
        );
    }
    if (GAQL_PARAMETERS.test(query)) {
        throw new ParameterError(
            'The PARAMETERS clause is not available on live data sources. Remove it from the query.',
        );
    }
    const fields = selectList.split(',').map((field) => field.trim());
    const invalid = fields.find((field) => !GAQL_FIELD.test(field));
    if (invalid !== undefined) {
        throw new ParameterError(
            `"${invalid}" isn't a GAQL field. List fields by name, for example metrics.clicks.`,
        );
    }
    return { fields, ...readTrailingLimit(query) };
};

const toCamelCase = (name: string) =>
    name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** `ad_group.id` reads `adGroup.id`: REST rows are nested and camelCased. */
const readField = (row: Record<string, unknown>, field: string): unknown =>
    field
        .split('.')
        .map(toCamelCase)
        .reduce<unknown>(
            (value, key) =>
                typeof value === 'object' && value !== null
                    ? (value as Record<string, unknown>)[key]
                    : undefined,
            row,
        );

/**
 * Metrics arrive as numbers or, for 64-bit ones, as strings. A missing value
 * stays missing rather than becoming a zero nobody reported.
 */
const toMetricValue = (field: string, value: unknown) => {
    if (value === undefined || value === null) {
        return null;
    }
    const number = Number(value);
    if (!Number.isFinite(number)) {
        return null;
    }
    return GOOGLE_ADS_MICROS_FIELDS.has(field) ? number / 1_000_000 : number;
};

const getColumnType = (field: string): DimensionType => {
    if (field.startsWith('metrics.') || field === 'segments.year') {
        return DimensionType.NUMBER;
    }
    return DATE_COLUMNS.has(field) ? DimensionType.DATE : DimensionType.STRING;
};

/** Runs one GAQL search on the account, asking for one row more than the limit. */
export const runGoogleAdsQuery = async ({
    settings: { customerId },
    request: { fields, baseQuery, queryLimit },
    limit,
    runtime,
}: LiveRunArgs<
    ApiConnectorType.GOOGLE_ADS,
    GoogleAdsRequest
>): Promise<LiveRunResult> => {
    const { rows: results, hasMoreRows } = await readRowsWithinCap({
        label: 'Google Ads',
        requestedRows: Math.min(limit, queryLimit ?? limit),
        maxRows: GOOGLE_ADS_MAX_QUERY_ROWS,
        pageSize: GOOGLE_ADS_MAX_ROWS,
        // Asking for one more row than the limit fits in one page
        maxPages: 1,
        fetchPage: async ({ limit: pageLimit }) => {
            const page = await runtime.fetch(
                {
                    method: 'POST',
                    path: getGoogleAdsSearchPath(customerId),
                    body: { query: `${baseQuery} LIMIT ${pageLimit}` },
                },
                responseSchema,
            );
            return {
                rows: page.results ?? [],
                nextCursor: page.nextPageToken,
            };
        },
    });
    const rows = results.map((row) =>
        Object.fromEntries(
            fields.map((field) => {
                const value = readField(row, field);
                return [
                    field,
                    field.startsWith('metrics.')
                        ? toMetricValue(field, value)
                        : (value ?? null),
                ];
            }),
        ),
    );
    const columns: LiveColumn[] = fields.map((name) => ({
        name,
        type: getColumnType(name),
    }));
    return { columns, rows, hasMoreRows };
};
