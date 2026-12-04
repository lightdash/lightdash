import { ChartType, MergeJoinType, type SavedChart } from '@lightdash/common';
import { configureStore } from '@reduxjs/toolkit';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type LightdashApi } from '../api';
import {
    aiAgentThreadStreamSlice,
    setParts,
    startStreaming,
    stopStreaming,
    type StreamPart,
} from '../ee/features/aiCopilot/store/aiAgentThreadStreamSlice';
import { resetHandledAgentToolCallIds } from '../ee/features/aiCopilot/streaming/handledAgentToolCalls';
import { mockedLightdashApi } from '../testing/mockedLightdashApi';
import { renderWithProviders } from '../testing/testUtils';
import SavedExplorer from './SavedExplorer';

vi.mock('../api');

const featureFlagState = vi.hoisted(() => ({
    inDashboardChartEditorEnabled: true,
    isLoading: false,
    handoverSearch: '',
}));

vi.mock('../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: () => ({
        data: featureFlagState.isLoading
            ? undefined
            : { enabled: featureFlagState.inDashboardChartEditorEnabled },
        isLoading: featureFlagState.isLoading,
    }),
}));

// The Explorer is out of scope; the probe reports what the session started on.
vi.mock('../components/Explorer', async () => {
    const {
        explorerActions,
        selectHasUnsavedChanges,
        selectSavedChart,
        selectUnsavedChartVersion,
        selectUnsavedColorPaletteUuid,
        useExplorerDispatch,
        useExplorerSelector,
    } = await import('../features/explorer/store');
    const { useLocation, useNavigate } = await import('react-router');
    const { useMerge } =
        await import('../features/mergeQuery/context/useMerge');
    const StoreProbe = () => {
        const dispatch = useExplorerDispatch();
        const navigate = useNavigate();
        const { search } = useLocation();
        const unsavedChartVersion = useExplorerSelector(
            selectUnsavedChartVersion,
        );
        const hasUnsavedChanges = useExplorerSelector(selectHasUnsavedChanges);
        const paletteUuid = useExplorerSelector(selectUnsavedColorPaletteUuid);
        const savedChart = useExplorerSelector(selectSavedChart);
        const merge = useMerge();
        return (
            <div>
                <div data-testid="session">
                    {unsavedChartVersion.metricQuery.limit}|
                    {String(hasUnsavedChanges)}|{paletteUuid}|
                    {unsavedChartVersion.chartConfig.type}
                </div>
                <div data-testid="search">{search}</div>
                <div data-testid="saved-name">{savedChart?.name}</div>
                <div data-testid="merge">
                    {merge.joinType}|
                    {merge.additionalSources
                        .map((s) => s.exploreName)
                        .join(',')}
                </div>
                <button
                    type="button"
                    onClick={() =>
                        dispatch(
                            explorerActions.setColorPaletteUuid(
                                'staged-palette',
                            ),
                        )
                    }
                >
                    stage palette
                </button>
                <button
                    type="button"
                    onClick={() =>
                        navigate(
                            { search: `${search}&other=1` },
                            { replace: true },
                        )
                    }
                >
                    write another param
                </button>
                <button
                    type="button"
                    onClick={() =>
                        navigate(
                            { search: featureFlagState.handoverSearch },
                            { replace: true },
                        )
                    }
                >
                    restore handover param
                </button>
                <button
                    type="button"
                    onClick={() =>
                        navigate({
                            pathname:
                                '/projects/9a0b7a3c-0000-4000-8000-000000000001/saved/other-chart/edit',
                            search: '',
                        })
                    }
                >
                    open another chart
                </button>
            </div>
        );
    };
    return { default: StoreProbe };
});

vi.mock('../components/Explorer/SavedChartsHeader', () => ({
    default: () => null,
}));
vi.mock('../components/Explorer/ExplorePanel', () => ({ default: () => null }));
vi.mock(
    '../components/Explorer/ChartGallery/useChartGalleryRightSidebar',
    () => ({
        useChartGalleryRightSidebar: () => ({}),
    }),
);
vi.mock('../hooks/useExplorerQueryEffects', () => ({
    useExplorerQueryEffects: vi.fn(),
}));
vi.mock('../hooks/useRecordContentView', () => ({
    useRecordContentView: vi.fn(),
}));
vi.mock('../hooks/useProjectRoute', () => ({
    useOptionalProjectRoute: () => undefined,
    useProjectUrlIdentifier: () => '9a0b7a3c-0000-4000-8000-000000000001',
}));
vi.mock('../ee/providers/Embed/useEmbed', () => ({
    default: () => ({ projectUuid: undefined }),
}));

const PROJECT_UUID = '9a0b7a3c-0000-4000-8000-000000000001';

