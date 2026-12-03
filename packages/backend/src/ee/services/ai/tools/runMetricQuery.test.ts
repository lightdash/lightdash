import {
    DimensionType,
    FilterOperator,
    FilterType,
    getTotalFilterRules,
    toolRunMetricQueryOutputSchema,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { describe, expect, it, vi } from 'vitest';
import {
    metricQueryMock,
    validExplore,
} from '../../../../services/ProjectService/ProjectService.mock';
import { AiDecisionClient } from '../decisions/AiDecisionClient';
import { NO_RESULTS_RETRY_PROMPT } from '../prompts/noResultsRetry';
import type { RunAsyncQueryFn } from '../types/aiAgentDependencies';
import { AgentContext } from '../utils/AgentContext';
import { getRunMetricQuery } from './runMetricQuery';

describe('metric query intent review', () => {
    it.each([0, 1])(
        'reviews the current user question and effective query with %s rows',
        async (rowCount) => {
            const decisions = new AiDecisionClient({
                apiKey: null,
                model: 'test',
                timeoutMs: 100,
            });
            const evaluate = vi.spyOn(decisions, 'evaluate').mockResolvedValue({
                conditions: { type: 'noul', noul: 0.99 },
            });
            const runAsyncQuery = vi.fn().mockResolvedValue({
                queryUuid: 'query',
                rows: rowCount ? [{ a_dim1: 'active', a_met1: 42 }] : [],
                fields: {},
                cacheMetadata: { cacheHit: false },
            });
            const tool = getRunMetricQuery({
                filterTimezone: null,
                agentContext: new AgentContext([validExplore]),
                getExplore: async () => validExplore,
                decisions,
                runAsyncQuery,
                maxLimit: 50,
                maxContextRows: 100,
            });
            const output = await tool.execute!(
                {
                    vizConfig: {
                        exploreName: validExplore.name,
                        metrics: metricQueryMock.metrics,
                        dimensions: metricQueryMock.dimensions,
                        sorts: [],
                        limit: 100,
                    },
                    customMetrics: null,
                    tableCalculations: null,
                    filters: null,
                },
                {
                    toolCallId: 'call',
                    messages: [
                        {
                            role: 'user',
                            content: 'Count active orders by customer',
                        },
                    ],
                    context: {},
                },
            );
            expect(output).toMatchObject({
                metadata: { status: 'success' },
                result: expect.stringContaining(
                    'grouping alone does not apply a filter',
                ),
            });
            expect(runAsyncQuery).toHaveBeenCalledOnce();
            expect(evaluate).toHaveBeenCalledTimes(rowCount ? 1 : 2);
            expect(evaluate.mock.calls[0][0].state).toMatchObject({
                question: 'Count active orders by customer',
                query: { limit: 50 },
            });
            if (!rowCount)
                expect(output).toMatchObject({
                    result: expect.stringContaining(
                        'Preserve the user’s scope',
                    ),
                });
        },
    );
    it('runs without review when the feature is disabled', async () => {
        const runAsyncQuery = vi.fn().mockResolvedValue({
            queryUuid: 'query',
            rows: [{ a_met1: 42 }],
            fields: {},
            cacheMetadata: { cacheHit: false },
        });
        const tool = getRunMetricQuery({
            filterTimezone: null,
            agentContext: new AgentContext([validExplore]),
            getExplore: async () => validExplore,
            runAsyncQuery,
            maxLimit: 50,
            maxContextRows: 100,
        });
        const output = await tool.execute!(
            {
                vizConfig: {
                    exploreName: validExplore.name,
                    metrics: metricQueryMock.metrics,
                    dimensions: metricQueryMock.dimensions,
                    sorts: [],
                    limit: 100,
                },
                customMetrics: null,
                tableCalculations: null,
                filters: null,
            },
            {
                toolCallId: 'call',
                messages: [],
                context: {},
            },
        );
        expect(output).toMatchObject({
            metadata: { status: 'success' },
            result: expect.not.stringContaining('Query/question review'),
        });
        expect(runAsyncQuery).toHaveBeenCalledOnce();
    });
});

vi.mock('@sentry/node', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@sentry/node')>();
    return { ...actual, captureException: vi.fn() };
});

