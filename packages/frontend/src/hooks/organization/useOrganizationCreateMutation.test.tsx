import { act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHookWithProviders } from '../../testing/testUtils';
import { useOrganizationCreateMutation } from './useOrganizationCreateMutation';

const { lightdashApi, getRecaptchaToken } = vi.hoisted(() => ({
    lightdashApi: vi.fn(),
    getRecaptchaToken: vi.fn(),
}));

vi.mock('../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => lightdashApi,
}));
vi.mock('../../utils/recaptcha', () => ({ getRecaptchaToken }));

describe('useOrganizationCreateMutation', () => {
    beforeEach(() => {
        lightdashApi.mockReset();
        getRecaptchaToken.mockReset();
    });

    it.each([
        { siteKey: 'site-key', recaptchaToken: 'test-token' },
        { siteKey: undefined, recaptchaToken: undefined },
    ])(
        'submits the organization with the configured CAPTCHA setting ($siteKey)',
        async ({ siteKey, recaptchaToken }) => {
            getRecaptchaToken.mockResolvedValue(recaptchaToken);
            const { result } = renderHookWithProviders(() =>
                useOrganizationCreateMutation(siteKey),
            );
            const name = 'Test workspace';

            await act(async () => {
                await result.current.mutateAsync({ name });
            });

            if (siteKey) {
                expect(getRecaptchaToken).toHaveBeenCalledWith(
                    siteKey,
                    'organization_create',
                );
            } else {
                expect(getRecaptchaToken).not.toHaveBeenCalled();
            }
            expect(lightdashApi).toHaveBeenCalledWith({
                url: '/org',
                method: 'PUT',
                body: JSON.stringify({ name, recaptchaToken }),
            });
        },
    );
});
