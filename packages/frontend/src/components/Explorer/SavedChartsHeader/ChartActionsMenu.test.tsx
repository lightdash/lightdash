import { Ability } from '@casl/ability';
import {
    ContentReviewRequestType,
    type PossibleAbilities,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as ContentReview from '../../../ee/features/contentReview';
import { createExplorerStore } from '../../../features/explorer/store';
import type * as ExplorerSelectors from '../../../features/explorer/store/selectors';
import { AbilityContext } from '../../../providers/Ability/context';
import { mockedLightdashApi } from '../../../testing/mockedLightdashApi';
import { mockViewport } from '../../../testing/mockViewport';
import {
    manageChartRule,
    mockSavedChartResponse,
} from '../../../testing/savedChartResponse.mock';
import { renderWithProviders } from '../../../testing/testUtils';
import { buildDashboardEditorInitialState } from '../../DashboardTiles/buildDashboardEditorInitialState';
import ChartActionsMenu, { type ChartActionsHost } from './ChartActionsMenu';

const device = vi.hoisted(() => ({ isPhone: false }));
vi.mock('../../../hooks/useIsPhoneDevice', () => ({
    useIsPhoneDevice: () => device.isPhone,
}));
afterEach(() => {
    device.isPhone = false;
    explorerState.dirty = false;
    explorerState.editing = false;
    vi.restoreAllMocks();
});

vi.mock('../../../api');

vi.mock('../../../hooks/useExplorerQuery', () => ({
    useExplorerQuery: () => ({ query: { data: undefined } }),
}));

vi.mock(
    '../../../ee/features/aiCopilot/components/AskAiAgentMenuItem/AskAiAgentMenuItem',
    () => ({
        AskAiAgentMenuItem: () => <button type="button">Ask AI Agent</button>,
    }),
);

const explorerState = vi.hoisted(() => ({ dirty: false, editing: false }));
vi.mock('../../../features/explorer/store/selectors', async (importActual) => ({
    ...(await importActual<typeof ExplorerSelectors>()),
    selectHasUnsavedChanges: () => explorerState.dirty,
    selectIsEditMode: () => explorerState.editing,
}));

vi.mock('../../../ee/features/contentReview', async (importActual) => ({
    ...(await importActual<typeof ContentReview>()),
    useContentReviewEligibility: () => ({
        isAvailable: true,
        requestType: ContentReviewRequestType.VERIFY_IN_PLACE,
        pendingRequest: null,
        canRequest: true,
    }),
}));

vi.mock('../../../hooks/useProjectRoute', () => ({
    useOptionalProjectRoute: () => undefined,
    useProjectUrlIdentifier: () => 'project-uuid',
}));

const chart = mockSavedChartResponse({
    spaceUuid: 'space-uuid',
    spaceName: 'Payments',
    dashboardUuid: 'dashboard-uuid',
});

const renderMenu = (
    host: ChartActionsHost,
    savedChart = chart,
    abilityRules = [manageChartRule],
    children?: ReactNode,
) => {
    const onOpenVersionHistory = vi.fn();
    const store = createExplorerStore({
        explorer: buildDashboardEditorInitialState({
            exploreId: savedChart.tableName,
            editChart: savedChart,
            seededMetrics: [],
        }),
    });
    mockedLightdashApi.mockImplementation(() => new Promise(() => {}));
    renderWithProviders(
        <MemoryRouter
            initialEntries={['/projects/project-uuid/saved/chart-uuid']}
        >
            <AbilityContext.Provider
                value={new Ability<PossibleAbilities>(abilityRules)}
            >
                <Provider store={store}>
                    <ChartActionsMenu
                        host={host}
                        withAskAi
                        onOpenVersionHistory={onOpenVersionHistory}
                        onDeleted={vi.fn()}
                        onMovedToSpace={vi.fn()}
                    >
                        {children}
                    </ChartActionsMenu>
                </Provider>
            </AbilityContext.Provider>
        </MemoryRouter>,
        { user: { abilityRules } },
    );
    return { onOpenVersionHistory };
};

describe('ChartActionsMenu', () => {
    it('renders compact header actions inside the shared menu', async () => {
        renderMenu(
            'page',
            { ...chart, dashboardUuid: null },
            [manageChartRule],
            <button type="button" role="menuitem">
                Edit chart
            </button>,
        );

        await userEvent.click(
            await screen.findByRole('button', { name: 'Chart actions' }),
        );

        expect(
            screen.getByRole('menuitem', { name: 'Edit chart' }),
        ).toBeVisible();
    });

    it.each([false, true])(
        'uses phone capability for actions at tablet width (phone=%s)',
        async (isPhone) => {
            mockViewport(744);
            device.isPhone = isPhone;
            renderMenu('page');
            await userEvent.click(
                await screen.findByRole('button', { name: 'Chart actions' }),
            );
            const move = screen.queryByRole('menuitem', {
                name: 'Move to space',
            });
            if (isPhone) {
                expect(move).toBeNull();
                expect(screen.queryByText('Move to space')).toBeNull();
            } else expect(move).toBeVisible();
            expect(screen.getByText('Version history')).toBeVisible();
        },
    );

    it.each([390, 640, 744, 1280])(
        'preserves standalone chart authoring when resizing to %ipx',
        async (width) => {
            const viewport = mockViewport(1280);
            renderMenu('page', { ...chart, dashboardUuid: null });
            await userEvent.click(
                await screen.findByRole('button', { name: 'Chart actions' }),
            );
            viewport.resize(width);

            for (const name of [
                'Duplicate',
                'Add to dashboard',
                'Move chart',
                'Change URL slug',
                'Change explore',
            ]) {
                expect(screen.getByRole('menuitem', { name })).toBeVisible();
            }
        },
    );

    it('omits phone authoring entries without hiding version history', async () => {
        device.isPhone = true;
        mockViewport(390);
        renderMenu('page', { ...chart, dashboardUuid: null });
        await userEvent.click(
            await screen.findByRole('button', { name: 'Chart actions' }),
        );
        for (const name of [
            'Duplicate',
            'Add to dashboard',
            'Move chart',
            'Change URL slug',
            'Change explore',
        ]) {
            expect(screen.queryByText(name, { exact: true })).toBeNull();
        }
        expect(
            screen.getByRole('menuitem', { name: 'Version history' }),
        ).toBeVisible();
    });

    it('does not grant authoring to a viewer at a compact width', async () => {
        mockViewport(390);
        renderMenu('page', { ...chart, dashboardUuid: null }, []);
        expect(
            screen.queryByRole('button', { name: 'Chart actions' }),
        ).toBeNull();
    });

    it('in a modal host hides page-only items and opens history in place', async () => {
        const user = userEvent.setup();
        const { onOpenVersionHistory } = renderMenu('modal');

        await user.click(
            await screen.findByRole('button', { name: 'Chart actions' }),
        );

        expect(await screen.findByText('Version history')).toBeVisible();
        expect(screen.queryByText('Move to space')).toBeNull();
        expect(screen.queryByText('Change explore')).toBeNull();
        expect(screen.getByText('Ask AI Agent')).toBeVisible();

        await user.click(screen.getByText('Version history'));
        expect(onOpenVersionHistory).toHaveBeenCalledTimes(1);
    });

    it.each([
        { editing: false, dirty: false, shown: true },
        // The store can flag changes on the view page, where nothing is edited
        { editing: false, dirty: true, shown: true },
        { editing: true, dirty: false, shown: true },
        { editing: true, dirty: true, shown: false },
    ])(
        'offers Request review unless edits are in progress: %j',
        async ({ editing, dirty, shown }) => {
            explorerState.editing = editing;
            explorerState.dirty = dirty;
            renderMenu('page', { ...chart, dashboardUuid: null });
            await userEvent.click(
                await screen.findByRole('button', { name: 'Chart actions' }),
            );

            const item = screen.queryByRole('menuitem', {
                name: 'Request review',
            });
            if (shown) expect(item).toBeVisible();
            else expect(item).toBeNull();
        },
    );

    it('on the chart page keeps the dashboard chart move', async () => {
        const user = userEvent.setup();
        const { onOpenVersionHistory } = renderMenu('page');

        await user.click(
            await screen.findByRole('button', { name: 'Chart actions' }),
        );

        expect(await screen.findByText('Move to space')).toBeInTheDocument();

        await user.click(screen.getByText('Version history'));
        expect(onOpenVersionHistory).toHaveBeenCalledTimes(1);
    });
});
