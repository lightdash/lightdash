import {
    BinType,
    CustomDimensionType,
    DimensionType,
    ExploreType,
    FieldType,
    getItemId,
    isAdditionalMetric,
    MetricType,
    type AdditionalMetric,
    type CustomBinDimension,
    type Dimension,
    type Metric,
} from '@lightdash/common';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import {
    createExplorerStore,
    explorerActions,
} from '../../../../features/explorer/store';
import { MergeSourceTree } from '../../../../features/mergeQuery/components/MergeSourceTree';
import {
    EMPTY_MERGE,
    PRIMARY_SOURCE_ID,
} from '../../../../features/mergeQuery/constants';
import {
    MergeContext,
    type MergeContextValue,
} from '../../../../features/mergeQuery/context/context';
import { renderWithProviders } from '../../../../testing/testUtils';
import { CustomMetricSourceContext } from '../CustomMetricSourceContext';
import SelectedFieldsSection from '../SelectedFieldsSection';
import TreeContext from './Tree/TreeContext';
import TreeSingleNode from './Tree/TreeSingleNode';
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

const useExploreMock = vi.hoisted(() =>
    vi.fn((_exploreName: string | undefined) => ({
        data: {
            name: 'orders',
            baseTable: 'orders',
            tables: {
                orders: {
                    name: 'orders',
                    label: 'Orders',
                    dimensions: {},
                    metrics: {},
                },
            },
        },
    })),
);

