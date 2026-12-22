// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRecaptchaToken } from './recaptcha';

describe('getRecaptchaToken', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('requests a fresh token for each action using the same site key', async () => {
        const execute = vi
            .fn<
                (
                    siteKey: string,
                    options: { action: string },
                ) => Promise<string>
            >()
            .mockResolvedValueOnce('reset-token')
            .mockResolvedValueOnce('example-token');
        vi.stubGlobal('grecaptcha', {
            enterprise: {
                ready: (callback: () => void) => callback(),
                execute,
            },
        });

        await expect(
            getRecaptchaToken('site-key', 'password_reset'),
        ).resolves.toBe('reset-token');
        await expect(
            getRecaptchaToken('site-key', 'example_action'),
        ).resolves.toBe('example-token');
        expect(execute.mock.calls).toEqual([
            ['site-key', { action: 'password_reset' }],
            ['site-key', { action: 'example_action' }],
        ]);
    });

    it('clears its timeout when reCAPTCHA returns a thenable without finally', async () => {
        vi.useFakeTimers();
        vi.stubGlobal('grecaptcha', {
            enterprise: {
                ready: (callback: () => void) => callback(),
                execute: () => ({
                    then: (onFulfilled: (token: string) => void) => {
                        onFulfilled('token');
                        return {};
                    },
                }),
            },
        });

        await expect(
            getRecaptchaToken('site-key', 'password_reset'),
        ).resolves.toBe('token');
        expect(vi.getTimerCount()).toBe(0);
    });
});
