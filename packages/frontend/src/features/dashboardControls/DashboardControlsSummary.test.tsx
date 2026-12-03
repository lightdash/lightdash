import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import { DashboardControlsSummary } from './DashboardControlsSummary';
import { useNamedDateZoomCount } from './useDateZoomBar';

vi.mock('./useDateZoomBar', () => ({ useNamedDateZoomCount: vi.fn() }));

const renderSummary = (dateZoomLabel: string | null = null) =>
    renderWithProviders(
        <DashboardControlsSummary
            filtersCount={2}
            parametersCount={0}
            dateZoomLabel={dateZoomLabel}
            onExpand={vi.fn()}
        />,
    );

describe('DashboardControlsSummary', () => {
    beforeEach(() => {
        vi.mocked(useNamedDateZoomCount).mockReset().mockReturnValue(3);
    });

    it('counts the named date zooms, with no funnel', () => {
        const { container } = renderSummary();
        expect(screen.getByText(/date zooms/)).toBeInTheDocument();
        expect(useNamedDateZoomCount).toHaveBeenCalled();
        expect(container.querySelector('.tabler-icon-filter')).toBeNull();
    });

    it('reads as a controls bar', () => {
        const { container } = renderSummary('Week');
        expect(
            screen.getByRole('button', { name: 'Show controls' }),
        ).toBeInTheDocument();
        expect(container).toHaveTextContent(/Default zoom\s+Week/);
        expect(container).not.toHaveTextContent('Date Zoom:');
    });
});
