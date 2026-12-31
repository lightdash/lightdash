import {
    getItemId,
    isAdditionalMetric,
    isCompiledMetric,
    isCustomDimension,
    isCustomSqlDimension,
    isDimension,
    isField,
    isFilterableField,
    isMetric,
    MetricType,
    type Dimension,
    type FilterableField,
} from '@lightdash/common';
import {
    ActionIcon,
    Badge,
    Box,
    HoverCard,
    Popover,
    Tooltip,
    Text,
    UnstyledButton,
} from '@mantine/core';
import { IconFilter, IconTrash, IconX } from '@tabler/icons-react';
import {
    Fragment,
    memo,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type DragEvent,
    type FC,
} from 'react';
import { useToggle } from 'react-use';
import {
    explorerActions,
    selectIsFieldFiltered,
    selectTableName,
    useExplorerDispatch,
    useExplorerSelector,
    type ExplorerStoreState,
} from '../../../features/explorer/store';
import { useExplore } from '../../../hooks/useExplore';
import { useAddFilter } from '../../../hooks/useFilters';
import { useModalHostedDashboardMetricIds } from '../../../providers/Explorer/useIsModalHosted';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import FieldIcon from '../../common/Filters/FieldIcon';
import MantineIcon from '../../common/MantineIcon';
import { startFieldDrag } from '../fieldDrag';
import classes from './SelectedFieldsSection.module.css';
import { ItemDetailPreview } from './TableTree/ItemDetailPreview';
import previewClasses from './TableTree/ItemDetailPreview.module.css';
import { ITEM_DETAIL_PREVIEW_TRANSITION_PROPS } from './TableTree/itemDetailPreviewTransition';
import { getMetricGrainDetail } from './TableTree/metricGrainDetail';
import CustomMetricQuickCreate from './TableTree/Tree/CustomMetricQuickCreate';
import TreeSingleNodeActions from './TableTree/Tree/TreeSingleNodeActions';
import { type NodeItem } from './TableTree/Tree/types';
import { useCustomMetricDelete } from './useCustomMetricDelete';

export type SelectedField = {
    fieldId: string;
    /** Distinguishes the same field selected in both merge sources. */
    selectionKey?: string;
    mergeSourceId?: string;
    item: NodeItem;
    tableLabel: string | null;
    isDimension: boolean;
    onDeselect?: (fieldId: string, isDimension: boolean) => void;
    /** Hides every secondary action for contexts that only support deselect. */
    hideActions?: boolean;
    /** Routes filter creation to the field's owning query. */
    onAddFilter?: (field: FilterableField) => void;
    isFiltered?: boolean;
    /** Limits the overflow menu to filter and description actions. */
    basicActionsOnly?: boolean;
};

type RenderedRow = SelectedField & { isExiting: boolean };

const EXIT_ANIMATION_MS = 180;

const getFieldKind = (item: NodeItem): 'dimension' | 'metric' | 'default' => {
    if (isCustomDimension(item) || isDimension(item)) return 'dimension';
    if (isAdditionalMetric(item) || isMetric(item)) return 'metric';
    return 'default';
};

const KIND_ORDER = { dimension: 0, metric: 1, default: 2 };

const getFieldLabel = (item: NodeItem): string =>
    isField(item) || isAdditionalMetric(item)
        ? item.label || item.name
        : item.name;

const renderAggregatedSql = (sql: string, type: MetricType): string => {
    switch (type) {
        case MetricType.AVERAGE:
            return `AVG(${sql})`;
        case MetricType.COUNT:
            return `COUNT(${sql})`;
        case MetricType.COUNT_DISTINCT:
            return `COUNT(DISTINCT ${sql})`;
        case MetricType.MAX:
            return `MAX(${sql})`;
        case MetricType.MIN:
            return `MIN(${sql})`;
        case MetricType.SUM:
            return `SUM(${sql})`;
        default:
            return sql;
    }
};

type RowProps = {
    row: RenderedRow;
    source?: { label: string; showInline: boolean };
    onDeselect: (fieldId: string, isDimension: boolean) => void;
};

/**
 * Walkthrough result for manage:CustomFields: a custom dimension's row in
 * the sidebar's Selected list, there as soon as the dimension exists.
 */
const customDimensionTourProps = {
    'data-tour-scope': 'manage:CustomFields',
    'data-tour-step': '1',
    'data-tour-route': '/projects/:projectUuid/saved/:savedQueryUuid/edit',
    'data-tour-label': 'The dimension joins the sidebar',
    'data-tour-docs': 'explore/create-custom-fields.mdx#custom-dimensions:p2:1',
    'data-tour-return': 'none',
    'data-tour-resultdocs': 'explore/create-custom-fields.mdx#bin:p3:1',
};

