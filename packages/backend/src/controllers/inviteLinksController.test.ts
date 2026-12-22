import { type CreateInviteLink, type SessionUser } from '@lightdash/common';
import express from 'express';
import { fromApiKey } from '../auth/account/account';
import { type ServiceRepository } from '../services/ServiceRepository';
import { sessionUser } from '../services/UserService.mock';
import { InviteLinksController } from './inviteLinksController';

describe('InviteLinksController', () => {
    test('activates an invite, logs in the session, and returns the registration response shape', async () => {
        const activateUserFromInviteWithoutPassword = vi.fn(
            async () => sessionUser,
        );
        const services = {
            getUserService: () => ({
                activateUserFromInviteWithoutPassword,
            }),
        } as unknown as ServiceRepository;
        const login = vi.fn(
            (user: SessionUser, done: (error?: Error | null) => void) => done(),
        );
        const req = {
            login,
            socket: { remoteAddress: '203.0.113.7' },
            get: (name: string) =>
                name === 'user-agent' ? 'agent' : undefined,
        } as unknown as express.Request;
        const controller = new InviteLinksController(services);

        await expect(
            controller.activateInviteLink(req, 'invite-code'),
        ).resolves.toEqual({
            status: 'ok',
            results: sessionUser,
        });

        expect(activateUserFromInviteWithoutPassword).toHaveBeenCalledWith(
            'invite-code',
            { ip: '203.0.113.7', userAgent: 'agent' },
        );
        expect(login).toHaveBeenCalledWith(sessionUser, expect.any(Function));
        expect(controller.getStatus()).toBe(200);
    });

    test('creates an invite on behalf of the credential the request used', async () => {
        const createPendingUserAndInviteLink = vi.fn(async () => ({}));
        const services = {
            getUserService: () => ({ createPendingUserAndInviteLink }),
        } as unknown as ServiceRepository;
        const account = fromApiKey(sessionUser, 'token');
        const body = { email: 'new@lightdash.com' } as CreateInviteLink;

        await new InviteLinksController(services).createInviteLink(
            { account } as unknown as express.Request,
            body,
        );

        expect(createPendingUserAndInviteLink).toHaveBeenCalledWith(
            expect.objectContaining({ userUuid: sessionUser.userUuid }),
            body,
            expect.objectContaining({
                type: 'pat',
                uuid: sessionUser.userUuid,
            }),
        );
    });
});
