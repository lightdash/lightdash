import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../../../testing/testUtils';
import { DesignModeBeacons } from './DesignModeBeacons';
import { DESIGN_MODE_BUTTON_TOUR_ID } from './steps';

describe('DesignModeBeacons', () => {
    it('points at the menu that holds the switch', () => {
        const target = document.createElement('button');
        target.setAttribute('data-tour', DESIGN_MODE_BUTTON_TOUR_ID);
        target.getBoundingClientRect = () => new DOMRect(100, 100, 30, 30);
        document.body.appendChild(target);

        renderWithProviders(<DesignModeBeacons />);
        expect(
            screen.getByRole('button', {
                name: 'Open the menu that holds Design Mode',
            }),
        ).toBeInTheDocument();
        target.remove();
    });
});
