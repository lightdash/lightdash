import {
    DimensionType,
    ExploreType,
    FeatureFlags,
    getItemId,
    isAdditionalMetric,
    isCompiledMetric,
    isCustomDimension,
    isCustomSqlDimension,
    isDimension,
    isField,
    isFilterableField,
    isItemTimezoneAffected,
    isTimeInterval,
    MetricType,
    timeFrameConfigs,
    type AdditionalMetric,
    type Dimension,
    type FilterableField,
    type Item,
} from '@lightdash/common';
import {
    ActionIcon,
    Badge,
    Box,
    Group,
    Highlight,
    NavLink,
    Popover,
    Text,
    HoverCard,
    Tooltip,
} from '@mantine/core';
import {
    IconAlertTriangle,
    IconCalendarPin,
    IconClockPin,
    IconFilter,
    IconHierarchyOff,
    IconInfoCircle,
    IconTrash,
} from '@tabler/icons-react';
import {
    memo,
    useCallback,
    useMemo,
    useState,
    type DragEvent,
    type FC,
} from 'react';
import { useToggle } from 'react-use';
import {
    explorerActions,
    selectIsFieldActive,
    selectIsFieldFiltered,
    selectTableName,
    useExplorerDispatch,
    useExplorerSelector,
    type ExplorerStoreState,
} from '../../../../../features/explorer/store';
import { useMergeSafe } from '../../../../../features/mergeQuery/context/useMerge';
import { useFieldChangeInDevelopment } from '../../../../../features/semanticStudio/useFieldChangesInDevelopment';
import { useExplore } from '../../../../../hooks/useExplore';
import { useAddFilter } from '../../../../../hooks/useFilters';
import { useProjectUuid } from '../../../../../hooks/useProjectUuid';
import { useServerFeatureFlag } from '../../../../../hooks/useServerOrClientFeatureFlag';
import useTracking from '../../../../../providers/Tracking/useTracking';
import { EventName } from '../../../../../types/Events';
import { getFieldColors } from '../../../../../utils/fieldColors';
import FieldIcon from '../../../../common/Filters/FieldIcon';
import MantineIcon from '../../../../common/MantineIcon';
import { startFieldDrag } from '../../../fieldDrag';
import { useCustomMetricSourceId } from '../../CustomMetricSourceContext';
import { useFieldFilterTarget } from '../../FieldFilterTargetContext';
import { useCustomMetricDelete } from '../../useCustomMetricDelete';
import { ItemDetailPreview } from '../ItemDetailPreview';
import previewClasses from '../ItemDetailPreview.module.css';
import { ITEM_DETAIL_PREVIEW_TRANSITION_PROPS } from '../itemDetailPreviewTransition';
import { getMetricGrainDetail } from '../metricGrainDetail';
import { MAX_GROUP_DEPTH } from './constants';
import CustomMetricQuickCreate from './CustomMetricQuickCreate';
import styles from './TreeSingleNode.module.css';
import TreeSingleNodeActions from './TreeSingleNodeActions';
import { type Node } from './types';
import useTableTree from './useTableTree';

const NavItemIcon = ({
    isMissing,
    item,
}: {
    isMissing?: boolean;
    item: Item | AdditionalMetric;
}) => {
    const { data: tzSupportFlag } = useServerFeatureFlag(
        FeatureFlags.EnableTimezoneSupport,
    );
    const tzSupportEnabled = tzSupportFlag?.enabled ?? false;

    const tzAffordance = useMemo(() => {
        if (isMissing || !tzSupportEnabled || !isField(item)) return null;
        const isDate = item.type === DimensionType.DATE;
        const isTimestamp = item.type === DimensionType.TIMESTAMP;
        if (!isDate && !isTimestamp) return null;
        // TZ-sensitive dims keep the default glyph; only the tooltip flags them.
        if (isItemTimezoneAffected(item)) {
            return {
                pinIcon: null,
                tooltip: isDate
                    ? "Calendar date, shifts with the chart's timezone"
                    : "Timestamp, shifts with the chart's timezone",
            };
        }
        // TZ-immune dims are "pinned" — a calendar/clock-pin by display type.
        return isDate
            ? {
                  pinIcon: IconCalendarPin,
                  tooltip:
                      "Calendar date, not affected by the chart's timezone",
              }
            : {
                  pinIcon: IconClockPin,
                  tooltip:
                      "Timestamp shown as stored, not affected by the chart's timezone",
              };
    }, [isMissing, tzSupportEnabled, item]);

    if (isMissing) {
        return <MantineIcon icon={IconAlertTriangle} color="ldGray.7" />;
    }
    if (tzAffordance) {
        return (
            <Tooltip maw={300} label={tzAffordance.tooltip}>
                {tzAffordance.pinIcon ? (
                    <MantineIcon
                        icon={tzAffordance.pinIcon}
                        color="inherit"
                        size={12}
                        stroke={2}
                    />
                ) : (
                    <FieldIcon
                        item={item}
                        color="inherit"
                        size={12}
                        stroke={2}
                    />
                )}
            </Tooltip>
        );
    }
    return <FieldIcon item={item} color="inherit" size={12} stroke={2} />;
};

