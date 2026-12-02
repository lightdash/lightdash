import {
    convertModelMetric,
    MetricType,
    WarehouseTypes,
    type AdditionalMetric,
} from '@lightdash/common';
import { buildExplore, composeSql, metricQuery, TABLES } from './fixture';

// A custom metric in the request shadows a model metric with the same id and
// is pulled in through a number metric's reference. Compiled SQL fields on
// the request object must never reach the generated SQL.
describe('custom metrics cannot smuggle compiled SQL', () => {
    const explore = buildExplore(WarehouseTypes.DUCKDB, {
        ...TABLES,
        balances: {
            ...TABLES.balances,
            metrics: {
                ...TABLES.balances.metrics,
                ratio: convertModelMetric({
                    modelName: 'balances',
                    name: 'ratio',
                    tableLabel: 'balances',
                    metric: {
                        type: MetricType.NUMBER,
                        sql: '${total_balance} / 2',
                    },
                }),
            },
        },
    });

    const forged = (extra: Record<string, unknown>): AdditionalMetric =>
        ({
            table: 'balances',
            name: 'total_balance',
            type: MetricType.SUM,
            sql: '${TABLE}.balance',
            generationType: 'periodOverPeriod',
            baseMetricId: 'x',
            timeDimensionId: 'y',
            granularity: 'DAY',
            periodOffset: 1,
            ...extra,
        }) as AdditionalMetric;

    it.each<[string, Record<string, unknown>]>([
        [
            'a forged semi-additive metric',
            {
                compiledValueSql: '(SELECT /*EVIL*/ secret FROM other.secrets)',
                compiledSemiAdditive: {
                    timeDimension: { fieldId: 'a', sql: '/*EVIL*/ 1' },
                    position: 'last',
                    groupBy: [{ fieldId: 'b', sql: '/*EVIL*/ 2' }],
                },
            },
        ],
        [
            'a forged level of detail metric',
            {
                compiledValueSql: '(SELECT /*EVIL*/ secret FROM other.secrets)',
                compiledLevelOfDetail: {
                    type: 'fixed',
                    dimensions: [{ fieldId: 'a', sql: '/*EVIL*/ 1' }],
                    aggregate: 'sum',
                },
            },
        ],
        [
            'a forged distinct metric',
            {
                type: MetricType.SUM_DISTINCT,
                distinctKeys: ['balance_id'],
                compiledValueSql: '(SELECT /*EVIL*/ secret FROM other.secrets)',
                compiledDistinctKeys: ['/*EVIL*/ 1'],
            },
        ],
        [
            'model-only YAML keys',
            {
                semi_additive: { time_dimension: 'snapshot_date' },
                level_of_detail: { fixed: [] },
            },
        ],
    ])('ignores %s', (_name, extra) => {
        const sql = composeSql(
            explore,
            metricQuery({
                dimensions: ['accounts_region'],
                metrics: ['balances_ratio'],
                additionalMetrics: [forged(extra)],
            }),
        );
        expect(sql).not.toContain('EVIL');
        expect(sql).not.toMatch(/\b(sa|lod)_balances_total_balance\b/);
    });
});
