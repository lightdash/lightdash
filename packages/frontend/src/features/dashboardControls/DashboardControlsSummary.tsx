import { type ComponentProps, type FC } from 'react';
import { DashboardFiltersBarSummary } from '../dashboardFilters/DashboardFiltersBarSummary';
import { useNamedDateZoomCount } from './useDateZoomBar';

type Props = Omit<
    ComponentProps<typeof DashboardFiltersBarSummary>,
    'dateZoomsCount' | 'isControlsBar'
>;

/** The collapsed summary: counts the named date zooms and reads as a controls bar. */
export const DashboardControlsSummary: FC<Props> = (props) => {
    const dateZoomsCount = useNamedDateZoomCount();
    return (
        <DashboardFiltersBarSummary
            {...props}
            dateZoomsCount={dateZoomsCount}
            isControlsBar
        />
    );
};
