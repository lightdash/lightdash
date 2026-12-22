import { LightdashError } from '@lightdash/common';
import express, { type ErrorRequestHandler } from 'express';
import { once } from 'node:events';
import { request as httpRequest, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { buildAccount } from '../auth/account/account.mock';
import { lightdashConfig } from '../config/lightdashConfig';
import { type ServiceRepository } from '../services/ServiceRepository';
import { userRouter } from './userRouter';

const siteOrigin = new URL(lightdashConfig.siteUrl).origin;

const setup = async () => {
    const updatePassword = vi.fn().mockResolvedValue(undefined);
    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: false }));
    app.use((request, _response, next) => {
        request.services = {
            getUserService: () => ({ updatePassword }),
        } as unknown as ServiceRepository;
        // A signed-in browser session, as the cookie would give.
        request.account = buildAccount();
        request.user = { userUuid: 'user-uuid' } as Express.User;
        request.isAuthenticated = (() =>
            true) as typeof request.isAuthenticated;
        request.logout = ((done: (err?: unknown) => void) =>
            done()) as typeof request.logout;
        request.session = {
            save: (done: (err?: unknown) => void) => done(),
        } as typeof request.session;
        next();
    });
    app.use('/api/v1/user', userRouter);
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
    // The body is a form post: the kind another site can send with no preflight.
    const postPassword = (headers: Record<string, string>) =>
        new Promise<number>((resolve, reject) => {
            const body = 'password=&newPassword=attacker-chosen';
            const req = httpRequest(
                {
                    host: '127.0.0.1',
                    port,
                    method: 'POST',
                    path: '/api/v1/user/password',
                    headers: {
                        'content-type': 'application/x-www-form-urlencoded',
                        'content-length': Buffer.byteLength(body),
                        ...headers,
                    },
                },
                (res) => {
                    res.resume();
                    res.on('end', () => resolve(res.statusCode ?? 0));
                },
            );
            req.on('error', reject);
            req.end(body);
        });
    return { server, postPassword, updatePassword };
};

describe('POST /api/v1/user/password', () => {
    let context: Awaited<ReturnType<typeof setup>>;

    beforeEach(async () => {
        context = await setup();
    });

    afterEach(async () => {
        context.server.close();
        await once(context.server, 'close');
    });

    it('refuses a form posted from another site', async () => {
        const status = await context.postPassword({
            origin: 'https://attacker.example',
        });

        expect(status).toBe(403);
        expect(context.updatePassword).not.toHaveBeenCalled();
    });

    it('accepts a request from the app', async () => {
        const status = await context.postPassword({ origin: siteOrigin });

        expect(status).toBe(200);
        expect(context.updatePassword).toHaveBeenCalledOnce();
    });
});
