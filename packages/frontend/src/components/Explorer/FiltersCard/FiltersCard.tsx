import {
    countTotalFilterRules,
    FilterGroupOperator,
    FilterOperator,
    getFilterExpression,
    getItemId,
    getVisibleFields,
    isFilterExpression,
    isFilterableField,
    isTimeZone,
    overrideFilterGroupWithFilterRules,
    reduceRequiredDimensionFiltersToFilterRules,
    resetRequiredFilterRules,
    type FilterRule,
    type FilterExpression,
    type Filters,
} from '@lightdash/common';
import { ActionIcon, Box, Text, Tooltip } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type FC,
    type ReactNode,
} from 'react';
import {
    explorerActions,
    selectAdditionalMetrics,
    selectCustomDimensions,
    selectFilters,
    selectIsEditMode,
    selectHasSelectedFields,
    selectIsFiltersExpanded,
    selectMetricQuery,
    selectParameters,
    selectTableCalculations,
    selectTableName,
    useExplorerDispatch,
    useExplorerSelector,
} from '../../../features/explorer/store';
import { MergeFiltersCard } from '../../../features/mergeQuery/components/MergeFiltersCard';
import { useMergeSafe } from '../../../features/mergeQuery/context/useMerge';
import { useExplore } from '../../../hooks/useExplore';
import { useExplorerQuery } from '../../../hooks/useExplorerQuery';
import { useExploreWarehouseConnection } from '../../../hooks/useExploreWarehouseConnection';
import { useAddFilter } from '../../../hooks/useFilters';
import { useProjectUuid } from '../../../hooks/useProjectUuid';
import { ExplorerSection } from '../../../providers/Explorer/types';
import { derived } from '../../../utils/changeOrigin';
import CollapsableCard from '../../common/CollapsableCard/CollapsableCard';
import { COLLAPSABLE_CARD_ACTION_ICON_PROPS } from '../../common/CollapsableCard/constants';
import FiltersForm from '../../common/Filters';
import { getConditionalRuleLabelFromItem } from '../../common/Filters/FilterInputs/utils';
import FiltersProvider from '../../common/Filters/FiltersProvider';
import MantineIcon from '../../common/MantineIcon';
import { useFieldDrop } from '../fieldDrag';
import classes from './FiltersCard.module.css';
import { useFieldsWithSuggestions } from './useFieldsWithSuggestions';

