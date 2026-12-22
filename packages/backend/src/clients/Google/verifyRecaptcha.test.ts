import { ForbiddenError } from '@lightdash/common';
import prometheus from 'prom-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyRecaptcha } from './verifyRecaptcha';

const request = vi.hoisted(() => vi.fn());
vi.mock('google-auth-library', () => ({
    GoogleAuth: class {
        request = request;
    },
}));

const config = {
    projectId: 'test-project',
    siteKey: 'test-key',
    hostname: 'example.test',
    token: 'test-token',
    expectedAction: 'password_reset',
    minimumScore: 0.5,
};
const tokenProperties = {
    valid: true,
    hostname: 'example.test',
    action: 'password_reset',
};

const verificationSamples = async () =>
    (
        await prometheus.register
            .getSingleMetric('lightdash_recaptcha_verifications_total')
            ?.get()
    )?.values;

describe('verifyRecaptcha', () => {
    beforeEach(() => {
        request.mockReset();
        prometheus.register.resetMetrics();
    });

    it('assesses a token for the configured key and action', async () => {
        request.mockResolvedValue({
            data: { tokenProperties, riskAnalysis: { score: 0.5 } },
        });

        await expect(verifyRecaptcha(config)).resolves.toBeUndefined();
        expect(await verificationSamples()).toEqual([
            {
                labels: { action: 'password_reset', outcome: 'passed' },
                value: 1,
            },
        ]);
        expect(request).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                method: 'POST',
                data: {
                    event: {
                        token: config.token,
                        siteKey: config.siteKey,
                        expectedAction: 'password_reset',
                    },
                },
                retry: false,
            }),
        );
    });

    it('uses the action and score supplied by each caller', async () => {
        const otherAction = {
            ...config,
            expectedAction: 'example_action',
            minimumScore: 0.7,
        };
        const assessment = {
            tokenProperties: {
                ...tokenProperties,
                action: otherAction.expectedAction,
            },
            riskAnalysis: { score: 0.6 },
        };
        request.mockResolvedValue({ data: assessment });

        await expect(verifyRecaptcha(otherAction)).rejects.toBeInstanceOf(
            ForbiddenError,
        );
        await expect(
            verifyRecaptcha({ ...otherAction, minimumScore: 0.6 }),
        ).resolves.toBeUndefined();
        expect(await verificationSamples()).toEqual([
            {
                labels: { action: 'example_action', outcome: 'rejected' },
                value: 1,
            },
            {
                labels: { action: 'example_action', outcome: 'passed' },
                value: 1,
            },
        ]);
        expect(request).toHaveBeenLastCalledWith(
            expect.objectContaining({
                data: {
                    event: {
                        token: config.token,
                        siteKey: config.siteKey,
                        expectedAction: otherAction.expectedAction,
                    },
                },
            }),
        );
    });

    it('rejects missing tokens without calling Google', async () => {
        await expect(
            verifyRecaptcha({ ...config, token: undefined }),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(request).not.toHaveBeenCalled();
        expect(await verificationSamples()).toEqual([
            {
                labels: { action: 'password_reset', outcome: 'rejected' },
                value: 1,
            },
        ]);
    });

    it.each([
        ['expired token', { valid: false, invalidReason: 'EXPIRED' }, 0.9],
        ['replayed token', { valid: false, invalidReason: 'DUPE' }, 0.9],
        ['incorrect hostname', { hostname: 'other.example.test' }, 0.9],
        ['incorrect action', { action: 'signup' }, 0.9],
        ['low score', {}, 0.3],
        ['missing score', {}, undefined],
    ])('rejects a %s', async (_, properties, score) => {
        request.mockResolvedValue({
            data: {
                tokenProperties: { ...tokenProperties, ...properties },
                riskAnalysis: { score },
            },
        });
        await expect(verifyRecaptcha(config)).rejects.toBeInstanceOf(
            ForbiddenError,
        );
        expect(await verificationSamples()).toEqual([
            {
                labels: { action: 'password_reset', outcome: 'rejected' },
                value: 1,
            },
        ]);
    });

    it('returns a retryable error when the assessment fails', async () => {
        request.mockRejectedValue(new Error('Google API unavailable'));
        await expect(verifyRecaptcha(config)).rejects.toMatchObject({
            statusCode: 503,
        });
        expect(await verificationSamples()).toEqual([
            {
                labels: { action: 'password_reset', outcome: 'unavailable' },
                value: 1,
            },
        ]);
    });
});
