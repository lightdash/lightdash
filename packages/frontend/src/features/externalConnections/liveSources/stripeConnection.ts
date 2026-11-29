import {
    ApiConnectorType,
    getStripeListPath,
    getStripeSearchPath,
    STRIPE_LIST_OBJECTS,
    STRIPE_ORIGIN,
    STRIPE_SEARCH_OBJECTS,
} from '@lightdash/common';
import { type TokenLiveSourceForm } from './tokenLiveSource';

export const STRIPE_TOKEN_FORM = {
    origin: STRIPE_ORIGIN,
    // The key belongs to one Stripe account, so there is nothing else to pick
    account: null,
    tokenLabel: 'Restricted API key',
    tokenHint:
        'A restricted key with Read access to Charges, Customers, Invoices, Subscriptions, Refunds, Disputes and Balance transactions. Sandbox keys work too.',
    toApiSource: () => ({ connector: ApiConnectorType.STRIPE }),
    getAccountId: () => '',
    getAccess: () => ({
        allowedMethods: ['GET'],
        allowedPathPrefixes: [
            ...STRIPE_SEARCH_OBJECTS.map(getStripeSearchPath),
            ...STRIPE_LIST_OBJECTS.map(getStripeListPath),
        ],
        allowedContentTypes: ['application/json'],
    }),
    // Counting charges checks the key reads charges and the account has search
    getTestRequest: () => ({
        method: 'GET',
        path: getStripeSearchPath('charges'),
        query: { query: 'created>0', limit: '1', 'expand[]': 'total_count' },
    }),
} satisfies TokenLiveSourceForm;
