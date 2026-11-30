import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { type ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDashboardTestStore } from '../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../testing/DashboardStoreTestProvider';
import { DashboardFiltersBar } from './DashboardFiltersBar';

const compact = vi.hoisted(() => ({ current: false }));

vi.mock('../../components/common/Page/useCompactContentHeader', () => ({
    useCompactContentHeader: () => compact.current,
}));
vi.mock('../../ee/providers/Embed/useUiStrings', () => ({
    useUiStrings: () => (key: string) => key,
}));

const props: ComponentProps<typeof DashboardFiltersBar> = {
    isEditMode: false,
    hasTilesThatSupportFilters: true,
    hasDashboardTiles: true,
    isDateZoomDisabled: false,
    onCollapse: vi.fn(),
    filterArea: <span data-testid="filter-area" />,
    isCompactDrawerSuppressed: false,
    filtersAlign: 'flex-start',
    defaultZoom: <span data-testid="default-zoom" />,
};

const barElement = (overrides: Partial<typeof props> = {}) => (
    <DashboardStoreTestProvider store={createDashboardTestStore()}>
        <MantineProvider>
            <DashboardFiltersBar {...props} {...overrides} />
        </MantineProvider>
    </DashboardStoreTestProvider>
);

const renderBar = (overrides: Partial<typeof props> = {}) =>
    render(barElement(overrides));

describe('DashboardFiltersBar isCompactDrawerSuppressed', () => {
    beforeEach(() => {
        compact.current = true;
    });

    const drawerButton = () =>
        screen.queryByRole('button', { name: 'filters.panel.title' });

    it('keeps the drawer button on a narrow screen by default', () => {
        renderBar();

        expect(drawerButton()).toBeInTheDocument();
        expect(screen.queryByTestId('filter-area')).not.toBeInTheDocument();
    });

    it('renders the bar in place and closes the drawer when suppressed', () => {
        const { rerender } = renderBar();
        fireEvent.click(drawerButton()!);
        expect(drawerButton()).toHaveAttribute('aria-expanded', 'true');

        rerender(barElement({ isCompactDrawerSuppressed: true }));
        expect(drawerButton()).not.toBeInTheDocument();
        expect(screen.getByTestId('filter-area')).toBeInTheDocument();

        rerender(barElement());
        expect(drawerButton()).toHaveAttribute('aria-expanded', 'false');
    });
});

describe('DashboardFiltersBar default zoom', () => {
    beforeEach(() => {
        compact.current = false;
    });

    it('hides it from viewers when date zoom is disabled, not from editors', () => {
        const { unmount } = renderBar({ isDateZoomDisabled: true });
        expect(screen.queryByTestId('default-zoom')).not.toBeInTheDocument();
        unmount();

        renderBar({ isDateZoomDisabled: true, isEditMode: true });
        expect(screen.getByTestId('default-zoom')).toBeInTheDocument();
    });
});
