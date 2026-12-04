import {
    ApiConnectorType,
    FilterOperator,
    getApiSourceQueryIssues,
    ParameterError,
    SupportedDbtAdapter,
    UnitOfTime,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { stripeIntegration } from '.';
import { compileLiveMetricQuery } from '../../explores/build';
import {
    buildLiveExplore,
    type LiveExploreDefinition,
} from '../../explores/definition';
import { STRIPE_COUNT_REASON, STRIPE_MAX_ROWS } from './api';
import { compileStripeQuery } from './compile';
import {
    STRIPE_BALANCE_TRANSACTIONS_EXPLORE,
    STRIPE_CHARGES_EXPLORE,
    STRIPE_CUSTOMERS_EXPLORE,
    STRIPE_INVOICES_EXPLORE,
    STRIPE_REFUNDS_EXPLORE,
} from './models';

const build = (definition: LiveExploreDefinition) =>
    buildLiveExplore({
        definition,
        exploreName: `stripe_${definition.name}`,
        label: 'Stripe',
        connectionUuid: 'connection-uuid',
        integration: ApiConnectorType.STRIPE,
        baseVersion: 1,
        capabilities: stripeIntegration.query.capabilities,
        warehouseSqlBuilder: warehouseSqlBuilderFromType(
            SupportedDbtAdapter.DUCKDB,
        ),
    });

const CHARGES = build(STRIPE_CHARGES_EXPLORE);
const CUSTOMERS = build(STRIPE_CUSTOMERS_EXPLORE);
const INVOICES = build(STRIPE_INVOICES_EXPLORE);
const REFUNDS = build(STRIPE_REFUNDS_EXPLORE);
const BALANCE_TRANSACTIONS = build(STRIPE_BALANCE_TRANSACTIONS_EXPLORE);

const rule = (
    fieldId: string,
    operator: FilterOperator,
    values: unknown[],
    settings?: FilterRule['settings'],
): FilterRule => ({
    id: `${fieldId}-${operator}-${values.join(',')}`,
    target: { fieldId },
    operator,
    values,
    ...(settings ? { settings } : {}),
});

const query = (
    exploreName: string,
    overrides: Partial<MetricQuery> = {},
): MetricQuery => ({
    exploreName,
    dimensions: [],
    metrics: [],
    filters: {},
    sorts: [],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

const filters = (...rules: FilterRule[]): MetricQuery['filters'] => ({
    dimensions: { id: 'root', and: rules },
});

const compile = (
    explore: typeof CHARGES,
    metricQuery: MetricQuery,
    today = '2026-11-17',
) => {
    const { query: request, localSorts } = compileStripeQuery({
        explore,
        metricQuery,
        today,
    });
    return { request: JSON.parse(request), localSorts };
};

const charge = (name: string) => `stripe_charges_${name}`;
const customer = (name: string) => `stripe_customers_${name}`;
const invoice = (name: string) => `stripe_invoices_${name}`;
const refund = (name: string) => `stripe_refunds_${name}`;
const transaction = (name: string) => `stripe_balance_transactions_${name}`;

// 2026-11-01 and 2026-12-01 at 00:00 UTC
const NOV_1 = 1793491200;
const DEC_1 = 1796083200;

describe('compileStripeQuery on search objects', () => {
    it('counts with the search total, filters as clauses', () => {
        const { request, localSorts } = compile(
            CHARGES,
            query('stripe_charges', {
                metrics: [charge('count')],
                filters: filters(
                    rule(charge('status'), FilterOperator.EQUALS, ['failed']),
                    rule(charge('currency'), FilterOperator.NOT_EQUALS, [
                        'usd',
                    ]),
                    rule(charge('disputed'), FilterOperator.EQUALS, [true]),
                    rule(charge('created_at'), FilterOperator.IN_BETWEEN, [
                        '2026-11-01',
                        '2026-11-30',
                    ]),
                ),
            }),
        );
        expect(request).toEqual({
            kind: 'count',
            object: 'charges',
            query: `status:'failed' AND -currency:'usd' AND disputed:'true' AND created>=${NOV_1} AND created<${DEC_1}`,
        });
        expect(localSorts).toEqual([]);
    });

    it('searches everything when nothing is filtered', () => {
        const { request } = compile(
            CHARGES,
            query('stripe_charges', {
                dimensions: [charge('charge_id'), charge('amount')],
            }),
        );
        expect(request).toEqual({
            kind: 'search',
            object: 'charges',
            query: 'created>0',
            columns: [
                { name: 'id', type: 'string' },
                { name: 'amount', type: 'amount' },
            ],
        });
    });

    it('reads nested fields by their path and times as timestamps', () => {
        const { request } = compile(
            CHARGES,
            query('stripe_charges', {
                dimensions: [
                    charge('card_brand'),
                    charge('created_at'),
                    charge('refunded'),
                ],
                filters: filters(
                    rule(charge('card_brand'), FilterOperator.EQUALS, ['visa']),
                ),
            }),
        );
        expect(request.query).toBe("payment_method_details.card.brand:'visa'");
        expect(request.columns).toEqual([
            { name: 'payment_method_details.card.brand', type: 'string' },
            { name: 'created', type: 'timestamp' },
            { name: 'refunded', type: 'boolean' },
        ]);
    });

    it('matches part of a customer email and escapes quotes', () => {
        const { request } = compile(
            CUSTOMERS,
            query('stripe_customers', {
                dimensions: [customer('email')],
                filters: filters(
                    rule(customer('email'), FilterOperator.INCLUDE, ['acme']),
                    rule(customer('name'), FilterOperator.EQUALS, ["O'Brien"]),
                ),
            }),
        );
        expect(request.query).toBe("email~'acme' AND name:'O\\'Brien'");
    });

    it('refuses a substring shorter than Stripe matches', () => {
        expect(() =>
            compile(
                CUSTOMERS,
                query('stripe_customers', {
                    dimensions: [customer('email')],
                    filters: filters(
                        rule(customer('email'), FilterOperator.INCLUDE, ['ac']),
                    ),
                }),
            ),
        ).toThrow(ParameterError);
    });

    it('filters invoices by subscription under the name search knows', () => {
        const { request } = compile(
            INVOICES,
            query('stripe_invoices', {
                dimensions: [invoice('subscription_id'), invoice('total')],
                filters: filters(
                    rule(invoice('subscription_id'), FilterOperator.EQUALS, [
                        'sub_1',
                    ]),
                ),
            }),
        );
        expect(request.query).toBe("subscription:'sub_1'");
        expect(request.columns).toEqual([
            {
                name: 'parent.subscription_details.subscription',
                type: 'string',
            },
            { name: 'total', type: 'amount' },
        ]);
    });

    it('turns relative dates into whole UTC days', () => {
        const { request } = compile(
            CHARGES,
            query('stripe_charges', {
                metrics: [charge('count')],
                filters: filters(
                    rule(
                        charge('created_at'),
                        FilterOperator.IN_THE_PAST,
                        [7],
                        {
                            unitOfTime: UnitOfTime.days,
                        },
                    ),
                ),
            }),
        );
        // 2026-11-10 through today, 2026-11-17
        expect(request.query).toBe(
            'created>=1794268800 AND created<1794960000',
        );
    });

    it('refuses more clauses than one search takes', () => {
        const dates = Array.from({ length: 6 }, () =>
            rule(charge('created_at'), FilterOperator.IN_BETWEEN, [
                '2026-11-01',
                '2026-11-30',
            ]),
        );
        expect(() =>
            compile(
                CHARGES,
                query('stripe_charges', {
                    metrics: [charge('count')],
                    filters: filters(...dates),
                }),
            ),
        ).toThrow(/at most 10 conditions/);
    });

    it('refuses Count split by a field', () => {
        expect(() =>
            compile(
                CHARGES,
                query('stripe_charges', {
                    dimensions: [charge('status')],
                    metrics: [charge('count')],
                }),
            ),
        ).toThrow(STRIPE_COUNT_REASON);
    });

    it('leaves newest first to Stripe and sorts anything else locally', () => {
        const newest = compile(
            CHARGES,
            query('stripe_charges', {
                dimensions: [charge('created_at')],
                sorts: [{ fieldId: charge('created_at'), descending: true }],
            }),
        );
        expect(newest.localSorts).toEqual([]);

        const metricQuery = query('stripe_charges', {
            dimensions: [charge('amount')],
            sorts: [{ fieldId: charge('amount'), descending: true }],
        });
        const compiled = compileLiveMetricQuery({
            explore: CHARGES,
            metricQuery,
            timezone: 'UTC',
            now: new Date('2026-11-17T12:00:00Z'),
        });
        expect(compiled.localSorts).toEqual(metricQuery.sorts);
        expect(compiled.requestLimit).toBe(STRIPE_MAX_ROWS);
    });
});

describe('compileStripeQuery on list objects', () => {
    it('lists by creation date and one id', () => {
        const { request } = compile(
            REFUNDS,
            query('stripe_refunds', {
                dimensions: [refund('refund_id'), refund('amount')],
                filters: filters(
                    rule(refund('charge_id'), FilterOperator.EQUALS, ['ch_1']),
                    rule(refund('created_at'), FilterOperator.IN_BETWEEN, [
                        '2026-11-01',
                        '2026-11-30',
                    ]),
                ),
            }),
        );
        expect(request).toEqual({
            kind: 'list',
            object: 'refunds',
            params: {
                charge: 'ch_1',
                'created[gte]': String(NOV_1),
                'created[lt]': String(DEC_1),
            },
            columns: [
                { name: 'id', type: 'string' },
                { name: 'amount', type: 'amount' },
            ],
        });
    });

    it('filters balance transactions by type, and reads fee and net as amounts', () => {
        const { request } = compile(
            BALANCE_TRANSACTIONS,
            query('stripe_balance_transactions', {
                dimensions: [
                    transaction('fee'),
                    transaction('net'),
                    transaction('exchange_rate'),
                ],
                filters: filters(
                    rule(transaction('type'), FilterOperator.EQUALS, [
                        'payout',
                    ]),
                ),
            }),
        );
        expect(request.params).toEqual({ type: 'payout' });
        expect(request.columns).toEqual([
            { name: 'fee', type: 'amount' },
            { name: 'net', type: 'amount' },
            { name: 'exchange_rate', type: 'number' },
        ]);
    });
});

describe('the shared check on Stripe explores', () => {
    const issues = (explore: typeof CHARGES, metricQuery: MetricQuery) =>
        getApiSourceQueryIssues(explore.apiSource!, metricQuery).map(
            ({ code }) => code,
        );

    it('refuses Count with a dimension', () => {
        expect(
            issues(
                CHARGES,
                query('stripe_charges', {
                    dimensions: [charge('status')],
                    metrics: [charge('count')],
                }),
            ),
        ).not.toEqual([]);
    });

    it('refuses a filter on a field search cannot filter', () => {
        expect(
            issues(
                CHARGES,
                query('stripe_charges', {
                    dimensions: [charge('amount')],
                    filters: filters(
                        rule(
                            charge('amount'),
                            FilterOperator.GREATER_THAN,
                            [10],
                        ),
                    ),
                }),
            ),
        ).not.toEqual([]);
    });

    it('refuses several values for one filter', () => {
        expect(
            issues(
                CHARGES,
                query('stripe_charges', {
                    metrics: [charge('count')],
                    filters: filters(
                        rule(charge('status'), FilterOperator.EQUALS, [
                            'failed',
                            'pending',
                        ]),
                    ),
                }),
            ),
        ).not.toEqual([]);
    });
});
