import { ForbiddenError } from '@lightdash/common';
import { type Request } from 'express';
import { fromOauth } from '../auth/account/account';
import { defaultSessionUser } from '../auth/account/account.mock';
import { type ServiceRepository } from '../services/ServiceRepository';
import { UserController } from './userController';

const oauthRequest = (scopes: string[]) =>
    ({
        account: fromOauth(
            defaultSessionUser,
            { accessToken: 'secret', client: { id: 'client' }, scope: scopes },
            {
                mode: 'enforce',
                getRequest: () => ({
                    method: 'GET',
                    routeTemplate: '/user/me/email/status',
                }),
            },
        ),
    }) as unknown as Request;

const setup = () => {
    const getPrimaryEmailStatus = vi.fn(async () => ({
        email: 'demo@lightdash.com',
        isVerified: true,
    }));
    const controller = new UserController({
        getUserService: () => ({ getPrimaryEmailStatus }),
    } as unknown as ServiceRepository);
    return { controller, getPrimaryEmailStatus };
};

describe('UserController.getEmailVerificationStatus', () => {
    it('lets a read-only OAuth token read email status', async () => {
        const { controller, getPrimaryEmailStatus } = setup();
        await expect(
            controller.getEmailVerificationStatus(oauthRequest(['read'])),
        ).resolves.toMatchObject({ status: 'ok' });
        expect(getPrimaryEmailStatus).toHaveBeenCalledTimes(1);
    });

    it('refuses passcode verification to a read-only OAuth token before consuming the code', async () => {
        const { controller, getPrimaryEmailStatus } = setup();
        await expect(
            controller.getEmailVerificationStatus(
                oauthRequest(['read']),
                '123456',
            ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(getPrimaryEmailStatus).not.toHaveBeenCalled();
    });

    it('lets a write OAuth token verify a passcode', async () => {
        const { controller, getPrimaryEmailStatus } = setup();
        await expect(
            controller.getEmailVerificationStatus(
                oauthRequest(['write']),
                '123456',
            ),
        ).resolves.toMatchObject({ status: 'ok' });
        expect(getPrimaryEmailStatus).toHaveBeenCalledWith(
            expect.anything(),
            '123456',
        );
    });
});