const savedChart = {
    uuid: 'chart-uuid',
    slug: 'revenue-per-payment-method',
    projectUuid: PROJECT_UUID,
    organizationUuid: '172a2270-000f-42be-9c68-c4752c23ae51',
    name: 'Revenue per payment method',
    tableName: 'payments',
    metricQuery: {
        exploreName: 'payments',
        dimensions: ['payments_payment_method'],
        metrics: ['payments_total_revenue'],
        filters: {},
        sorts: [],
        limit: 500,
        tableCalculations: [],
        additionalMetrics: [],
    },
    chartConfig: {
        type: ChartType.CARTESIAN,
        config: { layout: {}, eChartsConfig: {} },
    },
    tableConfig: { columnOrder: [] },
    dashboardUuid: null,
    dashboardName: null,
} as unknown as SavedChart;

const otherSavedChart = {
    ...savedChart,
    uuid: 'other-chart-uuid',
    slug: 'other-chart',
    name: 'Other chart',
    metricQuery: { ...savedChart.metricQuery, limit: 750 },
} as SavedChart;

const urlChartVersion = {
    tableName: 'payments',
    metricQuery: { ...savedChart.metricQuery, limit: 25 },
    chartConfig: savedChart.chartConfig,
    tableConfig: savedChart.tableConfig,
};

const createAgentStore = () =>
    configureStore({
        reducer: { aiAgentThreadStream: aiAgentThreadStreamSlice.reducer },
    });
let agentStore = createAgentStore();
let currentSavedChart = savedChart;

const savedExplorerRouter = (
    search: string,
    mode: 'edit' | 'view',
    identifier = savedChart.slug,
) => {
    const path = `/projects/${PROJECT_UUID}/saved/${identifier}/${mode}${search}`;
    return (
        <Provider store={agentStore}>
            <MemoryRouter initialEntries={[path]}>
                <Routes>
                    <Route
                        path="/projects/:projectUuid/saved/:savedQueryUuid/:mode"
                        element={<SavedExplorer />}
                    />
                </Routes>
            </MemoryRouter>
        </Provider>
    );
};

const renderSavedExplorer = (search: string, mode: 'edit' | 'view') =>
    renderWithProviders(savedExplorerRouter(search, mode));

const searchWithChartVersion = (payload: unknown) =>
    `?create_saved_chart_version=${encodeURIComponent(
        JSON.stringify(payload),
    )}&fromDashboard=dashboard-uuid`;

const publishAgentEdit = (complete = false) => {
    act(() => {
        agentStore.dispatch(
            setParts({
                threadUuid: 'thread',
                parts: [
                    {
                        type: 'toolCall',
                        toolCallId: 'edit-chart',
                        toolName: 'editContent',
                        isPreliminary: false,
                        toolArgs: {
                            type: 'chart',
                            slug: savedChart.slug,
                            patch: [],
                        },
                        toolResult: {
                            result: '{}',
                            structuredContent: {
                                type: 'chart',
                                href: `/projects/${PROJECT_UUID}/saved/${savedChart.slug}`,
                                content: {},
                                warnings: [],
                            },
                            metadata: {
                                name: savedChart.name,
                                href: `/projects/${PROJECT_UUID}/saved/${savedChart.slug}`,
                                warnings: [],
                                versionUuids: { before: null, after: null },
                                status: 'success',
                                uuid: savedChart.uuid,
                                slug: savedChart.slug,
                            },
                        },
                    } as StreamPart,
                ],
            }),
        );
        if (complete)
            agentStore.dispatch(stopStreaming({ threadUuid: 'thread' }));
    });
};

