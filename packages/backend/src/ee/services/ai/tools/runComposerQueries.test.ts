import {
    COMPOSER_QUERY_MAX_UNREAD_NODES,
    DimensionType,
    FilterOperator,
    getComposerNodeConflictMessage,
    isSameComposerNodeDefinition,
    MetricType,
    ParameterError,
    QueryHistoryStatus,
    QuerySourceType,
    TimeFrames,
    toolComposerQueriesOutputSchema,
    toolComposerQueryNodeToSourceQuery,
    type AiWebAppPrompt,
    type ComposerNodeColumn,
    type Explore,
    type ParameterDefinitions,
    type ResultColumns,
    type SlackPrompt,
    type SourceQuery,
    type SubmittedSourceQuery,
    type ThreadComposerQueryNode,
    type ToolComposerCustomMetric,
    type ToolComposerQueriesArgs,
    type ToolComposerQueriesOutput,
    type ToolComposerSemanticLayerNode,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import type { ZodType } from 'zod';
import { EMPTY_QUERY_GUIDANCE } from '../decisions/queryReview';
import type { QueryReviewer } from '../decisions/queryReview';
import type {
    ComposerNodeStatus,
    SearchFieldValuesFn,
} from '../types/aiAgentDependencies';
import { AgentContext } from '../utils/AgentContext';
import { getSlackTablePreviews } from '../utils/slackTablePreviews';
import { mockOrdersExplore } from '../utils/validationExplore.mock';
import { resolveResultNodes, splitPreviewRows } from './composerQueryPipeline';
import { resolveComposerQueryNode } from './composerSemanticLayerNode';
import {
    getRunComposerQueries,
    type FilterValueHintDependencies,
} from './runComposerQueries';

vi.mock('@sentry/node', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@sentry/node')>()),
    captureException: vi.fn(),
}));

type ComposerTool = ReturnType<typeof getRunComposerQueries>;
type ComposerOutput = ToolComposerQueriesOutput;

const makePrompt = (): AiWebAppPrompt => ({
    organizationUuid: 'org-uuid',
    projectUuid: 'project-uuid',
    agentUuid: 'agent-uuid',
    promptUuid: 'prompt-uuid',
    threadUuid: 'thread-uuid',
    threadCreatedFrom: 'web_app',
    threadEmbedSpaceUuid: null,
    threadEmbedOwnerIdentifier: null,
    externalUserId: null,
    createdByUserUuid: 'user-uuid',
    userUuid: 'user-uuid',
    prompt: 'Join revenue with signups',
    createdAt: new Date('2026-05-19T00:00:00Z'),
    response: null,
    errorMessage: null,
    humanScore: null,
    modelConfig: null,
    battleProfile: null,
});

const makeSlackPrompt = (): SlackPrompt => ({
    ...makePrompt(),
    response_slack_ts: 'response-ts',
    slackUserId: 'slack-user',
    slackChannelId: 'slack-channel',
    promptSlackTs: 'prompt-ts',
    slackThreadTs: 'thread-ts',
});

// In-memory thread composer query nodes, with the model's register semantics.
const makeNodeRegistry = (initial: ThreadComposerQueryNode[] = []) => {
    const byThread = new Map<string, ThreadComposerQueryNode[]>([
        ['thread-uuid', [...initial]],
    ]);
    const columnsByNode = new Map<string, ComposerNodeColumn[]>();
    const list = (threadUuid: string) => byThread.get(threadUuid) ?? [];
    return {
        nodes: list,
        nodeColumns: (nodeId: string) => columnsByNode.get(nodeId) ?? null,
        listThreadComposerQueryNodes: async (threadUuid: string) =>
            list(threadUuid),
        registerThreadComposerQueryNodes: async ({
            threadUuid,
            nodes,
            nodeColumns,
        }: {
            threadUuid: string;
            nodes: ThreadComposerQueryNode[];
            nodeColumns: Record<string, ComposerNodeColumn[]>;
        }) => {
            const registered = list(threadUuid);
            nodes.forEach((node) => {
                const existing = registered.find(
                    (r) => r.nodeId === node.nodeId,
                );
                if (existing && !isSameComposerNodeDefinition(existing, node)) {
                    throw new ParameterError(
                        getComposerNodeConflictMessage(existing),
                    );
                }
            });
            Object.entries(nodeColumns).forEach(([nodeId, columns]) =>
                columnsByNode.set(nodeId, columns),
            );
            byThread.set(threadUuid, [
                ...registered,
                ...nodes.filter(
                    (node) => !registered.some((r) => r.nodeId === node.nodeId),
                ),
            ]);
        },
    };
};

type ComposerNode = ToolComposerQueriesArgs['queries'][number];

// Test nodes carry no filters, so no explore is needed to resolve them.
const asSubmitted = (nodes: ComposerNode[]): SubmittedSourceQuery[] =>
    nodes.map((node) =>
        toolComposerQueryNodeToSourceQuery(
            resolveComposerQueryNode(node, {
                getExplore: () => {
                    throw new Error('unexpected explore lookup');
                },
                filterTimezone: null,
            }),
        ),
    );

const semanticNode: ComposerNode = {
    sourceType: QuerySourceType.SEMANTIC_LAYER,
    nodeId: 'revenue',
    title: 'Revenue by month',
    description: 'Totals payment revenue for each month.',
    exploreName: 'payments',
    dimensions: ['payments_month'],
    metrics: ['payments_total_revenue'],
    filters: null,
    sorts: null,
    parameters: null,
    limit: 500,
};

const sqlNode: ComposerNode = {
    sourceType: QuerySourceType.SQL,
    nodeId: 'signups',
    title: 'Signups by month',
    description: 'Counts new user signups for each month.',
    sql: 'SELECT month, count(*) AS signups FROM raw.users GROUP BY 1',
    limit: 500,
};

const duckdbNode: ComposerNode = {
    sourceType: QuerySourceType.DUCKDB,
    nodeId: 'joined',
    title: 'Revenue vs signups',
    description: 'Joins monthly revenue with monthly signups.',
    sql: 'SELECT * FROM revenue JOIN signups USING (month)',
    references: ['revenue', 'signups'],
    limit: 500,
};

const externalNode: ComposerNode = {
    sourceType: QuerySourceType.EXTERNAL,
    nodeId: 'targets',
    title: 'Targets by region',
    description: 'Lists the revenue target set for each region.',
    sql: 'SELECT region, target FROM targets',
    tables: {
        targets: '2b7cd26e-1b5a-4aaf-9955-e25c381c501f',
    },
    limit: 500,
};

const pythonNode: ComposerNode = {
    sourceType: QuerySourceType.PYTHON,
    nodeId: 'forecast',
    title: 'Revenue forecast',
    description: 'Projects future revenue from the monthly history.',
    code: 'def run(inputs, params):\n    return inputs["revenue"]',
    references: ['revenue'],
    limit: 500,
};

const apiNode: ComposerNode = {
    sourceType: QuerySourceType.API,
    nodeId: 'weekly_active_users',
    title: 'Weekly active users',
    description: 'Counts distinct people per week in PostHog.',
    connectionUuid: '22222222-2222-4222-8222-222222222222',
    payload: {
        kind: 'query',
        query: 'SELECT toStartOfWeek(timestamp) AS week, count(DISTINCT person_id) AS wau FROM events GROUP BY week',
    },
    limit: 500,
};

const makeArgs = (
    overrides: Partial<ToolComposerQueriesArgs> = {},
): ToolComposerQueriesArgs => ({
    title: 'Revenue vs signups',
    description: null,
    queries: [semanticNode, sqlNode, duckdbNode],
    terminalNodeId: null,
    ...overrides,
});

const executeTool = (
    tool: ComposerTool,
    args: ToolComposerQueriesArgs,
    toolCallId: string = 'tool-call-1',
) =>
    tool.execute!(args, {
        messages: [],
        toolCallId,
        context: {},
    }) as Promise<ComposerOutput>;

const successMetadata = (output: ComposerOutput) => {
    if (output.metadata.status !== 'success') {
        throw new Error(`Expected success, got ${output.metadata.status}`);
    }
    return output.metadata;
};

const readyNode = (
    nodeId: string,
    rowCount: number,
    columns: ResultColumns | null = null,
) => ({
    nodeId,
    state: QueryHistoryStatus.READY,
    error: null,
    rowCount,
    columns,
    sample: null,
});

const unsettledNode = (
    nodeId: string,
    state: QueryHistoryStatus,
    error: string | null = null,
) => ({ nodeId, state, error, rowCount: null, columns: null, sample: null });

const revenueColumns: ResultColumns = {
    payments_month: { reference: 'payments_month', type: DimensionType.DATE },
    payments_total_revenue: {
        reference: 'payments_total_revenue',
        type: DimensionType.NUMBER,
    },
};

const signupsColumns: ResultColumns = {
    month: { reference: 'month', type: DimensionType.STRING },
    signups: { reference: 'signups', type: DimensionType.NUMBER },
};

// What a node sample read returns, by node id.
const nodeSamples: Record<string, Record<string, unknown>[]> = {
    revenue: [
        { payments_month: '2026-01-01', payments_total_revenue: 100 },
        { payments_month: '2026-02-01', payments_total_revenue: 120 },
    ],
    signups: [{ month: '2026-01', signups: 12 }],
};

// The run reads a sample only for the node ids it is asked to sample.
const withRequestedSamples = (
    nodeStatuses: ComposerNodeStatus[],
    sampleNodeIds: string[],
) =>
    nodeStatuses.map((status) => ({
        ...status,
        sample:
            sampleNodeIds.includes(status.nodeId) && status.rowCount !== null
                ? (nodeSamples[status.nodeId] ?? null)
                : null,
    }));

const defaultRunResult = {
    status: 'success' as const,
    submissions: [
        {
            nodeId: 'revenue',
            sourceType: QuerySourceType.SEMANTIC_LAYER,
            queryUuid: 'query-1',
        },
        {
            nodeId: 'signups',
            sourceType: QuerySourceType.SQL,
            queryUuid: 'query-2',
        },
        {
            nodeId: 'joined',
            sourceType: QuerySourceType.DUCKDB,
            queryUuid: 'query-3',
        },
    ],
    terminal: {
        queryUuid: 'query-3',
        columns: {
            month: { reference: 'month', type: DimensionType.STRING },
            signups: { reference: 'signups', type: DimensionType.NUMBER },
        },
        rows: [{ month: '2026-01', signups: 12 }],
        rowCount: 1,
    },
    nodeStatuses: [
        readyNode('revenue', 12, revenueColumns),
        readyNode('signups', 12, signupsColumns),
        readyNode('joined', 1),
    ],
};

