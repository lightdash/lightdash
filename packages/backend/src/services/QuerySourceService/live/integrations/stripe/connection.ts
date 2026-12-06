import {
    ApiConnectorType,
    getStripeListPath,
    getStripeSearchPath,
    LIVE_INTEGRATION_CATALOG,
    ParameterError,
    STRIPE_API_VERSION,
    STRIPE_LIST_OBJECTS,
    STRIPE_ORIGIN,
    STRIPE_SEARCH_OBJECTS,
} from '@lightdash/common';
import { z } from 'zod';
import {
    formatTestCount,
    readRule,
    type LiveConnection,
    type LiveTestSummary,
} from '../../sdk';

// The setup test counts the account's charges with search
const testResponseSchema = z.object({ total_count: z.number() });

export const summarizeStripeTest = (body: unknown): LiveTestSummary | null => {
    const parsed = testResponseSchema.safeParse(body);
    if (!parsed.success) return null;
    return {
        summary: 'Connected to your Stripe account',
        facts: [
            {
                label: 'Charges',
                value: formatTestCount(parsed.data.total_count),
            },
        ],
    };
};

const CATALOG = LIVE_INTEGRATION_CATALOG[ApiConnectorType.STRIPE];

export const stripeConnection: LiveConnection<ApiConnectorType.STRIPE> = {
    settings: CATALOG.settings,
    origins: [STRIPE_ORIGIN],
    // Searches and lists are GETs on exact paths, so a key that can write
    // still only reads, and a single object such as /v1/charges/ch_1 is refused
    access: () => ({
        rules: [
            ...STRIPE_SEARCH_OBJECTS.map((object) =>
                readRule('GET', getStripeSearchPath(object), { exact: true }),
            ),
            ...STRIPE_LIST_OBJECTS.map((object) =>
                readRule('GET', getStripeListPath(object), { exact: true }),
            ),
        ],
        headers: { 'Stripe-Version': STRIPE_API_VERSION },
    }),
    checkAuth: ({ type }) => {
        if (type !== 'bearer_token') {
            throw new ParameterError(
                'Stripe connections authenticate with a restricted API key',
            );
        }
    },
    describeTarget: ({ targetLabel }) =>
        `Stripe account${targetLabel ? ` ${targetLabel}` : ''}: charges, customers, invoices, subscriptions, refunds, disputes and balance transactions`,
    summarizeTest: summarizeStripeTest,
    testRequest: () => ({
        method: 'GET',
        path: getStripeSearchPath('charges'),
        query: { query: 'created>0', limit: '1', 'expand[]': 'total_count' },
        body: undefined,
    }),
};