const SelectedFieldRow: FC<RowProps> = memo(({ row, source, onDeselect }) => {
    const {
        fieldId,
        selectionKey,
        item,
        isDimension: isDim,
        isExiting,
        hideActions,
        onDeselect: fieldOnDeselect,
        onAddFilter: fieldOnAddFilter,
        isFiltered: isFilteredOverride,
        basicActionsOnly,
    } = row;

    const dispatch = useExplorerDispatch();
    const addFilter = useAddFilter();
    const { track } = useTracking();
    const activeTableName = useExplorerSelector(selectTableName);
    const { data: exploreData } = useExplore(activeTableName);

    const [isHover, toggleHover] = useToggle(false);
    // Leaving the row must not hide the preview: the cursor is crossing to it
    const [isPreviewDismissed, setPreviewDismissed] = useState(false);
    // The row stays lit while the cursor is over its card
    const [isPreviewOpen, setPreviewOpen] = useState(false);
    const [isMenuOpen, toggleMenu] = useToggle(false);
    const [quickCreateType, setQuickCreateType] = useState<MetricType | null>(
        null,
    );

    // Registry metrics stay frozen here too; the badge marks provenance
    const hostDashboardMetricIds = useModalHostedDashboardMetricIds();
    const dashboardMetricIds = row.mergeSourceId
        ? undefined
        : hostDashboardMetricIds;
    const isRegistryMetric =
        isAdditionalMetric(item) &&
        (dashboardMetricIds?.has(getItemId(item)) ?? false);
    const isDashboardMetric =
        isRegistryMetric ||
        (dashboardMetricIds !== undefined && isAdditionalMetric(item));

    const selectIsFiltered = useMemo(
        () => (state: ExplorerStoreState) =>
            selectIsFieldFiltered(state, fieldId),
        [fieldId],
    );
    const isFieldFiltered = useExplorerSelector(
        selectIsFiltered,
        (a, b) => a === b,
    );

    const isFiltered = isFilteredOverride ?? (isField(item) && isFieldFiltered);
    const showFilterAction =
        !hideActions &&
        (isFiltered || isHover) &&
        !isAdditionalMetric(item) &&
        isFilterableField(item);
    const { showDeleteAction: canShowDeleteAction, handleDeleteClick } =
        useCustomMetricDelete({
            item,
            fieldId,
            mergeSourceId: row.mergeSourceId,
            isHover: isHover && !isRegistryMetric,
        });
    const showDeleteAction = !hideActions && canShowDeleteAction;

    const description =
        isField(item) || isAdditionalMetric(item)
            ? item.description
            : undefined;

    const metricInfo = useMemo(() => {
        if (isCompiledMetric(item)) {
            return {
                type: item.type,
                sql: item.sql,
                compiledSql: item.compiledSql,
                filters: item.filters,
                table: item.table,
                name: item.name,
                grain: getMetricGrainDetail(item, exploreData),
            };
        }
        if (isAdditionalMetric(item)) {
            const baseDimensionCandidate =
                item.baseDimensionName && exploreData
                    ? exploreData.tables[item.table]?.dimensions[
                          item.baseDimensionName
                      ]
                    : undefined;
            const baseDimension: Dimension | undefined =
                baseDimensionCandidate && isDimension(baseDimensionCandidate)
                    ? baseDimensionCandidate
                    : undefined;
            const baseMetric = item.baseMetricName
                ? exploreData?.tables[item.table]?.metrics[item.baseMetricName]
                : undefined;
            const baseSql = item.sql ?? '';
            return {
                type: item.type,
                sql: baseSql,
                compiledSql: renderAggregatedSql(baseSql, item.type),
                filters: item.filters,
                table: item.table,
                name: item.name,
                baseDimension,
                baseMetric,
            };
        }
        return undefined;
    }, [item, exploreData]);

    const isHoverCardDisabled = !description && !metricInfo && !source;

    const label = getFieldLabel(item);

    const handleClick = useCallback(() => {
        if (!isExiting) (fieldOnDeselect ?? onDeselect)(fieldId, isDim);
    }, [isExiting, fieldOnDeselect, onDeselect, fieldId, isDim]);

    const handleMouseEnter = useCallback(() => {
        toggleHover(true);
        setPreviewDismissed(false);
    }, [toggleHover]);
    const handleMouseLeave = useCallback(
        () => toggleHover(false),
        [toggleHover],
    );
    const handleDropdownClick = useCallback(
        (e: React.MouseEvent) => e.stopPropagation(),
        [],
    );

    const handleFilterClick = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            track({ name: EventName.ADD_FILTER_CLICKED });
            if (!isFiltered) {
                if (fieldOnAddFilter) {
                    fieldOnAddFilter(item as FilterableField);
                } else {
                    addFilter(item as FilterableField, undefined);
                }
            }
            e.stopPropagation();
        },
        [isFiltered, fieldOnAddFilter, addFilter, item, track],
    );

    const onOpenDescriptionView = useCallback(() => {
        toggleHover(false);
        setPreviewDismissed(true);
        dispatch(
            explorerActions.openItemDetail({
                itemType: 'field',
                label,
                description,
                fieldItem: item,
            }),
        );
    }, [toggleHover, dispatch, item, label, description]);

    const onToggleMenu = useCallback(
        (opened: boolean) => {
            toggleHover(false);
            setPreviewDismissed(true);
            toggleMenu(opened);
        },
        [toggleHover, toggleMenu],
    );

    const quickCreateItem =
        isDimension(item) || isCustomSqlDimension(item) ? item : null;
    const openQuickCreate = useCallback(
        (type: MetricType) => {
            toggleHover(false);
            setPreviewDismissed(true);
            setQuickCreateType(type);
        },
        [toggleHover],
    );
    const closeQuickCreate = useCallback(() => setQuickCreateType(null), []);
    const isQuickCreateOpen = quickCreateType !== null && !!quickCreateItem;

    return (
        <HoverCard
            interactive
            openDelay={300}
            keepMounted={false}
            withArrow
            disabled={isHoverCardDisabled}
            position="bottom-start"
            offset={8}
            onOpen={() => setPreviewOpen(true)}
            onClose={() => setPreviewOpen(false)}
            transitionProps={ITEM_DETAIL_PREVIEW_TRANSITION_PROPS}
        >
            <HoverCard.Target>
                <Box className={classes.anchor}>
                    <Popover
                        opened={isQuickCreateOpen}
                        onDismiss={closeQuickCreate}
                        position="right-start"
                        offset={4}
                        width={320}
                        withArrow
                        withinPortal
                        trapFocus
                        returnFocus
                    >
                        <Popover.Target>
                            <UnstyledButton
                                component="div"
                                className={
                                    isExiting
                                        ? `${classes.row} ${classes.rowExiting}`
                                        : classes.row
                                }
                                data-previewing={
                                    (isPreviewOpen && !isPreviewDismissed) ||
                                    undefined
                                }
                                data-field-kind={getFieldKind(item)}
                                draggable={
                                    !hideActions &&
                                    !fieldOnAddFilter &&
                                    !isExiting
                                }
                                onDragStart={(event: DragEvent) =>
                                    startFieldDrag(event, {
                                        fieldId,
                                        isDimension: isDim,
                                    })
                                }
                                onClick={handleClick}
                                onMouseEnter={handleMouseEnter}
                                onMouseLeave={handleMouseLeave}
                                data-testid={`selected-field-${selectionKey ?? fieldId}`}
                                {...(isCustomDimension(item)
                                    ? customDimensionTourProps
                                    : {})}
                            >
                                <FieldIcon item={item} size={12} stroke={2} />
                                <span className={classes.label} title={label}>
                                    {label}
                                </span>
                                {source?.showInline && (
                                    <Text
                                        size="xs"
                                        c="dimmed"
                                        className={classes.sourceLabel}
                                        title={source.label}
                                    >
                                        {source.label}
                                    </Text>
                                )}
                                {isDashboardMetric && (
                                    <Tooltip label="Only available in this dashboard">
                                        <Badge
                                            size="xs"
                                            radius="sm"
                                            px={4}
                                            flex="0 0 auto"
                                        >
                                            =
                                        </Badge>
                                    </Tooltip>
                                )}
                                <span className={classes.remove}>
                                    <MantineIcon
                                        icon={IconX}
                                        size={12}
                                        stroke={2}
                                    />
                                </span>
                                <span className={classes.actions}>
                                    {showFilterAction && (
                                        <Tooltip
                                            label={
                                                isFiltered
                                                    ? 'This field is filtered'
                                                    : 'Click here to add filter'
                                            }
                                        >
                                            <ActionIcon
                                                className={classes.filterAction}
                                                variant="transparent"
                                                aria-label={
                                                    isFiltered
                                                        ? 'Field is filtered'
                                                        : 'Add filter'
                                                }
                                                onClick={handleFilterClick}
                                            >
                                                <MantineIcon
                                                    icon={IconFilter}
                                                    size={12}
                                                    stroke={2}
                                                />
                                            </ActionIcon>
                                        </Tooltip>
                                    )}
                                    {showDeleteAction && (
                                        <Tooltip label="Delete custom metric">
                                            <ActionIcon
                                                onClick={handleDeleteClick}
                                            >
                                                <MantineIcon icon={IconTrash} />
                                            </ActionIcon>
                                        </Tooltip>
                                    )}
                                    {/* Mounted on hover only so the labels get the space at rest */}
                                    {!hideActions &&
                                        (!basicActionsOnly ||
                                            isRegistryMetric ||
                                            !!description ||
                                            (!isAdditionalMetric(item) &&
                                                isFilterableField(item))) &&
                                        (isHover || isMenuOpen) && (
                                            <TreeSingleNodeActions
                                                item={item}
                                                isHovered={isHover}
                                                isSelected={false}
                                                isOpened={isMenuOpen}
                                                hasDescription={!!description}
                                                onViewDescription={
                                                    onOpenDescriptionView
                                                }
                                                onMenuChange={onToggleMenu}
                                                onAddFilter={fieldOnAddFilter}
                                                onQuickCreateMetric={
                                                    quickCreateItem
                                                        ? openQuickCreate
                                                        : undefined
                                                }
                                                basicActionsOnly={
                                                    basicActionsOnly ||
                                                    isRegistryMetric
                                                }
                                                allowRegistryEdit={
                                                    isRegistryMetric
                                                }
                                            />
                                        )}
                                </span>
                            </UnstyledButton>
                        </Popover.Target>
                        <Popover.Dropdown p="sm" onClick={handleDropdownClick}>
                            {isQuickCreateOpen &&
                            quickCreateItem &&
                            quickCreateType ? (
                                <CustomMetricQuickCreate
                                    key={`${fieldId}-${quickCreateType}`}
                                    item={quickCreateItem}
                                    type={quickCreateType}
                                    onClose={closeQuickCreate}
                                />
                            ) : null}
                        </Popover.Dropdown>
                    </Popover>
                </Box>
            </HoverCard.Target>
            <HoverCard.Dropdown
                hidden={isPreviewDismissed}
                p="sm"
                miw={240}
                mah={440}
                maw={340}
                className={previewClasses.previewDropdown}
                onClick={handleDropdownClick}
            >
                <ItemDetailPreview
                    sourceLabel={source?.label}
                    onViewDescription={onOpenDescriptionView}
                    description={description}
                    metricInfo={metricInfo}
                />
            </HoverCard.Dropdown>
        </HoverCard>
    );
});