const toolInput = {
    vizConfig: {
        exploreName: validExplore.name,
        dimensions: metricQueryMock.dimensions,
        metrics: metricQueryMock.metrics,
        sorts: [],
        limit: null,
    },
    customMetrics: null,
    tableCalculations: null,
    filters: null,
};

const queryFields = {
    a_dim1: validExplore.tables.a.dimensions.dim1,
    a_met1: validExplore.tables.a.metrics.met1,
};

const executeTool = async (
    runAsyncQuery: RunAsyncQueryFn,
    input: typeof toolInput = toolInput,
    maxContextRows = 100,
) => {
    const metricQueryTool = getRunMetricQuery({
        filterTimezone: null,
        runAsyncQuery,
        maxLimit: 500,
        maxContextRows,
        agentContext: new AgentContext([validExplore]),
        getExplore: async () => validExplore,
    });
    if (metricQueryTool.execute === undefined) {
        throw new Error('Expected the tool to define execute');
    }
    const output = await metricQueryTool.execute(input, {
        messages: [],
        toolCallId: 'tool-call-1',
        context: {},
    });
    if (Symbol.asyncIterator in output) {
        throw new Error('Expected a non-streaming tool result');
    }
    return output;
};

const expectNoWarehouseIdentifiers = (value: unknown): void => {
    if (value === null || typeof value !== 'object') return;
    for (const [key, nested] of Object.entries(value)) {
        expect([
            'queryId',
            'queryMetadata',
            'warehouseQueryId',
            'jobLocation',
        ]).not.toContain(key);
        expectNoWarehouseIdentifiers(nested);
    }
};

describe('getRunMetricQuery', () => {
    it('keeps warehouse identifiers out of successful structured content at every depth', async () => {
        const output = await executeTool(
            vi.fn().mockResolvedValue({
                queryUuid: 'query',
                rows: [{ a_dim1: 'one', a_met1: 1 }],
                fields: queryFields,
                cacheMetadata: { cacheHit: false },
                queryId: 'warehouse-query',
                warehouseQueryId: 'warehouse-query',
                queryMetadata: { jobLocation: 'region' },
            }),
        );
        expect(output.metadata.status).toBe('success');
        expectNoWarehouseIdentifiers(output.structuredContent);
    });
    it('returns the CSV text and the same rows as structured content', async () => {
        const runAsyncQuery: RunAsyncQueryFn = vi.fn().mockResolvedValue({
            queryUuid: '11111111-1111-4111-8111-111111111111',
            rows: [
                { a_dim1: 'one', a_met1: 1 },
                { a_dim1: 'two', a_met1: null },
            ],
            cacheMetadata: { cacheHit: false },
            fields: queryFields,
        });

        const output = await executeTool(runAsyncQuery);

        expect(output).toEqual({
            result: ['```csv', 'dim1,met1\none,1\ntwo,\n', '```'].join('\n'),
            metadata: { status: 'success', queryCacheHit: false },
            structuredContent: {
                columns: [{ label: 'dim1' }, { label: 'met1' }],
                rows: [
                    ['one', 1],
                    ['two', null],
                ],
                rowCount: 2,
                review: null,
            },
        });
        expect(toolRunMetricQueryOutputSchema.safeParse(output).success).toBe(
            true,
        );
    });

    it('shows only the first maxContextRows rows and says how many the query returned', async () => {
        const runAsyncQuery: RunAsyncQueryFn = vi.fn().mockResolvedValue({
            queryUuid: '11111111-1111-4111-8111-111111111111',
            rows: [
                { a_dim1: 'one', a_met1: 1 },
                { a_dim1: 'two', a_met1: 2 },
                { a_dim1: 'three', a_met1: 3 },
            ],
            cacheMetadata: { cacheHit: false },
            fields: queryFields,
        });

        const output = await executeTool(runAsyncQuery, toolInput, 2);

        expect(output.result).toContain('Only the first 2 of those 3 rows');
        expect(output.result).toContain('dim1,met1\none,1\ntwo,2\n');
        expect(output.result).not.toContain('three');
        expect(output.structuredContent).toMatchObject({
            rows: [
                ['one', 1],
                ['two', 2],
            ],
            rowCount: 3,
        });
    });

    it('reports no results with an empty structured result', async () => {
        const runAsyncQuery: RunAsyncQueryFn = vi.fn().mockResolvedValue({
            queryUuid: '11111111-1111-4111-8111-111111111111',
            rows: [],
            cacheMetadata: { cacheHit: false },
            fields: queryFields,
        });

        const output = await executeTool(runAsyncQuery);

        expect(output).toEqual({
            result: NO_RESULTS_RETRY_PROMPT,
            metadata: { status: 'success', queryCacheHit: false },
            structuredContent: {
                columns: [],
                rows: [],
                rowCount: 0,
                review: null,
            },
        });
        expect(toolRunMetricQueryOutputSchema.safeParse(output).success).toBe(
            true,
        );
    });

    it('mirrors the error text in structured content when the query fails', async () => {
        const runAsyncQuery: RunAsyncQueryFn = vi
            .fn()
            .mockRejectedValue(new Error('warehouse exploded'));

        const output = await executeTool(runAsyncQuery);

        expect(output.metadata).toMatchObject({ status: 'error' });
        expect(output.result).toContain('Error running metric query.');
        expect(output.result).toContain('warehouse exploded');
        expect(output.structuredContent).toEqual({
            error: output.result,
        });
        expect(toolRunMetricQueryOutputSchema.safeParse(output).success).toBe(
            true,
        );
        expect(Sentry.captureException).toHaveBeenCalled();
    });

    it('mirrors validation failures without running the query', async () => {
        const runAsyncQuery = vi.fn<RunAsyncQueryFn>();

        const output = await executeTool(runAsyncQuery, {
            ...toolInput,
            vizConfig: { ...toolInput.vizConfig, metrics: ['a_unknown'] },
        });

        expect(runAsyncQuery).not.toHaveBeenCalled();
        expect(output.metadata).toMatchObject({ status: 'error' });
        expect(output.structuredContent).toEqual({
            error: output.result,
        });
        expect(toolRunMetricQueryOutputSchema.safeParse(output).success).toBe(
            true,
        );
    });
});

