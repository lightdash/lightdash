import express from 'express';
import { once } from 'node:events';
import { request as httpRequest, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { buildAccount } from '../auth/account/account.mock';
import { continueSessionAtVersion } from '../auth/continueSession';
import { type ServiceRepository } from '../services/ServiceRepository';
import { userRouter } from './userRouter';

vi.mock('../auth/continueSession', () => ({
    continueSessionAtVersion: vi.fn().mockResolvedValue(undefined),
}));

type UpdateOptions = {
    sessionId: string;
    onSessionEnded: (sessionVersion: number) => Promise<void>;
};

const setup = async () => {
    // Stands in for the service: reports ended sessions only for a new email
    const updateUser = vi.fn(
        async (
            _user: unknown,
            body: { email: string },
            _context: unknown,
            { onSessionEnded }: UpdateOptions,
        ) => {
            if (body.email !== 'old@lightdash.com') {
                await onSessionEnded(7);
            }
            if (body.email === 'code-fails@lightdash.com') {
                throw new Error('SMTP down');
            }
            return { userUuid: 'user-uuid', email: body.email };
        },
    );
    const app = express();
    app.use(express.json());
    app.use((request, _response, next) => {
        request.services = {
            getUserService: () => ({ updateUser }),
        } as unknown as ServiceRepository;
        // A signed-in browser session, as the cookie would give.
        request.account = buildAccount();
        request.user = {
            userUuid: 'user-uuid',
            email: 'old@lightdash.com',
        } as Express.User;
        request.isAuthenticated = (() =>
            true) as typeof request.isAuthenticated;
        request.sessionID = 'session-id';
        next();
    });
    app.use('/api/v1/user', userRouter);
    const server: Server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    // The unit test setup stubs global fetch, so use node:http directly.
    const patchMe = (email: string) =>
        new Promise<number>((resolve, reject) => {
            const body = JSON.stringify({ email });
            const req = httpRequest(
                {
                    host: '127.0.0.1',
                    port,
                    method: 'PATCH',
                    path: '/api/v1/user/me',
                    headers: {
                        'content-type': 'application/json',
                        'content-length': Buffer.byteLength(body),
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
    return { server, patchMe, updateUser };
};

describe('PATCH /api/v1/user/me', () => {
    let context: Awaited<ReturnType<typeof setup>>;

    beforeEach(async () => {
        vi.mocked(continueSessionAtVersion).mockClear();
        context = await setup();
    });

    afterEach(async () => {
        context.server.close();
        await once(context.server, 'close');
    });

    it('keeps the caller signed in at the version the email change moved to', async () => {
        const status = await context.patchMe('new@lightdash.com');

        expect(status).toBe(200);
        expect(continueSessionAtVersion).toHaveBeenCalledExactlyOnceWith(
            expect.anything(),
            7,
        );
    });

    it('tells the service which session is making the change', async () => {
        await context.patchMe('new@lightdash.com');

        expect(context.updateUser).toHaveBeenCalledExactlyOnceWith(
            expect.anything(),
            { email: 'new@lightdash.com' },
            expect.anything(),
            expect.objectContaining({ sessionId: 'session-id' }),
        );
    });

    it('leaves the session alone when the update did not end it', async () => {
        const status = await context.patchMe('old@lightdash.com');

        expect(status).toBe(200);
        expect(continueSessionAtVersion).not.toHaveBeenCalled();
    });

    it('still answers ok when the session cannot be kept', async () => {
        vi.mocked(continueSessionAtVersion).mockRejectedValueOnce(
            new Error('store down'),
        );

        const status = await context.patchMe('new@lightdash.com');

        expect(status).toBe(200);
    });

    it('keeps the caller signed in when the update fails after the change is saved', async () => {
        const status = await context.patchMe('code-fails@lightdash.com');

        expect(status).toBe(500);
        expect(continueSessionAtVersion).toHaveBeenCalledOnce();
    });
});
