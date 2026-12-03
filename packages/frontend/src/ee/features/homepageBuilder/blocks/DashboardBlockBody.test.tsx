import { type DashboardTab, type DashboardTile } from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type FC, type PropsWithChildren } from 'react';
import DashboardBlockBody from './DashboardBlockBody';

const tab = (uuid: string) => ({ uuid, hidden: false }) as DashboardTab;
const tile = (uuid: string, tabUuid: string, y: number) =>
    ({ uuid, tabUuid, x: 0, y, w: 12, h: 6 }) as DashboardTile;

// One grid row is 65px, drawn at 80%: a regular block (560px) holds rows 0-10
const tiles = [
    tile('top-1', 't1', 0),
    tile('low-1', 't1', 14),
    tile('top-2', 't2', 0),
    tile('low-2', 't2', 14),
];
const state = { activeTab: tab('t1') };

const { Passthrough } = vi.hoisted(() => ({
    Passthrough: (({ children }) => <>{children}</>) as FC<PropsWithChildren>,
}));
vi.mock('../../../../providers/Dashboard/DashboardProvider', () => ({
    default: Passthrough,
}));
vi.mock(
    '../../../../features/dashboard/tileQueryQueue/TileQueryQueueProvider',
    () => ({ default: Passthrough }),
);
vi.mock(
    '../../../../features/dashboardControls/ControlsEditorProvider',
    () => ({ ControlsEditorProvider: Passthrough }),
);
vi.mock(
    '../../../../features/dashboardFilters/FilterRequirements/FilterBarPopoversProvider',
    () => ({ FilterBarPopoversProvider: Passthrough }),
);
vi.mock('../../../../features/dashboardTabs/CanvasZoom', () => ({
    CanvasZoom: Passthrough,
}));
vi.mock('../../../../features/dashboard/useSeedDashboardTiles', () => ({
    useSeedDashboardTiles: () => tiles,
}));
vi.mock('../../../../features/dashboard/store', () => ({
    selectActiveTab: 'selectActiveTab',
    useDashboardSelector: () => state.activeTab,
}));
vi.mock('../../../../providers/Dashboard/useDashboardContext', () => ({
    default: (selector: (c: object) => unknown) =>
        selector({
            dashboard: { tabs: [tab('t1'), tab('t2')] },
            hasTilesThatSupportFilters: false,
        }),
}));
// The dashboard body, reduced to the active tab's tiles it was handed
vi.mock('../../../../features/dashboardTabs', () => ({
    default: ({
        dashboardTiles,
        activeTab,
    }: {
        dashboardTiles: DashboardTile[];
        activeTab: DashboardTab;
    }) => (
        <ul>
            {dashboardTiles
                .filter((t) => t.tabUuid === activeTab.uuid)
                .map((t) => (
                    <li key={t.uuid}>{t.uuid}</li>
                ))}
        </ul>
    ),
}));

const body = (height: 'regular' | 'full') => (
    <MantineProvider env="test">
        <DashboardBlockBody
            projectUuid="p1"
            dashboardUuid="d1"
            height={height}
        />
    </MantineProvider>
);

describe('DashboardBlockBody', () => {
    beforeEach(() => {
        state.activeTab = tab('t1');
    });

    it('holds back tiles below the height until Show more, and Show less puts them back', async () => {
        render(body('regular'));
        expect(screen.getByText('top-1')).toBeInTheDocument();
        expect(screen.queryByText('low-1')).not.toBeInTheDocument();

        await userEvent.click(
            screen.getByRole('button', { name: 'Show more' }),
        );
        expect(screen.getByText('low-1')).toBeInTheDocument();

        await userEvent.click(
            screen.getByRole('button', { name: 'Show less' }),
        );
        expect(screen.queryByText('low-1')).not.toBeInTheDocument();
    });

    it('stays expanded when the viewer moves to another tab', async () => {
        const { rerender } = render(body('regular'));
        await userEvent.click(
            screen.getByRole('button', { name: 'Show more' }),
        );

        state.activeTab = tab('t2');
        rerender(body('regular'));
        expect(screen.getByText('top-2')).toBeInTheDocument();
        expect(screen.getByText('low-2')).toBeInTheDocument();
    });

    it('shows the whole dashboard with no button at full height', () => {
        render(body('full'));
        expect(screen.getByText('low-1')).toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Show more' }),
        ).not.toBeInTheDocument();
    });
});
