import {
    isValuelessDashboardFilterRule,
    type DashboardFilterableField,
    type DashboardFilterRule,
} from '@lightdash/common';
import { ActionIcon, Button, Group, Tooltip } from '@mantine/core';
import {
    IconAsterisk,
    IconLock,
    IconLockOpen,
    IconX,
} from '@tabler/icons-react';
import {
    forwardRef,
    useId,
    useMemo,
    type ComponentPropsWithoutRef,
    type MouseEvent,
    type ReactNode,
} from 'react';
import FieldIcon from '../../../components/common/Filters/FieldIcon';
import MantineIcon from '../../../components/common/MantineIcon';
import { getFieldColor } from '../../../utils/fieldColors';
import { useFilterChipRequirementState } from '../FilterRequirements/useFilterChipRequirementState';
import classes from './Filter.module.css';
import { showsComposedFilterValue } from './filterLabels';
import { FilterRuleLabel } from './FilterRuleLabel';
import { getTruncatedValuesDisplay } from './utils';

type Props = Omit<
    ComponentPropsWithoutRef<'button'>,
    'children' | 'onClick' | 'color'
> & {
    field: DashboardFilterableField | undefined;
    filterRule: DashboardFilterRule;
    isOrphaned: boolean;
    isTemporary: boolean;
    isLocked: boolean;
    /** The lock action's label; null leaves the action out. */
    lockLabel: string | null;
    onLockToggle: (e: MouseEvent) => void;
    /** Shows the lock at all times, so hovering never widens the pill; default false. */
    isLockSpaceReserved?: boolean;
    /** Keeps the lock in place but hidden and inert; default false. */
    areActionsHidden?: boolean;
    /** The label of the read-only lock icon; null leaves it out. */
    readOnlyLockLabel: string | null;
    /** Null leaves the X out. */
    onRemove: ((e: MouseEvent) => void) | null;
    /** Names the X and gives it a tooltip; default: neither. */
    removeLabel?: string;
    isTablesTooltipDisabled: boolean;
    /** A first line in the tables tooltip (default none). */
    tablesTooltipNote?: string;
    triggerClassName?: string;
    /** Shown in place of the field icon (default: the field's icon). */
    fieldIconOverride?: ReactNode;
    onClick: (event: MouseEvent<HTMLButtonElement>) => void;
};

