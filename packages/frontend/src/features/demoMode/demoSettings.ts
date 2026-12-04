const SETTINGS_BASE = '/generalSettings';

/**
 * Settings pages personal to a real user. The public demo is one shared
 * login, so in demo mode these are left out of the settings sidebar and
 * routes. Paths are relative to `/generalSettings`, as the routes are.
 */
const DEMO_HIDDEN_SETTINGS_ROUTES = [
    '/profile',
    '/password',
    '/notifications',
    '/myWarehouseConnections',
    '/myAgentConnections',
    '/personalAccessTokens',
];

export const isSettingsRouteHiddenInDemo = (routePath: string): boolean =>
    DEMO_HIDDEN_SETTINGS_ROUTES.includes(routePath);

export const isSettingsPageHiddenInDemo = (to: string): boolean =>
    to.startsWith(SETTINGS_BASE) &&
    isSettingsRouteHiddenInDemo(to.slice(SETTINGS_BASE.length));
