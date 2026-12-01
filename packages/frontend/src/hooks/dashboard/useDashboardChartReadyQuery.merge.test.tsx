import { type SavedChart } from '@lightdash/common';
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type FC, type PropsWithChildren } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../../providers/ReactQuery/createQueryClient';
import { createDashboardTestStore } from '../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../testing/DashboardStoreTestProvider';
import { useDashboardChartReadyQuery } from './useDashboardChartReadyQuery';

const mocks = vi.hoisted(() => ({
    lightdashApi: vi.fn(),
}));

const chart = {
    uuid: 'chart-uuid',
    projectUuid: 'project-uuid',
    tableName: 'orders',
    parameters: {},
    chartConfig: { type: 'table', config: {} },
    merge: { queries: {} },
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
const explore = { name: 'orders', tables: {} };
const noFilters = { dimensions: [], metrics: [], tableCalculations: [] };

vi.mock('../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => mocks.lightdashApi,
}));
vi.mock('../useSavedQuery', () => ({
    useSavedQuery: () => ({ data: chart }),
}));
vi.mock('../useExplore', () => ({
    useExplore: () => ({ data: explore, error: null }),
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

const tilesQueried = (): string[] =>
    mocks.lightdashApi.mock.calls
        .filter(([request]) => request.url.endsWith('/query/dashboard-chart'))
        .map(([request]) => JSON.parse(request.body).tileUuid);

describe('useDashboardChartReadyQuery on a merged chart', () => {
    it('runs each tile of the same chart, as each picks its own source fields', async () => {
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
        // Same resolved filters: the tiles differ only in their saved sources
        const { result } = renderHook(
            () => ({
                a: useDashboardChartReadyQuery('tile-a', 'chart-uuid'),
                b: useDashboardChartReadyQuery('tile-b', 'chart-uuid'),
            }),
            { wrapper },
        );
        await waitFor(() => {
            expect(result.current.a.isSuccess).toBe(true);
            expect(result.current.b.isSuccess).toBe(true);
        });

        expect(tilesQueried().sort()).toEqual(['tile-a', 'tile-b']);
    });
});
