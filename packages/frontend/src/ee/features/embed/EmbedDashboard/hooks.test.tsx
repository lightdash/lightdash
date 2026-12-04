import type { ParameterValue } from '@lightdash/common';
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, vi, type Mock } from 'vitest';
import { dashboardParametersActions } from '../../../../features/dashboard/store';
import { getTileDashboardParameterInputs } from '../../../../features/dashboard/store/parameterControls';
import { selectParameterControlInputs } from '../../../../features/dashboard/store/selectors';
import { createQueryClient } from '../../../../providers/ReactQuery/createQueryClient';
import { createDashboardTestStore } from '../../../../testing/dashboardStore';
import {
    useEmbedDashboard,
    useEmbedDashboardRefreshKey,
    useEmbedSavedParameters,
} from './hooks';

vi.mock('./api', () => ({
    postEmbedDashboard: vi.fn(),
}));

const setSavedParameters = vi.hoisted(() => vi.fn());
const setParameterPicks = vi.hoisted(() => vi.fn());
vi.mock('../../../../providers/Dashboard/useDashboardContext', () => ({
    default: (selector: (value: Record<string, unknown>) => unknown) =>
        selector({ setSavedParameters, setParameterPicks }),
}));
const clearCacheAndFetch = vi.hoisted(() => vi.fn());
vi.mock(
    '../../../../providers/Dashboard/useDashboardTileStatusContext',
    () => ({
        default: (selector: (value: Record<string, unknown>) => unknown) =>
            selector({ clearCacheAndFetch }),
    }),
);

import { postEmbedDashboard } from './api';

const mockPostEmbedDashboard = postEmbedDashboard as unknown as Mock;

// Mirrors the NetworkError shape `handleError` (src/api.ts) synthesizes for a
// transient transport failure; `shouldRetryQuery` matches on `error.name`.
const transientNetworkError = {
    status: 'error',
    error: {
        name: 'NetworkError',
        statusCode: 500,
        message:
            'We are currently unable to reach the server. Please try again in a few moments.',
        data: {},
    },
};

const dashboard = { name: 'My dashboard', tiles: [], tabs: [] };

// Uses the production QueryClient defaults so the test exercises the same
// retry policy the app ships with.
function createWrapper(
    queryClient = createQueryClient({
        queries: { retryDelay: () => 0 },
    }),
) {
    return ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={queryClient}>
            {children}
        </QueryClientProvider>
    );
}

describe('useEmbedDashboard', () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it('recovers from a single transient NetworkError instead of surfacing a terminal error', async () => {
        mockPostEmbedDashboard
            .mockRejectedValueOnce(transientNetworkError)
            .mockResolvedValue(dashboard);

        const { result } = renderHook(() => useEmbedDashboard('project-uuid'), {
            wrapper: createWrapper(),
        });

        // A single transient blip must not strand the embed on
        // "unable to reach the Lightdash server" — the global retry
        // policy should re-attempt and succeed.
        await waitFor(() => expect(result.current.isSuccess).toBe(true), {
            timeout: 3000,
        });
        expect(result.current.data).toEqual(dashboard);
        expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(2);
    });

    it('surfaces a real API error immediately without retrying', async () => {
        const forbiddenError = {
            status: 'error',
            error: {
                name: 'ForbiddenError',
                statusCode: 403,
                message: 'Your embed token has expired.',
                data: {},
            },
        };
        mockPostEmbedDashboard.mockRejectedValue(forbiddenError);

        const { result } = renderHook(() => useEmbedDashboard('project-uuid'), {
            wrapper: createWrapper(),
        });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.error).toEqual(forbiddenError);
        expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(1);
    });

    it('surfaces the error after exhausting retries during a persistent outage', async () => {
        mockPostEmbedDashboard.mockRejectedValue(transientNetworkError);

        const { result } = renderHook(() => useEmbedDashboard('project-uuid'), {
            wrapper: createWrapper(),
        });

        await waitFor(() => expect(result.current.isError).toBe(true), {
            timeout: 3000,
        });
        // initial attempt + MAX_QUERY_RETRIES (5) retries
        expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(6);
    });
});

