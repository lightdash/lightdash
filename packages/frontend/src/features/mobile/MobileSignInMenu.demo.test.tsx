import { FeatureFlags, LightdashMode } from '@lightdash/common';
import { screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useApp from '../../providers/App/useApp';
import { mockedLightdashApi } from '../../testing/mockedLightdashApi';
import { renderWithProviders } from '../../testing/testUtils';
import { MobileSignInMenu } from './MobileSignInMenu';

vi.mock('../../api');
vi.mock('../../hooks/health/useHealth', () => ({
    default: () => ({ data: { siteUrl: 'https://app.example.com' } }),
}));
vi.mock('../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: (id: string) => ({
        data: { id, enabled: id === FeatureFlags.MobileAppAccess },
        isLoading: false,
        isError: false,
    }),
}));

const HealthMode = () => {
    const { health } = useApp();
    return <output>{health.data?.mode ?? 'loading'}</output>;
};

const renderMenu = (mode: LightdashMode) =>
    renderWithProviders(
        <MemoryRouter initialEntries={['/projects/p1/saved/c1']}>
            <HealthMode />
            <MobileSignInMenu />
        </MemoryRouter>,
        { health: { mode } },
    );

const mobileItem = () =>
    screen.queryByRole('button', { name: 'Sign in on your phone' });

beforeEach(() => {
    mockedLightdashApi.mockReset();
    mockedLightdashApi.mockResolvedValue(undefined);
});

describe('MobileSignInMenu in demo mode', () => {
    it('hides the phone sign-in prompt in demo mode', async () => {
        renderMenu(LightdashMode.DEMO);

        expect(await screen.findByText(LightdashMode.DEMO)).toBeInTheDocument();
        expect(mobileItem()).not.toBeInTheDocument();
    });

    it('shows the phone sign-in prompt outside demo mode', async () => {
        renderMenu(LightdashMode.CLOUD_BETA);

        expect(
            await screen.findByText(LightdashMode.CLOUD_BETA),
        ).toBeInTheDocument();
        expect(mobileItem()).toBeInTheDocument();
    });
});
