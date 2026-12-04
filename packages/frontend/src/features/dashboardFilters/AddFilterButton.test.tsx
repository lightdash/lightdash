import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    createDashboardTestStore,
    seedDashboardEditState,
} from '../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../testing/DashboardStoreTestProvider';
import { renderWithProviders } from '../../testing/testUtils';
import AddFilterButton from './AddFilterButton';

const mockDashboardContext = vi.hoisted(() => ({
    current: {} as Record<string, unknown>,
}));
vi.mock('../../providers/Dashboard/useDashboardContext', () => ({
    default: vi.fn((selector) => selector(mockDashboardContext.current)),
}));

describe('AddFilterButton for a viewer with adding disabled', () => {
    beforeEach(() => {
        mockDashboardContext.current = {
            allFilterableFields: [],
            isLoadingDashboardFilters: false,
            isFetchingDashboardFilters: false,
        };
    });

    it.each([
        [false, null],
        [true, 'Reset all filters'],
    ])(
        'draws nothing until filters change, then only the reset (changed: %s)',
        (haveFiltersChanged, shownLabel) => {
            renderWithProviders(
                <DashboardStoreTestProvider
                    store={seedDashboardEditState(
                        createDashboardTestStore({ haveFiltersChanged }),
                        { isAddFilterDisabled: true },
                    )}
                >
                    <AddFilterButton
                        isEditMode={false}
                        editModeAction={null}
                        onAdd={vi.fn()}
                        onResetDashboardFilters={vi.fn()}
                    />
                </DashboardStoreTestProvider>,
            );
            expect(
                screen.queryByRole('button', { name: /add filter/i }),
            ).not.toBeInTheDocument();
            if (shownLabel === null) {
                expect(
                    screen.queryByRole('button', {
                        name: 'Reset all filters',
                    }),
                ).not.toBeInTheDocument();
            } else {
                expect(
                    screen.getByRole('button', { name: shownLabel }),
                ).toBeInTheDocument();
            }
        },
    );
});
