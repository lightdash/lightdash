import { OpenIdIdentityIssuerType } from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SocialLoginsPanel from '.';

const { ssoProviders } = vi.hoisted(() => ({
    ssoProviders: { current: [] as string[] },
}));

const health = {
    auth: {
        google: { enabled: false, loginPath: '/login/google' },
        okta: { enabled: false, loginPath: '/login/okta' },
        oneLogin: { enabled: false, loginPath: '/login/oneLogin' },
        azuread: { enabled: false, loginPath: '/login/azuread' },
        oidc: { enabled: false, loginPath: '/login/oidc' },
        snowflake: { enabled: false },
        databricks: { enabled: false },
    },
};

vi.mock('../../../hooks/health/useHealth', () => ({
    default: () => ({ data: health }),
}));

vi.mock('../../../providers/App/useApp', () => ({
    default: () => ({
        health: { data: health },
        user: { data: { email: 'ada@acme.com' } },
    }),
}));

vi.mock('../../../hooks/useFlashMessages', () => ({
    useFlashMessages: () => ({ data: undefined }),
}));

vi.mock('../../../hooks/toaster/useToaster', () => ({
    default: () => ({ showToastError: vi.fn() }),
}));

vi.mock('../../../hooks/user/useOpenIdentity', () => ({
    useOpenIdentities: () => ({
        data: Object.fromEntries(
            Object.values(OpenIdIdentityIssuerType).map((issuerType) => [
                issuerType,
                [],
            ]),
        ),
    }),
    useDeleteOpenIdentityMutation: () => ({
        isLoading: false,
        mutate: vi.fn(),
    }),
    useCreateOpenIdLinkIntentMutation: () => ({
        isLoading: false,
        mutateAsync: vi.fn(),
    }),
    useSsoProvidersForEmail: () => ({ data: new Set(ssoProviders.current) }),
}));

const renderPanel = () =>
    render(
        <MantineProvider>
            <SocialLoginsPanel />
        </MantineProvider>,
    );

describe('SocialLoginsPanel', () => {
    beforeEach(() => {
        ssoProviders.current = [];
    });

    it('offers to add the SSO method of the user organization with their email as the login hint', () => {
        ssoProviders.current = [OpenIdIdentityIssuerType.OKTA];

        renderPanel();

        const addButton = screen.getByRole('link', { name: /Add \+/ });
        const href = new URL(
            addButton.getAttribute('href') ?? '',
            'https://example.com',
        );
        expect(href.pathname).toBe('/api/v1/login/okta');
        expect(href.searchParams.get('login_hint')).toBe('ada@acme.com');
    });

    it('offers nothing when neither the instance nor the user organization has an SSO method', () => {
        renderPanel();

        expect(screen.queryByRole('link', { name: /Add \+/ })).toBeNull();
    });
});
