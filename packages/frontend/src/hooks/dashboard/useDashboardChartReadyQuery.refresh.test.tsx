import { type SavedChart } from '@lightdash/common';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type FC, type PropsWithChildren } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { dashboardTileStatusActions } from '../../features/dashboard/store';
import { createQueryClient } from '../../providers/ReactQuery/createQueryClient';
import { createDashboardTestStore } from '../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../testing/DashboardStoreTestProvider';
import { useDashboardChartReadyQuery } from './useDashboardChartReadyQuery';
import { useDashboardRefresh } from './useDashboardRefresh';

const mocks = vi.hoisted(() => ({
    lightdashApi: vi.fn(),
    explore: { name: 'orders', tables: {} } as Record<string, unknown>,
}));

const chart = {
    uuid: 'chart-uuid',
    projectUuid: 'project-uuid',
    tableName: 'orders',
    parameters: {},
    chartConfig: { type: 'table', config: {} },
    metricQuery: {
        exploreName: 'orders',
        dimensions: [],
        metrics: [],
        filters: {},
        sorts: [],
        limit: 500,
        tableCalculations: [],
    },
} as unknown as SavedChart;
const noFilters = { dimensions: [], metrics: [], tableCalculations: [] };

vi.mock('../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => mocks.lightdashApi,
}));
vi.mock('../useSavedQuery', () => ({
    useSavedQuery: () => ({ data: chart }),
}));
vi.mock('../useExplore', () => ({
    useExplore: () => ({ data: mocks.explore, error: null }),
}));
vi.mock('./useDashboardFiltersForTile', () => ({
    default: () => noFilters,
}));
vi.mock('./useTileVirtualViewSavedParameters', () => ({
    useTileVirtualViewSavedParameters: () => {},
}));
vi.mock('../useQueryRetry', () => ({
    useQueryRetryConfig: () => ({}),
}));
vi.mock('../useSessionTimezone', () => ({
    useSessionTimezone: () => null,
}));
vi.mock('../useSearchParams', () => ({ default: () => undefined }));
vi.mock('../../providers/Dashboard/useDashboardContext', () => ({
    default: (selector: (value: Record<string, unknown>) => unknown) =>
        selector({
            dashboard: { uuid: 'dashboard-uuid' },
            projectUuid: 'project-uuid',
            includeUnpublishedDraft: false,
            addParameterReferences: () => {},
            setTileChartSavedParameters: () => {},
            setTilesWithDateZoomApplied: () => {},
            addParameterDefinitions: () => {},
            setChartZoomableFields: () => {},
            setTileDateZoomRefused: () => {},
        }),
}));
vi.mock('../../providers/Dashboard/useDashboardTileStatusContext', () => ({
    default: (selector: (value: Record<string, unknown>) => unknown) =>
        selector({
            markTileLoaded: () => {},
            addAvailableCustomGranularities: () => {},
        }),
}));

const tileQueriesSent = (): boolean[] =>
    mocks.lightdashApi.mock.calls
        .filter(([request]) => request.url.endsWith('/query/dashboard-chart'))
        .map(([request]) => JSON.parse(request.body).invalidateCache);

describe('useDashboardChartReadyQuery refresh', () => {
    it('runs the tile query again on every refresh, not just the first', async () => {
        mocks.lightdashApi.mockResolvedValue({ queryUuid: 'query-uuid' });
        const store = createDashboardTestStore();
        const queryClient = createQueryClient({ queries: { retry: false } });
        const wrapper: FC<PropsWithChildren> = ({ children }) => (
            <QueryClientProvider client={queryClient}>
                <DashboardStoreTestProvider store={store}>
                    {children}
                </DashboardStoreTestProvider>
            </QueryClientProvider>
        );
        const { result } = renderHook(
            () => ({
                tile: useDashboardChartReadyQuery('tile-uuid', 'chart-uuid'),
                refresh: useDashboardRefresh(),
            }),
            { wrapper },
        );
        await waitFor(() => expect(result.current.tile.isSuccess).toBe(true));
        const sentOnLoad = tileQueriesSent().length;
        expect(sentOnLoad).toBe(1);

        // Mirrors the dashboard refresh button
        const pressRefresh = async (press: number) => {
            await act(async () => {
                result.current.refresh.removeDashboardResultsQueries();
                store.dispatch(dashboardTileStatusActions.refresh());
                await result.current.refresh.invalidateDashboardRelatedQueries();
            });
            await waitFor(() =>
                expect(tileQueriesSent()).toHaveLength(sentOnLoad + press),
            );
        };

        await pressRefresh(1);
        await pressRefresh(2);
        await pressRefresh(3);

        expect(tileQueriesSent().slice(sentOnLoad)).toEqual([true, true, true]);
    });

    const asOf = {
        label: 'As of',
        type: 'date',
        default_from_dimension: {
            model: 'orders',
            dimension: 'order_date',
            aggregate: 'max',
        },
    };
    const exploreWithDataDefault = (referencedByChart: boolean) => ({
        name: 'orders',
        baseTable: 'orders',
        joinedTables: [],
        tables: {
            orders: {
                name: 'orders',
                dimensions: {
                    as_of_status: {
                        name: 'as_of_status',
                        table: 'orders',
                        parameterReferences: referencedByChart
                            ? ['orders.as_of']
                            : [],
                    },
                },
                metrics: {},
                parameters: { as_of: asOf },
            },
        },
    });
    const renderTile = () => {
        const store = createDashboardTestStore();
        const queryClient = createQueryClient({ queries: { retry: false } });
        const wrapper: FC<PropsWithChildren> = ({ children }) => (
            <QueryClientProvider client={queryClient}>
                <DashboardStoreTestProvider store={store}>
                    {children}
                </DashboardStoreTestProvider>
            </QueryClientProvider>
        );
        return renderHook(
            () => useDashboardChartReadyQuery('tile-uuid', 'chart-uuid'),
            { wrapper },
        );
    };
    const holdDataDefaults = () => {
        let release: () => void = () => {};
        mocks.lightdashApi.mockImplementation((request: { url: string }) =>
            request.url.includes('/parameters/data-defaults')
                ? new Promise((resolve) => {
                      release = () => resolve({ 'orders.as_of': '2026-09-01' });
                  })
                : Promise.resolve({ queryUuid: 'query-uuid' }),
        );
        return () => release();
    };
    const dataDefaultsRequested = () =>
        mocks.lightdashApi.mock.calls.some(([request]) =>
            request.url.includes('/parameters/data-defaults'),
        );

    it('runs the tile query once, after the data defaults it references arrive', async () => {
        mocks.lightdashApi.mockReset();
        mocks.explore = exploreWithDataDefault(true);
        chart.metricQuery.dimensions = ['orders_as_of_status'];
        const releaseDataDefaults = holdDataDefaults();
        const { result } = renderTile();
        await waitFor(() => expect(dataDefaultsRequested()).toBe(true));
        expect(tileQueriesSent()).toHaveLength(0);

        await act(async () => releaseDataDefaults());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(tileQueriesSent()).toHaveLength(1);
    });

    it('does not wait for data defaults its query does not reference', async () => {
        mocks.lightdashApi.mockReset();
        mocks.explore = exploreWithDataDefault(false);
        chart.metricQuery.dimensions = ['orders_as_of_status'];
        holdDataDefaults();
        const { result } = renderTile();

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(tileQueriesSent()).toHaveLength(1);
    });
});
