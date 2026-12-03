import { type HomepageDashboardBlock } from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { useDashboardQuery } from '../../../../hooks/dashboard/useDashboard';
import { useReportRuntimeEmpty } from '../hooks/useRuntimeEmptyBlocks';
import { DashboardBlockBuild, DashboardBlockView } from './DashboardBlock';

vi.mock('../../../../hooks/dashboard/useDashboard', () => ({
    useDashboardQuery: vi.fn(),
}));
vi.mock('../../../../hooks/useProjectRoute', () => ({
    useProjectUrlIdentifier: () => 'p1',
}));
vi.mock('../hooks/useRuntimeEmptyBlocks', () => ({
    useReportRuntimeEmpty: vi.fn(),
}));
vi.mock('./DashboardBlockGrid', () => ({
    default: () => <div>live grid</div>,
}));
vi.mock('./DashboardPickerModal', () => ({
    DashboardPickerModal: () => null,
    DashboardAccessNote: ({
        space,
    }: {
        space: { name: string; inheritsFromOrgOrProject: boolean } | undefined;
    }) =>
        space && !space.inheritsFromOrgOrProject ? (
            <div>restricted to {space.name}</div>
        ) : null,
}));
vi.mock('../../../../hooks/useSpaces', () => ({
    useSpaceSummaries: () => ({
        data: [
            { uuid: 's1', name: 'Finance', inheritsFromOrgOrProject: false },
        ],
    }),
}));

const block = (
    config: Partial<HomepageDashboardBlock['config']> = {},
): HomepageDashboardBlock => ({
    id: 'b1',
    type: 'dashboard',
    config: { title: '', dashboardUuid: 'd1', height: 'regular', ...config },
});

const mockQuery = (result: object) =>
    vi
        .mocked(useDashboardQuery)
        .mockReturnValue(result as ReturnType<typeof useDashboardQuery>);

const loaded = {
    data: { uuid: 'd1', name: 'Weekly KPIs', spaceUuid: 's1' },
    isInitialLoading: false,
    isError: false,
};
const failed = { data: undefined, isInitialLoading: false, isError: true };

const renderIn = (ui: React.ReactNode) =>
    render(
        <MantineProvider env="test">
            <MemoryRouter>{ui}</MemoryRouter>
        </MantineProvider>,
    );

describe('DashboardBlockView', () => {
    it('shows the dashboard under its own name with a link to open it', async () => {
        mockQuery(loaded);
        renderIn(
            <DashboardBlockView
                block={block()}
                projectUuid="p1"
                itemSpan={null}
            />,
        );
        expect(screen.getByText('Weekly KPIs')).toBeInTheDocument();
        expect(await screen.findByText('live grid')).toBeInTheDocument();
        const link = screen.getByRole('link', {
            name: 'Open dashboard in a new tab',
        });
        expect(link).toHaveAttribute('href', '/projects/p1/dashboards/d1/view');
        expect(link).toHaveAttribute('target', '_blank');
        expect(useReportRuntimeEmpty).toHaveBeenLastCalledWith(
            'b1',
            false,
            false,
        );
    });

    it('prefers the title the admin set', () => {
        mockQuery(loaded);
        renderIn(
            <DashboardBlockView
                block={block({ title: 'This week' })}
                projectUuid="p1"
                itemSpan={null}
            />,
        );
        expect(screen.getByText('This week')).toBeInTheDocument();
        expect(screen.queryByText('Weekly KPIs')).not.toBeInTheDocument();
    });

    it('renders nothing and reports empty when the viewer cannot open the dashboard', () => {
        mockQuery(failed);
        renderIn(
            <DashboardBlockView
                block={block()}
                projectUuid="p1"
                itemSpan={null}
            />,
        );
        expect(screen.queryByText('live grid')).not.toBeInTheDocument();
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        expect(useReportRuntimeEmpty).toHaveBeenLastCalledWith(
            'b1',
            true,
            false,
        );
    });
});

describe('DashboardBlockBuild', () => {
    it('asks for a dashboard before one is picked', () => {
        mockQuery(loaded);
        renderIn(
            <DashboardBlockBuild
                block={block({ dashboardUuid: null })}
                projectUuid="p1"
                itemSpan={null}
                onChange={vi.fn()}
            />,
        );
        expect(
            screen.getByRole('button', { name: 'Pick a dashboard' }),
        ).toBeInTheDocument();
    });

    it('warns the admin when the dashboard sits in a restricted space', () => {
        mockQuery(loaded);
        renderIn(
            <DashboardBlockBuild
                block={block()}
                projectUuid="p1"
                itemSpan={null}
                onChange={vi.fn()}
            />,
        );
        expect(screen.getByText('restricted to Finance')).toBeInTheDocument();
    });

    it('tells the admin when the picked dashboard is gone', () => {
        mockQuery(failed);
        renderIn(
            <DashboardBlockBuild
                block={block()}
                projectUuid="p1"
                itemSpan={null}
                onChange={vi.fn()}
            />,
        );
        expect(screen.getByText(/no longer available/)).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Swap dashboard' }),
        ).toBeInTheDocument();
    });
});