describe('SavedExplorer', () => {
    beforeEach(() => {
        resetHandledAgentToolCallIds();
        currentSavedChart = savedChart;
        agentStore = createAgentStore();
        agentStore.dispatch(
            startStreaming({
                threadUuid: 'thread',
                messageUuid: 'message',
                projectUuid: PROJECT_UUID,
                agentUuid: 'agent',
                autoApproveSql: false,
            }),
        );
        featureFlagState.inDashboardChartEditorEnabled = true;
        featureFlagState.isLoading = false;
        featureFlagState.handoverSearch =
            searchWithChartVersion(urlChartVersion);
        mockedLightdashApi.mockImplementation((async ({ url, method }) => {
            if (
                method === 'GET' &&
                typeof url === 'string' &&
                url.includes('/saved/other-chart')
            ) {
                return otherSavedChart;
            }
            if (
                method === 'GET' &&
                typeof url === 'string' &&
                url.includes('/saved/')
            ) {
                return currentSavedChart;
            }
            return new Promise(() => {});
        }) as LightdashApi);
    });

    it.each([savedChart.slug, savedChart.uuid])(
        'shows an agent-edited visualization without reloading the saved chart at %s',
        async (identifier) => {
            renderWithProviders(savedExplorerRouter('', 'view', identifier));
            await waitFor(() =>
                expect(screen.getByTestId('session')).toHaveTextContent(
                    'cartesian',
                ),
            );
            currentSavedChart = {
                ...savedChart,
                metricQuery: { ...savedChart.metricQuery, limit: 1000 },
                chartConfig: { type: ChartType.BIG_NUMBER, config: {} },
            };
            publishAgentEdit(identifier === savedChart.uuid);
            await waitFor(() =>
                expect(screen.getByTestId('session')).toHaveTextContent(
                    'big_number',
                ),
            );
            expect(screen.getByTestId('session')).toHaveTextContent(
                '1000|false',
            );
        },
    );

    describe('across remounts', () => {
        const savedChartFetchCount = () =>
            mockedLightdashApi.mock.calls.filter(
                ([{ url, method }]) =>
                    method === 'GET' && url.includes('/saved/'),
            ).length;

        const remountAndCountFetches = async () => {
            mockedLightdashApi.mockClear();
            renderWithProviders(savedExplorerRouter('', 'view'));
            await waitFor(() =>
                expect(screen.getByTestId('session')).toHaveTextContent(
                    'big_number',
                ),
            );
            await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
            return savedChartFetchCount();
        };

        const editedChart = {
            ...savedChart,
            chartConfig: { type: ChartType.BIG_NUMBER, config: {} },
        } as SavedChart;

        it('does not refetch for a handled edit after remounting', async () => {
            const view = renderWithProviders(savedExplorerRouter('', 'view'));
            await waitFor(() =>
                expect(screen.getByTestId('session')).toHaveTextContent(
                    'cartesian',
                ),
            );
            currentSavedChart = editedChart;
            publishAgentEdit(true);
            await waitFor(() =>
                expect(screen.getByTestId('session')).toHaveTextContent(
                    'big_number',
                ),
            );
            view.unmount();

            expect(await remountAndCountFetches()).toBe(1);
        });

        it('refetches once for an edit that completed before mount', async () => {
            currentSavedChart = editedChart;
            publishAgentEdit(true);
            mockedLightdashApi.mockClear();
            const view = renderWithProviders(savedExplorerRouter('', 'view'));
            await waitFor(() => expect(savedChartFetchCount()).toBe(2));
            view.unmount();

            expect(await remountAndCountFetches()).toBe(1);
        });
    });

    it('refreshes an existing saved merge after the agent changes its sources and join', async () => {
        const merge = {
            queries: {
                refunds: {
                    explore: 'payments',
                    dimensions: ['payments_payment_method'],
                    metrics: [],
                },
            },
            join: MergeJoinType.FULL,
            keys: {
                payments_payment_method: ['refunds.payments_payment_method'],
            },
            limit: 500,
        };
        currentSavedChart = { ...savedChart, merge };
        renderSavedExplorer('', 'view');
        await waitFor(() =>
            expect(screen.getByTestId('merge')).toHaveTextContent(
                'full|payments',
            ),
        );
        currentSavedChart = {
            ...currentSavedChart,
            merge: {
                ...merge,
                join: MergeJoinType.INNER,
                queries: {
                    refunds: {
                        explore: 'orders',
                        dimensions: ['orders_status'],
                        metrics: [],
                    },
                },
                keys: { payments_payment_method: ['refunds.orders_status'] },
            },
        };
        publishAgentEdit();
        await waitFor(() =>
            expect(screen.getByTestId('merge')).toHaveTextContent(
                'inner|orders',
            ),
        );
    });

    it('restores a saved merge when the edit page is opened directly', async () => {
        currentSavedChart = {
            ...savedChart,
            merge: {
                queries: {
                    refunds: {
                        explore: 'payments',
                        dimensions: ['payments_payment_method'],
                        metrics: [],
                    },
                },
                join: MergeJoinType.FULL,
                keys: {
                    payments_payment_method: [
                        'refunds.payments_payment_method',
                    ],
                },
                limit: 500,
            },
        };
        renderSavedExplorer('', 'edit');
        await waitFor(() =>
            expect(screen.getByTestId('merge')).toHaveTextContent(
                'full|payments',
            ),
        );
    });

    it('starts the edit session on the version the url carries', async () => {
        renderSavedExplorer(searchWithChartVersion(urlChartVersion), 'edit');

        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent('25|true'),
        );
    });

    it('ignores the handed-over version when the dashboard editor flag is off', async () => {
        featureFlagState.inDashboardChartEditorEnabled = false;
        renderSavedExplorer(searchWithChartVersion(urlChartVersion), 'edit');

        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent(
                '500|false',
            ),
        );
        expect(screen.getByTestId('search')).toHaveTextContent(
            'create_saved_chart_version',
        );
    });

    it('applies the handed-over version when the flag resolves after the chart', async () => {
        featureFlagState.isLoading = true;
        const view = renderSavedExplorer(
            searchWithChartVersion(urlChartVersion),
            'edit',
        );
        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent(
                '500|false',
            ),
        );

        featureFlagState.isLoading = false;
        view.rerender(
            savedExplorerRouter(
                searchWithChartVersion(urlChartVersion),
                'edit',
            ),
        );

        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent('25|true'),
        );
    });

    it('ignores the param in view mode', async () => {
        renderSavedExplorer(searchWithChartVersion(urlChartVersion), 'view');

        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent(
                '500|false',
            ),
        );
    });

    it('falls back to the saved chart when the param is malformed', async () => {
        renderSavedExplorer(
            '?create_saved_chart_version=not-json&fromDashboard=dashboard-uuid',
            'edit',
        );

        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent(
                '500|false',
            ),
        );
    });

    it('falls back to the saved chart when the version is for another explore', async () => {
        renderSavedExplorer(
            searchWithChartVersion({
                ...urlChartVersion,
                metricQuery: {
                    ...urlChartVersion.metricQuery,
                    exploreName: 'orders',
                },
            }),
            'edit',
        );

        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent(
                '500|false',
            ),
        );
    });

    it('restarts the edit session when the chart moves to another explore', async () => {
        renderSavedExplorer('', 'edit');
        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent(
                '500|false',
            ),
        );

        currentSavedChart = {
            ...savedChart,
            tableName: 'orders',
            metricQuery: {
                ...savedChart.metricQuery,
                exploreName: 'orders',
                limit: 42,
            },
        } as SavedChart;
        publishAgentEdit();

        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent('42|false'),
        );
    });

    it('keeps a staged palette when another search param is written', async () => {
        const user = userEvent.setup();
        renderSavedExplorer(searchWithChartVersion(urlChartVersion), 'edit');
        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent('25|true'),
        );

        await user.click(screen.getByText('stage palette'));
        expect(screen.getByTestId('session')).toHaveTextContent(
            'staged-palette',
        );

        // The merge provider and the deep-link cleanup write to the same
        // search; a write that leaves the version alone must not reset the session
        await user.click(screen.getByText('write another param'));

        expect(screen.getByTestId('session')).toHaveTextContent(
            '25|true|staged-palette',
        );
    });

    it('does not carry a handed-over version into another chart session', async () => {
        const user = userEvent.setup();
        renderSavedExplorer(searchWithChartVersion(urlChartVersion), 'edit');
        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent('25|true'),
        );
        await waitFor(() =>
            expect(screen.getByTestId('search')).not.toHaveTextContent(
                'create_saved_chart_version',
            ),
        );

        await user.click(screen.getByText('open another chart'));

        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent(
                '750|false',
            ),
        );
    });

    it('clears the param once applied and keeps the edits', async () => {
        renderSavedExplorer(searchWithChartVersion(urlChartVersion), 'edit');

        await waitFor(() =>
            expect(screen.getByTestId('session')).toHaveTextContent('25|true'),
        );

        await waitFor(() =>
            expect(screen.getByTestId('search')).not.toHaveTextContent(
                'create_saved_chart_version',
            ),
        );
        expect(screen.getByTestId('search')).toHaveTextContent(
            'fromDashboard=dashboard-uuid',
        );
        expect(screen.getByTestId('session')).toHaveTextContent('25|true');
    });

    it('retries cleanup if the handed-over param remains after initialization', async () => {
        const user = userEvent.setup();
        const view = renderSavedExplorer(
            searchWithChartVersion(urlChartVersion),
            'edit',
        );
        await waitFor(() =>
            expect(screen.getByTestId('search')).not.toHaveTextContent(
                'create_saved_chart_version',
            ),
        );

        await user.click(screen.getByText('restore handover param'));
        expect(screen.getByTestId('search')).toHaveTextContent(
            'create_saved_chart_version',
        );

        featureFlagState.isLoading = true;
        view.rerender(
            savedExplorerRouter(
                searchWithChartVersion(urlChartVersion),
                'edit',
            ),
        );
        featureFlagState.isLoading = false;
        view.rerender(
            savedExplorerRouter(
                searchWithChartVersion(urlChartVersion),
                'edit',
            ),
        );

        await waitFor(() =>
            expect(screen.getByTestId('search')).not.toHaveTextContent(
                'create_saved_chart_version',
            ),
        );
        expect(screen.getByTestId('session')).toHaveTextContent('25|true');
    });
});
