import { LightdashMode } from '@lightdash/common';
import express, {
    type ErrorRequestHandler,
    type RequestHandler,
} from 'express';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { buildAccount } from '../../auth/account/account.mock';
import { lightdashConfig } from '../../config/lightdashConfig';
import { RegisterRoutes } from '../../generated/routes';
import { type ServiceRepository } from '../../services/ServiceRepository';

vi.mock('../../controllers/authentication', async (importOriginal) => {
    const original =
        await importOriginal<
            typeof import('../../controllers/authentication')
        >();
    const pass: RequestHandler = (_request, _response, next) => next();
    return {
        ...original,
        allowApiKeyAuthentication: pass,
        isAuthenticated: pass,
    };
});

const projectUuid = '3675b69e-8324-4110-bdca-059031aa8da3';
const dashboardUuid = '9a2f2b5e-7f8a-4f0e-9a39-9f5b6f4d1c11';
const updateEmbed = {
    dashboardUuids: [dashboardUuid],
    allowAllDashboards: false,
};

const routes = [
    {
        method: 'POST',
        path: `/api/v1/embed/${projectUuid}/config`,
        body: { dashboardUuids: [dashboardUuid] },
        serviceMethod: 'createConfig',
        status: 201,
    },
    {
        method: 'PATCH',
        path: `/api/v1/embed/${projectUuid}/config`,
        body: updateEmbed,
        serviceMethod: 'updateConfig',
        status: 200,
    },
    {
        method: 'PATCH',
        path: `/api/v1/embed/${projectUuid}/config/dashboards`,
        body: updateEmbed,
        serviceMethod: 'updateDashboards',
        status: 200,
    },
    {
        method: 'POST',
        path: `/api/v1/embed/${projectUuid}/get-embed-url`,
        body: { content: { type: 'dashboard', dashboardUuid } },
        serviceMethod: 'getEmbedUrl',
        status: 200,
    },
] as const;

const setup = () => {
    const embedService = {
        getConfig: vi.fn().mockResolvedValue({}),
        createConfig: vi.fn().mockResolvedValue({}),
        updateConfig: vi.fn().mockResolvedValue(undefined),
        updateDashboards: vi.fn().mockResolvedValue(undefined),
        getEmbedUrl: vi.fn().mockResolvedValue({ url: 'url', expiresAt: '' }),
    };
    const app = express();
    app.use((request, _response, next) => {
        request.account = buildAccount();
        request.services = {
            getEmbedService: () => embedService,
        } as unknown as ServiceRepository;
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
    return { call, embedService };
};

describe('EmbedController config and embed URL routes', () => {
    const originalMode = lightdashConfig.mode;
    afterEach(() => {
        lightdashConfig.mode = originalMode;
    });

    test.each(routes)(
        '$method $path is refused in demo mode',
        async ({ method, path, body, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const { call, embedService } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(401);
            expect(result.body.error).toBe('Action not available in demo');
            expect(embedService[serviceMethod]).not.toHaveBeenCalled();
        },
    );

    test.each(routes)(
        '$method $path still works outside demo mode',
        async ({ method, path, body, serviceMethod, status }) => {
            lightdashConfig.mode = LightdashMode.DEFAULT;
            const { call, embedService } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(status);
            expect(embedService[serviceMethod]).toHaveBeenCalledTimes(1);
        },
    );

    test('reading the embed config stays open in demo mode', async () => {
        lightdashConfig.mode = LightdashMode.DEMO;
        const { call, embedService } = setup();

        const result = await call('GET', `/api/v1/embed/${projectUuid}/config`);

        expect(result.status).toBe(200);
        expect(embedService.getConfig).toHaveBeenCalledTimes(1);
    });
});
