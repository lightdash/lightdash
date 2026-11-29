import {
    ApiConnectorType,
    DimensionType,
    getStripeListPath,
    getStripeSearchPath,
    STRIPE_LIST_OBJECTS,
    STRIPE_SEARCH_OBJECTS,
} from '@lightdash/common';
import { z } from 'zod';
import {
    assertMaxRows,
    type LiveColumn,
    type LiveRunArgs,
    type LiveRunResult,
    type LiveRuntime,
} from '../../sdk';
import {
    STRIPE_MAX_PAGES,
    STRIPE_MAX_ROWS,
    STRIPE_PAGE_SIZE,
    toStripeMajorUnits,
} from './api';

/** A field's path in a Stripe object, such as outcome.reason. */
const PATH = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;

const COLUMN_TYPES = [
    'string',
    'number',
    'boolean',
    'timestamp',
    /** A number in the currency's smallest unit, read in whole units. */
    'amount',
] as const;
type StripeColumnType = (typeof COLUMN_TYPES)[number];

const columnsSchema = z
    .array(
        z
            .object({
                name: z.string().regex(PATH),
                type: z.enum(COLUMN_TYPES),
            })
            .strict(),
    )
    .min(1);

/** Search syntax, as compile writes it; Stripe refuses an empty query. */
const searchQuerySchema = z.string().min(1).max(2_000);

/** The filters list endpoints take, each one value. */
const listParamsSchema = z
    .object({
        'created[gte]': z.string().regex(/^\d+$/),
        'created[lt]': z.string().regex(/^\d+$/),
        charge: z.string().min(1),
        payment_intent: z.string().min(1),
        type: z.string().min(1),
        currency: z.string().min(1),
        source: z.string().min(1),
    })
    .partial()
    .strict();

/** One read, as compile writes it: search records, count them, or list them. */
export const stripeRequestSchema = z.discriminatedUnion('kind', [
    z
        .object({
            kind: z.literal('search'),
            object: z.enum(STRIPE_SEARCH_OBJECTS),
            query: searchQuerySchema,
            columns: columnsSchema,
        })
        .strict(),
    z
        .object({
            kind: z.literal('count'),
            object: z.enum(STRIPE_SEARCH_OBJECTS),
            query: searchQuerySchema,
        })
        .strict(),
    z
        .object({
            kind: z.literal('list'),
            object: z.enum(STRIPE_LIST_OBJECTS),
            params: listParamsSchema,
            columns: columnsSchema,
        })
        .strict(),
]);

export type StripeRequest = z.infer<typeof stripeRequestSchema>;

const objectSchema = z.record(z.string(), z.unknown());
type StripeObject = z.infer<typeof objectSchema>;

const searchResponseSchema = z.object({
    data: z.array(objectSchema),
    has_more: z.boolean(),
    next_page: z.string().nullish(),
    total_count: z.number().optional(),
});

const listResponseSchema = z.object({
    data: z.array(objectSchema),
    has_more: z.boolean(),
});

const readPath = (object: StripeObject, path: string): unknown =>
    path
        .split('.')
        .reduce<unknown>(
            (value, key) =>
                value !== null && typeof value === 'object'
                    ? (value as Record<string, unknown>)[key]
                    : undefined,
            object,
        );

/** The currency an amount is in; a subscription's plan carries its own. */
const readCurrency = (object: StripeObject, path: string) => {
    const nested = path.includes('.')
        ? readPath(object, `${path.slice(0, path.lastIndexOf('.'))}.currency`)
        : undefined;
    const currency = nested ?? object.currency;
    return typeof currency === 'string' ? currency : null;
};

const toValue = (
    object: StripeObject,
    { name, type }: { name: string; type: StripeColumnType },
): unknown => {
    const raw = readPath(object, name);
    if (raw === null || raw === undefined || raw === '') {
        return null;
    }
    switch (type) {
        case 'number': {
            const number = Number(raw);
            return Number.isFinite(number) ? number : null;
        }
        case 'amount': {
            const number = Number(raw);
            return Number.isFinite(number)
                ? toStripeMajorUnits(number, readCurrency(object, name))
                : null;
        }
        case 'boolean':
            return raw === true || raw === 'true';
        case 'timestamp': {
            // Stripe sends times as Unix seconds
            const seconds = Number(raw);
            return Number.isFinite(seconds)
                ? new Date(seconds * 1000).toISOString()
                : null;
        }
        default:
            return typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
    }
};