const makeTool = ({
    reviewQuery,
    autoApproveSql = false,
    autoApproveSqlUserUuid = null,
    canRunSql = true,
    enablePythonNodes = false,
    enableDataAccess = true,
    waitForSqlApproval = vi.fn().mockResolvedValue('approved'),
    prompt = makePrompt(),
    agentContext = new AgentContext([mockOrdersExplore]),
    useSlackStreamCard = false,
    registry = makeNodeRegistry(),
    filterValueHints = null,
    projectParameterDefinitions = {},
}: {
    reviewQuery?: QueryReviewer;
    autoApproveSql?: boolean;
    autoApproveSqlUserUuid?: string | null;
    canRunSql?: boolean;
    enablePythonNodes?: boolean;
    enableDataAccess?: boolean;
    waitForSqlApproval?: import('vitest').Mock;
    prompt?: AiWebAppPrompt | SlackPrompt;
    agentContext?: AgentContext;
    useSlackStreamCard?: boolean;
    registry?: ReturnType<typeof makeNodeRegistry>;
    filterValueHints?: FilterValueHintDependencies | null;
    projectParameterDefinitions?: ParameterDefinitions;
} = {}) => {
    const dependencies = {
        agentContext,
        reviewQuery,
        filterValueHints,
        updateProgress: vi.fn().mockResolvedValue(undefined),
        // Every node the fake runs is ready.
        runComposerQueries: vi
            .fn()
            .mockImplementation(
                async ({
                    queries,
                    sampleNodeIds,
                }: {
                    queries: SourceQuery[];
                    sampleNodeIds: string[];
                }) => ({
                    ...defaultRunResult,
                    nodeStatuses: withRequestedSamples(
                        queries.map(
                            ({ nodeId = '' }) =>
                                defaultRunResult.nodeStatuses.find(
                                    (status) => status.nodeId === nodeId,
                                ) ?? readyNode(nodeId, 1),
                        ),
                        sampleNodeIds,
                    ),
                }),
            ),
        getPrompt: vi.fn().mockResolvedValue(prompt),
        updateSlackMessage: vi.fn().mockResolvedValue(undefined),
        siteUrl: 'https://lightdash.example',
        waitForSqlApproval,
        recordSqlApproval: vi.fn().mockResolvedValue(true),
        isThreadSqlAutoApproved: vi.fn().mockResolvedValue(false),
        listSqlApprovalDecisions: vi.fn().mockResolvedValue([]),
        trackSqlApprovalTimeout: vi.fn(),
        storeToolResults: vi.fn().mockResolvedValue(undefined),
        listThreadComposerQueryNodes: registry.listThreadComposerQueryNodes,
        registerThreadComposerQueryNodes:
            registry.registerThreadComposerQueryNodes,
        maxQueryLimit: 5000,
        enableDataAccess,
        canRunSql,
        enablePythonNodes,
        autoApproveSql,
        autoApproveSqlUserUuid,
        useSlackStreamCard,
        projectParameterDefinitions,
        queryTimezone: 'UTC',
        filterTimezone: null,
    };

    return {
        tool: getRunComposerQueries(dependencies),
        dependencies,
        registry,
    };
};

