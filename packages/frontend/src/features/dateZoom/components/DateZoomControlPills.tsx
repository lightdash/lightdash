import {
    getControlActiveGranularity,
    isStandardDateGranularity,
    type DateZoomControl,
} from '@lightdash/common';
import { Menu } from '@mantine/core';
import { useMemo, type FC } from 'react';
import { useUiStrings } from '../../../ee/providers/Embed/useUiStrings';
import useDashboardContext from '../../../providers/Dashboard/useDashboardContext';
import {
    selectAvailableCustomGranularities,
    selectControlGranularities,
    useDashboardDateZoomGranularities,
    useDashboardSelector,
} from '../../dashboard/store';
import { getGranularityLabel } from '../utils';

type MenuItemsProps = {
    control: DateZoomControl;
};

/** A named zoom's grains and "Reset to default", picked at once. */
export const DateZoomControlMenuItems: FC<MenuItemsProps> = ({ control }) => {
    const getUiString = useUiStrings();
    const controlGranularities = useDashboardSelector(
        selectControlGranularities,
    );
    const setControlGranularity = useDashboardContext(
        (c) => c.setControlGranularity,
    );
    const availableCustomGranularities = useDashboardSelector(
        selectAvailableCustomGranularities,
    );
    const dateZoomGranularities = useDashboardDateZoomGranularities();

    // A control offers only the dashboard's enabled granularities, split into
    // standard and custom (customs sorted by label).
    const standardGranularities = useMemo(
        () => dateZoomGranularities.filter(isStandardDateGranularity),
        [dateZoomGranularities],
    );
    const customGranularities = useMemo(
        () =>
            dateZoomGranularities
                .filter((g) => !isStandardDateGranularity(g))
                .sort((a, b) =>
                    getGranularityLabel(
                        a,
                        availableCustomGranularities,
                        getUiString,
                    ).localeCompare(
                        getGranularityLabel(
                            b,
                            availableCustomGranularities,
                            getUiString,
                        ),
                    ),
                ),
        [dateZoomGranularities, availableCustomGranularities, getUiString],
    );
    const activeGranularity = getControlActiveGranularity(
        control,
        controlGranularities,
    );

    return (
        <>
            <Menu.Label>Granularity</Menu.Label>
            {standardGranularities.map((granularity) => (
                <Menu.Item
                    key={granularity}
                    fz="xs"
                    disabled={activeGranularity === granularity}
                    onClick={() =>
                        setControlGranularity(control.uuid, granularity)
                    }
                >
                    {getGranularityLabel(
                        granularity,
                        availableCustomGranularities,
                        getUiString,
                    )}
                </Menu.Item>
            ))}
            {customGranularities.length > 0 && (
                <>
                    <Menu.Divider />
                    <Menu.Label>Custom</Menu.Label>
                    {customGranularities.map((granularity) => (
                        <Menu.Item
                            key={granularity}
                            fz="xs"
                            disabled={activeGranularity === granularity}
                            onClick={() =>
                                setControlGranularity(control.uuid, granularity)
                            }
                        >
                            {getGranularityLabel(
                                granularity,
                                availableCustomGranularities,
                                getUiString,
                            )}
                        </Menu.Item>
                    ))}
                </>
            )}
            <Menu.Divider />
            <Menu.Item
                fz="xs"
                onClick={() => setControlGranularity(control.uuid, undefined)}
            >
                Reset to default
            </Menu.Item>
        </>
    );
};