// The pill of a dashboard filter on the filter bar: muted when not in effect,
// a bold value when in effect, dashed when temporary, an asterisk on the left
// when required with no value
export const FilterPillButton = forwardRef<HTMLButtonElement, Props>(
    (
        {
            field,
            filterRule,
            isOrphaned,
            isTemporary,
            isLocked,
            lockLabel,
            onLockToggle,
            isLockSpaceReserved = false,
            areActionsHidden = false,
            readOnlyLockLabel,
            onRemove,
            removeLabel,
            isTablesTooltipDisabled,
            tablesTooltipNote,
            triggerClassName,
            fieldIconOverride,
            className,
            onClick,
            ...others
        },
        ref,
    ) => {
        const showsComposedValue = useMemo(
            () =>
                showsComposedFilterValue(
                    field?.type,
                    filterRule.target.fallbackType,
                ),
            [field?.type, filterRule.target.fallbackType],
        );

        // Truncated values display - show max 2 values with "+N" badge
        const truncatedValuesDisplay = useMemo(
            () =>
                getTruncatedValuesDisplay(
                    filterRule.values,
                    showsComposedValue,
                    filterRule.operator,
                ),
            [filterRule.values, filterRule.operator, showsComposedValue],
        );

        const { isRequirementUnmet, requirementTooltip } =
            useFilterChipRequirementState(filterRule);

        // Same predicate as requirement checks, so a pill is never both active
        // and unmet; a pill that reaches no tile changes no result either
        const isInEffect =
            !isValuelessDashboardFilterRule(filterRule) && !isOrphaned;
        const statusColor =
            isInEffect && field ? getFieldColor(field) : 'dimmed';
        // A locked pill shows only its lock: no viewer can set it
        const hasRequiredMark =
            isRequirementUnmet && !isLocked && readOnlyLockLabel === null;
        const requiredMarkId = useId();

        const removeAction = onRemove && (
            <ActionIcon
                onClick={onRemove}
                size="xs"
                radius="xl"
                className={classes.pillAction}
                aria-label={removeLabel}
            >
                <MantineIcon size="sm" icon={IconX} />
            </ActionIcon>
        );

        return (
            <Button
                ref={ref}
                {...others}
                // The mark is not read in the name: the pill describes itself by it
                aria-describedby={hasRequiredMark ? requiredMarkId : undefined}
                data-dashboard-filter-control
                data-in-effect={isInEffect || undefined}
                data-temporary={isTemporary || undefined}
                pos="relative"
                size="xs"
                variant="default"
                classNames={{
                    label: classes.label,
                    root: triggerClassName,
                }}
                className={`${classes.button} ${classes.plain}${
                    className ? ` ${className}` : ''
                }`}
                pr={truncatedValuesDisplay.hasMore ? 6 : undefined}
                leftSection={
                    (hasRequiredMark || field || fieldIconOverride) && (
                        <Group gap={4} wrap="nowrap">
                            {hasRequiredMark && (
                                <Tooltip fz="xs" label={requirementTooltip}>
                                    <span
                                        className={classes.lockSlotActive}
                                        data-requirement-icon
                                        data-own-tooltip
                                        aria-hidden
                                    >
                                        <span id={requiredMarkId} hidden>
                                            {requirementTooltip}
                                        </span>
                                        <MantineIcon
                                            size="sm"
                                            icon={IconAsterisk}
                                            color="dimmed"
                                            className={classes.statusIcon}
                                        />
                                    </span>
                                </Tooltip>
                            )}
                            {fieldIconOverride ??
                                (field && (
                                    <FieldIcon
                                        item={field}
                                        size="sm"
                                        color={statusColor}
                                        className={classes.statusIcon}
                                    />
                                ))}
                        </Group>
                    )
                }
                rightSection={
                    <Group gap={2} wrap="nowrap">
                        {lockLabel !== null && (
                            <span
                                className={`${
                                    isLocked
                                        ? classes.lockSlotActive
                                        : classes.lockSlot
                                }${areActionsHidden ? ` ${classes.hiddenAction}` : ''}`}
                                data-reserved={isLockSpaceReserved || undefined}
                                data-own-tooltip
                                inert={areActionsHidden || undefined}
                            >
                                <Tooltip fz="xs" label={lockLabel}>
                                    <ActionIcon
                                        onClick={onLockToggle}
                                        size="xs"
                                        radius="xl"
                                        className={classes.pillAction}
                                        aria-label={lockLabel}
                                    >
                                        <MantineIcon
                                            size="sm"
                                            icon={
                                                isLocked
                                                    ? IconLock
                                                    : IconLockOpen
                                            }
                                            color={
                                                isLocked
                                                    ? statusColor
                                                    : undefined
                                            }
                                            className={classes.statusIcon}
                                        />
                                    </ActionIcon>
                                </Tooltip>
                            </span>
                        )}
                        {readOnlyLockLabel !== null && (
                            <span
                                className={classes.lockSlotActive}
                                aria-label={readOnlyLockLabel}
                            >
                                <MantineIcon
                                    size="sm"
                                    icon={IconLock}
                                    color={statusColor}
                                    className={classes.statusIcon}
                                />
                            </span>
                        )}
                        {removeAction &&
                            (removeLabel ? (
                                <Tooltip fz="xs" label={removeLabel}>
                                    {removeAction}
                                </Tooltip>
                            ) : (
                                removeAction
                            ))}
                    </Group>
                }
                onClick={onClick}
            >
                <FilterRuleLabel
                    filterRule={filterRule}
                    field={field}
                    truncatedValuesDisplay={truncatedValuesDisplay}
                    isTablesTooltipDisabled={isTablesTooltipDisabled}
                    tooltipNote={tablesTooltipNote}
                />
            </Button>
        );
    },
);
FilterPillButton.displayName = 'FilterPillButton';
