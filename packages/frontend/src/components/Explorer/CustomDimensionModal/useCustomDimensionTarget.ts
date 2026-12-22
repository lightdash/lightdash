import { type CustomDimension, type MetricQuery } from '@lightdash/common';
import { useMemo } from 'react';
import {
    explorerActions,
    selectMetricQuery,
    selectTableName,
    useExplorerDispatch,
    useExplorerSelector,
} from '../../../features/explorer/store';
import { useMergeSafe } from '../../../features/mergeQuery/context/useMerge';
import { getMergeSourceMetricQuery } from '../../../features/mergeQuery/utils/getMergeSourceMetricQuery';

export type CustomDimensionTarget = {
    exploreName: string | undefined;
    metricQuery: MetricQuery;
    addCustomDimension: (customDimension: CustomDimension) => void;
};

/**
 * The query a new custom dimension belongs to: the merge source that opened
 * the modal, or the explorer's own. Null when that merge source is gone.
 */
export const useCustomDimensionTarget = (
    mergeSourceId: string | undefined,
): CustomDimensionTarget | null => {
    const dispatch = useExplorerDispatch();
    const explorerMetricQuery = useExplorerSelector(selectMetricQuery);
    const explorerTableName = useExplorerSelector(selectTableName);
    const merge = useMergeSafe();
    const mergeSource = merge?.additionalSources.find(
        ({ id }) => id === mergeSourceId,
    );
    const addSourceCustomDimension = merge?.addSourceCustomDimension;

    return useMemo(() => {
        if (!mergeSourceId) {
            return {
                exploreName: explorerTableName,
                metricQuery: explorerMetricQuery,
                addCustomDimension: (customDimension) => {
                    dispatch(
                        explorerActions.addCustomDimension(customDimension),
                    );
                },
            };
        }
        if (!mergeSource || !addSourceCustomDimension) return null;
        return {
            exploreName: mergeSource.exploreName ?? undefined,
            metricQuery: getMergeSourceMetricQuery(
                mergeSource,
                explorerMetricQuery.limit,
            ),
            addCustomDimension: (customDimension) =>
                addSourceCustomDimension(mergeSourceId, customDimension),
        };
    }, [
        addSourceCustomDimension,
        dispatch,
        explorerMetricQuery,
        explorerTableName,
        mergeSource,
        mergeSourceId,
    ]);
};
