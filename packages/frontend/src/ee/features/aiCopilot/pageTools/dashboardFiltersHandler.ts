import { type ToolSetDashboardFiltersArgs } from '@lightdash/common';

export type DashboardFiltersOutcome =
    | { ok: true; summary: string }
    | { ok: false; error: string };

/** Applies view filters to the dashboard on screen and says what is in effect. */
export type DashboardFiltersHandler = (
    args: ToolSetDashboardFiltersArgs,
) => DashboardFiltersOutcome;

const registry: { handler: DashboardFiltersHandler | null } = { handler: null };

/** The open dashboard offers itself here; the returned function withdraws it. */
export const registerDashboardFiltersHandler = (
    handler: DashboardFiltersHandler,
): (() => void) => {
    registry.handler = handler;
    return () => {
        if (registry.handler === handler) registry.handler = null;
    };
};

/** Null when no dashboard is open to take the filters. */
export const getDashboardFiltersHandler = (): DashboardFiltersHandler | null =>
    registry.handler;
