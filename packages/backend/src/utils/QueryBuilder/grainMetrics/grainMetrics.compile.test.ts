import {
    convertModelMetric,
    getMergeTotalAggregation,
    isSummable,
    LevelOfDetailType,
    MetricType,
    PreAggregateMissReason,
    preAggregateUtils,
    SemiAdditivePosition,
    WarehouseTypes,
    type DbtModelLightdashMetric,
    type Table,
} from '@lightdash/common';
import { buildExplore, composeSql, metricQuery, TABLES } from './fixture';

const withBalanceMetric = (
    metric: DbtModelLightdashMetric,
): Record<string, Table> => ({
    ...TABLES,
    balances: {
        ...TABLES.balances,
        metrics: {
            custom: convertModelMetric({
                modelName: 'balances',
                name: 'custom',
                metric,
                tableLabel: 'balances',
            }),
        },
    },
});

const compile = (metric: DbtModelLightdashMetric) =>
    buildExplore(WarehouseTypes.DUCKDB, withBalanceMetric(metric)).tables
        .balances.metrics.custom;

const sum: DbtModelLightdashMetric = {
    type: MetricType.SUM,
    sql: '${TABLE}.balance',
};

describe('semi_additive and level_of_detail YAML', () => {
    it('compiles semi_additive with defaults and joined-table references', () => {
        const metric = compile({
            ...sum,
            semi_additive: {
                time_dimension: 'snapshot_date',
                group_by: 'accounts.account_id',
            },
        });
        expect(metric.semiAdditive).toEqual({
            timeDimension: 'snapshot_date',
            position: SemiAdditivePosition.LAST,
            groupBy: ['accounts.account_id'],
        });
        expect(metric.compiledSemiAdditive).toEqual({
            timeDimension: {
                fieldId: 'balances_snapshot_date',
                sql: '("balances".snapshot_date)',
            },
            position: SemiAdditivePosition.LAST,
            groupBy: [
                {
                    fieldId: 'accounts_account_id',
                    sql: '("accounts".account_id)',
                },
            ],
        });
        // The query joins the tables that the grain references.
        expect(metric.tablesReferences).toEqual(['balances', 'accounts']);
        // The plain aggregate stays as the fallback SQL.
        expect(metric.compiledSql).toBe('SUM("balances".balance)');
    });

    it('compiles level_of_detail and defaults the re-aggregation by type', () => {
        expect(
            compile({ ...sum, level_of_detail: { fixed: [] } })
                .compiledLevelOfDetail,
        ).toEqual({
            type: LevelOfDetailType.FIXED,
            dimensions: [],
            aggregate: 'sum',
        });
        expect(
            compile({
                type: MetricType.AVERAGE,
                sql: '${TABLE}.balance',
                level_of_detail: { include: 'accounts.region' },
            }).compiledLevelOfDetail,
        ).toEqual({
            type: LevelOfDetailType.INCLUDE,
            dimensions: [
                { fieldId: 'accounts_region', sql: '("accounts".region)' },
            ],
            aggregate: 'average',
        });
    });

    it.each<[string, DbtModelLightdashMetric, RegExp]>([
        [
            'unknown time dimension',
            { ...sum, semi_additive: { time_dimension: 'nope' } },
            /matches no dimension/,
        ],
        [
            'unknown level of detail dimension',
            { ...sum, level_of_detail: { exclude: ['nope'] } },
            /matches no dimension/,
        ],
        [
            'both properties',
            {
                ...sum,
                semi_additive: { time_dimension: 'snapshot_date' },
                level_of_detail: { fixed: [] },
            },
            /cannot set both/,
        ],
        [
            'unsupported metric type',
            {
                type: MetricType.SUM_DISTINCT,
                sql: '${TABLE}.balance',
                distinct_keys: 'account_id',
                level_of_detail: { fixed: [] },
            },
            /does not support "level_of_detail"/,
        ],
        [
            'empty include',
            { ...sum, level_of_detail: { include: [] } },
            /needs at least one dimension/,
        ],
        [
            'more than one level of detail kind',
            { ...sum, level_of_detail: { fixed: [], exclude: ['balance'] } },
            /exactly one of "fixed", "include", or "exclude"/,
        ],
    ])('rejects %s', (_name, metric, error) => {
        expect(() => compile(metric)).toThrow(error);
    });
});

describe('features that re-aggregate results', () => {
    const explore = buildExplore();

    it('does not serve a semi-additive metric from a pre-aggregate', () => {
        const match = preAggregateUtils.findMatch(
            metricQuery({
                dimensions: ['accounts_region'],
                metrics: ['balances_ending_balance'],
            }),
            {
                ...explore,
                preAggregates: [
                    {
                        name: 'by_region',
                        dimensions: ['region'],
                        metrics: ['balances.ending_balance'],
                    },
                ],
            },
        );
        expect(match).toMatchObject({
            hit: false,
            miss: {
                reason: PreAggregateMissReason.NON_ADDITIVE_METRIC,
                fieldId: 'balances_ending_balance',
            },
        });
    });

    it('rejects a number metric that aggregates a semi-additive metric again', () => {
        const nestedExplore = buildExplore(WarehouseTypes.DUCKDB, {
            ...TABLES,
            balances: {
                ...TABLES.balances,
                metrics: {
                    ...TABLES.balances.metrics,
                    nested: convertModelMetric({
                        modelName: 'balances',
                        name: 'nested',
                        metric: {
                            type: MetricType.NUMBER,
                            sql: 'SUM(${ending_balance})',
                        },
                        tableLabel: 'balances',
                    }),
                },
            },
        });
        expect(() =>
            composeSql(
                nestedExplore,
                metricQuery({
                    dimensions: ['accounts_region'],
                    metrics: ['balances_nested'],
                }),
            ),
        ).toThrow(/cannot be combined with nested aggregate metrics/);
    });

    it('does not total semi-additive or level of detail metrics by summing merged rows', () => {
        const { ending_balance: endingBalance, total_balance: totalBalance } =
            explore.tables.balances.metrics;
        expect(getMergeTotalAggregation(totalBalance)).toBe('sum');
        expect(getMergeTotalAggregation(endingBalance)).toBeNull();
        // The results table footer sums rows client-side for summable metrics.
        expect(isSummable(totalBalance)).toBe(true);
        expect(isSummable(endingBalance)).toBe(false);
        expect(
            getMergeTotalAggregation(
                explore.tables.transactions.metrics.region_spend,
            ),
        ).toBeNull();
    });
});