vi.mock('../../../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project-uuid',
}));
vi.mock('../../../../hooks/user/useCannotAuthorCustomSql', () => ({
    useCannotAuthorCustomSql: permissionMocks.cannotAuthorCustomSql,
}));
vi.mock('../../../../hooks/useFilters', () => ({
    useAddFilter: () => vi.fn(),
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

vi.mock('../../../../hooks/useExplore', () => ({
    useExplore: useExploreMock,
}));
vi.mock('../../../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: () => ({ data: undefined }),
}));

const ownerBin = makeBin(BinType.FIXED_WIDTH);
const firstBin = { ...ownerBin, name: 'First range' };
const ownerMetric: AdditionalMetric = {
    name: 'custom_total',
    label: 'Owner total',
    table: 'orders',
    sql: '${orders.amount}',
    baseDimensionName: 'amount',
    type: MetricType.SUM,
    uuid: 'owner-total',
};
const firstMetric = {
    ...ownerMetric,
    label: 'First total',
    uuid: 'first-total',
};
const merge = {
    ...EMPTY_MERGE,
    isMerging: true,
    refuseRestoredRun: vi.fn(),
    run: vi.fn(),
    getDownloadQueryUuid: vi.fn(),
    isRunning: false,
    runErrors: [],
    runError: null,
    unpivotedRunErrors: [],
    unpivotedRunError: null,
    parameterReferences: [],
    mergeResults: null,
    lastRunMergeQuery: null,
    additionalSources: [
        {
            id: 'combined',
            exploreName: 'orders',
            dimensions: [],
            metrics: [],
            filters: {},
            customDimensions: [ownerBin],
            additionalMetrics: [ownerMetric],
        },
    ],
    addSourceCustomDimension: vi.fn(),
    removeSourceCustomDimension: vi.fn(),
    addSourceAdditionalMetric: vi.fn(),
    removeSourceAdditionalMetric: vi.fn(),
    toggleSourceField: vi.fn(),
} satisfies MergeContextValue;

const renderNodeActions = (
    item: CustomBinDimension | Dimension | AdditionalMetric,
    customMetricSourceId?: string,
) => {
    const store = createExplorerStore();
    store.dispatch(explorerActions.setCustomDimensions([firstBin]));
    store.dispatch(explorerActions.addAdditionalMetric(firstMetric));
    renderWithProviders(
        <Provider store={store}>
            <MergeContext.Provider value={merge}>
                <CustomMetricSourceContext.Provider
                    value={customMetricSourceId}
                >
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
            </MergeContext.Provider>
        </Provider>,
    );
    return store;
};

const renderRow = (
    item: CustomBinDimension | Metric | AdditionalMetric,
    sourceId: string | undefined,
    source: MergeContextValue['additionalSources'][number],
    store: ReturnType<typeof createExplorerStore>,
) => {
    const key = getItemId(item);
    renderWithProviders(
        <Provider store={store}>
            <MergeContext.Provider
                value={{ ...merge, additionalSources: [source] }}
            >
                <CustomMetricSourceContext.Provider value={sourceId}>
                    <TreeContext.Provider
                        value={{
                            itemsMap: { [key]: item },
                            nodeMap: {},
                            isSearching: false,
                            searchResults: [],
                            onItemClick: vi.fn(),
                            tableName: 'orders',
                            treeSectionType: isAdditionalMetric(item)
                                ? TreeSection.CustomMetrics
                                : TreeSection.CustomDimensions,
                            expandedGroups: new Set(),
                            onToggleGroup: vi.fn(),
                        }}
                    >
                        <TreeSingleNode
                            node={{
                                key,
                                label:
                                    'label' in item
                                        ? (item.label ?? item.name)
                                        : item.name,
                                index: 0,
                            }}
                        />
                    </TreeContext.Provider>
                </CustomMetricSourceContext.Provider>
            </MergeContext.Provider>
        </Provider>,
    );
};

const renderVirtualSection = (
    item: CustomBinDimension | AdditionalMetric,
    sourceId?: string,
) => {
    const store = createExplorerStore();
    const isMetric = isAdditionalMetric(item);
    if (isMetric) {
        store.dispatch(explorerActions.addAdditionalMetric(item));
    } else {
        store.dispatch(explorerActions.setCustomDimensions([item]));
    }
    const sectionItem: SectionHeaderItem = {
        id: 'orders-custom-dimensions',
        type: 'section-header',
        estimatedHeight: ITEM_HEIGHTS.SECTION_HEADER,
        data: {
            tableName: 'orders',
            treeSection: isMetric
                ? TreeSection.CustomMetrics
                : TreeSection.CustomDimensions,
            label: isMetric ? 'Custom metrics' : 'Custom dimensions',
            color: 'blue.9',
        },
    };

    renderWithProviders(
        <Provider store={store}>
            <MergeContext.Provider value={merge}>
                <CustomMetricSourceContext.Provider value={sourceId}>
                    <VirtualSectionHeader item={sectionItem} />
                </CustomMetricSourceContext.Provider>
            </MergeContext.Provider>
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
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('lists and selects a deselected custom metric from its source', async () => {
        const height = vi
            .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
            .mockReturnValue(600);
        try {
            const store = createExplorerStore();
            store.dispatch(explorerActions.addAdditionalMetric(firstMetric));
            renderWithProviders(
                <Provider store={store}>
                    <MergeContext.Provider value={merge}>
                        <MergeSourceTree
                            sourceId="combined"
                            isChoosingExplore={false}
                            setIsChoosingExplore={vi.fn()}
                            selectedFields={[]}
                            hideSelectedFields
                        />
                    </MergeContext.Provider>
                </Provider>,
            );
            expect(screen.getByText('Custom metrics')).toBeInTheDocument();
            expect(
                screen.queryByText(firstMetric.label),
            ).not.toBeInTheDocument();
            await userEvent.click(screen.getByText('Owner total'));
            expect(merge.toggleSourceField).toHaveBeenCalledWith(
                'combined',
                getItemId(ownerMetric),
                false,
            );
        } finally {
            height.mockRestore();
        }
    });

    it('opens edit on the owning source even when the first source uses the same id', async () => {
        const store = renderNodeActions(ownerMetric, 'combined');
        await userEvent.click(
            screen.getByRole('menuitem', { name: 'Edit custom metric' }),
        );
        expect(store.getState().explorer.modals.additionalMetric).toMatchObject(
            {
                item: ownerMetric,
                isEditing: true,
                mergeSourceId: 'combined',
            },
        );
    });

    it('duplicates only on the owning source', async () => {
        const store = renderNodeActions(ownerMetric, 'combined');
        await userEvent.click(
            screen.getByRole('menuitem', { name: 'Duplicate custom metric' }),
        );
        expect(merge.addSourceAdditionalMetric).toHaveBeenCalledWith(
            'combined',
            expect.objectContaining({
                label: 'Copy Owner total',
                uuid: expect.any(String),
            }),
        );
        expect(
            store.getState().explorer.unsavedChartVersion.metricQuery
                .additionalMetrics,
        ).toEqual([firstMetric]);
    });

    it('deletes only from the owning source', async () => {
        const store = renderNodeActions(ownerMetric, 'combined');
        await userEvent.click(
            screen.getByRole('menuitem', { name: 'Delete custom metric' }),
        );
        expect(merge.removeSourceAdditionalMetric).toHaveBeenCalledWith(
            'combined',
            getItemId(ownerMetric),
        );
        expect(
            store.getState().explorer.unsavedChartVersion.metricQuery
                .additionalMetrics,
        ).toEqual([firstMetric]);
    });

    it('deletes from the first source without touching added sources', async () => {
        const store = renderNodeActions(firstMetric);
        await userEvent.click(
            screen.getByRole('menuitem', { name: 'Delete custom metric' }),
        );
        expect(
            store.getState().explorer.unsavedChartVersion.metricQuery
                .additionalMetrics,
        ).toEqual([]);
        expect(merge.removeSourceAdditionalMetric).not.toHaveBeenCalled();
    });

    it.each(['field tree', 'selected list'])(
        'routes inline delete on the %s to the owning source',
        async (location) => {
            const store = createExplorerStore();
            store.dispatch(explorerActions.addAdditionalMetric(firstMetric));
            const fieldId = getItemId(ownerMetric);
            const rowId =
                location === 'field tree'
                    ? 'tree-single-node-Owner total'
                    : `selected-field-${fieldId}`;
            if (location === 'field tree') {
                renderRow(
                    ownerMetric,
                    'combined',
                    merge.additionalSources[0],
                    store,
                );
            } else {
                const field = {
                    fieldId,
                    item: ownerMetric,
                    tableLabel: 'Orders',
                    isDimension: false,
                    basicActionsOnly: true,
                    mergeSourceId: 'combined',
                };
                renderWithProviders(
                    <Provider store={store}>
                        <MergeContext.Provider value={merge}>
                            <SelectedFieldsSection
                                fields={[field]}
                                onDeselect={vi.fn()}
                            />
                        </MergeContext.Provider>
                    </Provider>,
                );
            }

            const row = screen.getByTestId(rowId);
            fireEvent.mouseEnter(row);
            const deleteButton = within(row)
                .getAllByRole('button')
                .find((button) => button.querySelector('.tabler-icon-trash'));
            if (!deleteButton)
                throw new Error('Missing the inline delete button');
            await userEvent.click(deleteButton);

            expect(merge.removeSourceAdditionalMetric).toHaveBeenCalledWith(
                'combined',
                fieldId,
            );
            expect(
                store.getState().explorer.unsavedChartVersion.metricQuery
                    .additionalMetrics,
            ).toEqual([firstMetric]);
        },
    );

    it('writes back the owning row', async () => {
        const store = renderNodeActions(ownerMetric, 'combined');
        await userEvent.click(
            screen.getByRole('menuitem', { name: 'Write back to project' }),
        );
        expect(store.getState().explorer.modals.writeBack.items).toEqual([
            ownerMetric,
        ]);
    });

    it('refuses custom metric actions when both the first and added sources are live', async () => {
        const { data } = useExploreMock('orders');
        const liveExplore = { ...data, type: ExploreType.API_SOURCE };
        useExploreMock.mockReturnValue({ data: liveExplore });
        onTestFinished(() => {
            useExploreMock.mockReset();
        });
        const store = createExplorerStore();
        store.dispatch(explorerActions.setTableName('orders'));
        const source = { ...merge.additionalSources[0], exploreName: 'added' };
        renderRow(ownerMetric, 'combined', source, store);

        const row = screen.getByTestId('tree-single-node-Owner total');
        fireEvent.mouseEnter(row);
        expect(row.querySelector('.tabler-icon-trash')).toBeNull();
        await userEvent.click(
            screen.getByRole('button', { name: 'View options' }),
        );
        expect(
            screen.queryByRole('menuitem', { name: 'Edit custom metric' }),
        ).not.toBeInTheDocument();
    });

    it('offers only the owner metrics in section write-back', async () => {
        const store = renderVirtualSection(firstMetric, 'combined');
        await userEvent.click(
            screen.getByTestId(
                'VirtualSectionHeader/WriteBackCustomMetricsButton',
            ),
        );
        expect(store.getState().explorer.modals.writeBack.items).toEqual([
            ownerMetric,
        ]);
    });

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
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each([
        ownerBin,
        {
            id: ownerBin.id,
            name: 'Amount SQL',
            type: CustomDimensionType.SQL as const,
            table: 'orders',
            sql: '1',
            dimensionType: DimensionType.NUMBER,
        },
    ])(
        'lists and selects a deselected $type dimension on its own source',
        async (item) => {
            vi.spyOn(
                HTMLElement.prototype,
                'offsetHeight',
                'get',
            ).mockReturnValue(600);
            const store = createExplorerStore();
            store.dispatch(explorerActions.addCustomDimension(firstBin));
            const source = {
                ...merge.additionalSources[0],
                customDimensions: [item],
            };
            renderWithProviders(
                <Provider store={store}>
                    <MergeContext.Provider
                        value={{ ...merge, additionalSources: [source] }}
                    >
                        <MergeSourceTree
                            sourceId="combined"
                            isChoosingExplore={false}
                            setIsChoosingExplore={vi.fn()}
                            selectedFields={[]}
                            hideSelectedFields
                        />
                    </MergeContext.Provider>
                </Provider>,
            );
            expect(screen.getByText('Custom dimensions')).toBeInTheDocument();
            await userEvent.click(screen.getByText(item.name));
            expect(merge.toggleSourceField).toHaveBeenCalledWith(
                'combined',
                item.id,
                true,
            );
        },
    );

    const metric: Metric = {
        fieldType: FieldType.METRIC,
        type: MetricType.COUNT,
        name: 'count',
        label: 'Order count',
        table: 'orders',
        tableLabel: 'Orders',
        sql: '${TABLE}.id',
        hidden: false,
    };

    it.each([
        { sourceId: 'combined', kind: 'dimension', selected: true },
        { sourceId: 'combined', kind: 'dimension', selected: false },
        { sourceId: 'combined', kind: 'metric', selected: true },
        { sourceId: 'combined', kind: 'metric', selected: false },
        { sourceId: undefined, kind: 'dimension', selected: true },
        { sourceId: undefined, kind: 'dimension', selected: false },
        { sourceId: undefined, kind: 'metric', selected: true },
        { sourceId: undefined, kind: 'metric', selected: false },
    ])(
        'styles a $kind row from its own query (source $sourceId, selected $selected)',
        ({ sourceId, kind, selected }) => {
            const item = kind === 'metric' ? metric : ownerBin;
            const key = getItemId(item);
            const selection = {
                dimensions: kind === 'dimension' ? [key] : [],
                metrics: kind === 'metric' ? [key] : [],
            };
            // The other query always holds the opposite selection.
            const isOwnerFirst = sourceId === undefined;
            const store = createExplorerStore();
            if (selected === isOwnerFirst) {
                store.dispatch(
                    explorerActions.setDimensions(selection.dimensions),
                );
                store.dispatch(explorerActions.setMetrics(selection.metrics));
            }
            const source = {
                ...merge.additionalSources[0],
                exploreName: 'payments',
                ...(selected === isOwnerFirst ? {} : selection),
            };
            renderRow(item, sourceId, source, store);
            const name = kind === 'metric' ? metric.label : ownerBin.name;
            expect(
                screen.getByText(name).closest('[data-selected]') !== null,
            ).toBe(selected);
            expect(useExploreMock).toHaveBeenCalledWith(
                sourceId
                    ? 'payments'
                    : store.getState().explorer.unsavedChartVersion.tableName,
            );
            if (sourceId) {
                expect(useExploreMock).not.toHaveBeenCalledWith(
                    store.getState().explorer.unsavedChartVersion.tableName,
                );
            }
        },
    );

    it.each([
        { first: 'warehouse', added: 'warehouse', hasActions: true },
        { first: 'warehouse', added: 'live', hasActions: true },
        { first: 'live', added: 'warehouse', hasActions: true },
        { first: 'live', added: 'live', hasActions: false },
    ])(
        'shows custom field actions on an added $added source beside a $first query: $hasActions',
        async ({ first, added, hasActions }) => {
            const explore = useExploreMock('orders').data;
            onTestFinished(() => {
                useExploreMock.mockReset();
            });
            useExploreMock.mockImplementation((name) => ({
                data: {
                    ...explore,
                    ...((name === 'added' ? added : first) === 'live' && {
                        type: ExploreType.API_SOURCE,
                        apiSource: {},
                    }),
                },
            }));
            const source = {
                ...merge.additionalSources[0],
                exploreName: 'added',
            };
            renderRow(ownerBin, 'combined', source, createExplorerStore());
            fireEvent.mouseEnter(
                screen.getByTestId(`tree-single-node-${ownerBin.name}`),
            );
            await userEvent.click(
                screen.getByRole('button', { name: 'View options' }),
            );
            const remove = screen.queryByRole('menuitem', {
                name: 'Delete custom dimension',
            });
            expect(remove !== null).toBe(hasActions);
        },
    );

    it('deletes from the first source and clears its join mappings', async () => {
        const store = renderNodeActions(firstBin);
        await userEvent.click(
            screen.getByRole('menuitem', { name: 'Delete custom dimension' }),
        );
        expect(
            store.getState().explorer.unsavedChartVersion.metricQuery
                .customDimensions,
        ).toEqual([]);
        expect(
            merge.removeSourceCustomDimension,
        ).toHaveBeenCalledExactlyOnceWith(PRIMARY_SOURCE_ID, firstBin.id);
    });

    it('writes back only the owner section', async () => {
        const store = renderVirtualSection(firstBin, 'combined');
        await userEvent.click(
            screen.getByTestId(
                'VirtualSectionHeader/WriteBackCustomDimensionsButton',
            ),
        );
        expect(store.getState().explorer.modals.writeBack.items).toEqual([
            ownerBin,
        ]);
    });

    it('opens edit on the owning source', async () => {
        const store = renderNodeActions(ownerBin, 'combined');
        await userEvent.click(
            screen.getByRole('menuitem', { name: 'Edit custom dimension' }),
        );
        expect(store.getState().explorer.modals.customDimension).toMatchObject({
            item: ownerBin,
            isEditing: true,
            mergeSourceId: 'combined',
        });
    });

    it('duplicates on the owning source', async () => {
        const store = renderNodeActions(ownerBin, 'combined');
        await userEvent.click(
            screen.getByRole('menuitem', {
                name: 'Duplicate custom dimension',
            }),
        );
        expect(merge.addSourceCustomDimension).toHaveBeenCalledWith(
            'combined',
            {
                ...ownerBin,
                name: 'Copy Amount range',
                id: expect.stringMatching(/^amount_range_8id9_[a-f0-9]{16}$/),
            },
        );
        expect(
            store.getState().explorer.unsavedChartVersion.metricQuery
                .customDimensions,
        ).toEqual([firstBin]);
    });

    it('deletes only from the owning source', async () => {
        const store = renderNodeActions(ownerBin, 'combined');
        await userEvent.click(
            screen.getByRole('menuitem', { name: 'Delete custom dimension' }),
        );
        expect(merge.removeSourceCustomDimension).toHaveBeenCalledWith(
            'combined',
            ownerBin.id,
        );
        expect(
            store.getState().explorer.unsavedChartVersion.metricQuery
                .customDimensions,
        ).toEqual([firstBin]);
    });

    it('writes back the owning row', async () => {
        const store = renderNodeActions(ownerBin, 'combined');
        await userEvent.click(
            screen.getByRole('menuitem', { name: 'Write back to project' }),
        );
        expect(store.getState().explorer.modals.writeBack.items).toEqual([
            ownerBin,
        ]);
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
