import {
    DndContext,
    DragOverlay,
    type DragEndEvent,
    type DragMoveEvent,
    type DragStartEvent,
} from '@dnd-kit/core';
import {
    isPivotRowValue,
    isTableColumnVisible,
} from '@lightdash/visualization/editor';
import { Box, Checkbox, Group, Stack, Switch, Tooltip } from '@mantine/core';
import { useCallback, useMemo, useState, type FC } from 'react';
import { createPortal } from 'react-dom';
import {
    NOT_ON_LIVE_SOURCES,
    useIsRefusedOnLiveSource,
} from '../../../features/externalConnections/liveSources/apiSourceExplore';
import {
    selectTableColumnProperties,
    selectTableEditor,
    selectTableIsPivotTableEnabled,
    selectTableMetricsAsRows,
    selectTableRowFieldIds,
    selectTableSelectedItemIds,
    selectTableShowSubtotals,
    selectTableShowTableNames,
    useVisualizationSelector,
} from '../../../features/visualization/store';
import {
    useTableCanUseSubtotals,
    useTableEditorActions,
} from '../../../hooks/tableVisualization/useTableConfig';
import useToaster from '../../../hooks/toaster/useToaster';
import { usePortalTarget } from '../../../providers/PortalTarget/usePortalTarget';
import {
    lockToAxis,
    useSortableSensors,
} from '../../common/Sortable/sortableUtils';
import { ExplorerHint } from '../../Explorer/onboarding';
import {
    useVisualizationInputs,
    useVisualizationInputSelector,
    useVisualizationServices,
} from '../../LightdashVisualization/useVisualizationContext';
import { Config } from '../common/Config';
import { GrabIcon } from '../common/GrabIcon';
import { RowLimitControls } from '../common/RowLimitControls';
import ColumnConfiguration from './ColumnConfiguration';
import ColumnWidthBadge from './ColumnWidthBadge';
import { MAX_PIVOTS } from './constants';
import DroppableItemsList, { type PivotDropHint } from './DroppableItemsList';
import {
    canDropInPivotList,
    DroppableIds,
    findPivotList,
    getPivotDrop,
    pivotCollisionDetection,
    type PivotDrop,
} from './pivotDnd';

const usePivotLayout = () => {
    const { pivotDimensions, columnOrder } = useVisualizationInputs();
    const rowFieldIds = useVisualizationInputSelector(selectTableRowFieldIds);
    const selectedItemIds = useVisualizationInputSelector(
        selectTableSelectedItemIds,
    );
    return useMemo(() => {
        const columnFields = pivotDimensions ?? [];
        const metricsFields = (selectedItemIds ?? [])
            .filter((id) => ![...columnFields, ...rowFieldIds].includes(id))
            .sort((a, b) => columnOrder.indexOf(a) - columnOrder.indexOf(b));
        return {
            columns: columnFields,
            rows: rowFieldIds,
            metrics: metricsFields,
        };
    }, [pivotDimensions, rowFieldIds, selectedItemIds, columnOrder]);
};

