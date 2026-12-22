import { Ability } from '@casl/ability';
import {
    ForbiddenError,
    NotFoundError,
    PossibleAbilities,
} from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import { fromSession } from '../auth/account/account';
import { defaultSessionUser } from '../auth/account/account.mock';
import { PersonalAccessTokenModel } from '../models/DashboardModel/PersonalAccessTokenModel';
import { PersonalAccessTokenService } from './PersonalAccessTokenService';

const TOKEN_UUID = 'token-uuid';

const buildService = (deleteResult: number) => {
    const personalAccessTokenModel = {
        delete: vi
            .fn<PersonalAccessTokenModel['delete']>()
            .mockResolvedValue(deleteResult),
    };
    const analytics = { track: vi.fn() };
    const service = new PersonalAccessTokenService({
        lightdashConfig: {} as never,
        analytics: analytics as never,
        personalAccessTokenModel:
            personalAccessTokenModel as unknown as PersonalAccessTokenModel,
        featureFlagModel: { get: vi.fn() } as never,
    });
    return { service, personalAccessTokenModel, analytics };
};

const accountWithAbility = (grantTokenAccess: boolean) =>
    fromSession(
        {
            ...defaultSessionUser,
            ability: new Ability<PossibleAbilities>(
                grantTokenAccess
                    ? [{ subject: 'PersonalAccessToken', action: ['manage'] }]
                    : [],
            ),
        },
        'session-cookie',
    );

const canManageTokens = () => accountWithAbility(true);

describe('PersonalAccessTokenService.deletePersonalAccessToken', () => {
    it('deletes the callers own token and tracks the event', async () => {
        const { service, personalAccessTokenModel, analytics } =
            buildService(1);
        const account = canManageTokens();

        await service.deletePersonalAccessToken(account, TOKEN_UUID);

        expect(personalAccessTokenModel.delete).toHaveBeenCalledWith({
            userUuid: account.user.id,
            personalAccessTokenUuid: TOKEN_UUID,
        });
        expect(analytics.track).toHaveBeenCalledTimes(1);
    });

    it('rejects with NotFoundError when the token is not the callers', async () => {
        const { service, analytics } = buildService(0);

        await expect(
            service.deletePersonalAccessToken(canManageTokens(), TOKEN_UUID),
        ).rejects.toThrow(NotFoundError);
        expect(analytics.track).not.toHaveBeenCalled();
    });

    it('rejects with ForbiddenError without the ability', async () => {
        const { service, personalAccessTokenModel } = buildService(1);

        await expect(
            service.deletePersonalAccessToken(
                accountWithAbility(false),
                TOKEN_UUID,
            ),
        ).rejects.toThrow(ForbiddenError);
        expect(personalAccessTokenModel.delete).not.toHaveBeenCalled();
    });
});