describe('getRunComposerQueries', () => {
    it('in Slack, asks for visualize as on the web, without a Slack marker', async () => {
        const { tool } = makeTool({
            autoApproveSql: true,
            prompt: makeSlackPrompt(),
        });

        const output = await executeTool(tool, makeArgs());

        expect(output.result).toContain(
            'Not visualized yet. To present it to the user, call visualize with nodeId "joined".',
        );
        expect(output.result).not.toContain('<slack-table');
    });

    it('runs the pipeline and returns the terminal without presenting it', async () => {
        const { tool, dependencies } = makeTool({
            autoApproveSql: true,
        });

        const output = await executeTool(tool, makeArgs());

        expect(dependencies.runComposerQueries).toHaveBeenCalledWith({
            queries: [
                expect.objectContaining({ nodeId: 'revenue' }),
                expect.objectContaining({ nodeId: 'signups' }),
                expect.objectContaining({ nodeId: 'joined' }),
            ],
            terminalNodeId: 'joined',
            otherUnreadNodeIds: [],
            sampleNodeIds: expect.any(Array),
            onNodeStatus: expect.any(Function),
        });
        expect(successMetadata(output)).toEqual({
            status: 'success',
            queryUuid: 'query-3',
            terminalNodeId: 'joined',
            title: 'Revenue vs signups',
            description: null,
        });
        expect(output.result).toContain(
            'Not visualized yet. To present it to the user, call visualize with nodeId "joined".',
        );
        expect(output.result).toContain(
            [
                'Composer query complete. Terminal node "joined" returned 1 rows.',
                'Nodes in this pipeline:',
                '- revenue: "Revenue by month" (semanticLayer): 12 rows, limit 500.',
                '  Columns: payments_month (date), payments_total_revenue (number)',
                '  Sample, 2 of 12 rows:',
                '  payments_month,payments_total_revenue',
                '  2026-01-01,100',
                '  2026-02-01,120',
                '- signups: "Signups by month" (sql): 12 rows, limit 500.',
                '  Columns: month (string), signups (number)',
                '  Sample, 1 of 12 rows:',
                '  month,signups',
                '  2026-01,12',
                '- joined: "Revenue vs signups" (duckdb): 1 rows, limit 500.',
                'Terminal columns: month (string), signups (number).',
            ].join('\n'),
        );
        expect(output.result).toContain('```csv');
        expect(output.result).not.toContain('query-');
        expect(toolComposerQueriesOutputSchema.safeParse(output).success).toBe(
            true,
        );
        expect(output.structuredContent).toEqual({
            terminalNodeId: 'joined',
            rowCount: 1,
            nodes: [
                {
                    nodeId: 'revenue',
                    title: 'Revenue by month',
                    sourceType: QuerySourceType.SEMANTIC_LAYER,
                    rowCount: 12,
                    limit: 500,
                    columns: [
                        { reference: 'payments_month', type: 'date' },
                        { reference: 'payments_total_revenue', type: 'number' },
                    ],
                    sample: nodeSamples.revenue,
                },
                {
                    nodeId: 'signups',
                    title: 'Signups by month',
                    sourceType: QuerySourceType.SQL,
                    rowCount: 12,
                    limit: 500,
                    columns: [
                        { reference: 'month', type: 'string' },
                        { reference: 'signups', type: 'number' },
                    ],
                    sample: nodeSamples.signups,
                },
                {
                    nodeId: 'joined',
                    title: 'Revenue vs signups',
                    sourceType: QuerySourceType.DUCKDB,
                    rowCount: 1,
                    limit: 500,
                    columns: null,
                    sample: null,
                },
            ],
            columns: [
                { reference: 'month', type: 'string' },
                { reference: 'signups', type: 'number' },
            ],
            parameters: [],
            review: null,
            preview: {
                rows: [{ month: '2026-01', signups: 12 }],
                truncated: false,
            },
        });
    });

    it('flags a node that reached its limit and warns on the nodes that read it', async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });
        dependencies.runComposerQueries.mockResolvedValueOnce({
            ...defaultRunResult,
            nodeStatuses: [
                readyNode('revenue', 500),
                readyNode('signups', 12),
                readyNode('joined', 1),
            ],
        });

        const output = await executeTool(tool, makeArgs());

        expect(output.result).toContain(
            [
                '- revenue: "Revenue by month" (semanticLayer): 500 rows, limit 500. Reached its limit of 500, so more rows may exist (max 5000).',
                '- signups: "Signups by month" (sql): 12 rows, limit 500.',
                '- joined: "Revenue vs signups" (duckdb): 1 rows, limit 500.',
                'Warning: "joined" reads "revenue", which reached its limit, so "joined" may be computed on incomplete rows.',
            ].join('\n'),
        );
    });

    it('drops the max from the capped marker once the limit is the max', async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });
        dependencies.runComposerQueries.mockResolvedValueOnce({
            ...defaultRunResult,
            nodeStatuses: [
                readyNode('revenue', 5000),
                readyNode('signups', 12),
                readyNode('joined', 1),
            ],
        });

        const output = await executeTool(
            tool,
            makeArgs({
                queries: [
                    { ...semanticNode, limit: 5000 },
                    sqlNode,
                    duckdbNode,
                ],
            }),
        );

        expect(output.result).toContain(
            '- revenue: "Revenue by month" (semanticLayer): 5000 rows, limit 5000. Reached its limit of 5000, so more rows may exist.',
        );
    });

    it('defaults the terminal node to the unread node', async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });

        await executeTool(
            tool,
            makeArgs({
                queries: [
                    semanticNode,
                    { ...duckdbNode, references: ['revenue'] },
                ],
            }),
        );

        expect(dependencies.runComposerQueries).toHaveBeenCalledWith(
            expect.objectContaining({ terminalNodeId: 'joined' }),
        );
    });

    it.each([
        [null, 'signups', ['revenue']],
        ['revenue', 'revenue', ['signups']],
    ])(
        'returns every unread node with terminalNodeId %s',
        async (terminalNodeId, terminal, otherUnreadNodeIds) => {
            const { tool, dependencies } = makeTool({ autoApproveSql: true });

            const output = await executeTool(
                tool,
                makeArgs({ queries: [semanticNode, sqlNode], terminalNodeId }),
            );

            expect(dependencies.runComposerQueries).toHaveBeenCalledWith(
                expect.objectContaining({
                    terminalNodeId: terminal,
                    otherUnreadNodeIds,
                }),
            );
            expect(output.result).toContain(
                `Unread nodes ${otherUnreadNodeIds[0]} returned rows too, listed with their nodes.`,
            );
        },
    );

    it('shares the preview between the terminal and the other unread nodes', async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });
        const breakdown = Array.from({ length: 60 }, (_, index) => ({
            month: `m${index}`,
            signups: index,
        }));
        dependencies.runComposerQueries.mockResolvedValueOnce({
            ...defaultRunResult,
            terminal: {
                ...defaultRunResult.terminal,
                queryUuid: 'query-2',
                rows: breakdown.slice(0, 50),
                rowCount: 60,
            },
            nodeStatuses: [
                {
                    ...readyNode('revenue', 1, revenueColumns),
                    sample: [
                        {
                            payments_month: '2026-01-01',
                            payments_total_revenue: 220,
                        },
                    ],
                },
                readyNode('signups', 60, signupsColumns),
            ],
        });

        const output = await executeTool(
            tool,
            makeArgs({ queries: [semanticNode, sqlNode] }),
        );

        expect(output.result).toContain(
            '  Sample, 1 of 1 rows:\n  payments_month,payments_total_revenue\n  2026-01-01,220',
        );
        expect(output.result).toContain('(Showing first 49 of 60 rows.)');
        expect(output.structuredContent).toMatchObject({
            preview: { truncated: true },
        });
    });

    it(`rejects more than ${COMPOSER_QUERY_MAX_UNREAD_NODES} unread nodes before anything runs`, async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });
        const queries = Array.from(
            { length: COMPOSER_QUERY_MAX_UNREAD_NODES + 1 },
            (_, index) => ({ ...semanticNode, nodeId: `n${index}` }),
        );

        const output = await executeTool(tool, makeArgs({ queries }));

        expect(output.metadata?.status).toBe('error');
        expect(output.result).toContain(
            `A call returns the rows of at most ${COMPOSER_QUERY_MAX_UNREAD_NODES} nodes, and no node reads n0, n1, n2, n3, n4, n5.`,
        );
        expect(dependencies.runComposerQueries).not.toHaveBeenCalled();
    });

    it('treats an unknown terminal node as an agent input error', () => {
        expect(() =>
            resolveResultNodes(
                asSubmitted([semanticNode]),
                'missing',
                asSubmitted([semanticNode]),
            ),
        ).toThrow(ParameterError);
    });

    it.each([
        [[240], [50]],
        [
            [1, 240],
            [1, 49],
        ],
        [
            [3, 100, 100],
            [3, 23, 24],
        ],
        [
            [100, 100, 100, 100, 100],
            [10, 10, 10, 10, 10],
        ],
    ])('splits the preview rows %j as %j', (rowCounts, budgets) => {
        expect(splitPreviewRows(rowCounts)).toEqual(budgets);
    });

    it('rejects sql nodes when SQL execution is disabled without asking for approval', async () => {
        const { tool, dependencies } = makeTool({ canRunSql: false });

        const output = await executeTool(tool, makeArgs());

        expect(output.metadata?.status).toBe('error');
        expect(output.result).toContain('sql');
        expect(dependencies.waitForSqlApproval).not.toHaveBeenCalled();
        expect(dependencies.runComposerQueries).not.toHaveBeenCalled();
    });

    it('waits for approval when the pipeline contains sql nodes', async () => {
        const { tool, dependencies } = makeTool();

        const output = await executeTool(tool, makeArgs());

        expect(dependencies.waitForSqlApproval).toHaveBeenCalledWith(
            'tool-call-1',
        );
        expect(dependencies.updateProgress).toHaveBeenCalledWith(
            'Awaiting approval to run SQL...',
        );
        expect(output.metadata?.status).toBe('success');
    });

    it('skips approval for pipelines without sql nodes', async () => {
        const { tool, dependencies } = makeTool();

        const output = await executeTool(
            tool,
            makeArgs({
                queries: [
                    semanticNode,
                    { ...duckdbNode, references: ['revenue'] },
                ],
            }),
        );

        expect(dependencies.waitForSqlApproval).not.toHaveBeenCalled();
        expect(dependencies.recordSqlApproval).not.toHaveBeenCalled();
        expect(output.metadata?.status).toBe('success');
    });

    it('passes attached external tables through without SQL approval', async () => {
        const { tool, dependencies } = makeTool();

        const output = await executeTool(
            tool,
            makeArgs({ queries: [externalNode] }),
        );

        expect(dependencies.runComposerQueries).toHaveBeenCalledWith({
            queries: [
                {
                    ...externalNode,
                    tables: {
                        targets: '2b7cd26e-1b5a-4aaf-9955-e25c381c501f',
                    },
                },
            ],
            terminalNodeId: 'targets',
            otherUnreadNodeIds: [],
            sampleNodeIds: expect.any(Array),
            onNodeStatus: expect.any(Function),
        });
        expect(dependencies.waitForSqlApproval).not.toHaveBeenCalled();
        expect(output.metadata?.status).toBe('success');
    });

    it('composes semantic layer results with an attached external table', async () => {
        const { tool, dependencies } = makeTool();
        const composedNode: ComposerNode = {
            ...duckdbNode,
            sql: 'SELECT revenue.*, targets.target FROM revenue JOIN targets USING (region)',
            references: ['revenue', 'targets'],
        };

        const output = await executeTool(
            tool,
            makeArgs({
                queries: [semanticNode, externalNode, composedNode],
            }),
        );

        expect(dependencies.runComposerQueries).toHaveBeenCalledWith({
            queries: [
                asSubmitted([semanticNode])[0],
                externalNode,
                composedNode,
            ],
            terminalNodeId: 'joined',
            otherUnreadNodeIds: [],
            sampleNodeIds: expect.any(Array),
            onNodeStatus: expect.any(Function),
        });
        expect(dependencies.waitForSqlApproval).not.toHaveBeenCalled();
        expect(output.metadata?.status).toBe('success');
    });

    it('auto-approves sql nodes when the agent auto-approves SQL', async () => {
        const { tool, dependencies } = makeTool({
            autoApproveSql: true,
            autoApproveSqlUserUuid: 'user-uuid',
        });

        await executeTool(tool, makeArgs());

        expect(dependencies.recordSqlApproval).toHaveBeenCalledWith({
            toolCallId: 'tool-call-1',
            toolName: 'query',
            decidedByUserUuid: 'user-uuid',
            source: 'auto_approve',
        });
        expect(dependencies.waitForSqlApproval).not.toHaveBeenCalled();
    });

    it('returns rejected without executing when the user rejects the SQL', async () => {
        const waitForSqlApproval = vi.fn().mockResolvedValue('rejected');
        const { tool, dependencies } = makeTool({ waitForSqlApproval });

        const output = await executeTool(tool, makeArgs());

        expect(output.metadata?.status).toBe('rejected');
        expect(dependencies.runComposerQueries).not.toHaveBeenCalled();
    });

    it('registers every node of a successful pipeline for later calls in the thread', async () => {
        const { tool, registry } = makeTool({ autoApproveSql: true });

        await executeTool(tool, makeArgs());

        expect(registry.nodes('thread-uuid').map((n) => n.nodeId)).toEqual([
            'revenue',
            'signups',
            'joined',
        ]);
    });

    it("stores every node's columns from its node status with its registration", async () => {
        const { tool, dependencies, registry } = makeTool({
            autoApproveSql: true,
        });
        dependencies.runComposerQueries.mockResolvedValueOnce({
            ...defaultRunResult,
            nodeStatuses: [
                readyNode('revenue', 12, revenueColumns),
                readyNode('signups', 12),
                readyNode('joined', 1, defaultRunResult.terminal.columns),
            ],
        });

        await executeTool(tool, makeArgs());

        expect(registry.nodeColumns('revenue')).toEqual([
            { reference: 'payments_month', type: DimensionType.DATE },
            { reference: 'payments_total_revenue', type: DimensionType.NUMBER },
        ]);
        expect(registry.nodeColumns('joined')).toEqual([
            { reference: 'month', type: 'string' },
            { reference: 'signups', type: 'number' },
        ]);
        expect(registry.nodeColumns('signups')).toBeNull();
    });

    it.each([
        ['rejected', 'rejected'],
        ['times out', 'timeout'],
    ] as const)(
        'registers nothing when the SQL approval is %s',
        async (_, outcome) => {
            const { tool, registry } = makeTool({
                waitForSqlApproval: vi.fn().mockResolvedValue(outcome),
            });

            const output = await executeTool(tool, makeArgs());

            expect(output.metadata?.status).toBe(outcome);
            expect(registry.nodes('thread-uuid')).toEqual([]);
        },
    );

    it('leaves a failed run to the report made where its query error was thrown', async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });
        const captureException = vi.mocked(Sentry.captureException);
        captureException.mockClear();
        dependencies.runComposerQueries.mockResolvedValueOnce({
            status: 'failure',
            error: 'Composer query failed.',
            cause: null,
            reportedAtSource: true,
            nodeStatuses: [],
        });
        await executeTool(tool, makeArgs(), 'tool-call-1');
        expect(captureException).not.toHaveBeenCalled();
    });

    it('reports a failed run with its in-process cause as a warning', async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });
        const captureException = vi.mocked(Sentry.captureException);
        captureException.mockClear();
        const cause = new Error('poll failed');
        dependencies.runComposerQueries.mockResolvedValueOnce({
            status: 'failure',
            error: 'poll failed',
            cause,
            reportedAtSource: false,
            nodeStatuses: [],
        });
        await executeTool(tool, makeArgs(), 'tool-call-2');
        expect(captureException).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ cause }),
            expect.objectContaining({ level: 'warning' }),
        );
    });

    it('keeps the successful nodes of a failed run, so the next call reads them and resubmits the failed node corrected', async () => {
        const { tool, dependencies, registry } = makeTool({
            autoApproveSql: true,
        });
        dependencies.runComposerQueries.mockResolvedValueOnce({
            status: 'failure',
            error: 'Composer query failed.',
            nodeStatuses: [
                readyNode('revenue', 12, revenueColumns),
                unsettledNode(
                    'signups',
                    QueryHistoryStatus.ERROR,
                    'relation "raw.users" does not exist',
                ),
                unsettledNode(
                    'joined',
                    QueryHistoryStatus.ERROR,
                    'referenced query failed',
                ),
            ],
        });

        const failed = await executeTool(tool, makeArgs(), 'tool-call-1');

        expect(failed.metadata?.status).toBe('error');
        expect(toolComposerQueriesOutputSchema.safeParse(failed).success).toBe(
            true,
        );
        expect(failed.result).toContain(
            [
                'Composer query failed.',
                'Nodes in this pipeline, failed nodes first. A later call can read any node with rows by node id:',
                '- signups: "Signups by month" (sql): failed: relation "raw.users" does not exist',
                '- revenue: "Revenue by month" (semanticLayer): 12 rows, limit 500.',
                '  Columns: payments_month (date), payments_total_revenue (number)',
                '- joined: "Revenue vs signups" (duckdb): not run: reads signups',
            ].join('\n'),
        );
        expect(registry.nodes('thread-uuid').map((n) => n.nodeId)).toEqual([
            'revenue',
        ]);
        expect(registry.nodeColumns('revenue')).toEqual([
            { reference: 'payments_month', type: DimensionType.DATE },
            { reference: 'payments_total_revenue', type: DimensionType.NUMBER },
        ]);

        const corrected = await executeTool(
            tool,
            makeArgs({
                queries: [
                    { ...sqlNode, sql: 'SELECT month, 1 AS signups FROM t' },
                    duckdbNode,
                ],
            }),
            'tool-call-2',
        );

        expect(corrected.metadata?.status).toBe('success');
        expect(
            registry
                .nodes('thread-uuid')
                .find((node) => node.nodeId === 'signups'),
        ).toEqual(
            expect.objectContaining({
                sql: 'SELECT month, 1 AS signups FROM t',
            }),
        );
    });

    it('does not register a node that has not finished when the terminal it reads is ready', async () => {
        const { tool, dependencies, registry } = makeTool({
            autoApproveSql: true,
        });
        dependencies.runComposerQueries.mockResolvedValueOnce({
            ...defaultRunResult,
            nodeStatuses: [
                readyNode('revenue', 12, revenueColumns),
                unsettledNode('joined', QueryHistoryStatus.EXECUTING),
            ],
        });

        const output = await executeTool(
            tool,
            makeArgs({
                queries: [
                    semanticNode,
                    { ...duckdbNode, references: ['revenue'] },
                ],
                terminalNodeId: 'revenue',
            }),
        );

        expect(output.metadata?.status).toBe('success');
        expect(registry.nodes('thread-uuid').map((n) => n.nodeId)).toEqual([
            'revenue',
        ]);
    });

    it('names nodes still running when the run timed out as not finished', async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });
        dependencies.runComposerQueries.mockResolvedValueOnce({
            status: 'failure',
            error: 'Composer query timed out after 5 minutes.',
            nodeStatuses: [
                readyNode('revenue', 12),
                unsettledNode('signups', QueryHistoryStatus.EXECUTING),
                unsettledNode('joined', QueryHistoryStatus.PENDING),
            ],
        });

        const output = await executeTool(tool, makeArgs());

        expect(output.result).toContain(
            [
                'Composer query timed out after 5 minutes.',
                'Nodes in this pipeline, failed nodes first. A later call can read any node with rows by node id:',
                '- revenue: "Revenue by month" (semanticLayer): 12 rows, limit 500.',
                '- signups: "Signups by month" (sql): not finished: executing',
                '- joined: "Revenue vs signups" (duckdb): not run: reads signups',
            ].join('\n'),
        );
    });

    it('does not open another approval wait after approval times out', async () => {
        const waitForSqlApproval = vi.fn().mockResolvedValue('timeout');
        const { tool, dependencies } = makeTool({ waitForSqlApproval });

        const firstOutput = await executeTool(tool, makeArgs(), 'tool-call-1');
        const secondOutput = await executeTool(tool, makeArgs(), 'tool-call-2');

        expect(firstOutput.metadata?.status).toBe('timeout');
        expect(secondOutput.metadata?.status).toBe('timeout');
        expect(dependencies.waitForSqlApproval).toHaveBeenCalledTimes(1);
        expect(dependencies.runComposerQueries).not.toHaveBeenCalled();
    });

    it('tracks a timed-out approval against the prompted web user', async () => {
        const waitForSqlApproval = vi.fn().mockResolvedValue('timeout');
        const { tool, dependencies } = makeTool({ waitForSqlApproval });

        await executeTool(tool, makeArgs());

        expect(
            dependencies.trackSqlApprovalTimeout,
        ).toHaveBeenCalledExactlyOnceWith({
            toolCallId: 'tool-call-1',
            toolName: 'query',
            promptedUserUuid: 'user-uuid',
            source: 'web',
        });
        expect(dependencies.recordSqlApproval).not.toHaveBeenCalled();
    });

    describe('native Slack approval', () => {
        const needsApproval = async (
            tool: ComposerTool,
            args: ToolComposerQueriesArgs,
        ) =>
            typeof tool.needsApproval === 'function'
                ? tool.needsApproval(args, {
                      toolCallId: 'tool-call-1',
                      messages: [],
                      context: {},
                  })
                : tool.needsApproval;

        it('suspends for approval only when the pipeline submits sql nodes', async () => {
            const { tool } = makeTool({
                prompt: makeSlackPrompt(),
                useSlackStreamCard: true,
            });

            expect(await needsApproval(tool, makeArgs())).toBe(true);
            expect(
                await needsApproval(
                    tool,
                    makeArgs({
                        queries: [
                            semanticNode,
                            { ...duckdbNode, references: ['revenue'] },
                        ],
                    }),
                ),
            ).toBe(false);
        });

        it('runs an approved resume without waiting and stores its result', async () => {
            const { tool, dependencies } = makeTool({
                prompt: makeSlackPrompt(),
                useSlackStreamCard: true,
            });

            const output = await executeTool(tool, makeArgs());

            expect(output.metadata?.status).toBe('success');
            expect(dependencies.waitForSqlApproval).not.toHaveBeenCalled();
            expect(dependencies.storeToolResults).toHaveBeenCalledWith([
                expect.objectContaining({
                    toolCallId: 'tool-call-1',
                    toolName: 'query',
                    result: output.result,
                }),
            ]);
        });
    });

    it('rejects non-SELECT sql nodes before approval', async () => {
        const { tool, dependencies } = makeTool();

        const output = await executeTool(
            tool,
            makeArgs({
                queries: [
                    { ...sqlNode, sql: 'DROP TABLE raw.users' },
                    { ...duckdbNode, references: ['signups'] },
                ],
            }),
        );

        expect(output.metadata?.status).toBe('error');
        expect(dependencies.waitForSqlApproval).not.toHaveBeenCalled();
        expect(dependencies.runComposerQueries).not.toHaveBeenCalled();
    });

    it('forwards per-node status updates as attributed step-progress events', async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });
        dependencies.runComposerQueries.mockImplementation(
            async ({
                onNodeStatus,
            }: {
                onNodeStatus?: (update: {
                    nodeId: string;
                    queryUuid: string;
                    status: 'running' | 'success' | 'error';
                    errorMessage: string | null;
                }) => void;
            }) => {
                onNodeStatus?.({
                    nodeId: 'revenue',
                    queryUuid: 'query-1',
                    status: 'running',
                    errorMessage: null,
                });
                onNodeStatus?.({
                    nodeId: 'revenue',
                    queryUuid: 'query-1',
                    status: 'success',
                    errorMessage: null,
                });
                onNodeStatus?.({
                    nodeId: 'joined',
                    queryUuid: 'query-3',
                    status: 'error',
                    errorMessage: 'column not found',
                });
                return {
                    status: 'success',
                    submissions: [
                        {
                            nodeId: 'revenue',
                            sourceType: QuerySourceType.SEMANTIC_LAYER,
                            queryUuid: 'query-1',
                        },
                    ],
                    terminal: {
                        queryUuid: 'query-1',
                        columns: {},
                        rows: [],
                        rowCount: 0,
                    },
                    nodeStatuses: [],
                };
            },
        );

        await executeTool(tool, makeArgs());

        expect(dependencies.updateProgress).toHaveBeenCalledWith(
            'Running query "revenue"...',
            'query',
            'tool-call-1:revenue',
            'in_progress',
        );
        expect(dependencies.updateProgress).toHaveBeenCalledWith(
            'Query "revenue" complete',
            'query',
            'tool-call-1:revenue',
            'complete',
        );
        expect(dependencies.updateProgress).toHaveBeenCalledWith(
            'Query "joined" failed: column not found',
            'query',
            'tool-call-1:joined',
            'error',
        );
    });

    it('returns only a summary when data access is disabled', async () => {
        const { tool } = makeTool({
            autoApproveSql: true,
            enableDataAccess: false,
        });

        const output = await executeTool(tool, makeArgs());

        expect(output.metadata?.status).toBe('success');
        expect(output.result).not.toContain('```csv');
        expect(output.result).toContain(
            'Terminal node "joined" returned 1 rows.',
        );
        expect(output.result).not.toContain('query-');
    });

    it('shows node columns but no node samples when data access is disabled', async () => {
        const { tool } = makeTool({
            autoApproveSql: true,
            enableDataAccess: false,
        });

        const output = await executeTool(tool, makeArgs());

        expect(output.result).toContain(
            [
                '- revenue: "Revenue by month" (semanticLayer): 12 rows, limit 500.',
                '  Columns: payments_month (date), payments_total_revenue (number)',
                '- signups: "Signups by month" (sql): 12 rows, limit 500.',
                '  Columns: month (string), signups (number)',
                '- joined: "Revenue vs signups" (duckdb): 1 rows, limit 500.',
            ].join('\n'),
        );
        expect(output.result).not.toContain('Sample');
        expect(
            output.structuredContent &&
                'nodes' in output.structuredContent &&
                output.structuredContent.nodes.map(({ sample }) => sample),
        ).toEqual([null, null, null]);
    });

    it('lists a failed join first with its error, then the saved nodes it reads with columns and samples', async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });
        dependencies.runComposerQueries.mockImplementationOnce(
            async ({ sampleNodeIds }: { sampleNodeIds: string[] }) => ({
                status: 'failure',
                error: 'Composer query failed.',
                nodeStatuses: withRequestedSamples(
                    [
                        readyNode('revenue', 12, revenueColumns),
                        readyNode('signups', 12, signupsColumns),
                        unsettledNode(
                            'joined',
                            QueryHistoryStatus.ERROR,
                            'Binder Error: Referenced column "product_code" not found',
                        ),
                    ],
                    sampleNodeIds,
                ),
            }),
        );

        const output = await executeTool(tool, makeArgs());

        expect(output.metadata?.status).toBe('error');
        expect(output.result).toContain(
            [
                'Nodes in this pipeline, failed nodes first. A later call can read any node with rows by node id:',
                '- joined: "Revenue vs signups" (duckdb): failed: Binder Error: Referenced column "product_code" not found',
                '- revenue: "Revenue by month" (semanticLayer): 12 rows, limit 500.',
                '  Columns: payments_month (date), payments_total_revenue (number)',
                '  Sample, 2 of 12 rows:',
                '  payments_month,payments_total_revenue',
                '  2026-01-01,100',
                '  2026-02-01,120',
                '- signups: "Signups by month" (sql): 12 rows, limit 500.',
                '  Columns: month (string), signups (number)',
                '  Sample, 1 of 12 rows:',
                '  month,signups',
                '  2026-01,12',
            ].join('\n'),
        );
    });
});

