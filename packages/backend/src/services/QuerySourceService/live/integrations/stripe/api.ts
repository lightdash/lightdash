import {
    ApiConnectorType,
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
    type ApiSourceOf,
} from '@lightdash/common';
import { z } from 'zod';
import { type LiveHttpResponse } from '../../sdk';

export type StripeSettings = ApiSourceOf<ApiConnectorType.STRIPE>;

/** Search and list both return at most 100 objects a page. */
export const STRIPE_PAGE_SIZE = 100;
export const STRIPE_MAX_PAGES = 10;
/** Records one query reads: ten pages. */
export const STRIPE_MAX_ROWS = STRIPE_PAGE_SIZE * STRIPE_MAX_PAGES;
/** A search query takes at most 10 clauses; a date range is two. */
export const STRIPE_MAX_CLAUSES = 10;

/** How long to wait after a 429 that names no resume time. */
export const STRIPE_RETRY_AFTER_SECONDS = 1;

export const STRIPE_COUNT_REASON =
    "Stripe search returns one total, so Count can't be split by a field. Filter by the field instead, or list records without Count.";

/**
 * Currencies Stripe counts in whole units, and those it counts in
 * thousandths; every other currency is in hundredths.
 * https://docs.stripe.com/currencies#zero-decimal
 */
const ZERO_DECIMAL_CURRENCIES = new Set([
    'bif',
    'clp',
    'djf',
    'gnf',
    'jpy',
    'kmf',
    'krw',
    'mga',
    'pyg',
    'rwf',
    'ugx',
    'vnd',
    'vuv',
    'xaf',
    'xof',
    'xpf',
]);
const THREE_DECIMAL_CURRENCIES = new Set(['bhd', 'jod', 'kwd', 'omr', 'tnd']);

/** Fields Stripe sends in the currency's smallest unit. */
export const STRIPE_AMOUNT_FIELDS: ReadonlySet<string> = new Set([
    'amount',
    'amount_captured',
    'amount_refunded',
    'amount_due',
    'amount_paid',
    'amount_remaining',
    'balance',
    'subtotal',
    'total',
    'fee',
    'net',
    'plan.amount',
]);

/** An amount in the currency's smallest unit, as Stripe sends it, in whole units. */
export const toStripeMajorUnits = (
    amount: number,
    currency: string | null,
): number => {
    const code = (currency ?? '').toLowerCase();
    if (ZERO_DECIMAL_CURRENCIES.has(code)) return amount;
    if (THREE_DECIMAL_CURRENCIES.has(code)) return amount / 1000;
    return amount / 100;
};

const errorSchema = z.object({
    error: z.object({
        code: z.string().nullish(),
        message: z.string().nullish(),
    }),
});

const readError = (body: unknown) => {
    const parsed = errorSchema.safeParse(body);
    if (!parsed.success) {
        return {
            code: null,
            message: typeof body === 'string' ? body.slice(0, 300) : '',
        };
    }
    return {
        code: parsed.data.error.code ?? null,
        // Our sentence goes on after it
        message: (parsed.data.error.message ?? '').replace(/[.!\s]+$/, ''),
    };
};

/** Turns a Stripe error response into an error that says what to change. */
export const toStripeError = (response: LiveHttpResponse): Error => {
    const { code, message } = readError(response.body);
    const detail = message ? `: ${message}` : '';
    switch (response.status) {
        case 400:
            return new WarehouseQueryError(
                `Stripe rejected the query${detail}`,
                { code },
            );
        case 401:
            return new WarehouseConnectionError(
                `Stripe rejected the API key${detail}. Create a restricted key with Read access and update this live data source.`,
            );
        case 403:
            // Stripe's message names the permission the key lacks
            return new WarehouseConnectionError(
                `The Stripe API key can't read this${detail}. Give the restricted key Read access to it.`,
            );
        case 404:
            return new WarehouseQueryError(
                `Stripe couldn't find this${detail}. Search isn't available to accounts in India.`,
                { code },
            );
        case 429: {
            // Stripe's limits are per second and it rarely says when to
            // resume, so a call waits a second rather than its whole window
            const retryAfter = Number(response.headers['retry-after']);
            const retryAfterSeconds =
                Number.isFinite(retryAfter) && retryAfter > 0
                    ? retryAfter
                    : STRIPE_RETRY_AFTER_SECONDS;
            return new TooManyRequestsError(
                `Stripe rate limit reached${detail}. Search allows 20 reads a second; retry in ${retryAfterSeconds} ${
                    retryAfterSeconds === 1 ? 'second' : 'seconds'
                }.`,
                { retryAfterSeconds },
            );
        }
        default:
            return new UnexpectedServerError(
                `Stripe returned ${response.status}${detail}`,
            );
    }
};
