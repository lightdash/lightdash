import {
    DirectAccessPrincipalType,
    DirectAccessResourceType,
    LightdashMode,
    SpaceMemberRole,
} from '@lightdash/common';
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

const projectUuid = '3675b69e-8324-4110-bdca-059031aa8da3';
const dashboardUuid = '9a2f2b5e-7f8a-4f0e-9a39-9f5b6f4d1c11';
const userUuid = 'b264d83a-9000-426a-85ec-3f9c20f368ce';
const base = `/api/v2/projects/${projectUuid}/direct-access/${DirectAccessResourceType.DASHBOARD}/${dashboardUuid}/assignments`;

const routes = [
    {
        method: 'PUT',
        path: `${base}/${DirectAccessPrincipalType.USER}/${userUuid}`,
        body: { role: SpaceMemberRole.EDITOR },
        serviceMethod: 'upsertAssignment',
    },
    {
        method: 'DELETE',
        path: `${base}/${DirectAccessPrincipalType.USER}/${userUuid}`,
        body: undefined,
        serviceMethod: 'revokeAssignment',
    },
    {
        method: 'DELETE',
        path: base,
        body: undefined,
        serviceMethod: 'resetAssignments',
    },
] as const;

const setup = () => {
    const directAccessService = {
        upsertAssignment: vi.fn().mockResolvedValue(undefined),
        revokeAssignment: vi.fn().mockResolvedValue(undefined),
        resetAssignments: vi.fn().mockResolvedValue(undefined),
        listAssignments: vi.fn().mockResolvedValue([]),
    };
    const app = express();
    app.use((request, _response, next) => {
        request.account = buildAccount();
        request.services = {
            getDirectAccessService: () => directAccessService,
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
    return { call, directAccessService };
};

describe('DirectAccessController write routes', () => {
    const originalMode = lightdashConfig.mode;
    afterEach(() => {
        lightdashConfig.mode = originalMode;
    });

    test.each(routes)(
        '$method $path is refused in demo mode',
        async ({ method, path, body, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const { call, directAccessService } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(401);
            expect(result.body.error).toBe('Action not available in demo');
            expect(directAccessService[serviceMethod]).not.toHaveBeenCalled();
        },
    );

    test.each(routes)(
        '$method $path still works outside demo mode',
        async ({ method, path, body, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEFAULT;
            const { call, directAccessService } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(200);
            expect(directAccessService[serviceMethod]).toHaveBeenCalledTimes(1);
        },
    );

    test('listing assignments stays open in demo mode', async () => {
        lightdashConfig.mode = LightdashMode.DEMO;
        const { call, directAccessService } = setup();

        const result = await call('GET', base);

        expect(result.status).toBe(200);
        expect(directAccessService.listAssignments).toHaveBeenCalledTimes(1);
    });
});
