import {
    QuerySourceType,
    type ComposerChartWithDetails,
} from '@lightdash/common';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { type FC, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedLightdashApi } from '../../../api';
import { mockViewport } from '../../../testing/mockViewport';
import { renderWithProviders } from '../../../testing/testUtils';
import type * as ComposerChartPageHooks from '../hooks/useComposerChartPage';
import { ComposerChartPage } from './ComposerChartPage';

const mocks = vi.hoisted(() => ({
    flagOn: false,
    canWrite: false,
    dataDefaults: {} as Record<string, unknown>,
    runArgs: null as { parameters: unknown; enabled?: unknown } | null,
    lookupArgs: null as {
        values: unknown;
        skipValued: unknown;
        definitions?: Record<string, unknown>;
    } | null,
    // The page's own run and parameter requests, through the mocked api
    realRequests: false,
    asOf: { as_of: { status: 'ready', value: '2026-03-04' } },
}));
vi.mock('../../parameters/hooks/useParameterDataDefaults', () => ({
    useParameterDataDefaults: (args: typeof mocks.lookupArgs) => {
        mocks.lookupArgs = args;
        return args?.definitions?.as_of ? mocks.asOf : mocks.dataDefaults;
    },
}));

vi.mock('../../../api');
vi.mock(
    '../../../hooks/useServerOrClientFeatureFlag',
    async (importOriginal) => ({
        ...(await importOriginal<object>()),
        useServerFeatureFlag: () => ({
            isLoading: false,
            data: { enabled: mocks.flagOn },
        }),
    }),
);
vi.mock(
    '../../../ee/features/aiCopilot/hooks/useRefreshComposerChartOnAgentEdit',
    () => ({ useRefreshComposerChartOnAgentEdit: () => {} }),
);
vi.mock('../hooks/useCanWriteComposerChart', () => ({
    useCanWriteComposerChart: () => mocks.canWrite,
}));
vi.mock('../hooks/useComposerChartPage', async (importOriginal) => {
    const actual = await importOriginal<typeof ComposerChartPageHooks>();
    return {
        useComposerChartPageRun: (
            args: Parameters<typeof actual.useComposerChartPageRun>[0],
        ) => {
            mocks.runArgs = args;
            return mocks.realRequests
                ? actual.useComposerChartPageRun(args)
                : composerRun;
        },
        useComposerChartParameters: (
            ...args: Parameters<typeof actual.useComposerChartParameters>
        ) =>
            mocks.realRequests
                ? actual.useComposerChartParameters(...args)
                : {
                      data: {
                          parameterReferences: [],
                          parameterDefinitions: {},
                      },
                      isError: false,
                      isLoading: false,
                      isInitialLoading: false,
                  },
    };
});
const composerRun = vi.hoisted(() => ({
    runQuery: {
        isFetching: false,
        isLoading: false,
        isPreviousData: false,
        error: null,
    },
    run: { usedParameterValuesByNodeId: {}, fields: {}, queries: [] },
    refresh: () => {},
}));
vi.mock('../hooks/useComposerChartDraw', () => ({
    COMPOSER_CHART_SENTRY_TAGS: {},
    useComposerChartDraw: () => ({
        draw: { chartConfig: { type: 'cartesian', config: {} } },
        results: { hasFetchedAllRows: true, totalResults: 1 },
        rows: [],
        displayedQueryUuid: 'query-uuid',
        error: null,
    }),
}));
vi.mock(
    '../../../ee/features/aiCopilot/components/AskAiAgentMenuItem/AskAiAgentButton',
    () => ({
        AskAiAgentButton: () => null,
    }),
);
vi.mock('../../../components/SavedDashboards/AddTilesToDashboardModal', () => ({
    default: (({ uuid, dashboardTileType }) => (
        <div>
            Add {dashboardTileType} {uuid} to a dashboard
        </div>
    )) as FC<{ uuid: string; dashboardTileType: string }>,
}));
vi.mock('./ComposerChartVisualization', () => ({
    ComposerChartVisualization: () => <div>Drawn chart</div>,
}));
// Renders the chart it is handed, so a duplicate chart in Lineage would show
vi.mock('./ComposerTileLineage', () => ({
    ComposerTileLineage: (({ chart, layout }) => (
        <div>
            Lineage graph
            <span>Layout: {layout}</span>
            {chart}
        </div>
    )) as FC<{ chart: ReactNode | null; layout: string }>,
}));

const chart = {
    uuid: 'chart-uuid',
    versionUuid: 'version-uuid',
    slug: 'revenue',
    name: 'Revenue',
    description: null,
    space: { uuid: 'space-uuid', name: 'Orders' },
    updatedByUser: null,
    updatedAt: new Date(),
    pipeline: { schemaVersion: 1, terminalNodeId: 'orders', nodes: [] },
    chart: { chartConfig: { type: 'cartesian', config: {} } },
} as unknown as ComposerChartWithDetails;