NavItemIcon.displayName = 'NavItemIcon';

/**
 * Mirrors `getDefaultMetricSql` from the warehouse package so we can show the
 * aggregated form of a custom metric in the hover preview without pulling in
 * a warehouse client on the frontend.
 */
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

type Props = {
    node: Node;
};

const TreeSingleNodeComponent: FC<Props> = ({ node }) => {
    const itemsMap = useTableTree((context) => {
        return context.itemsMap;
    });
    const isSearching = useTableTree((context) => context.isSearching);
    const searchResults = useTableTree((context) => context.searchResults);
    const searchQuery = useTableTree((context) => context.searchQuery);
    const missingCustomMetrics = useTableTree(
        (context) => context.missingCustomMetrics,
    );
    const dashboardMetricIds = useTableTree(
        (context) => context.dashboardMetricIds,
    );
    const itemsAlerts = useTableTree((context) => context.itemsAlerts);
    const missingCustomDimensions = useTableTree(
        (context) => context.missingCustomDimensions,
    );
    const onItemClick = useTableTree((context) => context.onItemClick);
    const isVirtualized = useTableTree((context) => context.isVirtualized);
    const depth = useTableTree((context) => context.depth);
    const { track } = useTracking();

    const addFilter = useAddFilter();

    const dispatch = useExplorerDispatch();
    const customMetricSourceId = useCustomMetricSourceId();
    const filterTarget = useFieldFilterTarget();

    const [isHover, toggleHover] = useToggle(false);
    // Leaving the row must not hide the preview: the cursor is crossing to it
    const [isPreviewDismissed, setPreviewDismissed] = useState(false);
    // The row stays lit while the cursor is over its card
    const [isPreviewOpen, setPreviewOpen] = useState(false);
    const [isMenuOpen, toggleMenu] = useToggle(false);
    const [quickCreateType, setQuickCreateType] = useState<MetricType | null>(
        null,
    );

    const isVisible = !isSearching || searchResults.includes(node.key);

    const item = itemsMap[node.key];

    const fieldId = useMemo(() => getItemId(item), [item]);

    const selectIsFiltered = useMemo(
        () => (state: ExplorerStoreState) =>
            selectIsFieldFiltered(state, fieldId),
        [fieldId],
    );
    const selectIsActive = useMemo(
        () => (state: ExplorerStoreState) =>
            selectIsFieldActive(state, fieldId),
        [fieldId],
    );

    const isExplorerFieldFiltered = useExplorerSelector(
        selectIsFiltered,
        (a, b) => a === b,
    );
    const isFieldFiltered = filterTarget
        ? filterTarget.filteredFieldIds.has(fieldId)
        : isExplorerFieldFiltered;
    const isExplorerFieldSelected = useExplorerSelector(selectIsActive);
    const mergeSource = useMergeSafe()?.additionalSources.find(
        ({ id }) => id === customMetricSourceId,
    );
    const isSelected = customMetricSourceId
        ? !!(
              mergeSource?.dimensions.includes(fieldId) ||
              mergeSource?.metrics.includes(fieldId)
          )
        : isExplorerFieldSelected;

    // Use the active explore name (base table) rather than the section's
    // table name — for sections that represent joined tables, the section
    // name is the join alias, which is not a valid explore identifier and
    // would 404 the /explores/{name} endpoint.
    const activeTableName = useExplorerSelector(selectTableName);
    const { data: exploreData } = useExplore(
        customMetricSourceId
            ? (mergeSource?.exploreName ?? undefined)
            : activeTableName,
    );

    // Added sources keep custom fields unless the first query is live too
    const { data: activeExplore } = useExplore(activeTableName, {
        enabled: false,
    });
    const isCustomFieldsRefused =
        exploreData?.type === ExploreType.API_SOURCE &&
        activeExplore?.type === ExploreType.API_SOURCE;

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

    const description =
        isField(item) || isAdditionalMetric(item)
            ? item.description
            : undefined;

    const isMissing =
        (isAdditionalMetric(item) &&
            missingCustomMetrics &&
            missingCustomMetrics.includes(item)) ||
        (isCustomDimension(item) &&
            missingCustomDimensions &&
            missingCustomDimensions.includes(item));

    const isHoverCardDisabled = useMemo(() => {
        if (node.source) return false;
        // Show metric info if either metric info or description is present
        if (
            (isCompiledMetric(item) || isAdditionalMetric(item)) &&
            (!!metricInfo || !!description)
        ) {
            return false;
        }
        // Show description if it's not missing
        if (!description && !isMissing) return true;

        return false;
    }, [description, isMissing, item, metricInfo, node.source]);

    // Shared with the dashboard: edits go via impact preview, actions reduced
    const isRegistryMetric =
        isAdditionalMetric(item) &&
        (dashboardMetricIds?.has(getItemId(item)) ?? false);
    const fieldChange = useFieldChangeInDevelopment(
        useProjectUuid(),
        isField(item) ? item.table : '',
        isField(item) ? item.name : '',
    );

    // The '=' badge marks provenance: dashboard-local from creation. The ids
    // set is only provided when the shared-metrics layer is enabled.
    const isDashboardMetric =
        isRegistryMetric ||
        (dashboardMetricIds !== undefined && isAdditionalMetric(item));

    const itemColors = getFieldColors(item);
    const alerts = itemsAlerts?.[getItemId(item)];
    const isFiltered = isField(item) && isFieldFiltered;
    const showFilterAction =
        (isFiltered || isHover) &&
        !isAdditionalMetric(item) &&
        isFilterableField(item);
    const { showDeleteAction, handleDeleteClick } = useCustomMetricDelete({
        item,
        fieldId,
        mergeSourceId: customMetricSourceId,
        isHover:
            isHover &&
            !isRegistryMetric &&
            (!customMetricSourceId || !isCustomFieldsRefused),
    });

    const timeIntervalLabel =
        isDimension(item) &&
        item.timeInterval &&
        isTimeInterval(item.timeInterval)
            ? (item.timeIntervalLabel ??
              timeFrameConfigs[item.timeInterval].getLabel())
            : undefined;

    const label =
        isField(item) || isAdditionalMetric(item)
            ? timeIntervalLabel || item.label || item.name
            : item.name;

    const handleFilterClick = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            track({ name: EventName.ADD_FILTER_CLICKED });
            if (!isFiltered) {
                if (filterTarget)
                    filterTarget.addFilter(item as FilterableField);
                else addFilter(item as FilterableField, undefined);
            }
            e.stopPropagation();
        },
        [isFiltered, filterTarget, addFilter, item, track],
    );
    const handleClick = useCallback(() => {
        onItemClick(node.key, item);
    }, [onItemClick, node.key, item]);
    const handleMouseEnter = useCallback(() => {
        toggleHover(true);
        setPreviewDismissed(false);
    }, [toggleHover]);
    const handleMouseLeave = useCallback(
        () => toggleHover(false),
        [toggleHover],
    );
    const handleDropdownClick = useCallback(
        /**
         * If we don't stop propagation, users may unintentionally toggle dimensions/metrics
         * while interacting with the hovercard.
         */
        (e: React.MouseEvent) => e.stopPropagation(),
        [],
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
            if (customMetricSourceId && quickCreateItem) {
                dispatch(
                    explorerActions.toggleAdditionalMetricModal({
                        type,
                        item: quickCreateItem,
                        isEditing: false,
                        mergeSourceId: customMetricSourceId,
                    }),
                );
            } else {
                setQuickCreateType(type);
            }
        },
        [customMetricSourceId, dispatch, quickCreateItem, toggleHover],
    );
    const closeQuickCreate = useCallback(() => setQuickCreateType(null), []);

    const icon = useMemo(
        () => <NavItemIcon isMissing={isMissing} item={item} />,
        [isMissing, item],
    );

    const renderAlerts = useMemo(() => {
        const alertTypes = [
            { type: 'infos', alertIcon: IconInfoCircle, color: 'blue.6' },
            {
                type: 'warnings',
                alertIcon: IconAlertTriangle,
                color: 'yellow.9',
            },
            { type: 'errors', alertIcon: IconAlertTriangle, color: 'red.6' },
        ];

        return alertTypes.flatMap(({ type, alertIcon, color }) => {
            const messages = alerts?.[type as keyof typeof alerts];
            if (!messages || messages.length === 0) return [];

            return (
                <Tooltip
                    key={type}
                    maw={300}
                    label={messages.map((m) => m.message).join('\n')}
                >
                    <MantineIcon
                        icon={alertIcon}
                        color={color}
                        className={styles.nodeIcon}
                    />
                </Tooltip>
            );
        });
    }, [alerts]);

    const isTruncated = useMemo(() => {
        if (!isField(item)) return false;
        const groups = item.groups ?? [];
        return groups.length > MAX_GROUP_DEPTH;
    }, [item]);

    const truncatedActualDepth = useMemo(() => {
        if (!isField(item)) return 0;
        return (item.groups ?? []).length;
    }, [item]);

    // Apply indentation for virtualized mode only
    // Non-virtualized mode uses NavLink's built-in nesting with childrenOffset
    const pl = useMemo(() => {
        if (isVirtualized) {
            // Base padding is 8px, each nesting level adds 12px
            return `${8 + (depth ?? 0) * 12}px`;
        }
        return undefined;
    }, [depth, isVirtualized]);

    if (!item || !isVisible) return null;

    const isQuickCreateOpen = quickCreateType !== null && !!quickCreateItem;

    return (
        <HoverCard
            interactive
            openDelay={300}
            keepMounted={false}
            withArrow
            disabled={isHoverCardDisabled}
            // Level with the row, just past the sidebar so the row's icons stay clear
            position="right-start"
            offset={4}
            onOpen={() => setPreviewOpen(true)}
            onClose={() => setPreviewOpen(false)}
            transitionProps={ITEM_DETAIL_PREVIEW_TRANSITION_PROPS}
        >
            <HoverCard.Target>
                <Box>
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
                            <NavLink
                                component="div"
                                noWrap
                                data-selected={isSelected || undefined}
                                data-previewing={
                                    (isPreviewOpen && !isPreviewDismissed) ||
                                    undefined
                                }
                                data-quick-create={
                                    isQuickCreateOpen || undefined
                                }
                                // Anchors for scope walkthroughs (data-tour-via): a field to
                                // select. The name depends on the field, so the generator reads
                                // each anchor's hint from these literal declarations:
                                //   data-tour-anchor="explore-dimension" data-tour-hint="Select a dimension" data-tour-hint-named="Find {value}"
                                //   data-tour-anchor="explore-metric" data-tour-hint="Select a metric" data-tour-hint-named="Find {value}"
                                data-tour-anchor={
                                    isField(item)
                                        ? isDimension(item)
                                            ? 'explore-dimension'
                                            : 'explore-metric'
                                        : undefined
                                }
                                // What the row shows, which is not always item.label: a time
                                // interval reads as its interval, an unlabelled field as its name.
                                data-tour-value={
                                    isField(item) ? label : undefined
                                }
                                className={styles.root}
                                style={{
                                    '--tree-node-bg': itemColors.bg,
                                    '--tree-node-hover-bg': itemColors.bgHover,
                                }}
                                leftSection={icon}
                                // A merge source's fields belong to another explore
                                draggable={!isMissing && !customMetricSourceId}
                                onDragStart={(event: DragEvent) =>
                                    startFieldDrag(event, {
                                        fieldId: node.key,
                                        isDimension:
                                            isDimension(item) ||
                                            isCustomDimension(item),
                                    })
                                }
                                onClick={handleClick}
                                onMouseEnter={handleMouseEnter}
                                onMouseLeave={handleMouseLeave}
                                pl={pl}
                                label={
                                    <Group wrap="nowrap" gap="xs">
                                        <Text truncate fz={13} flex={1}>
                                            <Highlight
                                                component="span"
                                                highlight={searchQuery || ''}
                                                inherit
                                            >
                                                {label}
                                            </Highlight>
                                        </Text>
                                        {node.source?.showInline && (
                                            <Text
                                                fz="xs"
                                                c="dimmed"
                                                truncate
                                                maw={110}
                                                title={node.source.label}
                                            >
                                                {node.source.label}
                                            </Text>
                                        )}
                                        {fieldChange &&
                                            fieldChange.kind !== 'removed' && (
                                                <Tooltip
                                                    multiline
                                                    maw={260}
                                                    label={
                                                        fieldChange.kind ===
                                                        'new'
                                                            ? 'Added by your changes'
                                                            : `Your changes edit its ${fieldChange.attributes.join(', ')}`
                                                    }
                                                >
                                                    <Badge
                                                        size="xs"
                                                        radius="sm"
                                                        variant="light"
                                                        color={
                                                            fieldChange.kind ===
                                                            'new'
                                                                ? 'green'
                                                                : 'orange'
                                                        }
                                                        flex="0 0 auto"
                                                    >
                                                        {fieldChange.kind ===
                                                        'new'
                                                            ? 'New'
                                                            : 'Changed'}
                                                    </Badge>
                                                </Tooltip>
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
                                        {renderAlerts}
                                        {isTruncated && (
                                            <Tooltip
                                                maw={300}
                                                label={`Located ${truncatedActualDepth} levels deep`}
                                            >
                                                <MantineIcon
                                                    icon={IconHierarchyOff}
                                                    color="dimmed"
                                                    className={styles.nodeIcon}
                                                />
                                            </Tooltip>
                                        )}
                                        {showFilterAction && (
                                            <Tooltip
                                                label={
                                                    isFiltered
                                                        ? 'This field is filtered'
                                                        : 'Click here to add filter'
                                                }
                                            >
                                                <ActionIcon
                                                    onClick={handleFilterClick}
                                                >
                                                    <MantineIcon
                                                        icon={IconFilter}
                                                        className={
                                                            styles.nodeIcon
                                                        }
                                                    />
                                                </ActionIcon>
                                            </Tooltip>
                                        )}
                                        {showDeleteAction && (
                                            <Tooltip label="Delete custom metric">
                                                <ActionIcon
                                                    onClick={handleDeleteClick}
                                                >
                                                    <MantineIcon
                                                        icon={IconTrash}
                                                        className={
                                                            styles.nodeIcon
                                                        }
                                                    />
                                                </ActionIcon>
                                            </Tooltip>
                                        )}
                                        {isField(item) && item.hidden ? (
                                            <Tooltip label="This field has been hidden in the dbt project. It's recommend to remove it from the query">
                                                <MantineIcon
                                                    icon={IconAlertTriangle}
                                                    color="yellow.9"
                                                    className={styles.nodeIcon}
                                                />
                                            </Tooltip>
                                        ) : null}
                                    </Group>
                                }
                                rightSection={
                                    <TreeSingleNodeActions
                                        item={item}
                                        isHovered={isHover}
                                        isSelected={isSelected}
                                        isOpened={isMenuOpen}
                                        hasDescription={!!description}
                                        // Live sources can't run custom fields yet
                                        basicActionsOnly={
                                            isRegistryMetric ||
                                            isCustomFieldsRefused
                                        }
                                        allowRegistryEdit={isRegistryMetric}
                                        onViewDescription={
                                            onOpenDescriptionView
                                        }
                                        onMenuChange={onToggleMenu}
                                        onQuickCreateMetric={
                                            quickCreateItem
                                                ? openQuickCreate
                                                : undefined
                                        }
                                    />
                                }
                                data-testid={`tree-single-node-${label}`}
                            />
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
                /**
                 * Takes up space to the right, so it's OK to go fairly wide in the interest
                 * of readability.
                 */
                maw={340}
                className={`${styles.detailPreviewDropdown} ${previewClasses.previewDropdown}`}
                onClick={handleDropdownClick}
            >
                {isMissing ? (
                    `This field from '${item.table}' table is no longer available`
                ) : (
                    <ItemDetailPreview
                        sourceLabel={node.source?.label}
                        onViewDescription={onOpenDescriptionView}
                        description={description}
                        metricInfo={metricInfo}
                    />
                )}
            </HoverCard.Dropdown>
        </HoverCard>
    );
};

const TreeSingleNode = memo(TreeSingleNodeComponent);

TreeSingleNode.displayName = 'TreeSingleNode';

export default TreeSingleNode;
