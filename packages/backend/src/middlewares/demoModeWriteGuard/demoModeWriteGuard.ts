import { AuthorizationError, LightdashMode } from '@lightdash/common';
import type { RequestHandler } from 'express';

export type DemoWriteMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type DemoAllowedWrite = {
    method: DemoWriteMethod;
    /** Express-style path; `:name` matches one path segment. */
    path: string;
};

const WRITE_METHODS = new Set<string>(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * The only writes a demo-mode visitor may make. Everything else that is a
 * POST, PUT, PATCH or DELETE is refused, so a new route stays closed on the
 * public demo until someone adds it here on purpose.
 *
 * Built by clicking through a demo-mode instance as a visitor and recording
 * every non-GET request (PROD-13760). Entries marked "not seen" were not
 * reachable on that instance and are kept because a visitor needs them on
 * the public demo. Keep entries exact: a parameter matches one segment.
 */
export const DEMO_MODE_ALLOWED_WRITES: readonly DemoAllowedWrite[] = [
    // The frontend signs every visitor in as the shared demo user. Logging
    // out is a GET.
    { method: 'POST', path: '/api/v1/login' },

    // Page housekeeping that runs on every view.
    { method: 'POST', path: '/api/v2/content/recently-viewed' },
    { method: 'POST', path: '/api/v1/dashboards/availableFilters' },
    {
        method: 'POST',
        path: '/api/v1/projects/:projectUuid/explores/:exploreId/compileQuery',
    },
    // "Copy share link" and "Explore from here" store a short link.
    { method: 'POST', path: '/api/v1/share' },

    // Running queries: explore, saved charts, dashboard tiles, underlying
    // data, filter value search, totals, CSV download, metrics explorer.
    {
        method: 'POST',
        path: '/api/v2/projects/:projectUuid/query/metric-query',
    },
    { method: 'POST', path: '/api/v2/projects/:projectUuid/query/chart' },
    {
        method: 'POST',
        path: '/api/v2/projects/:projectUuid/query/dashboard-chart',
    },
    {
        method: 'POST',
        path: '/api/v2/projects/:projectUuid/query/underlying-data',
    },
    {
        method: 'POST',
        path: '/api/v2/projects/:projectUuid/query/field-values',
    },
    {
        method: 'POST',
        path: '/api/v2/projects/:projectUuid/query/:queryUuid/calculate-total',
    },
    {
        method: 'POST',
        path: '/api/v2/projects/:projectUuid/query/:queryUuid/schedule-download',
    },
    // Not seen: saved SQL charts (on their own and on dashboards), which run
    // only the saved SQL; cancelling a query the visitor navigated away from;
    // the direct results download the data app SDK also uses.
    { method: 'POST', path: '/api/v2/projects/:projectUuid/query/sql-chart' },
    {
        method: 'POST',
        path: '/api/v2/projects/:projectUuid/query/dashboard-sql-chart',
    },
    {
        method: 'POST',
        path: '/api/v2/projects/:projectUuid/query/:queryUuid/cancel',
    },
    {
        method: 'POST',
        path: '/api/v2/projects/:projectUuid/query/:queryUuid/download',
    },

    // Metrics explorer and homepage metric cards: each builds a query from a
    // catalog metric (no caller SQL) and only reads or compiles it.
    {
        method: 'POST',
        path: '/api/v1/projects/:projectUuid/metricsExplorer/:explore/:metric/runMetricTotal',
    },
    {
        method: 'POST',
        path: '/api/v1/projects/:projectUuid/metricsExplorer/:explore/:metric/runMetricSeries',
    },
    {
        method: 'POST',
        path: '/api/v1/projects/:projectUuid/metricsExplorer/:explore/:metric/compileMetricTotalQuery',
    },

    // AI agent chat: start a thread, send messages, stream the answer.
    {
        method: 'POST',
        path: '/api/v1/projects/:projectUuid/aiAgents/:agentUuid/threads',
    },
    {
        method: 'POST',
        path: '/api/v1/projects/:projectUuid/aiAgents/:agentUuid/threads/:threadUuid/messages',
    },
    {
        method: 'POST',
        path: '/api/v1/projects/:projectUuid/aiAgents/:agentUuid/threads/:threadUuid/stream',
    },
    {
        method: 'POST',
        path: '/api/v1/projects/:projectUuid/aiAgents/:agentUuid/threads/:threadUuid/generate-title',
    },

    // Not seen: data apps. Opening an app records its view outcome, and an
    // app runs its queries through the query routes above or asks the AI
    // analysis prompt (both on the app SDK's own route allow list). App state
    // writes stay refused: every visitor is the same user, so one visitor's
    // state would show for all of them.
    {
        method: 'POST',
        path: '/api/v1/ee/projects/:projectUuid/apps/:appUuid/versions/:version/view-outcome',
    },
    {
        method: 'POST',
        path: '/api/v2/projects/:projectUuid/apps/:appUuid/analysis/prompt',
    },
];

const toPattern = (path: string): RegExp =>
    new RegExp(
        `^${path
            .split('/')
            .map((segment) =>
                segment.startsWith(':')
                    ? '[^/]+'
                    : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
            )
            .join('/')}/?$`,
        'i',
    );

const allowedWrites = DEMO_MODE_ALLOWED_WRITES.map((entry) => ({
    method: entry.method,
    pattern: toPattern(entry.path),
}));

export const isWriteMethod = (method: string): boolean =>
    WRITE_METHODS.has(method.toUpperCase());

/** True when demo mode lets this request through. */
export const isAllowedInDemo = (method: string, path: string): boolean =>
    !isWriteMethod(method) ||
    allowedWrites.some(
        (entry) =>
            entry.method === method.toUpperCase() && entry.pattern.test(path),
    );

/**
 * In demo mode, refuses every POST, PUT, PATCH and DELETE that is not on
 * `DEMO_MODE_ALLOWED_WRITES`. Does nothing in any other mode.
 */
export const createDemoModeWriteGuard =
    ({ mode }: { mode: LightdashMode }): RequestHandler =>
    (req, _res, next) => {
        if (
            mode !== LightdashMode.DEMO ||
            isAllowedInDemo(req.method, req.path)
        ) {
            next();
            return;
        }
        next(new AuthorizationError('Action not available in demo'));
    };