const ordersNode: ThreadComposerQueryNode = {
    sourceType: QuerySourceType.SEMANTIC_LAYER,
    nodeId: 'orders',
    title: 'Orders by customer',
    description: 'Lists orders with the customer who placed each one.',
    exploreName: 'orders',
    dimensions: ['orders_customer_id'],
    metrics: ['orders_total_order_amount'],
    limit: 500,
};

const customersNode: ThreadComposerQueryNode = {
    sourceType: QuerySourceType.SEMANTIC_LAYER,
    nodeId: 'customers',
    title: 'Customers',
    exploreName: 'customers',
    dimensions: ['customers_customer_id', 'customers_first_name'],
    metrics: [],
    limit: 500,
};

const enrichedNode: ThreadComposerQueryNode = {
    sourceType: QuerySourceType.DUCKDB,
    nodeId: 'enriched',
    title: 'Orders with customer names',
    sql: 'SELECT * FROM orders JOIN customers ON orders_customer_id = customers_customer_id',
    references: ['orders', 'customers'],
    limit: 500,
};

const rankedNode: ThreadComposerQueryNode = {
    sourceType: QuerySourceType.DUCKDB,
    nodeId: 'ranked',
    title: 'Customers ranked by spend',
    sql: 'SELECT *, rank() OVER (ORDER BY orders_total_order_amount DESC) AS spend_rank FROM e',
    references: { e: 'enriched' },
    limit: 500,
};

const enrichedPipeline = [ordersNode, customersNode, enrichedNode];

const readerNode = (references: Record<string, string>): ComposerNode => ({
    sourceType: QuerySourceType.DUCKDB,
    nodeId: 'summary',
    title: 'Spend summary',
    description: 'Counts the orders read from the source node.',
    sql: 'SELECT count(*) FROM o',
    references,
    limit: 500,
});

const resubmittedOrders = (limit: number): ComposerNode => ({
    sourceType: QuerySourceType.SEMANTIC_LAYER,
    nodeId: 'orders',
    title: 'Orders by customer',
    description: 'Lists orders with the customer who placed each one.',
    exploreName: 'orders',
    dimensions: ['orders_customer_id'],
    metrics: ['orders_total_order_amount'],
    filters: null,
    sorts: null,
    parameters: null,
    limit,
});

const runReuse = async ({
    queries,
    threadNodes,
    terminalNodeId = null,
}: {
    queries: ComposerNode[];
    threadNodes: ThreadComposerQueryNode[];
    terminalNodeId?: string | null;
}) => {
    const registry = makeNodeRegistry(threadNodes);
    const { tool, dependencies } = makeTool({ registry });
    // Warehouse boundary: every node gets a query id, the terminal returns one row
    dependencies.runComposerQueries.mockImplementation(
        async (args: { queries: SourceQuery[]; terminalNodeId: string }) => ({
            status: 'success',
            submissions: args.queries.map((node, index) => ({
                nodeId: node.nodeId,
                sourceType: node.sourceType,
                queryUuid: `run-query-${index}`,
            })),
            terminal: {
                queryUuid: `run-query-${args.queries.findIndex(
                    (node) => node.nodeId === args.terminalNodeId,
                )}`,
                columns: { total: { reference: 'total', type: 'number' } },
                rows: [{ total: 3 }],
                rowCount: 1,
            },
            nodeStatuses: args.queries.map((node) =>
                readyNode(node.nodeId ?? '', 1),
            ),
        }),
    );

    const output = await executeTool(
        tool,
        makeArgs({ queries, terminalNodeId }),
    );

    const stored =
        output.metadata.status === 'success' ? output.metadata : undefined;
    const executed = dependencies.runComposerQueries.mock.calls[0]?.[0] as
        | { queries: SourceQuery[]; terminalNodeId: string }
        | undefined;
    return { output, stored, executed, dependencies, registry };
};

