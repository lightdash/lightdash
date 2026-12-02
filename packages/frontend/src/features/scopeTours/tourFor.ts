import {
    SCOPE_TOURS,
    type ScopeTourDefinition,
    type ScopeTourStepDefinition,
} from './generated';

/**
 * The one way to look a tour up by scope name.
 *
 * `SCOPE_TOURS` is a generated object literal, so indexing it with a name
 * that only exists on `Object.prototype` (`constructor`, `toString`,
 * `hasOwnProperty`) answers with a function rather than `undefined`. Scope
 * names arrive from links and session storage as well as the catalogue, so
 * every lookup goes through an own-property check.
 */
export const tourFor = (
    scope: string | null | undefined,
): ScopeTourDefinition | undefined =>
    scope && Object.prototype.hasOwnProperty.call(SCOPE_TOURS, scope)
        ? SCOPE_TOURS[scope]
        : undefined;

/**
 * Every scope the lesson behind `scope` teaches: the lesson's own scope
 * first, then the ones it covers with the same controls. A scope whose
 * entry is a copy of another lesson answers with that lesson's scopes, so
 * either name leads to the same card and the same progress. An unknown
 * scope stands for itself.
 */
export const lessonScopesFor = (scope: string): string[] => {
    const tour = tourFor(scope);
    const primary = tour?.coveredBy ?? scope;
    const covers = tourFor(primary)?.covers ?? [];
    return [primary, ...covers.filter((covered) => covered !== primary)];
};

// The top navbar keeps its destinations inside menus. The left sidebar lists
// the same destinations as rows, and its Settings entry opens the page that
// lists project settings, so these clicks have nothing to land on there.
const NAVBAR_MENU_TARGETS = new Set([
    '[data-tour-nav="browse"]',
    '[data-tour-nav="new"]',
    '[data-tour-nav="project-settings"]',
]);

type SidebarPath = {
    /** The control the step points at with the sidebar. */
    target: string;
    /** What the step is called there; null keeps the lesson's own title. */
    title: string | null;
    /** The control that brings the target on screen; null when it is always there. */
    opener: { target: string; title: string } | null;
};

// What the navbar offers inside a menu, the sidebar offers somewhere else:
// Settings in the account menu, and creating content on that content's list.
const SIDEBAR_PATHS: Record<string, SidebarPath> = {
    // Two lessons act on a navbar control; the sidebar's row does the same.
    '[data-tour-scope="view:Space"][data-tour-step="2"]': {
        target: '[data-tour-nav="all-spaces"]',
        title: 'Open Spaces',
        opener: null,
    },
    '[data-tour-scope="view:PinnedItems"][data-tour-step="2"]': {
        target: '[data-tour-nav="home"]',
        title: 'Click Home',
        opener: null,
    },
    '[data-tour-nav="settings"]': {
        target: '[data-tour-nav="settings"]',
        title: null,
        opener: {
            target: '[data-tour-nav="account"]',
            title: 'Open your account menu',
        },
    },
    '[data-tour-nav="new-dashboard"]': {
        target: '[data-tour-anchor="create-dashboard"]',
        title: 'Click Create dashboard',
        opener: {
            target: '[data-tour-nav="all-dashboards"]',
            title: 'Open Dashboards',
        },
    },
    '[data-tour-nav="new-document"]': {
        target: '[data-tour-anchor="create-document"]',
        title: 'Click New document',
        opener: {
            target: '[data-tour-nav="all-documents"]',
            title: 'Open Documents',
        },
    },
    '[data-tour-nav="new-app"]': {
        target: '[data-tour-anchor="create-data-app"]',
        title: 'Click Create data app',
        opener: {
            target: '[data-tour-nav="all-apps"]',
            title: 'Open Data apps',
        },
    },
};

const sidebarPathFor = (selector: string | null): SidebarPath | undefined =>
    selector !== null &&
    Object.prototype.hasOwnProperty.call(SIDEBAR_PATHS, selector)
        ? SIDEBAR_PATHS[selector]
        : undefined;

const alongSidebarPaths = (hops: string[]): string[] =>
    hops.flatMap((hop) => {
        const path = sidebarPathFor(hop);
        if (!path) return [hop];
        return path.opener ? [path.opener.target, path.target] : [path.target];
    });

/**
 * A lesson's steps as they run with the left sidebar: the same lesson
 * without the clicks that only open a navbar menu, and pointing at where
 * the sidebar keeps what those menus held.
 */
export const stepsForLeftNavigation = (
    steps: ScopeTourStepDefinition[],
): ScopeTourStepDefinition[] =>
    steps
        .filter((step) => !step.target || !NAVBAR_MENU_TARGETS.has(step.target))
        .map((step) => {
            const via = alongSidebarPaths(
                step.via.filter((hop) => !NAVBAR_MENU_TARGETS.has(hop)),
            );
            const path = sidebarPathFor(step.target);
            return path
                ? {
                      ...step,
                      target: path.target,
                      title: path.title ?? step.title,
                      via,
                      detour: [
                          ...(step.detour ?? []),
                          ...(path.opener ? [path.opener] : []),
                      ],
                  }
                : { ...step, via };
        });