describe('useEmbedSavedParameters', () => {
    beforeEach(() => {
        setSavedParameters.mockClear();
        setParameterPicks.mockClear();
    });

    it('passes the dashboard saved parameters to the dashboard state', () => {
        const parameters = {
            status: { parameterName: 'status', value: 'shipped' },
        };
        renderHook(() => useEmbedSavedParameters({ parameters }));

        expect(setSavedParameters).toHaveBeenCalledWith(parameters);
    });

    it('clears saved parameters for a dashboard without any', () => {
        renderHook(() => useEmbedSavedParameters({ parameters: undefined }));

        expect(setSavedParameters).toHaveBeenCalledWith({});
    });

    it('waits for the dashboard to load', () => {
        renderHook(() => useEmbedSavedParameters(undefined));

        expect(setSavedParameters).not.toHaveBeenCalled();
    });

    const parameters = {
        status: { parameterName: 'status', value: 'shipped' },
        region: { parameterName: 'region', value: 'EMEA' },
    };
    const updatePicks = (picks: Record<string, unknown>) =>
        (
            setParameterPicks.mock.calls[0][0] as (
                current: Record<string, unknown>,
            ) => Record<string, unknown>
        )(picks);

    it('puts the token values over the saved parameters and picks them', () => {
        renderHook(() =>
            useEmbedSavedParameters({
                parameters,
                parameterInteractivity: {
                    enabled: true,
                    values: { region: 'APAC' },
                },
            }),
        );

        expect(setSavedParameters).toHaveBeenCalledWith({
            status: { parameterName: 'status', value: 'shipped' },
            region: { parameterName: 'region', value: 'APAC' },
        });
        expect(updatePicks({ other: 1 })).toEqual({ region: 'APAC', other: 1 });
    });

    it("keeps a viewer's pick for a parameter they may change, but not an empty one", () => {
        renderHook(() =>
            useEmbedSavedParameters({
                parameters,
                parameterInteractivity: {
                    enabled: true,
                    allowedParameters: ['region', 'status'],
                    values: { region: 'APAC', status: 'placed' },
                },
            }),
        );

        expect(updatePicks({ region: 'EMEA', status: null })).toEqual({
            region: 'EMEA',
            status: 'placed',
        });
    });

    it("keeps a viewer's control pick over the token value when the dashboard reloads", () => {
        const store = createDashboardTestStore();
        const regionControl = (id: string, tile: string) => ({
            id,
            label: id,
            value: 'EMEA',
            valueType: { type: 'string' as const, multiple: false },
            parameters: { region: { only: [tile] } },
        });
        store.dispatch(
            dashboardParametersActions.syncParameterControls({
                controls: [regionControl('a', 'ta'), regionControl('b', 'tb')],
                isSaved: true,
            }),
        );
        store.dispatch(
            dashboardParametersActions.setParameterControlPick({
                id: 'a',
                value: 'CA',
            }),
        );
        // What DashboardProvider does with the hook's update
        const applyLatestPicks = () => {
            const update = setParameterPicks.mock.lastCall?.[0] as (
                current: Record<string, unknown>,
            ) => Record<string, ParameterValue | null>;
            store.dispatch(
                dashboardParametersActions.setParameterPicks(
                    update(store.getState().parameters.parameterPicks),
                ),
            );
        };
        const embed = () => ({
            parameters,
            parameterInteractivity: {
                enabled: true,
                allowedParameters: ['region'],
                values: { region: 'US', status: 'returned' },
            },
        });
        const { rerender } = renderHook(
            ({ dashboard: loaded }) => useEmbedSavedParameters(loaded),
            { initialProps: { dashboard: embed() } },
        );
        applyLatestPicks();
        // A reload hands the hook a new dashboard with the token's values again
        rerender({ dashboard: embed() });
        applyLatestPicks();

        const run = (tileUuid: string) =>
            getTileDashboardParameterInputs({
                controlInputs: selectParameterControlInputs(store.getState()),
                tileUuid,
                tileParameterReferences: {
                    ta: ['region', 'status'],
                    tb: ['region', 'status'],
                },
                dashboardValues: {},
            }).dashboardValues;
        expect(run('ta')).toEqual({ region: 'CA', status: 'returned' });
        expect(run('tb')).toEqual({ region: 'US', status: 'returned' });
    });

    it("puts the token value over a viewer's pick for a parameter they may not change", () => {
        renderHook(() =>
            useEmbedSavedParameters({
                parameters,
                parameterInteractivity: {
                    enabled: true,
                    allowedParameters: ['status'],
                    values: { region: 'APAC' },
                },
            }),
        );

        expect(updatePicks({ region: 'EMEA' })).toEqual({ region: 'APAC' });
    });

    it("exports a viewer's values over the token's only for the parameters they may change", () => {
        renderHook(() =>
            useEmbedSavedParameters(
                {
                    parameters,
                    parameterInteractivity: {
                        enabled: true,
                        allowedParameters: ['status'],
                        values: { region: 'APAC', status: 'placed' },
                    },
                },
                false,
                { region: 'LATAM', status: 'returned' },
            ),
        );

        const exported = {
            status: { parameterName: 'status', value: 'returned' },
            region: { parameterName: 'region', value: 'APAC' },
        };
        expect(setSavedParameters).toHaveBeenCalledWith(exported);
        expect(updatePicks({})).toEqual({ region: 'APAC', status: 'returned' });
    });

    it('keeps the token values out of edit mode', () => {
        const parameters = {
            region: { parameterName: 'region', value: 'EMEA' },
        };
        renderHook(() =>
            useEmbedSavedParameters(
                {
                    parameters,
                    parameterInteractivity: {
                        enabled: true,
                        values: { region: 'APAC' },
                    },
                },
                true,
            ),
        );

        expect(setSavedParameters).toHaveBeenCalledWith(parameters);
        expect(setParameterPicks).not.toHaveBeenCalled();
    });
});