describe('date-only filters on timestamp fields', () => {
    const tableA = validExplore.tables.a;
    const timestampExplore = {
        ...validExplore,
        tables: {
            ...validExplore.tables,
            a: {
                ...tableA,
                dimensions: {
                    ...tableA.dimensions,
                    created_at: {
                        ...tableA.dimensions.dim1,
                        type: DimensionType.TIMESTAMP,
                        name: 'created_at',
                        label: 'Created at',
                    },
                },
            },
        },
    };

    const runWithRange = async (filterTimezone: string | null) => {
        const runAsyncQuery = vi.fn<RunAsyncQueryFn>().mockResolvedValue({
            queryUuid: 'query',
            rows: [{ a_dim1: 'one', a_met1: 1 }],
            fields: queryFields,
            cacheMetadata: { cacheHit: false },
            usedParametersValues: {},
            executionStats: null,
        });
        const tool = getRunMetricQuery({
            runAsyncQuery,
            maxLimit: 500,
            maxContextRows: 100,
            agentContext: new AgentContext([timestampExplore]),
            getExplore: async () => timestampExplore,
            filterTimezone,
        });
        await tool.execute!(
            {
                ...toolInput,
                filters: {
                    type: 'and',
                    dimensions: [
                        {
                            fieldId: 'a_created_at',
                            fieldType: DimensionType.TIMESTAMP,
                            fieldFilterType: FilterType.DATE,
                            operator: FilterOperator.IN_BETWEEN,
                            values: ['2025-01-01', '2025-01-31'],
                        },
                    ],
                    metrics: null,
                    tableCalculations: null,
                },
            },
            { messages: [], toolCallId: 'tool-call-1', context: {} },
        );
        const [query] = runAsyncQuery.mock.calls[0];
        return getTotalFilterRules(query.filters).map((rule) => rule.values);
    };

    it('reads the range as calendar days in the project time zone', async () => {
        expect(await runWithRange('Asia/Tokyo')).toEqual([
            ['2024-12-31T15:00:00.000Z', '2025-01-31T14:59:59.999Z'],
        ]);
    });

    it('reads the range in UTC without a time zone', async () => {
        expect(await runWithRange(null)).toEqual([
            ['2025-01-01T00:00:00.000Z', '2025-01-31T23:59:59.999Z'],
        ]);
    });
});