SelectedFieldRow.displayName = 'SelectedFieldRow';

type Props = {
    fields: SelectedField[];
    onDeselect: (fieldId: string, isDimension: boolean) => void;
    heading?: string;
    combinedSourceLabels?: ReadonlyMap<string, string>;
};

type ExitingField = { field: SelectedField; index: number };

/**
 * Pinned "Selected" section shown above the field tree. Deselected rows are
 * kept mounted briefly (in exitingFields) so they can animate out instead of
 * snapping away; the rendered list is derived from props + exitingFields.
 */
const SelectedFieldsSectionComponent: FC<Props> = ({
    fields,
    onDeselect,
    heading = 'Selected',
    combinedSourceLabels,
}) => {
    const [exitingFields, setExitingFields] = useState<
        Map<string, ExitingField>
    >(new Map());
    const prevFieldsRef = useRef<SelectedField[]>(fields);
    const exitTimeouts = useRef(new Map<string, number>());

    // Single external-system sync: manage exit timers when the selection changes
    useEffect(() => {
        const keyFor = (field: SelectedField) =>
            field.selectionKey ?? field.fieldId;
        const currentIds = new Set(fields.map(keyFor));
        const prevFields = prevFieldsRef.current;
        prevFieldsRef.current = fields;

        // Cancel pending removals for fields that were re-selected mid-exit
        exitTimeouts.current.forEach((timeout, fieldKey) => {
            if (currentIds.has(fieldKey)) {
                window.clearTimeout(timeout);
                exitTimeouts.current.delete(fieldKey);
            }
        });

        const removed = prevFields.filter(
            (field) =>
                !currentIds.has(keyFor(field)) &&
                !exitTimeouts.current.has(keyFor(field)),
        );

        setExitingFields((prev) => {
            let changed = false;
            const next = new Map(prev);
            prev.forEach((_, fieldKey) => {
                if (currentIds.has(fieldKey)) {
                    next.delete(fieldKey);
                    changed = true;
                }
            });
            removed.forEach((field) => {
                next.set(keyFor(field), {
                    field,
                    index: prevFields.indexOf(field),
                });
                changed = true;
            });
            return changed ? next : prev;
        });

        removed.forEach((field) => {
            const fieldKey = keyFor(field);
            const timeout = window.setTimeout(() => {
                exitTimeouts.current.delete(fieldKey);
                setExitingFields((prev) => {
                    if (!prev.has(fieldKey)) return prev;
                    const next = new Map(prev);
                    next.delete(fieldKey);
                    return next;
                });
            }, EXIT_ANIMATION_MS);
            exitTimeouts.current.set(fieldKey, timeout);
        });
    }, [fields]);

    useEffect(() => {
        const timeouts = exitTimeouts.current;
        return () => {
            timeouts.forEach((timeout) => window.clearTimeout(timeout));
        };
    }, []);

    const rows: RenderedRow[] = useMemo(() => {
        const keyFor = (field: SelectedField) =>
            field.selectionKey ?? field.fieldId;
        const currentIds = new Set(fields.map(keyFor));
        const result: RenderedRow[] = fields.map((field) => ({
            ...field,
            isExiting: false,
        }));
        // Splice exiting rows back in at their previous position
        [...exitingFields.values()]
            .filter(({ field }) => !currentIds.has(keyFor(field)))
            .sort((a, b) => a.index - b.index)
            .forEach(({ field, index }) => {
                result.splice(Math.min(index, result.length), 0, {
                    ...field,
                    isExiting: true,
                });
            });
        return result;
    }, [fields, exitingFields]);

    // Group rows by table, groups ordered by first appearance
    const groups = useMemo(() => {
        if (combinedSourceLabels) return [{ tableLabel: null, rows }];
        const result: { tableLabel: string | null; rows: RenderedRow[] }[] = [];
        const byLabel = new Map<string | null, RenderedRow[]>();
        rows.forEach((row) => {
            const groupRows = byLabel.get(row.tableLabel);
            if (groupRows) {
                groupRows.push(row);
            } else {
                const newGroupRows = [row];
                byLabel.set(row.tableLabel, newGroupRows);
                result.push({
                    tableLabel: row.tableLabel,
                    rows: newGroupRows,
                });
            }
        });
        // Dimensions lead, then metrics
        result.forEach((group) =>
            group.rows.sort(
                (a, b) =>
                    KIND_ORDER[getFieldKind(a.item)] -
                    KIND_ORDER[getFieldKind(b.item)],
            ),
        );
        return result;
    }, [rows, combinedSourceLabels]);
    const labelCounts = useMemo(() => {
        const counts = new Map<string, number>();
        rows.forEach(({ item }) => {
            const label = getFieldLabel(item);
            counts.set(label, (counts.get(label) ?? 0) + 1);
        });
        return counts;
    }, [rows]);

    const handleClearAll = () =>
        fields.forEach((field) =>
            (field.onDeselect ?? onDeselect)(field.fieldId, field.isDimension),
        );

    if (rows.length === 0) return null;

    // One table: its name sits in the header instead of on its own line
    const singleTableLabel = groups.length === 1 ? groups[0].tableLabel : null;

    return (
        <div className={classes.section}>
            <div className={classes.divider}>
                {heading}
                {singleTableLabel && (
                    <span className={classes.source}>{singleTableLabel}</span>
                )}
                <UnstyledButton
                    className={classes.clear}
                    onClick={handleClearAll}
                >
                    Clear all
                </UnstyledButton>
            </div>
            <div className={classes.list} data-testid="SelectedFieldsSection">
                {groups.map((group) => (
                    <Fragment key={group.tableLabel ?? '__no_table__'}>
                        {group.tableLabel && !singleTableLabel && (
                            <div className={classes.groupHeader}>
                                {group.tableLabel}
                            </div>
                        )}
                        {group.rows.map((row) => (
                            <SelectedFieldRow
                                key={row.selectionKey ?? row.fieldId}
                                row={row}
                                source={
                                    combinedSourceLabels
                                        ? {
                                              label:
                                                  combinedSourceLabels.get(
                                                      row.item.table,
                                                  ) ??
                                                  row.tableLabel ??
                                                  row.item.table,
                                              showInline:
                                                  (labelCounts.get(
                                                      getFieldLabel(row.item),
                                                  ) ?? 0) > 1,
                                          }
                                        : undefined
                                }
                                onDeselect={onDeselect}
                            />
                        ))}
                    </Fragment>
                ))}
            </div>
        </div>
    );
};

const SelectedFieldsSection = memo(SelectedFieldsSectionComponent);
SelectedFieldsSection.displayName = 'SelectedFieldsSection';

export default SelectedFieldsSection;
