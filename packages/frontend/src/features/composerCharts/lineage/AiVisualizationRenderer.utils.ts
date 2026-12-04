import {
    AiResultType,
    countTotalFilterRules,
    isDateRangeParameterValue,
    type Filters,
    type MetricQuery,
    type ParametersValuesMap,
} from '@lightdash/common';

export const shouldDisplayMetricsAndDimensions = (resultType: AiResultType) =>
    resultType !== AiResultType.TABLE_RESULT;

export const getVisualizationFieldsCount = (
    metricQuery: Pick<MetricQuery, 'dimensions' | 'metrics'>,
) => metricQuery.dimensions.length + metricQuery.metrics.length;

export const getVisualizationFiltersCount = (filters: Filters) =>
    countTotalFilterRules(filters);

export const shouldDisplayVisualizationFilters = (filters: Filters) =>
    getVisualizationFiltersCount(filters) > 0;

/** The used values the query references; a range's `.start`/`.end` references name the range itself */
export const getReferencedUsedParameters = (
    references: string[],
    values: ParametersValuesMap,
): ParametersValuesMap => {
    const names = new Set(
        references.map((reference) => {
            const range = /^(.+)\.(?:start|end)$/.exec(reference)?.[1];
            return range !== undefined &&
                isDateRangeParameterValue(values[range])
                ? range
                : reference;
        }),
    );
    return Object.fromEntries(
        Object.entries(values).filter(([name]) => names.has(name)),
    );
};
