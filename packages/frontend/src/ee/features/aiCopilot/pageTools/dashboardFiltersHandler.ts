import { type ToolSetDashboardFiltersArgs } from '@lightdash/common';

export type DashboardFiltersOutcome =
    | { ok: true; summary: string }
    | { ok: false; error: string };

/** What the dashboard on screen offers Ask AI. */
export type DashboardFiltersHandler = {
    /** Applies view filters and says what is in effect. */
    apply: (args: ToolSetDashboardFiltersArgs) => DashboardFiltersOutcome;
    /** The dashboard's filters as they stand, with the field ids to set them by. */
    describe: () => string;
};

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
