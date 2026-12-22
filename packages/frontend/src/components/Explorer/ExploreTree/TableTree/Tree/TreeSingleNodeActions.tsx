import {
    DimensionType,
    friendlyName,
    getCustomDimensionWriteBackError,
    getCustomMetricType,
    getItemId,
    isAdditionalMetric,
    isAggregateMetricType,
    isCustomDimension,
    isCustomSqlDimension,
    isDimension,
    isFilterableField,
    isMetric,
    type MetricType,
    type AdditionalMetric,
    type CustomDimension,
    type Dimension,
    type FilterableField,
    type Metric,
} from '@lightdash/common';
import { Box, Menu, type MenuProps, ActionIcon, Tooltip } from '@mantine/core';
import {
    IconCode,
    IconCopy,
    IconDots,
    IconEdit,
    IconFilter,
    IconSparkles,
    IconTrash,
} from '@tabler/icons-react';
import { useMemo, type FC } from 'react';
import { v4 as uuidv4 } from 'uuid';
import {
    explorerActions,
    selectSavedChart,
    selectTableName,
    useExplorerDispatch,
    useExplorerSelector,
} from '../../../../../features/explorer/store';
import {
    isFilterableOnLiveSource,
    useApiSourceExplore,
} from '../../../../../features/liveSources/apiSourceExplore';
import useToaster from '../../../../../hooks/toaster/useToaster';
import { useFilteredFields } from '../../../../../hooks/useFilters';
import { useProjectUuid } from '../../../../../hooks/useProjectUuid';
import { useCannotAuthorCustomSql } from '../../../../../hooks/user/useCannotAuthorCustomSql';
import useApp from '../../../../../providers/App/useApp';
import { useRequestRegistryMetricDelete } from '../../../../../providers/Explorer/useIsModalHosted';
import useTracking from '../../../../../providers/Tracking/useTracking';
import { EventName } from '../../../../../types/Events';
import MantineIcon from '../../../../common/MantineIcon';
import { useCustomMetricSourceId } from '../../CustomMetricSourceContext';
import { useFieldFilterTarget } from '../../FieldFilterTargetContext';

type Props = {
    item: Metric | Dimension | AdditionalMetric | CustomDimension;
    isHovered: boolean;
    isSelected: boolean;
    hasDescription: boolean;
    isOpened: MenuProps['opened'];
    onMenuChange: MenuProps['onChange'];
    onViewDescription: () => void;
    onAddFilter?: (field: FilterableField) => void;
    /** Quick-create a metric from a dimension in place; falls back to the modal */
    onQuickCreateMetric?: (type: MetricType) => void;
    basicActionsOnly?: boolean;
    /** Registry metrics stay basicActionsOnly but keep the edit entry point */
    allowRegistryEdit?: boolean;
};

