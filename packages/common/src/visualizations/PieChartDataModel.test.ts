import { DimensionType } from '../types/field';
import { PieChartDataModel } from './PieChartDataModel';
import { VizAggregationOptions, VizIndexType } from './types';

it('labels date slices without a time', async () => {
    const model = new PieChartDataModel({
        resultsRunner: {
            getColumnNames: () => ['day', 'orders'],
            getColumnTypes: () => ({}),
            getRows: () => [],
            getPivotQueryDimensions: () => [],
            getPivotQueryMetrics: () => [],
            getPivotQueryCustomMetrics: () => [],
            getPivotedVisualizationData: async () => ({
                queryUuid: undefined,
                fileUrl: undefined,
                results: [{ day: '2024-05-25T00:00:00.000Z', orders_sum: 3 }],
                indexColumn: { reference: 'day', type: VizIndexType.TIME },
                valuesColumns: [
                    {
                        referenceField: 'orders',
                        pivotColumnName: 'orders_sum',
                        aggregation: VizAggregationOptions.SUM,
                        pivotValues: [],
                    },
                ],
                columns: [{ reference: 'day', type: DimensionType.DATE }],
                columnCount: 2,
            }),
        },
    });
    await model.getPivotedChartData({ sortBy: [], filters: [] });

    expect(model.getSpec().series[0].data).toEqual([
        { name: '2024-05-25', groupId: 'day', value: 3 },
    ]);
});
