import {
    addDashboardFiltersToMetricQuery,
    getMergeDefinitionChartName,
    type CreateSavedChartVersion,
    type DashboardFilters,
    type Explore,
    type SavedChart,
} from '@lightdash/common';
import { getExplorerUrlFromCreateSavedChartVersion } from '../../../hooks/useExplorerRoute';
import { MERGE_URL_PARAM, serializeMergeState } from '../context/mergeUrlState';
import { restoreSavedMerge } from '../context/restoreSavedMerge';

/**
 * The Explorer URL that reopens a saved chart (or an unsaved version) with its merge restored the way
 * the merge editor restores it: the primary query as the chart, the other
 * source and the join in the merge search param. An ordinary chart gets the
 * same URL it always did.
 */
export const getExploreFromHereUrl = (
    chart: CreateSavedChartVersion & Pick<SavedChart, 'projectUuid'>,
): { pathname: string; search: string } => {
    const url = getExplorerUrlFromCreateSavedChartVersion(
        chart.projectUuid,
        chart,
        true,
    );
    const restored = chart.merge ? restoreSavedMerge(chart.merge) : null;
    if (!restored) return url;
    const search = new URLSearchParams(url.search);
    search.set(MERGE_URL_PARAM, serializeMergeState(restored));
    return { pathname: url.pathname, search: search.toString() };
};

/**
 * A merged chart as its dashboard tile ran it: each source's query carries
 * the dashboard filters the server pushed into that source.
 */
export const applyDashboardFiltersToMergedChart = <
    T extends Pick<SavedChart, 'metricQuery' | 'merge'>,
>(
    chart: T,
    appliedBySourceId: Record<string, DashboardFilters>,
    explores: Array<Explore | undefined>,
): T => {
    const { merge, metricQuery } = chart;
    if (!merge) return chart;
    const exploreOf = (name: string) => explores.find((e) => e?.name === name);
    const chartFilters =
        appliedBySourceId[
            getMergeDefinitionChartName(merge, metricQuery.exploreName)
        ];
    return {
        ...chart,
        metricQuery: chartFilters
            ? addDashboardFiltersToMetricQuery(
                  metricQuery,
                  chartFilters,
                  exploreOf(metricQuery.exploreName),
              )
            : metricQuery,
        merge: {
            ...merge,
            queries: Object.fromEntries(
                Object.entries(merge.queries).map(([name, query]) => {
                    const applied = appliedBySourceId[name];
                    if (!applied) return [name, query];
                    const { filters } = addDashboardFiltersToMetricQuery(
                        {
                            exploreName: query.explore,
                            dimensions: query.dimensions,
                            metrics: query.metrics,
                            filters: query.filters ?? {},
                            sorts: [],
                            limit: merge.limit,
                            tableCalculations: query.tableCalculations ?? [],
                        },
                        applied,
                        exploreOf(query.explore),
                    );
                    return [name, { ...query, filters }];
                }),
            ),
        },
    };
};
