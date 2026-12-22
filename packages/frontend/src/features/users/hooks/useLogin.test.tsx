import { waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHookWithProviders } from '../../../testing/testUtils';
import { useFetchLoginOptions } from './useLogin';

const { lightdashApi, getRecaptchaToken } = vi.hoisted(() => ({
    lightdashApi: vi.fn(),
    getRecaptchaToken: vi.fn(),
}));

vi.mock('../../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => lightdashApi,
}));
vi.mock('../../../utils/recaptcha', () => ({ getRecaptchaToken }));

const loginOptions = {
    showOptions: ['email'],
    forceRedirect: false,
    redirectUri: undefined,
};

describe('useFetchLoginOptions', () => {
    beforeEach(() => {
        lightdashApi.mockReset().mockResolvedValue(loginOptions);
        getRecaptchaToken.mockReset();
    });

    const fetchWith = async (props: {
        email?: string;
        recaptchaSiteKey?: string;
    }) => {
        const { result } = renderHookWithProviders(() =>
            useFetchLoginOptions(props),
        );
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        return lightdashApi.mock.calls[0][0];
    };

    it('sends a CAPTCHA token with the email', async () => {
        getRecaptchaToken.mockResolvedValueOnce('a-token');

        const request = await fetchWith({
            email: 'user@example.com',
            recaptchaSiteKey: 'site-key',
        });

        expect(getRecaptchaToken).toHaveBeenCalledWith(
            'site-key',
            'login_options',
        );
        expect(request).toMatchObject({
            url: '/user/login-options?email=user%40example.com',
            headers: { 'X-Recaptcha-Token': 'a-token' },
        });
    });

    it('still asks for the options when the CAPTCHA cannot give a token', async () => {
        getRecaptchaToken.mockRejectedValueOnce(new Error('blocked'));

        const request = await fetchWith({
            email: 'user@example.com',
            recaptchaSiteKey: 'site-key',
        });

        expect(request.headers).toBeUndefined();
    });

    it('asks for no token before an email is entered', async () => {
        const request = await fetchWith({ recaptchaSiteKey: 'site-key' });

        expect(getRecaptchaToken).not.toHaveBeenCalled();
        expect(request).toMatchObject({ url: '/user/login-options' });
    });

    it('asks for no token when the CAPTCHA is off', async () => {
        const request = await fetchWith({ email: 'user@example.com' });

        expect(getRecaptchaToken).not.toHaveBeenCalled();
        expect(request.headers).toBeUndefined();
    });
});
