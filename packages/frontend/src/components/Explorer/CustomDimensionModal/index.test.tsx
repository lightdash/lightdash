import {
    BinType,
    type CustomDimension,
    CustomDimensionType,
    DimensionType,
    FieldType,
    type Dimension,
} from '@lightdash/common';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomDimensionModal } from '.';
import {
    createExplorerStore,
    explorerActions,
} from '../../../features/explorer/store';
import { EMPTY_MERGE } from '../../../features/mergeQuery/constants';
import {
    MergeContext,
    type MergeContextValue,
    type MergeEditorSource,
} from '../../../features/mergeQuery/context/context';
import { renderWithProviders } from '../../../testing/testUtils';

const mocks = vi.hoisted(() => ({
    completerExplore: vi.fn(),
    warehouseExplore: vi.fn(),
}));

vi.mock('../../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project-uuid',
}));
vi.mock('../../../hooks/user/useCannotAuthorCustomSql', () => ({
    useCannotAuthorCustomSql: () => false,
}));
vi.mock('../../../hooks/useExplore', () => ({
    useExplore: () => ({ data: undefined }),
}));
vi.mock('../../../hooks/useExploreWarehouseConnection', () => ({
    useExploreWarehouseConnection: (exploreName: string | undefined) => {
        mocks.warehouseExplore(exploreName);
        return { warehouseType: undefined };
    },
    useMixedWarehouseConnectionsEnabled: () => false,
}));
vi.mock('../../../hooks/useExplorerAceEditorCompleter', () => ({
    useCustomDimensionsAceEditorCompleter: (
        exploreName: string | undefined,
    ) => {
        mocks.completerExplore(exploreName);
        return { setAceEditor: vi.fn() };
    },
}));
vi.mock('../../../ee/features/ambientAi/hooks/useAmbientAiEnabled', () => ({
    useAmbientAiEnabled: () => false,
}));
vi.mock('../../../features/tableCalculation/components/SqlForm', () => ({
    SqlEditor: ({
        value,
        onChange,
    }: {
        value: string;
        onChange: (value: string) => void;
    }) => (
        <textarea
            aria-label="SQL"
            value={value}
            onChange={(event) => onChange(event.target.value)}
        />
    ),
}));

const sqlDimension: CustomDimension = {
    id: 'taken',
    name: 'Taken',
    table: 'airports',
    type: CustomDimensionType.SQL,
    sql: '1',
    dimensionType: DimensionType.STRING,
};

const airports: MergeEditorSource = {
    id: 'b',
    exploreName: 'airports',
    dimensions: [],
    metrics: [],
    filters: {},
    customDimensions: [sqlDimension],
};

const volume: Dimension = {
    fieldType: FieldType.DIMENSION,
    type: DimensionType.NUMBER,
    name: 'volume',
    label: 'Volume',
    table: 'airports',
    tableLabel: 'Airports',
    sql: '${TABLE}.volume',
    hidden: false,
};

const updateSourceCustomDimension = vi.fn();
const firstDimension = {
    ...sqlDimension,
    table: 'orders',
    name: 'First',
};
const addSourceCustomDimension = vi.fn();

const renderModal = (
    payload: Parameters<typeof explorerActions.toggleCustomDimensionModal>[0],
    source = airports,
    first: CustomDimension[] = [],
) => {
    const store = createExplorerStore();
    store.dispatch(explorerActions.setCustomDimensions(first));
    store.dispatch(explorerActions.setTableName('orders'));
    store.dispatch(explorerActions.toggleCustomDimensionModal(payload));
    renderWithProviders(
        <Provider store={store}>
            <MergeContext.Provider
                value={
                    {
                        ...EMPTY_MERGE,
                        additionalSources: [source],
                        updateSourceCustomDimension,
                        addSourceCustomDimension,
                    } as unknown as MergeContextValue
                }
            >
                <CustomDimensionModal />
            </MergeContext.Provider>
        </Provider>,
    );
    return store;
};

