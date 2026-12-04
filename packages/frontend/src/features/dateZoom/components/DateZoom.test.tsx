import { DateGranularity, type Dashboard } from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
    createDashboardTestStore,
    seedDashboardEditState,
} from '../../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../../testing/DashboardStoreTestProvider';
import { renderWithProviders } from '../../../testing/testUtils';
import { DateZoom } from './DateZoom';

const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../../../providers/Tracking/useTracking', () => ({
    default: () => ({ track }),
}));
const config = {
    isDateZoomDisabled: false,
    dateZoomConfig: {
        controls: [
            {
                uuid: 'z1',
                name: 'Revenue zoom',
                granularity: DateGranularity.WEEK,
            },
            {
                uuid: 'z2',
                name: 'Orders zoom',
                granularity: DateGranularity.MONTH,
                hidden: true,
            },
        ],
        tileTargets: {
            t1: { controlUuid: 'z1', fieldId: 'orders_date', tableName: 'o' },
            t2: { controlUuid: 'z2', fieldId: 'orders_date', tableName: 'o' },
        },
    },
};

describe('DateZoom', () => {
    it("picks a viewer's Default zoom at once, tracked, and None clears it", async () => {
        const user = userEvent.setup();
        const store = createDashboardTestStore({
            isEditMode: false,
            // A tile in no named zoom: the Default zoom governs it
            chartZoomableFieldsByTileUuid: {
                t3: [
                    {
                        fieldId: 'orders_date',
                        label: 'Order date',
                        tableName: 'o',
                    },
                ],
            },
            source: { embedDashboard: { config } as unknown as Dashboard },
        });
        seedDashboardEditState(store, { dashboard: { config } });
        renderWithProviders(
            <DashboardStoreTestProvider store={store}>
                <DateZoom />
            </DashboardStoreTestProvider>,
        );
        await user.click(screen.getByRole('button', { name: 'Default zoom' }));
        await user.click(screen.getByRole('menuitem', { name: 'Week' }));
        expect(store.getState().dateZoom.granularity).toBe(
            DateGranularity.WEEK,
        );
        expect(track).toHaveBeenLastCalledWith(
            expect.objectContaining({
                properties: { granularity: DateGranularity.WEEK },
            }),
        );
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        await user.click(
            screen.getByRole('button', { name: 'Default zoom · Week' }),
        );
        await user.click(screen.getByRole('menuitem', { name: 'None' }));
        expect(store.getState().dateZoom.granularity).toBeUndefined();
        expect(track).toHaveBeenLastCalledWith(
            expect.objectContaining({ properties: { granularity: 'default' } }),
        );
    });

    it("draws a viewer's quiet Default zoom with its grain, or the name alone", async () => {
        const user = userEvent.setup();
        const store = createDashboardTestStore({
            isEditMode: false,
            // A tile in no named zoom: the Default zoom governs it
            chartZoomableFieldsByTileUuid: {
                t3: [
                    {
                        fieldId: 'orders_date',
                        label: 'Order date',
                        tableName: 'o',
                    },
                ],
            },
            source: { embedDashboard: { config } as unknown as Dashboard },
        });
        seedDashboardEditState(store, { dashboard: { config } });
        renderWithProviders(
            <DashboardStoreTestProvider store={store}>
                <DateZoom isQuiet />
            </DashboardStoreTestProvider>,
        );
        const button = screen.getByRole('button', { name: 'Default zoom' });
        expect(button).toHaveAttribute('data-variant', 'subtle');
        await user.click(button);
        // "None" stays in the menu, never on the button
        expect(
            screen.getByRole('menuitem', { name: 'None' }),
        ).toBeInTheDocument();
        await user.click(screen.getByRole('menuitem', { name: 'Week' }));
        expect(
            screen.getByRole('button', { name: 'Default zoom Week' }),
        ).toBeInTheDocument();
    });
});
