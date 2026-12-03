import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { FilterOperator, type Explore } from '@lightdash/common';
import { composeSql, metricQuery } from './fixture';
import { loadSeedData, loadSeedExplores } from './seedProject';

// "View underlying data" runs a dimensions-only query filtered to the clicked
// row. For a semi-additive metric it must show the rows the metric aggregated.
describe('underlying data of semi-additive metrics', () => {
    let instance: DuckDBInstance;
    let db: DuckDBConnection;
    let explore: Explore;

    beforeAll(async () => {
        instance = await DuckDBInstance.create(':memory:', { threads: '1' });
        db = await instance.connect();
        await loadSeedData(db);
        explore = (await loadSeedExplores()).sl_bank_balances;
    });

    afterAll(() => {
        db.closeSync();
        instance.closeSync();
    });

    // The clicked row: cust-001 in 2024.
    const underlyingRows = async (underlyingDataMetricId?: string) => {
        const sql = composeSql(
            explore,
            metricQuery({
                exploreName: 'sl_bank_balances',
                dimensions: [
                    'sl_bank_balances_balance_id',
                    'sl_bank_balances_account_type',
                    'sl_bank_balances_balance_date_day',
                    'sl_bank_balances_balance',
                ],
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            {
                                id: 'customer',
                                target: {
                                    fieldId: 'sl_bank_balances_customer_id',
                                },
                                operator: FilterOperator.EQUALS,
                                values: ['cust-001'],
                            },
                            {
                                id: 'year',
                                target: {
                                    fieldId:
                                        'sl_bank_balances_balance_date_year',
                                },
                                operator: FilterOperator.EQUALS,
                                values: ['2024-01-01'],
                            },
                        ],
                    },
                },
            }),
            { underlyingDataMetricId },
        );
        const rows = (
            await db.runAndReadAll(sql)
        ).getRowObjectsJson() as Record<string, unknown>[];
        return rows
            .map((row) => Number(row.sl_bank_balances_balance_id))
            .sort((a, b) => a - b);
    };

    it('shows every row for a regular metric', async () => {
        expect(await underlyingRows('sl_bank_balances_total_balance')).toEqual([
            1, 2, 3, 4, 5, 6,
        ]);
        expect(await underlyingRows()).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('shows only the rows on the last date', async () => {
        // 2024-03-30: the savings snapshot, balance 210.
        expect(
            await underlyingRows('sl_bank_balances_closing_balance'),
        ).toEqual([6]);
    });

    it('shows only the rows on the first date', async () => {
        expect(
            await underlyingRows('sl_bank_balances_opening_balance'),
        ).toEqual([1, 2]);
    });

    it('shows the last row of every entity when the metric sets group_by', async () => {
        // Checking last reported on 03-15, savings on 03-30: 200 + 210.
        expect(await underlyingRows('sl_bank_balances_latest_balance')).toEqual(
            [5, 6],
        );
    });
});
