import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import {
    FilterOperator,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { composeSql, metricQuery } from './fixture';
import { loadSeedData, loadSeedExplores } from './seedProject';

/**
 * Worked examples published by other semantic layers, replicated on the demo
 * project's `semantic_layer_examples` models. Each case states where the
 * expected numbers come from. "Same as" cases must match the vendor's
 * published result; "differs from" cases pin where this semantic layer
 * deliberately behaves differently.
 */
describe('semi-additive and level of detail: published examples from other semantic layers', () => {
    let instance: DuckDBInstance;
    let db: DuckDBConnection;
    let explores: Record<string, Explore>;

    beforeAll(async () => {
        instance = await DuckDBInstance.create(':memory:', { threads: '1' });
        db = await instance.connect();
        await loadSeedData(db);
        explores = await loadSeedExplores();
    });

    afterAll(() => {
        db.closeSync();
        instance.closeSync();
    });

    const normalize = (value: unknown) => {
        if (typeof value !== 'string') return value;
        if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
        // Dates come back as date or timestamp strings depending on the grain.
        return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : value;
    };

    // Rows as tuples in the order: dimensions, then metrics.
    const run = async (
        exploreName: string,
        query: Partial<MetricQuery>,
    ): Promise<unknown[][]> => {
        const fullQuery = metricQuery({ exploreName, ...query });
        const prefix = (fieldId: string) => `${exploreName}_${fieldId}`;
        const qualify = (fieldId: string) =>
            fieldId.startsWith('sl_') ? fieldId : prefix(fieldId);
        const columns = [...fullQuery.dimensions, ...fullQuery.metrics].map(
            qualify,
        );
        const sql = composeSql(explores[exploreName], {
            ...fullQuery,
            dimensions: fullQuery.dimensions.map(qualify),
            metrics: fullQuery.metrics.map(qualify),
        });
        const rows = (
            await db.runAndReadAll(sql)
        ).getRowObjectsJson() as Record<string, unknown>[];
        return rows
            .map((row) =>
                columns.map((column) => {
                    const value = normalize(row[column]);
                    return typeof value === 'number'
                        ? Math.round(value * 1000) / 1000
                        : value;
                }),
            )
            .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    };

    const equals = (
        fieldId: string,
        value: unknown,
    ): MetricQuery['filters'] => ({
        dimensions: {
            id: 'root',
            and: [
                {
                    id: 'filter',
                    target: { fieldId },
                    operator: FilterOperator.EQUALS,
                    values: [value],
                },
            ],
        },
    });

    // https://docs.snowflake.com/en/user-guide/views-semantic/sql
    // "Identifying the dimensions that should be non-additive for a metric"
    describe('Snowflake NON ADDITIVE BY: bank balances', () => {
        it('same as Snowflake: last snapshot date per customer and year', async () => {
            expect(
                await run('sl_bank_balances', {
                    dimensions: ['customer_id', 'balance_date_year'],
                    metrics: ['total_balance', 'closing_balance'],
                }),
            ).toEqual([
                // 2024 ends on 03-30, when only savings reported.
                ['cust-001', '2024-01-01', 910, 210],
                ['cust-001', '2025-01-01', 1180, 610],
                ['cust-002', '2025-01-01', 510, 510],
            ]);
        });

        it('same as Snowflake: a customer with no snapshot on the last date drops out', async () => {
            expect(
                await run('sl_bank_balances', {
                    dimensions: ['balance_date_year'],
                    metrics: ['closing_balance'],
                }),
            ).toEqual([
                ['2024-01-01', 210],
                // Last 2025 date is 03-30: only cust-002 reported.
                ['2025-01-01', 510],
            ]);
        });

        it('beyond Snowflake: group_by picks the last row of every account', async () => {
            // Snowflake has no per-entity option; MetricFlow calls it
            // window_groupings.
            expect(
                await run('sl_bank_balances', {
                    dimensions: ['balance_date_year'],
                    metrics: ['latest_balance', 'average_closing_balance'],
                }),
            ).toEqual([
                ['2024-01-01', 410, 210], // 200 + 210
                ['2025-01-01', 1120, 255], // 300 + 310 + 200 + 310
            ]);
        });

        it('first position and number metrics over semi-additive metrics', async () => {
            expect(
                await run('sl_bank_balances', {
                    metrics: [
                        'opening_balance',
                        'closing_balance',
                        'closing_customers',
                        'closing_balance_per_customer',
                    ],
                }),
            ).toEqual([[210, 510, 1, 510]]);
        });
    });

    // https://www.simboli.eu/writing/dbt-semantic-layer/define-a-semi-additive-measure/
    // dbt Core 1.12 / MetricFlow `non_additive_dimension`. The seed is the
    // post's variant with the (2026-02-28, B, 40) row removed.
    describe('dbt MetricFlow non_additive_dimension: daily balances', () => {
        it('same as MetricFlow: last date vs last row per account when a row is missing', async () => {
            expect(
                await run('sl_daily_balances', {
                    dimensions: ['balance_date_month'],
                    metrics: ['closing_balance', 'balance_last_per_account'],
                }),
            ).toEqual([
                ['2026-01-01', 180, 180],
                // B has no row on 02-28: 150 on the last date, 150 + 70 per account.
                ['2026-02-01', 150, 220],
            ]);
        });

        it('same as MetricFlow: the full dataset by month', async () => {
            await db.run(
                `INSERT INTO sl_daily_balances VALUES (8, DATE '2026-02-28', 'B', 40)`,
            );
            try {
                expect(
                    await run('sl_daily_balances', {
                        dimensions: ['balance_date_month'],
                        metrics: [
                            'balance_naive',
                            'closing_balance',
                            'opening_balance',
                            'average_balance_last_per_account',
                        ],
                    }),
                ).toEqual([
                    ['2026-01-01', 330, 180, 150, 90],
                    ['2026-02-01', 350, 190, 160, 95],
                ]);
                // "Grouping by account returns each account's closing balance."
                expect(
                    await run('sl_daily_balances', {
                        dimensions: ['account'],
                        metrics: ['closing_balance'],
                    }),
                ).toEqual([
                    ['A', 150],
                    ['B', 40],
                ]);
            } finally {
                await db.run(
                    `DELETE FROM sl_daily_balances WHERE balance_id = 8`,
                );
            }
        });

        it('differs from MetricFlow: the last date is picked per result row, not once per period', async () => {
            // MetricFlow takes one MAX(date) per queried time grain, so B
            // (last row 02-27) would have no February value here.
            expect(
                await run('sl_daily_balances', {
                    dimensions: ['account'],
                    metrics: ['closing_balance'],
                }),
            ).toEqual([
                ['A', 150],
                ['B', 70],
            ]);
        });

        it('is additive across days when grouped by the day', async () => {
            expect(
                await run('sl_daily_balances', {
                    dimensions: ['balance_date_day'],
                    metrics: ['balance_naive', 'closing_balance'],
                }),
            ).toEqual([
                ['2026-01-30', 150, 150],
                ['2026-01-31', 180, 180],
                ['2026-02-27', 160, 160],
                ['2026-02-28', 150, 150],
            ]);
        });
    });

    // https://github.com/dbt-labs/metricflow/blob/main/metricflow/dataflow/nodes/semi_additive_join.py
    // SemiAdditiveJoinNode docstring, third example.
    describe('MetricFlow SemiAdditiveJoinNode: user balances', () => {
        it('same as MetricFlow: first balance of each week', async () => {
            expect(
                await run('sl_user_balances', {
                    dimensions: ['balance_date_week'],
                    metrics: ['first_balance'],
                }),
            ).toEqual([
                ['2019-12-30', 1500],
                ['2020-01-06', 3000],
                ['2020-01-13', 3250], // 1250 + 2000 on 01-14
            ]);
        });

        it('same as MetricFlow: global last date vs last row per user', async () => {
            expect(
                await run('sl_user_balances', {
                    metrics: ['last_balance', 'last_balance_per_user'],
                }),
            ).toEqual([[4000, 7250]]); // 01-15 only; 4000 + 2000 + 1250
        });
    });

    // https://docs.snowflake.com/en/user-guide/views-semantic/sql
    // "Defining level of detail (LOD) metrics"
    describe('Snowflake FIXED / INCLUDE / EXCLUDE DIMENSIONS: orders', () => {
        it('same as Snowflake: AVG(COUNT(order_id) FIXED DIMENSIONS (customer_id))', async () => {
            expect(
                await run('sl_lod_orders', {
                    dimensions: ['sl_lod_customers_region'],
                    metrics: ['average_orders_per_customer_fixed'],
                }),
            ).toEqual([
                ['North', 3],
                ['South', 2],
            ]);
            expect(
                await run('sl_lod_orders', {
                    metrics: ['average_orders_per_customer_fixed'],
                }),
            ).toEqual([[2.5]]);
        });

        it('same as Snowflake: SUM(amount) / AVG(SUM(amount) FIXED DIMENSIONS ())', async () => {
            expect(
                await run('sl_lod_orders', {
                    dimensions: ['sl_lod_customers_region'],
                    metrics: ['total_revenue', 'share_of_overall_revenue'],
                }),
            ).toEqual([
                ['North', 1300, 0.619],
                ['South', 800, 0.381],
            ]);
        });

        it('same as Snowflake: COUNT(order_id) FIXED DIMENSIONS (region) repeats per customer', async () => {
            expect(
                await run('sl_lod_orders', {
                    dimensions: ['customer_id', 'sl_lod_customers_region'],
                    metrics: ['orders_in_region', 'total_revenue'],
                }),
            ).toEqual([
                [1, 'North', 6, 1000],
                [2, 'North', 6, 300],
                [3, 'South', 4, 600],
                [4, 'South', 4, 200],
            ]);
        });

        it('same as Snowflake: INCLUDE DIMENSIONS (customer_id)', async () => {
            expect(
                await run('sl_lod_orders', {
                    dimensions: ['sl_lod_customers_region'],
                    metrics: [
                        'average_orders_per_customer',
                        'average_revenue_per_customer',
                    ],
                }),
            ).toEqual([
                ['North', 3, 650],
                ['South', 2, 400],
            ]);
            expect(
                await run('sl_lod_orders', {
                    dimensions: ['sl_lod_customers_segment'],
                    metrics: [
                        'average_orders_per_customer',
                        'average_revenue_per_customer',
                    ],
                }),
            ).toEqual([
                ['Premium', 3.5, 800],
                ['Standard', 1.5, 250],
            ]);
        });

        it('same as Snowflake: EXCLUDE DIMENSIONS (category)', async () => {
            expect(
                await run('sl_lod_orders', {
                    dimensions: ['sl_lod_customers_region', 'category'],
                    metrics: ['total_revenue', 'share_of_all_categories'],
                }),
            ).toEqual([
                ['North', 'Clothing', 500, 0.385],
                ['North', 'Electronics', 800, 0.615],
                ['South', 'Clothing', 100, 0.125],
                ['South', 'Electronics', 700, 0.875],
            ]);
            // The excluded dimension isn't selected, so it has no effect.
            expect(
                await run('sl_lod_orders', {
                    dimensions: ['sl_lod_customers_region'],
                    metrics: ['total_revenue', 'share_of_all_categories'],
                }),
            ).toEqual([
                ['North', 1300, 1],
                ['South', 800, 1],
            ]);
        });

        it('same as Snowflake: EXCLUDE DIMENSIONS (segment)', async () => {
            expect(
                await run('sl_lod_orders', {
                    dimensions: [
                        'sl_lod_customers_region',
                        'sl_lod_customers_segment',
                    ],
                    metrics: ['total_revenue', 'share_of_all_segments'],
                }),
            ).toEqual([
                ['North', 'Premium', 1000, 0.769],
                ['North', 'Standard', 300, 0.231],
                ['South', 'Premium', 600, 0.75],
                ['South', 'Standard', 200, 0.25],
            ]);
        });

        it('same as Snowflake: EXCLUDE is computed after the query filter', async () => {
            expect(
                await run('sl_lod_orders', {
                    dimensions: ['sl_lod_customers_region', 'customer_id'],
                    metrics: ['revenue_all_customers'],
                    filters: equals('sl_lod_orders_customer_id', 1),
                }),
            ).toEqual([['North', 1, 1000]]);
        });

        it('differs from Snowflake and Tableau: FIXED is also computed after the query filter', async () => {
            // Snowflake and Tableau compute FIXED before dimension filters
            // and return 1300.00 (all of North) for this query.
            expect(
                await run('sl_lod_orders', {
                    dimensions: ['sl_lod_customers_region', 'customer_id'],
                    metrics: ['region_revenue'],
                    filters: equals('sl_lod_orders_customer_id', 1),
                }),
            ).toEqual([['North', 1, 1000]]);
        });

        it('is not inflated when the joined customers table is aggregated too', async () => {
            expect(
                await run('sl_lod_orders', {
                    dimensions: ['sl_lod_customers_region'],
                    metrics: [
                        'sl_lod_customers_customer_count',
                        'average_revenue_per_customer',
                        'region_revenue',
                    ],
                }),
            ).toEqual([
                ['North', 2, 650, 1300],
                ['South', 2, 400, 800],
            ]);
        });
    });
});
