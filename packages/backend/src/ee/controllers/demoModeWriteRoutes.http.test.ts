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
const appUuid = '8d1a3e6b-4c5f-4a8e-9b2d-7e6f5a4b3c2d';
const agentUuid = 'a7b6c5d4-e3f2-4a1b-8c9d-0e1f2a3b4c5d';
const threadUuid = 'b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e';
const liveActivityUuid = 'c9d8e7f6-a5b4-4c3d-9e2f-1a0b9c8d7e6f';
const installationUuid = 'd4e5f6a7-b8c9-4d0e-8f1a-2b3c4d5e6f7a';
const promptUuid = 'e2f3a4b5-c6d7-4e8f-9a0b-1c2d3e4f5a6b';

const appState = `/api/v1/ee/projects/${projectUuid}/apps/${appUuid}/state`;
const liveActivity = `/api/v1/projects/${projectUuid}/aiAgents/${agentUuid}/threads/${threadUuid}/live-activities/${liveActivityUuid}`;

const routes = [
    {
        method: 'POST',
        path: `/api/v1/projects/${projectUuid}/aiAgents/${agentUuid}/evaluateReadiness`,
        body: undefined,
        service: 'aiAgent',
        serviceMethod: 'evaluateReadiness',
        name: 'evaluate agent readiness',
    },
    {
        method: 'PUT',
        path: liveActivity,
        body: { installationUuid, promptUuid, pushToken: 'push-token' },
        service: 'mobilePush',
        serviceMethod: 'registerLiveActivity',
        name: 'register live activity',
    },
    {
        method: 'DELETE',
        path: `${liveActivity}?installationUuid=${installationUuid}`,
        body: undefined,
        service: 'mobilePush',
        serviceMethod: 'revokeLiveActivity',
        name: 'revoke live activity',
    },
    {
        method: 'PUT',
        path: `${appState}/shared/targets`,
        body: { value: { revenue: 1 }, expectedVersion: null },
        service: 'appState',
        serviceMethod: 'setSharedState',
        name: 'set shared app state',
    },
    {
        method: 'PUT',
        path: `${appState}/user/period`,
        body: { value: '6m' },
        service: 'appState',
        serviceMethod: 'setUserState',
        name: 'set per-user app state',
    },
    {
        method: 'DELETE',
        path: `${appState}/user/period`,
        body: undefined,
        service: 'appState',
        serviceMethod: 'deleteUserState',
        name: 'delete per-user app state',
    },
] as const;

const setup = () => {
    const services = {
        aiAgent: {
            evaluateReadiness: vi.fn().mockResolvedValue({ score: 1 }),
        },
        mobilePush: {
            registerLiveActivity: vi.fn().mockResolvedValue(undefined),
            revokeLiveActivity: vi.fn().mockResolvedValue(undefined),
        },
        appState: {
            setSharedState: vi.fn().mockResolvedValue({}),
            setUserState: vi.fn().mockResolvedValue({}),
            deleteUserState: vi.fn().mockResolvedValue(undefined),
            getSnapshot: vi.fn().mockResolvedValue({ user: {}, shared: {} }),
        },
    };
    const app = express();
    app.use((request, _response, next) => {
        request.account = buildAccount();
        request.services = {
            getAiAgentService: () => services.aiAgent,
            getMobilePushNotificationService: () => services.mobilePush,
            getAppStateService: () => services.appState,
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
    return { call, services };
};

describe('AI agent readiness, live activity and app state writes in demo mode', () => {
    const originalMode = lightdashConfig.mode;
    afterEach(() => {
        lightdashConfig.mode = originalMode;
    });

    test.each(routes)(
        '$name is refused in demo mode',
        async ({ method, path, body, service, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const { call, services } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(401);
            expect(result.body.error).toBe('Action not available in demo');
            const target = services[service] as Record<
                string,
                ReturnType<typeof vi.fn>
            >;
            expect(target[serviceMethod]).not.toHaveBeenCalled();
        },
    );

    test.each(routes)(
        '$name still works outside demo mode',
        async ({ method, path, body, service, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEFAULT;
            const { call, services } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(200);
            const target = services[service] as Record<
                string,
                ReturnType<typeof vi.fn>
            >;
            expect(target[serviceMethod]).toHaveBeenCalledTimes(1);
        },
    );

    test('reading app state still works in demo mode', async () => {
        lightdashConfig.mode = LightdashMode.DEMO;
        const { call, services } = setup();

        const result = await call('GET', appState);

        expect(result.status).toBe(200);
        expect(services.appState.getSnapshot).toHaveBeenCalledTimes(1);
    });
});
