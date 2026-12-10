import {
    ChartType,
    type CreateSavedChartVersion,
    type SavedChart,
} from '@lightdash/common';
import {
    defaultQueryExecution,
    defaultState,
} from '../../../providers/Explorer/defaultState';
import {
    ExplorerSection,
    type ExplorerReduceState,
} from '../../../providers/Explorer/types';

interface BuildInitialStateOptions {
    savedChart?: SavedChart;
    isEditMode?: boolean;
    expandedSections?: ExplorerSection[];
    minimal?: boolean;
    initialState?: Partial<ExplorerReduceState>;
    defaultLimit?: number;
    /**
     * Starts the session on edits made elsewhere (handed over in the url)
     * instead of the saved chart, so they show as unsaved changes.
     */
    unsavedChartVersionOverride?: CreateSavedChartVersion;
}

/**
 * Build initial Redux state for Explorer
 */
export const buildInitialExplorerState = ({
    savedChart,
    isEditMode = false,
    expandedSections = [ExplorerSection.VISUALIZATION],
    minimal = false,
    initialState: customInitialState,
    defaultLimit,
    unsavedChartVersionOverride,
}: BuildInitialStateOptions): ExplorerReduceState => {
    let stateToUse: ExplorerReduceState;

    if (customInitialState) {
        // Use custom initial state
        const baseState = {
            ...defaultState,
            ...customInitialState,
            isEditMode,
        };

        // Apply defaultLimit to metricQuery if provided and not already set
        if (defaultLimit !== undefined && baseState.unsavedChartVersion) {
            stateToUse = {
                ...baseState,
                unsavedChartVersion: {
                    ...baseState.unsavedChartVersion,
                    metricQuery: {
                        ...baseState.unsavedChartVersion.metricQuery,
                        limit:
                            baseState.unsavedChartVersion.metricQuery.limit ||
                            defaultLimit,
                    },
                },
            };
        } else {
            stateToUse = baseState;
        }
    } else if (savedChart) {
        // When we have a savedChart, derive state from it
        stateToUse = {
            ...defaultState,
            savedChart,
            isEditMode,
            isMinimal: minimal,
            parameterReferences: Object.keys(savedChart.parameters ?? {}),
            parameterDefinitions: {},
            expandedSections,
            unsavedChartVersion: unsavedChartVersionOverride ?? {
                tableName: savedChart.tableName,
                chartConfig: savedChart.chartConfig,
                metricQuery: savedChart.metricQuery,
                tableConfig: savedChart.tableConfig,
                pivotConfig: savedChart.pivotConfig,
                parameters: savedChart.parameters,
            },
            unsavedColorPaletteUuid: savedChart.colorPaletteUuid,
            modals: defaultState.modals,
            queryExecution: defaultQueryExecution,
        };
    } else {
        // When no savedChart, use defaults with optional defaultLimit
        const baseDefaultState = {
            ...defaultState,
            isEditMode,
            isMinimal: minimal,
            expandedSections,
        };

        // Apply defaultLimit if provided
        if (defaultLimit !== undefined) {
            stateToUse = {
                ...baseDefaultState,
                unsavedChartVersion: {
                    ...baseDefaultState.unsavedChartVersion,
                    metricQuery: {
                        ...baseDefaultState.unsavedChartVersion.metricQuery,
                        limit: defaultLimit,
                    },
                },
            };
        } else {
            stateToUse = baseDefaultState;
        }
    }

    // Initialize cache with current chart config
    stateToUse.cachedChartConfigs = {
        [stateToUse.unsavedChartVersion.chartConfig.type]: {
            chartConfig: stateToUse.unsavedChartVersion.chartConfig.config,
            pivotConfig: stateToUse.unsavedChartVersion.pivotConfig,
        },
    };

    // A saved chart, a non-table config, or a query that already has fields
    // was configured before this session. Only a fresh table stays `default`,
    // so the first result can still recommend a chart type.
    if (
        (stateToUse.chartTypeSource ?? 'default') === 'default' &&
        chartWasConfigured(stateToUse)
    ) {
        stateToUse = { ...stateToUse, chartTypeSource: 'user' };
    }

    return stateToUse;
};

const chartWasConfigured = (state: ExplorerReduceState): boolean => {
    if (state.savedChart) return true;
    const version = state.unsavedChartVersion;
    if (version.chartConfig.type !== ChartType.TABLE) return true;
    if ((version.pivotConfig?.columns.length ?? 0) > 0) return true;
    const { metricQuery } = version;
    return (
        metricQuery.dimensions.length > 0 ||
        metricQuery.metrics.length > 0 ||
        metricQuery.tableCalculations.length > 0 ||
        (metricQuery.customDimensions?.length ?? 0) > 0
    );
};
