import { LightdashMode, WarehouseTypes } from '@lightdash/common';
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

const credentialsUuid = '9a2f2b5e-7f8a-4f0e-9a39-9f5b6f4d1c11';
const upsertCredentials = {
    name: 'Personal',
    credentials: {
        type: WarehouseTypes.POSTGRES,
        user: 'user',
        password: 'password',
    },
};

const routes = [
    {
        method: 'POST',
        path: '/api/v1/user/warehouseCredentials',
        body: upsertCredentials,
        serviceMethod: 'createWarehouseCredentials',
    },
    {
        method: 'PATCH',
        path: `/api/v1/user/warehouseCredentials/${credentialsUuid}`,
        body: upsertCredentials,
        serviceMethod: 'updateWarehouseCredentials',
    },
    {
        method: 'DELETE',
        path: `/api/v1/user/warehouseCredentials/${credentialsUuid}`,
        body: undefined,
        serviceMethod: 'deleteWarehouseCredentials',
    },
    {
        method: 'POST',
        path: '/api/v1/user/warehouseCredentials/redshift/aws-sso/start',
        body: {
            startUrl: 'https://example.awsapps.com/start',
            region: 'eu-west-1',
        },
        serviceMethod: 'startRedshiftAwsSsoDeviceAuthorization',
    },
    {
        method: 'POST',
        path: '/api/v1/user/warehouseCredentials/redshift/aws-sso/complete',
        body: { accountId: '123456789012', roleName: 'role' },
        serviceMethod: 'completeRedshiftAwsSsoDeviceAuthorization',
    },
] as const;

const setup = () => {
    const userService = {
        getWarehouseCredentials: vi.fn().mockResolvedValue([]),
        createWarehouseCredentials: vi.fn().mockResolvedValue({}),
        updateWarehouseCredentials: vi.fn().mockResolvedValue({}),
        deleteWarehouseCredentials: vi.fn().mockResolvedValue(undefined),
        startRedshiftAwsSsoDeviceAuthorization: vi
            .fn()
            .mockResolvedValue({ session: {}, results: {} }),
        completeRedshiftAwsSsoDeviceAuthorization: vi
            .fn()
            .mockResolvedValue({ status: 'pending' }),
    };
    const app = express();
    app.use((request, _response, next) => {
        request.account = buildAccount();
        Object.assign(request, { session: {} });
        request.services = {
            getUserService: () => userService,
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
    return { call, userService };
};

describe('UserController warehouse credential write routes', () => {
    const originalMode = lightdashConfig.mode;
    afterEach(() => {
        lightdashConfig.mode = originalMode;
    });

    test.each(routes)(
        '$method $path is refused in demo mode',
        async ({ method, path, body, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const { call, userService } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(401);
            expect(result.body.error).toBe('Action not available in demo');
            expect(userService[serviceMethod]).not.toHaveBeenCalled();
        },
    );

    test.each(routes)(
        '$method $path still works outside demo mode',
        async ({ method, path, body, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEFAULT;
            const { call, userService } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(200);
            expect(userService[serviceMethod]).toHaveBeenCalledTimes(1);
        },
    );

    test('listing warehouse credentials stays open in demo mode', async () => {
        lightdashConfig.mode = LightdashMode.DEMO;
        const { call, userService } = setup();

        const result = await call('GET', '/api/v1/user/warehouseCredentials');

        expect(result.status).toBe(200);
        expect(userService.getWarehouseCredentials).toHaveBeenCalledTimes(1);
    });
});
