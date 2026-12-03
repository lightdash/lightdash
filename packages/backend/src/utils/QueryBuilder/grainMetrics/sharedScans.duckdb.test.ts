import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { type Explore, type MetricQuery } from '@lightdash/common';
import { buildExplore, composeSql, metricQuery, seed } from './fixture';

// Metrics that read the same rows share one CTE, and a query with only grain
// metrics takes its dimension groups from one of those CTEs.
describe('semi-additive and level of detail metrics that share scans (executed on DuckDB)', () => {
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

    const run = async (query: Partial<MetricQuery>) => {
        const sql = composeSql(explore, metricQuery(query));
        const rows = (
            await db.runAndReadAll(sql)
        ).getRowObjectsJson() as Record<string, unknown>[];
        return rows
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
    };

    // Joining transactions fans out the balance rows, and the other way round.
    const BALANCES_FAN_OUT = 'transactions_total_amount';
    const TRANSACTIONS_FAN_OUT = 'balances_total_balance';

    describe('semi-additive metrics with the same and different settings', () => {
        const metrics = [
            'balances_ending_balance',
            'balances_ending_average_balance',
            'balances_ending_accounts',
            'balances_opening_balance',
            'balances_latest_balance_per_account',
        ];
        const eu = {
            accounts_region: 'EU',
            balances_ending_balance: 120, // 2024-03-31: account 1
            balances_ending_average_balance: 120,
            balances_ending_accounts: 1,
            balances_opening_balance: 300, // 2024-01-31: 100 + 200
            balances_latest_balance_per_account: 330, // 120 + 210
        };
        const us = {
            accounts_region: 'US',
            balances_ending_balance: 320, // 2024-03-31: account 3
            balances_ending_average_balance: 320,
            balances_ending_accounts: 1,
            balances_opening_balance: 700, // 2024-01-31: 300 + 400
            balances_latest_balance_per_account: 720, // 320 + 400
        };
        const overall = {
            balances_ending_balance: 440,
            balances_ending_average_balance: 220,
            balances_ending_accounts: 2,
            balances_opening_balance: 1000,
            balances_latest_balance_per_account: 1050,
        };

        it('by a dimension', async () => {
            expect(
                await run({ dimensions: ['accounts_region'], metrics }),
            ).toEqual([eu, us]);
        });

        it('by a dimension, with a fan-out join', async () => {
            expect(
                await run({
                    dimensions: ['accounts_region'],
                    metrics: [...metrics, BALANCES_FAN_OUT],
                }),
            ).toEqual([
                { ...eu, transactions_total_amount: 60 },
                { ...us, transactions_total_amount: 150 },
            ]);
        });

        it('without dimensions', async () => {
            expect(await run({ metrics })).toEqual([overall]);
        });

        it('without dimensions, with a fan-out join', async () => {
            expect(
                await run({ metrics: [...metrics, BALANCES_FAN_OUT] }),
            ).toEqual([{ ...overall, transactions_total_amount: 210 }]);
        });
    });

    describe('level of detail metrics at the same and different grains', () => {
        // Spend per account: 30, 30, 150 and none for account 4.
        const metrics = [
            'transactions_avg_account_spend',
            'transactions_max_account_spend',
            'transactions_median_account_spend',
            'transactions_top_account_spend',
            'transactions_region_spend',
            'transactions_median_txn_by_region',
            'transactions_overall_spend',
        ];
        const eu = {
            accounts_region: 'EU',
            transactions_avg_account_spend: 30,
            transactions_max_account_spend: 30,
            transactions_median_account_spend: 30,
            transactions_top_account_spend: 30,
            transactions_region_spend: 60,
            transactions_median_txn_by_region: 20, // of 10, 20, 30
            transactions_overall_spend: 210,
        };
        const us = {
            accounts_region: 'US',
            transactions_avg_account_spend: 150,
            transactions_max_account_spend: 150,
            transactions_median_account_spend: 150,
            transactions_top_account_spend: 150,
            transactions_region_spend: 150,
            transactions_median_txn_by_region: 50, // of 40, 50, 60
            transactions_overall_spend: 210,
        };
        const overall = {
            transactions_avg_account_spend: 70, // (30 + 30 + 150) / 3
            transactions_max_account_spend: 150,
            transactions_median_account_spend: 30,
            transactions_top_account_spend: 150,
            transactions_region_spend: 210,
            transactions_median_txn_by_region: 35, // of the regions: 20, 50
            transactions_overall_spend: 210,
        };

        it('by a dimension', async () => {
            expect(
                await run({ dimensions: ['accounts_region'], metrics }),
            ).toEqual([eu, us]);
        });

        it('by a dimension, with a fan-out join', async () => {
            expect(
                await run({
                    dimensions: ['accounts_region'],
                    metrics: [...metrics, TRANSACTIONS_FAN_OUT],
                }),
            ).toEqual([
                { ...eu, balances_total_balance: 740 },
                { ...us, balances_total_balance: 1330 },
            ]);
        });

        it('without dimensions', async () => {
            expect(await run({ metrics })).toEqual([overall]);
        });

        it('without dimensions, with a fan-out join', async () => {
            expect(
                await run({ metrics: [...metrics, TRANSACTIONS_FAN_OUT] }),
            ).toEqual([{ ...overall, balances_total_balance: 2070 }]);
        });

        it('at a grain that lacks the selected dimension', async () => {
            expect(
                await run({
                    dimensions: ['accounts_segment'],
                    metrics: [
                        'transactions_top_account_spend',
                        'transactions_region_spend',
                        'transactions_median_txn_by_region',
                    ],
                }),
            ).toEqual([
                {
                    accounts_segment: 'business',
                    transactions_top_account_spend: 30,
                    transactions_region_spend: 60, // EU
                    transactions_median_txn_by_region: 20,
                },
                {
                    accounts_segment: 'retail',
                    transactions_top_account_spend: 150,
                    transactions_region_spend: 210, // EU + US
                    transactions_median_txn_by_region: 35, // of 20, 50
                },
            ]);
        });
    });

    describe('queries with only grain metrics', () => {
        it('keeps the dimension groups without a value, including NULL', async () => {
            // Account 4 has no transactions, so no merchant category.
            const rows = [
                {
                    merchants_category: 'grocery',
                    balances_ending_balance: 440,
                    transactions_region_spend: 210, // EU + US
                    transactions_avg_account_spend: 30, // 10 + 30, 50
                },
                {
                    merchants_category: 'travel',
                    balances_ending_balance: 440,
                    transactions_region_spend: 210,
                    transactions_avg_account_spend: 60, // 20, 40 + 60
                },
                {
                    merchants_category: null,
                    balances_ending_balance: 400,
                    transactions_region_spend: 150, // US
                    transactions_avg_account_spend: null,
                },
            ];
            const metrics = [
                'balances_ending_balance',
                'transactions_region_spend',
                'transactions_avg_account_spend',
            ];
            expect(
                await run({ dimensions: ['merchants_category'], metrics }),
            ).toEqual(rows);
            // Any of the metrics can supply the groups.
            expect(
                await run({
                    dimensions: ['merchants_category'],
                    metrics: [...metrics].reverse(),
                }),
            ).toEqual(rows);
        });

        it('joins a metric at a coarser grain on the dimensions it has', async () => {
            const rows = [
                {
                    accounts_region: 'EU',
                    accounts_segment: 'business',
                    transactions_spend_all_segments: 60,
                    transactions_region_spend: 60,
                    transactions_overall_spend: 210,
                    transactions_avg_account_spend: 30,
                },
                {
                    accounts_region: 'EU',
                    accounts_segment: 'retail',
                    transactions_spend_all_segments: 60,
                    transactions_region_spend: 60,
                    transactions_overall_spend: 210,
                    transactions_avg_account_spend: 30,
                },
                {
                    accounts_region: 'US',
                    accounts_segment: 'retail',
                    transactions_spend_all_segments: 150,
                    transactions_region_spend: 150,
                    transactions_overall_spend: 210,
                    transactions_avg_account_spend: 150,
                },
            ];
            const query = {
                dimensions: ['accounts_region', 'accounts_segment'],
                metrics: [
                    'transactions_spend_all_segments',
                    'transactions_region_spend',
                    'transactions_overall_spend',
                    'transactions_avg_account_spend',
                ],
            };
            expect(await run(query)).toEqual(rows);
            expect(
                await run({
                    ...query,
                    metrics: [...query.metrics, 'balances_ending_balance'],
                }),
            ).toEqual([
                { ...rows[0], balances_ending_balance: 210 },
                { ...rows[1], balances_ending_balance: 120 },
                { ...rows[2], balances_ending_balance: 320 },
            ]);
            expect(
                await run({
                    ...query,
                    metrics: [...query.metrics, TRANSACTIONS_FAN_OUT],
                }),
            ).toEqual([
                { ...rows[0], balances_total_balance: 410 },
                { ...rows[1], balances_total_balance: 330 },
                { ...rows[2], balances_total_balance: 1330 },
            ]);
        });

        // The rows of a number metric also carry the metrics it references.
        it('resolves a number metric over semi-additive metrics', async () => {
            const metrics = ['balances_ending_balance_per_account'];
            expect(
                await run({ dimensions: ['accounts_segment'], metrics }),
            ).toMatchObject([
                {
                    accounts_segment: 'business',
                    balances_ending_balance_per_account: 210, // 2024-02-29
                },
                {
                    accounts_segment: 'retail',
                    balances_ending_balance_per_account: 220, // (120 + 320) / 2
                },
            ]);
            expect(await run({ metrics })).toMatchObject([
                { balances_ending_balance_per_account: 220 },
            ]);
        });

        it('resolves a number metric over level of detail metrics', async () => {
            const metrics = ['transactions_account_spend_range'];
            const business = {
                accounts_segment: 'business',
                transactions_account_spend_range: 0,
            };
            const retail = {
                accounts_segment: 'retail',
                transactions_account_spend_range: 60, // 150 - (30 + 150) / 2
            };
            const overall = { transactions_account_spend_range: 80 }; // 150 - 70
            expect(
                await run({ dimensions: ['accounts_segment'], metrics }),
            ).toMatchObject([business, retail]);
            expect(
                await run({
                    dimensions: ['accounts_segment'],
                    metrics: [...metrics, TRANSACTIONS_FAN_OUT],
                }),
            ).toMatchObject([
                { ...business, balances_total_balance: 410 },
                { ...retail, balances_total_balance: 1660 },
            ]);
            expect(await run({ metrics })).toMatchObject([overall]);
            expect(
                await run({ metrics: [...metrics, TRANSACTIONS_FAN_OUT] }),
            ).toMatchObject([{ ...overall, balances_total_balance: 2070 }]);
        });
    });
});
