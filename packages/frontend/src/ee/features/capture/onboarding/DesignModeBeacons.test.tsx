import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../../../testing/testUtils';
import { DesignModeBeacons } from './DesignModeBeacons';
import { DESIGN_MODE_BUTTON_TOUR_ID } from './steps';
import { AI_PANEL_BUTTON_TOUR_ID } from './tourStorage';

const addTarget = (tourId: string) => {
    const target = document.createElement('button');
    target.setAttribute('data-tour', tourId);
    target.getBoundingClientRect = () => new DOMRect(100, 100, 30, 30);
    document.body.appendChild(target);
};

describe('DesignModeBeacons', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        addTarget(AI_PANEL_BUTTON_TOUR_ID);
        addTarget(DESIGN_MODE_BUTTON_TOUR_ID);
    });

    it('points at the button that opens the AI panel while the panel is closed', () => {
        renderWithProviders(
            <DesignModeBeacons isPanelOpen={false} onDismiss={() => {}} />,
        );
        expect(
            screen.getByRole('button', {
                name: 'Design Mode is in the AI panel',
            }),
        ).toBeInTheDocument();
    });

    it('points at the menu that holds the switch once the panel is open', () => {
        renderWithProviders(
            <DesignModeBeacons isPanelOpen onDismiss={() => {}} />,
        );
        expect(
            screen.getByRole('button', {
                name: 'Open the menu that holds Design Mode',
            }),
        ).toBeInTheDocument();
    });
});
