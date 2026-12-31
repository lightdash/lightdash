import {
    getItemId,
    isCustomDimension,
    isDimension,
    type AdditionalMetric,
    type CustomDimension,
    type CompiledTable,
    type Dimension,
    type Explore,
    type Metric,
} from '@lightdash/common';
import { ActionIcon, HoverCard, Loader, TextInput } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconSearch, IconX } from '@tabler/icons-react';
import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useState,
    useTransition,
    type FC,
} from 'react';
import {
    selectActiveFields,
    selectAdditionalMetrics,
    selectCustomDimensions,
    selectDimensions,
    selectMissingCustomDimensions,
    selectMissingCustomMetrics,
    selectMissingFieldIds,
    useExplorerSelector,
} from '../../../features/explorer/store';
import { useModalHostedDashboardMetricIds } from '../../../providers/Explorer/useIsModalHosted';
import MantineIcon from '../../common/MantineIcon';
import { CustomMetricSourceContext } from './CustomMetricSourceContext';
import {
    FieldFilterTargetContext,
    type FieldFilterTarget,
} from './FieldFilterTargetContext';
import SelectedFieldsSection, {
    type SelectedField,
} from './SelectedFieldsSection';
import { type NodeItem } from './TableTree/Tree/types';
import { getSearchResults } from './TableTree/Tree/utils';
import {
    buildCombinedFieldTree,
    searchCombinedFieldTree,
} from './TableTree/Virtualization/combinedTree';
import {
    flattenTreeForVirtualization,
    getNodeMapsForVirtualization,
} from './TableTree/Virtualization/flattenTree';
import VirtualizedTreeList from './TableTree/Virtualization/VirtualizedTreeList';

/**
 * Which fields read as selected, and which extra fields the query defines.
 *
 * Supplied when the tree edits a query other than the explorer's own — a
 * merge's second query. Without it the tree reads the explorer's state, which
 * is the only query most of the app has.
 */
export type ExploreTreeSelection = {
    activeFields: Set<string>;
    selectedDimensions: string[];
    customDimensions: CustomDimension[];
    additionalMetrics: AdditionalMetric[];
};

type ExploreTreeProps = {
    explore: Explore;
    onSelectedFieldChange: (fieldId: string, isDimension: boolean) => void;
    selection?: ExploreTreeSelection;
    selectedFieldsOverride?: SelectedField[];
    hideSelectedFields?: boolean;
    /** Merge source that owns custom fields created from this tree. */
    customMetricSourceId?: string;
    /** Merge source that the tree's filter actions add filters to. */
    filterTarget?: FieldFilterTarget;
};

type Records = Record<string, AdditionalMetric | Dimension | Metric>;

// Stable empties, so a tree editing another query does not rebuild every render.
const EMPTY_METRICS: AdditionalMetric[] = [];
const EMPTY_DIMENSIONS: CustomDimension[] = [];
const EMPTY_IDS: string[] = [];

