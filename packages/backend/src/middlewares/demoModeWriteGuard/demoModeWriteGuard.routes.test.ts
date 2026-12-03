import { readFileSync } from 'node:fs';
import path from 'node:path';
import { apiV1Router } from '../../routers/apiV1Router';
import {
    DEMO_MODE_ALLOWED_WRITES,
    isAllowedInDemo,
    isWriteMethod,
} from './demoModeWriteGuard';

/**
 * Lists every write route the backend serves and checks each one against the
 * demo-mode guard. A write route must either be refused in demo mode or be on
 * DEMO_MODE_ALLOWED_WRITES by name; nothing may get through by accident.
 */

type Route = { method: string; path: string };

type ExpressLayer = {
    route?: { path: string | string[]; methods: Record<string, boolean> };
    name: string;
    handle: { stack?: ExpressLayer[] };
    regexp: RegExp & { fast_slash?: boolean };
    keys: { name: string }[];
};

const WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];

/** tsoa routes, from the generated route file. */
const tsoaWriteRoutes = (): Route[] => {
    const source = readFileSync(
        path.join(__dirname, '../../generated/routes.ts'),
        'utf8',
    );
    return [
        ...source.matchAll(/app\.(post|put|patch|delete)\(\s*'([^']+)'/g),
    ].map(([, method, routePath]) => ({
        method: method.toUpperCase(),
        path: routePath,
    }));
};

/** Recovers an express 4 mount path such as `/projects/:projectUuid`. */
const mountPath = (layer: ExpressLayer): string => {
    if (layer.regexp.fast_slash) return '';
    let keyIndex = 0;
    const nextKey = () => {
        const key = layer.keys[keyIndex];
        keyIndex += 1;
        return key.name;
    };
    return layer.regexp.source
        .replace(/^\^/, '')
        .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
        .replace(/\(\?:\\\/\(\[\^\\?\/\]\+\?\)\)/g, () => `/:${nextKey()}`)
        .replace(/\(\?:\(\[\^\\?\/\]\+\?\)\)/g, () => `:${nextKey()}`)
        .replace(/\\\//g, '/');
};

/** Express router routes (MCP, OAuth, legacy routers). */
const expressWriteRoutes = (stack: ExpressLayer[], prefix: string): Route[] =>
    stack.flatMap((layer) => {
        if (layer.route) {
            const paths = Array.isArray(layer.route.path)
                ? layer.route.path
                : [layer.route.path];
            return Object.keys(layer.route.methods).flatMap((method) => {
                const methods =
                    method === '_all' ? WRITE_METHODS : [method.toUpperCase()];
                return methods.filter(isWriteMethod).flatMap((m) =>
                    paths.map((p) => ({
                        method: m,
                        path: `${prefix}${p}`,
                    })),
                );
            });
        }
        if (layer.name === 'router' && layer.handle.stack) {
            return expressWriteRoutes(
                layer.handle.stack,
                `${prefix}${mountPath(layer)}`,
            );
        }
        return [];
    });

const allWriteRoutes = (): Route[] => [
    ...tsoaWriteRoutes(),
    ...expressWriteRoutes(
        apiV1Router.stack as unknown as ExpressLayer[],
        '/api/v1',
    ),
];

/** `/a/:x/b/` and `/a/:y/b` describe the same route. */
const shape = ({ method, path: routePath }: Route) =>
    `${method} ${routePath
        .replace(/:[A-Za-z0-9_]+/g, ':param')
        .replace(/(.)\/$/, '$1')
        .toLowerCase()}`;

/** A concrete request path for a route template. */
const examplePath = (routePath: string) =>
    routePath.replace(/:[A-Za-z0-9_]+/g, 'x');

describe('demo mode write guard covers every write route', () => {
    const routes = allWriteRoutes();
    const allowListShapes = new Set(DEMO_MODE_ALLOWED_WRITES.map(shape));

    test('finds the tsoa and express write routes', () => {
        // Sanity check that the route discovery still works; both numbers
        // are far above these floors today.
        expect(tsoaWriteRoutes().length).toBeGreaterThan(400);
        expect(routes.map(shape)).toEqual(
            expect.arrayContaining([
                shape({ method: 'POST', path: '/api/v1/login' }),
                shape({ method: 'POST', path: '/api/v1/mcp' }),
                shape({ method: 'POST', path: '/api/v1/oauth/authorize' }),
                shape({
                    method: 'PATCH',
                    path: '/api/v1/projects/:projectUuid/saved',
                }),
            ]),
        );
    });

    test('every write route is refused in demo mode or named on the allow list', () => {
        const letThroughWithoutListing = routes
            .filter((route) =>
                isAllowedInDemo(route.method, examplePath(route.path)),
            )
            .filter((route) => !allowListShapes.has(shape(route)))
            .map(shape);

        expect(letThroughWithoutListing).toEqual([]);
    });

    test('every allow list entry names a route that exists', () => {
        const routeShapes = new Set(routes.map(shape));
        const stale = DEMO_MODE_ALLOWED_WRITES.map(shape).filter(
            (entry) => !routeShapes.has(entry),
        );

        expect(stale).toEqual([]);
    });
});
