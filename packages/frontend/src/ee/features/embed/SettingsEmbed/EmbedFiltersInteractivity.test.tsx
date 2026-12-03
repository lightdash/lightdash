import {
    CustomDimensionType,
    DimensionType,
    FilterInteractivityValues,
    FilterOperator,
    type CustomSqlDimension,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../../testing/testUtils';
import EmbedFiltersInteractivity from './EmbedFiltersInteractivity';

const customDimension: CustomSqlDimension = {
    id: 'region_group',
    name: 'Region group',
    table: 'orders',
    type: CustomDimensionType.SQL,
    sql: '${orders.region}',
    dimensionType: DimensionType.STRING,
};

vi.mock('../../../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project-uuid',
}));

vi.mock('../../../../hooks/dashboard/useDashboard', () => ({
    useDashboardQuery: () => ({
        data: {
            tiles: [],
            filters: {
                dimensions: [
                    {
                        id: 'filter-1',
                        label: undefined,
                        target: {
                            fieldId: 'region_group',
                            tableName: 'orders',
                        },
                        operator: FilterOperator.EQUALS,
                        values: ['EMEA'],
                    },
                ],
                metrics: [],
                tableCalculations: [],
            },
        },
    }),
    useDashboardsAvailableFilters: () => ({
        data: {
            allFilterableFields: [],
            allFilterableCustomDimensions: [customDimension],
        },
    }),
}));

describe('EmbedFiltersInteractivity', () => {
    it('lists a saved filter on a chart custom dimension as allowable', () => {
        renderWithProviders(
            <EmbedFiltersInteractivity
                dashboardUuid="dashboard-uuid"
                interactivityOptions={{
                    enabled: FilterInteractivityValues.some,
                    allowedFilters: [],
                }}
                onInteractivityOptionsChange={() => {}}
            />,
        );
        expect(
            screen.getByRole('checkbox', { name: /Region group/ }),
        ).toBeInTheDocument();
    });
});
