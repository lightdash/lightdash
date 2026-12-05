import {
    ApiConnectorType,
    BinType,
    CustomDimensionType,
    DimensionType,
    FieldType,
    FilterOperator,
    getItemMap,
    MetricType,
    ParameterError,
    type CompiledMetric,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { buildLiveExplores } from '../explores/build';
import { stripeIntegration } from '../integrations/stripe';
import { STRIPE_MAX_ROWS } from '../integrations/stripe/api';
import { connectLiveSource } from '../liveSource.mock';
import { type LiveHttpResponse } from '../types';
import { composeLiveFetches } from './pipeline';
import { getSingleLiveFetch, planLiveQuery } from './plan';

const CONNECTION_UUID = '9b0c3f6e-0d0a-4c55-9a26-5e6d4b7c2a11';
const NOW = new Date('2026-11-23T12:00:00Z');

const STRIPE_SOURCE = { connector: ApiConnectorType.STRIPE } as const;

const [STRIPE_CHARGES] = buildLiveExplores({
    connectionUuid: CONNECTION_UUID,
    sourceName: 'stripe',
    name: 'Stripe',
    apiSource: STRIPE_SOURCE,
});

const field = (name: string) => `${STRIPE_CHARGES.name}_${name}`;

/**
 * Charges with metrics typed as SQL functions over their columns, as a
 * Records model declares them: the vendor sends records, not totals.
 */
const withRowMetrics = (
    explore: Explore,
    metrics: { name: string; type: MetricType; reads: string }[],
): Explore => {
    const table = explore.tables[explore.baseTable];
    const toMetric = ({ name, type, reads }: (typeof metrics)[number]) => {
        const { label, ...dimension } = table.dimensions[reads];
        return {
            ...dimension,
            fieldType: FieldType.METRIC,
            name,
            label: name,
            type,
        } as unknown as CompiledMetric;
    };
    return {
        ...explore,
        tables: {
            ...explore.tables,
            [explore.baseTable]: {
                ...table,
                metrics: Object.fromEntries(
                    metrics.map((metric) => [metric.name, toMetric(metric)]),
                ),
            },
        },
        apiSource: explore.apiSource && {
            ...explore.apiSource,
            fields: {
                ...explore.apiSource.fields,
                ...Object.fromEntries(
                    metrics.map(({ name, reads }) => [
                        field(name),
                        explore.apiSource!.fields[field(reads)],
                    ]),
                ),
            },
        },
    };
};

const CHARGES = withRowMetrics(STRIPE_CHARGES, [
    { name: 'charges', type: MetricType.COUNT, reads: 'charge_id' },
    {
        name: 'customers',
        type: MetricType.COUNT_DISTINCT,
        reads: 'customer_id',
    },
    { name: 'total_amount', type: MetricType.SUM, reads: 'amount' },
    { name: 'average_amount', type: MetricType.AVERAGE, reads: 'amount' },
    { name: 'smallest_amount', type: MetricType.MIN, reads: 'amount' },
    { name: 'first_charged', type: MetricType.MIN, reads: 'created_at' },
]);

const charge = (
    id: number,
    status: string,
    amount: number,
    customer: string | null,
    created: number,
) => ({
    id: `ch_${id}`,
    object: 'charge',
    amount,
    currency: 'usd',
    status,
    customer,
    created,
});

// One page of charges, as Stripe's list API returns them
const CHARGE_LIST: LiveHttpResponse = {
    status: 200,
    headers: {},
    body: {
        object: 'list',
        has_more: false,
        data: [
            charge(1, 'succeeded', 5000, 'cus_a', 1795000000),
            charge(2, 'succeeded', 2500, 'cus_a', 1794000000),
            charge(3, 'succeeded', 1000, 'cus_b', 1796000000),
            charge(4, 'failed', 700, null, 1793000000),
        ],
    },
};

const metricQuery = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
    exploreName: CHARGES.name,
    dimensions: [field('status')],
    metrics: [
        field('charges'),
        field('customers'),
        field('total_amount'),
        field('average_amount'),
        field('smallest_amount'),
        field('first_charged'),
    ],
    filters: {},
    sorts: [{ fieldId: field('charges'), descending: true }],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

/** Charges whose integration bins custom dimensions in the composer step. */
const BINNING_CHARGES: Explore = {
    ...CHARGES,
    apiSource: CHARGES.apiSource && {
        ...CHARGES.apiSource,
        capabilities: CHARGES.apiSource.capabilities && {
            ...CHARGES.apiSource.capabilities,
            pushdown: {
                ...CHARGES.apiSource.capabilities.pushdown,
                customDimensions: 'local',
            },
        },
    },
};

const plan = (query: MetricQuery, explore: Explore = CHARGES) =>
    planLiveQuery({ explore, metricQuery: query, timezone: 'UTC', now: NOW });

/** Plans the query, runs its fetch on Stripe and composes the rows. */
const runQuery = async (
    query: MetricQuery,
    response: LiveHttpResponse = CHARGE_LIST,
    explore: Explore = CHARGES,
) => {
    const send = vi.fn().mockResolvedValue(response);
    const source = connectLiveSource(stripeIntegration, STRIPE_SOURCE, send);
    const pipeline = plan(query, explore);
    const fetch = getSingleLiveFetch(pipeline);
    const result = await source.run({
        query: fetch.query.payload.query,
        limit: fetch.query.limit!,
    });
    return {
        send,
        pipeline,
        composed: composeLiveFetches({
            pipeline,
            resultsByNodeId: { vendor: result },
            fields: getItemMap(CHARGES),
            label: 'Stripe',
            maxRows: STRIPE_MAX_ROWS,
        }),
    };
};

describe('Records metrics in the composer step', () => {
    it('fetches records with no metrics: the grouped dimensions and the columns the metrics read, unsorted, up to the cap', () => {
        const pipeline = plan(metricQuery());
        const [fetch] = pipeline.fetches;

        expect(fetch.needsEveryRow).toBe(true);
        expect(Object.values(fetch.compiled.fieldIdsByColumn).sort()).toEqual(
            [
                field('amount'),
                field('charge_id'),
                field('created_at'),
                field('customer_id'),
                field('status'),
            ].sort(),
        );
        expect(fetch.compiled.localSorts).toEqual([]);
        expect(fetch.compiled.limit).toBe(STRIPE_MAX_ROWS);
        expect(pipeline.compose).toMatchObject({
            kind: 'regroup',
            groupBy: [field('status')],
            sorts: [{ fieldId: field('charges'), descending: true }],
            limit: 100,
        });
    });

    it('computes each metric by its SQL function from the records', async () => {
        const { composed } = await runQuery(metricQuery());

        expect(composed.rows).toEqual([
            {
                [field('status')]: 'succeeded',
                [field('charges')]: 3,
                [field('customers')]: 2,
                [field('total_amount')]: 85,
                [field('average_amount')]: 85 / 3,
                [field('smallest_amount')]: 10,
                [field('first_charged')]:
                    composed.rows[0][field('first_charged')],
            },
            {
                [field('status')]: 'failed',
                [field('charges')]: 1,
                [field('customers')]: 0,
                [field('total_amount')]: 7,
                [field('average_amount')]: 7,
                [field('smallest_amount')]: 7,
                [field('first_charged')]:
                    composed.rows[1][field('first_charged')],
            },
        ]);
        // The earliest record's date, not the first one read
        expect(
            new Date(
                composed.rows[0][field('first_charged')] as string,
            ).getTime(),
        ).toBe(1794000000 * 1000);
        expect(composed.columns[field('charges')]).toEqual({
            reference: field('charges'),
            type: DimensionType.NUMBER,
        });
        expect(composed.columns[field('first_charged')]).toEqual({
            reference: field('first_charged'),
            type: DimensionType.TIMESTAMP,
        });
    });

    it('answers one row over every record when the query groups by nothing', async () => {
        const { composed } = await runQuery(
            metricQuery({
                dimensions: [],
                metrics: [field('charges'), field('total_amount')],
                sorts: [],
            }),
        );

        expect(composed.rows).toEqual([
            { [field('charges')]: 4, [field('total_amount')]: 92 },
        ]);
    });

    it('answers a count of 0 when no record matches', async () => {
        const { composed } = await runQuery(
            metricQuery({
                dimensions: [],
                metrics: [field('charges'), field('total_amount')],
                sorts: [],
            }),
            {
                ...CHARGE_LIST,
                body: { object: 'list', has_more: false, data: [] },
            },
        );

        expect(composed.rows).toEqual([
            { [field('charges')]: 0, [field('total_amount')]: null },
        ]);
    });

    it('sends dimension filters to the vendor', async () => {
        const { send } = await runQuery(
            metricQuery({
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            {
                                id: 'status',
                                target: { fieldId: field('status') },
                                operator: FilterOperator.EQUALS,
                                values: ['failed'],
                            },
                        ],
                    },
                },
            }),
            {
                ...CHARGE_LIST,
                body: {
                    object: 'search_result',
                    has_more: false,
                    next_page: null,
                    data: [charge(4, 'failed', 700, null, 1793000000)],
                },
            },
        );

        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({
                path: '/v1/charges/search',
                query: expect.objectContaining({ query: "status:'failed'" }),
            }),
        );
    });

    it('bins records before computing the metrics, where the integration bins locally', async () => {
        const { composed } = await runQuery(
            metricQuery({
                dimensions: [field('amount_bins')],
                metrics: [field('charges')],
                sorts: [{ fieldId: field('amount_bins'), descending: false }],
                customDimensions: [
                    {
                        id: field('amount_bins'),
                        name: 'Amount bins',
                        type: CustomDimensionType.BIN,
                        table: CHARGES.name,
                        dimensionId: field('amount'),
                        binType: BinType.CUSTOM_RANGE,
                        customRange: [
                            { from: undefined, to: 20 },
                            { from: 20, to: undefined },
                        ],
                    },
                ],
            }),
            CHARGE_LIST,
            BINNING_CHARGES,
        );

        expect(composed.rows).toEqual([
            { [field('amount_bins')]: '<20', [field('charges')]: 2 },
            { [field('amount_bins')]: '≥20', [field('charges')]: 2 },
        ]);
    });

    it('refuses when the records are cut off, instead of totalling the ones it read', async () => {
        await expect(
            runQuery(metricQuery(), {
                ...CHARGE_LIST,
                body: {
                    ...(CHARGE_LIST.body as object),
                    has_more: true,
                },
            }),
        ).rejects.toThrow(
            /"Charges" was cut off\. Filter by .+ to narrow it\.$/,
        );
    });

    it('names a date, then the fields the query groups by, as filters that narrow the records', () => {
        const [fetch] = plan(metricQuery()).fetches;

        expect(fetch.narrowBy).toHaveLength(3);
        expect(fetch.narrowBy?.[1]).toBe('Status');
    });

    it("filters the records on a field the vendor can't filter, before computing the metrics", async () => {
        const { send, pipeline, composed } = await runQuery(
            metricQuery({
                metrics: [field('charges'), field('total_amount')],
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            {
                                id: 'amount',
                                target: { fieldId: field('amount') },
                                operator: FilterOperator.GREATER_THAN,
                                values: [20],
                            },
                        ],
                    },
                },
            }),
        );

        // Stripe reads every charge, without the amount filter
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({
                query: expect.objectContaining({ query: 'created>0' }),
            }),
        );
        expect(pipeline.compose).toMatchObject({
            where: [
                {
                    fieldId: field('amount'),
                    operator: FilterOperator.GREATER_THAN,
                    values: [20],
                },
            ],
        });
        // Amounts over 20 are 50 and 25
        expect(composed.rows).toEqual([
            {
                [field('status')]: 'succeeded',
                [field('charges')]: 2,
                [field('total_amount')]: 75,
            },
        ]);
    });

    it('filters the computed metrics', async () => {
        const { composed } = await runQuery(
            metricQuery({
                metrics: [field('charges'), field('total_amount')],
                filters: {
                    metrics: {
                        id: 'root',
                        and: [
                            {
                                id: 'charges',
                                target: { fieldId: field('charges') },
                                operator: FilterOperator.GREATER_THAN,
                                values: [1],
                            },
                        ],
                    },
                },
            }),
        );

        expect(composed.rows).toEqual([
            {
                [field('status')]: 'succeeded',
                [field('charges')]: 3,
                [field('total_amount')]: 85,
            },
        ]);
    });

    it('refuses metric filters combined with "or"', () => {
        expect(() =>
            plan(
                metricQuery({
                    filters: {
                        metrics: {
                            id: 'root',
                            or: [
                                {
                                    id: 'charges',
                                    target: { fieldId: field('charges') },
                                    operator: FilterOperator.GREATER_THAN,
                                    values: [1],
                                },
                                {
                                    id: 'total',
                                    target: { fieldId: field('total_amount') },
                                    operator: FilterOperator.LESS_THAN,
                                    values: [10],
                                },
                            ],
                        },
                    },
                }),
            ),
        ).toThrow(
            'Metric filters on this live source can only be combined with "and"',
        );
    });

    it("refuses a vendor's own value queried with metrics computed from records", () => {
        const explore = withRowMetrics(STRIPE_CHARGES, [
            { name: 'charges', type: MetricType.COUNT, reads: 'charge_id' },
            { name: 'vendor_total', type: MetricType.NUMBER, reads: 'amount' },
        ]);
        expect(() =>
            plan(
                metricQuery({
                    metrics: [field('charges'), field('vendor_total')],
                    sorts: [],
                }),
                explore,
            ),
        ).toThrow("vendor_total can't be queried with charges");
    });

    it('leaves vendor values to the vendor, as before', () => {
        const pipeline = plan(
            metricQuery({
                dimensions: [],
                metrics: [field('count')],
                sorts: [],
            }),
            STRIPE_CHARGES,
        );
        expect(pipeline.compose.kind).toBe('pass_through');
    });

    it('refuses a stored metric that reads a column no dimension reads', () => {
        const explore = withRowMetrics(STRIPE_CHARGES, [
            { name: 'charges', type: MetricType.COUNT, reads: 'charge_id' },
        ]);
        const broken: Explore = {
            ...explore,
            apiSource: explore.apiSource && {
                ...explore.apiSource,
                fields: {
                    ...explore.apiSource.fields,
                    [field('charges')]: {
                        apiName: 'nowhere',
                        filterOperators: [],
                    },
                },
            },
        };
        expect(() =>
            plan(
                metricQuery({ metrics: [field('charges')], sorts: [] }),
                broken,
            ),
        ).toThrow("charges isn't available from this live source any more");
    });
});