const submit = async (label: string) => {
    fireEvent.change(screen.getByTestId('CustomSqlDimensionModal/LabelInput'), {
        target: { value: label },
    });
    fireEvent.change(screen.getByLabelText('SQL'), {
        target: { value: "'repro'" },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
};

describe('CustomDimensionModal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it.each([
        { item: sqlDimension, dimensions: [] },
        {
            item: {
                id: 'taken',
                name: 'Volume range',
                table: 'airports',
                type: CustomDimensionType.BIN as const,
                dimensionId: 'airports_volume',
                binType: BinType.FIXED_WIDTH as const,
                binWidth: 10,
            },
            dimensions: ['taken'],
        },
    ])(
        'edits $item.type on its source without reselecting it',
        async ({ item, dimensions }) => {
            const source = {
                ...airports,
                customDimensions: [item],
                dimensions,
            };
            const store = renderModal(
                { isEditing: true, item, mergeSourceId: 'b' },
                source,
                [firstDimension],
            );
            fireEvent.change(screen.getByRole('textbox', { name: /label/i }), {
                target: { value: 'Renamed' },
            });
            await userEvent.click(
                screen.getByRole('button', { name: 'Save changes' }),
            );
            expect(updateSourceCustomDimension).toHaveBeenCalledWith('b', {
                ...item,
                name: 'Renamed',
            });
            expect(addSourceCustomDimension).not.toHaveBeenCalled();
            expect(
                store.getState().explorer.unsavedChartVersion.metricQuery
                    .customDimensions,
            ).toEqual([firstDimension]);
        },
    );

    it('edits the first source in place without selecting its dimension', async () => {
        const store = renderModal(
            { isEditing: true, item: firstDimension },
            airports,
            [firstDimension],
        );
        fireEvent.change(
            screen.getByTestId('CustomSqlDimensionModal/LabelInput'),
            { target: { value: 'Renamed' } },
        );
        await userEvent.click(
            screen.getByRole('button', { name: 'Save changes' }),
        );
        expect(
            store.getState().explorer.unsavedChartVersion.metricQuery,
        ).toMatchObject({
            dimensions: [],
            customDimensions: [{ ...firstDimension, name: 'Renamed' }],
        });
        expect(updateSourceCustomDimension).not.toHaveBeenCalled();
    });

    it('reads and saves a SQL dimension on the merge source that opened it', async () => {
        const store = renderModal({
            isEditing: false,
            table: 'airports',
            mergeSourceId: 'b',
        });
        expect(mocks.completerExplore).toHaveBeenLastCalledWith('airports');
        expect(mocks.warehouseExplore).toHaveBeenLastCalledWith('airports');

        await submit('Repro dim');

        expect(addSourceCustomDimension).toHaveBeenCalledWith(
            'b',
            expect.objectContaining({ id: 'repro_dim', table: 'airports' }),
        );
        const { explorer } = store.getState();
        expect(
            explorer.unsavedChartVersion.metricQuery.customDimensions ?? [],
        ).toEqual([]);
        expect(explorer.modals.customDimension).toEqual({ isOpen: false });
    });

    it('checks for duplicate labels on the merge source', async () => {
        renderModal({
            isEditing: false,
            table: 'airports',
            mergeSourceId: 'b',
        });
        await submit('Taken');

        expect(addSourceCustomDimension).not.toHaveBeenCalled();
        expect(screen.getByText(/already exists/)).toBeInTheDocument();
    });

    it('saves a bin on the merge source that opened it', async () => {
        const store = renderModal({
            isEditing: false,
            item: volume,
            mergeSourceId: 'b',
        });
        await userEvent.type(
            screen.getByRole('textbox', { name: /label/i }),
            'Volume range',
        );
        await userEvent.click(screen.getByRole('button', { name: 'Create' }));

        expect(addSourceCustomDimension).toHaveBeenCalledWith(
            'b',
            expect.objectContaining({
                table: 'airports',
                dimensionId: 'airports_volume',
            }),
        );
        expect(
            store.getState().explorer.unsavedChartVersion.metricQuery
                .customDimensions ?? [],
        ).toEqual([]);
    });

    it('keeps the first source flow on the explorer query', async () => {
        const store = renderModal({ isEditing: false, table: 'orders' });
        expect(mocks.completerExplore).toHaveBeenLastCalledWith('orders');

        await submit('Taken');

        expect(addSourceCustomDimension).not.toHaveBeenCalled();
        expect(
            store.getState().explorer.unsavedChartVersion.metricQuery,
        ).toMatchObject({
            dimensions: ['taken'],
            customDimensions: [expect.objectContaining({ id: 'taken' })],
        });
    });
});
