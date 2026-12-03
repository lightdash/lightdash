import { LightdashMode } from '@lightdash/common';
import express, {
    type ErrorRequestHandler,
    type RequestHandler,
} from 'express';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { buildAccount } from '../auth/account/account.mock';
import { lightdashConfig } from '../config/lightdashConfig';
import { RegisterRoutes } from '../generated/routes';
import { type ServiceRepository } from '../services/ServiceRepository';

vi.mock('./authentication', async (importOriginal) => {
    const original = await importOriginal<typeof import('./authentication')>();
    const pass: RequestHandler = (_request, _response, next) => next();
    return {
        ...original,
        allowApiKeyAuthentication: pass,
        isAuthenticated: pass,
    };
});

const projectUuid = '3675b69e-8324-4110-bdca-059031aa8da3';
const base = `/api/v1/projects/${projectUuid}`;

const writeRoutes = [
    ...[
        'charts',
        'sqlCharts',
        'composerCharts',
        'dashboards',
        'virtualViews',
        'scheduledDeliveries',
        'alerts',
        'googleSheets',
    ].map((type) => ({ method: 'POST', path: `${base}/code/${type}/my-slug` })),
    ...[
        'charts',
        'sqlCharts',
        'dashboards',
        'virtualViews',
        'scheduledDeliveries',
        'alerts',
        'googleSheets',
    ].map((type) => ({ method: 'POST', path: `${base}/${type}/my-slug/code` })),
    { method: 'PUT', path: `${base}/sqlRunner/virtual-view/my_view` },
    { method: 'PUT', path: `${base}/tags/yaml` },
    { method: 'POST', path: `${base}/validate` },
    { method: 'DELETE', path: `${base}/validate/validation-uuid` },
    { method: 'POST', path: `${base}/validate/chart/chart-uuid` },
    { method: 'POST', path: `${base}/validate/dashboard/dashboard-uuid` },
];

const readRoutes = [
    'code/charts',
    'code/sqlCharts',
    'code/composerCharts',
    'code/dashboards',
    'code/virtualViews',
    'code/scheduledDeliveries',
    'code/alerts',
    'code/googleSheets',
    'charts/code',
    'dashboards/code',
    'sqlCharts/code',
].map((route) => ({ method: 'GET', path: `${base}/${route}` }));

const setup = () => {
    // Every service method is a spy, so a request that gets past the
    // middleware shows up as a call no matter which service handles it.
    const calls: string[] = [];
    const services = new Proxy(
        {},
        {
            get: (_target, getter: string) => () =>
                new Proxy(
                    {},
                    {
                        get: (_service, method: string) =>
                            vi.fn(async () => {
                                calls.push(`${getter}.${method}`);
                                return {};
                            }),
                    },
                ),
        },
    ) as ServiceRepository;
    const app = express();
    app.use((request, _response, next) => {
        request.account = buildAccount();
        request.services = services;
        next();
    });
    RegisterRoutes(app);
    const errors: ErrorRequestHandler = (error, _request, response, _next) => {
        response
            .status(error.status ?? error.statusCode ?? 500)
            .json({ error: error.message });
    };
    app.use(errors);
    const call = (method: string, path: string, body?: unknown) =>
        new Promise<{ status: number; body: Record<string, unknown> }>(
            (resolve) => {
                const request = new IncomingMessage(new Socket());
                request.method = method;
                request.url = path;
                Object.assign(request, { body });
                const response = new ServerResponse(request);
                const capture: RequestHandler = (_request, res, next) => {
                    res.json = (result) => {
                        resolve({ status: res.statusCode, body: result });
                        return res;
                    };
                    next();
                };
                const dispatch = express();
                dispatch.use(capture);
                dispatch.use(app);
                dispatch(request, response);
            },
        );
    return { call, calls };
};

describe('content-as-code, virtual view, tag and validation writes in demo mode', () => {
    const originalMode = lightdashConfig.mode;
    afterEach(() => {
        lightdashConfig.mode = originalMode;
    });

    test.each(writeRoutes)(
        '$method $path is refused in demo mode',
        async ({ method, path }) => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const { call, calls } = setup();

            const result = await call(method, path, {});

            expect(result.status).toBe(401);
            expect(result.body.error).toBe('Action not available in demo');
            expect(calls).toEqual([]);
        },
    );

    test.each(writeRoutes)(
        '$method $path passes the demo check outside demo mode',
        async ({ method, path }) => {
            lightdashConfig.mode = LightdashMode.DEFAULT;
            const { call } = setup();

            const result = await call(method, path, {});

            expect(result.status).not.toBe(401);
            expect(result.body?.error).not.toBe('Action not available in demo');
        },
    );

    test.each(readRoutes)(
        '$method $path still works in demo mode',
        async ({ method, path }) => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const { call, calls } = setup();

            const result = await call(method, path);

            expect(result.status).toBe(200);
            expect(calls).toHaveLength(1);
        },
    );
});