const nodeIdsOf = (queries: SourceQuery[] | undefined) =>
    queries?.map((node) => node.nodeId);

describe('composer artifact with reused nodes', () => {
    it('notes that a reused node that fails is still saved from an earlier call', async () => {
        const { tool, dependencies } = makeTool({
            autoApproveSql: true,
            registry: makeNodeRegistry(enrichedPipeline),
        });
        dependencies.runComposerQueries.mockResolvedValueOnce({
            status: 'failure',
            error: 'Composer query failed.',
            nodeStatuses: [
                unsettledNode('orders', QueryHistoryStatus.ERROR, 'boom'),
                unsettledNode(
                    'summary',
                    QueryHistoryStatus.ERROR,
                    'referenced query failed',
                ),
            ],
        });

        const output = await executeTool(
            tool,
            makeArgs({ queries: [readerNode({ o: 'orders' })] }),
        );

        expect(output.result).toContain(
            [
                '- orders: "Orders by customer" (semanticLayer): failed: boom; still saved from an earlier call',
                '- summary: "Spend summary" (duckdb): not run: reads orders',
            ].join('\n'),
        );
    });

    it('reads a node an earlier call in the thread registered', async () => {
        const { tool, dependencies } = makeTool({ autoApproveSql: true });
        await executeTool(tool, makeArgs(), 'tool-call-1');

        const output = await executeTool(
            tool,
            makeArgs({
                queries: [readerNode({ o: 'joined' })],
            }),
            'tool-call-2',
        );

        expect(output.metadata?.status).toBe('success');
        expect(
            nodeIdsOf(dependencies.runComposerQueries.mock.calls[1][0].queries),
        ).toEqual(['revenue', 'signups', 'joined', 'summary']);
    });

    it('registers reused nodes alongside the new ones', async () => {
        const { registry } = await runReuse({
            queries: [readerNode({ o: 'enriched' })],
            threadNodes: enrichedPipeline,
        });

        expect(registry.nodes('thread-uuid').map((n) => n.nodeId)).toEqual([
            'orders',
            'customers',
            'enriched',
            'summary',
        ]);
    });

    it('runs and stores a reused node and what it reads, without query ids', async () => {
        const { output, stored, executed, registry } = await runReuse({
            queries: [readerNode({ o: 'enriched' })],
            threadNodes: enrichedPipeline,
        });

        expect(executed?.terminalNodeId).toBe('summary');
        expect(executed?.queries).toEqual([
            ordersNode,
            customersNode,
            enrichedNode,
            expect.objectContaining({
                nodeId: 'summary',
                references: { o: 'enriched' },
            }),
        ]);
        expect(stored?.terminalNodeId).toBe('summary');
        expect(registry.nodes('thread-uuid')).toEqual(executed?.queries);
        expect(JSON.stringify(registry.nodes('thread-uuid'))).not.toContain(
            'run-query',
        );
        expect(output.result).toContain(
            [
                'Composer query complete. Terminal node "summary" returned 1 rows.',
                'Nodes in this pipeline:',
                '- orders: "Orders by customer" (semanticLayer): 1 rows, limit 500. Reused from an earlier call.',
                '- customers: "Customers" (semanticLayer): 1 rows, limit 500. Reused from an earlier call.',
                '- enriched: "Orders with customer names" (duckdb): 1 rows, limit 500. Reused from an earlier call.',
                '- summary: "Spend summary" (duckdb): 1 rows, limit 500.',
                'Terminal columns: total (number).',
            ].join('\n'),
        );
        expect(
            JSON.stringify({
                result: output.result,
                structuredContent: output.structuredContent,
            }),
        ).not.toContain('run-query');
    });

    it('copies a node reached directly and transitively once', async () => {
        const { executed } = await runReuse({
            queries: [readerNode({ o: 'orders', r: 'ranked' })],
            threadNodes: [...enrichedPipeline, rankedNode],
        });

        expect(nodeIdsOf(executed?.queries)).toEqual([
            'orders',
            'customers',
            'enriched',
            'ranked',
            'summary',
        ]);
    });

    it('can present a reused node named as the terminal node, shown in full', async () => {
        const { stored, output } = await runReuse({
            queries: [readerNode({ o: 'enriched' })],
            threadNodes: enrichedPipeline,
            terminalNodeId: 'enriched',
        });

        expect(stored?.terminalNodeId).toBe('enriched');
        expect(output.result).toContain(
            'Terminal node "enriched" returned 1 rows.',
        );
        expect(output.result).toContain('Terminal columns: total (number).');
        expect(output.result).toContain('```csv\ntotal\n3');
    });

    it('lists a reused node as one line, with its columns when a failed node reads it', async () => {
        const ordersColumns: ResultColumns = {
            orders_customer_id: {
                reference: 'orders_customer_id',
                type: DimensionType.NUMBER,
            },
        };
        const runWith = async (summary: ComposerNodeStatus) => {
            const { tool, dependencies } = makeTool({
                registry: makeNodeRegistry(enrichedPipeline),
            });
            const nodeStatuses = [
                readyNode('orders', 7, ordersColumns),
                summary,
            ];
            dependencies.runComposerQueries.mockResolvedValueOnce(
                summary.state === QueryHistoryStatus.READY
                    ? { ...defaultRunResult, nodeStatuses }
                    : {
                          status: 'failure',
                          error: 'Composer query failed.',
                          nodeStatuses,
                      },
            );
            return executeTool(
                tool,
                makeArgs({ queries: [readerNode({ o: 'orders' })] }),
            );
        };

        const succeeded = await runWith(readyNode('summary', 1));
        const failed = await runWith(
            unsettledNode(
                'summary',
                QueryHistoryStatus.ERROR,
                'Binder Error: Referenced column "customer_id" not found',
            ),
        );

        expect(succeeded.result).toContain(
            [
                '- orders: "Orders by customer" (semanticLayer): 7 rows, limit 500. Reused from an earlier call.',
                '- summary: "Spend summary" (duckdb): 1 rows, limit 500.',
            ].join('\n'),
        );
        expect(failed.result).toContain(
            [
                '- summary: "Spend summary" (duckdb): failed: Binder Error: Referenced column "customer_id" not found',
                '- orders: "Orders by customer" (semanticLayer): 7 rows, limit 500. Reused from an earlier call.',
                '  Columns: orders_customer_id (number)',
            ].join('\n'),
        );
    });

    it('accepts an unchanged earlier node resubmitted under its node id', async () => {
        const { output, executed } = await runReuse({
            queries: [resubmittedOrders(500), readerNode({ o: 'orders' })],
            threadNodes: enrichedPipeline,
        });

        expect(output.metadata?.status).toBe('success');
        expect(nodeIdsOf(executed?.queries)).toEqual(['orders', 'summary']);
    });

    it('refuses a node id redefined with a different definition', async () => {
        const { output, executed, stored } = await runReuse({
            queries: [resubmittedOrders(10), readerNode({ o: 'orders' })],
            threadNodes: enrichedPipeline,
        });

        expect(output.metadata?.status).toBe('error');
        expect(output.result).toContain(
            'Node id "orders" already names a different node in this thread ("Orders by customer"). To reuse it, read "orders" without resubmitting it; to define a new node, give it a different node id.',
        );
        expect(executed).toBeUndefined();
        expect(stored).toBeUndefined();
    });

    it("refuses an unknown node id, listing the thread's node ids and titles", async () => {
        const { output, executed } = await runReuse({
            queries: [readerNode({ o: 'ordrs' })],
            threadNodes: enrichedPipeline,
        });

        expect(output.metadata?.status).toBe('error');
        expect(output.result).toContain(
            'Node "summary" reads "ordrs", which is not a node of this submission or of an earlier call in this thread. Nodes defined earlier in this thread: orders ("Orders by customer"), customers ("Customers"), enriched ("Orders with customer names").',
        );
        expect(executed).toBeUndefined();
    });

    it('rejects a query id in the map form of references', () => {
        const parsed = (makeTool().tool.inputSchema as ZodType).safeParse(
            makeArgs({
                queries: [
                    readerNode({ o: '7d3f22a0-3333-4aaa-8bbb-000000000003' }),
                ],
            }),
        );

        expect(parsed.success).toBe(false);
        expect(parsed.error?.issues.map((issue) => issue.message)).toEqual([
            'References name node ids (letters, digits and underscores), not query ids',
        ]);
    });

    it('does not ask again for approval of sql it reuses from an earlier version', async () => {
        const approvedSql: ThreadComposerQueryNode = {
            sourceType: QuerySourceType.SQL,
            nodeId: 'signups',
            title: 'Signups by month',
            sql: 'SELECT month, count(*) AS signups FROM raw.users GROUP BY 1',
            limit: 500,
        };
        const { output, executed, dependencies } = await runReuse({
            queries: [readerNode({ o: 'signups' })],
            threadNodes: [approvedSql],
        });

        expect(output.metadata?.status).toBe('success');
        expect(dependencies.waitForSqlApproval).not.toHaveBeenCalled();
        expect(nodeIdsOf(executed?.queries)).toEqual(['signups', 'summary']);
    });
});

describe('composer query review', () => {
    it('reviews the complete executable pipeline and its resolved terminal in one call', async () => {
        const reviewQuery = vi
            .fn()
            .mockResolvedValue(' Query/question review: check grain.');
        const { tool, dependencies } = makeTool({ reviewQuery });
        const args = makeArgs();
        const before = structuredClone(args);
        const output = await executeTool(tool, args);
        expect(output.metadata?.status).toBe('success');
        expect(output.result).toContain('check grain');
        expect(dependencies.runComposerQueries).toHaveBeenCalledOnce();
        expect(reviewQuery).toHaveBeenCalledExactlyOnceWith({
            kind: 'composer',
            queries: dependencies.runComposerQueries.mock.calls[0][0].queries,
            terminalNodeId: 'joined',
        });
        expect(args).toEqual(before);
    });
    it.each(['disabled', 'rejected'] as const)(
        'does not review composer queries when %s',
        async (reason) => {
            const reviewQuery = vi.fn().mockResolvedValue('advice');
            const { tool } = makeTool({
                reviewQuery,
                enableDataAccess: reason !== 'disabled',
                waitForSqlApproval: vi
                    .fn()
                    .mockResolvedValue(
                        reason === 'rejected' ? 'rejected' : 'approved',
                    ),
            });
            await executeTool(tool, makeArgs());
            expect(reviewQuery).not.toHaveBeenCalled();
        },
    );
    it('preserves scope and review advice for an empty terminal result', async () => {
        const reviewQuery = vi
            .fn()
            .mockResolvedValueOnce(' Query/question review: check conditions.')
            .mockResolvedValueOnce(
                `${EMPTY_QUERY_GUIDANCE} Query/question review: check conditions.`,
            );
        const { tool, dependencies } = makeTool({ reviewQuery });
        dependencies.runComposerQueries.mockResolvedValue({
            status: 'success',
            submissions: [],
            terminal: {
                queryUuid: 'empty',
                columns: {},
                rows: [],
                rowCount: 0,
            },
            nodeStatuses: [],
        });
        const output = await executeTool(tool, makeArgs());
        expect(output.result).toContain('Preserve the user’s scope');
        expect(output.result).toContain('check conditions');
    });
});