const ExploreTreeComponent: FC<ExploreTreeProps> = ({
    explore,
    onSelectedFieldChange,
    selection,
    selectedFieldsOverride,
    hideSelectedFields = false,
    customMetricSourceId,
    filterTarget,
}) => {
    const explorerAdditionalMetrics = useExplorerSelector(
        selectAdditionalMetrics,
    );
    const explorerCustomDimensions = useExplorerSelector(
        selectCustomDimensions,
    );

    const explorerMissingCustomMetrics = useExplorerSelector((state) =>
        selectMissingCustomMetrics(state, explore),
    );
    const explorerMissingCustomDimensions = useExplorerSelector((state) =>
        selectMissingCustomDimensions(state, explore),
    );
    const explorerMissingFieldIds = useExplorerSelector((state) =>
        selectMissingFieldIds(state, explore),
    );
    const explorerActiveFields = useExplorerSelector(selectActiveFields);
    const explorerSelectedDimensions = useExplorerSelector(selectDimensions);

    const additionalMetrics = selection
        ? selection.additionalMetrics
        : explorerAdditionalMetrics;
    const customDimensions = selection
        ? selection.customDimensions
        : explorerCustomDimensions;
    const missingCustomMetrics = selection
        ? EMPTY_METRICS
        : explorerMissingCustomMetrics;
    // Registry metrics are badged and frozen only in the dashboard host.
    const hostDashboardMetricIds = useModalHostedDashboardMetricIds();
    const dashboardMetricIds = selection ? undefined : hostDashboardMetricIds;
    const missingCustomDimensions = selection
        ? EMPTY_DIMENSIONS
        : explorerMissingCustomDimensions;
    const missingFieldIds = selection ? EMPTY_IDS : explorerMissingFieldIds;
    const activeFields = selection?.activeFields ?? explorerActiveFields;
    const selectedDimensions =
        selection?.selectedDimensions ?? explorerSelectedDimensions;

    const [search, setSearch] = useState<string>('');
    const [isPending, startTransition] = useTransition();
    const [searchResultsMap, setSearchResultsMap] = useState<
        Record<string, string[]>
    >({});
    const [debouncedSearch] = useDebouncedValue(search, 300);
    const isSearching = useMemo(() => {
        const trimmedSearch = debouncedSearch.trim();
        return !!trimmedSearch && trimmedSearch !== '';
    }, [debouncedSearch]);

    const combinedTree = useMemo(
        () =>
            explore.combineJoinedFields
                ? buildCombinedFieldTree(
                      explore,
                      additionalMetrics,
                      customDimensions,
                      missingCustomMetrics,
                      missingCustomDimensions,
                  )
                : null,
        [
            explore,
            additionalMetrics,
            customDimensions,
            missingCustomMetrics,
            missingCustomDimensions,
        ],
    );

    // Pre-compute node maps for all sections to avoid expensive recomputation during rendering
    const sectionNodeMaps = useMemo(() => {
        return (
            combinedTree?.nodeMaps ??
            getNodeMapsForVirtualization(
                explore,
                additionalMetrics,
                customDimensions,
            )
        );
    }, [explore, additionalMetrics, customDimensions, combinedTree]);

    const handleSearchChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            setSearch(e.target.value);
        },
        [],
    );

    const handleClearSearch = useCallback(() => {
        setSearch('');
    }, []);

    const searchResults = useCallback(
        (table: CompiledTable) => {
            const allValues = Object.values({
                ...table.dimensions,
                ...table.metrics,
            });
            const allFields = [
                ...allValues,
                ...additionalMetrics.filter(
                    (metric) => metric.table === table.name,
                ),
            ].reduce<Records>((acc, item) => {
                return { ...acc, [getItemId(item)]: item };
            }, {});

            // Searched apart: a custom dimension can share its id with a field
            const tableCustomDimensions = Object.fromEntries(
                customDimensions
                    .filter((dim) => dim.table === table.name)
                    .map((dim) => [getItemId(dim), dim]),
            );

            return [
                ...getSearchResults(allFields, debouncedSearch),
                ...getSearchResults(tableCustomDimensions, debouncedSearch),
            ];
        },
        [additionalMetrics, customDimensions, debouncedSearch],
    );

    useEffect(() => {
        startTransition(() => {
            if (!isSearching) return;
            if (combinedTree) {
                setSearchResultsMap({
                    [combinedTree.name]: searchCombinedFieldTree(
                        combinedTree,
                        debouncedSearch,
                    ),
                });
                return;
            }
            setSearchResultsMap(
                Object.values(explore.tables).reduce<Record<string, string[]>>(
                    (acc, table) => {
                        return { ...acc, [table.name]: searchResults(table) };
                    },
                    {},
                ),
            );
        });
    }, [explore, isSearching, searchResults, combinedTree, debouncedSearch]);

    const tableTrees = useMemo(() => {
        return Object.values(explore.tables)
            .sort((tableA, tableB) => {
                if (tableA.name === explore.baseTable) return -1;
                if (tableB.name === explore.baseTable) return 1;
                // Sorting explores by label
                return tableA.label.localeCompare(tableB.label);
            })
            .filter(
                (table) =>
                    !(
                        isSearching &&
                        searchResultsMap[table.name]?.length === 0
                    ) && !table.hidden,
            );
    }, [explore, isSearching, searchResultsMap]);

    // Manage table expansion state
    const [expandedTables, setExpandedTables] = useState<Set<string>>(() => {
        // Initialize with first table expanded
        const firstTable = tableTrees[0];
        return firstTable ? new Set([firstTable.name]) : new Set();
    });

    // Manage group expansion state
    const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
        new Set(),
    );

    const toggleTable = useCallback((tableName: string) => {
        setExpandedTables((prev) => {
            const next = new Set(prev);
            if (next.has(tableName)) {
                next.delete(tableName);
            } else {
                next.add(tableName);
            }
            return next;
        });
    }, []);

    const toggleGroup = useCallback((groupKey: string) => {
        setExpandedGroups((prev) => {
            const next = new Set(prev);
            if (next.has(groupKey)) {
                next.delete(groupKey);
            } else {
                next.add(groupKey);
            }
            return next;
        });
    }, []);

    // Resolve active field ids to their items for the pinned "Selected" section
    const selectedFields = useMemo<SelectedField[]>(() => {
        if (activeFields.size === 0) return [];

        const itemsById = new Map<string, NodeItem>();
        Object.values(explore.tables).forEach((table) => {
            Object.values(table.dimensions).forEach((dimension) =>
                itemsById.set(getItemId(dimension), dimension),
            );
            Object.values(table.metrics).forEach((metric) =>
                itemsById.set(getItemId(metric), metric),
            );
        });
        additionalMetrics.forEach((metric) =>
            itemsById.set(getItemId(metric), metric),
        );
        (customDimensions ?? []).forEach((dimension) =>
            itemsById.set(getItemId(dimension), dimension),
        );

        return [...activeFields].flatMap((fieldId) => {
            const item = itemsById.get(fieldId);
            // Table calculations and missing fields aren't in the tree
            if (!item) return [];
            return [
                {
                    fieldId,
                    item,
                    tableLabel: explore.tables[item.table]?.label ?? null,
                    isDimension: isDimension(item) || isCustomDimension(item),
                },
            ];
        });
    }, [activeFields, explore, additionalMetrics, customDimensions]);

    const virtualizedTreeData = useMemo(() => {
        return flattenTreeForVirtualization({
            combinedTree,
            tables: tableTrees,
            showMultipleTables: true,
            expandedTables,
            expandedGroups,
            searchQuery: debouncedSearch,
            searchResultsMap,
            isSearching,
            additionalMetrics,
            customDimensions: customDimensions ?? [],
            missingCustomMetrics,
            missingCustomDimensions,
            dashboardMetricIds,
            missingFieldIds,
            selectedDimensions,
            activeFields,
            sectionNodeMaps,
        });
    }, [
        combinedTree,
        activeFields,
        additionalMetrics,
        customDimensions,
        debouncedSearch,
        expandedGroups,
        expandedTables,
        isSearching,
        missingCustomDimensions,
        missingCustomMetrics,
        dashboardMetricIds,
        missingFieldIds,
        searchResultsMap,
        sectionNodeMaps,
        selectedDimensions,
        tableTrees,
    ]);

    return (
        <CustomMetricSourceContext.Provider value={customMetricSourceId}>
            <FieldFilterTargetContext.Provider value={filterTarget ?? null}>
                <TextInput
                    size="xs"
                    leftSectionWidth={34}
                    leftSection={<MantineIcon icon={IconSearch} />}
                    rightSectionPointerEvents={isPending ? 'none' : 'all'}
                    rightSection={
                        isPending ? (
                            <Loader
                                size="xs"
                                data-testid="ExploreTree/SearchInput-Loader"
                            />
                        ) : search ? (
                            <ActionIcon
                                aria-label="Clear search"
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={handleClearSearch}
                            >
                                <MantineIcon icon={IconX} />
                            </ActionIcon>
                        ) : null
                    }
                    placeholder="Search metrics + dimensions"
                    value={search}
                    onChange={handleSearchChange}
                    data-testid="ExploreTree/SearchInput"
                    // Typed anchor for scope walkthroughs and developer lessons:
                    // the field tree is virtualised, so a field far down it is
                    // reached by searching for it.
                    data-tour-anchor="explore-field-search"
                    data-tour-hint="Search for the field"
                    data-tour-input="true"
                    data-tour-suggest="Total revenue"
                />

                {/* Once one field's details show, the next field's show at once */}
                <HoverCard.Group openDelay={300}>
                    {!hideSelectedFields && (
                        <SelectedFieldsSection
                            fields={selectedFieldsOverride ?? selectedFields}
                            combinedSourceLabels={combinedTree?.sourceLabels}
                            onDeselect={onSelectedFieldChange}
                        />
                    )}

                    <VirtualizedTreeList
                        data={virtualizedTreeData}
                        baseTableName={explore.baseTable}
                        onToggleTable={toggleTable}
                        onToggleGroup={toggleGroup}
                        onSelectedFieldChange={onSelectedFieldChange}
                    />
                </HoverCard.Group>
            </FieldFilterTargetContext.Provider>
        </CustomMetricSourceContext.Provider>
    );
};

const ExploreTree = memo(ExploreTreeComponent);

ExploreTree.displayName = 'ExploreTree';

export default ExploreTree;
