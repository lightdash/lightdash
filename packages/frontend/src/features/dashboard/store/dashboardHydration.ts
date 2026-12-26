import {
    type DashboardFilters,
    type DashboardTab,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import { createAction } from '@reduxjs/toolkit';

// The SDK resolves permissions and stale references before dispatching.
export const hydrateDashboard = createAction<{
    activeTab: DashboardTab | null;
    filters: DashboardFilters | null;
    parameters: ParametersValuesMap;
    controlPicks: Record<string, ParameterValue | null>;
    tilePicks: Record<string, ParametersValuesMap>;
    /** Undefined keeps the current date zoom; null clears it */
    dateZoomGranularity: string | null | undefined;
}>('dashboard/hydrate');
