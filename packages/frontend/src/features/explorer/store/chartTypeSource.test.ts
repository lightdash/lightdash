import {
    ChartKind,
    ChartType,
    type ChartConfig,
    type SavedChart,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    buildInitialExplorerState,
    createExplorerStore,
    explorerActions,
} from '.';
import { defaultState } from '../../../providers/Explorer/defaultState';
import { derived } from '../../../utils/changeOrigin';

const pieConfig: ChartConfig = {
    type: ChartType.PIE,
    config: { showLegend: false, valueLabel: 'outside' },
};

describe('chartTypeSource', () => {
    it('starts as default on a new chart', () => {
        const state = buildInitialExplorerState({});
        expect(state.chartTypeSource).toBe('default');
        expect(state.recommendedChartKind).toBeNull();
        expect(state.chartTypeChangeCount).toBe(0);
    });

    it('stays user for a saved chart, even a table', () => {
        const state = buildInitialExplorerState({
            savedChart: {
                tableName: 'orders',
                chartConfig: defaultState.unsavedChartVersion.chartConfig,
                metricQuery: {
                    ...defaultState.unsavedChartVersion.metricQuery,
                    exploreName: 'orders',
                    dimensions: ['orders_status'],
                    metrics: ['orders_count'],
                },
                tableConfig: { columnOrder: [] },
            } as unknown as SavedChart,
        });
        expect(state.chartTypeSource).toBe('user');
        expect(state.recommendedChartKind).toBeNull();
        expect(state.chartTypeChangeCount).toBe(0);
        expect(state.unsavedChartVersion.chartConfig.type).toBe(
            ChartType.TABLE,
        );
    });

    it('stays user when the session already has fields or a non-table chart', () => {
        const withFields = buildInitialExplorerState({
            initialState: {
                unsavedChartVersion: {
                    ...defaultState.unsavedChartVersion,
                    metricQuery: {
                        ...defaultState.unsavedChartVersion.metricQuery,
                        dimensions: ['orders_status'],
                    },
                },
            },
        });
        expect(withFields.chartTypeSource).toBe('user');

        const cartesian = buildInitialExplorerState({
            initialState: {
                unsavedChartVersion: {
                    ...defaultState.unsavedChartVersion,
                    chartConfig: {
                        type: ChartType.CARTESIAN,
                        config: { layout: {}, eChartsConfig: {} },
                    },
                },
            },
        });
        expect(cartesian.chartTypeSource).toBe('user');
    });

    it('lets a derived recommendation replace the default without an undo step', () => {
        const store = createExplorerStore();
        derived(() => {
            store.dispatch(
                explorerActions.setChartType({
                    chartType: ChartType.CARTESIAN,
                }),
            );
            store.dispatch(explorerActions.setChartTypeSource('recommended'));
        });
        expect(store.getState().explorer.chartTypeSource).toBe('recommended');
        expect(store.getState().explorer.chartTypeChangeCount).toBe(0);
        expect(
            store.getState().explorer.unsavedChartVersion.chartConfig.type,
        ).toBe(ChartType.CARTESIAN);
        expect(store.getState().history.past).toHaveLength(0);
    });

    it('stops automatic changes after a user chart-type pick or config edit', () => {
        const store = createExplorerStore();
        store.dispatch(
            explorerActions.setChartType({ chartType: ChartType.PIE }),
        );
        expect(store.getState().explorer.chartTypeSource).toBe('user');
        expect(store.getState().history.past).toHaveLength(1);

        derived(() => {
            store.dispatch(explorerActions.setChartTypeSource('recommended'));
        });
        expect(store.getState().explorer.chartTypeSource).toBe('user');

        const fresh = createExplorerStore();
        fresh.dispatch(
            explorerActions.setChartConfig({ chartConfig: pieConfig }),
        );
        expect(fresh.getState().explorer.chartTypeSource).toBe('user');
        derived(() => {
            fresh.dispatch(
                explorerActions.setChartType({
                    chartType: ChartType.CARTESIAN,
                }),
            );
        });
        expect(fresh.getState().explorer.chartTypeSource).toBe('user');
        expect(fresh.getState().explorer.chartTypeChangeCount).toBe(1);
        expect(
            fresh.getState().explorer.unsavedChartVersion.chartConfig.type,
        ).toBe(ChartType.CARTESIAN);
    });
});

const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('chartTypeChangeCount', () => {
    it('counts each user switch, including a return to the first type', async () => {
        const store = createExplorerStore();
        store.dispatch(
            explorerActions.setChartType({ chartType: ChartType.PIE }),
        );
        expect(store.getState().explorer.chartTypeChangeCount).toBe(1);
        store.dispatch(
            explorerActions.setChartType({ chartType: ChartType.PIE }),
        );
        expect(store.getState().explorer.chartTypeChangeCount).toBe(1);

        await nextTurn();
        store.dispatch(
            explorerActions.setChartType({ chartType: ChartType.TABLE }),
        );
        expect(store.getState().explorer.chartTypeChangeCount).toBe(2);
    });

    it('counts one click that sets the type and then the config', () => {
        const store = createExplorerStore();
        store.dispatch(
            explorerActions.setChartType({ chartType: ChartType.PIE }),
        );
        store.dispatch(
            explorerActions.setChartConfig({ chartConfig: pieConfig }),
        );
        expect(store.getState().explorer.chartTypeChangeCount).toBe(1);
    });

    it('does not count a config edit that keeps the chart type', async () => {
        const store = createExplorerStore();
        store.dispatch(explorerActions.setRecommendedChartKind(ChartKind.PIE));
        store.dispatch(
            explorerActions.setChartType({ chartType: ChartType.PIE }),
        );
        await nextTurn();
        store.dispatch(
            explorerActions.setChartConfig({
                chartConfig: {
                    type: ChartType.PIE,
                    config: { showLegend: true, valueLabel: 'inside' },
                },
            }),
        );
        expect(store.getState().explorer.chartTypeChangeCount).toBe(1);
        expect(store.getState().explorer.chartTypeSource).toBe('user');
        expect(store.getState().explorer.recommendedChartKind).toBe(
            ChartKind.PIE,
        );
    });
});
