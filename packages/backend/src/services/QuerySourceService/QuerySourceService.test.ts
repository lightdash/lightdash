import { Ability } from '@casl/ability';
import {
    AgentActorSurface,
    AgentCapability,
    ChartType,
    DimensionType,
    FeatureFlags,
    ForbiddenError,
    MergeJoinType,
    ParameterError,
    QueryExecutionContext,
    QueryHistoryStatus,
    QuerySourceType,
    QuerySurface,
    UnexpectedServerError,
    VizAggregationOptions,
    VizIndexType,
    type ComposerChart,
    type ComposerChartPipelineNode,
    type PivotConfiguration,
    type PossibleAbilities,
    type RegisteredAccount,
    type SourceQuery,
} from '@lightdash/common';
import type { Mock } from 'vitest';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import { fromOauth, fromSession } from '../../auth/account/account';
import {
    buildAccount,
    defaultSessionUser,
} from '../../auth/account/account.mock';
import {
    grantFixture,
    projectGrantFixture,
} from '../../auth/agentConnectionGrants/grant.mock';
import { AppRuntimeConfigErrors } from '../../config/appRuntimeAvailability';
import {
    lightdashConfigMock,
    lightdashConfigWithAppRuntimeMock,
} from '../../config/lightdashConfig.mock';
import type { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import type { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import type { QueryHistoryModel } from '../../models/QueryHistoryModel/QueryHistoryModel';
import type { QueryComposer } from '../../utils/QueryBuilder/QueryComposer';
import {
    agentExecutionContext,
    createAgentExecutionContext,
} from '../AiAccessService/agentExecutionContext';
import type {
    AsyncQueryService,
    RunnableCompiledMergeQuery,
} from '../AsyncQueryService/AsyncQueryService';
import type {
    DocumentAuthority,
    DuckdbQueryPlan,
    RequestAuthority,
} from '../AsyncQueryService/types';
import { ComposerRunBinding } from '../ComposerChartService/ComposerRunBinding';
import type { ProjectService } from '../ProjectService/ProjectService';
import { QuerySourceRegistry } from './QuerySourceRegistry';
import { QuerySourceService } from './QuerySourceService';
import { DuckdbQuerySource } from './sources/DuckdbQuerySource';
import { MergeQuerySource } from './sources/MergeQuerySource';
import { PythonQuerySource } from './sources/PythonQuerySource';
import { SemanticLayerQuerySource } from './sources/SemanticLayerQuerySource';
import { SqlQuerySource } from './sources/SqlQuerySource';
import type {
    QuerySourceClient,
    SourceQueryAiAttribution,
    SourceQueryExecutionContext,
    SubmitSourceQueryArgs,
} from './types';

const account = buildAccount();
const projectUuid = '11111111-1111-4111-8111-111111111111';
const otherProjectUuid = '22222222-2222-4222-8222-222222222222';
const organizationUuid = 'test-org-uuid';
const executionContext: SourceQueryExecutionContext & {
    aiAttribution: SourceQueryAiAttribution | null;
    authority: RequestAuthority | DocumentAuthority;
} = {
    parameters: {},
    userAttributeOverrides: {},
    intrinsicUserAttributeOverrides: null,
    invalidateCache: false,
    aiAttribution: null,
    authority: { kind: 'request' },
};

const createFakeSource = (
    sourceType: QuerySourceType,
    submitQuery: Mock = vi
        .fn()
        .mockImplementation(async ({ query }: { query: SourceQuery }) => ({
            queryUuid: `${query.nodeId ?? sourceType}-query-uuid`,
            cacheHit: false,
        })),
): QuerySourceClient & { submitQuery: Mock } => ({
    definition: { sourceType, label: sourceType, description: 'fake source' },
    supportsPivot: sourceType !== QuerySourceType.EXTERNAL,
    requiredFeatureFlags: [],
    unavailableReason: null,
    scanSchema: vi.fn().mockResolvedValue({ sourceType, tables: [] }),
    getQueryReferences: (query: SourceQuery) => {
        if (query.sourceType !== QuerySourceType.DUCKDB) return [];
        if (query.references === undefined) return [];
        return Array.isArray(query.references)
            ? query.references
            : Object.values(query.references);
    },
    submitQuery,
});

type Mocks = {
    permissions: { loadRequest: Mock; assertOperationWithRequest: Mock };
    featureFlagModel: { get: Mock };
    projectModel: { getSummary: Mock };
    queryHistoryModel: { get: Mock };
};

const createService = (registry: QuerySourceRegistry) => {
    const mocks: Mocks = {
        featureFlagModel: {
            get: vi.fn().mockResolvedValue({ enabled: true }),
        },
        permissions: {
            loadRequest: vi.fn().mockResolvedValue({
                enforcementMode: 'off',
            }),
            assertOperationWithRequest: vi.fn().mockResolvedValue(undefined),
        },
        projectModel: {
            getSummary: vi.fn().mockResolvedValue({ organizationUuid }),
        },
        queryHistoryModel: {
            get: vi.fn(async (queryUuid: string) => ({
                queryUuid,
                status: QueryHistoryStatus.READY,
                error: null,
            })),
        },
    };

    const assertCanReadStoredResults = vi.fn().mockResolvedValue(undefined);
    const service = new QuerySourceService({
        analytics: analyticsMock,
        getAsyncQueryService: () => ({ assertCanReadStoredResults }),
        getAgentPermissionService: () => mocks.permissions,
        projectModel: mocks.projectModel as unknown as ProjectModel,
        queryHistoryModel:
            mocks.queryHistoryModel as unknown as QueryHistoryModel,
        featureFlagModel: mocks.featureFlagModel as unknown as FeatureFlagModel,
        registry,
    });

    return { service, mocks, assertCanReadStoredResults };
};

const createRegistryWithFakes = () => {
    const sqlSource = createFakeSource(QuerySourceType.SQL);
    const semanticLayerSource = createFakeSource(
        QuerySourceType.SEMANTIC_LAYER,
    );
    const duckdbSource = createFakeSource(QuerySourceType.DUCKDB);
    const registry = new QuerySourceRegistry();
    registry.register(sqlSource);
    registry.register(semanticLayerSource);
    registry.register(duckdbSource);
    return { registry, sqlSource, semanticLayerSource, duckdbSource };
};

describe('QuerySourceRegistry', () => {
    it('lists registered sources and resolves them by type', () => {
        const { registry } = createRegistryWithFakes();
        expect(registry.list().map((s) => s.definition.sourceType)).toEqual([
            QuerySourceType.SQL,
            QuerySourceType.SEMANTIC_LAYER,
            QuerySourceType.DUCKDB,
        ]);
        expect(
            registry.get(QuerySourceType.DUCKDB).definition.sourceType,
        ).toEqual(QuerySourceType.DUCKDB);
    });

    it('rejects duplicate registrations', () => {
        const { registry } = createRegistryWithFakes();
        expect(() =>
            registry.register(createFakeSource(QuerySourceType.SQL)),
        ).toThrow('already registered');
    });
});

describe('QuerySourceService', () => {
    describe('executeSourceQueries validation', () => {
        const execute = (queries: SourceQuery[]) => {
            const fakes = createRegistryWithFakes();
            const { service } = createService(fakes.registry);
            return service.executeSourceQueries({
                ...executionContext,
                account,
                projectUuid,
                queries,
                context: QueryExecutionContext.MULTI_SOURCE_QUERY,
            });
        };

        it('rejects an empty submission', async () => {
            await expect(execute([])).rejects.toThrow(ParameterError);
        });

        it('rejects duplicate node ids', async () => {
            await expect(
                execute([
                    {
                        nodeId: 'a',
                        sourceType: QuerySourceType.SQL,
                        sql: 'SELECT 1',
                    },
                    {
                        nodeId: 'a',
                        sourceType: QuerySourceType.SQL,
                        sql: 'SELECT 2',
                    },
                ]),
            ).rejects.toThrow('Duplicate node id');
        });

        it('rejects invalid node ids', async () => {
            await expect(
                execute([
                    {
                        nodeId: '1-bad-id!',
                        sourceType: QuerySourceType.SQL,
                        sql: 'SELECT 1',
                    },
                ]),
            ).rejects.toThrow('Invalid node id');
        });

        it('rejects references that are neither node ids nor query uuids', async () => {
            await expect(
                execute([
                    {
                        nodeId: 'merge',
                        sourceType: QuerySourceType.DUCKDB,
                        sql: 'SELECT * FROM t',
                        references: { t: 'missing_node' },
                    },
                ]),
            ).rejects.toThrow('neither the node id');
        });

        it('rejects reference cycles', async () => {
            await expect(
                execute([
                    {
                        nodeId: 'x',
                        sourceType: QuerySourceType.DUCKDB,
                        sql: 'SELECT * FROM t',
                        references: { t: 'y' },
                    },
                    {
                        nodeId: 'y',
                        sourceType: QuerySourceType.DUCKDB,
                        sql: 'SELECT * FROM t',
                        references: { t: 'x' },
                    },
                ]),
            ).rejects.toThrow('cycle');
        });

        it('allows references to existing results by query uuid', async () => {
            const results = await execute([
                {
                    nodeId: 'merge',
                    sourceType: QuerySourceType.DUCKDB,
                    sql: 'SELECT * FROM t',
                    references: { t: '123e4567-e89b-12d3-a456-426614174000' },
                },
            ]);
            expect(results.queries).toEqual([
                {
                    nodeId: 'merge',
                    sourceType: QuerySourceType.DUCKDB,
                    queryUuid: 'merge-query-uuid',
                },
            ]);
        });

        it('throws when the feature flag is disabled', async () => {
            const fakes = createRegistryWithFakes();
            const { service, mocks } = createService(fakes.registry);
            mocks.featureFlagModel.get.mockResolvedValue({ enabled: false });

            await expect(
                service.executeSourceQueries({
                    ...executionContext,
                    account,
                    projectUuid,
                    queries: [
                        { sourceType: QuerySourceType.SQL, sql: 'SELECT 1' },
                    ],
                    context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                }),
            ).rejects.toThrow(ForbiddenError);
        });
    });

    describe('executeSourceQueries submission', () => {
        it('refuses a query its source rejects before submitting any node', async () => {
            const fakes = createRegistryWithFakes();
            const validateQuery = vi
                .fn()
                .mockRejectedValue(new ParameterError('refused'));
            fakes.registry.register({
                ...createFakeSource(QuerySourceType.MERGE),
                getQueryReferences: () => ['orders'],
                validateQuery,
            });
            const { service } = createService(fakes.registry);

            await expect(
                service.executeSourceQueries({
                    ...executionContext,
                    account,
                    projectUuid,
                    queries: [
                        {
                            nodeId: 'orders',
                            sourceType: QuerySourceType.SEMANTIC_LAYER,
                            exploreName: 'orders',
                            dimensions: [],
                            metrics: [],
                        },
                        {
                            sourceType: QuerySourceType.MERGE,
                            sources: [{ nodeId: 'orders' }],
                            joinKey: [],
                            joinType: MergeJoinType.FULL,
                        },
                    ],
                    context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                }),
            ).rejects.toThrow('refused');
            expect(
                fakes.semanticLayerSource.submitQuery,
            ).not.toHaveBeenCalled();
        });

        it('submits a single query and generates a node id', async () => {
            const fakes = createRegistryWithFakes();
            const { service } = createService(fakes.registry);

            const results = await service.executeSourceQueries({
                ...executionContext,
                account,
                projectUuid,
                queries: [{ sourceType: QuerySourceType.SQL, sql: 'SELECT 1' }],
                context: QueryExecutionContext.MULTI_SOURCE_QUERY,
            });

            expect(results.queries).toHaveLength(1);
            expect(results.queries[0].nodeId).toEqual('query_1');
            expect(fakes.sqlSource.submitQuery).toHaveBeenCalledWith(
                expect.objectContaining({
                    account,
                    projectUuid,
                    resolvedReferences: {},
                }),
            );
        });

        it('tracks which source types a batch combined, and for which prompt', async () => {
            const fakes = createRegistryWithFakes();
            const { service } = createService(fakes.registry);
            const trackAccount = vi.spyOn(analyticsMock, 'trackAccount');

            await service.executeSourceQueries({
                ...executionContext,
                aiAttribution: {
                    aiAgentUuid: 'agent-uuid',
                    threadUuid: 'thread-uuid',
                    promptUuid: 'prompt-uuid',
                },
                account,
                projectUuid,
                queries: [
                    {
                        nodeId: 'orders',
                        sourceType: QuerySourceType.SQL,
                        sql: 'SELECT 1',
                    },
                    {
                        nodeId: 'merged',
                        sourceType: QuerySourceType.DUCKDB,
                        sql: 'SELECT * FROM orders',
                        references: ['orders'],
                    },
                ],
                context: QueryExecutionContext.MULTI_SOURCE_QUERY,
            });

            expect(trackAccount).toHaveBeenCalledWith(account, {
                event: 'query_sources.submitted',
                properties: expect.objectContaining({
                    projectId: projectUuid,
                    context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                    aiAgentId: 'agent-uuid',
                    threadId: 'thread-uuid',
                    promptId: 'prompt-uuid',
                    nodeCount: 2,
                    sqlNodeCount: 1,
                    duckdbNodeCount: 1,
                    apiNodeCount: 0,
                }),
            });
            trackAccount.mockRestore();
        });

        it('submits in dependency order, rewriting node references to queryUuids', async () => {
            const fakes = createRegistryWithFakes();
            const { service } = createService(fakes.registry);

            // The merge query comes first in the payload; submission order
            // must still be dependencies-first
            const results = await service.executeSourceQueries({
                ...executionContext,
                account,
                projectUuid,
                queries: [
                    {
                        nodeId: 'merged',
                        sourceType: QuerySourceType.DUCKDB,
                        sql: 'SELECT * FROM orders JOIN revenue USING (id)',
                        references: ['orders', 'revenue'],
                    },
                    {
                        nodeId: 'orders',
                        sourceType: QuerySourceType.SQL,
                        sql: 'SELECT 1',
                    },
                    {
                        nodeId: 'revenue',
                        sourceType: QuerySourceType.SEMANTIC_LAYER,
                        exploreName: 'payments',
                        dimensions: [],
                        metrics: [],
                    },
                ],
                context: QueryExecutionContext.MULTI_SOURCE_QUERY,
            });

            expect(results.queries.map((q) => q.nodeId)).toEqual(
                expect.arrayContaining(['orders', 'revenue', 'merged']),
            );
            // The merge query was submitted after its dependencies, with their
            // node ids resolved to real queryUuids
            expect(fakes.duckdbSource.submitQuery).toHaveBeenCalledWith(
                expect.objectContaining({
                    resolvedReferences: {
                        orders: 'orders-query-uuid',
                        revenue: 'revenue-query-uuid',
                    },
                }),
            );
            const mergeSubmission = results.queries.find(
                (q) => q.nodeId === 'merged',
            );
            expect(mergeSubmission?.queryUuid).toEqual('merged-query-uuid');
        });

        it.each(['__proto__', 'constructor', 'toString'])(
            'resolves %s node identifiers without inherited map values',
            async (nodeId) => {
                const fakes = createRegistryWithFakes();
                const { service } = createService(fakes.registry);

                await service.executeSourceQueries({
                    ...executionContext,
                    account,
                    projectUuid,
                    queries: [
                        {
                            nodeId: 'combined',
                            sourceType: QuerySourceType.DUCKDB,
                            sql: 'SELECT * FROM source',
                            references: [nodeId],
                        },
                        {
                            nodeId,
                            sourceType: QuerySourceType.SQL,
                            sql: 'SELECT 1',
                        },
                    ],
                    context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                });

                expect(fakes.sqlSource.submitQuery).toHaveBeenCalledWith(
                    expect.objectContaining({ plan: null }),
                );
                expect(fakes.duckdbSource.submitQuery).toHaveBeenCalledWith(
                    expect.objectContaining({ plan: null }),
                );
                const [{ resolvedReferences }] =
                    fakes.duckdbSource.submitQuery.mock.calls[0];
                expect(Object.hasOwn(resolvedReferences, nodeId)).toBe(true);
                expect(resolvedReferences[nodeId]).toBe(`${nodeId}-query-uuid`);
            },
        );

        it('hands every source the submission execution context and its own pivot', async () => {
            const fakes = createRegistryWithFakes();
            const { service } = createService(fakes.registry);
            const pivotConfiguration: PivotConfiguration = {
                indexColumn: {
                    reference: 'orders_status',
                    type: VizIndexType.CATEGORY,
                },
                valuesColumns: [
                    {
                        reference: 'orders_total',
                        aggregation: VizAggregationOptions.SUM,
                    },
                ],
                groupByColumns: undefined,
                sortBy: undefined,
            };

            await service.executeSourceQueries({
                account,
                projectUuid,
                context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                parameters: { region: 'EU' },
                userAttributeOverrides: { tenant: ['acme'] },
                intrinsicUserAttributeOverrides: null,
                invalidateCache: true,
                aiAttribution: null,
                queries: [
                    {
                        nodeId: 'orders',
                        sourceType: QuerySourceType.SEMANTIC_LAYER,
                        exploreName: 'orders',
                        dimensions: ['orders_status'],
                        metrics: ['orders_total'],
                        pivotConfiguration,
                    },
                    {
                        nodeId: 'summary',
                        sourceType: QuerySourceType.DUCKDB,
                        sql: 'SELECT * FROM orders',
                        references: ['orders'],
                    },
                ],
            });

            const sharedContext = {
                parameters: { region: 'EU' },
                userAttributeOverrides: { tenant: ['acme'] },
                invalidateCache: true,
            };
            expect(fakes.semanticLayerSource.submitQuery).toHaveBeenCalledWith(
                expect.objectContaining({
                    ...sharedContext,
                    pivotConfiguration,
                    plan: null,
                }),
            );
            // The pivot belongs to the node that declared it; nodes without
            // one get an explicit null, never the neighbour's pivot. A public
            // submission never carries an execution plan
            expect(fakes.duckdbSource.submitQuery).toHaveBeenCalledWith(
                expect.objectContaining({
                    ...sharedContext,
                    pivotConfiguration: null,
                    plan: null,
                }),
            );
        });

        it('refuses a pivot on a node that cannot pivot before submitting any node', async () => {
            const fakes = createRegistryWithFakes();
            const externalSource = createFakeSource(QuerySourceType.EXTERNAL);
            fakes.registry.register(externalSource);
            const { service } = createService(fakes.registry);

            await expect(
                service.executeSourceQueries({
                    ...executionContext,
                    account,
                    projectUuid,
                    context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                    queries: [
                        {
                            nodeId: 'orders',
                            sourceType: QuerySourceType.SEMANTIC_LAYER,
                            exploreName: 'orders',
                            dimensions: ['orders_status'],
                            metrics: ['orders_total'],
                        },
                        {
                            nodeId: 'payments',
                            sourceType: QuerySourceType.SEMANTIC_LAYER,
                            exploreName: 'payments',
                            dimensions: ['payments_status'],
                            metrics: ['payments_total'],
                        },
                        {
                            nodeId: 'attachment',
                            sourceType: QuerySourceType.EXTERNAL,
                            sql: 'SELECT * FROM sheet',
                            tables: ['sheet'],
                            pivotConfiguration: {
                                indexColumn: undefined,
                                valuesColumns: [],
                                groupByColumns: undefined,
                                sortBy: undefined,
                            },
                        },
                    ],
                }),
            ).rejects.toThrow(
                expect.objectContaining({
                    name: ParameterError.name,
                    message: expect.stringContaining('"attachment"'),
                }),
            );

            // Nothing ran: the legs never reached the warehouse
            expect(
                fakes.semanticLayerSource.submitQuery,
            ).not.toHaveBeenCalled();
            expect(externalSource.submitQuery).not.toHaveBeenCalled();
        });

        it('requires user attribute overrides on the submit contract', () => {
            const args: SubmitSourceQueryArgs = {
                account,
                projectUuid,
                context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                query: { sourceType: QuerySourceType.SQL, sql: 'SELECT 1' },
                resolvedReferences: {},
                submission: [],
                parameters: {},
                userAttributeOverrides: {},
                intrinsicUserAttributeOverrides: null,
                invalidateCache: false,
                pivotConfiguration: null,
                plan: null,
                dateZoom: null,
                authority: { kind: 'request' },
            };
            const { userAttributeOverrides, ...withoutOverrides } = args;
            // @ts-expect-error omitting the overrides is a compile error, not a silent default
            const rejected: SubmitSourceQueryArgs = withoutOverrides;
            expect(rejected).not.toHaveProperty('userAttributeOverrides');
            expect(userAttributeOverrides).toEqual({});
        });

        it('propagates submit failures as-is', async () => {
            const fakes = createRegistryWithFakes();
            fakes.sqlSource.submitQuery.mockRejectedValue(
                new Error('warehouse exploded'),
            );
            const { service } = createService(fakes.registry);

            await expect(
                service.executeSourceQueries({
                    ...executionContext,
                    account,
                    projectUuid,
                    queries: [
                        { sourceType: QuerySourceType.SQL, sql: 'SELECT 1' },
                    ],
                    context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                }),
            ).rejects.toThrow('warehouse exploded');
        });
    });

    describe('native queries on live sources', () => {
        const nativeQuery: SourceQuery = {
            sourceType: QuerySourceType.API,
            connectionUuid: '33333333-3333-4333-8333-333333333333',
            payload: { kind: 'query', query: 'SELECT Id FROM Account' },
        };
        const projectAdmin = fromSession(
            {
                ...defaultSessionUser,
                ability: new Ability<PossibleAbilities>([
                    { subject: 'Explore', action: ['manage'] },
                    { subject: 'Project', action: ['manage'] },
                ]),
            },
            'session-cookie',
        );
        const execute = (
            queries: SourceQuery[],
            caller: RegisteredAccount = account,
        ) => {
            const fakes = createRegistryWithFakes();
            const apiSource = createFakeSource(QuerySourceType.API);
            fakes.registry.register(apiSource);
            const { service } = createService(fakes.registry);
            return {
                fakes,
                apiSource,
                result: service.executeSourceQueries({
                    ...executionContext,
                    account: caller,
                    projectUuid,
                    queries,
                    context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                }),
            };
        };

        it('refuses a native query from a non-admin before submitting any node', async () => {
            const { result, fakes, apiSource } = execute([
                {
                    sourceType: QuerySourceType.SEMANTIC_LAYER,
                    exploreName: 'orders',
                    dimensions: [],
                    metrics: [],
                },
                nativeQuery,
            ]);

            await expect(result).rejects.toThrow(ForbiddenError);
            await expect(result).rejects.toThrow(
                'Native queries on live sources bypass Lightdash permissions',
            );
            expect(apiSource.submitQuery).not.toHaveBeenCalled();
            expect(
                fakes.semanticLayerSource.submitQuery,
            ).not.toHaveBeenCalled();
        });

        it('refuses a native query through internal submission after the owner is demoted', async () => {
            const fakes = createRegistryWithFakes();
            const apiSource = createFakeSource(QuerySourceType.API);
            fakes.registry.register(apiSource);
            const { service } = createService(fakes.registry);

            await expect(
                service.submitQueries({
                    ...executionContext,
                    account,
                    projectUuid,
                    queries: [nativeQuery],
                    context: QueryExecutionContext.AI,
                    plans: {},
                }),
            ).rejects.toThrow(
                'Native queries on live sources bypass Lightdash permissions',
            );
            expect(apiSource.submitQuery).not.toHaveBeenCalled();
        });

        it('checks native-query admin access as the viewer, not the embed writer', async () => {
            const fakes = createRegistryWithFakes();
            const apiSource = createFakeSource(QuerySourceType.API);
            fakes.registry.register(apiSource);
            const { service } = createService(fakes.registry);

            await expect(
                service.submitQueries({
                    ...executionContext,
                    account: projectAdmin,
                    accessAccount: account,
                    projectUuid,
                    queries: [nativeQuery],
                    context: QueryExecutionContext.AI,
                    plans: {},
                }),
            ).rejects.toThrow(
                'Native queries on live sources bypass Lightdash permissions',
            );
            expect(apiSource.submitQuery).not.toHaveBeenCalled();
        });

        it('runs a native query for a project admin', async () => {
            const { result, apiSource } = execute([nativeQuery], projectAdmin);

            await expect(result).resolves.toEqual({
                queries: [
                    expect.objectContaining({
                        sourceType: QuerySourceType.API,
                    }),
                ],
            });
            expect(apiSource.submitQuery).toHaveBeenCalledOnce();
        });

        it('leaves metric and SQL queries to non-admins', async () => {
            const { result } = execute([
                {
                    sourceType: QuerySourceType.SEMANTIC_LAYER,
                    exploreName: 'live_accounts',
                    dimensions: [],
                    metrics: [],
                },
                {
                    sourceType: QuerySourceType.SQL,
                    sql: 'SELECT * FROM live.accounts',
                },
            ]);

            await expect(result).resolves.toEqual({
                queries: [expect.anything(), expect.anything()],
            });
        });
    });

    describe('submitQueries', () => {
        const joinPlan: DuckdbQueryPlan = {
            columns: { mode: 'discover' },
            engine: 'scopedToReferencedResults',
            guard: null,
            referenceLabels: {},
        };
        const legAndJoin: SourceQuery[] = [
            {
                nodeId: 'orders',
                sourceType: QuerySourceType.SEMANTIC_LAYER,
                exploreName: 'orders',
                dimensions: ['orders_status'],
                metrics: ['orders_total'],
            },
            {
                nodeId: 'joined',
                sourceType: QuerySourceType.DUCKDB,
                sql: 'SELECT * FROM orders',
                references: ['orders'],
            },
        ];

        it('submits below the flag and ability gates and hands the named duckdb node its plan', async () => {
            const fakes = createRegistryWithFakes();
            const { service, mocks } = createService(fakes.registry);
            mocks.featureFlagModel.get.mockResolvedValue({ enabled: false });

            const results = await service.submitQueries({
                ...executionContext,
                account,
                projectUuid,
                queries: legAndJoin,
                context: QueryExecutionContext.EXPLORE,
                plans: { joined: joinPlan },
            });

            expect(results.queries.map((q) => q.nodeId)).toEqual([
                'orders',
                'joined',
            ]);
            expect(mocks.featureFlagModel.get).not.toHaveBeenCalled();
            expect(mocks.projectModel.getSummary).not.toHaveBeenCalled();
            expect(fakes.semanticLayerSource.submitQuery).toHaveBeenCalledWith(
                expect.objectContaining({ plan: null }),
            );
            expect(fakes.duckdbSource.submitQuery).toHaveBeenCalledWith(
                expect.objectContaining({
                    plan: joinPlan,
                    resolvedReferences: { orders: 'orders-query-uuid' },
                }),
            );
        });

        it('refuses a plan that names anything but a duckdb node before submitting any node', async () => {
            const fakes = createRegistryWithFakes();
            const { service } = createService(fakes.registry);

            await expect(
                service.submitQueries({
                    ...executionContext,
                    account,
                    projectUuid,
                    queries: legAndJoin,
                    context: QueryExecutionContext.EXPLORE,
                    plans: { orders: joinPlan },
                }),
            ).rejects.toThrow(UnexpectedServerError);
            expect(
                fakes.semanticLayerSource.submitQuery,
            ).not.toHaveBeenCalled();
            expect(fakes.duckdbSource.submitQuery).not.toHaveBeenCalled();
        });
    });

    describe('getSourceQueryStatuses', () => {
        it('refuses protected status and error before emitting a batch', async () => {
            const { service, mocks, assertCanReadStoredResults } =
                createService(createRegistryWithFakes().registry);
            mocks.queryHistoryModel.get.mockResolvedValue({
                queryUuid: 'protected',
                status: QueryHistoryStatus.ERROR,
                requestParameters: {
                    agentConnectionExecution: { grantUuid: 'grant' },
                },
            });
            assertCanReadStoredResults.mockRejectedValue(new ForbiddenError());
            const emit = vi.fn();
            await expect(
                service
                    .getSourceQueryStatuses(account, projectUuid, ['protected'])
                    .then(emit),
            ).rejects.toThrow(ForbiddenError);
            expect(assertCanReadStoredResults).toHaveBeenCalledOnce();
            expect(emit).not.toHaveBeenCalled();
        });

        it.each([false, true])(
            'ordinary polling retains lost-access statuses with identity=%s',
            async (enabled) => {
                const { service, mocks, assertCanReadStoredResults } =
                    createService(createRegistryWithFakes().registry);
                mocks.featureFlagModel.get.mockImplementation(
                    async ({ featureFlagId }) => ({
                        enabled:
                            featureFlagId === FeatureFlags.AgentIdentity
                                ? enabled
                                : true,
                    }),
                );
                assertCanReadStoredResults.mockRejectedValue(
                    new ForbiddenError(
                        'content or credentials no longer accessible',
                    ),
                );
                const uuids = [
                    'lost-chart',
                    'lost-dashboard',
                    'lost-attachment',
                    'expired-results',
                    'missing-ancestor',
                    'expired-account',
                ];
                mocks.queryHistoryModel.get.mockImplementation(
                    async (queryUuid) => ({
                        queryUuid,
                        status: QueryHistoryStatus.ERROR,
                        error: 'original error',
                        agentIdentity: null,
                        requestParameters: {},
                    }),
                );
                const result = await service.getSourceQueryStatuses(
                    account,
                    projectUuid,
                    uuids,
                );
                expect(result.statuses.map((row) => row.queryUuid)).toEqual(
                    uuids,
                );
                expect(
                    result.statuses.every(
                        (row) => row.error === 'original error',
                    ),
                ).toBe(true);
                expect(assertCanReadStoredResults).not.toHaveBeenCalled();
                expect(mocks.featureFlagModel.get).not.toHaveBeenCalledWith(
                    expect.objectContaining({
                        featureFlagId: FeatureFlags.AgentIdentity,
                    }),
                );
                Object.assign(service, { getAsyncQueryService: undefined });
                await expect(
                    service.getSourceQueryStatuses(account, projectUuid, [
                        'no-getter',
                    ]),
                ).resolves.toMatchObject({
                    statuses: [{ queryUuid: 'no-getter' }],
                });
            },
        );

        it.each([
            ['a tile', 'dashboard-uuid', 'tile-uuid'],
            ['outside a dashboard', null, null],
        ])(
            'refuses the status of a composer chart node run from %s once its reader cannot view the chart',
            async (_where, dashboardUuid, tileUuid) => {
                const { service, mocks, assertCanReadStoredResults } =
                    createService(createRegistryWithFakes().registry);
                const row = {
                    queryUuid: 'composer-node',
                    status: QueryHistoryStatus.READY,
                    error: null,
                    requestParameters: {
                        composerChartSource: {
                            composerChartUuid: 'composer-chart-uuid',
                            dashboardUuid,
                            tileUuid,
                        },
                    },
                };
                mocks.queryHistoryModel.get.mockResolvedValue(row);

                await service.getSourceQueryStatuses(account, projectUuid, [
                    row.queryUuid,
                ]);
                expect(assertCanReadStoredResults).toHaveBeenCalledWith(
                    account,
                    projectUuid,
                    row,
                );

                assertCanReadStoredResults.mockRejectedValue(
                    new ForbiddenError(),
                );
                await expect(
                    service.getSourceQueryStatuses(account, projectUuid, [
                        row.queryUuid,
                    ]),
                ).rejects.toThrow(ForbiddenError);
            },
        );

        it('polls composer chart nodes with compose-sql-runner off, and nothing else', async () => {
            const { service, mocks } = createService(
                createRegistryWithFakes().registry,
            );
            mocks.featureFlagModel.get.mockResolvedValue({ enabled: false });
            const stamped = {
                queryUuid: 'composer-node',
                status: QueryHistoryStatus.READY,
                error: null,
                requestParameters: {
                    composerChartSource: {
                        composerChartUuid: 'composer-chart-uuid',
                        dashboardUuid: 'dashboard-uuid',
                        tileUuid: 'tile-uuid',
                    },
                },
            };
            mocks.queryHistoryModel.get.mockImplementation(async (queryUuid) =>
                queryUuid === stamped.queryUuid
                    ? stamped
                    : { ...stamped, queryUuid, requestParameters: {} },
            );

            await expect(
                service.getSourceQueryStatuses(account, projectUuid, [
                    stamped.queryUuid,
                ]),
            ).resolves.toMatchObject({
                statuses: [{ queryUuid: stamped.queryUuid }],
            });
            await expect(
                service.getSourceQueryStatuses(account, projectUuid, [
                    stamped.queryUuid,
                    'unbound-node',
                ]),
            ).rejects.toThrow('Multi-source queries are not enabled');
        });

        it('rechecks a connection result after the slowest history finishes', async () => {
            const { service, mocks, assertCanReadStoredResults } =
                createService(createRegistryWithFakes().registry);
            let resolveSlow: (value: unknown) => void = () => {};
            const slow = new Promise((resolve) => {
                resolveSlow = resolve;
            });
            let fastChecked = false;
            let revoked = false;
            const row = (queryUuid: string) => ({
                queryUuid,
                status: QueryHistoryStatus.READY,
                error: null,
                requestParameters: {
                    agentConnectionExecution: { grantUuid: 'grant' },
                },
            });
            mocks.queryHistoryModel.get.mockImplementation(
                async (queryUuid: string) =>
                    queryUuid === 'slow' ? slow : row(queryUuid),
            );
            assertCanReadStoredResults.mockImplementation(
                async (_account, _project, history) => {
                    if (history.queryUuid === 'fast') {
                        fastChecked = true;
                        if (revoked) throw new ForbiddenError('revoked');
                    }
                },
            );
            const result = service.getSourceQueryStatuses(
                account,
                projectUuid,
                ['fast', 'slow'],
            );
            await vi.waitFor(() => expect(fastChecked).toBe(true));
            revoked = true;
            resolveSlow(row('slow'));
            await expect(result).rejects.toThrow('revoked');
        });

        it('returns the standard status, row count and result columns per query uuid', async () => {
            const fakes = createRegistryWithFakes();
            const { service, mocks } = createService(fakes.registry);
            const columns = {
                total: { reference: 'total', type: DimensionType.NUMBER },
            };
            mocks.queryHistoryModel.get.mockImplementation(
                async (queryUuid: string) => ({
                    queryUuid,
                    status:
                        queryUuid === 'failed-uuid'
                            ? QueryHistoryStatus.ERROR
                            : QueryHistoryStatus.READY,
                    error: queryUuid === 'failed-uuid' ? 'boom' : null,
                    totalRowCount: queryUuid === 'failed-uuid' ? null : 42,
                    warehouseExecutionTimeMs:
                        queryUuid === 'failed-uuid' ? null : 120,
                    columns: queryUuid === 'failed-uuid' ? null : columns,
                }),
            );

            const results = await service.getSourceQueryStatuses(
                account,
                projectUuid,
                ['ok-uuid', 'failed-uuid'],
            );

            expect(results.statuses).toEqual([
                {
                    queryUuid: 'ok-uuid',
                    status: QueryHistoryStatus.READY,
                    error: null,
                    totalRowCount: 42,
                    warehouseExecutionTimeMs: 120,
                    columns,
                },
                {
                    queryUuid: 'failed-uuid',
                    status: QueryHistoryStatus.ERROR,
                    error: 'boom',
                    totalRowCount: null,
                    warehouseExecutionTimeMs: null,
                    columns: null,
                },
            ]);
        });

        it('rejects an empty uuid list', async () => {
            const fakes = createRegistryWithFakes();
            const { service } = createService(fakes.registry);
            await expect(
                service.getSourceQueryStatuses(account, projectUuid, []),
            ).rejects.toThrow(ParameterError);
        });
    });
});

/**
 * The composer interface contract: a pipeline whose terminal node is a
 * semantic-layer query resolves to that metric query's own result set — it
 * is never wrapped in a DuckDB `SELECT *`, which would remove the column
 * metadata the metric path persists at query-write time. DuckDB nodes read
 * upstream results by reference and produce their own columns; no metadata
 * is carried through.
 */
describe('python query source gating', () => {
    const createRegistry = (
        lightdashConfig = lightdashConfigWithAppRuntimeMock,
    ) => {
        const fakes = createRegistryWithFakes();
        const executeAsyncPythonQuery = vi
            .fn()
            .mockResolvedValue({ queryUuid: 'python-query-uuid' });
        fakes.registry.register(
            new PythonQuerySource({
                asyncQueryService: { executeAsyncPythonQuery },
                lightdashConfig,
            }),
        );
        return { ...fakes, executeAsyncPythonQuery };
    };
    const pipeline: SourceQuery[] = [
        { nodeId: 'orders', sourceType: QuerySourceType.SQL, sql: 'SELECT 1' },
        {
            nodeId: 'forecast',
            sourceType: QuerySourceType.PYTHON,
            code: 'def run(inputs, params):\n    return inputs["orders"]',
            references: ['orders'],
        },
    ];

    it('submits a python node after the nodes it references', async () => {
        const { registry, executeAsyncPythonQuery } = createRegistry();
        const { service } = createService(registry);

        const results = await service.executeSourceQueries({
            ...executionContext,
            account,
            projectUuid,
            queries: [...pipeline].reverse(),
            context: QueryExecutionContext.AI,
        });

        expect(results.queries.map((query) => query.nodeId)).toEqual([
            'orders',
            'forecast',
        ]);
        expect(executeAsyncPythonQuery).toHaveBeenCalledWith(
            expect.objectContaining({
                references: { orders: 'orders-query-uuid' },
            }),
        );
    });

    it('hides python without a configured sandbox and refuses its nodes', async () => {
        // The default mock selects e2b without an API key
        const { registry, executeAsyncPythonQuery, sqlSource } =
            createRegistry(lightdashConfigMock);
        const { service } = createService(registry);

        const { sources } = await service.listSources(account, projectUuid);
        expect(sources.map(({ sourceType }) => sourceType)).not.toContain(
            QuerySourceType.PYTHON,
        );
        await expect(
            service.executeSourceQueries({
                ...executionContext,
                account,
                projectUuid,
                queries: pipeline,
                context: QueryExecutionContext.AI,
            }),
        ).rejects.toThrow(
            `python queries are unavailable: ${AppRuntimeConfigErrors.e2bApiKey}`,
        );
        expect(sqlSource.submitQuery).not.toHaveBeenCalled();
        expect(executeAsyncPythonQuery).not.toHaveBeenCalled();
    });
});

describe('composer pipelines return the standard results interface', () => {
    const createRealSources = () => {
        const asyncQueryService = {
            executeAsyncSqlQuery: vi.fn().mockResolvedValue({
                queryUuid: 'sql-query-uuid',
                cacheMetadata: { cacheHit: false },
            }),
            executeAsyncMetricQuery: vi.fn().mockResolvedValue({
                queryUuid: 'metric-query-uuid',
                cacheMetadata: { cacheHit: true },
            }),
            executeAsyncComposeSqlQuery: vi.fn().mockResolvedValue({
                queryUuid: 'compose-query-uuid',
                cacheMetadata: { cacheHit: false },
            }),
            executeAsyncDuckdbSourceQuery: vi.fn().mockResolvedValue({
                queryUuid: 'planned-query-uuid',
            }),
        };
        const registry = new QuerySourceRegistry();
        registry.register(
            new SemanticLayerQuerySource({
                asyncQueryService:
                    asyncQueryService as unknown as AsyncQueryService,
                projectService: {} as ProjectService,
            }),
        );
        registry.register(
            new DuckdbQuerySource({
                asyncQueryService:
                    asyncQueryService as unknown as AsyncQueryService,
            }),
        );
        registry.register(
            new SqlQuerySource({
                asyncQueryService:
                    asyncQueryService as unknown as AsyncQueryService,
                projectService: {} as ProjectService,
            }),
        );
        return { registry, asyncQueryService };
    };

    it.each([QuerySurface.SLACK, QuerySurface.API])(
        'carries %s through all composer source adapters',
        async (querySurface) => {
            const { registry, asyncQueryService } = createRealSources();
            const { service } = createService(registry);
            await service.executeSourceQueries({
                ...executionContext,
                account,
                projectUuid,
                context: QueryExecutionContext.AI,
                querySurface,
                queries: [
                    {
                        nodeId: 'sql',
                        sourceType: QuerySourceType.SQL,
                        sql: 'select 1',
                    },
                    {
                        nodeId: 'metric',
                        sourceType: QuerySourceType.SEMANTIC_LAYER,
                        exploreName: 'orders',
                        dimensions: [],
                        metrics: [],
                    },
                    {
                        nodeId: 'compose',
                        sourceType: QuerySourceType.DUCKDB,
                        sql: 'select * from metric',
                        references: ['metric'],
                    },
                ],
            });
            for (const execute of [
                asyncQueryService.executeAsyncSqlQuery,
                asyncQueryService.executeAsyncMetricQuery,
                asyncQueryService.executeAsyncComposeSqlQuery,
            ]) {
                expect(execute).toHaveBeenCalledExactlyOnceWith(
                    expect.objectContaining({
                        context: QueryExecutionContext.AI,
                        querySurface,
                    }),
                );
            }
        },
    );

    it('keeps one trusted scope through semantic and planned DuckDB nodes and ignores a forged actor', async () => {
        const agentActor = {
            surface: AgentActorSurface.IN_APP_AGENT,
            clientId: 'lightdash-chat',
            agentUuid: 'artifact-agent',
        };
        const plan: DuckdbQueryPlan = {
            columns: { mode: 'discover' },
            engine: 'scopedToReferencedResults',
            guard: null,
            referenceLabels: {},
        };
        const { registry, asyncQueryService } = createRealSources();
        const { service } = createService(registry);
        const scope = createAgentExecutionContext({
            account,
            surface: AgentActorSurface.IN_APP_AGENT,
            clientId: 'lightdash-chat',
            agentUuid: 'trusted-artifact-agent',
            agentIdentityEnabled: true,
        });
        const claims: unknown[] = [];
        asyncQueryService.executeAsyncMetricQuery.mockImplementation(
            async () => {
                claims.push(agentExecutionContext.getStore()?.claim);
                return {
                    queryUuid: 'metric-query-uuid',
                    cacheMetadata: { cacheHit: true },
                };
            },
        );
        asyncQueryService.executeAsyncDuckdbSourceQuery.mockImplementation(
            async () => {
                claims.push(agentExecutionContext.getStore()?.claim);
                return { queryUuid: 'planned-query-uuid' };
            },
        );
        await agentExecutionContext.run(scope, () =>
            service.submitQueries({
                ...executionContext,
                account,
                projectUuid,
                context: QueryExecutionContext.AI,
                querySurface: QuerySurface.APP,
                ...{ agentActor },
                queries: [
                    {
                        nodeId: 'metric',
                        sourceType: QuerySourceType.SEMANTIC_LAYER,
                        exploreName: 'orders',
                        dimensions: [],
                        metrics: [],
                    },
                    {
                        nodeId: 'join',
                        sourceType: QuerySourceType.DUCKDB,
                        sql: 'select * from metric',
                        references: ['metric'],
                    },
                ],
                plans: { join: plan },
            }),
        );
        expect(
            asyncQueryService.executeAsyncMetricQuery,
        ).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ context: QueryExecutionContext.AI }),
        );
        expect(
            asyncQueryService.executeAsyncDuckdbSourceQuery,
        ).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                plan,
                references: { metric: 'metric-query-uuid' },
            }),
        );
        expect(claims).toEqual([scope.claim, scope.claim]);
        expect(agentExecutionContext.getStore()).toBeUndefined();
        expect(
            asyncQueryService.executeAsyncMetricQuery.mock.calls[0][0],
        ).not.toHaveProperty('agentActor');
        expect(
            asyncQueryService.executeAsyncDuckdbSourceQuery.mock.calls[0][0],
        ).not.toHaveProperty('agentActor');
        expect(
            asyncQueryService.executeAsyncComposeSqlQuery,
        ).not.toHaveBeenCalled();
        expect(asyncQueryService.executeAsyncSqlQuery).not.toHaveBeenCalled();
    });

    it("runs a semantic-layer node with its own parameter values over the submission's", async () => {
        const { registry, asyncQueryService } = createRealSources();
        const { service } = createService(registry);

        await service.executeSourceQueries({
            ...executionContext,
            account,
            projectUuid,
            context: QueryExecutionContext.AI,
            parameters: { region: 'EU', currency: 'USD' },
            queries: [
                {
                    nodeId: 'metric',
                    sourceType: QuerySourceType.SEMANTIC_LAYER,
                    exploreName: 'orders',
                    dimensions: [],
                    metrics: [],
                    parameters: { region: 'US' },
                },
            ],
        });

        expect(
            asyncQueryService.executeAsyncMetricQuery,
        ).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                parameters: { region: 'US', currency: 'USD' },
            }),
        );
    });

    it('resolves a single-node semantic-layer pipeline to the metric query itself, without a DuckDB wrapper', async () => {
        const { registry, asyncQueryService } = createRealSources();
        const { service } = createService(registry);

        const result = await service.executeSourceQueries({
            ...executionContext,
            account,
            projectUuid,
            context: QueryExecutionContext.MULTI_SOURCE_QUERY,
            queries: [
                {
                    sourceType: QuerySourceType.SEMANTIC_LAYER,
                    exploreName: 'orders',
                    dimensions: ['orders_status'],
                    metrics: ['orders_total_revenue'],
                },
            ],
        });

        // The submission's queryUuid is the metric query's own uuid — results
        // are served from that query's history row, which carries the column
        // metadata the metric execution path persists.
        expect(result.queries).toHaveLength(1);
        expect(result.queries[0].queryUuid).toEqual('metric-query-uuid');
        expect(asyncQueryService.executeAsyncMetricQuery).toHaveBeenCalledTimes(
            1,
        );
        expect(asyncQueryService.executeAsyncMetricQuery).toHaveBeenCalledWith(
            expect.objectContaining({
                metricQuery: expect.objectContaining({
                    exploreName: 'orders',
                    dimensions: ['orders_status'],
                    metrics: ['orders_total_revenue'],
                }),
            }),
        );
        // The query is not wrapped in a DuckDB SELECT *; the compose engine
        // is not involved.
        expect(
            asyncQueryService.executeAsyncComposeSqlQuery,
        ).not.toHaveBeenCalled();
    });

    it('runs a DuckDB node as its own compose query that reads the metric result by reference', async () => {
        const { registry, asyncQueryService } = createRealSources();
        const { service } = createService(registry);

        const result = await service.executeSourceQueries({
            ...executionContext,
            account,
            projectUuid,
            context: QueryExecutionContext.MULTI_SOURCE_QUERY,
            queries: [
                {
                    sourceType: QuerySourceType.SEMANTIC_LAYER,
                    nodeId: 'orders',
                    exploreName: 'orders',
                    dimensions: ['orders_status'],
                    metrics: ['orders_total_revenue'],
                },
                {
                    sourceType: QuerySourceType.DUCKDB,
                    nodeId: 'summary',
                    sql: 'SELECT sum(orders_total_revenue) AS revenue FROM orders',
                    references: ['orders'],
                },
            ],
        });

        // The semantic-layer node still resolves to its own result set.
        const bySourceType = Object.fromEntries(
            result.queries.map((submission) => [
                submission.sourceType,
                submission.queryUuid,
            ]),
        );
        expect(bySourceType[QuerySourceType.SEMANTIC_LAYER]).toEqual(
            'metric-query-uuid',
        );
        // The DuckDB node runs as a separate compose query that reads the
        // metric result by queryUuid reference.
        expect(bySourceType[QuerySourceType.DUCKDB]).toEqual(
            'compose-query-uuid',
        );
        expect(
            asyncQueryService.executeAsyncComposeSqlQuery,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                references: { orders: 'metric-query-uuid' },
            }),
        );
    });

    it('runs a planned DuckDB node on the execution tail, never the gated compose SQL path', async () => {
        const { registry, asyncQueryService } = createRealSources();
        const { service } = createService(registry);
        const plan: DuckdbQueryPlan = {
            columns: { mode: 'discover' },
            engine: 'scopedToReferencedResults',
            guard: null,
            referenceLabels: {},
        };

        const result = await service.submitQueries({
            ...executionContext,
            account,
            projectUuid,
            context: QueryExecutionContext.EXPLORE,
            queries: [
                {
                    sourceType: QuerySourceType.SEMANTIC_LAYER,
                    nodeId: 'orders',
                    exploreName: 'orders',
                    dimensions: ['orders_status'],
                    metrics: ['orders_total_revenue'],
                },
                {
                    sourceType: QuerySourceType.DUCKDB,
                    nodeId: 'joined',
                    sql: 'SELECT * FROM orders',
                    references: ['orders'],
                },
            ],
            plans: { joined: plan },
        });

        expect(
            result.queries.find((q) => q.nodeId === 'joined')?.queryUuid,
        ).toEqual('planned-query-uuid');
        // The leg's cache hit is reported; a DuckDB run never is one
        expect(result.queries.map((q) => [q.nodeId, q.cacheHit])).toEqual([
            ['orders', true],
            ['joined', false],
        ]);
        expect(
            asyncQueryService.executeAsyncComposeSqlQuery,
        ).not.toHaveBeenCalled();
        expect(
            asyncQueryService.executeAsyncDuckdbSourceQuery,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                references: { orders: 'metric-query-uuid' },
                plan,
            }),
        );
    });

    it('hands a DuckDB node its pivot: a planned one for the plan to compose, a public one to the compose path', async () => {
        const { registry, asyncQueryService } = createRealSources();
        const { service } = createService(registry);
        const pivotConfiguration: PivotConfiguration = {
            indexColumn: {
                reference: 'orders_status',
                type: VizIndexType.CATEGORY,
            },
            valuesColumns: [
                {
                    reference: 'orders_total_revenue',
                    aggregation: VizAggregationOptions.SUM,
                },
            ],
            groupByColumns: undefined,
            sortBy: undefined,
        };
        const joinNode: SourceQuery = {
            sourceType: QuerySourceType.DUCKDB,
            nodeId: 'joined',
            sql: 'SELECT * FROM orders',
            references: { orders: '123e4567-e89b-12d3-a456-426614174000' },
            pivotConfiguration,
        };
        const plan: DuckdbQueryPlan = {
            columns: {
                mode: 'supplied',
                compose: () => ({}) as unknown as QueryComposer,
                originalColumns: {},
                requestParameters: {
                    context: QueryExecutionContext.EXPLORE,
                    sql: 'SELECT * FROM orders',
                },
            },
            engine: 'scopedToReferencedResults',
            guard: null,
            referenceLabels: {},
        };

        await service.submitQueries({
            ...executionContext,
            account,
            projectUuid,
            context: QueryExecutionContext.EXPLORE,
            queries: [joinNode],
            plans: { joined: plan },
        });
        expect(
            asyncQueryService.executeAsyncDuckdbSourceQuery,
        ).toHaveBeenCalledWith(expect.objectContaining({ pivotConfiguration }));

        const submitted = await service.executeSourceQueries({
            ...executionContext,
            account,
            projectUuid,
            context: QueryExecutionContext.MULTI_SOURCE_QUERY,
            queries: [joinNode],
        });
        expect(submitted.queries).toEqual([
            {
                nodeId: 'joined',
                sourceType: QuerySourceType.DUCKDB,
                queryUuid: 'compose-query-uuid',
            },
        ]);
        expect(
            asyncQueryService.executeAsyncComposeSqlQuery,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                references: { orders: '123e4567-e89b-12d3-a456-426614174000' },
                pivotConfiguration,
            }),
        );
    });

    it("resolves a supplied column's provenance from a node id to that node's queryUuid", async () => {
        const { registry, asyncQueryService } = createRealSources();
        const { service } = createService(registry);
        const column = (sourceQueryUuid: string) => ({
            reference: 'orders_total_revenue',
            type: DimensionType.NUMBER,
            provenance: { fieldId: 'orders_total_revenue', sourceQueryUuid },
        });
        const plan: DuckdbQueryPlan = {
            columns: {
                mode: 'supplied',
                compose: () => ({}) as unknown as QueryComposer,
                originalColumns: { orders_total_revenue: column('orders') },
                requestParameters: {
                    context: QueryExecutionContext.EXPLORE,
                    sql: 'SELECT * FROM orders',
                },
            },
            engine: 'scopedToReferencedResults',
            guard: null,
            referenceLabels: {},
        };

        await service.submitQueries({
            ...executionContext,
            account,
            projectUuid,
            context: QueryExecutionContext.EXPLORE,
            queries: [
                {
                    sourceType: QuerySourceType.SEMANTIC_LAYER,
                    nodeId: 'orders',
                    exploreName: 'orders',
                    dimensions: [],
                    metrics: ['orders_total_revenue'],
                },
                {
                    sourceType: QuerySourceType.DUCKDB,
                    nodeId: 'joined',
                    sql: 'SELECT * FROM orders',
                    references: ['orders'],
                },
            ],
            plans: { joined: plan },
        });

        const submitted = (
            asyncQueryService.executeAsyncDuckdbSourceQuery as Mock
        ).mock.calls[0][0];
        expect(submitted.plan.columns.originalColumns).toEqual({
            orders_total_revenue: column('metric-query-uuid'),
        });
        // The caller's plan is not mutated
        expect(
            plan.columns.mode === 'supplied' && plan.columns.originalColumns,
        ).toEqual({ orders_total_revenue: column('orders') });
    });

    it('hands a DuckDB node its parameters and cache control', async () => {
        const { registry, asyncQueryService } = createRealSources();
        const { service } = createService(registry);
        const duckdbNode: SourceQuery = {
            sourceType: QuerySourceType.DUCKDB,
            nodeId: 'summary',
            sql: 'SELECT * FROM t WHERE region = ${ld.parameters.region}',
            references: { t: '123e4567-e89b-12d3-a456-426614174000' },
        };

        await service.executeSourceQueries({
            account,
            projectUuid,
            context: QueryExecutionContext.MULTI_SOURCE_QUERY,
            parameters: { region: 'EU' },
            userAttributeOverrides: {},
            intrinsicUserAttributeOverrides: null,
            invalidateCache: true,
            aiAttribution: null,
            queries: [duckdbNode],
        });
        expect(
            asyncQueryService.executeAsyncComposeSqlQuery,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                parameters: { region: 'EU' },
                invalidateCache: true,
                pivotConfiguration: undefined,
            }),
        );
    });
});

