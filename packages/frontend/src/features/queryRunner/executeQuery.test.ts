import { QueryHistoryStatus } from '@lightdash/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedLightdashApi } from '../../api';
import { mockedLightdashApi } from '../../testing/mockedLightdashApi';
import { getResultsFromStream } from '../../utils/request';
import { executeSqlPivotQuery, executeSqlQuery } from './executeQuery';
import { getDashboardSqlChartPivotChartData } from './sqlRunnerPivotQueries';

vi.mock('../../api');

vi.mock('../../utils/request', () => ({
    getResultsFromStream: vi.fn(),
}));

describe('executeQuery', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('preserves the cache timestamp from dashboard SQL chart execution', async () => {
        const cacheMetadata = {
            cacheHit: true,
            cacheUpdatedTime: new Date('2026-01-02T10:00:00Z'),
        };
        mockedLightdashApi
            .mockResolvedValueOnce({ queryUuid: 'query', cacheMetadata })
            .mockResolvedValueOnce({
                status: QueryHistoryStatus.READY,
                queryUuid: 'query',
                columns: {},
            });
        mockedLightdashApi.getResultsFromStream.mockResolvedValueOnce([]);

        const result = await getDashboardSqlChartPivotChartData(
            sharedLightdashApi,
            {
                projectUuid: 'project',
                dashboardUuid: 'dashboard',
                tileUuid: 'tile',
                savedSqlUuid: 'chart',
                dashboardFilters: {
                    dimensions: [],
                    metrics: [],
                    tableCalculations: [],
                },
                dashboardSorts: [],
            },
        );

        expect(result).toHaveProperty('cacheMetadata', cacheMetadata);
    });

    it('surfaces expired errors for SQL queries', async () => {
        mockedLightdashApi
            .mockResolvedValueOnce({
                queryUuid: 'test-query-uuid',
            } as never)
            .mockResolvedValueOnce({
                status: QueryHistoryStatus.EXPIRED,
                queryUuid: 'test-query-uuid',
                error: 'Query expired in queue',
            } as never);

        await expect(
            executeSqlQuery(sharedLightdashApi, 'project-uuid', 'select 1'),
        ).rejects.toThrow('Query expired in queue');

        expect(getResultsFromStream).not.toHaveBeenCalled();
    });

    it('surfaces expired errors for pivot SQL queries', async () => {
        mockedLightdashApi
            .mockResolvedValueOnce({
                queryUuid: 'test-query-uuid',
            } as never)
            .mockResolvedValueOnce({
                status: QueryHistoryStatus.EXPIRED,
                queryUuid: 'test-query-uuid',
                error: 'Query expired in queue',
            } as never);

        await expect(
            executeSqlPivotQuery(sharedLightdashApi, 'project-uuid', {
                sql: 'select 1',
                pivotConfiguration: {
                    indexColumn: undefined,
                    valuesColumns: [],
                    groupByColumns: undefined,
                    sortBy: undefined,
                },
            }),
        ).rejects.toThrow('Query expired in queue');

        expect(getResultsFromStream).not.toHaveBeenCalled();
    });

    it('passes invalidateCache parameter to API when true', async () => {
        mockedLightdashApi
            .mockResolvedValueOnce({
                queryUuid: 'test-query-uuid',
            } as never)
            .mockResolvedValueOnce({
                status: QueryHistoryStatus.READY,
                queryUuid: 'test-query-uuid',
                columns: { col1: { type: 'string' } },
                metadata: { performance: { initialQueryExecutionMs: 120 } },
            } as never);

        vi.mocked(getResultsFromStream).mockResolvedValueOnce({
            rows: [{ col1: 'value1' }],
            columns: { col1: { type: 'string' } },
        } as never);

        await executeSqlQuery(
            sharedLightdashApi,
            'project-uuid',
            'select 1',
            100,
            {},
            true, // invalidateCache
        );

        // Verify the first API call (POST /sql) includes invalidateCache in body
        expect(sharedLightdashApi).toHaveBeenCalledWith(
            expect.objectContaining({
                method: 'POST',
                url: '/projects/project-uuid/query/sql',
                version: 'v2',
                body: expect.stringContaining('"invalidateCache":true'),
            }),
        );
    });

    it('passes invalidateCache parameter to API when false', async () => {
        mockedLightdashApi
            .mockResolvedValueOnce({
                queryUuid: 'test-query-uuid',
            } as never)
            .mockResolvedValueOnce({
                status: QueryHistoryStatus.READY,
                queryUuid: 'test-query-uuid',
                columns: { col1: { type: 'string' } },
                metadata: { performance: { initialQueryExecutionMs: 120 } },
            } as never);

        vi.mocked(getResultsFromStream).mockResolvedValueOnce({
            rows: [{ col1: 'value1' }],
            columns: { col1: { type: 'string' } },
        } as never);

        await executeSqlQuery(
            sharedLightdashApi,
            'project-uuid',
            'select 1',
            100,
            {},
            false, // invalidateCache
        );

        // Verify the first API call (POST /sql) includes invalidateCache in body
        expect(sharedLightdashApi).toHaveBeenCalledWith(
            expect.objectContaining({
                method: 'POST',
                url: '/projects/project-uuid/query/sql',
                version: 'v2',
                body: expect.stringContaining('"invalidateCache":false'),
            }),
        );
    });

    it('omits invalidateCache from body when not provided', async () => {
        mockedLightdashApi
            .mockResolvedValueOnce({
                queryUuid: 'test-query-uuid',
            } as never)
            .mockResolvedValueOnce({
                status: QueryHistoryStatus.READY,
                queryUuid: 'test-query-uuid',
                columns: { col1: { type: 'string' } },
                metadata: { performance: { initialQueryExecutionMs: 120 } },
            } as never);

        vi.mocked(getResultsFromStream).mockResolvedValueOnce({
            rows: [{ col1: 'value1' }],
            columns: { col1: { type: 'string' } },
        } as never);

        await executeSqlQuery(
            sharedLightdashApi,
            'project-uuid',
            'select 1',
            100,
            {},
        );

        // Verify the first API call (POST /sql) - invalidateCache should be undefined and not included in JSON
        const firstCall = mockedLightdashApi.mock.calls[0][0];
        expect(firstCall.method).toBe('POST');
        expect(firstCall.url).toBe('/projects/project-uuid/query/sql');
        expect(firstCall.version).toBe('v2');
        // When invalidateCache is undefined, JSON.stringify omits it from the body
        expect(firstCall.body).not.toContain('invalidateCache');
    });
});
