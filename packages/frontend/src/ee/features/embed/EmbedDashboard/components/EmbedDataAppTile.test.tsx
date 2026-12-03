import {
    DashboardTileTypes,
    FilterOperator,
    type DashboardDataAppTile,
} from '@lightdash/common';
import { act, cleanup, render, screen } from '@testing-library/react';
import { type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    dashboardFiltersActions,
    dashboardParametersActions,
    dashboardTileStatusActions,
} from '../../../../../features/dashboard/store';
import DashboardTileStatusProvider from '../../../../../providers/Dashboard/DashboardTileStatusProvider';
import MantineProvider from '../../../../../providers/MantineProvider';
import { createDashboardTestStore } from '../../../../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../../../../testing/DashboardStoreTestProvider';
import { LightdashEventType } from '../../events/types';
import EmbedDataAppTile from './EmbedDataAppTile';

const mocks = vi.hoisted(() => ({
    dispatchEmbedEvent: vi.fn((_type: string, _payload?: unknown) => true),
}));

vi.mock('../../../../providers/Embed/useEmbed', () => ({
    default: () => ({
        embedToken: 'embed-token',
        dispatchEmbedEvent: mocks.dispatchEmbedEvent,
        isEmbedEventReady: true,
    }),
}));
vi.mock('../../../../../providers/Dashboard/useDashboardContext', () => ({
    default: (selector: (context: Record<string, unknown>) => unknown) =>
        selector({
            projectUuid: 'project-uuid',
            dashboard: { uuid: 'dashboard-uuid' },
        }),
}));
vi.mock('../../../../../providers/App/useApp', () => ({
    default: () => ({
        health: { data: { preAggregates: { enabled: false } } },
    }),
}));
vi.mock('../../../../../hooks/dashboard/useDashboardPreAggregateAudit', () => ({
    useDashboardPreAggregateAudit: () => ({ data: undefined }),
    auditResponseToTileStatuses: () => ({}),
}));
vi.mock('../../../../../features/apps/hooks/useEmbedAppPreviewToken', () => ({
    useEmbedAppPreviewToken: () => ({
        data: { token: 'token', version: 1 },
        error: null,
        isLoading: false,
    }),
}));
vi.mock('../../../../../features/apps/previewOrigin', () => ({
    usePreviewOrigin: () => 'https://preview.test',
}));
vi.mock('../../../../../components/DashboardTiles/TileBase', () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock(
    '../../../../../components/DashboardTiles/DashboardDataAppIframe',
    () => ({
        default: ({
            onIframeLoad,
            src,
            invalidateCache,
        }: {
            onIframeLoad: () => void;
            src: string;
            invalidateCache?: boolean;
        }) => (
            <button
                type="button"
                onClick={onIframeLoad}
                data-src={src}
                data-invalidate-cache={String(!!invalidateCache)}
            >
                iframe loaded
            </button>
        ),
    }),
);

const tile: DashboardDataAppTile = {
    uuid: 'app',
    type: DashboardTileTypes.DATA_APP,
    x: 0,
    y: 0,
    w: 6,
    h: 3,
    properties: { title: 'App', appUuid: 'app-uuid' },
} as DashboardDataAppTile;

afterEach(() => {
    cleanup();
    mocks.dispatchEmbedEvent.mockClear();
});

const allTilesLoadedCalls = () =>
    mocks.dispatchEmbedEvent.mock.calls.filter(
        ([type]) => type === LightdashEventType.AllTilesLoaded,
    );

const renderTile = (store: ReturnType<typeof createDashboardTestStore>) =>
    render(
        <MantineProvider env="test">
            <MemoryRouter>
                <DashboardStoreTestProvider store={store}>
                    <DashboardTileStatusProvider
                        dashboardTiles={[tile]}
                        dashboardTabs={[]}
                        activeTab={undefined}
                    >
                        <EmbedDataAppTile tile={tile} projectUuid="project" />
                    </DashboardTileStatusProvider>
                </DashboardStoreTestProvider>
            </MemoryRouter>
        </MantineProvider>,
    );

describe('EmbedDataAppTile', () => {
    it('waits for its load after a parameter change without controls, as before', () => {
        const store = createDashboardTestStore();
        renderTile(store);
        act(() => screen.getByText('iframe loaded').click());
        expect(allTilesLoadedCalls()).toHaveLength(1);

        act(() => {
            store.dispatch(
                dashboardParametersActions.setParameter({
                    key: 'region',
                    value: 'US',
                }),
            );
        });
        expect(allTilesLoadedCalls()).toHaveLength(1);
    });

    it('counts as settled after a parameter pick, which does not reload it', () => {
        const store = createDashboardTestStore();
        store.dispatch(
            dashboardParametersActions.syncParameterControls({
                controls: [
                    {
                        id: 'control-1',
                        label: null,
                        value: 'EU',
                        valueType: { type: 'string', multiple: false },
                        parameters: { region: 'all' },
                    },
                ],
                isSaved: true,
            }),
        );
        render(
            <MantineProvider env="test">
                <MemoryRouter>
                    <DashboardStoreTestProvider store={store}>
                        <DashboardTileStatusProvider
                            dashboardTiles={[tile]}
                            dashboardTabs={[]}
                            activeTab={undefined}
                        >
                            <EmbedDataAppTile
                                tile={tile}
                                projectUuid="project"
                            />
                        </DashboardTileStatusProvider>
                    </DashboardStoreTestProvider>
                </MemoryRouter>
            </MantineProvider>,
        );
        expect(allTilesLoadedCalls()).toHaveLength(0);
        act(() => screen.getByText('iframe loaded').click());
        expect(allTilesLoadedCalls()).toHaveLength(1);

        act(() => {
            store.dispatch(
                dashboardParametersActions.setParameterControlPick({
                    id: 'control-1',
                    value: 'US',
                }),
            );
        });
        expect(allTilesLoadedCalls()).toHaveLength(2);

        // A filter reloads the app, so the cycle waits for its load
        act(() => {
            store.dispatch(
                dashboardFiltersActions.setTemporaryFilters({
                    dimensions: [
                        {
                            id: 'temp',
                            label: undefined,
                            target: {
                                fieldId: 'orders_status',
                                tableName: 'orders',
                            },
                            operator: FilterOperator.EQUALS,
                            values: ['x'],
                        },
                    ],
                    metrics: [],
                    tableCalculations: [],
                }),
            );
        });
        expect(allTilesLoadedCalls()).toHaveLength(2);
        act(() => screen.getByText('iframe loaded').click());
        expect(allTilesLoadedCalls()).toHaveLength(3);
    });

    it('reloads past the results cache on a dashboard refresh and waits for its load', () => {
        const store = createDashboardTestStore();
        renderTile(store);
        act(() => screen.getByText('iframe loaded').click());
        expect(allTilesLoadedCalls()).toHaveLength(1);
        const srcBefore = screen
            .getByText('iframe loaded')
            .getAttribute('data-src');

        act(() => {
            store.dispatch(dashboardTileStatusActions.refresh());
        });

        const iframe = screen.getByText('iframe loaded');
        expect(iframe.getAttribute('data-src')).not.toBe(srcBefore);
        expect(iframe).toHaveAttribute('data-invalidate-cache', 'true');
        expect(allTilesLoadedCalls()).toHaveLength(1);
        act(() => iframe.click());
        expect(allTilesLoadedCalls()).toHaveLength(2);
    });
});
