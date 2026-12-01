import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import {
    BinType,
    CustomDimensionType,
    DateGranularity,
    DimensionType,
    type CustomDimension,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { composeSql, metricQuery } from './fixture';
import { loadSeedData, loadSeedExplores } from './seedProject';

// Semi-additive and level of detail metrics grouped by transformed
// dimensions: custom bins, custom SQL dimensions and date zoom.
describe('semi-additive and level of detail metrics with dimension transformations', () => {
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

    // Metric values per result row, ordered by the first metric.
    const metricRows = async (
        query: Partial<MetricQuery> & { exploreName: string },
        options: Parameters<typeof composeSql>[2] = {},
    ): Promise<number[][]> => {
        const fullQuery = metricQuery(query);
        const sql = composeSql(explores[query.exploreName], fullQuery, options);
        const rows = (
            await db.runAndReadAll(sql)
        ).getRowObjectsJson() as Record<string, unknown>[];
        return rows
            .map((row) =>
                fullQuery.metrics.map((metric) => Number(row[metric])),
            )
            .sort((a, b) => a[0] - b[0]);
    };

    const amountBin = (
        bin:
            | { binType: BinType.FIXED_WIDTH; binWidth: number }
            | { binType: BinType.FIXED_NUMBER; binNumber: number }
            | {
                  binType: BinType.CUSTOM_RANGE;
                  customRange: Array<{
                      from: number | undefined;
                      to: number | undefined;
                  }>;
              },
    ): CustomDimension => ({
        id: 'amount_bin',
        name: 'amount_bin',
        table: 'sl_lod_orders',
        type: CustomDimensionType.BIN,
        dimensionId: 'sl_lod_orders_amount',
        ...bin,
    });

    const LOD_METRICS = [
        'sl_lod_orders_total_revenue',
        'sl_lod_orders_overall_revenue',
        'sl_lod_orders_average_revenue_per_customer',
        'sl_lod_orders_region_revenue',
        'sl_lod_orders_revenue_all_categories',
    ];

    it('level of detail metrics grouped by a fixed-width bin', async () => {
        // Bins of 200: [0,200) = 3 x 100, [200,400) = 4 x 200 + 2 x 300, [400,600) = 400.
        expect(
            await metricRows({
                exploreName: 'sl_lod_orders',
                dimensions: ['amount_bin'],
                metrics: LOD_METRICS,
                customDimensions: [
                    amountBin({ binType: BinType.FIXED_WIDTH, binWidth: 200 }),
                ],
            }),
        ).toEqual([
            // total, overall, avg per customer, revenue of the bin's regions, all categories
            [300, 2100, 100, 2100, 300],
            [400, 2100, 400, 1300, 400],
            [1400, 2100, 350, 2100, 1400],
        ]);
    });

    it('level of detail metrics grouped by a fixed-number bin', async () => {
        // Two bins over 100..400, computed from a min/max CTE: 100-250 and 250-400.
        expect(
            await metricRows({
                exploreName: 'sl_lod_orders',
                dimensions: ['amount_bin'],
                metrics: LOD_METRICS.slice(0, 3),
                customDimensions: [
                    amountBin({ binType: BinType.FIXED_NUMBER, binNumber: 2 }),
                ],
            }),
        ).toEqual([
            [1000, 2100, 500], // 400 + 300 + 300: Alice 700, Carol 300
            [1100, 2100, 275],
        ]);
    });

    it('level of detail metrics grouped by a custom-range bin', async () => {
        expect(
            await metricRows({
                exploreName: 'sl_lod_orders',
                dimensions: ['amount_bin'],
                metrics: LOD_METRICS.slice(0, 3),
                customDimensions: [
                    amountBin({
                        binType: BinType.CUSTOM_RANGE,
                        customRange: [
                            { from: undefined, to: 250 },
                            { from: 250, to: undefined },
                        ],
                    }),
                ],
            }),
        ).toEqual([
            [1000, 2100, 500],
            [1100, 2100, 275],
        ]);
    });

    it('level of detail metrics grouped by a custom SQL dimension', async () => {
        expect(
            await metricRows({
                exploreName: 'sl_lod_orders',
                dimensions: ['order_size'],
                metrics: LOD_METRICS.slice(0, 3),
                customDimensions: [
                    {
                        id: 'order_size',
                        name: 'order_size',
                        table: 'sl_lod_orders',
                        type: CustomDimensionType.SQL,
                        sql: "CASE WHEN ${sl_lod_orders.amount} >= 300 THEN 'big' ELSE 'small' END",
                        dimensionType: DimensionType.STRING,
                    },
                ],
            }),
        ).toEqual([
            [1000, 2100, 500],
            [1100, 2100, 275],
        ]);
    });

    it('semi-additive metrics pick the last date within each bin', async () => {
        // Balances under 200 were last reported on 2024-02-10 (140 + 150);
        // balances of 200 or more on 2025-03-30 (200 + 310).
        expect(
            await metricRows({
                exploreName: 'sl_bank_balances',
                dimensions: ['balance_bin'],
                metrics: [
                    'sl_bank_balances_closing_balance',
                    'sl_bank_balances_latest_balance',
                ],
                customDimensions: [
                    {
                        id: 'balance_bin',
                        name: 'balance_bin',
                        table: 'sl_bank_balances',
                        type: CustomDimensionType.BIN,
                        dimensionId: 'sl_bank_balances_balance',
                        binType: BinType.FIXED_WIDTH,
                        binWidth: 200,
                    },
                ],
            }),
        ).toEqual([
            [290, 290],
            // Per account within the bin: 300 + 310 + 200 + 310.
            [510, 1120],
        ]);
    });

    it('semi-additive metrics grouped by a custom SQL dimension and a time interval', async () => {
        const sql = composeSql(
            explores.sl_bank_balances,
            metricQuery({
                exploreName: 'sl_bank_balances',
                dimensions: [
                    'account_kind',
                    'sl_bank_balances_balance_date_year',
                ],
                metrics: ['sl_bank_balances_closing_balance'],
                customDimensions: [
                    {
                        id: 'account_kind',
                        name: 'account_kind',
                        table: 'sl_bank_balances',
                        type: CustomDimensionType.SQL,
                        sql: 'UPPER(${sl_bank_balances.account_type})',
                        dimensionType: DimensionType.STRING,
                    },
                ],
            }),
        );
        const rows = (
            await db.runAndReadAll(sql)
        ).getRowObjectsJson() as Record<string, unknown>[];
        expect(
            rows
                .map((row) => [
                    row.account_kind,
                    String(row.sl_bank_balances_balance_date_year).slice(0, 4),
                    Number(row.sl_bank_balances_closing_balance),
                ])
                .sort(),
        ).toEqual([
            ['CHECKING', '2024', 200], // last checking snapshot: 03-15
            ['CHECKING', '2025', 200], // 03-30: cust-002 only
            ['SAVINGS', '2024', 210],
            ['SAVINGS', '2025', 310],
        ]);
    });

    it('semi-additive metrics follow date zoom on the selected date dimension', async () => {
        // The day dimension is zoomed to year: one closing balance per year.
        expect(
            await metricRows(
                {
                    exploreName: 'sl_bank_balances',
                    dimensions: ['sl_bank_balances_balance_date_day'],
                    metrics: ['sl_bank_balances_closing_balance'],
                },
                {
                    dateZoom: {
                        granularity: DateGranularity.YEAR,
                        xAxisFieldId: 'sl_bank_balances_balance_date_day',
                    },
                },
            ),
        ).toEqual([[210], [510]]);
    });
});
