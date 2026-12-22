import {
    BinType,
    CustomDimensionType,
    DimensionType,
    FieldType,
    MetricType,
    type CustomBinDimension,
    type Dimension,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import {
    createExplorerStore,
    explorerActions,
} from '../../../../features/explorer/store';
import { renderWithProviders } from '../../../../testing/testUtils';
import { CustomMetricSourceContext } from '../CustomMetricSourceContext';
import TreeSingleNodeActions from './Tree/TreeSingleNodeActions';
import {
    ITEM_HEIGHTS,
    TreeSection,
    type SectionHeaderItem,
} from './Virtualization/types';
import VirtualSectionHeader from './Virtualization/VirtualSectionHeader';

const permissionMocks = vi.hoisted(() => ({
    canManageCustomFields: vi.fn(() => true),
    cannotAuthorCustomSql: vi.fn(() => false),
}));

vi.mock('../../../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project-uuid',
}));
vi.mock('../../../../hooks/user/useCannotAuthorCustomSql', () => ({
    useCannotAuthorCustomSql: permissionMocks.cannotAuthorCustomSql,
}));
vi.mock('../../../../hooks/useFilters', () => ({
    useFilteredFields: () => ({ addFilter: vi.fn() }),
}));
vi.mock('../../../../hooks/toaster/useToaster', () => ({
    default: () => ({ showToastSuccess: vi.fn() }),
}));
vi.mock('../../../../providers/Tracking/useTracking', () => ({
    default: () => ({ track: vi.fn() }),
}));
vi.mock('../../../../providers/App/useApp', () => ({
    default: () => ({
        health: { data: undefined },
        user: {
            data: {
                userUuid: 'user-uuid',
                organizationUuid: 'organization-uuid',
                ability: { can: permissionMocks.canManageCustomFields },
            },
        },
    }),
}));

const makeBin = (binType: BinType): CustomBinDimension => {
    const base = {
        id: 'amount_range',
        name: 'Amount range',
        table: 'orders',
        type: CustomDimensionType.BIN as const,
        dimensionId: 'orders_amount',
    };
    switch (binType) {
        case BinType.FIXED_NUMBER:
            return { ...base, binType, binNumber: 5 };
        case BinType.FIXED_WIDTH:
            return { ...base, binType, binWidth: 10 };
        case BinType.CUSTOM_RANGE:
            return { ...base, binType, customRange: [] };
        case BinType.CUSTOM_GROUP:
            return { ...base, binType, customGroups: [] };
    }
};

const renderNodeActions = (
    item: CustomBinDimension | Dimension,
    customMetricSourceId?: string,
) => {
    const store = createExplorerStore();
    renderWithProviders(
        <Provider store={store}>
            <CustomMetricSourceContext.Provider value={customMetricSourceId}>
                <TreeSingleNodeActions
                    item={item}
                    isHovered
                    isSelected={false}
                    hasDescription={false}
                    isOpened
                    onMenuChange={vi.fn()}
                    onViewDescription={vi.fn()}
                />
            </CustomMetricSourceContext.Provider>
        </Provider>,
    );
    return store;
};

const renderVirtualSection = (item: CustomBinDimension) => {
    const store = createExplorerStore();
    store.dispatch(explorerActions.setCustomDimensions([item]));
    const sectionItem: SectionHeaderItem = {
        id: 'orders-custom-dimensions',
        type: 'section-header',
        estimatedHeight: ITEM_HEIGHTS.SECTION_HEADER,
        data: {
            tableName: 'orders',
            treeSection: TreeSection.CustomDimensions,
            label: 'Custom dimensions',
            color: 'blue.9',
        },
    };

    renderWithProviders(
        <Provider store={store}>
            <VirtualSectionHeader item={sectionItem} />
        </Provider>,
    );
    return store;
};

