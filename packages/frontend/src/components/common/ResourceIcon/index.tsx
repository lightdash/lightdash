import {
    assertUnreachable,
    ChartKind,
    ResourceViewItemType,
    type ChartTypeIcon,
    type ContentVerificationInfo,
    type ResourceViewItem,
} from '@lightdash/common';
import {
    Box,
    Indicator,
    Tooltip,
    type IndicatorProps,
    type TooltipProps,
} from '@mantine/core';
import {
    IconCircleCheckFilled,
    type Icon as TablerIconType,
} from '@tabler/icons-react';
import { useRef, useState, type FC, type ReactNode } from 'react';
import { getChartTypeIcon } from '../../../features/chartTypes/utils/chartTypeIcons';
import {
    DashboardIcon,
    DataAppIcon,
    DocumentIcon,
    SpaceIcon,
} from '../ContentIcons';
import MantineIcon, { type MantineIconProps } from '../MantineIcon';
import classes from './ResourceIcon.module.css';
import { getChartIcon } from './utils';

interface ResourceIconProps {
    item: ResourceViewItem;
}

interface ContentIconProps extends MantineIconProps {
    color: string;
    icon: TablerIconType;
}

/** A content type icon as lists, cards and pickers draw it: bare, tinted with its own colour. */
export const ContentIcon: FC<ContentIconProps> = ({
    color,
    icon,
    size = 'lg',
    ...mantineIconProps
}) => (
    <Box className={classes.contentIcon}>
        <MantineIcon
            icon={icon}
            color={color}
            fill={color}
            fillOpacity={0.1}
            size={size}
            strokeWidth={1.6}
            {...mantineIconProps}
        />
    </Box>
);

export const ChartIcon: FC<{
    chartKind: ChartKind | undefined;
    /** The icon chosen for the chart's custom chart type; null draws the chart kind's own icon. */
    chartTypeIcon: ChartTypeIcon | null;
    color?: string;
}> = ({ chartKind, chartTypeIcon, color }) => (
    <ContentIcon
        icon={
            chartTypeIcon
                ? getChartTypeIcon(chartTypeIcon)
                : getChartIcon(chartKind)
        }
        color={color ?? 'blue.6'}
        className={
            chartKind === ChartKind.HORIZONTAL_BAR ? classes.rotated : undefined
        }
    />
);

export const ResourceIcon: FC<ResourceIconProps> = ({ item }) => {
    switch (item.type) {
        case ResourceViewItemType.DASHBOARD:
            return <ContentIcon icon={DashboardIcon} color="green.6" />;
        case ResourceViewItemType.SPACE:
            return <ContentIcon icon={SpaceIcon} color="violet.6" />;
        case ResourceViewItemType.CHART:
            return (
                <ChartIcon
                    chartKind={item.data.chartKind}
                    chartTypeIcon={item.data.chartTypeIcon}
                />
            );
        case ResourceViewItemType.COMPOSER_CHART:
            return (
                <ChartIcon
                    chartKind={item.data.chartKind}
                    chartTypeIcon={null}
                />
            );
        case ResourceViewItemType.DATA_APP:
            return <ContentIcon icon={DataAppIcon} color="orange.6" />;
        case ResourceViewItemType.DOCUMENT:
            return <ContentIcon icon={DocumentIcon} color="dimmed" />;
        default:
            return assertUnreachable(item, 'Resource type not supported');
    }
};

export const ResourceIndicator: FC<
    React.PropsWithChildren<
        {
            tooltipLabel: ReactNode;
            iconProps: MantineIconProps;
            tooltipProps: Partial<TooltipProps>;
        } & Pick<IndicatorProps, 'disabled'>
    >
> = ({ disabled, tooltipLabel, iconProps, tooltipProps, children }) => {
    // NOTE: Control the Tooltip visibility manually to allow hovering on Label.
    const [opened, setOpened] = useState(false);
    const [isHovering, setIsHovering] = useState(false);
    const closeTimeoutId = useRef<number | undefined>(undefined);

    const handleMouseEnter = () => {
        clearTimeout(closeTimeoutId.current);
        setOpened(true);
    };

    const handleMouseLeave = () => {
        // NOTE: Provide similar delay as Tooltip component
        closeTimeoutId.current = window.setTimeout(() => {
            setOpened(false);
        }, 100);
    };

    const handleLabelMouseEnter = () => {
        setIsHovering(true);
        clearTimeout(closeTimeoutId.current);
    };

    const handleLabelMouseLeave = () => {
        setIsHovering(false);
        // NOTE: Provide similar delay as Tooltip component
        closeTimeoutId.current = window.setTimeout(() => {
            setOpened(false);
        }, 100);
    };

    return (
        <Indicator
            disabled={disabled}
            position="bottom-end"
            color="transparent"
            label={
                <Tooltip
                    {...tooltipProps}
                    className={classes.tooltipPointerEvents}
                    label={
                        <div
                            onMouseEnter={handleLabelMouseEnter}
                            onMouseLeave={handleLabelMouseLeave}
                        >
                            {tooltipLabel}
                        </div>
                    }
                    opened={opened || isHovering}
                >
                    <MantineIcon
                        icon={iconProps.icon}
                        size={14}
                        onMouseEnter={handleMouseEnter}
                        onMouseLeave={handleMouseLeave}
                        color={iconProps.color}
                        fill={iconProps.color}
                        fillOpacity={0.15}
                        strokeWidth={1.2}
                        opacity={0.65}
                    />
                </Tooltip>
            }
        >
            {children}
        </Indicator>
    );
};

/** The resource icon, wrapped in a verified badge when the content is verified. */
export const VerifiedResourceIcon: FC<{
    item: ResourceViewItem;
    verification: ContentVerificationInfo | null;
}> = ({ item, verification }) => {
    if (!verification) return <ResourceIcon item={item} />;
    return (
        <ResourceIndicator
            iconProps={{ icon: IconCircleCheckFilled, color: 'green.6' }}
            tooltipProps={{
                maw: 300,
                withinPortal: true,
                multiline: true,
                offset: -2,
                position: 'bottom',
            }}
            tooltipLabel={
                <>
                    Verified by {verification.verifiedBy.firstName}{' '}
                    {verification.verifiedBy.lastName} on{' '}
                    {new Date(verification.verifiedAt).toLocaleDateString()}
                </>
            }
        >
            <ResourceIcon item={item} />
        </ResourceIndicator>
    );
};