const DIMENSION_TYPES: Record<StripeColumnType, DimensionType> = {
    string: DimensionType.STRING,
    number: DimensionType.NUMBER,
    amount: DimensionType.NUMBER,
    boolean: DimensionType.BOOLEAN,
    timestamp: DimensionType.TIMESTAMP,
};

const toResult = (
    objects: StripeObject[],
    columns: z.infer<typeof columnsSchema>,
    hasMoreRows: boolean,
): LiveRunResult => ({
    columns: columns.map(
        ({ name, type }): LiveColumn => ({
            name,
            type: DIMENSION_TYPES[type],
        }),
    ),
    rows: objects.map((object) =>
        Object.fromEntries(
            columns.map((column) => [column.name, toValue(object, column)]),
        ),
    ),
    hasMoreRows,
});

/** How many objects match, from the search's total: one call. */
const runCount = async (
    request: Extract<StripeRequest, { kind: 'count' }>,
    runtime: LiveRuntime,
): Promise<LiveRunResult> => {
    const { total_count: total } = await runtime.fetch(
        {
            method: 'GET',
            path: getStripeSearchPath(request.object),
            query: {
                query: request.query,
                limit: '1',
                'expand[]': 'total_count',
            },
            body: undefined,
        },
        searchResponseSchema,
    );
    return {
        columns: [{ name: 'total_count', type: DimensionType.NUMBER }],
        rows: [{ total_count: total ?? null }],
        hasMoreRows: false,
    };
};

/** Reads only the pages the limit needs, newest first, 100 a page. */
const runSearch = async (
    request: Extract<StripeRequest, { kind: 'search' }>,
    limit: number,
    runtime: LiveRuntime,
): Promise<LiveRunResult> => {
    const objects: StripeObject[] = [];
    let page: string | undefined;
    let hasMore = false;
    for (let index = 0; index < STRIPE_MAX_PAGES; index += 1) {
        // eslint-disable-next-line no-await-in-loop
        const response = await runtime.fetch(
            {
                method: 'GET',
                path: getStripeSearchPath(request.object),
                query: {
                    query: request.query,
                    limit: String(
                        Math.min(STRIPE_PAGE_SIZE, limit - objects.length),
                    ),
                    ...(page ? { page } : {}),
                },
                body: undefined,
            },
            searchResponseSchema,
        );
        objects.push(...response.data);
        hasMore = response.has_more;
        page = response.next_page ?? undefined;
        if (!hasMore || !page || objects.length >= limit) {
            break;
        }
    }
    const rows = objects.slice(0, limit);
    return toResult(
        rows,
        request.columns,
        hasMore || objects.length > rows.length,
    );
};

/** Lists newest first, paging after the last object read. */
const runList = async (
    request: Extract<StripeRequest, { kind: 'list' }>,
    limit: number,
    runtime: LiveRuntime,
): Promise<LiveRunResult> => {
    const objects: StripeObject[] = [];
    let hasMore = false;
    for (let index = 0; index < STRIPE_MAX_PAGES; index += 1) {
        const last = objects.at(-1)?.id;
        // eslint-disable-next-line no-await-in-loop
        const response = await runtime.fetch(
            {
                method: 'GET',
                path: getStripeListPath(request.object),
                query: {
                    ...(request.params as Record<string, string>),
                    limit: String(
                        Math.min(STRIPE_PAGE_SIZE, limit - objects.length),
                    ),
                    ...(typeof last === 'string'
                        ? { starting_after: last }
                        : {}),
                },
                body: undefined,
            },
            listResponseSchema,
        );
        objects.push(...response.data);
        hasMore = response.has_more;
        if (!hasMore || response.data.length === 0 || objects.length >= limit) {
            break;
        }
    }
    const rows = objects.slice(0, limit);
    return toResult(
        rows,
        request.columns,
        hasMore || objects.length > rows.length,
    );
};

/** Runs one Stripe read: matching objects, how many match, or a list. */
export const runStripeQuery = async ({
    request,
    limit,
    runtime,
}: LiveRunArgs<
    ApiConnectorType.STRIPE,
    StripeRequest
>): Promise<LiveRunResult> => {
    if (request.kind === 'count') {
        return runCount(request, runtime);
    }
    assertMaxRows(limit, STRIPE_MAX_ROWS);
    return request.kind === 'search'
        ? runSearch(request, limit, runtime)
        : runList(request, limit, runtime);
};