const renderPage = (shown: ComposerChartWithDetails = chart) =>
    renderWithProviders(
        <MemoryRouter>
            <ComposerChartPage projectUuid="project-uuid" chart={shown} />
        </MemoryRouter>,
    );

describe('ComposerChartPage', () => {
    let viewport: ReturnType<typeof mockViewport>;
    beforeEach(() => {
        viewport = mockViewport(1440);
    });
    afterEach(() => {
        cleanup();
        viewport.restore();
        mocks.flagOn = false;
        mocks.canWrite = false;
        mocks.dataDefaults = {};
        mocks.realRequests = false;
    });

    it('runs with a data default, except where a node saved a value', () => {
        mocks.dataDefaults = {
            as_of: { status: 'ready', value: '2026-03-04' },
        };
        renderPage({
            ...chart,
            pipeline: {
                ...chart.pipeline,
                nodes: [
                    {
                        nodeId: 'orders',
                        sourceType: QuerySourceType.SEMANTIC_LAYER,
                        parameters: { region: 'EU' },
                    },
                ],
            },
        } as unknown as ComposerChartWithDetails);
        expect(mocks.runArgs).toMatchObject({
            parameters: { as_of: '2026-03-04' },
            enabled: true,
        });
        // A node's saved value needs no lookup, and compiles the others' sources
        expect(mocks.lookupArgs).toMatchObject({
            values: { region: 'EU' },
            skipValued: true,
        });
    });

    it('waits for a data default that is still looked up', () => {
        mocks.dataDefaults = { as_of: { status: 'loading' } };
        renderPage();
        expect(mocks.runArgs).toMatchObject({ parameters: {}, enabled: false });
    });

    it('runs once on a cold load, with the looked-up value', async () => {
        mocks.realRequests = true;
        const runs: unknown[] = [];
        vi.mocked(sharedLightdashApi).mockImplementation(({ url, body }) => {
            if (url.endsWith('/parameters'))
                return new Promise((resolve) =>
                    setTimeout(
                        () =>
                            resolve({
                                parameterReferences: ['as_of'],
                                parameterDefinitions: {
                                    as_of: { label: 'As of', type: 'date' },
                                },
                            }),
                        10,
                    ),
                );
            if (url.endsWith('/query/composer-chart'))
                runs.push(JSON.parse(String(body)).parameters);
            return new Promise(() => {});
        });
        renderPage();
        await waitFor(() => expect(runs).not.toHaveLength(0));
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(runs).toEqual([{ as_of: '2026-03-04' }]);
    });

    const openActions = async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Chart actions' }));
        await screen.findByRole('menu');
    };

    it('adds the chart to a dashboard from the actions menu', async () => {
        mocks.flagOn = true;
        mocks.canWrite = true;
        renderPage();
        await openActions();
        fireEvent.click(
            screen.getByRole('menuitem', { name: 'Add to dashboard' }),
        );
        expect(
            screen.getByText('Add composer_chart chart-uuid to a dashboard'),
        ).toBeInTheDocument();
    });

    it('offers no "Add to dashboard" with composer charts off', async () => {
        mocks.canWrite = true;
        renderPage();
        await openActions();
        expect(
            screen.getByRole('menuitem', { name: 'Rename' }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('menuitem', { name: 'Add to dashboard' }),
        ).not.toBeInTheDocument();
    });

    it('draws the chart once, with the lineage in its own card below', () => {
        renderPage();
        expect(screen.getByText('Drawn chart')).toBeInTheDocument();
        expect(screen.queryByText('Lineage graph')).not.toBeInTheDocument();

        fireEvent.click(screen.getByText('Lineage'));
        expect(screen.getByText('Lineage graph')).toBeInTheDocument();
        expect(screen.getAllByText('Drawn chart')).toHaveLength(1);
    });

    it('puts the graph beside the steps on a wide screen, above them on a narrow one', () => {
        renderPage();
        fireEvent.click(screen.getByText('Lineage'));
        expect(screen.getByText('Layout: sideBySide')).toBeInTheDocument();

        viewport.resize(1199);
        expect(screen.getByText('Layout: stacked')).toBeInTheDocument();
    });

    it('opens a chart whose stored series type this build does not know', () => {
        renderPage({
            ...chart,
            chart: {
                chartConfig: {
                    type: 'cartesian',
                    config: {
                        layout: {},
                        eChartsConfig: { series: [{ type: 'waterfall' }] },
                    },
                },
            },
        } as unknown as ComposerChartWithDetails);
        expect(screen.getByText('Drawn chart')).toBeInTheDocument();
    });
});
