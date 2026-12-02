import {
    applyDefaultTileTargets,
    isFilterLockedOnTab,
    type DashboardFilterableField,
    type DashboardFilterRule,
} from '@lightdash/common';
import { Popover, Tooltip } from '@mantine/core';
import { useDisclosure, useId } from '@mantine/hooks';
import { useCallback, useMemo, type FC } from 'react';
import { useUiStrings } from '../../../ee/providers/Embed/useUiStrings';
import useDashboardContext from '../../../providers/Dashboard/useDashboardContext';
import {
    selectActiveTab,
    selectDashboardTabs,
    selectDashboardTiles,
    useDashboardSelector,
} from '../../dashboard/store';
import FilterConfiguration from '../FilterConfiguration';
import { useFilterBarPopovers } from '../FilterRequirements/useFilterBarPopovers';
import { FilterPillButton } from './FilterPillButton';

const noop = () => {};

type Props = {
    isOrphaned: boolean;
    orphanedTooltip?: string;
    field: DashboardFilterableField | undefined;
    filterRule: DashboardFilterRule;
    triggerClassName?: string;
    dropdownClassName?: string;
    openPopoverId: string | undefined;
    onPopoverOpen: (popoverId: string) => void;
    onPopoverClose: () => void;
    onUpdate: (filter: DashboardFilterRule) => void;
    onRemove: () => void;
    /** The dashboard controls' pill, marked open with its popover (default false). */
    isPlain?: boolean;
    /** A first line in the pill's tables tooltip (default none). */
    tablesTooltipNote?: string;
};

const Filter: FC<Props> = ({
    isOrphaned,
    orphanedTooltip,
    field,
    filterRule,
    triggerClassName,
    dropdownClassName,
    openPopoverId,
    onPopoverOpen,
    onPopoverClose,
    onUpdate,
    onRemove,
    isPlain = false,
    tablesTooltipNote,
}) => {
    const popoverId = useId();

    const dashboard = useDashboardContext((c) => c.dashboard);
    const dashboardTiles = useDashboardSelector(selectDashboardTiles);
    const dashboardTabs = useDashboardSelector(selectDashboardTabs);
    const activeTab = useDashboardSelector(selectActiveTab);
    const activeTabUuid = activeTab?.uuid;
    const hasTabs = (dashboardTabs?.length ?? 0) > 0;
    const allFilterableFields = useDashboardContext(
        (c) => c.allFilterableFields,
    );
    const isLocked = isFilterLockedOnTab(filterRule, activeTabUuid, hasTabs);
    const disabled = useMemo(() => {
        // Wait for fields to be loaded unless is SQL column
        return !allFilterableFields && !filterRule.target.isSqlColumn;
    }, [allFilterableFields, filterRule]);
    const filterableFieldsByTileUuid = useDashboardContext(
        (c) => c.filterableFieldsByTileUuid,
    );

    const isPopoverOpen = openPopoverId === popoverId;

    const [isSubPopoverOpen, { close: closeSubPopover, open: openSubPopover }] =
        useDisclosure();

    const defaultFilterRule = useMemo(() => {
        if (filterableFieldsByTileUuid && field) {
            return applyDefaultTileTargets(
                filterRule,
                field,
                filterableFieldsByTileUuid,
            );
        } else {
            return filterRule;
        }
    }, [filterableFieldsByTileUuid, field, filterRule]);

    // Only used by active filters
    const originalFilterRule = useMemo(() => {
        if (!dashboard) return;

        return dashboard.filters.dimensions.find(
            (item) => item.id === filterRule.id,
        );
    }, [dashboard, filterRule]);

    const getUiString = useUiStrings();

    const handleClose = useCallback(() => {
        if (isPopoverOpen) onPopoverClose();
        closeSubPopover();
    }, [isPopoverOpen, onPopoverClose, closeSubPopover]);

    const handleSaveChanges = useCallback(
        (newRule: DashboardFilterRule) => {
            onUpdate(newRule);
            handleClose();
        },
        [onUpdate, handleClose],
    );

    const filterBarPopovers = useFilterBarPopovers();
    const handleEditRequirementRules = useMemo(() => {
        if (!filterBarPopovers) return undefined;
        return () => {
            handleClose();
            filterBarPopovers.openRulesPopover();
        };
    }, [filterBarPopovers, handleClose]);

    return (
        <>
            <Popover
                position="bottom-start"
                trapFocus
                opened={isPopoverOpen}
                closeOnEscape={!isSubPopoverOpen}
                closeOnClickOutside={!isSubPopoverOpen}
                onClose={handleClose}
                onDismiss={!isSubPopoverOpen ? handleClose : undefined}
                disabled={disabled}
                transitionProps={{ transition: 'pop-top-left' }}
                withArrow
                offset={1}
                arrowOffset={14}
                classNames={{ dropdown: dropdownClassName }}
            >
                <Popover.Target>
                    <Tooltip
                        fz="xs"
                        label={
                            orphanedTooltip ??
                            getUiString('filters.notAppliedToAnyTiles')
                        }
                        disabled={!isOrphaned}
                        maw={300}
                    >
                        <FilterPillButton
                            field={field}
                            filterRule={filterRule}
                            isOrphaned={isOrphaned}
                            isTemporary
                            isDraggable={false}
                            isLocked={isLocked}
                            lockLabel={null}
                            onLockToggle={noop}
                            readOnlyLockLabel={null}
                            onRemove={onRemove}
                            isTablesTooltipDisabled={isPopoverOpen}
                            tablesTooltipNote={tablesTooltipNote}
                            triggerClassName={triggerClassName}
                            isPlain={isPlain}
                            data-open={(isPlain && isPopoverOpen) || undefined}
                            onClick={() => {
                                if (isPopoverOpen) {
                                    handleClose();
                                } else {
                                    onPopoverOpen(popoverId);
                                }
                            }}
                        />
                    </Tooltip>
                </Popover.Target>

                <Popover.Dropdown>
                    {dashboardTiles && (
                        <FilterConfiguration
                            field={field}
                            tiles={dashboardTiles}
                            tabs={dashboardTabs}
                            originalFilterRule={originalFilterRule}
                            availableTileFilters={
                                filterableFieldsByTileUuid ?? {}
                            }
                            defaultFilterRule={defaultFilterRule}
                            onSave={handleSaveChanges}
                            onEditRequirementRules={handleEditRequirementRules}
                            popoverProps={{
                                onOpen: openSubPopover,
                                onClose: closeSubPopover,
                            }}
                        />
                    )}
                </Popover.Dropdown>
            </Popover>
        </>
    );
};

export default Filter;