const PivotLayout: FC = () => {
    const { setPivotDimensions, setPivotRows } = useVisualizationServices();
    const { resultsData } = useVisualizationInputs();
    const isPivotRefused = useIsRefusedOnLiveSource(
        resultsData?.metricQuery?.exploreName,
        'pivots',
    );
    const isPivotTableEnabled = useVisualizationInputSelector(
        selectTableIsPivotTableEnabled,
    );
    const metricsAsRows = useVisualizationInputSelector(
        selectTableMetricsAsRows,
    );
    const { setMetricsAsRows } = useTableEditorActions();
    const { columns, rows, metrics } = usePivotLayout();
    const [activeId, setActiveId] = useState<string | null>(null);
    const [dropHint, setDropHint] = useState<PivotDropHint | null>(null);
    const sensors = useSortableSensors();
    const portalTarget = usePortalTarget();
    const { showToastError } = useToaster();

    const { dimensions } = resultsData?.metricQuery || {
        dimensions: [] as string[],
    };

    const lists = useMemo(
        () => ({
            [DroppableIds.COLUMNS]: columns,
            [DroppableIds.ROWS]: rows,
            [DroppableIds.METRICS]: metrics,
        }),
        [columns, rows, metrics],
    );

    const onDrop = useCallback(
        ({ source, destination }: PivotDrop) => {
            const sourceItems =
                source.droppableId === DroppableIds.COLUMNS
                    ? columns
                    : source.droppableId === DroppableIds.ROWS
                      ? rows
                      : metrics;
            const fieldId = sourceItems[source.index];
            const field = resultsData?.fields?.[fieldId];
            const isValueField = isPivotRowValue(field);

            if (source.droppableId !== destination.droppableId) {
                if (
                    destination.droppableId === DroppableIds.COLUMNS &&
                    source.droppableId === DroppableIds.ROWS &&
                    dimensions.includes(fieldId)
                ) {
                    if (isPivotRefused) {
                        showToastError({
                            title: `Pivots: ${NOT_ON_LIVE_SOURCES.toLowerCase()}`,
                        });
                        return;
                    }
                    if (columns.length >= MAX_PIVOTS) {
                        showToastError({
                            title: 'Maximum number of pivots reached',
                        });
                        return;
                    }
                    // Add pivot
                    setPivotDimensions([
                        ...columns.slice(0, destination.index),
                        fieldId,
                        ...columns.slice(destination.index),
                    ]);
                    setPivotRows(rows.filter((key) => key !== fieldId));
                } else if (
                    destination.droppableId === DroppableIds.ROWS &&
                    source.droppableId === DroppableIds.COLUMNS
                ) {
                    const newPivotDimensions = columns.filter(
                        (key) => key !== fieldId,
                    );

                    if (metricsAsRows && newPivotDimensions.length === 0) {
                        setMetricsAsRows(false);
                    }
                    setPivotDimensions(newPivotDimensions);
                    const newRowFields = [
                        ...rows.slice(0, destination.index),
                        fieldId,
                        ...rows.slice(destination.index),
                    ];
                    setPivotRows(
                        newPivotDimensions.length > 0
                            ? newRowFields
                            : newRowFields.filter((rowFieldId) =>
                                  dimensions.includes(rowFieldId),
                              ),
                    );
                } else if (
                    destination.droppableId === DroppableIds.ROWS &&
                    source.droppableId === DroppableIds.METRICS &&
                    isValueField
                ) {
                    setPivotRows([
                        ...rows.slice(0, destination.index),
                        fieldId,
                        ...rows.slice(destination.index),
                    ]);
                } else if (
                    destination.droppableId === DroppableIds.METRICS &&
                    source.droppableId === DroppableIds.ROWS &&
                    isValueField
                ) {
                    setPivotRows(rows.filter((key) => key !== fieldId));
                }
            } else if (destination.droppableId === DroppableIds.COLUMNS) {
                // Reorder pivot
                const fieldId = columns[source.index];
                const columnsWithoutReorderField = columns.filter(
                    (key) => key !== fieldId,
                );
                setPivotDimensions([
                    ...columnsWithoutReorderField.slice(0, destination.index),
                    fieldId,
                    ...columnsWithoutReorderField.slice(destination.index),
                ]);
            } else if (destination.droppableId === DroppableIds.ROWS) {
                const rowsWithoutReorderField = rows.filter(
                    (key) => key !== fieldId,
                );
                setPivotRows([
                    ...rowsWithoutReorderField.slice(0, destination.index),
                    fieldId,
                    ...rowsWithoutReorderField.slice(destination.index),
                ]);
            }
        },
        [
            columns,
            rows,
            metrics,
            setPivotRows,
            metricsAsRows,
            setMetricsAsRows,
            setPivotDimensions,
            showToastError,
            dimensions,
            resultsData?.fields,
            isPivotRefused,
        ],
    );

    const isBelowOver = ({ active, over }: DragMoveEvent | DragEndEvent) => {
        const translated = active.rect.current.translated;
        return (
            !!over &&
            translated !== null &&
            translated.top + translated.height / 2 >
                over.rect.top + over.rect.height / 2
        );
    };

    // Which lists the dragged field may land in, so the others can step back
    const activeSource =
        activeId !== null ? findPivotList(lists, activeId) : null;
    const activeField =
        activeId !== null ? resultsData?.fields?.[activeId] : undefined;
    const canDropIn = (destination: DroppableIds) =>
        activeId === null ||
        activeSource === null ||
        canDropInPivotList(activeSource, destination, {
            isDimension: dimensions.includes(activeId),
            isValueField: isPivotRowValue(activeField),
        });

    // Within a list the items shift to show the spot; across lists a line does
    const onDragMove = (event: DragMoveEvent) => {
        const { over } = event;
        const overList = over ? findPivotList(lists, over.id) : null;
        const next: PivotDropHint | null =
            over &&
            overList !== null &&
            overList !== activeSource &&
            over.id !== overList &&
            canDropIn(overList)
                ? {
                      itemId: String(over.id),
                      position: isBelowOver(event) ? 'after' : 'before',
                  }
                : null;
        setDropHint((current) =>
            current?.itemId === next?.itemId &&
            current?.position === next?.position
                ? current
                : next,
        );
    };

    const endDrag = () => {
        setActiveId(null);
        setDropHint(null);
    };

    const onDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;
        endDrag();
        if (!over) return;
        const drop = getPivotDrop(
            lists,
            active.id,
            over.id,
            isBelowOver(event),
        );
        if (drop) onDrop(drop);
    };

    const getMetricsColumnConfigurationProps = () => ({
        syncFreezeWith: metricsAsRows ? metrics : undefined,
        hideFreezeToggle: !!isPivotTableEnabled && !metricsAsRows,
    });

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={pivotCollisionDetection}
            modifiers={[lockToAxis.vertical]}
            onDragStart={({ active }: DragStartEvent) =>
                setActiveId(String(active.id))
            }
            onDragMove={onDragMove}
            onDragEnd={onDragEnd}
            onDragCancel={endDrag}
        >
            <ExplorerHint
                name="pivot-lists"
                target={`[data-pivot-list="${DroppableIds.COLUMNS}"]`}
                title="Drag to pivot"
                body="Move a dimension into Columns to pivot the table. Metrics can move into Rows."
                position="left"
            />
            <Config>
                <Config.Section>
                    <Config.Heading>Columns</Config.Heading>
                    <DroppableItemsList
                        droppableId={DroppableIds.COLUMNS}
                        canDrop={canDropIn(DroppableIds.COLUMNS)}
                        dropHint={dropHint}
                        itemIds={columns}
                        disableReorder={false}
                        placeholder={
                            'Drag dimensions into this area to pivot your table'
                        }
                    />

                    <Config.Heading>Rows</Config.Heading>
                    <DroppableItemsList
                        droppableId={DroppableIds.ROWS}
                        canDrop={canDropIn(DroppableIds.ROWS)}
                        dropHint={dropHint}
                        itemIds={rows}
                        disableReorder={false}
                        placeholder={
                            'Drag dimensions, metrics, or table calculations into this area'
                        }
                    />

                    <Config.Heading>Metrics</Config.Heading>
                    <DroppableItemsList
                        droppableId={DroppableIds.METRICS}
                        canDrop={canDropIn(DroppableIds.METRICS)}
                        dropHint={dropHint}
                        itemIds={metrics}
                        placeholder={
                            'Drag metrics or table calculations into this area'
                        }
                        draggableItemIds={
                            isPivotTableEnabled
                                ? metrics.filter((itemId) => {
                                      const item =
                                          resultsData?.fields?.[itemId];
                                      return isPivotRowValue(item);
                                  })
                                : []
                        }
                        disableReorder={true}
                        getColumnConfigurationProps={
                            getMetricsColumnConfigurationProps
                        }
                    />
                </Config.Section>
            </Config>
            {createPortal(
                <DragOverlay dropAnimation={null}>
                    {activeId !== null ? (
                        <Group wrap="nowrap" gap="xs">
                            <GrabIcon />
                            <ColumnConfiguration
                                fieldId={activeId}
                                {...(findPivotList(lists, activeId) ===
                                DroppableIds.METRICS
                                    ? getMetricsColumnConfigurationProps()
                                    : {})}
                            />
                        </Group>
                    ) : null}
                </DragOverlay>,
                portalTarget,
            )}
        </DndContext>
    );
};

