import { type ChartRecommendation } from '@lightdash/common';
import { useCallback, useMemo } from 'react';
import {
    useVisualizationInputs,
    useVisualizationServices,
} from '../../components/LightdashVisualization/useVisualizationContext';
import {
    applyChartRecommendation,
    chartRecommendationsFor,
} from './chartTypeRecommendation';
import { useExplorerDispatch, useExplorerStore } from './store';

/** Ranked chart types for the loaded result. Empty until every row is in. */
export const useChartRecommendations = (): ChartRecommendation[] => {
    const { resultsData, itemsMap, isLoading } = useVisualizationInputs();
    return useMemo(() => {
        if (isLoading || !resultsData?.hasFetchedAllRows) return [];
        return chartRecommendationsFor({
            metricQuery: resultsData.metricQuery,
            itemsMap: itemsMap ?? resultsData.fields,
            rows: resultsData.rows,
        });
    }, [isLoading, itemsMap, resultsData]);
};

export const useApplyChartRecommendation = () => {
    const dispatch = useExplorerDispatch();
    const store = useExplorerStore();
    const { setCartesianType, setStacking, getInputs } =
        useVisualizationServices();
    return useCallback(
        (
            recommendation: ChartRecommendation,
            origin: 'user' | 'recommended',
        ) => {
            applyChartRecommendation({
                recommendation,
                origin,
                dispatch,
                getState: () => store.getState(),
                setCartesianType,
                setStacking,
                getInputs,
            });
        },
        [dispatch, getInputs, setCartesianType, setStacking, store],
    );
};
