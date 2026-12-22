import { act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHookWithProviders } from '../testing/testUtils';
import { useCreatePendingSignup } from './usePendingSignup';

const { lightdashApi, getRecaptchaToken } = vi.hoisted(() => ({
    lightdashApi: vi.fn(),
    getRecaptchaToken: vi.fn(),
}));

vi.mock('../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => lightdashApi,
}));
vi.mock('../utils/recaptcha', () => ({ getRecaptchaToken }));

describe('useCreatePendingSignup', () => {
    beforeEach(() => {
        lightdashApi.mockReset();
        getRecaptchaToken.mockReset();
    });

    it('gets a fresh signup token for each request, including resends', async () => {
        getRecaptchaToken
            .mockResolvedValueOnce('first-token')
            .mockResolvedValueOnce('second-token');
        const { result } = renderHookWithProviders(() =>
            useCreatePendingSignup('site-key'),
        );
        const email = 'user@example.com';

        await act(async () => {
            await result.current.mutateAsync(email);
            await result.current.mutateAsync(email);
        });

        expect(getRecaptchaToken.mock.calls).toEqual([
            ['site-key', 'signup_email_otp_request'],
            ['site-key', 'signup_email_otp_request'],
        ]);
        expect(lightdashApi.mock.calls.map(([request]) => request)).toEqual([
            {
                url: '/user/signup',
                method: 'POST',
                body: JSON.stringify({ email, recaptchaToken: 'first-token' }),
            },
            {
                url: '/user/signup',
                method: 'POST',
                body: JSON.stringify({ email, recaptchaToken: 'second-token' }),
            },
        ]);
    });

    it('requests a code without a token when CAPTCHA is off', async () => {
        const { result } = renderHookWithProviders(() =>
            useCreatePendingSignup(),
        );
        const email = 'user@example.com';

        await act(async () => {
            await result.current.mutateAsync(email);
        });

        expect(getRecaptchaToken).not.toHaveBeenCalled();
        expect(lightdashApi).toHaveBeenCalledWith({
            url: '/user/signup',
            method: 'POST',
            body: JSON.stringify({ email }),
        });
    });
});