describe('bound grant SQL source effects', () => {
    const sqlSourceTypes = [
        QuerySourceType.SQL,
        QuerySourceType.DUCKDB,
        QuerySourceType.EXTERNAL,
        QuerySourceType.API,
    ] as const;
    const cases = [1, 2].flatMap((version) =>
        [false, true].flatMap((managed) =>
            sqlSourceTypes.map((sourceType) => ({
                managed,
                sourceType,
                version,
            })),
        ),
    );
    it.each(cases)(
        'checks v$version $sourceType before the managed=$managed return',
        async ({ managed, sourceType, version }) => {
            const { registry, sqlSource } = createRegistryWithFakes();
            const { service, mocks } = createService(registry);
            mocks.permissions.loadRequest.mockResolvedValue({
                enforcementMode: managed ? 'restricted' : 'off',
            });
            if (
                sourceType === QuerySourceType.EXTERNAL ||
                sourceType === QuerySourceType.API
            )
                registry.register(createFakeSource(sourceType));
            const grant =
                version === 1
                    ? grantFixture()
                    : projectGrantFixture({
                          [projectUuid]: [AgentCapability.Query],
                          [otherProjectUuid]: [AgentCapability.RawSql],
                      });
            const bound = fromOauth(
                sourceType === QuerySourceType.API
                    ? {
                          ...defaultSessionUser,
                          ability: new Ability<PossibleAbilities>([
                              { subject: 'Project', action: ['manage'] },
                          ]),
                      }
                    : defaultSessionUser,
                { accessToken: 'token', client: { id: grant.clientId } },
                null,
                { ...grant, revision: grant.grantRevision },
            );
            const sourceQueries: Record<
                (typeof sqlSourceTypes)[number],
                SourceQuery
            > = {
                [QuerySourceType.SQL]: {
                    sourceType: QuerySourceType.SQL,
                    sql: 'select 1',
                },
                [QuerySourceType.DUCKDB]: {
                    sourceType: QuerySourceType.DUCKDB,
                    sql: 'select * from result',
                    references: ['22222222-2222-4222-8222-222222222222'],
                },
                [QuerySourceType.EXTERNAL]: {
                    sourceType: QuerySourceType.EXTERNAL,
                    sql: 'select * from result',
                    tables: ['22222222-2222-4222-8222-222222222222'],
                },
                [QuerySourceType.API]: {
                    sourceType: QuerySourceType.API,
                    connectionUuid: '33333333-3333-4333-8333-333333333333',
                    payload: { kind: 'query', query: 'select 1' },
                },
            };
            const args = {
                ...executionContext,
                account: bound,
                projectUuid,
                queries: [sourceQueries[sourceType]],
                context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                plans: {},
            };
            await expect(service.submitQueries(args)).rejects.toThrow('SQL');
            expect(registry.get(sourceType).submitQuery).not.toHaveBeenCalled();
            expect(mocks.permissions.loadRequest).not.toHaveBeenCalled();
            await expect(
                service.scanSchema(bound, projectUuid, QuerySourceType.SQL),
            ).rejects.toThrow('SQL');
            expect(sqlSource.scanSchema).not.toHaveBeenCalled();
            if (version === 1)
                bound.authentication.agentConnectionGrant!.approvedCapabilities.push(
                    AgentCapability.RawSql,
                );
            else
                Object.assign(
                    bound.authentication.agentConnectionGrant!,
                    projectGrantFixture({
                        [projectUuid]: [
                            AgentCapability.Query,
                            AgentCapability.RawSql,
                        ],
                        [otherProjectUuid]: [],
                    }),
                );
            await expect(service.submitQueries(args)).resolves.toBeDefined();
            await expect(
                service.scanSchema(bound, projectUuid, QuerySourceType.SQL),
            ).resolves.toBeDefined();
        },
    );
});

