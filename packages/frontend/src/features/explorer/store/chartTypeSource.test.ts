import {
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
        expect(buildInitialExplorerState({}).chartTypeSource).toBe('default');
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
        expect(
            fresh.getState().explorer.unsavedChartVersion.chartConfig.type,
        ).toBe(ChartType.CARTESIAN);
    });
});
