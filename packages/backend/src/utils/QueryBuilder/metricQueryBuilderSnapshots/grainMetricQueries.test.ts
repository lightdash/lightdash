import { formatSql, WarehouseTypes, type MetricQuery } from '@lightdash/common';
import { buildExplore, composeSql, metricQuery } from '../grainMetrics/fixture';

const explore = buildExplore(WarehouseTypes.POSTGRES);
const buildQuery = (query: Partial<MetricQuery>) =>
    formatSql(composeSql(explore, metricQuery(query)), WarehouseTypes.POSTGRES);

describe('MetricQueryBuilder snapshot: semi-additive and level-of-detail queries', () => {
    // A window picks the last date per selected dimension group. The metric's
    // CTE has every dimension group, so the query selects from it.
    test('matches snapshot for a semi-additive metric with dimensions', () => {
        expect(
            buildQuery({
                dimensions: ['accounts_region'],
                metrics: ['balances_ending_balance'],
            }),
        ).toMatchSnapshot();
    });

    // `group_by` adds the entity to the window partition. The transactions join
    // duplicates balance rows, so the CTE deduplicates them by primary key.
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

    // Without dimensions, the CTE has one row and the query selects from it directly.
    test('matches snapshot for a semi-additive metric without dimensions', () => {
        expect(
            buildQuery({ metrics: ['balances_ending_balance'] }),
        ).toMatchSnapshot();
    });

    // Metrics with the same time dimension, position and entities share one
    // scan. The first-date metric joins the CTE of the last-date metrics.
    test('matches snapshot for semi-additive metrics that share a scan', () => {
        expect(
            buildQuery({
                dimensions: ['accounts_region'],
                metrics: [
                    'balances_ending_balance',
                    'balances_ending_average_balance',
                    'balances_opening_balance',
                ],
            }),
        ).toMatchSnapshot();
    });

    // `include` aggregates per selected dimensions plus account, then averages.
    test('matches snapshot for an include level-of-detail metric', () => {
        expect(
            buildQuery({
                dimensions: ['accounts_region'],
                metrics: ['transactions_avg_account_spend'],
            }),
        ).toMatchSnapshot();
    });

    // `fixed` on an unselected dimension: a DISTINCT bridge maps result rows to
    // grain groups.
    test('matches snapshot for a fixed level-of-detail metric at an unrelated grain', () => {
        expect(
            buildQuery({
                dimensions: ['accounts_segment'],
                metrics: ['transactions_region_spend'],
            }),
        ).toMatchSnapshot();
    });

    // Metrics at the same grain share one scan with one aggregate each. The
    // `exclude` CTE lacks a dimension, so it joins the CTE that has them all.
    test('matches snapshot for level-of-detail metrics that share a scan', () => {
        expect(
            buildQuery({
                dimensions: ['accounts_region', 'accounts_segment'],
                metrics: [
                    'transactions_spend_all_segments',
                    'transactions_avg_account_spend',
                    'transactions_max_account_spend',
                ],
            }),
        ).toMatchSnapshot();
    });

    // `exclude`: the grain is a subset of the selected dimensions, so the CTE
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