it('requires Raw SQL for a native API query from an unbound OAuth agent', async () => {
    const { registry } = createRegistryWithFakes();
    const apiSource = createFakeSource(QuerySourceType.API);
    registry.register(apiSource);
    const { service, mocks } = createService(registry);
    mocks.permissions.loadRequest.mockResolvedValue({
        enforcementMode: 'restricted',
    });
    mocks.permissions.assertOperationWithRequest.mockRejectedValue(
        new ForbiddenError('Raw SQL disabled'),
    );
    const agent = fromOauth(
        {
            ...defaultSessionUser,
            ability: new Ability<PossibleAbilities>([
                { subject: 'Explore', action: ['manage'] },
                { subject: 'Project', action: ['manage'] },
            ]),
        },
        { accessToken: 'token', client: { id: 'client' } },
    );
    const args = {
        ...executionContext,
        account: agent,
        projectUuid,
        queries: [
            {
                sourceType: QuerySourceType.API,
                connectionUuid: '33333333-3333-4333-8333-333333333333',
                payload: { kind: 'query', query: 'select 1' },
            } satisfies SourceQuery,
        ],
        context: QueryExecutionContext.MULTI_SOURCE_QUERY,
    };

    await expect(service.executeSourceQueries(args)).rejects.toThrow(
        'Raw SQL disabled',
    );
    expect(apiSource.submitQuery).not.toHaveBeenCalled();

    mocks.permissions.assertOperationWithRequest.mockResolvedValue(undefined);
    await expect(service.executeSourceQueries(args)).resolves.toBeDefined();
    expect(apiSource.submitQuery).toHaveBeenCalledOnce();
});

