import { Button, Divider, Group, Text, Tooltip } from '@mantine/core';
import { IconEye, IconEyeOff, IconRotate2 } from '@tabler/icons-react';
import clsx from 'clsx';
import { useMemo, type FC, type ReactNode } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import { useUiStrings } from '../../ee/providers/Embed/useUiStrings';
import useDashboardContext from '../../providers/Dashboard/useDashboardContext';
import {
    selectHaveFiltersChanged,
    selectIsAddFilterDisabled,
    selectSqlChartTilesMetadata,
    useDashboardSelector,
    useHasDashboardTemporaryFilters,
} from '../dashboard/store';
import classes from './AddFilterButton.module.css';

type Props = {
    isEditMode: boolean;
    onAdd: () => void;
    onResetDashboardFilters: () => void;
    /** Public class contract hook — set only by embed wrappers, never in the main app. */
    triggerClassName?: string;
    /**
     * Overrides the view-mode tooltip on the trigger button. Pass `null` to
     * hide it entirely. Defaults to the app's "edit mode" copy.
     */
    unsavedFiltersTooltip?: string | null;
    /** Shown in place of the edit-mode eye (default: the eye). */
    editModeAction?: ReactNode;
    /** The trigger's text (default: "Add filter"). */
    label?: string;
    /** Optional icon displayed before the trigger label. */
    leadingIcon?: ReactNode;
    /** The trigger opens a menu: whether it is open (default: no menu). */
    isMenuOpen?: boolean;
};

const AddFilterButton: FC<Props> = ({
    isEditMode,
    onAdd,
    onResetDashboardFilters,
    triggerClassName,
    unsavedFiltersTooltip,
    editModeAction,
    label,
    leadingIcon,
    isMenuOpen,
}) => {
    const getUiString = useUiStrings();
    const isAddFilterDisabled = useDashboardSelector(selectIsAddFilterDisabled);
    const setIsAddFilterDisabled = useDashboardContext(
        (c) => c.setIsAddFilterDisabled,
    );
    const allFilterableFields = useDashboardContext(
        (c) => c.allFilterableFields,
    );
    const sqlChartTilesMetadata = useDashboardSelector(
        selectSqlChartTilesMetadata,
    );
    const disabled = useMemo(() => {
        return (
            !allFilterableFields &&
            Object.keys(sqlChartTilesMetadata).length === 0
        );
    }, [allFilterableFields, sqlChartTilesMetadata]);
    const isLoadingDashboardFilters = useDashboardContext(
        (c) => c.isLoadingDashboardFilters,
    );
    const isFetchingDashboardFilters = useDashboardContext(
        (c) => c.isFetchingDashboardFilters,
    );

    const hasTemporaryFilters = useHasDashboardTemporaryFilters();
    const haveFiltersChanged =
        useDashboardSelector(selectHaveFiltersChanged) || hasTemporaryFilters;

    const setHaveFiltersChanged = useDashboardContext(
        (c) => c.setHaveFiltersChanged,
    );

    const showResetFiltersButton = !isEditMode && haveFiltersChanged;
    const hasAttachedButton = showResetFiltersButton || isEditMode;

    const tooltipLabel =
        unsavedFiltersTooltip === undefined ? (
            <Text fz="xs">
                Only filters added in{' '}
                <Text span fz="xs" fw={600}>
                    'edit'
                </Text>{' '}
                mode will be saved
            </Text>
        ) : unsavedFiltersTooltip === null ? null : (
            <Text fz="xs">{unsavedFiltersTooltip}</Text>
        );

    if (isAddFilterDisabled && !isEditMode) {
        if (showResetFiltersButton)
            return (
                <Tooltip label={getUiString('filters.resetAll')}>
                    <Button
                        data-dashboard-filter-control
                        aria-label={getUiString('filters.resetAll')}
                        size="xs"
                        variant="default"
                        color="gray"
                        onClick={() => {
                            setHaveFiltersChanged(false);
                            onResetDashboardFilters();
                        }}
                        radius={100}
                        className={classes.dashed}
                    >
                        <MantineIcon icon={IconRotate2} />
                    </Button>
                </Tooltip>
            );
        return null;
    }

    return (
        <Group gap={0} wrap="nowrap" data-filter-actions>
            <Tooltip
                disabled={isEditMode || tooltipLabel === null}
                position="top-start"
                offset={0}
                arrowOffset={16}
                label={tooltipLabel}
            >
                <Button
                    data-dashboard-filter-control
                    leftSection={leadingIcon}
                    className={clsx(
                        triggerClassName,
                        classes.dashed,
                        editModeAction && classes.splitBorder,
                        hasAttachedButton && classes.attachedLeft,
                    )}
                    size="xs"
                    variant="default"
                    radius={100}
                    disabled={disabled}
                    loading={
                        isLoadingDashboardFilters || isFetchingDashboardFilters
                    }
                    onClick={onAdd}
                    {...(isMenuOpen !== undefined && {
                        'aria-haspopup': 'menu',
                        'aria-expanded': isMenuOpen,
                    })}
                >
                    {label ?? getUiString('filters.addFilter')}
                </Button>
            </Tooltip>

            {isEditMode && (
                <>
                    <Divider orientation="vertical" />

                    {editModeAction ?? (
                        <Tooltip
                            label={
                                isAddFilterDisabled
                                    ? 'Hidden from viewers. Click to show.'
                                    : 'Visible to viewers. Click to hide.'
                            }
                        >
                            <Button
                                aria-label="Toggle filter visibility for viewers"
                                size="xs"
                                variant="default"
                                color="gray"
                                onClick={() =>
                                    setIsAddFilterDisabled(!isAddFilterDisabled)
                                }
                                className={classes.attachedRight}
                            >
                                <MantineIcon
                                    icon={
                                        isAddFilterDisabled
                                            ? IconEyeOff
                                            : IconEye
                                    }
                                />
                            </Button>
                        </Tooltip>
                    )}
                </>
            )}

            {showResetFiltersButton && (
                <>
                    <Divider orientation="vertical" />

                    <Tooltip label="Reset all filters">
                        <Button
                            aria-label="Reset all filters"
                            size="xs"
                            variant="default"
                            color="gray"
                            onClick={() => {
                                setHaveFiltersChanged(false);
                                onResetDashboardFilters();
                            }}
                            className={classes.attachedRight}
                        >
                            <MantineIcon icon={IconRotate2} />
                        </Button>
                    </Tooltip>
                </>
            )}
        </Group>
    );
};

export default AddFilterButton;
