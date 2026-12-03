import { type ParameterDefinitions, type SavedChart } from '@lightdash/common';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type FC, type PropsWithChildren } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
    dashboardParametersActions,
    dashboardTileStatusActions,
} from '../../features/dashboard/store';
import { createQueryClient } from '../../providers/ReactQuery/createQueryClient';
import { createDashboardTestStore } from '../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../testing/DashboardStoreTestProvider';
import { useDashboardChartReadyQuery } from './useDashboardChartReadyQuery';
import { useDashboardRefresh } from './useDashboardRefresh';

const mocks = vi.hoisted(() => ({
    lightdashApi: vi.fn(),
    explore: { name: 'orders', tables: {} } as Record<string, unknown>,
    addParameterReferences: (_tileUuid: string, _references: string[]) => {},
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
            addParameterReferences: (tileUuid: string, references: string[]) =>
                mocks.addParameterReferences(tileUuid, references),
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
        type: 'date' as const,
        default_from_dimension: {
            model: 'orders',
            dimension: 'order_date',
            aggregate: 'max' as const,
        },
    };
    const renderTile = (
        parameterReferences: string[],
        projectDataDefaults: ParameterDefinitions | null = {},
    ) => {
        mocks.lightdashApi.mockReset();
        mocks.lightdashApi.mockResolvedValue({
            queryUuid: 'query-uuid',
            parameterReferences,
        });
        const store = createDashboardTestStore();
        store.dispatch(
            dashboardParametersActions.setProjectDataDefaultDefinitions(
                projectDataDefaults,
            ),
        );
        mocks.addParameterReferences = (tileUuid, references) =>
            store.dispatch(
                dashboardParametersActions.addParameterReferences({
                    tileUuid,
                    references,
                }),
            );
        const queryClient = createQueryClient({ queries: { retry: false } });
        const wrapper: FC<PropsWithChildren> = ({ children }) => (
            <QueryClientProvider client={queryClient}>
                <DashboardStoreTestProvider store={store}>
                    {children}
                </DashboardStoreTestProvider>
            </QueryClientProvider>
        );
        const { result } = renderHook(
            () => useDashboardChartReadyQuery('tile-uuid', 'chart-uuid'),
            { wrapper },
        );
        return { store, result };
    };
    const sentParameters = () =>
        mocks.lightdashApi.mock.calls
            .filter(([sent]) => sent.url.endsWith('/query/dashboard-chart'))
            .map(([sent]) => JSON.parse(sent.body).parameters);
    // Long enough for a second request to show up
    const settle = () =>
        act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    it('waits for a data default, then runs once with it', async () => {
        mocks.explore = {
            name: 'orders',
            tables: {
                orders: {
                    name: 'orders',
                    dimensions: {},
                    metrics: {},
                    parameters: { as_of: asOf },
                },
            },
        };
        const { store, result } = renderTile(['orders.as_of']);
        // Its definitions land, then the lookup answers
        act(() => {
            store.dispatch(
                dashboardParametersActions.addParameterDefinitions({
                    'orders.as_of': asOf,
                }),
            );
        });
        await act(async () => {});
        expect(tileQueriesSent()).toHaveLength(0);

        act(() => {
            store.dispatch(
                dashboardParametersActions.setParameterDataDefaults({
                    'orders.as_of': { status: 'ready', value: '2026-09-01' },
                }),
            );
        });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        // Reporting its references does not run it again
        await settle();
        expect(sentParameters()).toEqual([{ 'orders.as_of': '2026-09-01' }]);
    });

    it.each<[string, string[]]>([
        ['references', ['as_of']],
        ['does not reference', []],
    ])(
        "waits for the project's data defaults, then runs once with one it %s",
        async (_, references) => {
            mocks.explore = { name: 'orders', tables: {} };
            const { store, result } = renderTile(references, null);
            await settle();
            expect(sentParameters()).toEqual([]);

            act(() => {
                store.dispatch(
                    dashboardParametersActions.setProjectDataDefaultDefinitions(
                        {
                            as_of: asOf,
                        },
                    ),
                );
                store.dispatch(
                    dashboardParametersActions.setParameterDataDefaults({
                        as_of: { status: 'ready', value: '2026-09-01' },
                    }),
                );
            });
            await waitFor(() => expect(result.current.isSuccess).toBe(true));
            await settle();
            expect(sentParameters()).toEqual([{ as_of: '2026-09-01' }]);
        },
    );

    it('runs as before in a project without data defaults', async () => {
        mocks.explore = { name: 'orders', tables: {} };
        const { result } = renderTile([]);
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        await settle();
        expect(sentParameters()).toEqual([{}]);
    });
});