it.each(['duckdb', 'external', 'pipeline'] as const)(
    'preserves unbound managed OAuth source dispatch: %s',
    async (kind) => {
        const { registry } = createRegistryWithFakes();
        registry.register(createFakeSource(QuerySourceType.EXTERNAL));
        const { service, mocks } = createService(registry);
        mocks.permissions.loadRequest.mockResolvedValue({
            enforcementMode: 'restricted',
        });
        mocks.permissions.assertOperationWithRequest.mockRejectedValue(
            new ForbiddenError('Raw SQL disabled'),
        );
        const unbound = fromOauth(defaultSessionUser, {
            accessToken: 'token',
            client: { id: 'client' },
        });
        const queries: SourceQuery[] =
            kind === 'external'
                ? [
                      {
                          sourceType: QuerySourceType.EXTERNAL,
                          sql: 'select 1',
                          tables: [],
                      },
                  ]
                : [
                      ...(kind === 'pipeline'
                          ? [
                                {
                                    sourceType: QuerySourceType.SEMANTIC_LAYER,
                                    nodeId: 'semantic',
                                    exploreName: 'orders',
                                    dimensions: [],
                                    metrics: [],
                                } satisfies SourceQuery,
                            ]
                          : []),
                      {
                          sourceType: QuerySourceType.DUCKDB,
                          sql: 'select * from result',
                          references: [
                              kind === 'pipeline'
                                  ? 'semantic'
                                  : '22222222-2222-4222-8222-222222222222',
                          ],
                      },
                  ];
        await expect(
            service.submitQueries({
                ...executionContext,
                account: unbound,
                projectUuid,
                queries,
                context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                plans: {},
            }),
        ).resolves.toBeDefined();
        expect(mocks.permissions.loadRequest).not.toHaveBeenCalled();
        expect(
            mocks.permissions.assertOperationWithRequest,
        ).not.toHaveBeenCalled();
        for (const query of queries)
            expect(
                registry.get(query.sourceType).submitQuery,
            ).toHaveBeenCalledOnce();
        await expect(
            service.submitQueries({
                ...executionContext,
                account: unbound,
                projectUuid,
                queries: [{ sourceType: QuerySourceType.SQL, sql: 'select 1' }],
                context: QueryExecutionContext.MULTI_SOURCE_QUERY,
                plans: {},
            }),
        ).rejects.toThrow('Raw SQL disabled');
    },
);

