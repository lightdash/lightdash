import { describe, expect, it } from 'vitest';
import { mockMetricQuery } from '../pivot/derivePivotConfigFromChart.mock';
import { FilterOperator, type Filters } from '../types/filter';
import { MergeJoinType } from '../types/mergeQuery';
import { ChartType } from '../types/savedCharts';
import { getNativeChartImageQueryMode } from './nativeChartImage';

const chart: Parameters<typeof getNativeChartImageQueryMode>[0] = {
    chartConfig: { type: ChartType.PIE },
    metricQuery: mockMetricQuery,
};
const filters: Filters = {
    dimensions: {
        id: 'group',
        and: [
            {
                id: 'rule',
                target: { fieldId: 'status' },
                operator: FilterOperator.EQUALS,
                values: ['complete'],
            },
        ],
    },
};

describe('getNativeChartImageQueryMode', () => {
    it('uses the saved query for charts with their own filters, parameters and pivots', () => {
        expect(
            getNativeChartImageQueryMode(
                {
                    ...chart,
                    metricQuery: { ...mockMetricQuery, filters },
                    parameters: { currency: 'USD' },
                    pivotConfig: { columns: ['status'] },
                },
                undefined,
                undefined,
            ),
        ).toBe('saved');
    });

    it('uses the Explore query for an explicit empty filter on an unfiltered chart', () => {
        expect(getNativeChartImageQueryMode(chart, {}, undefined)).toBe(
            'explore',
        );
    });

    it('requires no saved rules, parameter values or pivot columns for the empty-filter path', () => {
        for (const otherChart of [
            { ...chart, metricQuery: { ...mockMetricQuery, filters } },
            { ...chart, parameters: { currency: 'USD' } },
            { ...chart, pivotConfig: { columns: ['status'] } },
        ])
            expect(
                getNativeChartImageQueryMode(otherChart, {}, undefined),
            ).toBeNull();
    });

    it('declines actual overrides and explicit scheduler parameters', () => {
        expect(
            getNativeChartImageQueryMode(chart, filters, undefined),
        ).toBeNull();
        expect(getNativeChartImageQueryMode(chart, {}, {})).toBeNull();
        expect(
            getNativeChartImageQueryMode(chart, undefined, { currency: 'EUR' }),
        ).toBeNull();
    });

    it('declines merged charts and unsupported visualizations in both modes', () => {
        for (const override of [undefined, {}]) {
            expect(
                getNativeChartImageQueryMode(
                    {
                        ...chart,
                        merge: {
                            queries: {},
                            keys: {},
                            join: MergeJoinType.FULL,
                            limit: 10,
                        },
                    },
                    override,
                    undefined,
                ),
            ).toBeNull();
            expect(
                getNativeChartImageQueryMode(
                    { ...chart, chartConfig: { type: ChartType.TABLE } },
                    override,
                    undefined,
                ),
            ).toBeNull();
        }
    });
});
