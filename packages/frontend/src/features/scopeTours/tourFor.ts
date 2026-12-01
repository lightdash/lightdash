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

const SETTINGS_TARGET = '[data-tour-nav="settings"]';
const ACCOUNT_MENU_TARGET = '[data-tour-nav="account"]';

// The sidebar keeps Settings inside the account menu.
const throughAccountMenu = (hops: string[]): string[] =>
    hops.flatMap((hop) =>
        hop === SETTINGS_TARGET ? [ACCOUNT_MENU_TARGET, hop] : [hop],
    );

/**
 * A lesson's steps as they run with the left sidebar: the same lesson
 * without the clicks that only open a navbar menu, and with the account
 * menu opened on the way to Settings.
 */
export const stepsForLeftNavigation = (
    steps: ScopeTourStepDefinition[],
): ScopeTourStepDefinition[] =>
    steps
        .filter((step) => !step.target || !NAVBAR_MENU_TARGETS.has(step.target))
        .map((step) => ({
            ...step,
            via: throughAccountMenu(
                step.via.filter((hop) => !NAVBAR_MENU_TARGETS.has(hop)),
            ),
        }))
        .map((step) =>
            step.target === SETTINGS_TARGET
                ? {
                      ...step,
                      detour: [
                          ...(step.detour ?? []),
                          {
                              target: ACCOUNT_MENU_TARGET,
                              title: 'Open your account menu',
                          },
                      ],
                  }
                : step,
        );