describe('composer bound run', () => {
    const storedNodes: ComposerChartPipelineNode[] = [
        {
            sourceType: QuerySourceType.SEMANTIC_LAYER,
            nodeId: 'orders',
            title: 'Orders',
            exploreName: 'orders',
            dimensions: ['orders_status'],
            metrics: [],
        },
        {
            sourceType: QuerySourceType.SEMANTIC_LAYER,
            nodeId: 'payments',
            title: 'Payments',
            exploreName: 'payments',
            dimensions: ['payments_status'],
            metrics: [],
        },
        {
            sourceType: QuerySourceType.SQL,
            nodeId: 'raw',
            title: 'Raw',
            sql: 'select 1 as n',
        },
        {
            sourceType: QuerySourceType.DUCKDB,
            nodeId: 'joined',
            title: 'Joined',
            sql: 'select * from orders, raw',
            references: ['orders', 'raw'],
        },
        {
            sourceType: QuerySourceType.PYTHON,
            nodeId: 'forecast',
            title: 'Forecast',
            code: 'def run(inputs, params):\n    return inputs["joined"]',
            references: ['joined'],
        },
        {
            sourceType: QuerySourceType.MERGE,
            nodeId: 'merged',
            title: 'Merged',
            sources: [{ nodeId: 'orders' }, { nodeId: 'payments' }],
            joinKey: [],
            joinType: MergeJoinType.FULL,
        },
    ];
    const bindingFor = (viewer: RegisteredAccount) =>
        ComposerRunBinding.forAuthorizedViewer({
            account: viewer,
            chart: {
                uuid: 'composer-chart-uuid',
                projectUuid,
                owner: { type: 'dashboard', dashboardUuid: 'dashboard-uuid' },
                pipeline: {
                    schemaVersion: 1,
                    terminalNodeId: 'forecast',
                    nodes: storedNodes,
                },
                chart: {
                    pivotConfig: null,
                    chartConfig: { type: ChartType.TABLE },
                },
            } as ComposerChart,
            dashboardUuid: 'dashboard-uuid',
            tileUuid: 'tile-uuid',
            resolved: { nodes: storedNodes, parameters: {} },
            dashboardFilters: {
                dimensions: [],
                metrics: [],
                tableCalculations: [],
            },
            dateZoomByNodeId: {},
        });
    const createBoundSources = () => {
        const queryUuid = (nodeId: string) => ({
            queryUuid: `${nodeId}-uuid`,
            cacheMetadata: { cacheHit: false },
        });
        const asyncQueryService = {
            executeAsyncMetricQuery: vi.fn(
                async ({
                    metricQuery,
                }: {
                    metricQuery: { exploreName: string };
                }) => queryUuid(metricQuery.exploreName),
            ),
            executeAsyncSqlQuery: vi.fn(async () => queryUuid('raw')),
            executeAsyncComposeSqlQuery: vi.fn(async () => queryUuid('joined')),
            executeAsyncPythonQuery: vi.fn(async () => queryUuid('forecast')),
            compileComposerMerge: vi.fn(
                async () =>
                    ({ coreSql: 'select 1' }) as RunnableCompiledMergeQuery,
            ),
            submitComposerMergeJoin: vi.fn(async () => queryUuid('merged')),
        };
        const asService = asyncQueryService as unknown as AsyncQueryService;
        const registry = new QuerySourceRegistry();
        registry.register(
            new SemanticLayerQuerySource({
                asyncQueryService: asService,
                projectService: {} as ProjectService,
            }),
        );
        registry.register(
            new SqlQuerySource({
                asyncQueryService: asService,
                projectService: {} as ProjectService,
            }),
        );
        registry.register(
            new DuckdbQuerySource({ asyncQueryService: asService }),
        );
        registry.register(
            new PythonQuerySource({
                asyncQueryService: asService,
                lightdashConfig: lightdashConfigWithAppRuntimeMock,
            }),
        );
        registry.register(
            new MergeQuerySource({ asyncQueryService: asService }),
        );
        return { registry, asyncQueryService };
    };

    it('runs exactly the stored nodes and hands every source the binding', async () => {
        const { registry, asyncQueryService } = createBoundSources();
        const { service } = createService(registry);
        const binding = bindingFor(account);
        const viewerIdentity = {
            userAttributeOverrides: { tenant: ['viewer-tenant'] },
            intrinsicUserAttributeOverrides: { email: 'viewer@customer.com' },
        };

        const { queries } = await service.submitComposerRun({
            account,
            projectUuid,
            binding,
            context: QueryExecutionContext.DASHBOARD,
            invalidateCache: true,
            ...viewerIdentity,
        });

        expect(queries.map(({ nodeId }) => nodeId).sort()).toEqual(
            storedNodes.map(({ nodeId }) => nodeId).sort(),
        );
        for (const execute of [
            asyncQueryService.executeAsyncMetricQuery,
            asyncQueryService.executeAsyncSqlQuery,
            asyncQueryService.executeAsyncComposeSqlQuery,
            asyncQueryService.executeAsyncPythonQuery,
            asyncQueryService.submitComposerMergeJoin,
        ]) {
            expect(execute).toHaveBeenCalledWith(
                expect.objectContaining({
                    authority: { kind: 'composer', binding },
                    invalidateCache: true,
                    context: QueryExecutionContext.DASHBOARD,
                }),
            );
        }
        for (const execute of [
            asyncQueryService.executeAsyncMetricQuery,
            asyncQueryService.executeAsyncSqlQuery,
        ]) {
            expect(execute).toHaveBeenCalledWith(
                expect.objectContaining(viewerIdentity),
            );
        }
        expect(asyncQueryService.compileComposerMerge).toHaveBeenCalledWith(
            expect.objectContaining({
                authority: { kind: 'composer', binding },
            }),
        );
    });

    it("refuses a binding carried into another account's run", async () => {
        const { registry, asyncQueryService } = createBoundSources();
        const { service } = createService(registry);
        const other = fromOauth(
            { ...defaultSessionUser, userUuid: 'another-user' },
            { accessToken: 'token', client: { id: 'client' } },
        );

        await expect(
            service.submitComposerRun({
                account: other,
                projectUuid,
                binding: bindingFor(account),
                context: QueryExecutionContext.DASHBOARD,
                invalidateCache: false,
                userAttributeOverrides: {},
                intrinsicUserAttributeOverrides: null,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(
            asyncQueryService.executeAsyncMetricQuery,
        ).not.toHaveBeenCalled();
    });

    it('refuses an agent connection without Raw SQL on a chart with sql nodes', async () => {
        const { registry, asyncQueryService } = createBoundSources();
        const { service } = createService(registry);
        const grant = grantFixture();
        const agent = fromOauth(
            defaultSessionUser,
            { accessToken: 'token', client: { id: grant.clientId } },
            null,
            { ...grant, revision: grant.grantRevision },
        );

        await expect(
            service.submitComposerRun({
                account: agent,
                projectUuid,
                binding: bindingFor(agent),
                context: QueryExecutionContext.DASHBOARD,
                invalidateCache: false,
                userAttributeOverrides: {},
                intrinsicUserAttributeOverrides: null,
            }),
        ).rejects.toThrow('Raw SQL');
        expect(
            asyncQueryService.executeAsyncMetricQuery,
        ).not.toHaveBeenCalled();
    });

    it('keeps per-source switches: a python node is refused with compose-sql-runner off', async () => {
        const { registry, asyncQueryService } = createBoundSources();
        const { service, mocks } = createService(registry);
        mocks.featureFlagModel.get.mockResolvedValue({ enabled: false });

        await expect(
            service.submitComposerRun({
                account,
                projectUuid,
                binding: bindingFor(account),
                context: QueryExecutionContext.DASHBOARD,
                invalidateCache: false,
                userAttributeOverrides: {},
                intrinsicUserAttributeOverrides: null,
            }),
        ).rejects.toThrow('python queries are not enabled');
        expect(
            asyncQueryService.executeAsyncMetricQuery,
        ).not.toHaveBeenCalled();
    });
});
