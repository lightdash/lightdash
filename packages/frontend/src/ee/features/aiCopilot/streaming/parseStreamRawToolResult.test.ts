import { AiAccessRefusalReason } from '@lightdash/common';
import {
    parseStreamRawToolCall,
    parseStreamRawToolResult,
} from './parseStreamRawToolResult';

const expressionToolArgs = {
    title: 'Orders by status',
    description: 'Order count by status',
    queryConfig: {
        exploreName: 'orders',
        dimensions: ['orders_status'],
        metrics: ['orders_count'],
        sorts: [],
        limit: 500,
        parameters: null,
        customMetrics: null,
        tableCalculations: null,
        filters: {
            dimensions: 'orders_status equals=complete',
            metrics: null,
            tableCalculations: null,
        },
    },
    chartConfig: null,
};

describe('parseStreamRawToolCall', () => {
    it('keeps filter-expression visualization cards in the stream', () => {
        expect(
            parseStreamRawToolCall({
                toolName: 'generateVisualization',
                toolArgs: expressionToolArgs,
            }),
        ).toMatchObject({
            toolName: 'generateVisualization',
            toolArgs: {
                queryConfig: {
                    filters: {
                        dimensions: 'orders_status equals=complete',
                    },
                },
            },
        });
    });

    it.each([
        ['filter expressions', expressionToolArgs],
        [
            'structured filters',
            {
                ...expressionToolArgs,
                queryConfig: {
                    ...expressionToolArgs.queryConfig,
                    filters: {
                        type: 'and',
                        dimensions: null,
                        metrics: null,
                        tableCalculations: null,
                    },
                },
            },
        ],
    ])('keeps a data answer with %s in the stream', (_, toolArgs) => {
        expect(
            parseStreamRawToolCall({ toolName: 'runQuery', toolArgs }),
        ).toMatchObject({
            toolName: 'runQuery',
            toolArgs: { title: expressionToolArgs.title },
        });
    });

    it('keeps filter-expression dashboards in the stream', () => {
        expect(
            parseStreamRawToolCall({
                toolName: 'generateDashboard',
                toolArgs: {
                    title: 'Orders',
                    description: 'Orders overview',
                    visualizations: [expressionToolArgs, expressionToolArgs],
                },
            }),
        ).toMatchObject({
            toolName: 'generateDashboard',
            toolArgs: { title: 'Orders' },
        });
    });

    it.each([
        ['a filter expression', 'orders_status equals=complete'],
        [
            'structured filters',
            {
                type: 'and',
                dimensions: null,
                metrics: null,
                tableCalculations: null,
            },
        ],
    ])('keeps a field value search with %s in the stream', (_, filters) => {
        expect(
            parseStreamRawToolCall({
                toolName: 'searchFieldValues',
                toolArgs: {
                    table: 'orders',
                    fieldId: 'orders_status',
                    query: 'comp',
                    filters,
                },
            }),
        ).toMatchObject({
            toolName: 'searchFieldValues',
            toolArgs: { fieldId: 'orders_status', filters },
        });
    });

    it('keeps merge-disabled expression cards with legacy table calculations', () => {
        expect(
            parseStreamRawToolCall({
                toolName: 'generateVisualization',
                toolArgs: {
                    ...expressionToolArgs,
                    queryConfig: {
                        ...expressionToolArgs.queryConfig,
                        tableCalculations: [
                            {
                                type: 'running_total',
                                name: 'running_orders',
                                displayName: 'Running orders',
                                fieldId: 'orders_count',
                            },
                        ],
                    },
                },
            }),
        ).toMatchObject({
            toolName: 'generateVisualization',
            toolArgs: {
                queryConfig: {
                    tableCalculations: [
                        {
                            type: 'running_total',
                            name: 'running_orders',
                        },
                    ],
                },
            },
        });
    });
});

const pythonComposerArgs = {
    title: 'Simulated revenue',
    description: null,
    terminalNodeId: null,
    queries: [
        {
            sourceType: 'sql',
            nodeId: 'orders',
            title: 'Orders',
            description: null,
            sql: 'select amount from orders',
            limit: 500,
        },
        {
            sourceType: 'python',
            nodeId: 'sim',
            title: 'Simulation',
            description: null,
            code: 'def run(inputs, params):\n    return inputs["orders"]',
            references: ['orders'],
            limit: 20000,
        },
    ],
};

