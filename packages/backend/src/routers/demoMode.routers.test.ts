import { LightdashError, LightdashMode } from '@lightdash/common';
import express, { type ErrorRequestHandler } from 'express';
import { once } from 'node:events';
import { request as httpRequest, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { buildAccount } from '../auth/account/account.mock';
import { lightdashConfig } from '../config/lightdashConfig';
import { type ServiceRepository } from '../services/ServiceRepository';
import mcpRouter from './mcpRouter';
import oauthRouter from './oauthRouter';

const projectUuid = 'd15384cb-8326-433a-a9e9-6f6bb22718f6';

const routes = [
    { method: 'POST', path: '/api/v1/mcp' },
    { method: 'GET', path: '/api/v1/mcp' },
    { method: 'POST', path: `/api/v1/mcp/projects/${projectUuid}` },
    { method: 'POST', path: '/api/v1/oauth/register' },
    { method: 'GET', path: '/api/v1/oauth/authorize?client_id=client' },
    { method: 'POST', path: '/api/v1/oauth/authorize' },
] as const;

const setup = async () => {
    const oauthService = {
        getSiteUrl: vi.fn(() => 'https://lightdash.test'),
        registerClient: vi.fn().mockResolvedValue({
            clientId: 'client',
            clientSecret: 'secret',
            clientName: 'client',
            redirectUris: ['https://client.example/callback'],
            grantTypes: ['authorization_code'],
            scopes: [],
            createdAt: new Date(),
        }),
    };
    const mcpService = { canAccessMcp: vi.fn() };
    const app = express();
    app.use(express.json());
    app.use((request, _response, next) => {
        request.services = {
            getOauthService: () => oauthService,
            getMcpService: () => mcpService,
        } as unknown as ServiceRepository;
        // The shared demo visitor is logged in with a browser session.
        request.account = buildAccount();
        request.isAuthenticated = (() =>
            false) as typeof request.isAuthenticated;
        next();
    });
    app.use('/api/v1/mcp', mcpRouter);
    app.use('/api/v1/oauth', oauthRouter);
    const errors: ErrorRequestHandler = (error, _request, response, _next) => {
        response
            .status(error instanceof LightdashError ? error.statusCode : 500)
            .json({ error: error.message });
    };
    app.use(errors);
    const server: Server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    // The unit test setup stubs global fetch, so use node:http directly.
    const call = (method: string, path: string) =>
        new Promise<{ status: number; text: string }>((resolve, reject) => {
            const body =
                method === 'GET'
                    ? undefined
                    : JSON.stringify({
                          client_name: 'client',
                          redirect_uris: ['https://client.example/callback'],
                      });
            const outgoing = httpRequest(
                {
                    host: '127.0.0.1',
                    port,
                    method,
                    path,
                    headers: { 'content-type': 'application/json' },
                },
                (response) => {
                    let text = '';
                    response.setEncoding('utf8');
                    response.on('data', (chunk) => {
                        text += chunk;
                    });
                    response.on('end', () =>
                        resolve({ status: response.statusCode ?? 0, text }),
                    );
                },
            );
            outgoing.on('error', reject);
            outgoing.end(body);
        });
    return { call, server, oauthService, mcpService };
};

describe('MCP and OAuth routers in demo mode', () => {
    const originalMode = lightdashConfig.mode;
    let server: Server | undefined;
    afterEach(() => {
        lightdashConfig.mode = originalMode;
        server?.close();
        server = undefined;
    });

    test.each(routes)(
        '$method $path is refused in demo mode',
        async ({ method, path }) => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const context = await setup();
            server = context.server;

            const result = await context.call(method, path);

            expect(result.status).toBe(401);
            expect(JSON.parse(result.text)).toEqual({
                error: 'Action not available in demo',
            });
            expect(context.oauthService.registerClient).not.toHaveBeenCalled();
            expect(context.mcpService.canAccessMcp).not.toHaveBeenCalled();
        },
    );

    test.each(routes)(
        '$method $path is not refused for demo outside demo mode',
        async ({ method, path }) => {
            lightdashConfig.mode = LightdashMode.DEFAULT;
            const context = await setup();
            server = context.server;

            const result = await context.call(method, path);

            expect(result.text).not.toContain('Action not available in demo');
        },
    );

    test('client registration still works outside demo mode', async () => {
        lightdashConfig.mode = LightdashMode.DEFAULT;
        const context = await setup();
        server = context.server;

        const result = await context.call('POST', '/api/v1/oauth/register');

        expect(result.status).toBe(201);
        expect(context.oauthService.registerClient).toHaveBeenCalledTimes(1);
    });
});