describe('python composer nodes', () => {
    it('treats python references as edges when resolving the terminal node', () => {
        expect(
            resolveResultNodes(
                asSubmitted([semanticNode, pythonNode]),
                null,
                [],
            ),
        ).toEqual({ terminalNodeId: 'forecast', otherUnreadNodeIds: [] });
        expect(
            resolveResultNodes(
                asSubmitted([
                    semanticNode,
                    pythonNode,
                    { ...duckdbNode, references: { f: 'forecast' } },
                ]),
                null,
                [],
            ),
        ).toEqual({ terminalNodeId: 'joined', otherUnreadNodeIds: [] });
        expect(
            resolveResultNodes(
                asSubmitted([semanticNode, { ...pythonNode, references: [] }]),
                null,
                [],
            ),
        ).toEqual({
            terminalNodeId: 'forecast',
            otherUnreadNodeIds: ['revenue'],
        });
    });

    it('offers the python node in the input schema only when enabled', () => {
        const args = makeArgs({ queries: [semanticNode, pythonNode] });
        const accepts = (enablePythonNodes: boolean) =>
            (
                makeTool({ enablePythonNodes }).tool.inputSchema as ZodType
            ).safeParse(args).success;
        expect(accepts(false)).toBe(false);
        expect(accepts(true)).toBe(true);
        expect(makeTool().tool.description).not.toContain('"python"');
        expect(
            makeTool({ enablePythonNodes: true }).tool.description,
        ).toContain('"python"');
    });

    it('runs a python pipeline without SQL approval', async () => {
        const { tool, dependencies } = makeTool({ enablePythonNodes: true });

        await executeTool(
            tool,
            makeArgs({ queries: [semanticNode, pythonNode] }),
        );

        expect(dependencies.waitForSqlApproval).not.toHaveBeenCalled();
        expect(dependencies.runComposerQueries).toHaveBeenCalledWith(
            expect.objectContaining({
                terminalNodeId: 'forecast',
                queries: [
                    expect.objectContaining({ nodeId: 'revenue' }),
                    expect.objectContaining({
                        sourceType: QuerySourceType.PYTHON,
                        nodeId: 'forecast',
                        code: pythonNode.code,
                        references: ['revenue'],
                    }),
                ],
            }),
        );
    });

    it('refuses python nodes when python queries are disabled', async () => {
        const { tool, dependencies } = makeTool();

        const output = await executeTool(
            tool,
            makeArgs({ queries: [semanticNode, pythonNode] }),
        );

        expect(output.metadata?.status).toBe('error');
        expect(output.result).toContain('python');
        expect(dependencies.runComposerQueries).not.toHaveBeenCalled();
    });

    it('returns the python traceback to the model when the node fails', async () => {
        const { tool, dependencies } = makeTool({ enablePythonNodes: true });
        dependencies.runComposerQueries.mockResolvedValue({
            status: 'failure',
            error: 'Composer query failed.',
            nodeStatuses: [
                readyNode('revenue', 12),
                {
                    nodeId: 'forecast',
                    state: QueryHistoryStatus.ERROR,
                    error: "run() raised:\nTraceback (most recent call last):\nKeyError: 'amount'",
                    rowCount: null,
                    columns: null,
                },
            ],
        });

        const output = await executeTool(
            tool,
            makeArgs({ queries: [semanticNode, pythonNode] }),
        );

        expect(output.metadata?.status).toBe('error');
        expect(output.result).toContain(
            '- forecast: "Revenue forecast" (python): failed: run() raised:',
        );
        expect(output.result).toContain("KeyError: 'amount'");
    });
});

describe('api composer nodes', () => {
    const joinNode: ComposerNode = {
        sourceType: QuerySourceType.DUCKDB,
        nodeId: 'usage_vs_orders',
        title: 'Usage vs orders',
        description: 'Passes the weekly active users through.',
        sql: 'SELECT * FROM weekly_active_users',
        references: ['weekly_active_users'],
        limit: 500,
    };

    it('never offers the api node, since live sources are explores', () => {
        const args = makeArgs({ queries: [apiNode, joinNode] });
        const { tool } = makeTool();
        expect((tool.inputSchema as ZodType).safeParse(args).success).toBe(
            false,
        );
        expect(tool.description).not.toContain('"api"');
    });

    it('refuses an api node replayed from an older thread', async () => {
        const { tool, dependencies } = makeTool();

        const output = await executeTool(
            tool,
            makeArgs({ queries: [apiNode, joinNode] }),
        );

        expect(output.metadata?.status).toBe('error');
        expect(output.result).toContain('"api"');
        expect(dependencies.runComposerQueries).not.toHaveBeenCalled();
    });
});

describe('semanticLayer node filters', () => {
    const ordersNodeWithFilters = (
        filters: ToolComposerSemanticLayerNode['filters'],
    ): ComposerNode => ({
        sourceType: QuerySourceType.SEMANTIC_LAYER,
        nodeId: 'revenue',
        title: 'Revenue by customer',
        description: 'Totals revenue for each customer.',
        exploreName: mockOrdersExplore.name,
        dimensions: ['orders_customer_name'],
        metrics: ['orders_total_revenue'],
        sorts: null,
        parameters: null,
        limit: 500,
        filters,
    });
    const submittedFilters = (dependencies: {
        runComposerQueries: import('vitest').Mock;
    }) => {
        const [{ queries }] = dependencies.runComposerQueries.mock.calls[0];
        const [node] = queries as SourceQuery[];
        if (node.sourceType !== QuerySourceType.SEMANTIC_LAYER) {
            throw new Error('expected the semanticLayer node first');
        }
        return node.filters;
    };

    it('resolves flat expressions against the explore into metric query filters', async () => {
        const { tool, dependencies } = makeTool();
        const output = await executeTool(
            tool,
            makeArgs({
                queries: [
                    ordersNodeWithFilters({
                        dimensions:
                            'orders_customer_name equals=Alice AND orders_amount greaterThan=100',
                        metrics: 'orders_total_revenue greaterThan=1000',
                    }),
                    sqlNode,
                    duckdbNode,
                ],
            }),
        );

        expect(output.metadata.status).toBe('success');
        expect(submittedFilters(dependencies)).toMatchObject({
            dimensions: {
                and: [
                    {
                        target: { fieldId: 'orders_customer_name' },
                        operator: FilterOperator.EQUALS,
                        values: ['Alice'],
                    },
                    {
                        target: { fieldId: 'orders_amount' },
                        operator: FilterOperator.GREATER_THAN,
                        values: [100],
                    },
                ],
            },
            metrics: {
                and: [
                    {
                        target: { fieldId: 'orders_total_revenue' },
                        operator: FilterOperator.GREATER_THAN,
                        values: [1000],
                    },
                ],
            },
        });
    });

    it('rejects an unknown field with suggestions before anything runs', async () => {
        const { tool, dependencies, registry } = makeTool();
        const output = await executeTool(
            tool,
            makeArgs({
                queries: [
                    ordersNodeWithFilters({
                        dimensions: 'orders_customer_nam equals=Alice',
                        metrics: null,
                    }),
                    sqlNode,
                    duckdbNode,
                ],
            }),
        );

        expect(output.metadata.status).toBe('error');
        expect(output.result).toContain(
            'Invalid filters on semanticLayer node "revenue"',
        );
        expect(output.result).toContain('orders_customer_nam');
        expect(output.result).toContain('orders_customer_name');
        expect(dependencies.runComposerQueries).not.toHaveBeenCalled();
        expect(registry.nodes('thread-uuid')).toEqual([]);
    });

    it('accepts an unchanged filtered node resubmitted in a later call', async () => {
        const expression = {
            dimensions: 'orders_customer_name equals=Alice',
            metrics: null,
        };
        const registry = makeNodeRegistry();
        const first = makeTool({ registry });
        const firstOutput = await executeTool(
            first.tool,
            makeArgs({ queries: [ordersNodeWithFilters(expression)] }),
        );
        expect(firstOutput.metadata.status).toBe('success');

        const second = makeTool({ registry });
        const secondOutput = await executeTool(
            second.tool,
            makeArgs({ queries: [ordersNodeWithFilters(expression)] }),
            'tool-call-2',
        );

        expect(secondOutput.metadata.status).toBe('success');
        expect(registry.nodes('thread-uuid')).toHaveLength(1);
    });

    describe('empty result filter value hints', () => {
        const EMPTY_DIAGNOSIS = 'Possible empty-result cause: filter value.';
        const filteredNode = ordersNodeWithFilters({
            dimensions: 'orders_customer_name equals=Alic',
            metrics: null,
        });
        const emptyTool = (
            searchFieldValues: SearchFieldValuesFn,
            queries: ComposerNode[] = [filteredNode],
        ) => {
            const reviewQuery = vi.fn<QueryReviewer>(async (_plan, result) =>
                result?.emptyResult
                    ? EMPTY_DIAGNOSIS
                    : ' Query/question review: check conditions.',
            );
            const made = makeTool({
                reviewQuery,
                filterValueHints: {
                    decisions: {
                        evaluate: vi.fn().mockResolvedValue({
                            value: {
                                type: 'choice',
                                choice: '0',
                                confidence: 0.99,
                                probabilities: { '0': 1 },
                            },
                        }),
                    },
                    searchFieldValues,
                },
            });
            made.dependencies.runComposerQueries.mockResolvedValue({
                status: 'success',
                submissions: [],
                terminal: {
                    queryUuid: 'empty',
                    columns: {},
                    rows: [],
                    rowCount: 0,
                },
                nodeStatuses: [],
            });
            return {
                ...made,
                run: (terminalNodeId: string | null = null) =>
                    executeTool(
                        made.tool,
                        makeArgs({ queries, terminalNodeId }),
                    ),
            };
        };

        it('suggests a stored value equivalent to a filter literal that matched nothing, in place of the diagnosis', async () => {
            const searchFieldValues = vi.fn().mockResolvedValue(['Alice']);
            const output = await emptyTool(searchFieldValues).run();

            expect(output.result).toContain(
                `${EMPTY_QUERY_GUIDANCE} For orders_customer_name, "Alice" is a likely equivalent of "Alic"`,
            );
            expect(output.result).toContain('check conditions');
            expect(output.result).not.toContain(EMPTY_DIAGNOSIS);
            expect(output.structuredContent).toMatchObject({
                review: expect.stringContaining('"Alice"'),
            });
            expect(searchFieldValues).toHaveBeenCalledWith({
                table: mockOrdersExplore.name,
                fieldId: 'orders_customer_name',
                query: 'Alic',
            });
        });

        it('suggests values for a semanticLayer node feeding an empty transform', async () => {
            const searchFieldValues = vi.fn().mockResolvedValue(['Alice']);
            const output = await emptyTool(searchFieldValues, [
                filteredNode,
                { ...duckdbNode, references: ['revenue'] },
            ]).run();

            expect(output.result).toContain('"Alice" is a likely equivalent');
            expect(output.result).not.toContain(EMPTY_DIAGNOSIS);
        });

        it('keeps the diagnosis when no semanticLayer node feeds the empty terminal', async () => {
            const searchFieldValues = vi.fn().mockResolvedValue(['Alice']);
            const output = await emptyTool(searchFieldValues, [
                sqlNode,
                { ...duckdbNode, references: ['signups'] },
            ]).run('joined');

            expect(output.result).toContain(EMPTY_DIAGNOSIS);
            expect(searchFieldValues).not.toHaveBeenCalled();
        });

        it('keeps the diagnosis when the value lookup fails', async () => {
            const output = await emptyTool(
                vi.fn().mockRejectedValue(new Error('denied')),
            ).run();

            expect(output.metadata.status).toBe('success');
            expect(output.result).toContain(EMPTY_DIAGNOSIS);
        });

        it('stops waiting for a slow value lookup and keeps the diagnosis', async () => {
            vi.useFakeTimers();
            try {
                const pending = emptyTool(
                    vi.fn().mockReturnValue(new Promise(() => {})),
                ).run();
                await vi.advanceTimersByTimeAsync(1_000);
                const output = await pending;

                expect(output.metadata.status).toBe('success');
                expect(output.result).toContain(EMPTY_DIAGNOSIS);
            } finally {
                vi.useRealTimers();
            }
        });
    });

    it('rejects a metric placed in the dimension expression', async () => {
        const { tool, dependencies } = makeTool();
        const output = await executeTool(
            tool,
            makeArgs({
                queries: [
                    ordersNodeWithFilters({
                        dimensions: 'orders_total_revenue greaterThan=100',
                        metrics: null,
                    }),
                    sqlNode,
                    duckdbNode,
                ],
            }),
        );

        expect(output.metadata.status).toBe('error');
        expect(output.result).toContain('semanticLayer node "revenue"');
        expect(output.result).toContain('orders_total_revenue');
        expect(dependencies.runComposerQueries).not.toHaveBeenCalled();
    });
});

