import { type AdditionalMetric } from '@lightdash/common';
import {
    explorerActions,
    selectAdditionalMetrics,
    selectTableName,
    useExplorerDispatch,
    useExplorerSelector,
} from '../../../../features/explorer/store';
import { useMergeSafe } from '../../../../features/mergeQuery/context/useMerge';

const EMPTY_METRICS: AdditionalMetric[] = [];

export const useCustomMetricTarget = (sourceId: string | undefined) => {
    const dispatch = useExplorerDispatch();
    const explorerMetrics = useExplorerSelector(selectAdditionalMetrics);
    const explorerTable = useExplorerSelector(selectTableName);
    const merge = useMergeSafe();
    if (!sourceId) {
        return {
            exploreName: explorerTable,
            additionalMetrics: explorerMetrics,
            source: undefined,
            addMetric: (metric: AdditionalMetric) =>
                dispatch(explorerActions.addAdditionalMetric(metric)),
            editMetric: (metric: AdditionalMetric, previousMetricId: string) =>
                dispatch(
                    explorerActions.editAdditionalMetric({
                        additionalMetric: metric,
                        previousAdditionalMetricName: previousMetricId,
                    }),
                ),
            removeMetric: (metricId: string) =>
                dispatch(explorerActions.removeAdditionalMetric(metricId)),
        };
    }

    const source = merge?.additionalSources.find(({ id }) => id === sourceId);
    if (!merge || !source) return null;
    return {
        exploreName: source.exploreName ?? undefined,
        additionalMetrics: source.additionalMetrics ?? EMPTY_METRICS,
        source,
        addMetric: (metric: AdditionalMetric) =>
            merge.addSourceAdditionalMetric(sourceId, metric),
        editMetric: (metric: AdditionalMetric, previousMetricId: string) =>
            merge.updateSourceAdditionalMetric(
                sourceId,
                metric,
                previousMetricId,
            ),
        removeMetric: (metricId: string) =>
            merge.removeSourceAdditionalMetric(sourceId, metricId),
    };
};
