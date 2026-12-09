import {
    ChartType,
    DEFAULT_RESULTS_PAGE_SIZE,
    DimensionType,
    ForbiddenError,
    QueryHistoryStatus,
    type ApiExecuteAsyncSavedChartQueryResults,
    type ReadyQueryResultsPage,
} from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import {
    metricQueryMock,
    sessionAccount,
    validExplore,
} from '../services/ProjectService/ProjectService.mock';
import { loadSavedChartImage } from './loadSavedChartImage';

const request = {
    account: sessionAccount,
    projectUuid: 'project',
    chartUuid: 'chart',
    schedulerFilters: undefined,
    parameters: undefined,
    useCachedResults: false,
    pollingOptions: { timeoutMs: 2000 },
};
const execution: ApiExecuteAsyncSavedChartQueryResults = {
    queryUuid: 'query',
    chartVisualization: {
        chartConfig: { type: ChartType.PIE },
        tableConfig: { columnOrder: ['a_dim1'] },
    },
    metricQuery: metricQueryMock,
    fields: { a_dim1: validExplore.tables.a.dimensions.dim1 },
    resolvedTimezone: 'Pacific/Auckland',
    usedParametersValues: { currency: 'NZD' },
    cacheMetadata: { cacheHit: false },
    parameterReferences: ['currency'],
    warnings: [],
};
const palette = ['#7142ad'];
const column = { reference: 'amount', type: DimensionType.NUMBER };
const columns = { amount: column };
const pivotDetails: ReadyQueryResultsPage['pivotDetails'] = {
    totalColumnCount: 1,
    indexColumn: undefined,
    valuesColumns: [],
    groupByColumns: undefined,
    sortBy: undefined,
    originalColumns: columns,
};

function resultPage(page: number): ReadyQueryResultsPage {
    return {
        queryUuid: execution.queryUuid,
        status: QueryHistoryStatus.READY,
        page,
        pageSize: 1,
        totalPageCount: 2,
        totalResults: 2,
        nextPage: page === 1 ? 2 : undefined,
        previousPage: page === 2 ? 1 : undefined,
        rows: [{ amount: { value: { raw: page, formatted: `$${page}.00` } } }],
        columns,
        pivotDetails,
        metadata: {
            performance: {
                initialQueryExecutionMs: null,
                resultsPageExecutionMs: 0,
                queueTimeMs: null,
            },
            preAggregate: null,
        },
    };
}

type Queries = Parameters<typeof loadSavedChartImage>[0];
function queries() {
    return {
        executeSavedChartImageQuery: vi
            .fn<Queries['executeSavedChartImageQuery']>()
            .mockResolvedValue({ execution, palette }),
        pollForQueryCompletion: vi
            .fn<Queries['pollForQueryCompletion']>()
            .mockResolvedValue(undefined),
        getAsyncQueryResults: vi
            .fn<Queries['getAsyncQueryResults']>()
            .mockImplementation(async ({ page }) => resultPage(page ?? 1)),
    };
}

describe('loadSavedChartImage', () => {
    it.each([false, true])(
        'reads every formatted page as the scheduler account with useCachedResults=%s',
        async (useCachedResults) => {
            const service = queries();
            const result = await loadSavedChartImage(service, {
                ...request,
                useCachedResults,
            });
            const query = {
                account: sessionAccount,
                projectUuid: 'project',
                queryUuid: 'query',
            };
            expect(service.executeSavedChartImageQuery).toHaveBeenCalledWith({
                account: sessionAccount,
                projectUuid: 'project',
                chartUuid: 'chart',
                invalidateCache: !useCachedResults,
                schedulerFilters: undefined,
                parameters: undefined,
            });
            expect(service.pollForQueryCompletion).toHaveBeenCalledWith({
                ...query,
                timeoutMs: 2000,
                source: 'scheduler',
            });
            expect(service.getAsyncQueryResults.mock.calls).toEqual(
                [1, 2].map((page) => [
                    { ...query, page, pageSize: DEFAULT_RESULTS_PAGE_SIZE },
                ]),
            );
            expect(result).toEqual({
                chart: execution.chartVisualization,
                data: {
                    rows: [...resultPage(1).rows, ...resultPage(2).rows],
                    fields: execution.fields,
                    query: execution.metricQuery,
                    pivotDetails,
                    timezone: 'Pacific/Auckland',
                },
                palette,
                parameters: { currency: 'NZD' },
            });
        },
    );

    it.each([
        [20_001, 1],
        [20_000, 13],
    ])(
        'falls back after the first page for %i rows × %i columns',
        async (totalResults, columnCount) => {
            const service = queries();
            service.getAsyncQueryResults.mockResolvedValueOnce({
                ...resultPage(1),
                totalResults,
                columns: Object.fromEntries(
                    Array.from({ length: columnCount }, (_, index) => [
                        `amount${index}`,
                        column,
                    ]),
                ),
            });
            expect(await loadSavedChartImage(service, request)).toBeNull();
            expect(service.getAsyncQueryResults).toHaveBeenCalledTimes(1);
        },
    );

    it('never draws the first page if a later page is denied', async () => {
        const service = queries();
        const denial = new ForbiddenError();
        service.getAsyncQueryResults
            .mockResolvedValueOnce(resultPage(1))
            .mockRejectedValueOnce(denial);
        await expect(loadSavedChartImage(service, request)).rejects.toBe(
            denial,
        );
    });
});