describe('semanticLayer node parameters', () => {
    const parameterizedExplore: Explore = {
        ...mockOrdersExplore,
        tables: {
            ...mockOrdersExplore.tables,
            orders: {
                ...mockOrdersExplore.tables.orders,
                parameters: {
                    metric: {
                        label: 'Metric',
                        options: ['revenue', 'active_users'],
                        default: 'revenue',
                    },
                    region: { label: 'Region' },
                },
                dimensions: {
                    ...mockOrdersExplore.tables.orders.dimensions,
                    customer_name: {
                        ...mockOrdersExplore.tables.orders.dimensions
                            .customer_name,
                        parameterReferences: ['orders.metric', 'orders.region'],
                    },
                },
            },
        },
    };
    const parameterizedNode = (
        parameters: ToolComposerSemanticLayerNode['parameters'],
    ): ComposerNode => ({
        sourceType: QuerySourceType.SEMANTIC_LAYER,
        nodeId: 'orders',
        title: 'Revenue by customer',
        description: 'Totals revenue for each customer.',
        exploreName: parameterizedExplore.name,
        dimensions: ['orders_customer_name'],
        metrics: ['orders_total_revenue'],
        filters: null,
        sorts: null,
        parameters,
        limit: 500,
    });

    it('runs the node with the supplied values and reports applied, defaulted and unset parameters', async () => {
        const { tool, dependencies } = makeTool({
            agentContext: new AgentContext([parameterizedExplore]),
        });

        const output = await executeTool(
            tool,
            makeArgs({
                queries: [
                    parameterizedNode({ 'orders.metric': 'active_users' }),
                ],
            }),
        );

        const [{ queries }] = dependencies.runComposerQueries.mock.calls[0];
        expect(queries).toEqual([
            expect.objectContaining({
                nodeId: 'orders',
                parameters: { 'orders.metric': 'active_users' },
            }),
        ]);
        expect(output.result).toContain(
            'set explicitly: {"orders.metric":"active_users"}',
        );
        expect(output.result).toContain('unset with no default: orders.region');
        expect(output.structuredContent).toMatchObject({
            parameters: [
                {
                    nodeId: 'orders',
                    applied: { 'orders.metric': 'active_users' },
                    defaulted: {},
                    unset: ['orders.region'],
                },
            ],
        });
    });

    it('reports default-resolved values when the node sets none', async () => {
        const { tool } = makeTool({
            agentContext: new AgentContext([parameterizedExplore]),
        });

        const output = await executeTool(
            tool,
            makeArgs({ queries: [parameterizedNode(null)] }),
        );

        expect(output.result).toContain(
            'resolved to defaults: {"orders.metric":"revenue"}',
        );
        expect(output.structuredContent).toMatchObject({
            parameters: [
                {
                    nodeId: 'orders',
                    applied: {},
                    defaulted: { 'orders.metric': 'revenue' },
                    unset: ['orders.region'],
                },
            ],
        });
    });

    it('reports the data default the node ran with', async () => {
        const dataDefaultExplore: Explore = {
            ...parameterizedExplore,
            tables: {
                ...parameterizedExplore.tables,
                orders: {
                    ...parameterizedExplore.tables.orders,
                    parameters: {
                        ...parameterizedExplore.tables.orders.parameters,
                        region: {
                            label: 'Region',
                            default_from_dimension: {
                                model: 'orders',
                                dimension: 'customer_name',
                                aggregate: 'max',
                            },
                        },
                    },
                },
            },
        };
        const { tool, dependencies } = makeTool({
            agentContext: new AgentContext([dataDefaultExplore]),
        });
        dependencies.runComposerQueries.mockImplementation(
            async (args: { queries: SourceQuery[] }) => ({
                ...defaultRunResult,
                submissions: args.queries.map((node, index) => ({
                    nodeId: node.nodeId,
                    sourceType: node.sourceType,
                    queryUuid: `run-query-${index}`,
                    usedParametersValues: { 'orders.region': 'EMEA' },
                })),
                nodeStatuses: args.queries.map((node) =>
                    readyNode(node.nodeId ?? '', 1),
                ),
            }),
        );

        const output = await executeTool(
            tool,
            makeArgs({ queries: [parameterizedNode(null)] }),
        );

        expect(output.structuredContent).toMatchObject({
            parameters: [
                {
                    nodeId: 'orders',
                    defaulted: {
                        'orders.metric': 'revenue',
                        'orders.region': 'EMEA',
                    },
                    unset: [],
                },
            ],
        });
    });

    it('reports the values a reused node was defined with', async () => {
        const { tool } = makeTool({
            agentContext: new AgentContext([parameterizedExplore]),
        });
        await executeTool(
            tool,
            makeArgs({
                queries: [
                    parameterizedNode({ 'orders.metric': 'active_users' }),
                ],
            }),
            'tool-call-1',
        );

        const output = await executeTool(
            tool,
            makeArgs({
                queries: [
                    {
                        ...duckdbNode,
                        nodeId: 'top',
                        sql: 'SELECT * FROM orders LIMIT 5',
                        references: ['orders'],
                    },
                ],
            }),
            'tool-call-2',
        );

        expect(output.structuredContent).toMatchObject({
            parameters: [
                {
                    nodeId: 'orders',
                    applied: { 'orders.metric': 'active_users' },
                },
            ],
        });
    });

    it('rejects an unknown parameter name without running the pipeline', async () => {
        const { tool, dependencies } = makeTool({
            agentContext: new AgentContext([parameterizedExplore]),
        });

        const output = await executeTool(
            tool,
            makeArgs({ queries: [parameterizedNode({ nonsense: 'x' })] }),
        );

        expect(dependencies.runComposerQueries).not.toHaveBeenCalled();
        expect(output.metadata.status).toBe('error');
        expect(output.result).toContain('unknown parameter "nonsense"');
    });
});

describe('semanticLayer node custom metrics', () => {
    const buyersNode = (
        overrides: Partial<ToolComposerSemanticLayerNode>,
    ): ComposerNode => ({
        sourceType: QuerySourceType.SEMANTIC_LAYER,
        nodeId: 'buyers',
        title: 'Buyers',
        description: null,
        exploreName: mockOrdersExplore.name,
        dimensions: ['orders_product_category'],
        metrics: ['orders_total_revenue', 'orders_buyers'],
        filters: null,
        sorts: null,
        limit: 500,
        customMetrics: [
            {
                table: 'orders',
                name: 'buyers',
                label: 'Buyers',
                aggregation: MetricType.COUNT_DISTINCT,
                dimensionFieldId: 'orders_customer_name',
            },
        ],
        ...overrides,
    });
    const run = async (node: ComposerNode) => {
        const made = makeTool();
        const output = await executeTool(
            made.tool,
            makeArgs({ queries: [node] }),
        );
        const call = made.dependencies.runComposerQueries.mock.calls[0];
        const submitted = call
            ? (call[0].queries as SourceQuery[])[0]
            : undefined;
        return { output, submitted, made };
    };

    it('compiles a custom metric into the metric query the node runs', async () => {
        const { output, submitted } = await run(buyersNode({}));

        expect(output.metadata.status).toBe('success');
        expect(submitted).toMatchObject({
            metrics: ['orders_total_revenue', 'orders_buyers'],
            additionalMetrics: [
                {
                    table: 'orders',
                    name: 'buyers',
                    label: 'Buyers',
                    type: MetricType.COUNT_DISTINCT,
                    baseDimensionName: 'customer_name',
                    sql: '${orders.customer_name}',
                },
            ],
        });
    });

    const customMetric = (
        overrides: Partial<ToolComposerCustomMetric>,
    ): ToolComposerCustomMetric => ({
        table: 'orders',
        name: 'buyers',
        label: 'Buyers',
        aggregation: MetricType.COUNT_DISTINCT,
        dimensionFieldId: 'orders_customer_name',
        ...overrides,
    });

    it("keeps a custom metric's description on the metric query", async () => {
        const { submitted } = await run(
            buyersNode({
                customMetrics: [
                    customMetric({ description: 'Distinct paying customers' }),
                ],
            }),
        );

        expect(submitted).toMatchObject({
            additionalMetrics: [{ description: 'Distinct paying customers' }],
        });
    });

    it.each([
        {
            name: 'an unknown base dimension, listing the dimensions of its table',
            node: buyersNode({
                customMetrics: [
                    customMetric({ dimensionFieldId: 'orders_customer' }),
                ],
            }),
            messages: [
                '"orders_customer" is not a dimension of table "orders"',
                'orders_customer_name',
            ],
        },
        {
            name: 'a base dimension of another table',
            node: buyersNode({
                customMetrics: [customMetric({ table: 'users' })],
            }),
            messages: [
                '"orders_customer_name" is not a dimension of table "users"',
            ],
        },
        {
            name: 'an aggregation the dimension type does not support',
            node: buyersNode({
                customMetrics: [
                    customMetric({ aggregation: MetricType.AVERAGE }),
                ],
            }),
            messages: ['average cannot aggregate the string dimension'],
        },
        {
            name: 'a percentile aggregation without a percentile',
            node: buyersNode({
                customMetrics: [
                    customMetric({
                        aggregation: MetricType.PERCENTILE,
                        dimensionFieldId: 'orders_amount',
                    }),
                ],
            }),
            messages: ['set "percentile" (0–100)'],
        },
        {
            name: 'a percentile on another aggregation',
            node: buyersNode({
                customMetrics: [customMetric({ percentile: 90 })],
            }),
            messages: [
                '"percentile" applies only to the percentile aggregation',
            ],
        },
        {
            name: 'a custom metric named like an explore metric',
            node: buyersNode({
                metrics: ['orders_total_revenue'],
                customMetrics: [customMetric({ name: 'total_revenue' })],
            }),
            messages: [
                '"orders_total_revenue" is already the explore\'s metric',
                'select it instead',
            ],
        },
        {
            name: 'a filter combined with OR',
            node: buyersNode({
                customMetrics: [
                    customMetric({
                        filter: 'orders_product_category equals=a OR orders_product_category equals=b',
                    }),
                ],
            }),
            messages: [
                'filter on "orders_buyers" combines rules with AND only',
            ],
        },
    ])('rejects $name before anything runs', async ({ node, messages }) => {
        const { output, made } = await run(node);

        expect(output.metadata.status).toBe('error');
        expect(output.result).toContain(
            'Invalid customMetrics on semanticLayer node "buyers"',
        );
        messages.forEach((message) => expect(output.result).toContain(message));
        expect(made.dependencies.runComposerQueries).not.toHaveBeenCalled();
    });

    it('compiles a percentile and a filtered custom metric', async () => {
        const { submitted } = await run(
            buyersNode({
                metrics: ['orders_p90_amount', 'orders_completed'],
                customMetrics: [
                    customMetric({
                        name: 'p90_amount',
                        label: 'P90 amount',
                        aggregation: MetricType.PERCENTILE,
                        dimensionFieldId: 'orders_amount',
                        percentile: 90,
                    }),
                    customMetric({
                        name: 'completed',
                        label: 'Active orders',
                        aggregation: MetricType.COUNT,
                        dimensionFieldId: 'orders_order_id',
                        filter: 'orders_is_active equals=true AND orders_amount greaterThan=10',
                    }),
                ],
            }),
        );

        expect(submitted).toMatchObject({
            additionalMetrics: [
                { name: 'p90_amount', percentile: 90 },
                {
                    name: 'completed',
                    filters: [
                        {
                            target: { fieldRef: 'orders.is_active' },
                            operator: FilterOperator.EQUALS,
                            values: [true],
                        },
                        {
                            target: { fieldRef: 'orders.amount' },
                            operator: FilterOperator.GREATER_THAN,
                            values: [10],
                        },
                    ],
                },
            ],
        });
    });

    it('filters and sorts the node by a custom metric', async () => {
        const { output, submitted } = await run(
            buyersNode({
                filters: {
                    dimensions: null,
                    metrics: 'orders_buyers greaterThan=5',
                },
                sorts: [{ fieldId: 'orders_buyers', descending: true }],
            }),
        );

        expect(output.metadata.status).toBe('success');
        expect(submitted).toMatchObject({
            filters: {
                metrics: {
                    and: [
                        {
                            target: { fieldId: 'orders_buyers' },
                            operator: FilterOperator.GREATER_THAN,
                            values: [5],
                        },
                    ],
                },
            },
            sorts: [{ fieldId: 'orders_buyers', descending: true }],
        });
    });

    it('accepts an unchanged node with a filtered custom metric resubmitted in a later call', async () => {
        const node = buyersNode({
            customMetrics: [
                customMetric({ filter: 'orders_is_active equals=true' }),
            ],
        });
        const registry = makeNodeRegistry();
        const first = makeTool({ registry });
        expect(
            (await executeTool(first.tool, makeArgs({ queries: [node] })))
                .metadata.status,
        ).toBe('success');

        const second = makeTool({ registry });
        const output = await executeTool(
            second.tool,
            makeArgs({ queries: [node] }),
            'tool-call-2',
        );

        expect(output.metadata.status).toBe('success');
        expect(registry.nodes('thread-uuid')).toHaveLength(1);
    });
});

