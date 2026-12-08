import { OpenIdIdentityIssuerType, type HealthState } from '@lightdash/common';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useHasSocialLogin } from './useHasSocialLogin';

const { ssoProviders } = vi.hoisted(() => ({
    ssoProviders: { current: [] as string[] },
}));

vi.mock('../user/useOpenIdentity', () => ({
    useSsoProvidersForEmail: () => ({ data: new Set(ssoProviders.current) }),
}));

const healthWith = (oktaEnabled: boolean) =>
    ({
        auth: {
            google: { enabled: false },
            okta: { enabled: oktaEnabled },
            oneLogin: { enabled: false },
            azuread: { enabled: false },
            oidc: { enabled: false },
        },
    }) as unknown as HealthState;

describe('useHasSocialLogin', () => {
    beforeEach(() => {
        ssoProviders.current = [];
    });

    it('is true for an SSO method of the user organization alone', () => {
        ssoProviders.current = [OpenIdIdentityIssuerType.OKTA];

        const { result } = renderHook(() =>
            useHasSocialLogin(healthWith(false), 'ada@acme.com'),
        );

        expect(result.current).toBe(true);
    });

    it('is true for an instance SSO method', () => {
        const { result } = renderHook(() =>
            useHasSocialLogin(healthWith(true), 'ada@acme.com'),
        );

        expect(result.current).toBe(true);
    });

    it('is false without any SSO method', () => {
        const { result } = renderHook(() =>
            useHasSocialLogin(healthWith(false), 'ada@acme.com'),
        );

        expect(result.current).toBe(false);
    });
});
