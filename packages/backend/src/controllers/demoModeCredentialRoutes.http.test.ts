import { AgentCapability, LightdashMode } from '@lightdash/common';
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

vi.mock('./authentication/agentConnectionApproval', async (importOriginal) => {
    const original =
        await importOriginal<
            typeof import('./authentication/agentConnectionApproval')
        >();
    const pass: RequestHandler = (_request, _response, next) => next();
    return {
        ...original,
        authenticateAgentConnectionApproval: pass,
        authenticateApprovalReview: pass,
        hasApprovalBrowserSession: () => true,
    };
});

const uuid = 'd15384cb-8326-433a-a9e9-6f6bb22718f6';

const routes = [
    {
        method: 'POST',
        path: '/api/v2/user/agent-connections/requests',
        body: {
            clientId: 'lightdash-cli',
            name: 'agent',
            projects: null,
            capabilities: [AgentCapability.ReadDiscover],
            expiresInSeconds: 3600,
            redirectUri: 'http://localhost:32123/callback',
            state: 'state',
            codeChallenge: 'challenge',
            codeChallengeMethod: 'S256',
            resource: 'https://lightdash.test',
        },
        service: 'agentConnectionApproval',
        serviceMethod: 'request',
    },
    {
        method: 'POST',
        path: `/api/v2/user/agent-connections/requests/${uuid}/decision`,
        body: {
            decision: 'approve',
            revision: 1,
            nonce: 'nonce',
            projectUuids: [],
            capabilities: [],
        },
        service: 'agentConnectionApproval',
        serviceMethod: 'decide',
    },
    {
        method: 'POST',
        path: '/api/v1/user/mobile/sign-in-codes',
        body: { reason: 'show' },
        service: 'mobileSignIn',
        serviceMethod: 'mint',
    },
    {
        method: 'POST',
        path: `/api/v1/user/mobile/sign-in-codes/${uuid}/approve`,
        body: { nonce: 'nonce' },
        service: 'mobileSignIn',
        serviceMethod: 'decide',
    },
    {
        method: 'POST',
        path: '/api/v1/user/mobile/app-links',
        body: {},
        service: 'mobileApp',
        serviceMethod: 'createLink',
    },
    {
        method: 'PUT',
        path: `/api/v1/mobile/push-notifications/installations/${uuid}`,
        body: { environment: 'production', deviceToken: 'token' },
        service: 'mobilePushNotification',
        serviceMethod: 'registerInstallation',
    },
    {
        method: 'PUT',
        path: `/api/v1/mobile/push-notifications/installations/${uuid}/live-activity-push-to-start-token`,
        body: { pushToken: 'token' },
        service: 'mobilePushNotification',
        serviceMethod: 'registerPushToStartToken',
    },
    {
        method: 'DELETE',
        path: `/api/v1/mobile/push-notifications/installations/${uuid}`,
        body: undefined,
        service: 'mobilePushNotification',
        serviceMethod: 'revokeInstallation',
    },
] as const;

const setup = () => {
    const services = {
        agentConnectionApproval: {
            request: vi.fn().mockResolvedValue({}),
            decide: vi.fn().mockResolvedValue({ completionUrl: 'url' }),
        },
        mobileSignIn: {
            mint: vi.fn().mockResolvedValue({}),
            decide: vi.fn().mockResolvedValue({}),
        },
        mobileApp: {
            createLink: vi.fn().mockResolvedValue({}),
        },
        mobilePushNotification: {
            registerInstallation: vi.fn().mockResolvedValue(undefined),
            registerPushToStartToken: vi.fn().mockResolvedValue(undefined),
            revokeInstallation: vi.fn().mockResolvedValue(undefined),
        },
    };
    const app = express();
    app.use((request, _response, next) => {
        request.account = buildAccount();
        Object.assign(request, { sessionID: 'session-id' });
        request.headers.origin = new URL(lightdashConfig.siteUrl).origin;
        request.services = {
            getAgentConnectionApprovalService: () =>
                services.agentConnectionApproval,
            getMobileSignInService: () => services.mobileSignIn,
            getMobileAppService: () => services.mobileApp,
            getMobilePushNotificationService: () =>
                services.mobilePushNotification,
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

describe('credential-minting routes in demo mode', () => {
    const originalMode = lightdashConfig.mode;
    afterEach(() => {
        lightdashConfig.mode = originalMode;
    });

    test.each(routes)(
        '$method $path is refused in demo mode',
        async ({ method, path, body, service, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const { call, services } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(401);
            expect(result.body.error).toBe('Action not available in demo');
            expect(
                (services[service] as Record<string, ReturnType<typeof vi.fn>>)[
                    serviceMethod
                ],
            ).not.toHaveBeenCalled();
        },
    );

    test.each(routes)(
        '$method $path still works outside demo mode',
        async ({ method, path, body, service, serviceMethod }) => {
            lightdashConfig.mode = LightdashMode.DEFAULT;
            const { call, services } = setup();

            const result = await call(method, path, body);

            expect(result.status).toBe(200);
            expect(
                (services[service] as Record<string, ReturnType<typeof vi.fn>>)[
                    serviceMethod
                ],
            ).toHaveBeenCalledTimes(1);
        },
    );
});