describe('semanticLayer node period comparisons', () => {
    const { orders } = mockOrdersExplore.tables;
    const exploreWithMonth: Explore = {
        ...mockOrdersExplore,
        tables: {
            ...mockOrdersExplore.tables,
            orders: {
                ...orders,
                dimensions: {
                    ...orders.dimensions,
                    order_date_month: {
                        ...orders.dimensions.order_date,
                        name: 'order_date_month',
                        timeInterval: TimeFrames.MONTH,
                        timeIntervalBaseDimensionName: 'order_date',
                    },
                },
            },
        },
    };
    const monthlyNode = (
        overrides: Partial<ToolComposerSemanticLayerNode>,
    ): ComposerNode => ({
        sourceType: QuerySourceType.SEMANTIC_LAYER,
        nodeId: 'monthly',
        title: 'Monthly revenue',
        description: null,
        exploreName: mockOrdersExplore.name,
        dimensions: ['orders_order_date_month'],
        metrics: ['orders_total_revenue'],
        filters: null,
        sorts: null,
        limit: 500,
        periodComparisons: [
            {
                metricFieldId: 'orders_total_revenue',
                timeDimensionFieldId: 'orders_order_date_month',
                periodOffset: 12,
            },
        ],
        ...overrides,
    });
    const run = async (node: ComposerNode) => {
        const made = makeTool({
            agentContext: new AgentContext([exploreWithMonth]),
        });
        const output = await executeTool(
            made.tool,
            makeArgs({ queries: [node] }),
        );
        const call = made.dependencies.runComposerQueries.mock.calls[0];
        const submitted = call
            ? (call[0].queries as SourceQuery[])[0]
            : undefined;
        return { output, submitted, made };
    };

    it('selects a custom metric that metrics does not list, with its comparison', async () => {
        const { output, submitted } = await run(
            monthlyNode({
                customMetrics: [
                    {
                        table: 'orders',
                        name: 'buyers',
                        label: 'Buyers',
                        aggregation: MetricType.COUNT_DISTINCT,
                        dimensionFieldId: 'orders_customer_name',
                    },
                ],
                periodComparisons: [
                    {
                        metricFieldId: 'orders_buyers',
                        timeDimensionFieldId: 'orders_order_date_month',
                        periodOffset: 1,
                    },
                ],
            }),
        );

        expect(output.metadata.status).toBe('success');
        expect(submitted).toMatchObject({
            metrics: [
                'orders_total_revenue',
                'orders_buyers',
                expect.stringMatching(/^orders_buyers__pop__month_1__/),
            ],
        });
    });

    it('appends the shifted metric next to its base metric, at the time dimension grain', async () => {
        const { output, submitted } = await run(
            monthlyNode({
                metrics: ['orders_total_revenue', 'orders_order_count'],
            }),
        );

        expect(output.metadata.status).toBe('success');
        expect(submitted).toMatchObject({
            metrics: [
                'orders_total_revenue',
                expect.stringMatching(/^orders_total_revenue__pop__month_12__/),
                'orders_order_count',
            ],
            additionalMetrics: [
                {
                    generationType: 'periodOverPeriod',
                    baseMetricId: 'orders_total_revenue',
                    timeDimensionId: 'orders_order_date_month',
                    granularity: TimeFrames.MONTH,
                    periodOffset: 12,
                },
            ],
        });
    });

    it('compares a custom metric', async () => {
        const { output, submitted } = await run(
            monthlyNode({
                metrics: ['orders_buyers'],
                customMetrics: [
                    {
                        table: 'orders',
                        name: 'buyers',
                        label: 'Buyers',
                        aggregation: MetricType.COUNT_DISTINCT,
                        dimensionFieldId: 'orders_customer_name',
                    },
                ],
                periodComparisons: [
                    {
                        metricFieldId: 'orders_buyers',
                        timeDimensionFieldId: 'orders_order_date_month',
                        periodOffset: 1,
                    },
                ],
            }),
        );

        expect(output.metadata.status).toBe('success');
        expect(submitted).toMatchObject({
            metrics: [
                'orders_buyers',
                expect.stringMatching(/^orders_buyers__pop__month_1__/),
            ],
            additionalMetrics: [
                { name: 'buyers' },
                {
                    generationType: 'periodOverPeriod',
                    baseMetricId: 'orders_buyers',
                    sql: '${orders.customer_name}',
                },
            ],
        });
    });

    it('keeps the percentile of a compared percentile custom metric', async () => {
        const { submitted } = await run(
            monthlyNode({
                metrics: ['orders_p90_amount'],
                customMetrics: [
                    {
                        table: 'orders',
                        name: 'p90_amount',
                        label: 'P90 amount',
                        aggregation: MetricType.PERCENTILE,
                        dimensionFieldId: 'orders_amount',
                        percentile: 90,
                    },
                ],
                periodComparisons: [
                    {
                        metricFieldId: 'orders_p90_amount',
                        timeDimensionFieldId: 'orders_order_date_month',
                        periodOffset: 1,
                    },
                ],
            }),
        );

        expect(submitted).toMatchObject({
            additionalMetrics: [
                { name: 'p90_amount' },
                {
                    generationType: 'periodOverPeriod',
                    type: MetricType.PERCENTILE,
                    percentile: 90,
                },
            ],
        });
    });

    it('reports custom metric, period comparison and filter errors together', async () => {
        const { output, made } = await run(
            monthlyNode({
                metrics: ['orders_total_revenue', 'orders_buyers'],
                filters: {
                    dimensions: 'orders_customer_nam equals=Alice',
                    metrics: null,
                },
                customMetrics: [
                    {
                        table: 'orders',
                        name: 'buyers',
                        label: 'Buyers',
                        aggregation: MetricType.AVERAGE,
                        dimensionFieldId: 'orders_customer_name',
                    },
                ],
                periodComparisons: [
                    {
                        metricFieldId: 'orders_buyers',
                        timeDimensionFieldId: 'orders_order_date_month',
                        periodOffset: 1,
                    },
                    {
                        metricFieldId: 'orders_order_count',
                        timeDimensionFieldId: 'orders_order_date_month',
                        periodOffset: 1,
                    },
                ],
            }),
        );

        expect(output.metadata.status).toBe('error');
        expect(output.result).toContain('average cannot aggregate');
        expect(output.result).toContain(
            '"orders_order_count" must be in metrics',
        );
        expect(output.result).not.toContain('"orders_buyers" must be');
        expect(output.result).toContain(
            'Invalid filters on semanticLayer node "monthly"',
        );
        expect(made.dependencies.runComposerQueries).not.toHaveBeenCalled();
    });

    it.each([
        {
            name: 'a time dimension the node does not select',
            node: monthlyNode({ dimensions: ['orders_customer_name'] }),
            message: '"orders_order_date_month" must be in dimensions',
        },
        {
            name: 'a dimension without a time grain',
            node: monthlyNode({
                dimensions: ['orders_order_date'],
                periodComparisons: [
                    {
                        metricFieldId: 'orders_total_revenue',
                        timeDimensionFieldId: 'orders_order_date',
                        periodOffset: 1,
                    },
                ],
            }),
            message:
                '"orders_order_date" has no day, week, month, quarter or year grain',
        },
        {
            name: 'a metric the node does not select',
            node: monthlyNode({ metrics: ['orders_order_count'] }),
            message: '"orders_total_revenue" must be in metrics',
        },
        {
            name: 'a filtered custom metric',
            node: monthlyNode({
                metrics: ['orders_active'],
                customMetrics: [
                    {
                        table: 'orders',
                        name: 'active',
                        label: 'Active',
                        aggregation: MetricType.COUNT,
                        dimensionFieldId: 'orders_order_id',
                        filter: 'orders_is_active equals=true',
                    },
                ],
                periodComparisons: [
                    {
                        metricFieldId: 'orders_active',
                        timeDimensionFieldId: 'orders_order_date_month',
                        periodOffset: 1,
                    },
                ],
            }),
            message:
                'cannot compare the filtered custom metric "orders_active"',
        },
    ])('rejects $name before anything runs', async ({ node, message }) => {
        const { output, made } = await run(node);

        expect(output.metadata.status).toBe('error');
        expect(output.result).toContain(
            'Invalid periodComparisons on semanticLayer node "monthly"',
        );
        expect(output.result).toContain(message);
        expect(made.dependencies.runComposerQueries).not.toHaveBeenCalled();
    });
});
