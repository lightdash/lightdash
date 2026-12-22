import { describe, expect, it, vi } from 'vitest';
import { createSnowflakePassportStrategy } from './snowflakeStrategy';

vi.mock('../../../config/lightdashConfig', async () => {
    const { lightdashConfigMock } =
        await import('../../../config/lightdashConfig.mock');
    return {
        lightdashConfig: {
            ...lightdashConfigMock,
            siteUrl: 'https://lightdash.example',
            auth: {
                ...lightdashConfigMock.auth,
                snowflake: {
                    ...lightdashConfigMock.auth.snowflake,
                    authorizationEndpoint:
                        'https://account.snowflake.example/oauth/authorize',
                    tokenEndpoint:
                        'https://account.snowflake.example/oauth/token-request',
                    clientId: 'client-id',
                    clientSecret: 'client-secret',
                },
            },
        },
    };
});

const createStrategy = () => {
    const strategy = Object.create(createSnowflakePassportStrategy()!);
    const exchange = vi.fn();
    strategy._oauth2 = { ...strategy._oauth2, getOAuthAccessToken: exchange };
    strategy.fail = vi.fn();
    strategy.error = vi.fn();
    return { strategy, exchange };
};

describe('snowflakePassportStrategy', () => {
    it('exchanges a code only for state issued to the same session', async () => {
        const { strategy, exchange } = createStrategy();
        const session = {};
        const redirectUrl = await new Promise<string>((resolve) => {
            strategy.redirect = resolve;
            strategy.authenticate({ query: {}, session });
        });
        const state = new URL(redirectUrl).searchParams.get('state');
        expect(state).toEqual(expect.any(String));

        const query = { code: 'authorized-code', state };
        strategy.authenticate({ query, session: {} });
        expect(exchange).not.toHaveBeenCalled();
        expect(strategy.fail).toHaveBeenCalledWith(expect.anything(), 403);

        strategy.authenticate({ query, session });
        expect(exchange).toHaveBeenCalledOnce();
        expect(strategy.error).not.toHaveBeenCalled();
    });

    it.each([undefined, 'unrelated-state'])(
        'rejects an unsolicited callback with state %s before exchanging the code',
        (state) => {
            const { strategy, exchange } = createStrategy();
            strategy.authenticate({
                query: { code: 'attacker-code', state },
                session: {},
            });
            expect(exchange).not.toHaveBeenCalled();
            expect(strategy.fail).toHaveBeenCalledWith(expect.anything(), 403);
            expect(strategy.error).not.toHaveBeenCalled();
        },
    );
});
