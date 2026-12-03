import {
    getTileControl,
    interpolateUiString,
    isStandardDateGranularity,
    type DateGranularity,
} from '@lightdash/common';
import { Button, Group, Menu, Text, Tooltip } from '@mantine/core';
import {
    IconCalendarSearch,
    IconCheck,
    IconChevronDown,
    IconChevronUp,
} from '@tabler/icons-react';
import { clsx } from 'clsx';
import { useCallback, useMemo, useState, type FC } from 'react';
import MantineIcon from '../../../components/common/MantineIcon';
import { useUiStrings } from '../../../ee/providers/Embed/useUiStrings';
import useDashboardContext from '../../../providers/Dashboard/useDashboardContext';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import {
    selectAvailableCustomGranularities,
    selectChartZoomableFieldsByTileUuid,
    selectDateZoomGranularity,
    selectIsDateZoomDisabled,
    useDashboardDateZoomConfig,
    useDashboardDateZoomGranularities,
    useDashboardSelector,
} from '../../dashboard/store';
import { getGranularityLabel } from '../utils';
import styles from './DateZoom.module.css';

type ViewModeGranularityItemProps = {
    granularity: string;
    label: string;
    isActive: boolean;
    onSelect: (granularity: DateGranularity | string) => void;
};

const ViewModeGranularityItem: FC<ViewModeGranularityItemProps> = ({
    granularity,
    label,
    isActive,
    onSelect,
}) => (
    <Menu.Item
        fz="xs"
        // Walkthrough anchor, one granularity by its label.
        data-tour-anchor="zoom-option"
        data-tour-hint="Choose {value}"
        data-tour-value={label}
        onClick={() => onSelect(granularity)}
        disabled={isActive}
        rightSection={
            isActive ? <MantineIcon icon={IconCheck} size={14} /> : null
        }
    >
        {label}
    </Menu.Item>
);

type Props = {
    dropdownClassName?: string;
    /** The controls bar's quiet text button, as its editor's (default false: the bordered pill). */
    isQuiet?: boolean;
};

