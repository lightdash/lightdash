import { MERGE_TABLE_NAME } from '@lightdash/common';
import { useEffect } from 'react';
import { useVisualizationInputs } from '../../components/LightdashVisualization/useVisualizationContext';
import { selectionMatches } from './chartTypeRecommendation';
import {
    selectChartTypeAuthoring,
    selectChartTypeSource,
    selectMetricQuery,
    useExplorerSelector,
} from './store';
import {
    useApplyChartRecommendation,
    useChartRecommendations,
} from './useChartTypeRecommendation';

/**
 * Applies the top recommendation once, when an untouched chart receives its
 * first complete result. A user chart-type or config edit sets the source to
 * `user` and this stops.
 */
const ApplyRecommendedChartType = () => {
    const chartTypeSource = useExplorerSelector(selectChartTypeSource);
    const metricQuery = useExplorerSelector(selectMetricQuery);
    const authoring = useExplorerSelector(selectChartTypeAuthoring);
    const { resultsData, isLoading } = useVisualizationInputs();
    const recommendations = useChartRecommendations();
    const apply = useApplyChartRecommendation();

    useEffect(() => {
        if (chartTypeSource !== 'default') return;
        if (authoring !== null) return;
        if (metricQuery.exploreName === MERGE_TABLE_NAME) return;
        if (isLoading || !resultsData?.hasFetchedAllRows) return;
        if (resultsData.rows.length === 0) return;
        if (
            !resultsData.metricQuery ||
            !selectionMatches(metricQuery, resultsData.metricQuery)
        ) {
            return;
        }
        const top = recommendations[0];
        if (!top) return;
        apply(top, 'recommended');
    }, [
        apply,
        authoring,
        chartTypeSource,
        isLoading,
        metricQuery,
        recommendations,
        resultsData,
    ]);

    return null;
};

export default ApplyRecommendedChartType;