describe('useEmbedDashboardRefreshKey', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mockPostEmbedDashboard.mockResolvedValue(dashboard);
    });

    const renderRefreshableDashboard = (
        initialProps: {
            refreshKey: number | undefined;
            definitionRefreshKey?: number;
            isEditMode: boolean;
        },
        queryClient = createQueryClient({
            queries: { retryDelay: () => 0 },
        }),
    ) =>
        renderHook(
            ({ refreshKey, definitionRefreshKey, isEditMode }) => {
                useEmbedDashboardRefreshKey(
                    { refreshKey, definitionRefreshKey },
                    isEditMode,
                );
                return useEmbedDashboard('project-uuid');
            },
            { wrapper: createWrapper(queryClient), initialProps },
        );

    it('refetches the dashboard when the refresh key changes', async () => {
        const { result, rerender } = renderRefreshableDashboard({
            refreshKey: undefined,
            isEditMode: false,
        });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(1);

        rerender({ refreshKey: 1, isEditMode: false });

        await waitFor(() =>
            expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(2),
        );
    });

    it('invalidates saved SQL chart definitions', async () => {
        const queryClient = createQueryClient();
        const sqlChartKey = ['savedSqlChart', 'chart', 'embed', 'tile'];
        queryClient.setQueryData(sqlChartKey, { lastUpdatedAt: 'old' });
        const { result, rerender } = renderRefreshableDashboard(
            { refreshKey: 0, isEditMode: false },
            queryClient,
        );
        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        rerender({ refreshKey: 1, isEditMode: false });

        expect(queryClient.getQueryState(sqlChartKey)?.isInvalidated).toBe(
            true,
        );
    });

    it('does not refetch on rerenders with the same key', async () => {
        const { result, rerender } = renderRefreshableDashboard({
            refreshKey: 1,
            isEditMode: false,
        });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        rerender({ refreshKey: 1, isEditMode: false });

        expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(1);
    });

    it('waits for edit mode to end before refetching', async () => {
        const { result, rerender } = renderRefreshableDashboard({
            refreshKey: 0,
            isEditMode: true,
        });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        rerender({ refreshKey: 1, isEditMode: true });
        expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(1);

        rerender({ refreshKey: 1, isEditMode: false });
        await waitFor(() =>
            expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(2),
        );
    });

    it('re-runs tile queries past the results cache', async () => {
        const queryClient = createQueryClient();
        const tileResultsKey = ['dashboard_chart_ready_query', 'tile'];
        queryClient.setQueryData(tileResultsKey, { rows: [] });
        const { result, rerender } = renderRefreshableDashboard(
            { refreshKey: 0, isEditMode: false },
            queryClient,
        );
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(clearCacheAndFetch).not.toHaveBeenCalled();

        rerender({ refreshKey: 1, isEditMode: false });

        expect(clearCacheAndFetch).toHaveBeenCalledTimes(1);
        expect(queryClient.getQueryData(tileResultsKey)).toBeUndefined();
    });

    it('reloads the dashboard but keeps tile results when the definition refresh key changes', async () => {
        const queryClient = createQueryClient();
        const tileResultsKey = ['dashboard_chart_ready_query', 'tile'];
        queryClient.setQueryData(tileResultsKey, { rows: [] });
        const { result, rerender } = renderRefreshableDashboard(
            { refreshKey: 0, definitionRefreshKey: 0, isEditMode: false },
            queryClient,
        );
        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        rerender({ refreshKey: 0, definitionRefreshKey: 1, isEditMode: false });

        expect(clearCacheAndFetch).not.toHaveBeenCalled();
        expect(queryClient.getQueryData(tileResultsKey)).toEqual({ rows: [] });
        await waitFor(() =>
            expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(2),
        );
    });

    it('runs one full refresh when both keys change together', async () => {
        const { result, rerender } = renderRefreshableDashboard({
            refreshKey: 0,
            definitionRefreshKey: 0,
            isEditMode: false,
        });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        rerender({ refreshKey: 1, definitionRefreshKey: 1, isEditMode: false });
        rerender({ refreshKey: 1, definitionRefreshKey: 1, isEditMode: false });

        expect(clearCacheAndFetch).toHaveBeenCalledTimes(1);
        await waitFor(() =>
            expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(2),
        );
    });

    it('waits for edit mode to end before reloading definitions', async () => {
        const { result, rerender } = renderRefreshableDashboard({
            refreshKey: 0,
            definitionRefreshKey: 0,
            isEditMode: true,
        });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        rerender({ refreshKey: 0, definitionRefreshKey: 1, isEditMode: true });
        expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(1);

        rerender({ refreshKey: 0, definitionRefreshKey: 1, isEditMode: false });
        await waitFor(() =>
            expect(mockPostEmbedDashboard).toHaveBeenCalledTimes(2),
        );
    });
});
