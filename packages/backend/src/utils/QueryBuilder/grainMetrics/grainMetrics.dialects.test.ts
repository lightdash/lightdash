import { WarehouseTypes, type MetricQuery } from '@lightdash/common';
import { buildExplore, composeSql, metricQuery } from './fixture';

const DIALECT_QUERIES: Record<string, Partial<MetricQuery>> = {
    'semi-additive with fan-out': {
        dimensions: ['accounts_region'],
        metrics: [
            'balances_ending_balance',
            'balances_opening_balance',
            'balances_latest_balance_per_account',
            'balances_ending_average_balance',
            'balances_ending_accounts',
            'transactions_total_amount',
        ],
        sorts: [{ fieldId: 'accounts_region', descending: false }],
    },
    'semi-additive by time grain': {
        dimensions: ['balances_snapshot_month'],
        metrics: ['balances_ending_balance'],
        sorts: [{ fieldId: 'balances_snapshot_month', descending: false }],
    },
    'level of detail with fan-out': {
        dimensions: ['accounts_region', 'accounts_segment'],
        metrics: [
            'transactions_avg_account_spend',
            'transactions_region_spend',
            'transactions_spend_all_segments',
            'transactions_overall_spend',
            'balances_total_balance',
        ],
        sorts: [
            { fieldId: 'accounts_region', descending: false },
            { fieldId: 'accounts_segment', descending: false },
        ],
    },
    'fixed grain unrelated to the selected dimension': {
        dimensions: ['merchants_category'],
        metrics: ['transactions_region_spend', 'balances_ending_balance'],
        sorts: [{ fieldId: 'merchants_category', descending: false }],
    },
    'only grain metrics that share scans': {
        dimensions: ['accounts_region', 'accounts_segment'],
        metrics: [
            'transactions_spend_all_segments',
            'transactions_region_spend',
            'transactions_avg_account_spend',
            'transactions_max_account_spend',
            'transactions_overall_spend',
            'balances_ending_balance',
            'balances_ending_average_balance',
        ],
        sorts: [
            { fieldId: 'accounts_region', descending: false },
            { fieldId: 'accounts_segment', descending: false },
        ],
    },
    'no dimensions': {
        metrics: [
            'balances_ending_balance',
            'transactions_avg_account_spend',
            'transactions_overall_spend',
        ],
    },
};

describe('semi-additive and level of detail metrics across warehouses', () => {
    describe.each(Object.values(WarehouseTypes))('%s', (warehouseType) => {
        const explore = buildExplore(warehouseType);

        it.each(Object.entries(DIALECT_QUERIES))(
            'compiles: %s',
            (_name, query) => {
                const sql = composeSql(explore, metricQuery(query));
                expect(sql).toMatch(/\b(sa|lod)_\w+ AS \(/);
                // The SQL contains no unresolved `${...}` references.
                expect(sql).not.toMatch(/\$\{/);
            },
        );
    });
});
