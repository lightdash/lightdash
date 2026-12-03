import { LightdashMode } from '@lightdash/common';
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import useApp from '../../providers/App/useApp';
import { renderWithProviders } from '../../testing/testUtils';
import HeadwayMenuItem from './HeadwayMenuItem';

const HEADWAY_SCRIPT = 'script[src="https://cdn.headwayapp.co/widget.js"]';

const HealthMode = () => {
    const { health } = useApp();
    return <output>{health.data?.mode ?? 'loading'}</output>;
};

const renderItem = (mode: LightdashMode) =>
    renderWithProviders(
        <>
            <HealthMode />
            <HeadwayMenuItem projectUuid="project-1" />
        </>,
        { health: { mode } },
    );

afterEach(() => {
    document.head.querySelectorAll(HEADWAY_SCRIPT).forEach((s) => s.remove());
});

describe('HeadwayMenuItem', () => {
    it('does not load the Headway script in demo mode', async () => {
        renderItem(LightdashMode.DEMO);

        expect(await screen.findByText(LightdashMode.DEMO)).toBeInTheDocument();
        expect(document.head.querySelector(HEADWAY_SCRIPT)).toBeNull();
        expect(
            screen.queryByRole('button', { name: "What's new?" }),
        ).not.toBeInTheDocument();
    });

    it('loads the Headway script outside demo mode', async () => {
        renderItem(LightdashMode.CLOUD_BETA);

        expect(
            await screen.findByText(LightdashMode.CLOUD_BETA),
        ).toBeInTheDocument();
        expect(document.head.querySelector(HEADWAY_SCRIPT)).not.toBeNull();
    });
});
