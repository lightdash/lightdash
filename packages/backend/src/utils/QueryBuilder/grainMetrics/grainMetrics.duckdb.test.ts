import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import {
    FilterOperator,
    MetricType,
    SortByDirection,
    TimeFrames,
    VizAggregationOptions,
    VizIndexType,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { buildExplore, composeSql, metricQuery, seed } from './fixture';

describe('semi-additive and level of detail metrics (executed on DuckDB)', () => {
    let instance: DuckDBInstance;
    let db: DuckDBConnection;
    let explore: Explore;

    beforeAll(async () => {
        instance = await DuckDBInstance.create(':memory:', { threads: '1' });
        db = await instance.connect();
        await seed(db);
        explore = buildExplore();
    });

    afterAll(() => {
        db.closeSync();
        instance.closeSync();
    });

    const sortRows = (rows: Record<string, unknown>[]) =>
        rows
            .map((row) =>
                Object.fromEntries(
                    Object.entries(row).map(([key, value]) => [
                        key,
                        typeof value === 'string' &&
                        /^-?\d+(\.\d+)?$/.test(value)
                            ? Number(value)
                            : value,
                    ]),
                ),
            )
            .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

    const runSql = async (sql: string) =>
        sortRows(
            (await db.runAndReadAll(sql)).getRowObjectsJson() as Record<
                string,
                unknown
            >[],
        );

    const run = (query: Partial<MetricQuery>) =>
        runSql(composeSql(explore, metricQuery(query)));

    describe('semi-additive', () => {
        it('aggregates the rows of the last date when no dimension is selected', async () => {
            expect(
                await run({
                    metrics: [
                        'balances_total_balance',
                        'balances_ending_balance',
                        'balances_opening_balance',
                        'balances_latest_balance_per_account',
                    ],
                }),
            ).toEqual([
                {
                    balances_total_balance: 2070,
                    balances_ending_balance: 440, // 2024-03-31: 120 + 320
                    balances_opening_balance: 1000, // 2024-01-31
                    balances_latest_balance_per_account: 1050, // 120+210+320+400
                },
            ]);
        });

        it('picks the last date within each selected dimension group', async () => {
            expect(
                await run({
                    dimensions: ['accounts_region'],
                    metrics: [
                        'balances_ending_balance',
                        'balances_latest_balance_per_account',
                    ],
                }),
            ).toEqual([
                {
                    accounts_region: 'EU',
                    balances_ending_balance: 120,
                    balances_latest_balance_per_account: 330,
                },
                {
                    accounts_region: 'US',
                    balances_ending_balance: 320,
                    balances_latest_balance_per_account: 720,
                },
            ]);
        });

        it('is additive within each period when grouped by the time dimension', async () => {
            expect(
                await run({
                    dimensions: ['balances_snapshot_month'],
                    metrics: [
                        'balances_ending_balance',
                        'balances_total_balance',
                    ],
                }),
            ).toEqual([
                {
                    balances_snapshot_month: '2024-01-01',
                    balances_ending_balance: 1000,
                    balances_total_balance: 1000,
                },
                {
                    balances_snapshot_month: '2024-02-01',
                    balances_ending_balance: 630,
                    balances_total_balance: 630,
                },
                {
                    balances_snapshot_month: '2024-03-01',
                    balances_ending_balance: 440,
                    balances_total_balance: 440,
                },
            ]);
        });

        it('applies dimension filters before picking the last date', async () => {
            expect(
                await run({
                    metrics: ['balances_ending_balance'],
                    filters: {
                        dimensions: {
                            id: 'root',
                            and: [
                                {
                                    id: 'f1',
                                    target: {
                                        fieldId: 'balances_snapshot_date',
                                    },
                                    operator: FilterOperator.LESS_THAN_OR_EQUAL,
                                    values: ['2024-02-29'],
                                },
                            ],
                        },
                    },
                }),
            ).toEqual([{ balances_ending_balance: 630 }]);
        });

        it('is not inflated by a fan-out join, alongside a deduplicated metric', async () => {
            expect(
                await run({
                    dimensions: ['accounts_region'],
                    metrics: [
                        'balances_ending_balance',
                        'balances_ending_average_balance',
                        'transactions_total_amount',
                        'accounts_account_count',
                    ],
                }),
            ).toEqual([
                {
                    accounts_region: 'EU',
                    balances_ending_balance: 120,
                    balances_ending_average_balance: 120,
                    transactions_total_amount: 60,
                    accounts_account_count: 2,
                },
                {
                    accounts_region: 'US',
                    balances_ending_balance: 320,
                    balances_ending_average_balance: 320,
                    transactions_total_amount: 150,
                    accounts_account_count: 2,
                },
            ]);
        });

        it('stays correct across chained joins of different grains', async () => {
            // Accounts with a transaction in the category; balance on the
            // last snapshot among them.
            expect(
                await run({
                    dimensions: ['merchants_category'],
                    metrics: [
                        'balances_ending_balance',
                        'transactions_total_amount',
                    ],
                }),
            ).toEqual([
                {
                    merchants_category: 'grocery',
                    balances_ending_balance: 440,
                    transactions_total_amount: 90,
                },
                {
                    merchants_category: 'travel',
                    balances_ending_balance: 440,
                    transactions_total_amount: 120,
                },
                {
                    merchants_category: null,
                    balances_ending_balance: 400,
                    transactions_total_amount: null,
                },
            ]);
        });

        it('can be referenced by a number metric', async () => {
            expect(
                await run({
                    dimensions: ['balances_snapshot_month'],
                    metrics: ['balances_ending_balance_per_account'],
                    sorts: [
                        {
                            fieldId: 'balances_snapshot_month',
                            descending: false,
                        },
                    ],
                }),
            ).toMatchObject([
                {
                    balances_snapshot_month: '2024-01-01',
                    balances_ending_balance_per_account: 250,
                },
                {
                    balances_snapshot_month: '2024-02-01',
                    balances_ending_balance_per_account: 210,
                },
                {
                    balances_snapshot_month: '2024-03-01',
                    balances_ending_balance_per_account: 220,
                },
            ]);
        });

        it('can be referenced by a number metric next to a fan-out metric', async () => {
            expect(
                await run({
                    dimensions: ['accounts_segment'],
                    metrics: [
                        'balances_ending_balance_per_account',
                        'transactions_total_amount',
                    ],
                }),
            ).toMatchObject([
                {
                    accounts_segment: 'business',
                    balances_ending_balance_per_account: 210,
                    transactions_total_amount: 30,
                },
                {
                    // 2024-03-31: accounts 1 and 3 hold 120 + 320.
                    accounts_segment: 'retail',
                    balances_ending_balance_per_account: 220,
                    transactions_total_amount: 180,
                },
            ]);
        });

        it('supports metric filters, sorting, limits and table calculations', async () => {
            expect(
                await run({
                    dimensions: ['accounts_region'],
                    metrics: ['balances_latest_balance_per_account'],
                    filters: {
                        metrics: {
                            id: 'root',
                            and: [
                                {
                                    id: 'f1',
                                    target: {
                                        fieldId:
                                            'balances_latest_balance_per_account',
                                    },
                                    operator: FilterOperator.GREATER_THAN,
                                    values: [400],
                                },
                            ],
                        },
                    },
                    sorts: [
                        {
                            fieldId: 'balances_latest_balance_per_account',
                            descending: true,
                        },
                    ],
                    limit: 1,
                    tableCalculations: [
                        {
                            name: 'doubled',
                            displayName: 'doubled',
                            sql: '${balances.latest_balance_per_account} * 2',
                        },
                    ],
                }),
            ).toEqual([
                {
                    accounts_region: 'US',
                    balances_latest_balance_per_account: 720,
                    doubled: 1440,
                },
            ]);
        });
    });

    describe('level of detail', () => {
        it('include: aggregates at a finer grain, then re-aggregates', async () => {
            expect(
                await run({
                    dimensions: ['accounts_region'],
                    metrics: [
                        'transactions_avg_account_spend',
                        'transactions_max_account_spend',
                        'transactions_total_amount',
                    ],
                }),
            ).toEqual([
                {
                    accounts_region: 'EU',
                    transactions_avg_account_spend: 30, // (30 + 30) / 2
                    transactions_max_account_spend: 30,
                    transactions_total_amount: 60,
                },
                {
                    accounts_region: 'US',
                    transactions_avg_account_spend: 150, // account 4 has no spend
                    transactions_max_account_spend: 150,
                    transactions_total_amount: 150,
                },
            ]);
        });

        it('include: is not inflated by a fan-out join', async () => {
            expect(
                await run({
                    metrics: [
                        'transactions_avg_account_spend',
                        'balances_total_balance',
                    ],
                }),
            ).toEqual([
                {
                    transactions_avg_account_spend: 70, // (30 + 30 + 150) / 3
                    balances_total_balance: 2070,
                },
            ]);
        });

        it('supports median as the inner or the outer aggregate', async () => {
            expect(
                await run({
                    metrics: [
                        'transactions_median_account_spend',
                        'balances_total_balance',
                    ],
                }),
            ).toEqual([
                {
                    transactions_median_account_spend: 30, // of 30, 30, 150
                    balances_total_balance: 2070,
                },
            ]);
            expect(
                await run({
                    dimensions: ['accounts_region'],
                    metrics: [
                        'transactions_median_txn_by_region',
                        'balances_total_balance',
                    ],
                }),
            ).toEqual([
                {
                    accounts_region: 'EU',
                    transactions_median_txn_by_region: 20, // of 10, 20, 30
                    balances_total_balance: 740,
                },
                {
                    accounts_region: 'US',
                    transactions_median_txn_by_region: 50, // of 40, 50, 60
                    balances_total_balance: 1330,
                },
            ]);
        });

        it('fixed: ignores the selected dimensions', async () => {
            expect(
                await run({
                    dimensions: ['accounts_segment'],
                    metrics: [
                        'transactions_region_spend',
                        'transactions_total_amount',
                    ],
                }),
            ).toEqual([
                {
                    accounts_segment: 'business',
                    transactions_region_spend: 60, // EU
                    transactions_total_amount: 30,
                },
                {
                    accounts_segment: 'retail',
                    transactions_region_spend: 210, // EU + US
                    transactions_total_amount: 180,
                },
            ]);
        });

        it('fixed: repeats the value when the fixed dimension is selected', async () => {
            expect(
                await run({
                    dimensions: ['accounts_region', 'accounts_segment'],
                    metrics: [
                        'transactions_region_spend',
                        'transactions_overall_spend',
                        'balances_total_balance',
                    ],
                }),
            ).toEqual([
                {
                    accounts_region: 'EU',
                    accounts_segment: 'business',
                    transactions_region_spend: 60,
                    transactions_overall_spend: 210,
                    balances_total_balance: 410,
                },
                {
                    accounts_region: 'EU',
                    accounts_segment: 'retail',
                    transactions_region_spend: 60,
                    transactions_overall_spend: 210,
                    balances_total_balance: 330,
                },
                {
                    accounts_region: 'US',
                    accounts_segment: 'retail',
                    transactions_region_spend: 150,
                    transactions_overall_spend: 210,
                    balances_total_balance: 1330,
                },
            ]);
        });

        it('exclude: drops a selected dimension from the grain', async () => {
            expect(
                await run({
                    dimensions: ['accounts_region', 'accounts_segment'],
                    metrics: [
                        'transactions_spend_all_segments',
                        'transactions_share_of_region_spend',
                    ],
                }),
            ).toMatchObject([
                {
                    accounts_region: 'EU',
                    accounts_segment: 'business',
                    transactions_spend_all_segments: 60,
                    transactions_share_of_region_spend: 0.5,
                },
                {
                    accounts_region: 'EU',
                    accounts_segment: 'retail',
                    transactions_spend_all_segments: 60,
                    transactions_share_of_region_spend: 0.5,
                },
                {
                    accounts_region: 'US',
                    accounts_segment: 'retail',
                    transactions_spend_all_segments: 150,
                    transactions_share_of_region_spend: 1,
                },
            ]);
        });

        it('exclude: a date dimension covers every time interval of it', async () => {
            expect(
                await run({
                    dimensions: [
                        'accounts_region',
                        'transactions_txn_date_month',
                    ],
                    metrics: [
                        'transactions_total_amount',
                        'transactions_spend_all_dates',
                        'transactions_spend_all_months',
                    ],
                    filters: {
                        dimensions: {
                            id: 'root',
                            and: [
                                {
                                    id: 'f1',
                                    target: { fieldId: 'accounts_region' },
                                    operator: FilterOperator.EQUALS,
                                    values: ['US'],
                                },
                            ],
                        },
                    },
                }),
            ).toEqual([
                {
                    accounts_region: 'US',
                    transactions_txn_date_month: '2024-01-01',
                    transactions_total_amount: 40,
                    transactions_spend_all_dates: 150,
                    transactions_spend_all_months: 150,
                },
                {
                    accounts_region: 'US',
                    transactions_txn_date_month: '2024-03-01',
                    transactions_total_amount: 110,
                    transactions_spend_all_dates: 150,
                    transactions_spend_all_months: 150,
                },
                {
                    // Account 4 has no transactions.
                    accounts_region: 'US',
                    transactions_txn_date_month: null,
                    transactions_total_amount: null,
                    transactions_spend_all_dates: 150,
                    transactions_spend_all_months: 150,
                },
            ]);
        });

        it('a ratio over a regular metric works next to a fan-out metric', async () => {
            // total_amount is only referenced, and is deduplicated by fan-out protection.
            expect(
                await run({
                    dimensions: ['accounts_region', 'accounts_segment'],
                    metrics: [
                        'transactions_share_of_region_spend',
                        'balances_total_balance',
                    ],
                }),
            ).toMatchObject([
                {
                    accounts_region: 'EU',
                    accounts_segment: 'business',
                    transactions_share_of_region_spend: 0.5,
                    balances_total_balance: 410,
                },
                {
                    accounts_region: 'EU',
                    accounts_segment: 'retail',
                    transactions_share_of_region_spend: 0.5,
                    balances_total_balance: 330,
                },
                {
                    accounts_region: 'US',
                    accounts_segment: 'retail',
                    transactions_share_of_region_spend: 1,
                    balances_total_balance: 1330,
                },
            ]);
            expect(
                await run({
                    metrics: [
                        'transactions_share_of_region_spend',
                        'balances_total_balance',
                    ],
                }),
            ).toMatchObject([
                {
                    transactions_share_of_region_spend: 1,
                    balances_total_balance: 2070,
                },
            ]);
        });

        it('applies dimension filters before aggregating', async () => {
            expect(
                await run({
                    dimensions: ['accounts_segment'],
                    metrics: ['transactions_overall_spend'],
                    filters: {
                        dimensions: {
                            id: 'root',
                            and: [
                                {
                                    id: 'f1',
                                    target: { fieldId: 'accounts_region' },
                                    operator: FilterOperator.EQUALS,
                                    values: ['EU'],
                                },
                            ],
                        },
                    },
                }),
            ).toEqual([
                {
                    accounts_segment: 'business',
                    transactions_overall_spend: 60,
                },
                {
                    accounts_segment: 'retail',
                    transactions_overall_spend: 60,
                },
            ]);
        });
    });
    describe('with the rest of the query pipeline', () => {
        const pivotQuery = metricQuery({
            dimensions: ['balances_snapshot_month', 'accounts_region'],
            metrics: ['balances_ending_balance', 'transactions_region_spend'],
            sorts: [{ fieldId: 'balances_snapshot_month', descending: false }],
        });

        it('pivots in the warehouse without re-aggregating the values', async () => {
            const rows = await runSql(
                composeSql(explore, pivotQuery, {
                    pivotConfiguration: {
                        indexColumn: {
                            reference: 'balances_snapshot_month',
                            type: VizIndexType.TIME,
                        },
                        valuesColumns: [
                            {
                                reference: 'balances_ending_balance',
                                aggregation: VizAggregationOptions.ANY,
                            },
                            {
                                reference: 'transactions_region_spend',
                                aggregation: VizAggregationOptions.ANY,
                            },
                        ],
                        groupByColumns: [{ reference: 'accounts_region' }],
                        sortBy: [
                            {
                                reference: 'balances_snapshot_month',
                                direction: SortByDirection.ASC,
                            },
                        ],
                    },
                }),
            );
            expect(
                rows.map((row) => [
                    row.balances_snapshot_month,
                    row.accounts_region,
                    row.balances_ending_balance_any,
                    row.transactions_region_spend_any,
                ]),
            ).toEqual([
                ['2024-01-01', 'EU', 300, 60],
                ['2024-01-01', 'US', 700, 150],
                ['2024-02-01', 'EU', 320, 60],
                ['2024-02-01', 'US', 310, 150],
                ['2024-03-01', 'EU', 120, 60],
                ['2024-03-01', 'US', 320, 150],
            ]);
        });

        it('computes totals from raw rows instead of summing the result rows', async () => {
            const grandTotal = await runSql(
                composeSql(explore, pivotQuery, {
                    totalConfiguration: {
                        kind: 'grandTotal',
                        subtotalDimensions: undefined,
                    },
                }),
            );
            // Last date overall, not 1000 + 630 + 440.
            expect(grandTotal).toMatchObject([
                {
                    balances_ending_balance: 440,
                    transactions_region_spend: 210,
                },
            ]);
        });

        it('rejects period-over-period comparisons', () => {
            expect(() =>
                composeSql(
                    explore,
                    metricQuery({
                        dimensions: ['balances_snapshot_month'],
                        metrics: [
                            'balances_ending_balance',
                            'balances_ending_balance__pop__month_1',
                        ],
                        additionalMetrics: [
                            {
                                table: 'balances',
                                name: 'ending_balance__pop__month_1',
                                type: MetricType.SUM,
                                sql: '${TABLE}.balance',
                                generationType: 'periodOverPeriod',
                                baseMetricId: 'balances_ending_balance',
                                timeDimensionId: 'balances_snapshot_month',
                                granularity: TimeFrames.MONTH,
                                periodOffset: 1,
                            },
                        ],
                    }),
                ),
            ).toThrow(/Period-over-period comparison is not supported/);
        });
    });
});