const QueryAFiltersCard: FC = memo(() => {
    const projectUuid = useProjectUuid();

    const filterIsOpen = useExplorerSelector(selectIsFiltersExpanded);
    const hasSelectedFields = useExplorerSelector(selectHasSelectedFields);
    const [isAddingFilter, setIsAddingFilter] = useState(false);
    const additionalMetrics = useExplorerSelector(selectAdditionalMetrics);
    const customDimensions = useExplorerSelector(selectCustomDimensions);
    const tableCalculations = useExplorerSelector(selectTableCalculations);
    const filters = useExplorerSelector(selectFilters);
    const isEditMode = useExplorerSelector(selectIsEditMode);
    const parameterValues = useExplorerSelector(selectParameters);
    const dispatch = useExplorerDispatch();

    const tableName = useExplorerSelector(selectTableName);
    const metricQuery = useExplorerSelector(selectMetricQuery);
    const { data } = useExplore(tableName);
    const { startOfWeek, warehouseType } = useExploreWarehouseConnection(
        tableName,
        projectUuid,
    );

    // Cache visible fields to avoid repeated expensive flatMap operations
    const visibleFields = useMemo(
        () => (data ? getVisibleFields(data) : []),
        [data],
    );

    const [hasDefaultFiltersApplied, setHasDefaultFiltersApplied] =
        useState(false);

    // Lazy mount: Only mount FiltersForm after first open to avoid expensive initial render
    const [hasEverOpened, setHasEverOpened] = useState(false);
    useEffect(() => {
        if (filterIsOpen && !hasEverOpened) {
            setHasEverOpened(true);
        }
    }, [filterIsOpen, hasEverOpened]);

    const processedFilters = useMemo(() => {
        let unsavedQueryFilters = filters;

        // Step 1: Refresh the required filters property
        // (required filters can change when the table dbt metadata changes)
        if (unsavedQueryFilters.dimensions && data?.tables?.[data.baseTable]) {
            const requiredFilters =
                data.tables[data.baseTable].requiredFilters || [];
            const allRequiredFilters: FilterRule[] =
                reduceRequiredDimensionFiltersToFilterRules(
                    requiredFilters,
                    undefined,
                    data,
                );
            const allFilterRefs = allRequiredFilters.map(
                (filter) => filter.target.fieldId,
            );
            const updatedDimensionFilters = resetRequiredFilterRules(
                unsavedQueryFilters.dimensions,
                allFilterRefs,
            );
            unsavedQueryFilters = {
                ...unsavedQueryFilters,
                dimensions: updatedDimensionFilters,
            };
        }

        // Step 2: Update the dimension filters with the required filters
        // (add the required filters to the unsavedQueryFilters if they are not already there)
        if (data?.tables?.[data.baseTable]) {
            const requiredFilters = data.tables[
                data.baseTable
            ].requiredFilters?.filter((filter) => filter.required !== false);
            if (requiredFilters && requiredFilters.length > 0) {
                const reducedRules: FilterRule[] =
                    reduceRequiredDimensionFiltersToFilterRules(
                        requiredFilters,
                        unsavedQueryFilters.dimensions,
                        data,
                    );
                unsavedQueryFilters = {
                    ...unsavedQueryFilters,
                    dimensions: overrideFilterGroupWithFilterRules(
                        unsavedQueryFilters.dimensions,
                        reducedRules,
                        undefined,
                    ),
                };
            }
        }

        // Step 3: If no model is selected, reset the dimension filters
        if (tableName.length === 0) {
            if (hasDefaultFiltersApplied) setHasDefaultFiltersApplied(false);
            unsavedQueryFilters = {
                ...unsavedQueryFilters,
                dimensions: undefined,
            };
        }

        return unsavedQueryFilters;
    }, [filters, data, tableName, hasDefaultFiltersApplied]);

    // Get query rows from new hook
    const { queryResults } = useExplorerQuery();
    const rows = queryResults.rows;

    const setFilters = useCallback(
        (newFilters: Filters) => {
            dispatch(explorerActions.setFilters(newFilters));
        },
        [dispatch],
    );
    const toggleExpandedSection = useCallback(
        (section: ExplorerSection) => {
            dispatch(explorerActions.toggleExpandedSection(section));
        },
        [dispatch],
    );

    const totalActiveFilters: number = useMemo(
        () => countTotalFilterRules(processedFilters),
        [processedFilters],
    );

    useEffect(() => {
        if (hasDefaultFiltersApplied) return;
        const defaultFilters = data?.tables[
            data.baseTable
        ]?.requiredFilters?.filter((filter) => filter.required === false);

        if (
            data &&
            defaultFilters !== undefined &&
            defaultFilters.length === 0
        ) {
            // No default filters
            setHasDefaultFiltersApplied(true);
            return;
        }
        const isEmptyMetricQuery =
            metricQuery.metrics.length === 0 &&
            metricQuery.tableCalculations.length === 0 &&
            metricQuery.dimensions.length === 0;

        if (
            isEditMode &&
            isEmptyMetricQuery &&
            data &&
            defaultFilters &&
            defaultFilters.length > 0
        ) {
            const reducedRules: FilterRule[] =
                reduceRequiredDimensionFiltersToFilterRules(
                    defaultFilters,
                    undefined,
                    data,
                );
            setHasDefaultFiltersApplied(true);
            derived(() =>
                setFilters({
                    metrics: undefined,
                    tableCalculations: undefined,
                    dimensions: overrideFilterGroupWithFilterRules(
                        processedFilters.dimensions,
                        reducedRules,
                        undefined,
                    ),
                }),
            );
        }
    }, [
        hasDefaultFiltersApplied,
        data,
        tableName,
        metricQuery,
        isEditMode,
        processedFilters.dimensions,
        setFilters,
    ]);

    // Only compute expensive field suggestions when panel is open
    const fieldsWithSuggestions = useFieldsWithSuggestions({
        exploreData: data,
        rows: filterIsOpen ? rows : undefined,
        customDimensions,
        additionalMetrics,
        tableCalculations,
        includeHiddenFields: false,
    });

    const filterRuleLabels = useMemo(() => {
        const filterExpression = getFilterExpression(processedFilters);
        if (!filterExpression) return [];

        const renderRuleLabel = (filterRule: FilterRule): ReactNode => {
            const field = visibleFields.find(
                (f) => getItemId(f) === filterRule.target.fieldId,
            );
            if (field && isFilterableField(field)) {
                const labels = getConditionalRuleLabelFromItem(
                    filterRule,
                    field,
                );
                return (
                    <>
                        {labels.field} {labels.operator}
                        {filterRule.operator !== FilterOperator.NULL &&
                        filterRule.operator !== FilterOperator.NOT_NULL ? (
                            <>
                                {' '}
                                <Text span fw={600}>
                                    {labels.value}
                                </Text>
                            </>
                        ) : (
                            ''
                        )}
                    </>
                );
            }
            return (
                <>
                    Tried to reference field with unknown id:{' '}
                    {filterRule.target.fieldId}
                </>
            );
        };

        const renderRule = (
            filterRule: FilterRule,
            depth: number,
            key: string,
        ): ReactNode => (
            <Box key={key} pl={depth * 12}>
                {renderRuleLabel(filterRule)}
            </Box>
        );

        const renderExpression = (
            expression: FilterExpression,
            depth = 0,
            path = 'root',
            nested = false,
        ): ReactNode[] => {
            const lines: ReactNode[] = [];
            const showParentheses = nested && expression.items.length > 1;
            const showOperators =
                nested || expression.operator === FilterGroupOperator.or;
            const isLeafGroup = expression.items.every(
                (item) => !isFilterExpression(item),
            );

            if (showParentheses && isLeafGroup) {
                return [
                    <Box key={path} pl={depth * 12}>
                        {expression.items.map((item, index) => {
                            if (isFilterExpression(item)) return null;
                            return (
                                <span key={`${path}-${item.id}`}>
                                    {index > 0 ? (
                                        <>
                                            <Text span c="dimmed" fw={600}>
                                                {expression.operator.toUpperCase()}
                                            </Text>{' '}
                                        </>
                                    ) : null}
                                    {renderRuleLabel(item)}{' '}
                                </span>
                            );
                        })}
                    </Box>,
                ];
            }

            if (showParentheses) {
                lines.push(
                    <Box key={`${path}-start`} pl={depth * 12}>
                        (
                    </Box>,
                );
            }

            expression.items.forEach((item, index) => {
                const itemDepth = showParentheses ? depth + 1 : depth;
                if (index > 0 && showOperators) {
                    lines.push(
                        <Text
                            key={`${path}-${index}-operator`}
                            c="dimmed"
                            fw={600}
                            pl={itemDepth * 12}
                        >
                            {expression.operator.toUpperCase()}
                        </Text>,
                    );
                }

                if (isFilterExpression(item)) {
                    lines.push(
                        ...renderExpression(
                            item,
                            itemDepth,
                            `${path}-${index}`,
                            true,
                        ),
                    );
                } else {
                    lines.push(
                        renderRule(item, itemDepth, `${path}-${item.id}`),
                    );
                }
            });

            if (showParentheses) {
                lines.push(
                    <Box key={`${path}-end`} pl={depth * 12}>
                        )
                    </Box>,
                );
            }

            return lines;
        };

        return renderExpression(filterExpression);
    }, [processedFilters, visibleFields]);

    const addFilter = useAddFilter();
    // A field dropped on the card becomes a new, empty filter on it
    const fieldDrop = useFieldDrop(({ fieldId }) => {
        const field = fieldsWithSuggestions[fieldId];
        if (isEditMode && field && isFilterableField(field)) {
            addFilter(field, undefined);
        }
    });

    // Nothing to filter until there is a field or a filter to show
    const isInactive = totalActiveFilters === 0 && !hasSelectedFields;

    return (
        <CollapsableCard
            isOpen={filterIsOpen && !isInactive}
            title="Filters"
            dropProps={isEditMode ? fieldDrop.dropProps : undefined}
            isDropActive={fieldDrop.isOver}
            disabled={
                !tableName ||
                isInactive ||
                (totalActiveFilters === 0 && !isEditMode)
            }
            toggleTooltip={
                totalActiveFilters === 0 && !isEditMode
                    ? 'This chart has no filters'
                    : ''
            }
            onToggle={() => toggleExpandedSection(ExplorerSection.FILTERS)}
            rightHeaderElement={
                isEditMode &&
                !!tableName &&
                !isInactive &&
                // Open, the form has its own Add filter button
                !filterIsOpen && (
                    <Tooltip label="Add filter" position="bottom">
                        <ActionIcon
                            {...COLLAPSABLE_CARD_ACTION_ICON_PROPS}
                            aria-label="Add filter"
                            onClick={() => {
                                if (!filterIsOpen) {
                                    toggleExpandedSection(
                                        ExplorerSection.FILTERS,
                                    );
                                }
                                setIsAddingFilter(true);
                            }}
                        >
                            <MantineIcon icon={IconPlus} />
                        </ActionIcon>
                    </Tooltip>
                )
            }
            headerElement={
                <>
                    {totalActiveFilters > 0 && !filterIsOpen ? (
                        <Tooltip
                            arrowOffset={12}
                            label={
                                <div className={classes.tooltipLabel}>
                                    {filterRuleLabels}
                                </div>
                            }
                            position="bottom-start"
                        >
                            <Text fz="xs" c="dimmed">
                                {totalActiveFilters} active filter
                                {totalActiveFilters === 1 ? '' : 's'}
                            </Text>
                        </Tooltip>
                    ) : null}
                    {totalActiveFilters > 0 && filterIsOpen && !isEditMode ? (
                        <Text c="gray" fz="sm">
                            You must be in 'edit' or 'explore' mode to change
                            the filters
                        </Text>
                    ) : null}
                </>
            }
        >
            {hasEverOpened && (
                <FiltersProvider
                    projectUuid={projectUuid}
                    itemsMap={fieldsWithSuggestions}
                    startOfWeek={startOfWeek ?? undefined}
                    warehouseType={warehouseType}
                    popoverProps={{
                        withinPortal: true,
                    }}
                    baseTable={data?.baseTable}
                    apiSource={data?.apiSource ?? null}
                    parameterValues={parameterValues}
                    metricQueryTimezone={
                        metricQuery.timezone && isTimeZone(metricQuery.timezone)
                            ? metricQuery.timezone
                            : undefined
                    }
                >
                    <FiltersForm
                        isEditMode={isEditMode}
                        filters={processedFilters}
                        setFilters={setFilters}
                        addFilterOpened={isAddingFilter}
                        onAddFilterOpenedChange={setIsAddingFilter}
                    />
                </FiltersProvider>
            )}
        </CollapsableCard>
    );
});

/**
 * A merge shows both source filters together. The relationship is one query;
 * hiding half its filters behind the active sidebar tab makes it impossible
 * to read as a whole.
 */
const FiltersCard: FC = memo(() => {
    const merge = useMergeSafe();
    if (merge?.isMerging && merge.additionalSources[0]?.exploreName) {
        return <MergeFiltersCard />;
    }
    return <QueryAFiltersCard />;
});

export default FiltersCard;
