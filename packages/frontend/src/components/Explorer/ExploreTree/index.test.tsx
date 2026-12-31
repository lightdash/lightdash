import {
    CustomDimensionType,
    DimensionType,
    FieldType,
    getItemId,
    MetricType,
    type AdditionalMetric,
    type CustomSqlDimension,
    type Dimension,
    type Explore,
} from '@lightdash/common';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps } from 'react';
import { Provider } from 'react-redux';
import ExploreTree from '.';
import {
    createExplorerStore,
    explorerActions,
} from '../../../features/explorer/store';
import { renderWithProviders } from '../../../testing/testUtils';
import type VirtualizedTreeList from './TableTree/Virtualization/VirtualizedTreeList';

const state = vi.hoisted(() => ({
    data: undefined as
        | ComponentProps<typeof VirtualizedTreeList>['data']
        | undefined,
}));

vi.mock('./TableTree/Virtualization/VirtualizedTreeList', () => ({
    default: ({ data }: ComponentProps<typeof VirtualizedTreeList>) => {
        state.data = data;
        return null;
    },
}));

const customDimension: CustomSqlDimension = {
    id: 'cd_1',
    name: 'Month number',
    table: 'customers',
    type: CustomDimensionType.SQL,
    sql: "'12'",
    dimensionType: DimensionType.STRING,
};
const customMetric: AdditionalMetric = {
    name: 'city_count',
    label: 'Local city count',
    table: 'customers',
    sql: '${customers.city}',
    type: MetricType.COUNT,
};

const makeTable = (name: string) => {
    const dimension: Dimension = {
        fieldType: FieldType.DIMENSION,
        type: DimensionType.STRING,
        name: 'city',
        label: 'City',
        table: name,
        tableLabel: name,
        sql: '${TABLE}.city',
        hidden: false,
    };
    return {
        name,
        label: name,
        dimensions: { city: dimension },
        metrics: {},
        lineageGraph: {},
    };
};

const explore = {
    name: 'customers',
    label: 'customers',
    baseTable: 'customers',
    joinedTables: [],
    tables: { customers: makeTable('customers'), orders: makeTable('orders') },
} as unknown as Explore;

const getVisible = () => ({
    tables: state.data?.items.flatMap((item) =>
        item.type === 'table-header' ? [item.data.table.name] : [],
    ),
    fields: state.data?.items.flatMap((item) =>
        item.type === 'tree-node' ? [item.data.node.key] : [],
    ),
});

describe('ExploreTree search', () => {
    it.each(['merge source', 'explorer query'] as const)(
        'finds a custom metric on its own table only (%s)',
        async (owner) => {
            const store = createExplorerStore();
            if (owner === 'explorer query') {
                store.dispatch(
                    explorerActions.addAdditionalMetric(customMetric),
                );
                store.dispatch(
                    explorerActions.toggleMetric(getItemId(customMetric)),
                );
            }
            renderWithProviders(
                <Provider store={store}>
                    <ExploreTree
                        explore={explore}
                        onSelectedFieldChange={vi.fn()}
                        selection={
                            owner === 'merge source'
                                ? {
                                      activeFields: new Set(),
                                      selectedDimensions: [],
                                      customDimensions: [],
                                      additionalMetrics: [customMetric],
                                  }
                                : undefined
                        }
                    />
                </Provider>,
            );

            await userEvent.type(
                screen.getByTestId('ExploreTree/SearchInput'),
                'Local city count',
            );

            await waitFor(() =>
                expect(getVisible()).toEqual({
                    tables: ['customers'],
                    fields: ['customers_city_count'],
                }),
            );
        },
    );

    it.each(['merge source', 'explorer query'] as const)(
        'finds a custom dimension by name on its own table only (%s)',
        async (owner) => {
            const store = createExplorerStore();
            if (owner === 'explorer query')
                store.dispatch(
                    explorerActions.setCustomDimensions([customDimension]),
                );
            renderWithProviders(
                <Provider store={store}>
                    <ExploreTree
                        explore={explore}
                        onSelectedFieldChange={vi.fn()}
                        selection={
                            owner === 'merge source'
                                ? {
                                      activeFields: new Set(),
                                      selectedDimensions: [],
                                      customDimensions: [customDimension],
                                      additionalMetrics: [],
                                  }
                                : undefined
                        }
                    />
                </Provider>,
            );

            await userEvent.type(
                screen.getByTestId('ExploreTree/SearchInput'),
                'Month number',
            );

            await waitFor(() =>
                expect(getVisible()).toEqual({
                    tables: ['customers'],
                    fields: ['cd_1'],
                }),
            );
        },
    );

    it('still finds a field that shares its id with a custom dimension', async () => {
        renderWithProviders(
            <Provider store={createExplorerStore()}>
                <ExploreTree
                    explore={explore}
                    onSelectedFieldChange={vi.fn()}
                    selection={{
                        activeFields: new Set(),
                        selectedDimensions: [],
                        customDimensions: [
                            { ...customDimension, id: 'customers_city' },
                        ],
                        additionalMetrics: [],
                    }}
                />
            </Provider>,
        );

        await userEvent.type(
            screen.getByTestId('ExploreTree/SearchInput'),
            'City',
        );

        // Joined tables only expand once the search has run
        await waitFor(() =>
            expect(getVisible().fields).toContain('orders_city'),
        );
        expect(getVisible().fields).toContain('customers_city');
    });
});
