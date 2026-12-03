import {
    DimensionType,
    getSupabaseTablePath,
    isSupabaseTableName,
    type ApiConnectorType,
} from '@lightdash/common';
import { z } from 'zod';
import {
    assertMaxRows,
    refuseLiveQuery,
    type LiveColumn,
    type LiveRunArgs,
    type LiveRunResult,
} from '../../sdk';

const LABEL = 'Supabase';

/** Supabase's default max-rows: the most rows one Data API call returns. */
export const SUPABASE_PAGE_SIZE = 1_000;
export const SUPABASE_MAX_PAGES = 5;
/** One fewer than the pages hold, so reading every page detects a cut-off result. */
export const SUPABASE_MAX_QUERY_ROWS =
    SUPABASE_PAGE_SIZE * SUPABASE_MAX_PAGES - 1;
/** Calls one query makes at most: every row a query reads at a max rows of 250. */
export const SUPABASE_MAX_CALLS = 22;

const FILTER_OPERATORS = [
    'eq',
    'neq',
    'gt',
    'gte',
    'lt',
    'lte',
    'in',
    'not_in',
    'ilike',
    'not_ilike',
    'is_null',
    'not_null',
] as const;
type SupabaseFilterOperator = (typeof FILTER_OPERATORS)[number];

const LIST_OPERATORS = new Set<SupabaseFilterOperator>(['in', 'not_in']);
const PATTERN_OPERATORS = new Set<SupabaseFilterOperator>([
    'ilike',
    'not_ilike',
]);
const SET_OPERATORS = new Set<SupabaseFilterOperator>(['is_null', 'not_null']);

const filterSchema = z
    .object({
        column: z.string().min(1),
        operator: z.enum(FILTER_OPERATORS),
        /**
         * A list for in and not_in, nothing for is_null and not_null, one
         * value or a list (any of them) for ilike and not_ilike, one value
         * otherwise.
         */
        value: z.union([z.string(), z.array(z.string()).min(1)]).optional(),
    })
    .strict()
    .superRefine(({ operator, value }, context) => {
        const isList = Array.isArray(value);
        if (
            SET_OPERATORS.has(operator)
                ? value !== undefined
                : value === undefined
        ) {
            context.addIssue({
                code: 'custom',
                message: SET_OPERATORS.has(operator)
                    ? `${operator} takes no value`
                    : `${operator} needs a value`,
            });
        } else if (
            value !== undefined &&
            !PATTERN_OPERATORS.has(operator) &&
            LIST_OPERATORS.has(operator) !== isList
        ) {
            context.addIssue({
                code: 'custom',
                message: LIST_OPERATORS.has(operator)
                    ? `${operator} takes a list of values`
                    : `${operator} takes one value`,
            });
        }
    });

/** One read of a table, as compile writes it and agents send it. */
export const supabaseRequestSchema = z
    .object({
        /** The table or view to read. */
        table: z
            .string()
            .refine(isSupabaseTableName, 'Use the name of one table or view'),
        /** Columns as the table names them. */
        select: z.array(z.string().min(1)).min(1),
        /** All must match. ilike takes a pattern with * as the wildcard. */
        filters: z.array(filterSchema).optional(),
        order: z
            .array(
                z
                    .object({
                        column: z.string().min(1),
                        ascending: z.boolean(),
                    })
                    .strict(),
            )
            .optional(),
        /**
         * Columns that order rows after `order` when a read takes more than
         * one page, so pages can't overlap. Leave out JSON, arrays and other
         * types Postgres can't order.
         */
        tieBreakers: z.array(z.string().min(1)).optional(),
        // Agents sometimes copy a limit in; the smaller limit wins
        limit: z.number().int().positive().optional(),
    })
    .strict();

export type SupabaseRequest = z.infer<typeof supabaseRequestSchema>;
export type SupabaseFilter = z.infer<typeof filterSchema>;

const PLAIN_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

