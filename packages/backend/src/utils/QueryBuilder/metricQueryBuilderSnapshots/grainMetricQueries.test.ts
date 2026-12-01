import { formatSql, WarehouseTypes, type MetricQuery } from '@lightdash/common';
import { buildExplore, composeSql, metricQuery } from '../grainMetrics/fixture';

const explore = buildExplore(WarehouseTypes.POSTGRES);
const buildQuery = (query: Partial<MetricQuery>) =>
    formatSql(composeSql(explore, metricQuery(query)), WarehouseTypes.POSTGRES);

describe('MetricQueryBuilder snapshot: semi-additive and level-of-detail queries', () => {
    // The last date is picked per selected dimension group with a window, in a
    // dedicated CTE joined back on the dimensions.
    test('matches snapshot for a semi-additive metric with dimensions', () => {
        expect(
            buildQuery({
                dimensions: ['accounts_region'],
                metrics: ['balances_ending_balance'],
            }),
        ).toMatchSnapshot();
    });

    // group_by adds the entity to the window partition; the transactions join
    // fans balances out, so rows are deduplicated by primary key.
    test('matches snapshot for a per-entity semi-additive metric under fan-out', () => {
        expect(
            buildQuery({
                dimensions: ['accounts_region'],
                metrics: [
                    'balances_latest_balance_per_account',
                    'transactions_total_amount',
                ],
            }),
        ).toMatchSnapshot();
    });

    // No dimensions: the CTE is a single row and is selected from directly.
    test('matches snapshot for a semi-additive metric without dimensions', () => {
        expect(
            buildQuery({ metrics: ['balances_ending_balance'] }),
        ).toMatchSnapshot();
    });

    // include: aggregate per (selected dimensions + account), then average.
    test('matches snapshot for an include level-of-detail metric', () => {
        expect(
            buildQuery({
                dimensions: ['accounts_region'],
                metrics: ['transactions_avg_account_spend'],
            }),
        ).toMatchSnapshot();
    });

    // fixed on a dimension that is not selected: result rows map to grain
    // groups through a DISTINCT bridge.
    test('matches snapshot for a fixed level-of-detail metric at an unrelated grain', () => {
        expect(
            buildQuery({
                dimensions: ['accounts_segment'],
                metrics: ['transactions_region_spend'],
            }),
        ).toMatchSnapshot();
    });

    // exclude: the grain is a subset of the selected dimensions, so the CTE
    // joins back on that subset and the value repeats.
    test('matches snapshot for an exclude level-of-detail metric referenced by a number metric', () => {
        expect(
            buildQuery({
                dimensions: ['accounts_region', 'accounts_segment'],
                metrics: ['transactions_share_of_region_spend'],
            }),
        ).toMatchSnapshot();
    });
});