describe('custom bin write-back in Explorer trees', () => {
    beforeEach(() => {
        permissionMocks.canManageCustomFields.mockReturnValue(true);
        permissionMocks.cannotAuthorCustomSql.mockReturnValue(false);
    });
    it('opens write-back for supported bins from standard tree node actions', async () => {
        const user = userEvent.setup();
        const item = makeBin(BinType.FIXED_WIDTH);
        const store = renderNodeActions(item);

        await user.click(
            screen.getByRole('menuitem', { name: 'Write back to project' }),
        );

        expect(store.getState().explorer.modals.writeBack.items).toEqual([
            item,
        ]);
    });

    it('hides single-dimension write-back without custom field permission', () => {
        permissionMocks.cannotAuthorCustomSql.mockReturnValue(true);
        renderNodeActions(makeBin(BinType.FIXED_WIDTH));

        expect(
            screen.queryByRole('menuitem', { name: 'Write back to project' }),
        ).not.toBeInTheDocument();
    });

    it('shows why fixed-number bins are unavailable in standard tree node actions', async () => {
        const user = userEvent.setup();
        renderNodeActions(makeBin(BinType.FIXED_NUMBER));
        const action = screen.getByRole('menuitem', {
            name: 'Write back to project',
        });

        expect(action).toBeDisabled();
        await user.hover(action.parentElement!);
        expect(
            await screen.findByText(
                /Fixed-number bins cannot be written back because their boundaries depend on query results/,
            ),
        ).toBeVisible();
    });

    it('includes supported bins in virtualized section write-back', async () => {
        const user = userEvent.setup();
        const item = makeBin(BinType.CUSTOM_RANGE);
        const store = renderVirtualSection(item);

        await user.click(
            screen.getByTestId(
                'VirtualSectionHeader/WriteBackCustomDimensionsButton',
            ),
        );

        expect(store.getState().explorer.modals.writeBack.items).toEqual([
            item,
        ]);
    });

    it('hides virtualized write-back without custom field permission', () => {
        permissionMocks.canManageCustomFields.mockReturnValue(false);
        renderVirtualSection(makeBin(BinType.CUSTOM_RANGE));

        expect(
            screen.queryByTestId(
                'VirtualSectionHeader/WriteBackCustomDimensionsButton',
            ),
        ).not.toBeInTheDocument();
    });
});

describe('merge-source custom metrics', () => {
    it('keeps the source identity when opening the custom metric modal', async () => {
        const user = userEvent.setup();
        const amount: Dimension = {
            fieldType: FieldType.DIMENSION,
            type: DimensionType.NUMBER,
            name: 'amount',
            label: 'Amount',
            table: 'payments',
            tableLabel: 'Payments',
            sql: '${TABLE}.amount',
            hidden: false,
        };
        const store = renderNodeActions(amount, 'combined');

        await user.click(screen.getByRole('menuitem', { name: 'Sum' }));

        expect(store.getState().explorer.modals.additionalMetric).toMatchObject(
            {
                isOpen: true,
                isEditing: false,
                item: amount,
                type: MetricType.SUM,
                mergeSourceId: 'combined',
            },
        );
    });
});

describe('merge-source custom dimensions', () => {
    beforeEach(() => {
        permissionMocks.canManageCustomFields.mockReturnValue(true);
    });

    it('keeps the source identity when adding a SQL dimension from the section header', async () => {
        const user = userEvent.setup();
        const store = createExplorerStore();
        renderWithProviders(
            <Provider store={store}>
                <CustomMetricSourceContext.Provider value="combined">
                    <VirtualSectionHeader
                        item={{
                            id: 'payments-dimensions',
                            type: 'section-header',
                            estimatedHeight: ITEM_HEIGHTS.SECTION_HEADER,
                            data: {
                                tableName: 'payments',
                                treeSection: TreeSection.Dimensions,
                                label: 'Dimensions',
                                color: 'blue.9',
                            },
                        }}
                    />
                </CustomMetricSourceContext.Provider>
            </Provider>,
        );

        await user.click(
            screen.getByRole('button', { name: 'Add custom dimension' }),
        );

        expect(store.getState().explorer.modals.customDimension).toMatchObject({
            isOpen: true,
            table: 'payments',
            mergeSourceId: 'combined',
        });
    });

    it('keeps the source identity when binning a dimension', async () => {
        const user = userEvent.setup();
        const store = renderNodeActions(
            {
                fieldType: FieldType.DIMENSION,
                type: DimensionType.NUMBER,
                name: 'amount',
                label: 'Amount',
                table: 'payments',
                tableLabel: 'Payments',
                sql: '${TABLE}.amount',
                hidden: false,
            },
            'combined',
        );

        await user.click(
            screen.getByRole('menuitem', { name: 'Add custom dimensions' }),
        );

        expect(store.getState().explorer.modals.customDimension).toMatchObject({
            isOpen: true,
            mergeSourceId: 'combined',
        });
    });
});
