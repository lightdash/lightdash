import { useEffect } from 'react';
import useDashboardContext from '../../providers/Dashboard/useDashboardContext';
import { selectDashboardTiles, useDashboardSelector } from './store';

/**
 * Puts the loaded dashboard's tiles and tabs into the store, where tiles read
 * their state. Returns the store's tiles: undefined until they are there.
 */
export const useSeedDashboardTiles = () => {
    const dashboard = useDashboardContext((c) => c.dashboard);
    const isDashboardLoading = useDashboardContext((c) => c.isDashboardLoading);
    const dashboardTiles = useDashboardSelector(selectDashboardTiles);
    const setDashboardTiles = useDashboardContext((c) => c.setDashboardTiles);
    const setDashboardTabs = useDashboardContext((c) => c.setDashboardTabs);

    useEffect(() => {
        if (isDashboardLoading) return;
        if (dashboardTiles) return;

        setDashboardTiles(dashboard?.tiles ?? []);
        setDashboardTabs(dashboard?.tabs ?? []);
    }, [
        isDashboardLoading,
        dashboard,
        dashboardTiles,
        setDashboardTiles,
        setDashboardTabs,
    ]);

    return dashboardTiles;
};