const GeneralSettings: FC = () => {
    const { resultsData } = useVisualizationInputs();
    const isPivotTableEnabled = useVisualizationInputSelector(
        selectTableIsPivotTableEnabled,
    );
    const metricsAsRows = useVisualizationInputSelector(
        selectTableMetricsAsRows,
    );
    const columnProperties = useVisualizationInputSelector(
        selectTableColumnProperties,
    );
    const showTableNames = useVisualizationInputSelector(
        selectTableShowTableNames,
    );
    const showSubtotals = useVisualizationInputSelector(
        selectTableShowSubtotals,
    );
    const hideRowNumbers = useVisualizationSelector(
        (state) => selectTableEditor(state).hideRowNumbers,
    );
    const showColumnCalculation = useVisualizationSelector(
        (state) => selectTableEditor(state).showColumnCalculation,
    );
    const showRowCalculation = useVisualizationSelector(
        (state) => selectTableEditor(state).showRowCalculation,
    );
    const showResultsTotal = useVisualizationSelector(
        (state) => selectTableEditor(state).showResultsTotal,
    );
    const showSubtotalsExpanded = useVisualizationSelector(
        (state) => selectTableEditor(state).showSubtotalsExpanded,
    );
    const showRowGrouping = useVisualizationSelector(
        (state) => selectTableEditor(state).showRowGrouping,
    );
    const rowLimit = useVisualizationSelector(
        (state) => selectTableEditor(state).rowLimit,
    );
    const metricLabelColumnWidth = useVisualizationSelector(
        (state) => selectTableEditor(state).metricLabelColumnWidth,
    );
    const canUseSubtotals = useTableCanUseSubtotals();
    const {
        toggle,
        toggleShowTableNames,
        setMetricsAsRows,
        setMetricLabelColumnWidth,
        setRowLimit,
    } = useTableEditorActions();
    const { metrics } = usePivotLayout();

    const canUseMetricsAsRows =
        !!isPivotTableEnabled &&
        metrics.some(
            (fieldId) =>
                isTableColumnVisible(columnProperties, fieldId) &&
                isPivotRowValue(resultsData?.fields?.[fieldId]),
        );

    return (
        <Stack>
            <PivotLayout />

            <Config.Section>
                <Config.Section>
                    <Config.Heading>Metric layout</Config.Heading>
                    <Tooltip
                        disabled={canUseMetricsAsRows}
                        label={
                            isPivotTableEnabled
                                ? 'Move a metric or table calculation back to Metrics to use this layout'
                                : 'To use metrics as rows, you need to move a dimension to "Columns"'
                        }
                        w={300}
                        position="top-start"
                    >
                        <Group justify="space-between" wrap="nowrap">
                            <Switch
                                size="xs"
                                disabled={!canUseMetricsAsRows}
                                label="Show metrics as rows"
                                labelPosition="right"
                                checked={metricsAsRows}
                                onChange={() =>
                                    setMetricsAsRows(!metricsAsRows)
                                }
                            />
                            {metricsAsRows &&
                            metricLabelColumnWidth !== undefined ? (
                                <ColumnWidthBadge
                                    width={metricLabelColumnWidth}
                                    resetLabel="Reset the width of the metric names column to auto"
                                    onReset={() =>
                                        setMetricLabelColumnWidth(undefined)
                                    }
                                />
                            ) : null}
                        </Group>
                    </Tooltip>
                </Config.Section>
            </Config.Section>

            <Config.Section>
                <Config.Heading>Display</Config.Heading>

                <Checkbox
                    size="xs"
                    label="Show table names"
                    checked={showTableNames}
                    onChange={() => {
                        toggleShowTableNames();
                    }}
                />
                <Checkbox
                    size="xs"
                    label="Show row numbers"
                    checked={!hideRowNumbers}
                    onChange={() => {
                        toggle('hideRowNumbers');
                    }}
                />
            </Config.Section>

            {!isPivotTableEnabled && (
                <Config.Section>
                    <Config.Heading>Data</Config.Heading>
                    <RowLimitControls
                        rowLimit={rowLimit}
                        onRowLimitChange={setRowLimit}
                    />
                </Config.Section>
            )}

            <Config.Section>
                <Config.Heading>Results</Config.Heading>
                {isPivotTableEnabled ? (
                    <Checkbox
                        size="xs"
                        label="Show row totals"
                        checked={showRowCalculation}
                        onChange={() => {
                            toggle('showRowCalculation');
                        }}
                    />
                ) : null}
                <Checkbox
                    size="xs"
                    label="Show column totals"
                    checked={showColumnCalculation}
                    onChange={() => {
                        toggle('showColumnCalculation');
                    }}
                />
                <Checkbox
                    size="xs"
                    label="Show number of results"
                    checked={showResultsTotal}
                    onChange={() => {
                        toggle('showResultsTotal');
                    }}
                />
                <Tooltip
                    disabled={canUseSubtotals}
                    label={`Subtotals can only be used on tables with at least two ${
                        isPivotTableEnabled ? 'un-pivoted' : ''
                    } dimensions`}
                    w={300}
                    position="top-start"
                >
                    <Box>
                        <Checkbox
                            size="xs"
                            label="Show subtotals"
                            checked={canUseSubtotals && showSubtotals}
                            onChange={() => {
                                toggle('showSubtotals');
                            }}
                            disabled={!canUseSubtotals}
                        />
                    </Box>
                </Tooltip>
                {canUseSubtotals && showSubtotals && (
                    <Checkbox
                        size="xs"
                        ml="lg"
                        label="Expand subtotals by default"
                        checked={showSubtotalsExpanded ?? false}
                        onChange={() => {
                            toggle('showSubtotalsExpanded');
                        }}
                    />
                )}
                <Tooltip
                    disabled={
                        canUseSubtotals && !showSubtotals && !metricsAsRows
                    }
                    label={
                        showSubtotals
                            ? 'Row grouping is always on when subtotals are enabled.'
                            : metricsAsRows
                              ? 'Row grouping cannot be used with metrics as rows'
                              : `Row grouping can only be used on tables with at least two ${
                                    isPivotTableEnabled ? 'un-pivoted' : ''
                                } dimensions`
                    }
                    w={300}
                    position="top-start"
                >
                    <Box>
                        <Checkbox
                            size="xs"
                            label="Group repeated row values"
                            checked={
                                showSubtotals ||
                                (canUseSubtotals &&
                                    !metricsAsRows &&
                                    (showRowGrouping ?? false))
                            }
                            onChange={() => {
                                toggle('showRowGrouping');
                            }}
                            disabled={
                                !canUseSubtotals ||
                                metricsAsRows ||
                                showSubtotals
                            }
                        />
                    </Box>
                </Tooltip>
            </Config.Section>
        </Stack>
    );
};

export default GeneralSettings;
