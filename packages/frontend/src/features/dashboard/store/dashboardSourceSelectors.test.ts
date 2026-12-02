import {
    CustomDimensionType,
    DimensionType,
    type CustomSqlDimension,
    type DashboardAvailableFilters,
} from '@lightdash/common';
import { omit } from 'es-toolkit/compat';
import { describe, expect, it } from 'vitest';
import {
    getFilterableFieldsByTileUuid,
    getTileCustomDimensions,
} from './dashboardSourceSelectors';

const customDimension: CustomSqlDimension = {
    id: 'region_group',
    name: 'Region group',
    table: 'orders',
    type: CustomDimensionType.SQL,
    sql: '${orders.region}',
    dimensionType: DimensionType.STRING,
};

const availableFilters: DashboardAvailableFilters = {
    savedQueryFilters: {},
    allFilterableFields: [],
    allFilterableMetrics: [],
    savedQueryMetricFilters: {},
    hiddenFilterableFieldIds: [],
    allFilterableCustomDimensions: [customDimension],
    savedQueryCustomDimensionFilters: { 'tile-a': [0] },
};

describe('chart custom dimensions in the dashboard filter fields', () => {
    it('lists a custom dimension only on the tiles whose chart defines it', () => {
        const fieldsByTile = getFilterableFieldsByTileUuid(
            undefined,
            'embed-token',
            [
                { tileUuid: 'tile-a', savedChartUuid: 'chart-a' },
                { tileUuid: 'tile-b', savedChartUuid: 'chart-b' },
            ],
            availableFilters,
        );
        expect(fieldsByTile).toEqual({ 'tile-a': [customDimension] });
        expect(getTileCustomDimensions(fieldsByTile)).toEqual([
            customDimension,
        ]);
    });

    it('reads a response without custom dimensions as before', () => {
        const olderResponse = omit(availableFilters, [
            'allFilterableCustomDimensions',
            'savedQueryCustomDimensionFilters',
        ]);
        expect(
            getFilterableFieldsByTileUuid(
                undefined,
                'embed-token',
                [{ tileUuid: 'tile-a', savedChartUuid: 'chart-a' }],
                olderResponse,
            ),
        ).toEqual({});
    });
});
