import { type CustomDimension, type MetricQuery } from '@lightdash/common';
import { useMemo } from 'react';
import {
    explorerActions,
    selectMetricQuery,
    selectTableName,
    useExplorerDispatch,
    useExplorerSelector,
} from '../../../features/explorer/store';
import { PRIMARY_SOURCE_ID } from '../../../features/mergeQuery/constants';
import { useMergeSafe } from '../../../features/mergeQuery/context/useMerge';
import { getMergeSourceMetricQuery } from '../../../features/mergeQuery/utils/getMergeSourceMetricQuery';

export type CustomDimensionTarget = {
    exploreName: string | undefined;
    metricQuery: MetricQuery;
    addCustomDimension: (customDimension: CustomDimension) => void;
    updateCustomDimension: (customDimension: CustomDimension) => void;
    removeCustomDimension: (dimensionId: string) => void;
};

/**
 * The query a custom dimension belongs to: the merge source that opened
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
                updateCustomDimension: (customDimension) => {
                    dispatch(
                        explorerActions.setCustomDimensions(
                            (explorerMetricQuery.customDimensions ?? []).map(
                                (dim) =>
                                    dim.id === customDimension.id
                                        ? customDimension
                                        : dim,
                            ),
                        ),
                    );
                },
                removeCustomDimension: (dimensionId) => {
                    merge?.removeSourceCustomDimension(
                        PRIMARY_SOURCE_ID,
                        dimensionId,
                    );
                    dispatch(
                        explorerActions.removeCustomDimension(dimensionId),
                    );
                },
            };
        }
        if (!mergeSource || !merge) return null;
        return {
            exploreName: mergeSource.exploreName ?? undefined,
            metricQuery: getMergeSourceMetricQuery(
                mergeSource,
                explorerMetricQuery.limit,
            ),
            addCustomDimension: (customDimension) =>
                merge.addSourceCustomDimension(mergeSourceId, customDimension),
            updateCustomDimension: (customDimension) =>
                merge.updateSourceCustomDimension(
                    mergeSourceId,
                    customDimension,
                ),
            removeCustomDimension: (dimensionId) =>
                merge.removeSourceCustomDimension(mergeSourceId, dimensionId),
        };
    }, [
        merge,
        dispatch,
        explorerMetricQuery,
        explorerTableName,
        mergeSource,
        mergeSourceId,
    ]);
};
