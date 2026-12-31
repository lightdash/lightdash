import {
    type AdditionalMetric,
    type ApiError,
    type CustomDimension,
    type Filters,
    type ItemsMap,
    type MergeJoinType,
    type MergeFieldOrigins,
    type MergeQuery,
    type MergeQueryError,
    type MergeTableCalculation,
    type MetricQuery,
    type ParametersValuesMap,
    type SavedChartDAO,
} from '@lightdash/common';
import { createContext } from 'react';
import { type InfiniteQueryResults } from '../../../hooks/useQueryResults';

export type MergeEditorSource = {
    /** Editor handle. The name it runs under comes from getMergeSourceNames. */
    id: string;
    /** The name a saved chart fixed for it; omitted for a source built here. */
    name?: string;
    exploreName: string | null;
    dimensions: string[];
    metrics: string[];
    filters: Filters;
    /** Keep saved-query-only fields intact while the merge is edited. */
    additionalMetrics?: MetricQuery['additionalMetrics'];
    customDimensions?: MetricQuery['customDimensions'];
    tableCalculations?: MetricQuery['tableCalculations'];
    metricOverrides?: MetricQuery['metricOverrides'];
    dimensionOverrides?: MetricQuery['dimensionOverrides'];
    timezone?: MetricQuery['timezone'];
};

export type MergeFocus =
    | { kind: 'source'; sourceId: string }
    | { kind: 'join' };

export const DELETED_JOIN_FIELD = false;

/** One part of the join key: the field each source contributes. */
export type MergeJoinPart = {
    /** The key column's name a saved chart fixed; omitted means the chart's field id. */
    name?: string;
    fieldIdBySourceId: Record<
        string,
        string | null | typeof DELETED_JOIN_FIELD
    >;
};

/**
 * A merged run, in the shape the explorer's results machinery expects.
 *
 * Carried on the merge context rather than held by the strip that starts it,
 * because when a merge is active it *is* the explorer's result: the chart and
 * the results table read it, and neither is a child of the strip.
 */
export type MergeResults = {
    queryUuid: string;
    /** The merge that produced these results, so edits since can be told apart. */
    mergeQuery: MergeQuery;
    fields: ItemsMap;
    metricQuery: MetricQuery;
    /** Field ids in the order the merged statement returns them. */
    columnOrder: string[];
    fieldOrigins: MergeFieldOrigins;
    /** Parameter values embedded in this merged run. */
    usedParametersValues: ParametersValuesMap;
    results: InfiniteQueryResults;
    /** Raw rows for the Results tab when the chart run is pivoted. */
    unpivotedResults: InfiniteQueryResults | null;
};

export type MergeContextValue = {
    /** True once another source has been added to the chart query. */
    isMerging: boolean;
    /** A saved chart in view mode shows its merge; it does not edit it. */
    readOnly: boolean;
    /** Runs execute the saved chart's merge on the server, so their inputs are the saved ones. */
    runsSavedChart: boolean;
    /**
     * The merge arrived with the chart or the link rather than being built
     * here, so it should run without being asked. Cleared once that run is
     * refused before execution: from then on it is in the user's hands, like
     * a merge built here.
     */
    wasRestored: boolean;
    /** The restored merge was refused before it could run, so stop waiting for it. */
    refuseRestoredRun: () => void;
    /** Runs a merge, replacing any run already on screen. */
    run: (
        mergeQuery: MergeQuery,
        parameters?: ParametersValuesMap,
        savedChart?: Pick<SavedChartDAO, 'chartConfig' | 'pivotConfig'>,
    ) => void;
    getDownloadQueryUuid: (
        limit: number | null,
        exportPivotedResults?: boolean,
    ) => Promise<string>;
    isRunning: boolean;
    /** Why a merge was refused. Empty when it compiled. */
    runErrors: MergeQueryError[];
    /** Transport or server failure of the last run, if any. */
    runError: ApiError | null;
    /** Why the auxiliary raw-results query was refused. */
    unpivotedRunErrors: MergeQueryError[];
    /** Transport or server failure of the auxiliary raw-results query. */
    unpivotedRunError: ApiError | null;
    /** User parameters referenced by either source query. */
    parameterReferences: string[];
    /** The merged run, or null when none has succeeded yet. */
    mergeResults: MergeResults | null;
    /**
     * The merge, not the Explorer's own query, owns what is on screen: a
     * run was submitted or arrived with the chart, and the merge has not
     * been removed since. It stays true through a re-run and a refusal, so
     * the Explorer's query never runs with sorts that name merged fields.
     */
    replacesQuery: boolean;
    /** The merge last submitted, whether it ran or was refused. */
    lastRunMergeQuery: MergeQuery | null;
    focus: MergeFocus;
    /** Sources owned by the merge; the chart-owned source stays in Explorer. */
    additionalSources: MergeEditorSource[];
    /** The chart query's saved name, when a chart fixed it; null means its explore. */
    primarySourceName: string | null;
    joinParts: MergeJoinPart[];
    joinType: MergeJoinType;
    /** Sources that repeat their values across the others' extra dimensions. */
    repeatValuesSourceIds: string[];
    /** Calculations evaluated over the merged result. */
    tableCalculations: MergeTableCalculation[];
    addSource: (sourceId: string, initialFocus?: MergeFocus) => void;
    removeSource: (
        sourceId: string,
        namesByHandle?: Record<string, string>,
    ) => void;
    setFocus: (focus: MergeFocus) => void;
    setSourceExplore: (
        sourceId: string,
        exploreName: string | null,
        /** Current names by handle; the other sources keep theirs. */
        namesByHandle: Record<string, string>,
    ) => void;
    toggleSourceField: (
        sourceId: string,
        fieldId: string,
        isDimension: boolean,
    ) => void;
    setJoinField: (
        index: number,
        sourceId: string,
        fieldId: string | null,
    ) => void;
    addJoinPart: () => void;
    removeJoinPart: (index: number) => void;
    setJoinType: (joinType: MergeJoinType) => void;
    setRepeatValues: (sourceId: string, repeatValues: boolean) => void;
    setSourceFilters: (sourceId: string, filters: Filters) => void;
    addSourceAdditionalMetric: (
        sourceId: string,
        metric: AdditionalMetric,
    ) => void;
    updateSourceAdditionalMetric: (
        sourceId: string,
        metric: AdditionalMetric,
        previousId: string,
    ) => void;
    removeSourceAdditionalMetric: (sourceId: string, metricId: string) => void;
    addSourceCustomDimension: (
        sourceId: string,
        customDimension: CustomDimension,
    ) => void;
    updateSourceCustomDimension: (
        sourceId: string,
        customDimension: CustomDimension,
    ) => void;
    removeSourceCustomDimension: (
        sourceId: string,
        dimensionId: string,
    ) => void;
    addTableCalculation: (calculation: MergeTableCalculation) => void;
    updateTableCalculation: (
        oldName: string,
        calculation: MergeTableCalculation,
    ) => void;
    removeTableCalculation: (name: string) => void;
};

export const MergeContext = createContext<MergeContextValue | undefined>(
    undefined,
);
