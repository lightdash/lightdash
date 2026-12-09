import {
    DEFAULT_RESULTS_PAGE_SIZE,
    QueryHistoryStatus,
    UnexpectedServerError,
    type Account,
    type Filters,
    type ParametersValuesMap,
    type ResultRow,
} from '@lightdash/common';
import type { AsyncQueryService } from '../services/AsyncQueryService/AsyncQueryService';
import type { PollingOptions } from '../services/AsyncQueryService/types';
import {
    MAX_SAVED_CHART_PNG_CELLS,
    MAX_SAVED_CHART_PNG_ROWS,
    type SavedChartPngInput,
} from '../services/UnfurlService/renderSavedChartPng';

type ChartImageQueries = Pick<
    AsyncQueryService,
    | 'executeSavedChartImageQuery'
    | 'pollForQueryCompletion'
    | 'getAsyncQueryResults'
>;

type SavedChartImageRequest = {
    account: Account;
    projectUuid: string;
    chartUuid: string;
    schedulerFilters: Filters | undefined;
    parameters: ParametersValuesMap | undefined;
    useCachedResults: boolean;
    pollingOptions: PollingOptions;
};

export async function loadSavedChartImage(
    asyncQueries: ChartImageQueries,
    request: SavedChartImageRequest,
): Promise<SavedChartPngInput | null> {
    const { account, projectUuid, chartUuid } = request;
    const source = await asyncQueries.executeSavedChartImageQuery({
        account,
        projectUuid,
        chartUuid,
        invalidateCache: !request.useCachedResults,
        schedulerFilters: request.schedulerFilters,
        parameters: request.parameters,
    });
    if (!source) return null;

    const { execution, palette } = source;
    const query = { account, projectUuid, queryUuid: execution.queryUuid };
    await asyncQueries.pollForQueryCompletion({
        ...request.pollingOptions,
        ...query,
        source: 'scheduler',
    });

    const readPage = async (page: number) => {
        const result = await asyncQueries.getAsyncQueryResults({
            ...query,
            page,
            pageSize: DEFAULT_RESULTS_PAGE_SIZE,
        });
        if (result.status !== QueryHistoryStatus.READY) {
            const error = 'error' in result ? result.error : null;
            throw new UnexpectedServerError(
                error ?? `Chart query is ${result.status}`,
            );
        }
        return result;
    };

    let page = await readPage(1);
    const { totalResults, pivotDetails } = page;
    const columns = Math.max(1, Object.keys(page.columns).length);
    if (
        totalResults > MAX_SAVED_CHART_PNG_ROWS ||
        totalResults * columns > MAX_SAVED_CHART_PNG_CELLS
    )
        return null;

    const rows: ResultRow[] = [];
    let pageNumber = 1;
    for (;;) {
        if (
            page.page !== pageNumber ||
            page.totalResults !== totalResults ||
            rows.length + page.rows.length > totalResults
        )
            throw new UnexpectedServerError('Inconsistent chart query results');
        rows.push(...page.rows);
        if (rows.length === totalResults && page.nextPage === undefined) break;
        if (!page.rows.length || page.nextPage !== pageNumber + 1)
            throw new UnexpectedServerError('Incomplete chart query results');
        pageNumber = page.nextPage;
        // eslint-disable-next-line no-await-in-loop -- The result supplies the next page.
        page = await readPage(pageNumber);
    }
    if (!rows.length) return null;

    return {
        chart: execution.chartVisualization,
        data: {
            rows,
            fields: execution.fields,
            query: execution.metricQuery,
            pivotDetails,
            timezone: execution.resolvedTimezone,
        },
        palette,
        parameters: execution.usedParametersValues,
    };
}