export const DateZoom: FC<Props> = ({ dropdownClassName, isQuiet = false }) => {
    const getUiString = useUiStrings();
    const [showOpenIcon, setShowOpenIcon] = useState(false);

    const dateZoomGranularity = useDashboardSelector(selectDateZoomGranularity);
    const setDateZoomGranularity = useDashboardContext(
        (c) => c.setDateZoomGranularity,
    );
    const isDateZoomDisabled = useDashboardSelector(selectIsDateZoomDisabled);
    const dateZoomGranularities = useDashboardDateZoomGranularities();
    const availableCustomGranularities = useDashboardSelector(
        selectAvailableCustomGranularities,
    );
    const { track } = useTracking();
    const dateZoomConfig = useDashboardDateZoomConfig();
    const chartZoomableFieldsByTileUuid = useDashboardSelector(
        selectChartZoomableFieldsByTileUuid,
    );

    // Charts the Default governs: date-zoomable tiles not claimed by a control.
    const defaultTileCount = useMemo(
        () =>
            Object.entries(chartZoomableFieldsByTileUuid)
                .filter(([, fields]) => fields.length > 0)
                .filter(([uuid]) => !getTileControl(dateZoomConfig, uuid))
                .length,
        [chartZoomableFieldsByTileUuid, dateZoomConfig],
    );

    const isDefaultInert = defaultTileCount === 0;
    const defaultTooltip =
        defaultTileCount === 0
            ? getUiString('dateZoom.noChartsUseDefault')
            : interpolateUiString(
                  getUiString(
                      defaultTileCount === 1
                          ? 'dateZoom.appliesToOneChart'
                          : 'dateZoom.appliesToManyCharts',
                  ),
                  { n: defaultTileCount },
              );

    const customGranularities = useMemo(
        () =>
            Object.keys(availableCustomGranularities)
                .filter((g) => !isStandardDateGranularity(g))
                .sort((a, b) => {
                    const labelA = getGranularityLabel(
                        a,
                        availableCustomGranularities,
                        getUiString,
                    );
                    const labelB = getGranularityLabel(
                        b,
                        availableCustomGranularities,
                        getUiString,
                    );
                    return labelA.localeCompare(labelB);
                }),
        [availableCustomGranularities, getUiString],
    );

    // View mode: enabled custom granularities, reusing the sorted order from customGranularities
    const enabledCustomGranularities = useMemo(
        () =>
            customGranularities.filter((g) =>
                dateZoomGranularities.includes(g),
            ),
        [customGranularities, dateZoomGranularities],
    );

    const handleSelectGranularity = useCallback(
        (granularity: DateGranularity | string) => {
            track({
                name: EventName.DATE_ZOOM_CLICKED,
                properties: { granularity },
            });
            setDateZoomGranularity(granularity);
        },
        [track, setDateZoomGranularity],
    );

    if (isDateZoomDisabled) {
        return null;
    }

    return (
        <Group gap="xs" wrap="nowrap">
            {/* Hide the inert Default from viewers; nothing falls through to it. */}
            {!isDefaultInert && (
                <Menu
                    withArrow
                    closeOnClickOutside
                    offset={1}
                    arrowOffset={14}
                    position="bottom-end"
                    classNames={{ dropdown: dropdownClassName }}
                    onOpen={() => setShowOpenIcon(true)}
                    onClose={() => setShowOpenIcon(false)}
                >
                    <Menu.Target>
                        <Tooltip
                            label={defaultTooltip}
                            disabled={!defaultTooltip}
                            position="bottom"
                        >
                            <Button
                                size="xs"
                                variant={isQuiet ? 'subtle' : 'default'}
                                color={isQuiet ? 'gray' : undefined}
                                classNames={{
                                    root: isQuiet
                                        ? undefined
                                        : clsx(
                                              styles.pill,
                                              dateZoomGranularity &&
                                                  styles.activeDateZoomButton,
                                          ),
                                }}
                                leftSection={
                                    isQuiet ? (
                                        <MantineIcon
                                            icon={IconCalendarSearch}
                                            color="dimmed"
                                        />
                                    ) : undefined
                                }
                                rightSection={
                                    <MantineIcon
                                        icon={
                                            showOpenIcon
                                                ? IconChevronUp
                                                : IconChevronDown
                                        }
                                        color={isQuiet ? 'dimmed' : undefined}
                                    />
                                }
                                // Walkthrough marker for view:Dashboard:
                                // reading a dashboard means opening it
                                // and re-zooming its charts without
                                // editing. See scripts/scope-tours.
                                data-tour-scope="view:Dashboard"
                                data-tour-step="2"
                                data-tour-route="/projects/:projectUuid/dashboards/:dashboardUuid/view"
                                data-tour-label="Open the date zoom"
                                data-tour-title="Open and read a dashboard"
                                data-tour-interactive="true"
                                data-tour-via='[data-tour-nav="browse"] >> [data-tour-nav="all-dashboards"] >> [data-tour-anchor="dashboard-row"][data-tour-value="Jaffle Shop overview"]'
                                data-tour-then='[data-tour-anchor="zoom-option"][data-tour-value="Month"]'
                                data-tour-docs="explore/dashboards/date-zoom.mdx#intro:1"
                            >
                                {isQuiet ? (
                                    // One text run, as the editor's button
                                    <Text span fz="xs">
                                        <Text span c="dimmed">
                                            {getUiString(
                                                'dateZoom.defaultZoom',
                                            )}{' '}
                                        </Text>
                                        {dateZoomGranularity && (
                                            <Text span fw={600}>
                                                {getGranularityLabel(
                                                    dateZoomGranularity,
                                                    availableCustomGranularities,
                                                    getUiString,
                                                )}
                                            </Text>
                                        )}
                                    </Text>
                                ) : (
                                    <Text span>
                                        <Text
                                            span
                                            fw={600}
                                            c={
                                                isDefaultInert
                                                    ? 'dimmed'
                                                    : undefined
                                            }
                                        >
                                            {getUiString(
                                                'dateZoom.defaultZoom',
                                            )}
                                        </Text>
                                        {dateZoomGranularity ? (
                                            <Text
                                                span
                                                fw={500}
                                                c={
                                                    isDefaultInert
                                                        ? 'dimmed'
                                                        : undefined
                                                }
                                            >
                                                {` · ${getGranularityLabel(
                                                    dateZoomGranularity,
                                                    availableCustomGranularities,
                                                    getUiString,
                                                )}`}
                                            </Text>
                                        ) : null}
                                    </Text>
                                )}
                            </Button>
                        </Tooltip>
                    </Menu.Target>
                    <Menu.Dropdown>
                        <>
                            <Tooltip
                                label={getUiString('dateZoom.viewModeTooltip')}
                                position="left"
                                maw={200}
                            >
                                <Menu.Item
                                    fz="xs"
                                    onClick={() => {
                                        track({
                                            name: EventName.DATE_ZOOM_CLICKED,
                                            properties: {
                                                granularity: 'default',
                                            },
                                        });

                                        setDateZoomGranularity(undefined);
                                    }}
                                    disabled={dateZoomGranularity === undefined}
                                    rightSection={
                                        dateZoomGranularity === undefined ? (
                                            <MantineIcon
                                                icon={IconCheck}
                                                size={14}
                                            />
                                        ) : null
                                    }
                                >
                                    {getUiString('dateZoom.none')}
                                </Menu.Item>
                            </Tooltip>

                            {dateZoomGranularities
                                .filter((g) => isStandardDateGranularity(g))
                                .map((granularity) => (
                                    <ViewModeGranularityItem
                                        key={granularity}
                                        granularity={granularity}
                                        label={getGranularityLabel(
                                            granularity,
                                            availableCustomGranularities,
                                            getUiString,
                                        )}
                                        isActive={
                                            dateZoomGranularity === granularity
                                        }
                                        onSelect={handleSelectGranularity}
                                    />
                                ))}

                            {enabledCustomGranularities.length > 0 && (
                                <>
                                    <Menu.Divider />
                                    {enabledCustomGranularities.map(
                                        (granularity) => (
                                            <ViewModeGranularityItem
                                                key={granularity}
                                                granularity={granularity}
                                                label={getGranularityLabel(
                                                    granularity,
                                                    availableCustomGranularities,
                                                    getUiString,
                                                )}
                                                isActive={
                                                    dateZoomGranularity ===
                                                    granularity
                                                }
                                                onSelect={
                                                    handleSelectGranularity
                                                }
                                            />
                                        ),
                                    )}
                                </>
                            )}
                        </>
                    </Menu.Dropdown>
                </Menu>
            )}
        </Group>
    );
};