const TreeSingleNodeActions: FC<Props> = ({
    item,
    isHovered,
    isSelected,
    isOpened,
    onMenuChange,
    hasDescription,
    onViewDescription,
    onAddFilter,
    onQuickCreateMetric,
    basicActionsOnly = false,
    allowRegistryEdit = false,
}) => {
    const projectUuid = useProjectUuid();
    const cannotAuthorCustomSql = useCannotAuthorCustomSql(projectUuid);
    const savedChart = useExplorerSelector(selectSavedChart);
    const apiSource = useApiSourceExplore(useExplorerSelector(selectTableName));
    const { user } = useApp();
    const { showToastSuccess } = useToaster();
    const { addFilter } = useFilteredFields();
    const { track } = useTracking();

    const dispatch = useExplorerDispatch();
    const customMetricSourceId = useCustomMetricSourceId();
    const filterTarget = useFieldFilterTarget();
    const customDimensionWriteBackError = isCustomDimension(item)
        ? getCustomDimensionWriteBackError(item)
        : null;
    const customMetrics = useMemo(() => {
        if (isCustomSqlDimension(item)) {
            return getCustomMetricType(item.dimensionType);
        }
        return isDimension(item) ? getCustomMetricType(item.type) : [];
    }, [item]);

    const requestRegistryMetricDelete = useRequestRegistryMetricDelete();

    const duplicateCustomMetric = (customMetric: AdditionalMetric) => {
        const newDeepCopyItem = JSON.parse(JSON.stringify(customMetric));
        let newId = uuidv4();
        let newIdSubstring = newId.replace(/-/g, '').substring(0, 16);
        let currentName = newDeepCopyItem.name;
        const pattern = '_8id9_';
        const patternIndex = currentName.indexOf(pattern);
        if (patternIndex !== -1) {
            currentName =
                currentName.substring(0, patternIndex + pattern.length) +
                newIdSubstring;
        } else {
            currentName = currentName + pattern + newIdSubstring;
        }
        newDeepCopyItem.label = 'Copy ' + newDeepCopyItem.label;
        newDeepCopyItem.uuid = newId;
        newDeepCopyItem.name = currentName;
        dispatch(explorerActions.addAdditionalMetric(newDeepCopyItem));
    };
    const duplicateCustomDimension = (customDimension: CustomDimension) => {
        const newDeepCopyItem = JSON.parse(JSON.stringify(customDimension));
        let newIdSubstring = uuidv4().replace(/-/g, '').substring(0, 16);
        let currentId = newDeepCopyItem.id;
        const pattern = '_8id9_';
        const patternIndex = currentId.indexOf(pattern);
        if (patternIndex !== -1) {
            currentId =
                currentId.substring(0, patternIndex + pattern.length) +
                newIdSubstring;
        } else {
            currentId = currentId + pattern + newIdSubstring;
        }
        newDeepCopyItem.name = 'Copy ' + newDeepCopyItem.name;
        newDeepCopyItem.id = currentId;
        dispatch(explorerActions.addCustomDimension(newDeepCopyItem));
    };
    return isHovered || isSelected || isOpened ? (
        <Menu
            withArrow
            position="bottom-end"
            arrowOffset={12}
            offset={-4}
            opened={isOpened}
            onChange={onMenuChange}
        >
            <Menu.Dropdown>
                {!isAdditionalMetric(item) &&
                isFilterableField(item) &&
                isFilterableOnLiveSource(apiSource, item) ? (
                    <Menu.Item
                        component="button"
                        leftSection={<MantineIcon icon={IconFilter} />}
                        onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();

                            track({
                                name: EventName.ADD_FILTER_CLICKED,
                            });
                            if (onAddFilter) {
                                onAddFilter(item);
                            } else if (filterTarget) {
                                filterTarget.addFilter(item);
                            } else {
                                addFilter(item, undefined);
                            }
                        }}
                    >
                        Add filter
                    </Menu.Item>
                ) : null}

                {!basicActionsOnly &&
                isMetric(item) &&
                isAggregateMetricType(item.type) ? (
                    <Menu.Item
                        component="button"
                        leftSection={<MantineIcon icon={IconCopy} />}
                        onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            track({
                                name: EventName.ADD_CUSTOM_METRIC_CLICKED,
                            });
                            dispatch(
                                explorerActions.toggleAdditionalMetricModal({
                                    type: item.type,
                                    item,
                                    isEditing: false,
                                    mergeSourceId: customMetricSourceId,
                                }),
                            );
                        }}
                    >
                        Create custom metric
                    </Menu.Item>
                ) : null}

                {(!basicActionsOnly || allowRegistryEdit) &&
                isAdditionalMetric(item) ? (
                    <Menu.Item
                        component="button"
                        leftSection={<MantineIcon icon={IconEdit} />}
                        onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            dispatch(
                                explorerActions.toggleAdditionalMetricModal({
                                    type: item.type,
                                    item,
                                    isEditing: true,
                                }),
                            );
                        }}
                    >
                        Edit custom metric
                    </Menu.Item>
                ) : null}

                {allowRegistryEdit && isAdditionalMetric(item) ? (
                    <Menu.Item
                        component="button"
                        color="red"
                        leftSection={<MantineIcon icon={IconTrash} />}
                        onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            requestRegistryMetricDelete?.(item);
                        }}
                    >
                        Delete custom metric
                    </Menu.Item>
                ) : null}

                {!basicActionsOnly && isAdditionalMetric(item) ? (
                    <>
                        <Menu.Item
                            component="button"
                            leftSection={<MantineIcon icon={IconCopy} />}
                            onClick={(
                                e: React.MouseEvent<HTMLButtonElement>,
                            ) => {
                                e.stopPropagation();
                                duplicateCustomMetric(item);
                                track({
                                    name: EventName.ADD_CUSTOM_METRIC_CLICKED,
                                });
                                showToastSuccess({
                                    title: 'Copy of Custom metric added successfully',
                                });
                            }}
                        >
                            Duplicate custom metric
                        </Menu.Item>

                        {/* Write-back requires a base dimension column to attach the metric to in YAML */}
                        {item.baseDimensionName ? (
                            <Menu.Item
                                component="button"
                                leftSection={<MantineIcon icon={IconCode} />}
                                onClick={(
                                    e: React.MouseEvent<HTMLButtonElement>,
                                ) => {
                                    e.stopPropagation();
                                    if (
                                        projectUuid &&
                                        user.data?.organizationUuid
                                    ) {
                                        track({
                                            name: EventName.WRITE_BACK_FROM_CUSTOM_METRIC_CLICKED,
                                            properties: {
                                                userId: user.data.userUuid,
                                                projectId: projectUuid,
                                                organizationId:
                                                    user.data.organizationUuid,
                                                customMetricsCount: 1,
                                            },
                                        });
                                    }
                                    dispatch(
                                        explorerActions.toggleWriteBackModal({
                                            items: [item],
                                        }),
                                    );
                                }}
                            >
                                Write back to project
                            </Menu.Item>
                        ) : null}

                        <Menu.Item
                            color="red"
                            key="custommetric"
                            component="button"
                            leftSection={<MantineIcon icon={IconTrash} />}
                            onClick={(
                                e: React.MouseEvent<HTMLButtonElement>,
                            ) => {
                                e.stopPropagation();

                                track({
                                    name: EventName.REMOVE_CUSTOM_METRIC_CLICKED,
                                });
                                dispatch(
                                    explorerActions.removeAdditionalMetric(
                                        getItemId(item),
                                    ),
                                );
                            }}
                        >
                            Delete custom metric
                        </Menu.Item>
                    </>
                ) : null}

                {hasDescription && (
                    <Menu.Item
                        component="button"
                        leftSection={<MantineIcon icon={IconDots} />}
                        onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            onViewDescription();
                        }}
                    >
                        View description
                    </Menu.Item>
                )}

                {!basicActionsOnly && isCustomDimension(item) && (
                    <>
                        {!(
                            isCustomSqlDimension(item) && cannotAuthorCustomSql
                        ) && (
                            <>
                                <Menu.Item
                                    component="button"
                                    leftSection={
                                        <MantineIcon icon={IconEdit} />
                                    }
                                    onClick={(
                                        e: React.MouseEvent<HTMLButtonElement>,
                                    ) => {
                                        e.stopPropagation();
                                        dispatch(
                                            explorerActions.toggleCustomDimensionModal(
                                                {
                                                    item,
                                                    isEditing: true,
                                                },
                                            ),
                                        );
                                    }}
                                >
                                    Edit custom dimension
                                </Menu.Item>
                                <Menu.Item
                                    component="button"
                                    leftSection={
                                        <MantineIcon icon={IconCopy} />
                                    }
                                    onClick={(
                                        e: React.MouseEvent<HTMLButtonElement>,
                                    ) => {
                                        e.stopPropagation();
                                        duplicateCustomDimension(item);
                                        track({
                                            name: EventName.ADD_CUSTOM_DIMENSION_CLICKED,
                                        });
                                        showToastSuccess({
                                            title: 'Copy of Custom Dimension added successfully',
                                        });
                                    }}
                                >
                                    Duplicate custom dimension
                                </Menu.Item>
                                {!cannotAuthorCustomSql && (
                                    <Tooltip
                                        label={customDimensionWriteBackError}
                                        disabled={
                                            !customDimensionWriteBackError
                                        }
                                    >
                                        <Box component="span">
                                            <Menu.Item
                                                component="button"
                                                disabled={
                                                    !!customDimensionWriteBackError
                                                }
                                                leftSection={
                                                    <MantineIcon
                                                        icon={IconCode}
                                                    />
                                                }
                                                onClick={(
                                                    e: React.MouseEvent<HTMLButtonElement>,
                                                ) => {
                                                    e.stopPropagation();
                                                    if (
                                                        customDimensionWriteBackError
                                                    )
                                                        return;
                                                    if (
                                                        projectUuid &&
                                                        user.data
                                                            ?.organizationUuid
                                                    ) {
                                                        track({
                                                            name: EventName.WRITE_BACK_FROM_CUSTOM_DIMENSION_CLICKED,
                                                            properties: {
                                                                userId: user
                                                                    .data
                                                                    .userUuid,
                                                                projectId:
                                                                    projectUuid,
                                                                organizationId:
                                                                    user.data
                                                                        .organizationUuid,
                                                                customDimensionsCount: 1,
                                                            },
                                                        });
                                                    }

                                                    dispatch(
                                                        explorerActions.toggleWriteBackModal(
                                                            {
                                                                items: [item],
                                                            },
                                                        ),
                                                    );
                                                }}
                                            >
                                                Write back to project
                                            </Menu.Item>
                                        </Box>
                                    </Tooltip>
                                )}
                            </>
                        )}

                        {!(
                            isCustomSqlDimension(item) &&
                            cannotAuthorCustomSql &&
                            !!savedChart
                        ) && (
                            <Menu.Item
                                color="red"
                                component="button"
                                leftSection={<MantineIcon icon={IconTrash} />}
                                onClick={(
                                    e: React.MouseEvent<HTMLButtonElement>,
                                ) => {
                                    e.stopPropagation();
                                    dispatch(
                                        explorerActions.removeCustomDimension(
                                            getItemId(item),
                                        ),
                                    );
                                }}
                            >
                                Delete custom dimension
                            </Menu.Item>
                        )}
                    </>
                )}

                {!basicActionsOnly &&
                customMetrics.length > 0 &&
                (isDimension(item) || isCustomSqlDimension(item)) ? (
                    <>
                        <Menu.Divider />

                        <Menu.Label>Add custom metrics</Menu.Label>
                        {customMetrics.map((metric) => (
                            <Menu.Item
                                key={metric}
                                role="menuitem"
                                component="button"
                                onClick={(
                                    e: React.MouseEvent<HTMLButtonElement>,
                                ) => {
                                    e.stopPropagation();

                                    if (onQuickCreateMetric) {
                                        onQuickCreateMetric(metric);
                                    } else {
                                        dispatch(
                                            explorerActions.toggleAdditionalMetricModal(
                                                {
                                                    type: metric,
                                                    item,
                                                    isEditing: false,
                                                    mergeSourceId:
                                                        customMetricSourceId,
                                                },
                                            ),
                                        );
                                    }

                                    track({
                                        name: EventName.ADD_CUSTOM_METRIC_CLICKED,
                                    });
                                }}
                            >
                                {friendlyName(metric)}
                            </Menu.Item>
                        ))}
                    </>
                ) : null}

                {!basicActionsOnly &&
                isDimension(item) &&
                (item.type === DimensionType.NUMBER ||
                    item.type === DimensionType.STRING) ? (
                    <>
                        <Menu.Divider />
                        <Menu.Item
                            component="button"
                            leftSection={<MantineIcon icon={IconSparkles} />}
                            onClick={(
                                e: React.MouseEvent<HTMLButtonElement>,
                            ) => {
                                e.stopPropagation();

                                track({
                                    name: EventName.ADD_CUSTOM_DIMENSION_CLICKED,
                                });
                                dispatch(
                                    explorerActions.toggleCustomDimensionModal({
                                        item,
                                        isEditing: false,
                                        mergeSourceId: customMetricSourceId,
                                    }),
                                );
                            }}
                        >
                            Add custom dimensions
                        </Menu.Item>
                    </>
                ) : null}
            </Menu.Dropdown>

            {/* prevents bubbling of click event to NavLink */}
            <Box
                component="div"
                onClick={(e: React.MouseEvent<HTMLDivElement>) => {
                    e.stopPropagation();
                    e.preventDefault();
                }}
            >
                <Menu.Target>
                    <Tooltip
                        openDelay={500}
                        position="top"
                        label="View options"
                        disabled={isOpened}
                    >
                        <ActionIcon
                            aria-label="View options"
                            variant="transparent"
                        >
                            <MantineIcon
                                icon={IconDots}
                                color={isOpened ? 'black' : undefined}
                            />
                        </ActionIcon>
                    </Tooltip>
                </Menu.Target>
            </Box>
        </Menu>
    ) : (
        <Box w={28} />
    );
};

export default TreeSingleNodeActions;
