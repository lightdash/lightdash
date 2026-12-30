import {
    ChartType,
    type EChartsSeries,
    type SavedChart,
} from '@lightdash/common';
import { Box } from '@mantine/core';
import { useEffect, useMemo, useState, type FC } from 'react';
import { Provider } from 'react-redux';
import { SeriesContextMenu } from '../../../../../components/Explorer/VisualizationCard/SeriesContextMenu';
import LightdashVisualization from '../../../../../components/LightdashVisualization';
import VisualizationProvider from '../../../../../components/LightdashVisualization/VisualizationProvider';
import { DrillDownModal } from '../../../../../components/MetricQueryData/DrillDownModal';
import MetricQueryDataProvider from '../../../../../components/MetricQueryData/MetricQueryDataProvider';
import UnderlyingDataModal from '../../../../../components/MetricQueryData/UnderlyingDataModal';
import { type EchartsSeriesClickEvent } from '../../../../../components/SimpleChart';
import { ArtifactLoadingSketch } from '../../../../../features/composerCharts/lineage/ArtifactLoadingSketch';
import {
    buildInitialExplorerState,
    createExplorerStore,
    explorerActions,
} from '../../../../../features/explorer/store';
import { useExplorerQueryEffects } from '../../../../../hooks/useExplorerQueryEffects';
import { useExplorerQueryManager } from '../../../../../hooks/useExplorerQueryManager';
import { useResizeObserver } from '../../../../../hooks/useResizeObserver';
import { ExplorerSection } from '../../../../../providers/Explorer/types';

type Props = {
    projectUuid: string;
    savedChart: SavedChart;
};

const AiSavedChartVisualizationContent: FC<Props> = ({
    projectUuid,
    savedChart,
}) => {
    useExplorerQueryEffects({
        minimal: true,
        projectUuid,
        savedQueryUuid: savedChart.uuid,
    });

    const [measureRef, { width: containerWidth, height: containerHeight }] =
        useResizeObserver<HTMLDivElement>();
    const [echartsClickEvent, setEchartsClickEvent] =
        useState<EchartsSeriesClickEvent | null>(null);
    const [echartsSeries, setEchartsSeries] = useState<EChartsSeries[]>([]);

    const { query, queryResults, explore, exploreError } =
        useExplorerQueryManager({
            projectUuid,
            savedQueryUuid: savedChart.uuid,
        });

    // Without the explore the query never runs, so its error has to end the loading state too
    const apiErrorDetail =
        query.error?.error ?? queryResults.error?.error ?? exploreError?.error;

    const resultsData = useMemo(
        () => ({
            ...queryResults,
            metricQuery: query.data?.metricQuery,
            fields: query.data?.fields,
            resolvedTimezone: query.data?.resolvedTimezone ?? undefined,
        }),
        [queryResults, query.data],
    );

    const isLoading =
        query.isFetching ||
        queryResults.isFetchingRows ||
        !query.data?.queryUuid ||
        queryResults.queryUuid !== query.data.queryUuid;

    return (
        <MetricQueryDataProvider
            metricQuery={query.data?.metricQuery}
            tableName={savedChart.tableName ?? ''}
            explore={explore}
            queryUuid={query.data?.queryUuid}
            parameters={query.data?.usedParametersValues}
            resolvedTimezone={query.data?.resolvedTimezone}
        >
            <VisualizationProvider
                minimal
                chartConfig={savedChart.chartConfig}
                initialPivotDimensions={savedChart.pivotConfig?.columns}
                initialPivotRows={savedChart.pivotConfig?.rows}
                resultsData={resultsData}
                isLoading={isLoading}
                apiErrorDetail={apiErrorDetail}
                columnOrder={savedChart.tableConfig.columnOrder}
                savedChartUuid={savedChart.uuid}
                colorPalette={savedChart.colorPalette}
                parameters={query.data?.usedParametersValues}
                containerWidth={containerWidth}
                containerHeight={containerHeight}
                onSeriesContextMenu={(
                    e: EchartsSeriesClickEvent,
                    series: EChartsSeries[],
                ) => {
                    setEchartsClickEvent(e);
                    setEchartsSeries(series);
                }}
            >
                <Box h="100%" mih="inherit">
                    <LightdashVisualization
                        ref={measureRef}
                        className="sentry-block ph-no-capture"
                        data-testid="ai-saved-chart-visualization"
                    />
                    {savedChart.chartConfig.type === ChartType.CARTESIAN && (
                        <SeriesContextMenu
                            echartsSeriesClickEvent={
                                echartsClickEvent ?? undefined
                            }
                            dimensions={query.data?.metricQuery.dimensions}
                            series={echartsSeries}
                            explore={explore}
                        />
                    )}
                    <UnderlyingDataModal />
                    <DrillDownModal
                        customSqlProvenanceChartUuid={savedChart.uuid}
                    />
                </Box>
            </VisualizationProvider>
        </MetricQueryDataProvider>
    );
};

export const AiSavedChartVisualization: FC<Props> = ({
    projectUuid,
    savedChart,
}) => {
    const [store] = useState(() => createExplorerStore());

    useEffect(() => {
        const initialState = buildInitialExplorerState({
            savedChart,
            minimal: true,
            expandedSections: [ExplorerSection.VISUALIZATION],
        });

        store.dispatch(explorerActions.reset(initialState));
    }, [savedChart, store]);

    if (!savedChart) {
        return <ArtifactLoadingSketch />;
    }

    return (
        <Provider store={store} key={`ai-saved-chart-${savedChart.uuid}`}>
            <AiSavedChartVisualizationContent
                projectUuid={projectUuid}
                savedChart={savedChart}
            />
        </Provider>
    );
};