describe.each(['query', 'runComposerQueries'] as const)(
    '%s with python nodes',
    (toolName) => {
        it('keeps a complete python pipeline call', () => {
            expect(
                parseStreamRawToolCall({
                    toolName,
                    toolArgs: pythonComposerArgs,
                }),
            ).toMatchObject({
                toolName,
                toolArgs: {
                    queries: [
                        { sourceType: 'sql' },
                        { sourceType: 'python', code: expect.any(String) },
                    ],
                },
            });
        });

        it('keeps a call whose semanticLayer node carries legacy free-form filters', () => {
            const legacyNode = {
                sourceType: 'semanticLayer',
                nodeId: 'orders',
                title: 'Orders',
                description: null,
                exploreName: 'orders',
                dimensions: ['orders_status'],
                metrics: ['orders_count'],
                filters: {
                    dimensions: {
                        id: 'g1',
                        and: [
                            {
                                id: 'r1',
                                target: { fieldId: 'orders_status' },
                                operator: 'equals',
                                values: ['completed'],
                            },
                        ],
                    },
                },
                sorts: null,
                limit: 500,
            };
            expect(
                parseStreamRawToolCall({
                    toolName,
                    toolArgs: {
                        title: null,
                        description: null,
                        terminalNodeId: null,
                        queries: [legacyNode],
                    },
                }),
            ).toMatchObject({
                toolName,
                toolArgs: { queries: [{ nodeId: 'orders', filters: null }] },
            });
        });

        it('keeps the failed result of a python pipeline', () => {
            const error = 'Composer query failed on node(s): "sim"';
            expect(
                parseStreamRawToolResult({
                    toolName,
                    toolArgs: pythonComposerArgs,
                    toolOutput: {
                        result: error,
                        metadata: { status: 'error' },
                        structuredContent: { error },
                    },
                }),
            ).toMatchObject({
                toolName,
                toolResult: { metadata: { status: 'error' } },
            });
        });
    },
);

describe('parseStreamRawToolResult', () => {
    it('keeps a Document edit so the open Document can refresh', () => {
        const parsed = parseStreamRawToolResult({
            toolName: 'editContent',
            toolArgs: {
                type: 'document',
                slug: 'q3-review',
                documentEdit: { type: 'metadata', name: 'Q3 review' },
            },
            toolOutput: {
                result: '<document href="/projects/p1/documents/doc-1" />',
                metadata: {
                    status: 'success',
                    slug: 'q3-review',
                    name: 'Q3 review',
                    uuid: 'doc-1',
                    href: '/projects/p1/documents/doc-1',
                    versionUuids: { before: null, after: 'v2' },
                    warnings: [],
                },
                structuredContent: {
                    type: 'document',
                    href: '/projects/p1/documents/doc-1',
                    uuid: 'doc-1',
                    versionUuid: 'v2',
                    content: {},
                    warnings: [],
                },
            },
            isPreliminary: false,
        });

        expect(parsed).toMatchObject({
            toolName: 'editContent',
            toolArgs: { type: 'document' },
            toolResult: { metadata: { status: 'success', uuid: 'doc-1' } },
        });
    });
});

describe('AI access tool refusals', () => {
    it('preserves the refusal through output schema parsing', () => {
        const refusal = {
            code: 'ai_access_refused',
            reason: AiAccessRefusalReason.WAREHOUSE_NOT_SUPPORTED,
            message: 'Not supported',
            action: null,
            settingsUrl: null,
            connectUrl: null,
        };
        expect(
            parseStreamRawToolResult({
                toolName: 'generateVisualization',
                toolArgs: expressionToolArgs,
                toolOutput: {
                    result: 'Not supported',
                    metadata: { status: 'error' },
                    structuredContent: { error: 'Not supported', refusal },
                },
            }),
        ).toMatchObject({ toolResult: { structuredContent: { refusal } } });
    });
});

describe('retired repository tool streams', () => {
    it('renders an old pod result without an active tool definition', () => {
        const toolOutput = {
            result: 'Opened a pull request',
            metadata: {
                status: 'success',
                prUrl: 'https://github.com/acme/repo/pull/1',
            },
            structuredContent: {
                repository: 'acme/repo',
                pullRequestAction: 'opened',
                agentSummary: 'Updated the repository',
            },
        };
        expect(
            parseStreamRawToolResult({
                toolName: 'editRepo',
                toolArgs: { repoTarget: 'acme/repo' },
                toolOutput,
            }),
        ).toMatchObject({ toolName: 'editRepo', toolResult: toolOutput });
    });
});

it('preserves personal Snowflake recovery in a streamed visualization result', () => {
    expect(
        parseStreamRawToolResult({
            toolName: 'generateVisualization',
            toolArgs: expressionToolArgs,
            toolOutput: {
                result: 'Your Snowflake sign-in has expired.',
                metadata: {
                    status: 'error',
                    requiresSnowflakeReauthentication: true,
                },
                structuredContent: {
                    error: 'Your Snowflake sign-in has expired.',
                },
            },
        }),
    ).toMatchObject({
        toolResult: { metadata: { requiresSnowflakeReauthentication: true } },
    });
});