const quote = (text: string) =>
    `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** A column as PostgREST reads it in select, order and filters. */
const toIdentifier = (column: string) =>
    PLAIN_IDENTIFIER.test(column) ? column : quote(column);

/** A value inside and=(…) or in.(…), quoted when PostgREST would split it. */
const toValue = (value: string) =>
    /[,(){}"\\]|^\s|\s$|^$/.test(value) ? quote(value) : value;

const toCondition = ({ column, operator, value }: SupabaseFilter) => {
    const target = toIdentifier(column);
    const values = Array.isArray(value) ? value : [value ?? ''];
    switch (operator) {
        case 'is_null':
            return `${target}.is.null`;
        case 'not_null':
            return `${target}.not.is.null`;
        case 'in':
            return `${target}.in.(${values.map(toValue).join(',')})`;
        case 'not_in':
            return `${target}.not.in.(${values.map(toValue).join(',')})`;
        // A list matches any pattern; not_ilike then matches none of them
        case 'ilike':
        case 'not_ilike': {
            const negation = operator === 'not_ilike' ? 'not.' : '';
            return Array.isArray(value)
                ? `${target}.${negation}ilike(any).{${values.map(toValue).join(',')}}`
                : `${target}.${negation}ilike.${toValue(values[0])}`;
        }
        default:
            return `${target}.${operator}.${toValue(values[0])}`;
    }
};

/** The Data API's query string for one request, without paging. */
export const toSupabaseQuery = (
    request: SupabaseRequest,
): Record<string, string> => ({
    select: request.select.map(toIdentifier).join(','),
    ...(request.filters && request.filters.length > 0
        ? { and: `(${request.filters.map(toCondition).join(',')})` }
        : {}),
    ...(request.order && request.order.length > 0
        ? {
              order: request.order
                  .map(
                      ({ column, ascending }) =>
                          `${toIdentifier(column)}.${ascending ? 'asc' : 'desc'}`,
                  )
                  .join(','),
          }
        : {}),
});

const rowsSchema = z.array(z.record(z.string(), z.unknown()));

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

/** JSON and arrays read as text; everything else as the Data API returns it. */
const toCell = (value: unknown) =>
    value !== null && typeof value === 'object' ? JSON.stringify(value) : value;

/** A column's type, from the first value that says. */
const toColumnType = (
    rows: Record<string, unknown>[],
    column: string,
): DimensionType => {
    const value = rows.find((row) => row[column] != null)?.[column];
    if (typeof value === 'number') return DimensionType.NUMBER;
    if (typeof value === 'boolean') return DimensionType.BOOLEAN;
    if (typeof value === 'string' && ISO_DATE.test(value)) {
        return DimensionType.DATE;
    }
    if (typeof value === 'string' && ISO_TIMESTAMP.test(value)) {
        return DimensionType.TIMESTAMP;
    }
    return DimensionType.STRING;
};

/**
 * Reads one table of the source, a page of up to 1,000 rows at a time. A
 * project's max rows can cut pages shorter, so only an empty page ends the
 * table. A read past the first page starts over in a stable order, so
 * offset pages can't repeat or skip rows; one-page reads stay unordered.
 */
export const runSupabaseQuery = async ({
    request,
    limit,
    runtime,
}: LiveRunArgs<
    ApiConnectorType.SUPABASE,
    SupabaseRequest
>): Promise<LiveRunResult> => {
    assertMaxRows(limit, SUPABASE_MAX_QUERY_ROWS);
    const rowLimit = Math.min(limit, request.limit ?? limit);
    // One row past the limit tells a full result from a cut-off one
    const wanted = rowLimit + 1;
    let calls = 0;
    const readPage = async (
        order: SupabaseRequest['order'],
        offset: number,
        count: number,
    ) => {
        calls += 1;
        if (calls > SUPABASE_MAX_CALLS) {
            throw refuseLiveQuery(
                'live_source.refused.call_budget',
                `Supabase returns only a few rows per call in this project (its max rows setting), so this query needs more than ${SUPABASE_MAX_CALLS} calls. Raise max rows in the project's Data API settings, lower the row limit or add a filter.`,
            );
        }
        const page = await runtime.fetch(
            {
                method: 'GET',
                path: getSupabaseTablePath(request.table),
                query: {
                    ...toSupabaseQuery({ ...request, order }),
                    limit: String(count),
                    offset: String(offset),
                },
                body: undefined,
            },
            rowsSchema,
        );
        return page.map((row) =>
            Object.fromEntries(
                request.select.map((column) => [
                    column,
                    toCell(row[column] ?? null),
                ]),
            ),
        );
    };
    const readStable = async () => {
        const stableOrder = [
            ...(request.order ?? []),
            ...(request.tieBreakers ?? []).map((column) => ({
                column,
                ascending: true,
            })),
        ];
        const read: Record<string, unknown>[] = [];
        for (;;) {
            // eslint-disable-next-line no-await-in-loop
            const page = await readPage(
                stableOrder,
                read.length,
                Math.min(SUPABASE_PAGE_SIZE, wanted - read.length),
            );
            read.push(...page);
            if (page.length === 0 || read.length >= wanted) return read;
        }
    };
    const firstCount = Math.min(SUPABASE_PAGE_SIZE, wanted);
    const first = await readPage(request.order, 0, firstCount);
    const isWhole =
        first.length === 0 ||
        first.length >= wanted ||
        // A short page is the end of the table, or the project's max rows
        (first.length < firstCount &&
            (await readPage(request.order, first.length, 1)).length === 0);
    const rows = isWhole ? first : await readStable();
    return {
        columns: request.select.map((name): LiveColumn => ({
            name,
            type: toColumnType(rows, name),
        })),
        rows: rows.slice(0, rowLimit),
        hasMoreRows: rows.length > rowLimit,
    };
};
