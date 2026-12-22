import { Ability } from '@casl/ability';
import {
    OpenIdIdentityIssuerType,
    OrganizationMemberRole,
    SessionUser,
} from '@lightdash/common';
import {
    GoogleCallbackParameters,
    Profile,
    VerifyCallback,
} from 'passport-google-oauth20';
import { UserService } from '../../../services/UserService';
import { googleStrategyVerify } from './googleStrategy';

const user = {
    userUuid: '11111111-1111-4111-8111-111111111111',
    userId: 1,
    email: 'lightdash@example.com',
    firstName: 'Lightdash',
    lastName: 'User',
    organizationUuid: '22222222-2222-4222-8222-222222222222',
    organizationName: 'Test',
    organizationCreatedAt: new Date(),
    isTrackingAnonymized: false,
    isMarketingOptedIn: false,
    isSetupComplete: true,
    role: OrganizationMemberRole.ADMIN,
    isActive: true,
    ability: new Ability(),
    abilityRules: [],
    timezone: null,
    avatarUrl: null,
    avatarGradient: null,
    createdAt: new Date(),
    updatedAt: new Date(),
} as SessionUser;

const profile = {
    id: 'shared-google-subject',
    emails: [{ value: 'shared@example.com', verified: true }],
    name: { givenName: 'Shared', familyName: 'Account' },
} as unknown as Profile;

const params = {
    scope: 'openid email https://www.googleapis.com/auth/bigquery',
} as GoogleCallbackParameters;

const createUserService = () => ({
    storeOAuthGrant: vi.fn<UserService['storeOAuthGrant']>(async () => {}),
    fillMissingNamesFromGoogle: vi.fn<
        UserService['fillMissingNamesFromGoogle']
    >(async (sessionUser) => sessionUser),
    loginWithOpenId: vi.fn<UserService['loginWithOpenId']>(async () => user),
    createBigqueryWarehouseCredentials: vi.fn<
        UserService['createBigqueryWarehouseCredentials']
    >(async () => {}),
});

describe('googleStrategyVerify', () => {
    it('stores a link grant without entering the login identity path', async () => {
        const userService = createUserService();
        const done = vi.fn<VerifyCallback>();
        const req = {
            session: { oauth: { intent: 'link' } },
            user,
            services: { getUserService: () => userService },
        } as unknown as Express.Request;

        await googleStrategyVerify(
            req,
            'access-token',
            'refresh-token',
            params,
            profile,
            done,
        );

        expect(userService.storeOAuthGrant).toHaveBeenCalledWith(
            user,
            OpenIdIdentityIssuerType.GOOGLE,
            'refresh-token',
            ['openid', 'email', 'https://www.googleapis.com/auth/bigquery'],
            expect.objectContaining({
                subject: profile.id,
                email: profile.emails?.[0].value,
            }),
        );
        expect(userService.loginWithOpenId).not.toHaveBeenCalled();
        expect(
            userService.createBigqueryWarehouseCredentials,
        ).toHaveBeenCalledWith(user, 'refresh-token');
        expect(done).toHaveBeenCalledWith(null, user);
    });

    it('rejects a Google profile whose email is not verified before logging in', async () => {
        const userService = createUserService();
        const done = vi.fn<VerifyCallback>();
        const req = {
            // The last proxy, which must not be recorded
            ip: '10.0.0.1',
            socket: { remoteAddress: '127.0.0.1' },
            get: vi.fn((name: string) =>
                name === 'user-agent' ? 'test-agent' : undefined,
            ),
            session: { oauth: {} },
            services: { getUserService: () => userService },
        } as unknown as Express.Request;
        const unverifiedProfile = {
            ...profile,
            emails: [{ value: 'shared@example.com', verified: false }],
        } as unknown as Profile;

        await googleStrategyVerify(
            req,
            'access-token',
            'refresh-token',
            params,
            unverifiedProfile,
            done,
        );

        expect(userService.loginWithOpenId).not.toHaveBeenCalled();
        expect(done).toHaveBeenCalledWith(null, undefined, {
            message:
                'Authentication failed: email is not verified in Google profile.',
        });
    });

    it('stores the grant separately after a login flow', async () => {
        const userService = createUserService();
        const done = vi.fn<VerifyCallback>();
        const req = {
            // The last proxy, which must not be recorded
            ip: '10.0.0.1',
            socket: { remoteAddress: '127.0.0.1' },
            get: vi.fn((name: string) =>
                name === 'user-agent' ? 'test-agent' : undefined,
            ),
            session: { oauth: {} },
            services: { getUserService: () => userService },
        } as unknown as Express.Request;

        await googleStrategyVerify(
            req,
            'access-token',
            'refresh-token',
            params,
            profile,
            done,
        );

        expect(userService.loginWithOpenId).toHaveBeenCalledWith(
            expect.any(Object),
            undefined,
            undefined,
            undefined,
            { ip: '127.0.0.1', userAgent: 'test-agent' },
            { linkIntentConfirmed: false },
        );
        expect(userService.storeOAuthGrant).toHaveBeenCalledWith(
            user,
            OpenIdIdentityIssuerType.GOOGLE,
            'refresh-token',
            ['openid', 'email', 'https://www.googleapis.com/auth/bigquery'],
            expect.any(Object),
        );
    });

    it('fills blank names from Google when connecting Google while signed in', async () => {
        const userService = createUserService();
        const namelessUser = { ...user, firstName: '', lastName: '' };
        const filledUser = {
            ...user,
            firstName: 'Shared',
            lastName: 'Account',
        };
        userService.fillMissingNamesFromGoogle.mockResolvedValueOnce(
            filledUser,
        );
        const done = vi.fn<VerifyCallback>();
        const req = {
            session: { oauth: { intent: 'link' } },
            user: namelessUser,
            services: { getUserService: () => userService },
        } as unknown as Express.Request;

        await googleStrategyVerify(
            req,
            'access-token',
            'refresh-token',
            params,
            profile,
            done,
        );

        expect(userService.fillMissingNamesFromGoogle).toHaveBeenCalledWith(
            namelessUser,
            expect.objectContaining({
                firstName: 'Shared',
                lastName: 'Account',
                issuerType: OpenIdIdentityIssuerType.GOOGLE,
            }),
        );
        expect(userService.loginWithOpenId).not.toHaveBeenCalled();
        expect(done).toHaveBeenCalledWith(null, filledUser);
    });
});
