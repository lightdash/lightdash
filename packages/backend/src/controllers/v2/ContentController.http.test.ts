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

vi.mock('../authentication', async (importOriginal) => {
    const original = await importOriginal<typeof import('../authentication')>();
    const pass: RequestHandler = (_request, _response, next) => next();
    return {
        ...original,
        allowApiKeyAuthentication: pass,
        isAuthenticated: pass,
    };
});

const projectUuid = 'project-uuid';
const chart = {
    uuid: 'chart-uuid',
    contentType: 'chart',
    source: 'dbt_explore',
};

const routes = [
    {
        method: 'POST',
        path: `/api/v2/content/${projectUuid}/move`,
        body: { item: chart, action: { type: 'move', targetSpaceUuid: null } },
        serviceMethod: 'move',
    },
    {
        method: 'POST',
        path: `/api/v2/content/bulk-action/${projectUuid}/move`,
        body: {
            content: [chart],
            action: { type: 'move', targetSpaceUuid: null },
        },
        serviceMethod: 'bulkMove',
    },
    {
        method: 'POST',
        path: `/api/v2/content/${projectUuid}/delete`,
        body: { item: chart, action: { type: 'delete' } },
        serviceMethod: 'delete',
    },
    {
        method: 'POST',
        path: `/api/v2/content/bulk-action/${projectUuid}/delete`,
        body: { content: [chart], action: { type: 'delete' } },
        serviceMethod: 'bulkDelete',
    },
    {
        method: 'POST',
        path: `/api/v2/content/${projectUuid}/restore`,
        body: { item: chart },
        serviceMethod: 'restoreContent',
    },
    {
        method: 'DELETE',
        path: `/api/v2/content/${projectUuid}/permanent`,
        body: { item: chart },
        serviceMethod: 'permanentlyDeleteContent',
    },
] as const;

const setup = () => {
    const contentService = {
        move: vi.fn().mockResolvedValue(undefined),
        bulkMove: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        bulkDelete: vi.fn().mockResolvedValue({ deletedCount: 1, skipped: [] }),
        restoreContent: vi.fn().mockResolvedValue(undefined),
        permanentlyDeleteContent: vi.fn().mockResolvedValue(undefined),
    };
    const app = express();
    app.use((request, _response, next) => {
        request.account = buildAccount();
        request.services = {
            getContentService: () => contentService,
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
    return { call, contentService };
};

describe('ContentController move and delete routes', () => {
    const originalMode = lightdashConfig.mode;
    afterEach(() => {
        lightdashConfig.mode = originalMode;
    });

    test.each(routes)(
        '$method $path is refused in demo mode',
        async ({ method, path, body, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const { call, contentService } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(401);
            expect(result.body.error).toBe('Action not available in demo');
            expect(contentService[serviceMethod]).not.toHaveBeenCalled();
        },
    );

    test.each(routes)(
        '$method $path still works outside demo mode',
        async ({ method, path, body, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEFAULT;
            const { call, contentService } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(200);
            expect(contentService[serviceMethod]).toHaveBeenCalledTimes(1);
        },
    );
});
