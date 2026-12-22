import { Ability } from '@casl/ability';
import {
    Account,
    AgentActorSurface,
    AgentCapability,
    AiAccessRefusalReason,
    AiAccessRefusedError,
    AppVizBuildContext,
    CatalogType,
    ChartSourceType,
    ChartType,
    COMPOSER_QUERY_PREVIEW_ROW_LIMIT,
    ContentType,
    CustomDimensionType,
    DashboardTileTypes,
    DATA_APP_VIZ_TEMPLATE,
    defineUserAbility,
    DimensionType,
    Explore,
    ExploreType,
    FieldType,
    FilterOperator,
    ForbiddenError,
    JobStatusType,
    mcpFindCustomChartTypesOutputSchema,
    MergeJoinType,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    PossibleAbilities,
    PromotionAction,
    QueryExecutionContext,
    QueryHistoryStatus,
    QuerySourceType,
    QuerySurface,
    RequestMethod,
    SessionUser,
    SourceQuery,
    TableSelectionType,
    UnitOfTime,
    WarehouseQueryError,
    WarehouseTypes,
    type DataAppSearchResult,
    type DataAppVizSchema,
    type ExtractedDataReference,
    type PersistedDataAppDataReferences,
    type SavedMergeDefinition,
    type TablesConfiguration,
} from '@lightdash/common';
import { EventEmitter } from 'events';
import knex from 'knex';
import { getTracker, MockClient } from 'knex-mock-client';
import { fromSession } from '../../../auth/account';
import { defaultSessionUser } from '../../../auth/account/account.mock';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { CatalogSearchContext } from '../../../models/CatalogModel/CatalogModel';
import { singleRouteProjectModelMethods } from '../../../models/ProjectModel/ProjectModel.mock';
import { isAlreadyReported } from '../../../sentry/aiAgentErrors';
import {
    expectAdmissionSql,
    setupPermissionSql,
} from '../../../services/AgentPermissionService/agentPermissionSqlFixture';
import {
    agentActionTestCases,
    withAgentActionScope,
} from '../../../services/AiAccessService/agentActionTestUtils.mock';
import { CoderService } from '../../../services/CoderService/CoderService';
import { developmentView } from '../../../services/ProjectService/developmentView';
import { validatePagination } from '../../../services/ProjectService/resultsPagination';
import { PromoteService } from '../../../services/PromoteService/PromoteService';
import { SavedSqlService } from '../../../services/SavedSqlService/SavedSqlService';
import { getDescribeWarehouseTable } from '../ai/tools/describeWarehouseTable';
import { executeEditContent } from '../ai/tools/editContent';
import { getRunContentQuery } from '../ai/tools/runContentQuery';
import { AiAgentContentValidation } from '../ai/utils/AiAgentContentValidation';
import type { DataAppReadSource } from '../AppGenerateService/AppGenerateService';
import {
    AiAgentToolsService,
    type AiAgentToolsRuntimeContext,
} from './AiAgentToolsService';

const location = { path: 'src/App.tsx', line: 1, column: 1 };

const organizationUuid = 'organization-uuid';
const projectUuid = 'project-uuid';
const userUuid = 'user-uuid';

const user = {
    userUuid,
    organizationUuid,
    ability: {
        can: vi.fn(() => true),
        cannot: vi.fn(() => false),
        relevantRuleFor: vi.fn(() => ({ inverted: false })),
        rules: [],
    },
} as unknown as SessionUser;

const account = fromSession({ ...defaultSessionUser, ...user });

const viewerIdentity = {
    userAttributeOverrides: { tenant: ['viewer-tenant'] },
    intrinsicUserAttributeOverrides: { email: 'viewer@customer.com' },
};

const makeExplore = ({
    name,
    tags = [],
    requiredAttributes = {},
    dimensions = {},
    metrics = {},
    requiredFilters = [],
}: {
    name: string;
    tags?: string[];
    requiredAttributes?: Record<string, string>;
    dimensions?: Record<string, unknown>;
    metrics?: Record<string, unknown>;
    requiredFilters?: NonNullable<Explore['tables'][string]['requiredFilters']>;
}): Explore =>
    ({
        name,
        label: name,
        tags,
        baseTable: name,
        joinedTables: [],
        tables: {
            [name]: {
                name,
                label: name,
                requiredAttributes,
                anyAttributes: {},
                requiredFilters,
                dimensions,
                metrics,
            },
        },
    }) as unknown as Explore;

const makeService = ({
    agentPermissionService = {
        assertOperationWithRequest: vi.fn().mockResolvedValue(undefined),
        loadRequest: vi.fn().mockResolvedValue({ enforcementMode: 'off' }),
    },
    explores = {},
    userAttributes = {},
    searchCatalog = vi.fn(),
    verifiedFieldUsage = new Map<string, number>(),
    searchFieldUniqueValues = vi.fn(),
    projectSpaces = [],
    spaceModel = {
        hasSpaceWithPathAndUuids: vi.fn().mockResolvedValue(true),
    },
    spacePermissionService = {
        getAccessibleSpaceUuids: vi.fn().mockResolvedValue([]),
    },
    dashboardService = {},
    savedChartService = {},
    savedSqlService = {},
    composerChartService = {},
    asyncQueryService = {},
    coderService = {},
    aiAgentContentValidation = {},
    scheduleCompileProject = vi.fn().mockResolvedValue({ jobUuid: 'job-1' }),
    jobModel = { get: vi.fn() },
    aiAgentDocumentModel = {},
    aiDeepResearchRunModel = {},
    aiAgentModel = {
        findToolResultsByToolCallIds: vi.fn().mockResolvedValue([]),
        getAgent: vi.fn().mockResolvedValue({ providerCredentialUuid: null }),
    },
    documentService = {},
    featureFlagService = {
        get: vi.fn().mockResolvedValue({ enabled: false }),
    },
    projectModel = {},
    projectService = {},
    querySourceService = {},
    contentService = {},
    searchService = {},
    appGenerateService = {},
    organizationDesignModel = {},
    appModel = {},
    savedChartModel = {},
    dashboardModel = {},
    maxQueryLimit = 500,
}: {
    agentPermissionService?: Pick<
        import('../../../services/AgentPermissionService/AgentPermissionService').AgentPermissionService,
        'assertOperationWithRequest' | 'loadRequest'
    >;
    explores?: Record<string, Explore>;
    userAttributes?: Record<string, string[]>;
    searchCatalog?: import('vitest').Mock;
    verifiedFieldUsage?: Map<string, number>;
    searchFieldUniqueValues?: import('vitest').Mock;
    projectSpaces?: Array<{ uuid: string; path: string }>;
    spaceModel?: Record<string, unknown>;
    spacePermissionService?: Record<string, unknown>;
    dashboardService?: Record<string, unknown>;
    savedChartService?: Record<string, unknown>;
    savedSqlService?: Record<string, unknown> | SavedSqlService;
    composerChartService?: Record<string, unknown>;
    asyncQueryService?: Record<string, unknown>;
    coderService?: Record<string, unknown>;
    aiAgentContentValidation?:
        | Record<string, unknown>
        | AiAgentContentValidation;
    scheduleCompileProject?: import('vitest').Mock;
    jobModel?: Record<string, unknown>;
    aiAgentDocumentModel?: Record<string, unknown>;
    aiDeepResearchRunModel?: Record<string, unknown>;
    aiAgentModel?: Record<string, unknown>;
    documentService?: Record<string, unknown>;
    featureFlagService?: Record<string, unknown>;
    projectModel?: Record<string, unknown>;
    projectService?: Record<string, unknown>;
    querySourceService?: Record<string, unknown>;
    contentService?: Record<string, unknown>;
    searchService?: Record<string, unknown>;
    appGenerateService?: Record<string, unknown>;
    organizationDesignModel?: Record<string, unknown>;
    appModel?: Record<string, unknown>;
    savedChartModel?: Record<string, unknown>;
    dashboardModel?: Record<string, unknown>;
    maxQueryLimit?: number;
} = {}) =>
    new AiAgentToolsService({
        agentPermissionService,
        agentActionLogModel: { insert: vi.fn().mockResolvedValue(undefined) },
        builtInSkills: {
            getAiAgentSkills: vi.fn(),
            getAiAgentSkill: vi.fn(),
            listSkillToolReferences: vi.fn(),
            readSkillTool: vi.fn(),
            readSkillToolResource: vi.fn(),
            listMcpResources: vi.fn(),
            getMcpResourceBody: vi.fn(),
        },
        lightdashConfig: {
            siteUrl: 'https://lightdash.example',
            ai: { copilot: { maxQueryLimit } },
        },
        projectModel: {
            getSummary: vi.fn().mockResolvedValue({ organizationUuid }),
            findExploresFromCache: vi.fn(
                async (
                    _projectUuid: string,
                    _sortBy: string,
                    exploreNames?: string[],
                ) =>
                    exploreNames
                        ? Object.fromEntries(
                              Object.entries(explores).filter(([exploreName]) =>
                                  exploreNames.includes(exploreName),
                              ),
                          )
                        : explores,
            ),
            getAllByOrganizationUuid: vi.fn().mockResolvedValue([]),
            get: vi.fn(),
            getTablesConfiguration: vi.fn().mockResolvedValue({
                tableSelection: { type: TableSelectionType.ALL, value: null },
            }),
            ...projectModel,
        },
        projectService: {
            searchFieldUniqueValues,
            getSpaces: vi.fn().mockResolvedValue(projectSpaces),
            scheduleCompileProject,
            ...projectService,
        },
        jobModel,
        userAttributesModel: {
            getAttributeValuesForOrgMember: vi
                .fn()
                .mockResolvedValue(userAttributes),
        },
        catalogService: { searchCatalog },
        contentVerificationModel: {
            getVerifiedFieldUsage: vi
                .fn()
                .mockResolvedValue(verifiedFieldUsage),
        },
        searchModel: {},
        searchService,
        spaceService: {},
        spacePermissionService,
        spaceModel,
        dashboardService,
        savedChartService,
        savedSqlService,
        composerChartService,
        coderService,
        contentService,
        aiAgentContentValidation,
        projectContextModel: {},
        aiAgentDocumentModel,
        aiDeepResearchRunModel,
        aiAgentModel,
        documentService,
        featureFlagService,
        featureFlagModel: {
            getDisabledLiveIntegrations: vi.fn().mockResolvedValue(new Set()),
        },
        shareService: {},
        userService: {},
        asyncQueryService,
        querySourceService,
        appGenerateService,
        organizationDesignModel,
        appModel,
        savedChartModel,
        dashboardModel,
    } as unknown as ConstructorParameters<typeof AiAgentToolsService>[0]);

function makeRuntimeContext(
    overrides: Partial<AiAgentToolsRuntimeContext> & { source: 'mcp' },
): AiAgentToolsRuntimeContext & { source: 'mcp' };
function makeRuntimeContext(
    overrides?: Partial<AiAgentToolsRuntimeContext> & { source?: 'ai_agent' },
): AiAgentToolsRuntimeContext & { source: 'ai_agent' };
function makeRuntimeContext(
    overrides: Partial<AiAgentToolsRuntimeContext> = {},
): AiAgentToolsRuntimeContext {
    return {
        user,
        account,
        isEmbedActor: false,
        organizationUuid,
        projectUuid,
        source: 'ai_agent',
        querySurface:
            overrides.source === 'mcp' ? QuerySurface.MCP : QuerySurface.SLACK,
        catalogSearchContext: CatalogSearchContext.AI_AGENT,
        defaultQueryExecutionContext: QueryExecutionContext.AI,
        tags: null,
        spaceAccess: null,
        readOnlySpaceUuids: [],
        threadBinding: null,
        ...overrides,
    };
}

describe('AiAgentToolsService', () => {
    it('preserves the AI and MCP contexts when listing warehouse tables', async () => {
        const getWarehouseTables = vi.fn().mockResolvedValue({});
        const service = makeService({ projectService: { getWarehouseTables } });
        await service
            .createRuntime(makeRuntimeContext())
            .listWarehouseTables(QueryExecutionContext.AI);
        expect(getWarehouseTables).toHaveBeenLastCalledWith(
            user,
            projectUuid,
            QueryExecutionContext.AI,
            QuerySurface.SLACK,
        );
        await service
            .createRuntime(
                makeRuntimeContext({
                    source: 'mcp',
                    defaultQueryExecutionContext:
                        QueryExecutionContext.MCP_RUN_METRIC_QUERY,
                }),
            )
            .listWarehouseTables(QueryExecutionContext.AI);
        expect(getWarehouseTables).toHaveBeenLastCalledWith(
            user,
            projectUuid,
            QueryExecutionContext.MCP_RUN_METRIC_QUERY,
            QuerySurface.MCP,
        );
    });

    it('leaves a stored SQL query error to the report made where it was thrown', async () => {
        const service = makeService({
            asyncQueryService: {
                executeAsyncSqlQuery: vi
                    .fn()
                    .mockResolvedValue({ queryUuid: 'sql' }),
                getAsyncQueryResults: vi.fn().mockResolvedValue({
                    status: QueryHistoryStatus.ERROR,
                    error: 'column "x" not found',
                }),
            },
        });
        const error = await service
            .createRuntime(makeRuntimeContext())
            .runSqlJob({ sql: 'select x', limit: 10 })
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(WarehouseQueryError);
        expect(isAlreadyReported(error)).toBe(true);
    });

    it.each([QuerySurface.SLACK, QuerySurface.API])(
        'forwards %s for SQL, metric and field queries',
        async (querySurface) => {
            const executeAsyncSqlQuery = vi
                .fn()
                .mockResolvedValue({ queryUuid: 'sql' });
            const executeMetricQueryAndGetResults = vi
                .fn()
                .mockResolvedValue({ queryUuid: 'metric', rows: [] });
            const searchFieldUniqueValues = vi
                .fn()
                .mockResolvedValue({ results: ['paid'] });
            const executionStats = {
                jobId: 'job-1',
                bytesProcessed: 0,
                bytesBilled: 0,
                executionTimeMs: 120,
                cacheHit: true,
            };
            const getQueryExecutionStats = vi
                .fn()
                .mockResolvedValue(executionStats);
            const service = makeService({
                explores: {
                    orders: makeExplore({
                        name: 'orders',
                        dimensions: {
                            status: {
                                fieldType: FieldType.DIMENSION,
                                type: DimensionType.STRING,
                                name: 'status',
                                table: 'orders',
                            },
                        },
                    }),
                },
                searchFieldUniqueValues,
                asyncQueryService: {
                    executeAsyncSqlQuery,
                    executeMetricQueryAndGetResults,
                    getAsyncQueryResults: vi.fn().mockResolvedValue({
                        status: QueryHistoryStatus.READY,
                        rows: [],
                        columns: {},
                    }),
                    getQueryExecutionStats,
                },
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({ querySurface }),
            );
            const sqlResult = await runtime.runSqlJob({
                sql: 'select 1',
                limit: 10,
            });
            expect(sqlResult.executionStats).toEqual(executionStats);
            expect(getQueryExecutionStats).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ queryUuid: 'sql' }),
            );
            await runtime.runAsyncQuery({
                exploreName: 'orders',
                dimensions: [],
                metrics: [],
                filters: {},
                sorts: [],
                limit: 10,
                tableCalculations: [],
                additionalMetrics: [],
                customMetrics: null,
            });
            await runtime.searchFieldValues({
                table: 'orders',
                fieldId: 'orders_status',
                query: 'paid',
            });
            expect(executeAsyncSqlQuery).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({
                    context: QueryExecutionContext.AI,
                    querySurface,
                }),
            );
            expect(
                executeMetricQueryAndGetResults,
            ).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({
                    context: QueryExecutionContext.AI,
                    querySurface,
                }),
                expect.anything(),
            );
            expect(searchFieldUniqueValues).toHaveBeenCalledExactlyOnceWith(
                account,
                projectUuid,
                'orders',
                'orders_status',
                'paid',
                100,
                undefined,
                false,
                undefined,
                undefined,
                QueryExecutionContext.AI,
                querySurface,
                undefined,
            );
        },
    );

    it("forwards the embedded viewer's attributes for SQL, metric and field queries", async () => {
        const executeAsyncSqlQuery = vi
            .fn()
            .mockResolvedValue({ queryUuid: 'sql' });
        const executeMetricQueryAndGetResults = vi
            .fn()
            .mockResolvedValue({ queryUuid: 'metric', rows: [] });
        const searchFieldUniqueValues = vi
            .fn()
            .mockResolvedValue({ results: ['paid'] });
        const getAsyncQueryResults = vi.fn().mockResolvedValue({
            status: QueryHistoryStatus.READY,
            rows: [],
            columns: {},
        });
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    dimensions: {
                        status: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.STRING,
                            name: 'status',
                            table: 'orders',
                        },
                    },
                }),
            },
            searchFieldUniqueValues,
            asyncQueryService: {
                executeAsyncSqlQuery,
                executeMetricQueryAndGetResults,
                getAsyncQueryResults,
                getQueryExecutionStats: vi.fn().mockResolvedValue(null),
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext(viewerIdentity),
        );

        await runtime.runSqlJob({ sql: 'select 1', limit: 10 });
        await runtime.runAsyncQuery({
            exploreName: 'orders',
            dimensions: [],
            metrics: [],
            filters: {},
            sorts: [],
            limit: 10,
            tableCalculations: [],
            additionalMetrics: [],
            customMetrics: null,
        });
        await runtime.searchFieldValues({
            table: 'orders',
            fieldId: 'orders_status',
            query: 'paid',
        });

        expect(executeAsyncSqlQuery).toHaveBeenCalledWith(
            expect.objectContaining(viewerIdentity),
        );
        // Results are checked against the controls they were run with
        expect(getAsyncQueryResults).toHaveBeenCalledWith(
            expect.objectContaining(viewerIdentity),
        );
        expect(executeMetricQueryAndGetResults).toHaveBeenCalledWith(
            expect.objectContaining(viewerIdentity),
            expect.anything(),
        );
        expect(searchFieldUniqueValues).toHaveBeenCalledWith(
            account,
            projectUuid,
            'orders',
            'orders_status',
            'paid',
            100,
            undefined,
            false,
            undefined,
            viewerIdentity.userAttributeOverrides,
            QueryExecutionContext.AI,
            QuerySurface.SLACK,
            viewerIdentity.intrinsicUserAttributeOverrides,
        );
    });

    const makeProjectSpace = (uuid: string, path: string, name: string) => ({
        uuid,
        path,
        name,
        chartCount: 0,
        dashboardCount: 0,
        childSpaceCount: 0,
        appCount: 1,
        userAccess: undefined,
    });

    const makeDataAppSearchResult = (
        overrides: Partial<
            DataAppSearchResult & { contentType: 'data_app' }
        > = {},
    ): DataAppSearchResult & { contentType: 'data_app' } => ({
        contentType: 'data_app',
        uuid: 'app-uuid',
        slug: 'sales-forecast',
        name: 'Sales forecast',
        description: 'Forecast revenue by region',
        spaceUuid: 'sales-space-uuid',
        projectUuid,
        search_rank: 0.8,
        viewsCount: 12,
        createdBy: {
            firstName: 'Ada',
            lastName: 'Lovelace',
            userUuid,
        },
        ...overrides,
    });

    it('resolves a custom chart type with the matching renderable version and schema', async () => {
        const latestRenderableSchema: DataAppVizSchema = {
            fields: [],
            configOptions: [],
            colorPalette: null,
        };
        const findDataAppVisualizationBySlug = vi.fn().mockResolvedValue({
            app_id: 'viz-uuid',
            name: 'Funnel',
            viz_schema: {
                fields: [
                    {
                        name: 'stale',
                        label: 'Stale field',
                        type: 'dimension',
                        required: false,
                    },
                ],
                configOptions: [],
                colorPalette: null,
            },
        });
        const getLatestRenderableDataAppVizVersion = vi.fn().mockResolvedValue({
            version: 2,
            viz_schema: latestRenderableSchema,
        });
        const service = makeService({
            appModel: {
                findDataAppVisualizationBySlug,
                getLatestRenderableDataAppVizVersion,
            },
        });
        const resolveCustomChartType = (
            service as unknown as {
                resolveCustomChartType: (
                    context: AiAgentToolsRuntimeContext,
                    slug: string,
                ) => Promise<unknown>;
            }
        ).resolveCustomChartType.bind(service);

        await expect(
            resolveCustomChartType(makeRuntimeContext(), 'funnel-viz'),
        ).resolves.toEqual({
            dataAppVizUuid: 'viz-uuid',
            name: 'Funnel',
            dataAppVizVersion: 2,
            schema: latestRenderableSchema,
        });
        expect(getLatestRenderableDataAppVizVersion).toHaveBeenCalledWith(
            'viz-uuid',
        );
    });

    it('finds Space and personal Data Apps in unrestricted project search', async () => {
        const searchService = {
            findContent: vi.fn().mockResolvedValue({
                content: [
                    makeDataAppSearchResult(),
                    makeDataAppSearchResult({
                        uuid: 'personal-app-uuid',
                        slug: 'personal-forecast',
                        name: 'Personal forecast',
                        spaceUuid: null,
                    }),
                ],
            }),
        };
        const service = makeService({
            projectSpaces: [
                makeProjectSpace('sales-space-uuid', 'sales', 'Sales'),
            ],
            searchService,
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .findContent({
                searchQuery: { label: 'forecast revenue' },
                spaceSlug: null,
                verifiedOnly: true,
            });

        expect(result.content).toEqual([
            expect.objectContaining({
                contentType: 'data_app',
                uuid: 'app-uuid',
                space: expect.objectContaining({ slug: 'sales' }),
                verification: null,
            }),
            expect.objectContaining({
                contentType: 'data_app',
                uuid: 'personal-app-uuid',
                space: null,
                verification: null,
            }),
        ]);
        expect(searchService.findContent).toHaveBeenCalledWith(
            user,
            projectUuid,
            'forecast revenue',
            true,
        );
    });

    it('drops apps whose Space is not caller-visible, like charts and dashboards', async () => {
        const searchService = {
            findContent: vi.fn().mockResolvedValue({
                content: [
                    makeDataAppSearchResult({
                        uuid: 'creator-app-uuid',
                        spaceUuid: 'hidden-space-uuid',
                    }),
                ],
            }),
        };
        const service = makeService({ searchService });

        const args = {
            searchQuery: { label: 'forecast' },
            spaceSlug: null,
            verifiedOnly: false,
        } as const;
        const [unrestrictedResult, scopedResult] = await Promise.all([
            service.createRuntime(makeRuntimeContext()).findContent(args),
            service
                .createRuntime(
                    makeRuntimeContext({
                        spaceAccess: ['hidden-space-uuid'],
                    }),
                )
                .findContent(args),
        ]);

        for (const result of [unrestrictedResult, scopedResult]) {
            expect(result.content).toEqual([]);
        }
    });

    it('keeps Data Apps alongside verified dashboards in verified-only search', async () => {
        const searchService = {
            findContent: vi.fn().mockResolvedValue({
                content: [
                    {
                        contentType: 'dashboard',
                        uuid: 'verified-dashboard-uuid',
                        name: 'Verified dashboard',
                        spaceUuid: 'sales-space-uuid',
                        verification: {
                            verifiedBy: {
                                userUuid,
                                firstName: 'Ada',
                                lastName: 'Lovelace',
                            },
                            verifiedAt: new Date('2026-01-01'),
                        },
                    },
                    makeDataAppSearchResult(),
                ],
            }),
        };
        const service = makeService({
            projectSpaces: [
                makeProjectSpace('sales-space-uuid', 'sales', 'Sales'),
            ],
            searchService,
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .findContent({
                searchQuery: { label: 'forecast' },
                spaceSlug: null,
                verifiedOnly: true,
            });

        expect(
            result.content.map(({ contentType, uuid }) => ({
                contentType,
                uuid,
            })),
        ).toEqual([
            {
                contentType: 'dashboard',
                uuid: 'verified-dashboard-uuid',
            },
            { contentType: 'data_app', uuid: 'app-uuid' },
        ]);
        expect(searchService.findContent).toHaveBeenCalledWith(
            user,
            projectUuid,
            'forecast',
            true,
        );
    });

    it('limits Data Apps to an explicit Space and descendants', async () => {
        const searchService = {
            findContent: vi.fn().mockResolvedValue({
                content: [
                    makeDataAppSearchResult(),
                    makeDataAppSearchResult({
                        uuid: 'child-app-uuid',
                        spaceUuid: 'child-space-uuid',
                    }),
                    makeDataAppSearchResult({
                        uuid: 'other-app-uuid',
                        spaceUuid: 'other-space-uuid',
                    }),
                    makeDataAppSearchResult({
                        uuid: 'personal-app-uuid',
                        spaceUuid: null,
                    }),
                ],
            }),
        };
        const service = makeService({
            projectSpaces: [
                makeProjectSpace('sales-space-uuid', 'sales', 'Sales'),
                makeProjectSpace(
                    'child-space-uuid',
                    'sales.pipeline',
                    'Pipeline',
                ),
                makeProjectSpace('other-space-uuid', 'finance', 'Finance'),
            ],
            searchService,
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .findContent({
                searchQuery: { label: 'forecast' },
                spaceSlug: 'sales',
                verifiedOnly: false,
            });

        expect(result.content.map(({ uuid }) => uuid)).toEqual([
            'app-uuid',
            'child-app-uuid',
        ]);
        expect(result.content).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ contentType: 'data_app' }),
            ]),
        );
    });

    it('does not let creator visibility bypass agent Space scope', async () => {
        const searchService = {
            findContent: vi.fn().mockResolvedValue({
                content: [
                    makeDataAppSearchResult(),
                    makeDataAppSearchResult({
                        uuid: 'blocked-app-uuid',
                        spaceUuid: 'blocked-space-uuid',
                    }),
                    makeDataAppSearchResult({
                        uuid: 'creator-personal-app-uuid',
                        spaceUuid: null,
                    }),
                ],
            }),
        };
        const service = makeService({
            projectSpaces: [
                makeProjectSpace('sales-space-uuid', 'sales', 'Sales'),
            ],
            searchService,
        });

        const result = await service
            .createRuntime(
                makeRuntimeContext({ spaceAccess: ['sales-space-uuid'] }),
            )
            .findContent({
                searchQuery: { label: 'forecast' },
                spaceSlug: null,
                verifiedOnly: false,
            });

        expect(result.content.map(({ uuid }) => uuid)).toEqual(['app-uuid']);
        expect(result.content[0]).toEqual(
            expect.objectContaining({ contentType: 'data_app' }),
        );
    });

    it('returns canonical viewer URLs when listing space content', async () => {
        const contentService = {
            find: vi.fn().mockResolvedValue({
                data: [
                    {
                        contentType: ContentType.DASHBOARD,
                        uuid: 'dashboard-uuid',
                        name: 'Dashboard',
                        slug: 'dashboard',
                    },
                    {
                        contentType: ContentType.CHART,
                        uuid: 'chart-uuid',
                        name: 'Chart',
                        slug: 'chart',
                        source: ChartSourceType.DBT_EXPLORE,
                    },
                    {
                        contentType: ContentType.CHART,
                        uuid: 'sql-chart-uuid',
                        name: 'SQL chart',
                        slug: 'sql-chart',
                        source: ChartSourceType.SQL,
                    },
                    {
                        contentType: ContentType.COMPOSER_CHART,
                        uuid: 'composer-chart-uuid',
                        name: 'Composer chart',
                        slug: 'composer-chart',
                    },
                    {
                        contentType: ContentType.DATA_APP,
                        uuid: 'app-uuid',
                        name: 'Data app',
                        slug: 'data-app',
                    },
                    {
                        contentType: ContentType.SPACE,
                        uuid: 'child-space-uuid',
                        name: 'Child space',
                        path: 'parent.child',
                        chartCount: 0,
                        dashboardCount: 0,
                        childSpaceCount: 0,
                        appCount: 0,
                        access: [userUuid],
                    },
                ],
                pagination: {
                    page: 1,
                    pageSize: 25,
                    totalResults: 6,
                    totalPageCount: 1,
                },
            }),
        };
        const service = makeService({
            spaceModel: {
                find: vi.fn().mockResolvedValue([{ uuid: 'space-uuid' }]),
            },
            contentService,
        });
        const runtime = service.createRuntime(makeRuntimeContext());

        const result = await runtime.listContent({
            spaceSlug: 'parent',
            page: 1,
        });

        expect(
            result.items.map((item) => ({
                contentType: item.contentType,
                href: item.href,
                ...(item.contentType === 'chart'
                    ? { chartSource: item.chartSource }
                    : {}),
            })),
        ).toEqual([
            {
                contentType: ContentType.DASHBOARD,
                href: `/projects/${projectUuid}/dashboards/dashboard-uuid/view#dashboard-link`,
            },
            {
                contentType: ContentType.CHART,
                href: `/projects/${projectUuid}/saved/chart-uuid/view#chart-link`,
                chartSource: 'saved',
            },
            {
                contentType: ContentType.CHART,
                href: `/projects/${projectUuid}/sql-runner/sql-chart#chart-link`,
                chartSource: 'sql',
            },
            {
                contentType: ContentType.CHART,
                href: `/projects/${projectUuid}/composer-charts/composer-chart`,
                chartSource: 'composer',
            },
            {
                contentType: ContentType.DATA_APP,
                href: `/projects/${projectUuid}/apps/app-uuid/view`,
            },
            {
                contentType: ContentType.SPACE,
                href: `/projects/${projectUuid}/spaces/child-space-uuid`,
            },
        ]);
    });

    it('accepts a custom SQL dimension defined in the same query', async () => {
        const executeMetricQueryAndGetResults = vi.fn().mockResolvedValue({
            queryUuid: 'result',
            rows: [],
            fields: {},
            cacheMetadata: { cacheHit: false },
        });
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    metrics: {
                        count: {
                            fieldType: FieldType.METRIC,
                            name: 'count',
                            table: 'orders',
                        },
                    },
                }),
            },
            asyncQueryService: { executeMetricQueryAndGetResults },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ source: 'ai_agent' }),
        );
        const metricQuery = {
            exploreName: 'orders',
            dimensions: ['container_type'],
            metrics: ['orders_count'],
            filters: {},
            sorts: [],
            limit: 500,
            tableCalculations: [],
            additionalMetrics: [],
            customMetrics: null,
            customDimensions: [
                {
                    id: 'container_type',
                    name: 'container_type',
                    table: 'orders',
                    type: CustomDimensionType.SQL as const,
                    sql: "${orders.custom_fields} ->> 'containertype'",
                    dimensionType: DimensionType.STRING,
                },
            ],
        };

        await runtime.runAsyncQuery(metricQuery);

        expect(executeMetricQueryAndGetResults).toHaveBeenCalledWith(
            expect.objectContaining({
                metricQuery: expect.objectContaining({
                    customDimensions: metricQuery.customDimensions,
                }),
            }),
            expect.anything(),
        );
        await expect(
            runtime.runAsyncQuery({
                ...metricQuery,
                dimensions: ['orders_missing'],
            }),
        ).rejects.toThrow('Field not found: orders_missing');
    });

    it('blocks unbounded dimension-only scans before warehouse execution', async () => {
        const executeMetricQueryAndGetResults = vi.fn();
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    dimensions: {
                        status: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.STRING,
                            name: 'status',
                            table: 'orders',
                        },
                    },
                }),
            },
            asyncQueryService: { executeMetricQueryAndGetResults },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ source: 'ai_agent' }),
        );

        await expect(
            runtime.runAsyncQuery({
                exploreName: 'orders',
                dimensions: ['orders_status'],
                metrics: [],
                filters: {},
                sorts: [],
                limit: 500,
                tableCalculations: [],
                additionalMetrics: [],
                customMetrics: null,
            }),
        ).rejects.toThrow('distinct values across an entire field');
        expect(executeMetricQueryAndGetResults).not.toHaveBeenCalled();
    });

    describe('listWarehouseColumns', () => {
        const catalog = {
            analytics: {
                jaffle: { orders: {}, customers: {} },
                retired: { old_orders: {} },
            },
        };
        const getWarehouseColumns = vi.fn(
            async (
                _user: unknown,
                _projectUuid: unknown,
                _context: unknown,
                tables: { database: string; schema: string; table: string }[],
            ) => ({
                catalog: {
                    analytics: {
                        jaffle: Object.fromEntries(
                            tables.map(({ table }) => [
                                table,
                                { id: DimensionType.NUMBER },
                            ]),
                        ),
                    },
                },
                tables,
            }),
        );
        const makeColumnsRuntime = (schemas: string[]) =>
            makeService({
                projectService: {
                    getWarehouseTables: vi.fn().mockResolvedValue(catalog),
                    getWarehouseColumns,
                },
            }).createRuntime(
                makeRuntimeContext({
                    sqlScope: { schemas, deniedCatalogs: [] },
                }),
            );

        beforeEach(() => {
            getWarehouseColumns.mockClear();
        });

        it('reads only the tables the agent may list, and reads them once', async () => {
            const runtime = makeColumnsRuntime(['jaffle']);

            const first = await runtime.listWarehouseColumns({ schema: null });
            expect(first.tables.map(({ table }) => table).sort()).toEqual([
                'customers',
                'orders',
            ]);
            expect(first.tables[0].columns).toEqual([
                { name: 'id', type: 'number' },
            ]);
            expect(first.unreadTableCount).toBe(0);

            await runtime.listWarehouseColumns({ schema: 'jaffle' });
            expect(getWarehouseColumns).toHaveBeenCalledOnce();
        });

        it('reads nothing for a schema outside the agent scope', async () => {
            const runtime = makeColumnsRuntime(['jaffle']);

            await expect(
                runtime.listWarehouseColumns({ schema: 'retired' }),
            ).resolves.toEqual({ tables: [], unreadTableCount: 0 });
            expect(getWarehouseColumns).not.toHaveBeenCalled();
        });
    });

    describe('describeWarehouseTable scope', () => {
        it('keeps a credential refusal in the describe tool output', async () => {
            const refusal = new AiAccessRefusedError(
                AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
            );
            const describeWarehouseTable = vi
                .fn()
                .mockRejectedValueOnce(refusal);
            const service = makeService({
                projectService: { describeWarehouseTable },
            });
            const runtime = service.createRuntime(makeRuntimeContext());
            const describeTool = getDescribeWarehouseTable({
                describeWarehouseTable: runtime.describeWarehouseTable,
            });

            await expect(
                describeTool.execute!(
                    {
                        table: 'orders',
                        schema: 'jaffle',
                        database: 'analytics',
                    },
                    { toolCallId: 'describe-table', messages: [], context: {} },
                ),
            ).resolves.toEqual({
                result: refusal.message,
                structuredContent: {
                    error: refusal.message,
                    refusal: refusal.refusal,
                },
                metadata: { status: 'error' },
            });
            expect(describeWarehouseTable).toHaveBeenCalledOnce();
        });

        it('blocks metadata from an excluded default database', async () => {
            const describeWarehouseTable = vi.fn();
            const service = makeService({
                projectModel: {
                    ...singleRouteProjectModelMethods,
                    getWarehouseCredentialsForProject: vi
                        .fn()
                        .mockResolvedValue({
                            type: WarehouseTypes.POSTGRES,
                            dbname: 'postgres3',
                            schema: 'jaffle',
                        }),
                },
                projectService: { describeWarehouseTable },
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({
                    sqlScope: {
                        schemas: [],
                        deniedCatalogs: ['postgres3'],
                    },
                }),
            );

            await expect(
                runtime.describeWarehouseTable({
                    table: 'customer_order_payments',
                    schema: 'jaffle',
                    database: null,
                }),
            ).rejects.toThrow(
                'reads from catalog `postgres3`, which is explicitly excluded',
            );
            expect(describeWarehouseTable).not.toHaveBeenCalled();
        });

        it('describes a table in an explicitly allowed database', async () => {
            const describeWarehouseTable = vi.fn().mockResolvedValue({
                fields: { customer_id: DimensionType.STRING },
                nativeTypes: {},
                partitioning: null,
                warehouseType: WarehouseTypes.POSTGRES,
            });
            const service = makeService({
                projectService: { describeWarehouseTable },
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({
                    sqlScope: {
                        schemas: ['jaffle'],
                        catalogs: ['analytics'],
                    },
                }),
            );

            await expect(
                runtime.describeWarehouseTable({
                    table: 'orders',
                    schema: 'jaffle',
                    database: 'analytics',
                }),
            ).resolves.toEqual({
                columns: [
                    {
                        name: 'customer_id',
                        type: DimensionType.STRING,
                        nativeType: null,
                    },
                ],
                resolvedSchema: 'jaffle',
                resolvedDatabase: 'analytics',
                partitioning: null,
                warehouseType: WarehouseTypes.POSTGRES,
            });
            expect(describeWarehouseTable).toHaveBeenCalledWith(
                user,
                projectUuid,
                QueryExecutionContext.AI,
                {
                    tableName: 'orders',
                    schemaName: 'jaffle',
                    databaseName: 'analytics',
                },
                QuerySurface.SLACK,
            );
        });

        it.each([
            { label: 'empty', database: '' },
            { label: 'whitespace-only', database: '   ' },
        ])(
            'treats a $label optional database as the default database',
            async ({ database }) => {
                const describeWarehouseTable = vi.fn().mockResolvedValue({
                    fields: { customer_id: DimensionType.STRING },
                    nativeTypes: {},
                    partitioning: null,
                    warehouseType: WarehouseTypes.POSTGRES,
                });
                const service = makeService({
                    projectModel: {
                        ...singleRouteProjectModelMethods,
                        getWarehouseCredentialsForProject: vi
                            .fn()
                            .mockResolvedValue({
                                type: WarehouseTypes.POSTGRES,
                                dbname: 'postgres3',
                                schema: 'jaffle',
                            }),
                    },
                    projectService: { describeWarehouseTable },
                });
                const runtime = service.createRuntime(makeRuntimeContext());

                await runtime.describeWarehouseTable({
                    table: 'orders',
                    schema: 'jaffle',
                    database,
                });

                expect(describeWarehouseTable).toHaveBeenCalledWith(
                    user,
                    projectUuid,
                    QueryExecutionContext.AI,
                    {
                        tableName: 'orders',
                        schemaName: 'jaffle',
                        databaseName: 'postgres3',
                    },
                    QuerySurface.SLACK,
                );
            },
        );

        it('uses the Databricks catalog and schema defaults', async () => {
            const describeWarehouseTable = vi.fn().mockResolvedValue({
                fields: { customer_id: DimensionType.STRING },
                nativeTypes: {},
                partitioning: null,
                warehouseType: WarehouseTypes.POSTGRES,
            });
            const service = makeService({
                projectModel: {
                    ...singleRouteProjectModelMethods,
                    getWarehouseCredentialsForProject: vi
                        .fn()
                        .mockResolvedValue({
                            type: WarehouseTypes.DATABRICKS,
                            catalog: 'main',
                            database: 'analytics',
                        }),
                },
                projectService: { describeWarehouseTable },
            });
            const runtime = service.createRuntime(makeRuntimeContext());

            await runtime.describeWarehouseTable({
                table: 'orders',
                schema: null,
                database: null,
            });

            expect(describeWarehouseTable).toHaveBeenCalledWith(
                user,
                projectUuid,
                QueryExecutionContext.AI,
                {
                    tableName: 'orders',
                    schemaName: 'analytics',
                    databaseName: 'main',
                },
                QuerySurface.SLACK,
            );
        });
    });

    it.each([
        { source: 'ai_agent' as const, enabled: false },
        { source: 'ai_agent' as const, enabled: true },
        { source: 'mcp' as const, enabled: true },
    ])(
        'forwards a reuse reference only for enabled AI runtimes: $source, $enabled',
        async ({ source, enabled }) => {
            const executeMetricQueryAndGetResults = vi.fn().mockResolvedValue({
                queryUuid: 'result',
                rows: [],
                fields: {},
                cacheMetadata: { cacheHit: false },
            });
            const service = makeService({
                explores: { orders: makeExplore({ name: 'orders' }) },
                asyncQueryService: { executeMetricQueryAndGetResults },
            });
            const context = makeRuntimeContext({ enableRuntimeCache: enabled });
            const runtime =
                source === 'mcp'
                    ? service.createRuntime({ ...context, source: 'mcp' })
                    : service.createRuntime(context);
            await runtime.runAsyncQuery(
                {
                    exploreName: 'orders',
                    dimensions: [],
                    metrics: [],
                    filters: {},
                    sorts: [],
                    limit: 10,
                    tableCalculations: [],
                    additionalMetrics: [],
                    customMetrics: null,
                },
                undefined,
                undefined,
                undefined,
                'previous',
            );
            const forwarded = executeMetricQueryAndGetResults.mock.calls[0];
            expect(forwarded).toHaveLength(
                source === 'ai_agent' && enabled ? 3 : 2,
            );
            if (source === 'ai_agent' && enabled)
                expect(forwarded[2]).toBe('previous');
        },
    );

    it('invalidates the result cache when the runtime opts in', async () => {
        const executeMetricQueryAndGetResults = vi.fn().mockResolvedValue({
            queryUuid: 'result',
            rows: [],
            fields: {},
            cacheMetadata: { cacheHit: false },
        });
        const service = makeService({
            explores: { orders: makeExplore({ name: 'orders' }) },
            asyncQueryService: { executeMetricQueryAndGetResults },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ invalidateQueryCache: true }),
        );

        await runtime.runAsyncQuery({
            exploreName: 'orders',
            dimensions: [],
            metrics: [],
            filters: {},
            sorts: [],
            limit: 10,
            tableCalculations: [],
            additionalMetrics: [],
            customMetrics: null,
        });

        expect(executeMetricQueryAndGetResults).toHaveBeenCalledWith(
            expect.objectContaining({ invalidateCache: true }),
            expect.anything(),
        );
    });

    it('extends query result retention when the runtime opts in', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-07-31T12:00:00.000Z'));
        const executeMetricQueryAndGetResults = vi.fn().mockResolvedValue({
            queryUuid: '11111111-1111-4111-8111-111111111111',
            rows: [{ value: 1 }],
            cacheMetadata: { cacheHit: false },
            fields: {},
        });
        const extendQueryResultsExpiration = vi
            .fn()
            .mockResolvedValue(undefined);
        const service = makeService({
            explores: { orders: makeExplore({ name: 'orders' }) },
            asyncQueryService: {
                executeMetricQueryAndGetResults,
                extendQueryResultsExpiration,
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({
                queryResultsExpirationMs: 31 * 24 * 60 * 60 * 1_000,
            }),
        );

        await runtime.runAsyncQuery({
            exploreName: 'orders',
            dimensions: [],
            metrics: [],
            filters: {},
            sorts: [],
            limit: 10,
            tableCalculations: [],
            additionalMetrics: [],
            customMetrics: null,
        });

        expect(extendQueryResultsExpiration).toHaveBeenCalledWith({
            account,
            projectUuid,
            queryUuid: '11111111-1111-4111-8111-111111111111',
            expiresAt: new Date('2026-08-31T12:00:00.000Z'),
        });
        vi.useRealTimers();
    });

    describe('Deep Research knowledge documents', () => {
        const run = {
            ai_deep_research_run_uuid: 'run-uuid',
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            created_by_user_uuid: userUuid,
            prompt: 'Why did revenue fall?',
            created_at: new Date('2026-07-29T10:00:00.000Z'),
            updated_at: new Date('2026-07-29T10:05:00.000Z'),
        };

        const publishedRun = {
            ...run,
            ai_deep_research_run_uuid: 'published-run',
            prompt_uuid: 'prompt-uuid',
        };
        const publishedDocument = {
            documentUuid: '3f1d9a52-1d1c-4b7e-9a51-0d8c2f6e7a10',
            name: 'Revenue fell in spring',
            slug: 'revenue-fell-in-spring',
            updatedAt: new Date('2026-07-29T10:06:00.000Z'),
            version: {
                content: {
                    markdown: '# Spring dip\n\nOrders fell.',
                    charts: {},
                },
            },
        };
        const registeredAccount = {
            ...account,
            user: { id: userUuid, type: 'registered' },
        } as unknown as Account;
        const publishedServices = (
            documentService: Record<string, unknown>,
        ) => ({
            aiAgentDocumentModel: {
                findAllForAgent: vi.fn().mockResolvedValue([]),
                getContentForAgent: vi.fn().mockResolvedValue(undefined),
            },
            aiDeepResearchRunModel: {
                findByThreadScoped: vi.fn().mockResolvedValue([publishedRun]),
            },
            aiAgentModel: {
                findToolResultsByToolCallIds: vi.fn().mockResolvedValue([
                    {
                        promptUuid: 'prompt-uuid',
                        toolCallId: 'deep-research-published-run-document',
                        toolName: 'createContent',
                        metadata: {
                            status: 'success',
                            uuid: publishedDocument.documentUuid,
                            name: publishedDocument.name,
                            slug: publishedDocument.slug,
                        },
                    },
                ]),
            },
            documentService,
        });

        it('lists a report published as a Document as a thread document', async () => {
            const service = makeService(
                publishedServices({
                    get: vi.fn().mockResolvedValue(publishedDocument),
                }),
            );
            const runtime = service.createRuntime(
                makeRuntimeContext({
                    account: registeredAccount,
                    agentUuid: 'agent-uuid',
                    threadUuid: 'thread-uuid',
                }),
            );

            await expect(runtime.listKnowledgeDocuments()).resolves.toEqual([
                expect.objectContaining({
                    uuid: 'published-run',
                    name: 'Revenue fell in spring',
                    mimeType: 'text/markdown',
                    summary: expect.objectContaining({
                        description: expect.stringContaining(
                            'slug "revenue-fell-in-spring"',
                        ),
                    }),
                }),
            ]);
        });

        it('reads a published report through the Document', async () => {
            const get = vi.fn().mockResolvedValue(publishedDocument);
            const service = makeService(publishedServices({ get }));
            const runtime = service.createRuntime(
                makeRuntimeContext({
                    account: registeredAccount,
                    agentUuid: 'agent-uuid',
                    threadUuid: 'thread-uuid',
                }),
            );

            await expect(
                runtime.getKnowledgeDocumentContent({
                    documentUuid: 'published-run',
                }),
            ).resolves.toEqual({
                uuid: 'published-run',
                name: 'Revenue fell in spring',
                mimeType: 'text/markdown',
                content: '# Spring dip\n\nOrders fell.',
            });
            expect(get).toHaveBeenCalledWith(
                registeredAccount,
                projectUuid,
                publishedDocument.documentUuid,
            );
        });

        it('skips a published report the user can no longer read', async () => {
            const service = makeService(
                publishedServices({
                    get: vi
                        .fn()
                        .mockRejectedValue(
                            new NotFoundError('Document not found'),
                        ),
                }),
            );
            const runtime = service.createRuntime(
                makeRuntimeContext({
                    account: registeredAccount,
                    agentUuid: 'agent-uuid',
                    threadUuid: 'thread-uuid',
                }),
            );

            await expect(runtime.listKnowledgeDocuments()).resolves.toEqual([]);
            await expect(
                runtime.getKnowledgeDocumentContent({
                    documentUuid: 'published-run',
                }),
            ).rejects.toThrow(
                'Knowledge document published-run is not accessible to this agent.',
            );
        });

        it('rejects runs without an accessible report', async () => {
            const service = makeService({
                aiAgentDocumentModel: {
                    getContentForAgent: vi.fn().mockResolvedValue(undefined),
                },
                aiDeepResearchRunModel: {
                    findByThreadScoped: vi.fn().mockResolvedValue([]),
                },
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({
                    agentUuid: 'agent-uuid',
                    threadUuid: 'thread-uuid',
                }),
            );

            await expect(
                runtime.getKnowledgeDocumentContent({
                    documentUuid: 'missing-run',
                }),
            ).rejects.toThrow(
                'Knowledge document missing-run is not accessible to this agent.',
            );
        });
    });

    it.each(['', 'tru', 'FALSE', 'unknown'])(
        'returns the boolean domain for query "%s"',
        async (query) => {
            const searchFieldUniqueValues = vi.fn();
            const service = makeService({
                explores: {
                    orders: makeExplore({
                        name: 'orders',
                        dimensions: {
                            is_completed: {
                                fieldType: FieldType.DIMENSION,
                                type: DimensionType.BOOLEAN,
                                name: 'is_completed',
                                table: 'orders',
                            },
                        },
                    }),
                },
                searchFieldUniqueValues,
            });
            const runtime = service.createRuntime(makeRuntimeContext());

            await expect(
                runtime.searchFieldValues({
                    table: 'orders',
                    fieldId: 'orders_is_completed',
                    query,
                }),
            ).resolves.toEqual([true, false]);
            expect(searchFieldUniqueValues).not.toHaveBeenCalled();
        },
    );

    it('preserves curated boolean values and labels', async () => {
        const searchFieldUniqueValues = vi.fn();
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    dimensions: {
                        is_completed: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.BOOLEAN,
                            name: 'is_completed',
                            table: 'orders',
                            filterAutocomplete: {
                                fetchFromWarehouse: false,
                                values: [{ value: 'true', label: 'Yes' }],
                            },
                        },
                    },
                }),
            },
            searchFieldUniqueValues,
        });
        const runtime = service.createRuntime(makeRuntimeContext());

        await expect(
            runtime.searchFieldValues({
                table: 'orders',
                fieldId: 'orders_is_completed',
                query: 'yes',
            }),
        ).resolves.toEqual(['true']);
        expect(searchFieldUniqueValues).not.toHaveBeenCalled();
    });

    it('searches a live source through the async query path', async () => {
        const searchFieldUniqueValues = vi.fn();
        const searchFieldValuesAndWait = vi
            .fn()
            .mockResolvedValue({ results: ['$pageview'] });
        const service = makeService({
            explores: {
                posthog_events: {
                    ...makeExplore({
                        name: 'posthog_events',
                        dimensions: {
                            event: {
                                fieldType: FieldType.DIMENSION,
                                type: DimensionType.STRING,
                                name: 'event',
                                table: 'posthog_events',
                            },
                        },
                    }),
                    type: ExploreType.API_SOURCE,
                },
            },
            searchFieldUniqueValues,
            asyncQueryService: { searchFieldValuesAndWait },
        });
        const runtime = service.createRuntime(makeRuntimeContext());

        await expect(
            runtime.searchFieldValues({
                table: 'posthog_events',
                fieldId: 'posthog_events_event',
                query: 'page',
            }),
        ).resolves.toEqual(['$pageview']);
        expect(searchFieldValuesAndWait).toHaveBeenCalledWith(
            expect.objectContaining({
                table: 'posthog_events',
                search: 'page',
                context: QueryExecutionContext.AI,
            }),
        );
        expect(searchFieldUniqueValues).not.toHaveBeenCalled();
    });

    it('returns a note with the empty result when there is nothing to autocomplete', async () => {
        const searchFieldUniqueValues = vi.fn();
        const service = makeService({
            explores: {
                payments: makeExplore({
                    name: 'payments',
                    dimensions: {
                        payment_method: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.STRING,
                            name: 'payment_method',
                            table: 'payments',
                            filterAutocomplete: {
                                fetchFromWarehouse: false,
                            },
                        },
                    },
                }),
            },
            searchFieldUniqueValues,
        });
        const runtime = service.createRuntime(makeRuntimeContext());

        await expect(
            runtime.searchFieldValues({
                table: 'payments',
                fieldId: 'payments_payment_method',
                query: 'credit',
            }),
        ).resolves.toEqual({
            results: [],
            note: expect.stringContaining('Value suggestions are disabled'),
        });
        expect(searchFieldUniqueValues).not.toHaveBeenCalled();
    });

    it('returns curated values without a note when values are configured', async () => {
        const searchFieldUniqueValues = vi.fn();
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    dimensions: {
                        status: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.STRING,
                            name: 'status',
                            table: 'orders',
                            filterAutocomplete: {
                                fetchFromWarehouse: false,
                                values: [
                                    { value: 'shipped' },
                                    { value: 'placed' },
                                ],
                            },
                        },
                    },
                }),
            },
            searchFieldUniqueValues,
        });
        const runtime = service.createRuntime(makeRuntimeContext());

        await expect(
            runtime.searchFieldValues({
                table: 'orders',
                fieldId: 'orders_status',
                query: 'ship',
            }),
        ).resolves.toEqual(['shipped']);
        expect(searchFieldUniqueValues).not.toHaveBeenCalled();
    });

    it('returns the boolean domain without applying warehouse filters', async () => {
        const searchFieldUniqueValues = vi.fn();
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    dimensions: {
                        is_completed: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.BOOLEAN,
                            name: 'is_completed',
                            table: 'orders',
                        },
                    },
                }),
            },
            searchFieldUniqueValues,
        });
        const runtime = service.createRuntime(makeRuntimeContext());

        await expect(
            runtime.searchFieldValues({
                table: 'orders',
                fieldId: 'orders_is_completed',
                query: '',
                filters: {
                    dimensions: {
                        id: 'filters',
                        and: [
                            {
                                id: 'is-completed-filter',
                                target: { fieldId: 'orders_is_completed' },
                                operator: FilterOperator.EQUALS,
                                values: [true],
                            },
                        ],
                    },
                },
            }),
        ).resolves.toEqual([true, false]);
        expect(searchFieldUniqueValues).not.toHaveBeenCalled();
    });

    it('blocks an unbounded value scan for agent runs even when rollout is off', async () => {
        const searchFieldUniqueValues = vi.fn();
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    dimensions: {
                        status: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.STRING,
                            name: 'status',
                            table: 'orders',
                        },
                    },
                }),
            },
            searchFieldUniqueValues,
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ source: 'ai_agent' }),
        );

        await expect(
            runtime.searchFieldValues({
                table: 'orders',
                fieldId: 'orders_status',
                query: '',
            }),
        ).rejects.toThrow('full-column scan');
        expect(searchFieldUniqueValues).not.toHaveBeenCalled();
    });

    it('filters explores by tags and merged user attribute overrides', async () => {
        const service = makeService({
            userAttributes: { access_level: ['1'] },
            explores: {
                public: makeExplore({ name: 'public', tags: ['ai'] }),
                secure: makeExplore({
                    name: 'secure',
                    tags: ['ai'],
                    requiredAttributes: { access_level: '2' },
                }),
                hidden: makeExplore({ name: 'hidden', tags: ['internal'] }),
            },
        });

        await expect(
            service.getAvailableExplores({
                user,
                projectUuid,
                availableTags: ['ai'],
            }),
        ).resolves.toEqual([expect.objectContaining({ name: 'public' })]);

        await expect(
            service.getAvailableExplores({
                user,
                projectUuid,
                availableTags: ['ai'],
                userAttributeOverrides: { access_level: ['2'] },
            }),
        ).resolves.toEqual([
            expect.objectContaining({ name: 'public' }),
            expect.objectContaining({ name: 'secure' }),
        ]);
    });

    it('reads unpublished models over the live ones in the development view', async () => {
        const service = makeService({
            userAttributes: { access_level: ['1'] },
            explores: {
                orders: makeExplore({ name: 'orders', tags: ['live'] }),
                removed: makeExplore({ name: 'removed' }),
                untouched: makeExplore({ name: 'untouched' }),
            },
        });
        const drafted = new Map([
            ['orders', makeExplore({ name: 'orders', tags: ['drafted'] })],
            ['added', makeExplore({ name: 'added' })],
            [
                'secure',
                makeExplore({
                    name: 'secure',
                    requiredAttributes: { access_level: '2' },
                }),
            ],
            ['removed', null],
        ]);
        const read = (exploreNames?: string[]) =>
            developmentView.run(
                {
                    findExplores: async () => drafted,
                    hasChanges: async () => true,
                },
                () =>
                    service.getAvailableExplores({
                        user: { ...defaultSessionUser, ...user },
                        projectUuid,
                        availableTags: null,
                        exploreNames,
                    }),
            );

        const all = await read();
        expect(all.map(({ name }) => name).sort()).toEqual([
            'added',
            'orders',
            'untouched',
        ]);
        expect(all.find(({ name }) => name === 'orders')?.tags).toEqual([
            'drafted',
        ]);
        expect((await read(['added'])).map(({ name }) => name)).toEqual([
            'added',
        ]);
    });

    it('filters explore fields by tags', async () => {
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    dimensions: {
                        visible_dimension: { tags: ['ai'] },
                        hidden_dimension: { tags: ['internal'] },
                    },
                    metrics: {
                        visible_metric: { tags: ['ai'] },
                        hidden_metric: { tags: ['internal'] },
                    },
                }),
            },
        });

        const [explore] = await service.getAvailableExplores({
            user,
            projectUuid,
            availableTags: ['ai'],
        });

        expect(Object.keys(explore.tables.orders.dimensions)).toEqual([
            'visible_dimension',
        ]);
        expect(Object.keys(explore.tables.orders.metrics)).toEqual([
            'visible_metric',
        ]);
    });

    describe('live source explores', () => {
        const liveExplore = (
            name: string,
            connectionUuid: string,
            tags: string[] = [],
        ) => ({
            ...makeExplore({ name, tags }),
            type: ExploreType.API_SOURCE,
            apiSource: { connectionUuid } as Explore['apiSource'],
        });
        const listNames = async (availableTags: string[] | null) =>
            (
                await makeService({
                    explores: {
                        orders: makeExplore({ name: 'orders', tags: ['ai'] }),
                        ga4_sessions: liveExplore('ga4_sessions', 'ga4-uuid', [
                            'ai',
                        ]),
                        hubspot_deals: liveExplore(
                            'hubspot_deals',
                            'hubspot-uuid',
                        ),
                    },
                }).getAvailableExplores({ user, projectUuid, availableTags })
            )
                .map((explore) => explore.name)
                .sort();

        it("keeps only the live explores that share an agent's tag", async () => {
            await expect(listNames(['ai'])).resolves.toEqual([
                'ga4_sessions',
                'orders',
            ]);
        });

        it('keeps every live explore for an agent without tags', async () => {
            await expect(listNames(null)).resolves.toEqual([
                'ga4_sessions',
                'hubspot_deals',
                'orders',
            ]);
        });
    });

    describe('project Tables configuration', () => {
        const makeSelectionService = (
            tableSelection: TablesConfiguration['tableSelection'],
            userAttributes: Record<string, string[]> = {},
        ) =>
            makeService({
                userAttributes,
                explores: {
                    orders: makeExplore({
                        name: 'orders',
                        tags: ['approved', 'ai'],
                    }),
                    customers: makeExplore({
                        name: 'customers',
                        tags: ['internal', 'ai'],
                    }),
                    secure: makeExplore({
                        name: 'secure',
                        tags: ['approved', 'ai'],
                        requiredAttributes: { access_level: '2' },
                    }),
                    payments: makeExplore({
                        name: 'payments',
                        tags: ['approved'],
                    }),
                    virtual_view: {
                        ...makeExplore({ name: 'virtual_view' }),
                        type: ExploreType.VIRTUAL,
                    },
                    orders__daily: {
                        ...makeExplore({
                            name: 'orders__daily',
                            tags: ['approved', 'ai'],
                        }),
                        type: ExploreType.PRE_AGGREGATE,
                        preAggregateSource: {
                            sourceExploreName: 'orders',
                            preAggregateName: 'daily',
                        },
                    },
                    customers__daily: {
                        ...makeExplore({
                            name: 'customers__daily',
                            tags: ['internal', 'ai'],
                        }),
                        type: ExploreType.PRE_AGGREGATE,
                        preAggregateSource: {
                            sourceExploreName: 'customers',
                            preAggregateName: 'daily',
                        },
                    },
                },
                projectModel: {
                    getTablesConfiguration: vi
                        .fn()
                        .mockResolvedValue({ tableSelection }),
                },
            });

        const listNames = async (
            service: AiAgentToolsService,
            availableTags: string[] | null = null,
        ) =>
            (
                await service.getAvailableExplores({
                    user,
                    projectUuid,
                    availableTags,
                })
            )
                .map((explore) => explore.name)
                .sort();

        it('keeps every explore for the entire project', async () => {
            const service = makeSelectionService(
                { type: TableSelectionType.ALL, value: null },
                { access_level: ['2'] },
            );

            await expect(listNames(service)).resolves.toEqual([
                'customers',
                'customers__daily',
                'orders',
                'orders__daily',
                'payments',
                'secure',
                'virtual_view',
            ]);
        });

        it('excludes explores outside a models-in-list selection from listing and lookup', async () => {
            const service = makeSelectionService({
                type: TableSelectionType.WITH_NAMES,
                value: ['orders'],
            });

            await expect(listNames(service)).resolves.toEqual([
                'orders',
                'orders__daily',
                'virtual_view',
            ]);
            await expect(
                service.getExplore({
                    user,
                    projectUuid,
                    availableTags: null,
                    exploreName: 'orders',
                }),
            ).resolves.toMatchObject({ name: 'orders' });
            await expect(
                service.getExplore({
                    user,
                    projectUuid,
                    availableTags: null,
                    exploreName: 'customers',
                }),
            ).rejects.toThrow(NotFoundError);
        });

        it('names the unavailable explore and tells the caller not to retry', async () => {
            const service = makeSelectionService({
                type: TableSelectionType.WITH_NAMES,
                value: ['orders'],
            });

            await expect(
                service.getExplore({
                    user,
                    projectUuid,
                    availableTags: null,
                    exploreName: 'customers',
                }),
            ).rejects.toThrow(
                /Explore "customers" is not available\..*Do not retry this explore/,
            );
        });

        it('excludes explores without a selected tag', async () => {
            const service = makeSelectionService({
                type: TableSelectionType.WITH_TAGS,
                value: ['approved'],
            });

            await expect(listNames(service)).resolves.toEqual([
                'orders',
                'orders__daily',
                'payments',
                'virtual_view',
            ]);
            await expect(
                service.getExplore({
                    user,
                    projectUuid,
                    availableTags: null,
                    exploreName: 'customers',
                }),
            ).rejects.toThrow(NotFoundError);
        });

        it('combines the selection with agent tags and user attributes', async () => {
            const selection = {
                type: TableSelectionType.WITH_TAGS,
                value: ['approved'],
            };

            await expect(
                listNames(makeSelectionService(selection), ['ai']),
            ).resolves.toEqual(['orders', 'orders__daily']);
            await expect(
                listNames(
                    makeSelectionService(selection, { access_level: ['2'] }),
                    ['ai'],
                ),
            ).resolves.toEqual(['orders', 'orders__daily', 'secure']);
        });
    });

    it('adds verified field usage for AI runtime searches but not MCP searches', async () => {
        const searchCatalog = vi.fn(async ({ catalogSearch }) => ({
            data:
                catalogSearch.type === CatalogType.Table
                    ? [
                          {
                              type: CatalogType.Table,
                              name: 'orders',
                              label: 'Orders',
                              description: null,
                              aiHints: null,
                              searchRank: 1,
                              joinedTables: [],
                          },
                      ]
                    : [
                          {
                              type: CatalogType.Field,
                              name: 'orders_count',
                              label: 'Orders Count',
                              tableName: 'orders',
                              fieldType: 'metric',
                              searchRank: 1,
                              description: null,
                              chartUsage: 3,
                          },
                      ],
            pagination: undefined,
        }));
        const service = makeService({
            explores: { orders: makeExplore({ name: 'orders' }) },
            searchCatalog,
            verifiedFieldUsage: new Map([['orders_orders_count::metric', 7]]),
        });

        const aiRuntime = service.createRuntime(makeRuntimeContext());
        const mcpRuntime = service.createRuntime(
            makeRuntimeContext({
                source: 'mcp',
                catalogSearchContext: CatalogSearchContext.MCP,
                defaultQueryExecutionContext:
                    QueryExecutionContext.MCP_RUN_METRIC_QUERY,
            }),
        );

        await expect(
            aiRuntime.findExplores({
                fieldSearchSize: 50,
                searchQuery: 'orders',
            }),
        ).resolves.toMatchObject({
            topMatchingFields: [
                expect.objectContaining({ verifiedChartUsage: 7 }),
            ],
        });

        const mcpResults = await mcpRuntime.findExplores({
            fieldSearchSize: 50,
            searchQuery: 'orders',
        });
        expect(mcpResults.status).toBe('success');
        if (mcpResults.status === 'success') {
            expect(mcpResults.data.topMatchingFields?.[0]).not.toHaveProperty(
                'verifiedChartUsage',
            );
        }
    });

    it.each([
        { source: 'ai_agent' as const, enabled: false, calls: 2 },
        { source: 'ai_agent' as const, enabled: true, calls: 1 },
        { source: 'mcp' as const, enabled: true, calls: 2 },
    ])(
        'caches prerequisites only for enabled agents ($source, $enabled)',
        async ({ source, enabled, calls }) => {
            const findExploresFromCache = vi.fn().mockResolvedValue({});
            const service = makeService({
                projectModel: { findExploresFromCache },
            });
            const context = makeRuntimeContext({ enableRuntimeCache: enabled });
            const runtime =
                source === 'mcp'
                    ? service.createRuntime({ ...context, source: 'mcp' })
                    : service.createRuntime(context);
            await Promise.all([runtime.listExplores(), runtime.listExplores()]);
            expect(findExploresFromCache).toHaveBeenCalledTimes(calls);
        },
    );

    it('returns MCP runtime errors from findExplores instead of throwing', async () => {
        const service = makeService({
            explores: { orders: makeExplore({ name: 'orders' }) },
            searchCatalog: vi
                .fn()
                .mockRejectedValue(new Error('Catalog failed')),
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({
                source: 'mcp',
                catalogSearchContext: CatalogSearchContext.MCP,
                defaultQueryExecutionContext:
                    QueryExecutionContext.MCP_RUN_METRIC_QUERY,
            }),
        );

        const result = await runtime.findExplores({
            fieldSearchSize: 50,
            searchQuery: 'orders',
        });

        expect(result.status).toBe('error');
        if (result.status !== 'error') {
            throw new Error('Expected explore search to fail');
        }
        expect(result.error).toEqual(new Error('Catalog failed'));
    });

    it('returns MCP runtime errors from getExplore instead of throwing', async () => {
        const service = makeService();
        const runtime = service.createRuntime(
            makeRuntimeContext({
                source: 'mcp',
                catalogSearchContext: CatalogSearchContext.MCP,
                defaultQueryExecutionContext:
                    QueryExecutionContext.MCP_RUN_METRIC_QUERY,
            }),
        );

        const result = await runtime.getExplore({ table: 'orders' });

        expect(result.status).toBe('error');
        if (result.status !== 'error') {
            throw new Error('Expected explore lookup to fail');
        }
        expect(result.error).toBeInstanceOf(NotFoundError);
    });

    it('returns MCP runtime per-query errors from findFields instead of throwing', async () => {
        const service = makeService({
            explores: { orders: makeExplore({ name: 'orders' }) },
            searchCatalog: vi
                .fn()
                .mockRejectedValue(new Error('Catalog failed')),
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({
                source: 'mcp',
                catalogSearchContext: CatalogSearchContext.MCP,
                defaultQueryExecutionContext:
                    QueryExecutionContext.MCP_RUN_METRIC_QUERY,
            }),
        );
        const exploreResult = await runtime.getExplore({ table: 'orders' });
        expect(exploreResult.status).toBe('success');
        if (exploreResult.status !== 'success') {
            throw new Error('Expected explore lookup to succeed');
        }

        const result = await runtime.findFields({
            table: 'orders',
            fieldSearchQueries: [{ label: 'orders count' }],
            page: 1,
            pageSize: 15,
            explore: exploreResult.data,
        });

        expect(result.status).toBe('success');
        if (result.status !== 'success') {
            throw new Error('Expected field search to return partial results');
        }
        expect(result.data).toEqual([
            {
                status: 'error',
                searchQuery: 'orders count',
                error: 'Catalog failed',
            },
        ]);
    });

    it('adds required filters to AI runtime explore search metadata only', async () => {
        const requiredFilters = [
            {
                id: 'required-created-date',
                target: { fieldRef: 'created_date' },
                operator: FilterOperator.IN_THE_PAST,
                values: [30],
                settings: { unitOfTime: UnitOfTime.days },
                required: true,
            },
        ];
        const searchCatalog = vi.fn(
            async ({
                catalogSearch,
            }: {
                catalogSearch: { type: CatalogType };
            }) => ({
                data:
                    catalogSearch.type === CatalogType.Table
                        ? [
                              {
                                  type: CatalogType.Table,
                                  name: 'orders',
                                  label: 'Orders',
                                  description: null,
                                  aiHints: null,
                                  searchRank: 1,
                                  joinedTables: [],
                              },
                          ]
                        : [
                              {
                                  type: CatalogType.Field,
                                  name: 'created_date',
                                  label: 'Created Date',
                                  tableName: 'orders',
                                  fieldType: 'dimension',
                                  searchRank: 1,
                                  description: null,
                                  chartUsage: 3,
                              },
                          ],
                pagination: undefined,
            }),
        );
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    requiredFilters,
                }),
            },
            searchCatalog,
        });
        const runtime = service.createRuntime(makeRuntimeContext());

        const results = await runtime.findExplores({
            fieldSearchSize: 50,
            searchQuery: 'orders',
        });

        expect(results).toMatchObject({
            exploreSearchResults: [
                expect.objectContaining({
                    requiredFilters: [
                        {
                            fieldId: 'orders_created_date',
                            fieldRef: 'created_date',
                            tableName: 'orders',
                            operator: FilterOperator.IN_THE_PAST,
                            values: [30],
                            settings: { unitOfTime: UnitOfTime.days },
                            required: true,
                        },
                    ],
                }),
            ],
        });
        expect(results.topMatchingFields?.[0]).not.toHaveProperty(
            'requiredFilter',
        );
    });

    const denySpaceAccessModel = () => ({
        hasSpaceWithPathAndUuids: vi.fn().mockResolvedValue(false),
    });

    const makeDashboardContent = (spaceSlug: string) => ({
        slug: 'test-dashboard',
        name: 'Test dashboard',
        description: 'Test dashboard',
        spaceSlug,
        version: 1,
        verified: false,
        verification: null,
        tiles: [],
        tabs: [],
        filters: {
            dimensions: [],
            metrics: [],
            tableCalculations: [],
        },
    });

    it('does not search MCP field values when the field is outside the scoped explore', async () => {
        const searchFieldUniqueValues = vi.fn();
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    dimensions: {
                        status: {
                            name: 'status',
                            table: 'orders',
                            type: 'string',
                        },
                    },
                }),
            },
            searchFieldUniqueValues,
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({
                source: 'mcp',
                catalogSearchContext: CatalogSearchContext.MCP,
                defaultQueryExecutionContext:
                    QueryExecutionContext.MCP_RUN_METRIC_QUERY,
            }),
        );

        await expect(
            runtime.searchFieldValues({
                table: 'orders',
                fieldId: 'orders_hidden',
                query: 'x',
            }),
        ).rejects.toThrow(NotFoundError);
        expect(searchFieldUniqueValues).not.toHaveBeenCalled();
    });

    it.each([
        ['an explore outside the agent tags', 'payments', 'payments_method'],
        ['a field outside the agent tags', 'orders', 'orders_email'],
        ['a field that does not exist', 'orders', 'orders_hidden'],
    ])(
        'does not search agent field values for %s',
        async (_case, table, fieldId) => {
            const searchFieldUniqueValues = vi.fn();
            const searchFieldValuesAndWait = vi.fn();
            const dimension = (name: string, tags?: string[]) => ({
                fieldType: FieldType.DIMENSION,
                type: DimensionType.STRING,
                name,
                table: name === 'method' ? 'payments' : 'orders',
                tags,
            });
            const service = makeService({
                explores: {
                    orders: makeExplore({
                        name: 'orders',
                        dimensions: {
                            status: dimension('status', ['ai']),
                            email: dimension('email', ['internal']),
                        },
                    }),
                    payments: makeExplore({
                        name: 'payments',
                        tags: ['internal'],
                        dimensions: { method: dimension('method') },
                    }),
                },
                searchFieldUniqueValues,
                asyncQueryService: { searchFieldValuesAndWait },
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({ source: 'ai_agent', tags: ['ai'] }),
            );

            await expect(
                runtime.searchFieldValues({ table, fieldId, query: 'x' }),
            ).rejects.toThrow(NotFoundError);
            expect(searchFieldUniqueValues).not.toHaveBeenCalled();
            expect(searchFieldValuesAndWait).not.toHaveBeenCalled();
        },
    );

    it('searches agent field values for a field inside the agent tags', async () => {
        const searchFieldUniqueValues = vi
            .fn()
            .mockResolvedValue({ results: ['shipped'] });
        const service = makeService({
            explores: {
                orders: makeExplore({
                    name: 'orders',
                    dimensions: {
                        status: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.STRING,
                            name: 'status',
                            table: 'orders',
                            tags: ['ai'],
                        },
                    },
                }),
            },
            searchFieldUniqueValues,
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ source: 'ai_agent', tags: ['ai'] }),
        );

        await expect(
            runtime.searchFieldValues({
                table: 'orders',
                fieldId: 'orders_status',
                query: 'ship',
            }),
        ).resolves.toEqual(['shipped']);
    });

    it('does not read content outside the scoped agent spaces', async () => {
        const dashboardService = { getByIdOrSlug: vi.fn() };
        const service = makeService({
            spaceModel: denySpaceAccessModel(),
            dashboardService,
            coderService: {
                getDashboardsForRead: vi.fn().mockResolvedValue({
                    dashboards: [makeDashboardContent('blocked-space')],
                }),
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
        );

        await expect(
            runtime.readContent({ slug: 'test-dashboard', type: 'dashboard' }),
        ).rejects.toThrow(NotFoundError);
        expect(dashboardService.getByIdOrSlug).not.toHaveBeenCalled();
    });

    it('does not fetch dashboard charts outside the scoped agent spaces', async () => {
        const getDashboardCharts = vi.fn();
        const service = makeService({
            dashboardService: {
                getByIdOrSlug: vi.fn().mockResolvedValue({
                    spaceUuid: 'blocked-space-uuid',
                }),
                getDashboardCharts,
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
        );

        await expect(
            runtime.getDashboardCharts({
                dashboardUuid: 'blocked-dashboard-uuid',
                page: 1,
                pageSize: 20,
            }),
        ).rejects.toThrow(NotFoundError);
        expect(getDashboardCharts).not.toHaveBeenCalled();
    });

    it('fetches dashboard charts inside the scoped agent spaces', async () => {
        const getDashboardCharts = vi.fn().mockResolvedValue({
            dashboardName: 'Allowed Dashboard',
            charts: [],
            pagination: {
                page: 1,
                pageSize: 20,
                totalResults: 0,
                totalPageCount: 0,
            },
        });
        const service = makeService({
            dashboardService: {
                getByIdOrSlug: vi.fn().mockResolvedValue({
                    spaceUuid: 'allowed-space-uuid',
                }),
                getDashboardCharts,
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
        );

        await expect(
            runtime.getDashboardCharts({
                dashboardUuid: 'allowed-dashboard-uuid',
                page: 1,
                pageSize: 20,
            }),
        ).resolves.toEqual({
            dashboardName: 'Allowed Dashboard',
            charts: [],
            pagination: {
                page: 1,
                pageSize: 20,
                totalResults: 0,
                totalPageCount: 0,
            },
        });
        expect(getDashboardCharts).toHaveBeenCalledWith(
            user,
            projectUuid,
            'allowed-dashboard-uuid',
            1,
            20,
        );
    });

    it('does not run saved chart queries outside the scoped agent spaces', async () => {
        const executeSavedChartQueryAndGetResults = vi.fn();
        const service = makeService({
            savedChartService: {
                get: vi.fn().mockResolvedValue({
                    spaceUuid: 'blocked-space-uuid',
                }),
            },
            asyncQueryService: {
                executeSavedChartQueryAndGetResults,
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
        );

        await expect(
            runtime.runSavedChartQuery({
                chartUuid: 'blocked-chart-uuid',
                dashboardSlug: null,
                limit: 100,
            }),
        ).rejects.toThrow(NotFoundError);
        expect(executeSavedChartQueryAndGetResults).not.toHaveBeenCalled();
    });

    it('does not return saved charts outside the scoped agent spaces', async () => {
        const get = vi.fn().mockResolvedValue({
            uuid: 'blocked-chart-uuid',
            spaceUuid: 'blocked-space-uuid',
        });
        const service = makeService({
            savedChartService: { get },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
        );

        await expect(
            runtime.getSavedChart('blocked-chart-uuid'),
        ).rejects.toThrow(NotFoundError);
    });

    it('returns saved charts inside the scoped agent spaces', async () => {
        const savedChart = {
            uuid: 'allowed-chart-uuid',
            spaceUuid: 'allowed-space-uuid',
        };
        const get = vi.fn().mockResolvedValue(savedChart);
        const service = makeService({
            savedChartService: { get },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
        );

        await expect(runtime.getSavedChart('allowed-chart-uuid')).resolves.toBe(
            savedChart,
        );
    });

    it('runs saved chart queries inside the scoped agent spaces', async () => {
        const onQueryPrepared = vi.fn();
        const executeSavedChartQueryAndGetResults = vi
            .fn()
            .mockResolvedValue({ rows: [] });
        const service = makeService({
            savedChartService: {
                get: vi.fn().mockResolvedValue({
                    spaceUuid: 'allowed-space-uuid',
                }),
            },
            asyncQueryService: {
                executeSavedChartQueryAndGetResults,
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
        );

        await expect(
            runtime.runSavedChartQuery({
                chartUuid: 'allowed-chart-uuid',
                dashboardSlug: null,
                limit: 100,
                onQueryPrepared,
            }),
        ).resolves.toEqual({ rows: [] });
        expect(executeSavedChartQueryAndGetResults).toHaveBeenCalledWith(
            {
                account,
                projectUuid,
                chartUuid: 'allowed-chart-uuid',
                limit: 100,
                context: QueryExecutionContext.AI,
                querySurface: QuerySurface.SLACK,
            },
            undefined,
            onQueryPrepared,
        );
    });

    it("runs saved chart queries with the embedded viewer's attributes", async () => {
        const executeSavedChartQueryAndGetResults = vi
            .fn()
            .mockResolvedValue({ rows: [] });
        const service = makeService({
            savedChartService: {
                get: vi.fn().mockResolvedValue({
                    spaceUuid: 'allowed-space-uuid',
                }),
            },
            asyncQueryService: { executeSavedChartQueryAndGetResults },
        });

        await service
            .createRuntime(makeRuntimeContext(viewerIdentity))
            .runSavedChartQuery({
                chartUuid: 'allowed-chart-uuid',
                dashboardSlug: null,
                limit: 100,
            });

        expect(executeSavedChartQueryAndGetResults).toHaveBeenCalledWith(
            expect.objectContaining(viewerIdentity),
            undefined,
            undefined,
        );
    });

    it('checks the warehouse budget at the saved-chart query boundary', async () => {
        const executeSavedChartQueryAndGetResults = vi.fn();
        const onWarehouseQuery = vi
            .fn()
            .mockRejectedValue(
                new Error('Deep Research exceeded its warehouse-query budget'),
            );
        const service = makeService({
            savedChartService: {
                get: vi.fn().mockResolvedValue({
                    spaceUuid: 'allowed-space-uuid',
                }),
            },
            asyncQueryService: {
                executeSavedChartQueryAndGetResults,
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({
                spaceAccess: ['allowed-space-uuid'],
                onWarehouseQuery,
            }),
        );

        await expect(
            runtime.runSavedChartQuery({
                chartUuid: 'allowed-chart-uuid',
                dashboardSlug: null,
                limit: 100,
            }),
        ).rejects.toThrow('Deep Research exceeded its warehouse-query budget');
        expect(onWarehouseQuery).toHaveBeenCalledOnce();
        expect(executeSavedChartQueryAndGetResults).not.toHaveBeenCalled();
    });

    it('does not run dashboard chart queries outside the scoped agent spaces', async () => {
        const executeDashboardChartQueryAndGetResults = vi.fn();
        const service = makeService({
            dashboardService: {
                getByIdOrSlug: vi.fn().mockResolvedValue({
                    spaceUuid: 'blocked-space-uuid',
                    tiles: [],
                }),
            },
            asyncQueryService: {
                executeDashboardChartQueryAndGetResults,
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
        );

        await expect(
            runtime.runSavedChartQuery({
                chartUuid: 'blocked-chart-uuid',
                dashboardSlug: 'blocked-dashboard',
                limit: 100,
            }),
        ).rejects.toThrow(NotFoundError);
        expect(executeDashboardChartQueryAndGetResults).not.toHaveBeenCalled();
    });

    describe('saved chart queries for a tag-scoped agent', () => {
        const dimension = (name: string, tags: string[]) => ({
            fieldType: FieldType.DIMENSION,
            type: DimensionType.STRING,
            name,
            table: 'orders',
            tags,
        });
        const explores = {
            orders: makeExplore({
                name: 'orders',
                dimensions: {
                    status: dimension('status', ['ai']),
                    email: dimension('email', ['internal']),
                },
            }),
            payments: makeExplore({ name: 'payments', tags: ['internal'] }),
        };
        const chartOn = (exploreName: string, dimensions: string[]) => ({
            uuid: 'chart-uuid',
            spaceUuid: 'space-uuid',
            metricQuery: { exploreName, dimensions, metrics: [] },
        });
        const setup = (savedChart: ReturnType<typeof chartOn>) => {
            const executeSavedChartQueryAndGetResults = vi
                .fn()
                .mockResolvedValue({ rows: [] });
            const executeDashboardChartQueryAndGetResults = vi
                .fn()
                .mockResolvedValue({ rows: [] });
            const service = makeService({
                explores,
                savedChartService: {
                    get: vi.fn().mockResolvedValue(savedChart),
                },
                dashboardService: {
                    getByIdOrSlug: vi.fn().mockResolvedValue({
                        uuid: 'dashboard-uuid',
                        spaceUuid: 'space-uuid',
                        filters: {
                            dimensions: [],
                            metrics: [],
                            tableCalculations: [],
                        },
                        config: { isDateZoomDisabled: true },
                        tiles: [
                            {
                                uuid: 'tile-uuid',
                                type: DashboardTileTypes.SAVED_CHART,
                                properties: { savedChartUuid: 'chart-uuid' },
                            },
                        ],
                    }),
                },
                asyncQueryService: {
                    executeSavedChartQueryAndGetResults,
                    executeDashboardChartQueryAndGetResults,
                },
            });
            return {
                runtime: service.createRuntime(
                    makeRuntimeContext({ tags: ['ai'] }),
                ),
                executeSavedChartQueryAndGetResults,
                executeDashboardChartQueryAndGetResults,
            };
        };

        describe.each([
            ['a chart', null],
            ['a dashboard chart', 'dashboard'],
        ])('%s', (_source, dashboardSlug) => {
            it.each([
                ['an explore outside the agent tags', chartOn('payments', [])],
                [
                    'a field outside the agent tags',
                    chartOn('orders', ['orders_status', 'orders_email']),
                ],
            ])('does not run on %s', async (_case, savedChart) => {
                const {
                    runtime,
                    executeSavedChartQueryAndGetResults,
                    executeDashboardChartQueryAndGetResults,
                } = setup(savedChart);

                await expect(
                    runtime.runSavedChartQuery({
                        chartUuid: 'chart-uuid',
                        dashboardSlug,
                        limit: 100,
                    }),
                ).rejects.toThrow(NotFoundError);
                expect(
                    executeSavedChartQueryAndGetResults,
                ).not.toHaveBeenCalled();
                expect(
                    executeDashboardChartQueryAndGetResults,
                ).not.toHaveBeenCalled();
            });

            it('runs on fields inside the agent tags', async () => {
                const { runtime } = setup(chartOn('orders', ['orders_status']));

                await expect(
                    runtime.runSavedChartQuery({
                        chartUuid: 'chart-uuid',
                        dashboardSlug,
                        limit: 100,
                    }),
                ).resolves.toEqual({ rows: [] });
            });
        });
    });

    describe('date zoom on a dashboard chart query', () => {
        const zoomControls = {
            controls: [
                { uuid: 'zoom-1', name: 'Revenue zoom', granularity: 'Day' },
            ],
            tileTargets: {
                'tile-1': {
                    controlUuid: 'zoom-1',
                    fieldId: 'orders_date',
                    tableName: 'orders',
                },
            },
        };
        const zoomConfig = {
            isDateZoomDisabled: false,
            defaultDateZoomGranularity: 'Month',
            dateZoomConfig: zoomControls,
        };
        const tableChart = {
            chartConfig: { type: 'table' },
            metricQuery: { exploreName: 'orders' },
        };
        const runDashboardChart = async ({
            chartUuid,
            config = zoomConfig,
            threadOverrides,
            savedChart = tableChart,
            runtimeContext = {},
        }: {
            chartUuid: string;
            config?: Record<string, unknown>;
            // Undefined: the runtime has no thread
            threadOverrides?: Record<string, unknown> | null;
            savedChart?: Record<string, unknown>;
            runtimeContext?: Partial<typeof viewerIdentity>;
        }) => {
            const executeDashboardChartQueryAndGetResults = vi
                .fn()
                .mockResolvedValue({ rows: [] });
            const getSavedChart = vi.fn().mockResolvedValue(savedChart);
            const findThreadDashboardRuntimeOverrides = vi
                .fn()
                .mockResolvedValue(threadOverrides ?? null);
            const service = makeService({
                dashboardService: {
                    getByIdOrSlug: vi.fn().mockResolvedValue({
                        uuid: 'dashboard-uuid',
                        spaceUuid: 'allowed-space-uuid',
                        filters: {
                            dimensions: [],
                            metrics: [],
                            tableCalculations: [],
                        },
                        config,
                        tiles: ['chart-1', 'chart-2'].map((uuid, index) => ({
                            uuid: `tile-${index + 1}`,
                            type: DashboardTileTypes.SAVED_CHART,
                            properties: { savedChartUuid: uuid },
                        })),
                    }),
                },
                savedChartModel: { get: getSavedChart },
                projectService: {
                    getExplore: vi.fn().mockResolvedValue(
                        makeExplore({
                            name: 'orders',
                            dimensions: {
                                date: {
                                    name: 'date',
                                    table: 'orders',
                                    type: DimensionType.DATE,
                                },
                            },
                        }),
                    ),
                },
                aiAgentModel: { findThreadDashboardRuntimeOverrides },
                asyncQueryService: { executeDashboardChartQueryAndGetResults },
            });
            await service
                .createRuntime(
                    makeRuntimeContext({
                        ...runtimeContext,
                        ...(threadOverrides === undefined
                            ? {}
                            : { threadUuid: 'thread-uuid' }),
                    }),
                )
                .runSavedChartQuery({
                    chartUuid,
                    dashboardSlug: 'dashboard',
                    limit: 100,
                });
            const [queryArgs] =
                executeDashboardChartQueryAndGetResults.mock.calls[0];
            return {
                dateZoom: queryArgs.dateZoom,
                queryArgs,
                getSavedChart,
                findThreadDashboardRuntimeOverrides,
            };
        };
        const zoomPick = (isViewerPick?: boolean) => ({
            uuid: 'zoom-1',
            name: 'Revenue zoom',
            granularity: 'Year',
            tiles: [],
            ...(isViewerPick === undefined ? {} : { isViewerPick }),
        });
        const picks = {
            dateZoom: { granularity: 'Week' },
            dateZoomControls: [zoomPick(true)],
        };

        it("runs the tile with the embedded viewer's attributes", async () => {
            const { queryArgs } = await runDashboardChart({
                chartUuid: 'chart-2',
                runtimeContext: viewerIdentity,
            });
            expect(queryArgs).toMatchObject(viewerIdentity);
        });

        it.each([
            {
                name: "the viewer's dashboard-wide pick on a tile following no control",
                chartUuid: 'chart-2',
                threadOverrides: picks,
                expected: { granularity: 'Week' },
            },
            {
                name: "the viewer's pick on the named zoom the tile follows",
                chartUuid: 'chart-1',
                threadOverrides: picks,
                expected: { granularity: 'Year', xAxisFieldId: 'orders_date' },
            },
            {
                name: 'the saved grain of a named zoom whose stored grain was not a pick, as the saved one may have changed since',
                chartUuid: 'chart-1',
                threadOverrides: { dateZoomControls: [zoomPick(false)] },
                expected: { granularity: 'Day', xAxisFieldId: 'orders_date' },
            },
            {
                name: 'the saved grain of a named zoom stored before picks were marked',
                chartUuid: 'chart-1',
                threadOverrides: { dateZoomControls: [zoomPick()] },
                expected: { granularity: 'Day', xAxisFieldId: 'orders_date' },
            },
            {
                name: 'no zoom once the viewer cleared the dashboard-wide one',
                chartUuid: 'chart-2',
                threadOverrides: { dateZoom: null },
                expected: undefined,
            },
            {
                name: 'the saved default when the thread state says nothing about date zoom',
                chartUuid: 'chart-2',
                threadOverrides: { activeTab: { uuid: 'tab', name: 'Tab' } },
                expected: { granularity: 'Month' },
            },
            {
                name: 'the saved grain of the named zoom when the thread has no view state',
                chartUuid: 'chart-1',
                threadOverrides: null,
                expected: { granularity: 'Day', xAxisFieldId: 'orders_date' },
            },
            {
                name: 'the saved default grain without a thread',
                chartUuid: 'chart-2',
                threadOverrides: undefined,
                expected: { granularity: 'Month' },
            },
            {
                name: 'no zoom for a saved default on a dashboard with date zoom disabled',
                chartUuid: 'chart-2',
                config: { ...zoomConfig, isDateZoomDisabled: true },
                threadOverrides: undefined,
                expected: undefined,
            },
            {
                name: "the viewer's pick on a dashboard that saves no zoom",
                chartUuid: 'chart-2',
                config: { isDateZoomDisabled: false },
                threadOverrides: { dateZoom: { granularity: 'Week' } },
                expected: { granularity: 'Week' },
            },
            {
                name: 'the dashboard-wide grain to a tile whose named zoom no longer exists',
                chartUuid: 'chart-1',
                config: {
                    ...zoomConfig,
                    dateZoomConfig: { ...zoomControls, controls: [] },
                },
                threadOverrides: undefined,
                expected: { granularity: 'Month' },
            },
        ])(
            'applies $name',
            async ({ chartUuid, config, threadOverrides, expected }) => {
                const { dateZoom } = await runDashboardChart({
                    chartUuid,
                    config,
                    threadOverrides,
                });
                expect(dateZoom).toEqual(expected);
            },
        );

        it('applies the grain alone, with no chart load, to a tile whose named zoom targets no field', async () => {
            const { dateZoom, queryArgs, getSavedChart } =
                await runDashboardChart({
                    chartUuid: 'chart-1',
                    config: {
                        ...zoomConfig,
                        dateZoomConfig: {
                            ...zoomControls,
                            tileTargets: {
                                'tile-1': {
                                    controlUuid: 'zoom-1',
                                    fieldId: null,
                                    tableName: null,
                                },
                            },
                        },
                    },
                });
            expect(dateZoom).toEqual({ granularity: 'Day' });
            expect(getSavedChart).not.toHaveBeenCalled();
            expect(queryArgs).not.toHaveProperty('preloadedSavedChart');
        });

        it('targets the time x-axis of a cartesian chart and hands the loaded chart to the query', async () => {
            const savedChart = {
                chartConfig: {
                    type: 'cartesian',
                    config: {
                        layout: { xField: 'orders_date' },
                        eChartsConfig: {},
                    },
                },
                metricQuery: { exploreName: 'orders' },
            };
            const { dateZoom, queryArgs, getSavedChart } =
                await runDashboardChart({ chartUuid: 'chart-2', savedChart });
            expect(dateZoom).toEqual({
                granularity: 'Month',
                xAxisFieldId: 'orders_date',
            });
            expect(getSavedChart).toHaveBeenCalledOnce();
            expect(queryArgs.preloadedSavedChart).toBe(savedChart);
        });

        it('reads nothing extra for a dashboard with no zoom and no thread', async () => {
            const {
                dateZoom,
                queryArgs,
                getSavedChart,
                findThreadDashboardRuntimeOverrides,
            } = await runDashboardChart({
                chartUuid: 'chart-2',
                config: { isDateZoomDisabled: false },
            });
            expect(dateZoom).toBeUndefined();
            expect(queryArgs).not.toHaveProperty('dateZoom');
            expect(findThreadDashboardRuntimeOverrides).not.toHaveBeenCalled();
            expect(getSavedChart).not.toHaveBeenCalled();
        });
    });

    it('does not create content outside the scoped agent spaces', async () => {
        const upsertDashboard = vi.fn();
        const service = makeService({
            spaceModel: denySpaceAccessModel(),
            coderService: { upsertDashboard },
            aiAgentContentValidation: { validateNewContent: vi.fn() },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
        );

        await expect(
            runtime.createContent({
                type: 'dashboard',
                content: makeDashboardContent('blocked-space'),
            }),
        ).rejects.toThrow(NotFoundError);
        expect(upsertDashboard).not.toHaveBeenCalled();
    });

    it('does not edit content into a space outside the scoped agent spaces', async () => {
        const upsertDashboard = vi.fn();
        const service = makeService({
            spaceModel: denySpaceAccessModel(),
            dashboardService: {
                getByIdOrSlug: vi
                    .fn()
                    .mockResolvedValue({ uuid: 'dashboard-uuid' }),
            },
            coderService: {
                getDashboardsForRead: vi.fn().mockResolvedValue({
                    dashboards: [makeDashboardContent('allowed-space')],
                }),
                getCurrentContentVersionBySlug: vi.fn().mockResolvedValue({
                    versionUuid: 'version-before',
                }),
                upsertDashboard,
            },
            aiAgentContentValidation: {
                validatePatch: vi.fn(),
                validateContent: vi.fn(),
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
        );

        await expect(
            runtime.editContent({
                slug: 'test-dashboard',
                type: 'dashboard',
                patch: [
                    {
                        op: 'replace',
                        path: '/spaceSlug',
                        value: 'blocked-space',
                    },
                ],
            }),
        ).rejects.toThrow(NotFoundError);
        expect(upsertDashboard).not.toHaveBeenCalled();
    });

    // Charts (commonly table charts) can be stored with a null chartConfig.config.
    // The chart-as-code schema rejects null, so without normalization any patch —
    // even one that never touches config — fails validation. This exercises the
    // real validator to guard the null -> absent normalization in editContent.
    const makeChartContent = (config: unknown) => ({
        name: 'Null config table chart',
        description: 'Original description',
        tableName: 'orders',
        slug: 'null-config-chart',
        metricQuery: {
            exploreName: 'orders',
            dimensions: [],
            metrics: ['orders_count'],
            filters: {},
            sorts: [],
            limit: 500,
            tableCalculations: [],
        },
        chartConfig: { type: 'table', config },
        tableConfig: { columnOrder: [] },
        spaceSlug: 'allowed-space',
        dashboardSlug: null,
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
    });

    it('edits a chart whose stored chartConfig.config is null', async () => {
        const upsertChart = vi.fn().mockResolvedValue({
            charts: [{ data: { uuid: 'chart-uuid' } }],
        });
        const service = makeService({
            savedChartService: {
                get: vi.fn().mockResolvedValue({ uuid: 'chart-uuid' }),
            },
            coderService: {
                getChartsForRead: vi
                    .fn()
                    .mockResolvedValue({ charts: [makeChartContent(null)] }),
                getCurrentContentVersionBySlug: vi
                    .fn()
                    .mockResolvedValue({ versionUuid: 'version' }),
                upsertChart,
            },
            // Use the real validator so the null-config normalization is exercised.
            aiAgentContentValidation:
                new AiAgentContentValidation() as unknown as Record<
                    string,
                    unknown
                >,
        });
        const runtime = service.createRuntime(makeRuntimeContext());

        await expect(
            runtime.editContent({
                slug: 'null-config-chart',
                type: 'chart',
                patch: [
                    {
                        op: 'replace',
                        path: '/description',
                        value: 'Updated description',
                    },
                ],
            }),
        ).resolves.toBeDefined();
    });

    it('names the actual type instead of editing a SQL chart as a chart', async () => {
        const upsertChart = vi.fn();
        const upsertSqlChart = vi.fn();
        const service = makeService({
            coderService: {
                getChartsForRead: vi.fn().mockResolvedValue({ charts: [] }),
                getDashboardsForRead: vi
                    .fn()
                    .mockResolvedValue({ dashboards: [] }),
                getSqlChartsForRead: vi.fn().mockResolvedValue({
                    sqlCharts: [
                        {
                            slug: 'orders-by-status',
                            spaceSlug: 'allowed-space',
                        },
                    ],
                }),
                upsertChart,
                upsertSqlChart,
            },
            savedSqlService: {
                assertCanViewSqlChartBySlug: vi
                    .fn()
                    .mockResolvedValue(undefined),
            },
            aiAgentContentValidation: { validatePatch: vi.fn() },
        });
        const runtime = service.createRuntime(makeRuntimeContext());

        await expect(
            runtime.editContent({
                slug: 'orders-by-status',
                type: 'chart',
                patch: [{ op: 'replace', path: '/name', value: 'Orders' }],
            }),
        ).rejects.toThrow(
            'No chart "orders-by-status" could be edited; "orders-by-status" is a sql_chart. Edit it with type sql_chart.',
        );
        expect(upsertChart).not.toHaveBeenCalled();
        expect(upsertSqlChart).not.toHaveBeenCalled();
    });

    describe('agent merge authoring', () => {
        const merge: SavedMergeDefinition = {
            queries: {
                returns: {
                    explore: 'returns',
                    dimensions: ['returns_status'],
                    metrics: ['returns_count'],
                },
            },
            join: MergeJoinType.FULL,
            keys: { orders_status: ['returns.returns_status'] },
            limit: 500,
        };
        const mergedChart = {
            ...makeChartContent({}),
            metricQuery: {
                ...makeChartContent({}).metricQuery,
                dimensions: ['orders_status'],
                filters: {
                    dimensions: {
                        id: 'stored-group',
                        and: [
                            {
                                id: 'stored-rule',
                                target: { fieldId: 'orders_status' },
                                operator: FilterOperator.EQUALS,
                                values: ['completed'],
                            },
                        ],
                    },
                },
            },
            merge,
        };
        const makeChartService = (stored: Record<string, unknown>) => {
            const upsertChart = vi.fn().mockResolvedValue({
                charts: [{ data: { uuid: 'chart-uuid', slug: stored.slug } }],
            });
            const service = makeService({
                savedChartService: {
                    get: vi.fn().mockResolvedValue({ uuid: 'chart-uuid' }),
                },
                coderService: {
                    getChartsForRead: vi
                        .fn()
                        .mockResolvedValue({ charts: [stored] }),
                    getCurrentContentVersionBySlug: vi
                        .fn()
                        .mockResolvedValue({ versionUuid: 'version' }),
                    upsertChart,
                },
                aiAgentContentValidation: {
                    validatePatch: vi.fn(),
                    validateContent: vi.fn(),
                    validateNewContent: vi.fn(),
                },
            });
            return { service, upsertChart };
        };
        const editChart = (
            stored: Record<string, unknown>,
            patch: unknown[],
            source: 'ai_agent' | 'mcp' = 'ai_agent',
        ) => {
            const { service, upsertChart } = makeChartService(stored);
            const runtime =
                source === 'mcp'
                    ? service.createRuntime(
                          makeRuntimeContext({ source: 'mcp' }),
                      )
                    : service.createRuntime(makeRuntimeContext());
            return {
                upsertChart,
                edit: runtime.editContent({
                    slug: 'null-config-chart',
                    type: 'chart',
                    patch,
                }),
            };
        };
        const refusal = 'Merge queries are not supported by the agent.';

        it('refuses a chart created with a merge', async () => {
            const { service, upsertChart } = makeChartService(
                makeChartContent({}),
            );
            await expect(
                service.createRuntime(makeRuntimeContext()).createContent({
                    type: 'chart',
                    content: {
                        ...mergedChart,
                        chartConfig: { type: ChartType.TABLE },
                        dashboardSlug: undefined,
                        updatedAt: new Date(),
                    },
                }),
            ).rejects.toThrow(refusal);
            expect(upsertChart).not.toHaveBeenCalled();
        });

        it.each([
            [
                'adds a merge',
                makeChartContent({}),
                [{ op: 'add', path: '/merge', value: merge }],
            ],
            [
                'changes the merge',
                mergedChart,
                [{ op: 'replace', path: '/merge/join', value: 'inner' }],
            ],
            [
                'removes the merge',
                mergedChart,
                [{ op: 'remove', path: '/merge' }],
            ],
            [
                'changes the metrics feeding the merge',
                mergedChart,
                [
                    {
                        op: 'replace',
                        path: '/metricQuery/metrics',
                        value: ['orders_total_revenue'],
                    },
                ],
            ],
            [
                'changes the filters feeding the merge',
                mergedChart,
                [
                    {
                        op: 'replace',
                        path: '/metricQuery/filters/dimensions/and/0/values',
                        value: ['returned'],
                    },
                ],
            ],
            [
                'changes the explore through tableName',
                mergedChart,
                [{ op: 'replace', path: '/tableName', value: 'customers' }],
            ],
            [
                'changes the parameters feeding the merge',
                mergedChart,
                [{ op: 'add', path: '/parameters', value: { region: 'EMEA' } }],
            ],
            [
                'moves it to another space while changing tableName',
                mergedChart,
                [
                    { op: 'replace', path: '/spaceSlug', value: 'reports' },
                    { op: 'replace', path: '/tableName', value: 'customers' },
                ],
            ],
            [
                'changes a field outside the presentation allowlist',
                mergedChart,
                [{ op: 'add', path: '/futureSetting', value: true }],
            ],
        ])('refuses an edit that %s', async (_label, stored, patch) => {
            const { edit, upsertChart } = editChart(stored, patch);
            await expect(edit).rejects.toThrow(refusal);
            expect(upsertChart).not.toHaveBeenCalled();
        });

        it.each([
            [
                'renames it and changes its visualization',
                [
                    { op: 'replace', path: '/name', value: 'Renamed' },
                    {
                        op: 'replace',
                        path: '/chartConfig',
                        value: { type: 'big_number' },
                    },
                ],
            ],
            [
                'drops filter ids',
                [
                    {
                        op: 'remove',
                        path: '/metricQuery/filters/dimensions/and/0/id',
                    },
                ],
            ],
            [
                'adds merge fields the parser defaults',
                [{ op: 'add', path: '/merge/sort', value: [] }],
            ],
            [
                'changes decimal places through a format override',
                [
                    {
                        op: 'add',
                        path: '/metricQuery/metricOverrides',
                        value: {
                            orders_count: {
                                formatOptions: { type: 'default', round: 2 },
                            },
                        },
                    },
                ],
            ],
            [
                'moves it to another space and re-slugs it',
                [
                    { op: 'replace', path: '/spaceSlug', value: 'reports' },
                    { op: 'replace', path: '/slug', value: 'merged-orders' },
                ],
            ],
            [
                'changes its table and pivot config',
                [
                    {
                        op: 'replace',
                        path: '/tableConfig',
                        value: { columnOrder: ['orders_count'] },
                    },
                    {
                        op: 'add',
                        path: '/pivotConfig',
                        value: { columns: [] },
                    },
                ],
            ],
        ])('allows a merged chart edit that %s', async (_label, patch) => {
            const { edit, upsertChart } = editChart(mergedChart, patch);
            await edit;
            expect(upsertChart).toHaveBeenCalledOnce();
        });

        it('leaves MCP chart merges to the content-as-code contract', async () => {
            const { edit, upsertChart } = editChart(
                mergedChart,
                [
                    { op: 'replace', path: '/merge/join', value: 'inner' },
                    {
                        op: 'replace',
                        path: '/metricQuery/metrics',
                        value: ['orders_total_revenue'],
                    },
                ],
                'mcp',
            );
            await edit;
            expect(upsertChart.mock.calls[0][3]).toMatchObject({
                merge: { join: 'inner' },
            });
        });
    });

    describe('composer charts', () => {
        const composerChartAsCode = {
            contentType: 'composer_chart',
            version: 1,
            slug: 'revenue-vs-target',
            name: 'Revenue vs target',
            description: null,
            dashboardSlug: 'sales',
            spaceSlug: 'allowed-space',
            pipeline: { schemaVersion: 1, terminalNodeId: 'joined', nodes: [] },
            chart: { schemaVersion: 1, columns: [] },
        };
        const composerTile = {
            uuid: 'tile-uuid',
            type: 'composer_chart',
            properties: {
                composerChartUuid: 'composer-chart-uuid',
                chartName: 'Revenue vs target',
                chartSlug: 'revenue-vs-target',
            },
        };
        const salesDashboard = {
            uuid: 'dashboard-uuid',
            slug: 'sales',
            spaceUuid: 'allowed-space-uuid',
            filters: { dimensions: [], metrics: [], tableCalculations: [] },
            tiles: [composerTile],
        };
        const storedComposerChart = {
            uuid: 'composer-chart-uuid',
            slug: 'revenue-vs-target',
            name: 'Revenue vs target',
            pipeline: { terminalNodeId: 'joined', nodes: [] },
        };
        const makeComposerService = ({
            flagEnabled = true,
            getComposerChartForRead = vi.fn().mockResolvedValue({
                composerChart: composerChartAsCode,
                composerChartUuid: 'composer-chart-uuid',
                spaceUuid: 'allowed-space-uuid',
            }),
        }: {
            flagEnabled?: boolean;
            getComposerChartForRead?: import('vitest').Mock;
        } = {}) => {
            const run = vi.fn().mockResolvedValue({
                queries: [
                    {
                        nodeId: 'orders',
                        sourceType: 'semantic_layer',
                        queryUuid: 'orders-query',
                    },
                    {
                        nodeId: 'joined',
                        sourceType: 'sql',
                        queryUuid: 'joined-query',
                    },
                ],
            });
            const runChart = vi.fn().mockResolvedValue({
                queries: [{ nodeId: 'joined', queryUuid: 'joined-query' }],
            });
            const getAsyncQueryResults = vi.fn().mockResolvedValue({
                status: QueryHistoryStatus.READY,
                columns: { month: {}, revenue: {} },
                rows: [{ month: '2026-01', revenue: 120 }],
            });
            const service = makeService({
                coderService: { getComposerChartForRead },
                dashboardService: {
                    getByIdOrSlug: vi.fn().mockResolvedValue(salesDashboard),
                },
                composerChartService: {
                    get: vi.fn().mockResolvedValue(storedComposerChart),
                    isEnabled: vi.fn().mockResolvedValue(flagEnabled),
                    runWithSavedDashboardState: run,
                    runChart,
                },
                asyncQueryService: {
                    getAsyncQueryResults,
                    getQueryExecutionStats: vi.fn().mockResolvedValue(null),
                },
            });
            return { service, run, runChart, getAsyncQueryResults };
        };
        const spaceChartRead = () =>
            vi.fn().mockResolvedValue({
                composerChart: { ...composerChartAsCode, dashboardSlug: null },
                composerChartUuid: 'composer-chart-uuid',
                spaceUuid: 'allowed-space-uuid',
            });

        it('reads a composer chart as code, linked to its dashboard', async () => {
            const { service } = makeComposerService();

            const read = await service
                .createRuntime(makeRuntimeContext())
                .readContent({
                    type: 'composer_chart',
                    slug: 'revenue-vs-target',
                });

            expect(read).toEqual({
                type: 'composer_chart',
                content: composerChartAsCode,
                href: `/projects/${projectUuid}/dashboards/dashboard-uuid/view#dashboard-link`,
            });
        });

        it('reads a space-owned composer chart as code, linked to its page', async () => {
            const { service } = makeComposerService({
                getComposerChartForRead: spaceChartRead(),
            });

            const read = await service
                .createRuntime(makeRuntimeContext())
                .readContent({
                    type: 'composer_chart',
                    slug: 'revenue-vs-target',
                });

            expect(read).toEqual({
                type: 'composer_chart',
                content: { ...composerChartAsCode, dashboardSlug: null },
                href: `/projects/${projectUuid}/composer-charts/revenue-vs-target`,
            });
        });

        it('runs a space-owned composer chart as a chart run, not on a tile', async () => {
            const { service, run, runChart } = makeComposerService({
                getComposerChartForRead: spaceChartRead(),
            });

            const result = await service
                .createRuntime(makeRuntimeContext(viewerIdentity))
                .runComposerChartQuery({
                    chartSlug: 'revenue-vs-target',
                    dashboardSlug: null,
                });

            expect(runChart).toHaveBeenCalledExactlyOnceWith(
                account,
                projectUuid,
                {
                    composerChartUuid: 'composer-chart-uuid',
                    invalidateCache: false,
                },
                QueryExecutionContext.AI,
                viewerIdentity,
            );
            expect(run).not.toHaveBeenCalled();
            expect(result).toMatchObject({
                rows: [{ month: '2026-01', revenue: 120 }],
                composerChart: { uuid: 'composer-chart-uuid' },
            });
        });

        it('refuses a chart run of a dashboard-owned composer chart, naming its dashboard', async () => {
            const { service, run, runChart } = makeComposerService();

            await expect(
                service
                    .createRuntime(makeRuntimeContext())
                    .runComposerChartQuery({
                        chartSlug: 'revenue-vs-target',
                        dashboardSlug: null,
                    }),
            ).rejects.toThrow(
                'belongs to the dashboard "sales". To run it, use source type "dashboardChart"',
            );
            expect(runChart).not.toHaveBeenCalled();
            expect(run).not.toHaveBeenCalled();
        });

        it('hides a composer chart whose owner space is outside the agent spaces', async () => {
            const { service } = makeComposerService();

            await expect(
                service
                    .createRuntime(
                        makeRuntimeContext({ spaceAccess: ['other-space'] }),
                    )
                    .readContent({
                        type: 'composer_chart',
                        slug: 'revenue-vs-target',
                    }),
            ).rejects.toThrow(NotFoundError);
        });

        it('reads the chart in its own space and refuses one in another space with the same path', async () => {
            const chartIn = (slug: string, spaceUuid: string) => ({
                composerChart: {
                    ...composerChartAsCode,
                    slug,
                    dashboardSlug: null,
                    spaceSlug: 'shared',
                },
                composerChartUuid: `${slug}-chart-uuid`,
                spaceUuid,
            });
            const { service } = makeComposerService({
                getComposerChartForRead: vi.fn(async (_a, _p, slug: string) =>
                    slug === 'mine'
                        ? chartIn('mine', 'allowed-space-uuid')
                        : chartIn('theirs', 'other-space-uuid'),
                ),
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
            );

            await expect(
                runtime.readContent({ type: 'composer_chart', slug: 'mine' }),
            ).resolves.toMatchObject({
                href: `/projects/${projectUuid}/composer-charts/mine`,
            });
            await expect(
                runtime.readContent({ type: 'composer_chart', slug: 'theirs' }),
            ).rejects.toThrow(NotFoundError);
        });

        it('reports composer charts as not found with the composer charts flag off', async () => {
            const { service, run } = makeComposerService({
                flagEnabled: false,
            });
            const runtime = service.createRuntime(makeRuntimeContext());

            await expect(
                runtime.readContent({
                    type: 'composer_chart',
                    slug: 'revenue-vs-target',
                }),
            ).rejects.toThrow(NotFoundError);
            await expect(
                runtime.runComposerChartQuery({
                    chartSlug: 'revenue-vs-target',
                    dashboardSlug: 'sales',
                }),
            ).rejects.toThrow(NotFoundError);
            expect(run).not.toHaveBeenCalled();
        });

        it('reports a slug no composer chart has as not found', async () => {
            const { service } = makeComposerService({
                getComposerChartForRead: vi.fn().mockResolvedValue(null),
            });

            await expect(
                service
                    .createRuntime(makeRuntimeContext())
                    .readContent({ type: 'composer_chart', slug: 'orders' }),
            ).rejects.toThrow(NotFoundError);
        });

        it('runs a composer chart on its dashboard tile with the saved dashboard state and returns its final node rows', async () => {
            const { service, run, getAsyncQueryResults } =
                makeComposerService();

            const result = await service
                .createRuntime(makeRuntimeContext(viewerIdentity))
                .runComposerChartQuery({
                    chartSlug: 'revenue-vs-target',
                    dashboardSlug: 'sales',
                });

            expect(run).toHaveBeenCalledExactlyOnceWith(
                account,
                projectUuid,
                'composer-chart-uuid',
                {
                    dashboardUuid: 'dashboard-uuid',
                    tileUuid: 'tile-uuid',
                    invalidateCache: false,
                },
                viewerIdentity,
            );
            expect(getAsyncQueryResults).toHaveBeenCalledWith(
                expect.objectContaining({ queryUuid: 'joined-query' }),
            );
            expect(result).toMatchObject({
                rows: [{ month: '2026-01', revenue: 120 }],
                columns: ['month', 'revenue'],
                composerChart: {
                    uuid: 'composer-chart-uuid',
                    terminalNodeId: 'joined',
                },
            });
        });

        it('refuses to run a composer chart its dashboard does not show', async () => {
            const { service, run } = makeComposerService();

            await expect(
                service
                    .createRuntime(makeRuntimeContext())
                    .runComposerChartQuery({
                        chartSlug: 'another-chart',
                        dashboardSlug: 'sales',
                    }),
            ).rejects.toThrow(NotFoundError);
            expect(run).not.toHaveBeenCalled();
        });

        it.each([
            [
                'runs one on an integration sharing a tag',
                'ga4_sessions',
                'ga4_sessions_date',
                true,
            ],
            [
                'refuses one selecting a field its explore hides',
                'ga4_sessions',
                'ga4_sessions_margin',
                false,
            ],
            [
                'refuses one on an integration without the tag',
                'hubspot_deals',
                'hubspot_deals_date',
                false,
            ],
        ])(
            '%s for an agent limited to tags',
            async (_case, exploreName, fieldId, runs) => {
                const run = vi.fn().mockResolvedValue({
                    queries: [{ nodeId: 'joined', queryUuid: 'joined-query' }],
                });
                const liveExplore = (
                    name: string,
                    connectionUuid: string,
                    tags: string[],
                ) => ({
                    ...makeExplore({
                        name,
                        tags,
                        dimensions: {
                            date: {
                                fieldType: FieldType.DIMENSION,
                                type: DimensionType.STRING,
                                name: 'date',
                                table: name,
                            },
                        },
                    }),
                    type: ExploreType.API_SOURCE,
                    apiSource: { connectionUuid } as Explore['apiSource'],
                });
                const runtime = makeService({
                    explores: {
                        ga4_sessions: liveExplore('ga4_sessions', 'ga4-uuid', [
                            'ai',
                        ]),
                        hubspot_deals: liveExplore(
                            'hubspot_deals',
                            'hubspot-uuid',
                            [],
                        ),
                    },
                    dashboardService: {
                        getByIdOrSlug: vi
                            .fn()
                            .mockResolvedValue(salesDashboard),
                    },
                    composerChartService: {
                        get: vi.fn().mockResolvedValue({
                            ...storedComposerChart,
                            pipeline: {
                                terminalNodeId: 'joined',
                                nodes: [
                                    {
                                        nodeId: 'joined',
                                        sourceType:
                                            QuerySourceType.SEMANTIC_LAYER,
                                        exploreName,
                                        dimensions: [fieldId],
                                        metrics: [],
                                    },
                                ],
                            },
                        }),
                        isEnabled: vi.fn().mockResolvedValue(true),
                        runWithSavedDashboardState: run,
                    },
                    asyncQueryService: {
                        getAsyncQueryResults: vi.fn().mockResolvedValue({
                            status: QueryHistoryStatus.READY,
                            columns: {},
                            rows: [],
                        }),
                        getQueryExecutionStats: vi.fn().mockResolvedValue(null),
                    },
                }).createRuntime(makeRuntimeContext({ tags: ['ai'] }));

                const query = runtime.runComposerChartQuery({
                    chartSlug: 'revenue-vs-target',
                    dashboardSlug: 'sales',
                });

                if (runs) {
                    await expect(query).resolves.toMatchObject({ rows: [] });
                    expect(run).toHaveBeenCalledOnce();
                } else {
                    await expect(query).rejects.toThrow(NotFoundError);
                    expect(run).not.toHaveBeenCalled();
                }
            },
        );

        it('refuses to run a composer chart on a dashboard outside the agent spaces', async () => {
            const { service, run } = makeComposerService();

            await expect(
                service
                    .createRuntime(
                        makeRuntimeContext({ spaceAccess: ['other-space'] }),
                    )
                    .runComposerChartQuery({
                        chartSlug: 'revenue-vs-target',
                        dashboardSlug: 'sales',
                    }),
            ).rejects.toThrow(NotFoundError);
            expect(run).not.toHaveBeenCalled();
        });
    });

    describe('composer chart edits', () => {
        const ordersSql = 'select status, count(*) as n from orders group by 1';
        const editableChart = {
            contentType: 'composer_chart',
            version: 1,
            slug: 'orders-by-status',
            name: 'Orders by status',
            description: null,
            dashboardSlug: 'ops',
            spaceSlug: 'jaffle',
            pipeline: {
                schemaVersion: 1,
                terminalNodeId: 'orders',
                nodes: [
                    {
                        sourceType: 'sql',
                        nodeId: 'orders',
                        title: 'Orders',
                        sql: ordersSql,
                    },
                ],
            },
            chart: {
                schemaVersion: 1,
                columns: [
                    { reference: 'status', fieldType: 'dimension' },
                    { reference: 'n', fieldType: 'metric' },
                ],
                chartConfig: { type: 'table' },
                pivotConfig: null,
                tableConfig: { columnOrder: ['status', 'n'] },
            },
        };
        const opsDashboard = {
            uuid: 'ops-uuid',
            slug: 'ops',
            spaceUuid: 'jaffle-uuid',
            tiles: [],
        };
        const renameChart = [
            { op: 'replace', path: '/name', value: 'Orders by state' },
        ];
        const changeSql = [
            {
                op: 'replace',
                path: '/pipeline/nodes/0/sql',
                value: 'select status from orders',
            },
        ];

        const makeEditService = ({
            flagEnabled = true,
            preflightPipeline = vi.fn().mockResolvedValue(undefined),
            threadBinding = null,
            boundDashboardSlug = 'ops',
            readOnlySpaceUuids = [],
            composerChart = editableChart,
        }: {
            composerChart?: Omit<typeof editableChart, 'dashboardSlug'> & {
                dashboardSlug: string | null;
            };
            flagEnabled?: boolean;
            preflightPipeline?: import('vitest').Mock;
            threadBinding?: AiAgentToolsRuntimeContext['threadBinding'];
            boundDashboardSlug?: string;
            readOnlySpaceUuids?: string[];
        } = {}) => {
            let version = 1;
            const upsertComposerChart = vi.fn(async () => {
                version += 1;
                return {
                    action: 'update',
                    composerChartUuid: 'composer-chart-uuid',
                };
            });
            const upsertChart = vi.fn();
            const service = makeService({
                coderService: {
                    getComposerChartForRead: vi.fn(async () => ({
                        composerChart,
                        spaceUuid: 'jaffle-uuid',
                    })),
                    getChartsForRead: vi.fn(async () => ({
                        charts: [{ slug: 'orders-by-status' }],
                    })),
                    getCurrentContentVersionBySlug: vi.fn(
                        async (_u, _p, _t, slug: string) => {
                            if (slug !== composerChart.slug) {
                                throw new NotFoundError(
                                    `Composer chart with slug "${slug}" not found`,
                                );
                            }
                            return {
                                contentUuid: 'composer-chart-uuid',
                                versionUuid: `version-${version}`,
                            };
                        },
                    ),
                    upsertComposerChart,
                    upsertChart,
                },
                dashboardService: {
                    getByIdOrSlug: vi.fn().mockResolvedValue(opsDashboard),
                },
                dashboardModel: {
                    getByIdOrSlug: vi.fn().mockResolvedValue({
                        uuid: 'bound-uuid',
                        slug: boundDashboardSlug,
                    }),
                },
                composerChartService: {
                    isEnabled: vi.fn().mockResolvedValue(flagEnabled),
                    preflightPipeline,
                },
                aiAgentContentValidation: new AiAgentContentValidation(),
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({
                    threadBinding,
                    readOnlySpaceUuids,
                    spaceAccess:
                        readOnlySpaceUuids.length > 0 ? ['jaffle-uuid'] : null,
                }),
            );
            const editElsewhere = () => {
                version += 1;
            };
            return { runtime, upsertComposerChart, upsertChart, editElsewhere };
        };

        it('saves an edit without SQL changes in place as a new version, asking for no approval', async () => {
            const { runtime, upsertComposerChart } = makeEditService();
            const approveSql = vi.fn();

            const edited = await runtime.editContent({
                type: 'composer_chart',
                slug: 'orders-by-status',
                patch: renameChart,
                approveSql,
            });

            expect(approveSql).not.toHaveBeenCalled();
            expect(upsertComposerChart).toHaveBeenCalledExactlyOnceWith(
                user,
                account,
                projectUuid,
                'orders-by-status',
                expect.objectContaining({ name: 'Orders by state' }),
                { authorization: 'space_access' },
            );
            expect(edited).toMatchObject({
                type: 'composer_chart',
                uuid: 'composer-chart-uuid',
                versionUuids: { before: 'version-1', after: 'version-2' },
            });
        });

        it('edits a dashboard chart addressed by its uuid', async () => {
            const { runtime, upsertComposerChart } = makeEditService();

            const edited = await runtime.editContent({
                type: 'composer_chart',
                slug: 'composer-chart-uuid',
                patch: renameChart,
                approveSql: vi.fn(),
            });

            expect(upsertComposerChart).toHaveBeenCalledExactlyOnceWith(
                user,
                account,
                projectUuid,
                'orders-by-status',
                expect.objectContaining({ name: 'Orders by state' }),
                { authorization: 'space_access' },
            );
            expect(edited).toMatchObject({
                versionUuids: { before: 'version-1', after: 'version-2' },
            });
        });

        it('asks no approval for a DuckDB node, which never reaches the warehouse', async () => {
            const { runtime, upsertComposerChart } = makeEditService();
            const approveSql = vi.fn();
            const addDuckdbNode = [
                {
                    op: 'add',
                    path: '/pipeline/nodes/-',
                    value: {
                        sourceType: 'duckdb',
                        nodeId: 'top',
                        title: 'Top orders',
                        sql: 'select * from orders limit 5',
                        references: ['orders'],
                    },
                },
                {
                    op: 'replace',
                    path: '/pipeline/terminalNodeId',
                    value: 'top',
                },
            ];

            await expect(
                runtime.prepareComposerChartEdit({
                    slug: 'orders-by-status',
                    patch: addDuckdbNode,
                }),
            ).resolves.toEqual({ sqlNodes: [] });
            await runtime.editContent({
                type: 'composer_chart',
                slug: 'orders-by-status',
                patch: addDuckdbNode,
                approveSql,
            });

            expect(approveSql).not.toHaveBeenCalled();
            expect(upsertComposerChart).toHaveBeenCalledOnce();
        });

        it('waits for approval of new warehouse SQL before saving', async () => {
            const { runtime, upsertComposerChart } = makeEditService();
            const approveSql = vi.fn(async () => {
                expect(upsertComposerChart).not.toHaveBeenCalled();
            });

            await runtime.editContent({
                type: 'composer_chart',
                slug: 'orders-by-status',
                patch: changeSql,
                approveSql,
            });

            expect(approveSql).toHaveBeenCalledExactlyOnceWith({
                nodes: [{ nodeId: 'orders', sql: 'select status from orders' }],
                chartName: 'Orders by status',
                sqlChanged: true,
            });
            expect(upsertComposerChart).toHaveBeenCalledOnce();
        });

        it('saves nothing when the new SQL is rejected', async () => {
            const { runtime, upsertComposerChart } = makeEditService();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: changeSql,
                    approveSql: vi.fn().mockRejectedValue(new Error('no')),
                }),
            ).rejects.toThrow('no');
            expect(upsertComposerChart).not.toHaveBeenCalled();
        });

        it('refuses new SQL without SQL mode', async () => {
            const { runtime, upsertComposerChart } = makeEditService();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: changeSql,
                    approveSql: null,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(upsertComposerChart).not.toHaveBeenCalled();
        });

        it('refuses SQL it cannot preview, such as SQL copied from another field', async () => {
            const { runtime, upsertComposerChart } = makeEditService();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: [
                        {
                            op: 'copy',
                            from: '/name',
                            path: '/pipeline/nodes/0/sql',
                        },
                    ],
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(ParameterError);
            expect(upsertComposerChart).not.toHaveBeenCalled();
        });

        it('refuses an editor who cannot write the new pipeline before asking for approval', async () => {
            const { runtime, upsertComposerChart } = makeEditService({
                preflightPipeline: vi
                    .fn()
                    .mockRejectedValue(
                        new ForbiddenError('You cannot write SQL nodes'),
                    ),
            });
            const approveSql = vi.fn();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: changeSql,
                    approveSql,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(approveSql).not.toHaveBeenCalled();
            expect(upsertComposerChart).not.toHaveBeenCalled();
        });

        it('saves nothing when the chart changed while approval waited', async () => {
            const { runtime, upsertComposerChart, editElsewhere } =
                makeEditService();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: changeSql,
                    approveSql: vi.fn(async () => editElsewhere()),
                }),
            ).rejects.toThrow('changed while this edit waited');
            expect(upsertComposerChart).not.toHaveBeenCalled();
        });

        it('refuses a chart whose dashboard is in a read-only agent space', async () => {
            const { runtime, upsertComposerChart } = makeEditService({
                readOnlySpaceUuids: ['jaffle-uuid'],
            });

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: renameChart,
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(upsertComposerChart).not.toHaveBeenCalled();
        });

        it('refuses with the composer charts flag off', async () => {
            const { runtime, upsertComposerChart } = makeEditService({
                flagEnabled: false,
            });

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: renameChart,
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(NotFoundError);
            expect(upsertComposerChart).not.toHaveBeenCalled();
        });

        it("refuses another dashboard's chart in a thread bound to a dashboard", async () => {
            const { runtime, upsertComposerChart } = makeEditService({
                threadBinding: {
                    type: 'dashboard',
                    dashboardUuid: 'bound-uuid',
                },
                boundDashboardSlug: 'sales',
            });

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: renameChart,
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(ParameterError);
            expect(upsertComposerChart).not.toHaveBeenCalled();
        });

        it('refuses moving a composer chart to another dashboard', async () => {
            const { runtime } = makeEditService();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: [
                        {
                            op: 'replace',
                            path: '/dashboardSlug',
                            value: 'sales',
                        },
                    ],
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(ParameterError);
        });

        it('edits the composer chart when a classic chart shares its slug', async () => {
            const { runtime, upsertComposerChart, upsertChart } =
                makeEditService();

            await runtime.editContent({
                type: 'composer_chart',
                slug: 'orders-by-status',
                patch: renameChart,
                approveSql: vi.fn(),
            });

            expect(upsertComposerChart).toHaveBeenCalledOnce();
            expect(upsertChart).not.toHaveBeenCalled();
        });
    });

    describe('space-owned composer chart edits', () => {
        const spaceChart = {
            contentType: 'composer_chart',
            version: 1,
            slug: 'orders-by-status',
            name: 'Orders by status',
            description: null,
            dashboardSlug: null,
            spaceSlug: 'jaffle',
            pipeline: {
                schemaVersion: 1,
                terminalNodeId: 'orders',
                nodes: [
                    {
                        sourceType: 'sql',
                        nodeId: 'orders',
                        title: 'Orders',
                        sql: 'select status, count(*) as n from orders group by 1',
                    },
                ],
            },
            chart: {
                schemaVersion: 1,
                columns: [
                    { reference: 'status', fieldType: 'dimension' },
                    { reference: 'n', fieldType: 'metric' },
                ],
                chartConfig: { type: 'table' },
                pivotConfig: null,
                tableConfig: { columnOrder: ['status', 'n'] },
            },
        };
        const rename = [
            { op: 'replace', path: '/name', value: 'Orders by state' },
            { op: 'replace', path: '/description', value: 'By state' },
        ];
        const changeSql = [
            {
                op: 'replace',
                path: '/pipeline/nodes/0/sql',
                value: 'select status from orders',
            },
        ];
        const moveToMarketing = [
            { op: 'replace', path: '/spaceSlug', value: 'marketing' },
        ];

        const makeSpaceEditService = ({
            spaces = [{ uuid: 'marketing-uuid', path: 'marketing' }],
            spaceAccess = null,
            preflightSpaceChartEdit = vi.fn().mockResolvedValue(undefined),
            preflightWrite = vi.fn().mockResolvedValue(undefined),
            dashboardsShowing = [],
            slug = spaceChart.slug,
        }: {
            spaces?: Array<{ uuid: string; path: string }>;
            spaceAccess?: string[] | null;
            preflightSpaceChartEdit?: import('vitest').Mock;
            preflightWrite?: import('vitest').Mock;
            dashboardsShowing?: Array<{ uuid: string; name: string }>;
            slug?: string;
        } = {}) => {
            let version = 1;
            let current = { ...spaceChart, slug };
            const writeFromCode = vi.fn(
                async (
                    _account: unknown,
                    _project: string,
                    data: Pick<
                        typeof spaceChart,
                        'name' | 'description' | 'pipeline' | 'chart'
                    >,
                ) => {
                    version += 1;
                    current = {
                        ...current,
                        name: data.name,
                        description: data.description,
                        pipeline: data.pipeline,
                        chart: data.chart,
                    };
                    return 'composer-chart-uuid';
                },
            );
            const update = vi.fn(async () => ({}));
            const moveToSpace = vi.fn(async () => undefined);
            const getDashboardsShowing = vi
                .fn()
                .mockResolvedValue(dashboardsShowing);
            const service = makeService({
                coderService: {
                    // Like the real read, a uuid-shaped value never matches a slug
                    getComposerChartForRead: vi.fn(
                        async (_a, _p, uuidOrSlug: string) =>
                            uuidOrSlug !== 'composer-chart-uuid' &&
                            (uuidOrSlug !== current.slug ||
                                CoderService.isUuid(uuidOrSlug))
                                ? null
                                : {
                                      composerChart: current,
                                      composerChartUuid: 'composer-chart-uuid',
                                      spaceUuid: 'jaffle-uuid',
                                  },
                    ),
                    getCurrentContentVersionBySlug: vi.fn(
                        async (_u, _p, _t, versionSlug: string) => {
                            if (versionSlug !== current.slug) {
                                throw new NotFoundError(
                                    `Composer chart with slug "${versionSlug}" not found`,
                                );
                            }
                            return {
                                contentUuid: 'composer-chart-uuid',
                                versionUuid: `version-${version}`,
                            };
                        },
                    ),
                    toStoredComposerChart: vi.fn(
                        async (_: string, chart: unknown) => chart,
                    ),
                },
                spaceModel: {
                    hasSpaceWithPathAndUuids: vi.fn().mockResolvedValue(true),
                    find: vi.fn(async ({ path }: { path: string }) =>
                        spaces.filter((space) => space.path === path),
                    ),
                },
                composerChartService: {
                    isEnabled: vi.fn().mockResolvedValue(true),
                    preflightWrite,
                    preflightSpaceChartEdit,
                    update,
                    moveToSpace,
                    getDashboardsShowing,
                    writeFromCode,
                },
                aiAgentContentValidation: new AiAgentContentValidation(),
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({
                    spaceAccess,
                }),
            );
            const renameElsewhere = () => {
                current = { ...current, name: 'Renamed elsewhere' };
            };
            return {
                runtime,
                writeFromCode,
                update,
                moveToSpace,
                preflightWrite,
                renameElsewhere,
            };
        };

        it('renames without a version, a pipeline check or SQL approval', async () => {
            const {
                runtime,
                writeFromCode,
                update,
                moveToSpace,
                preflightWrite,
            } = makeSpaceEditService();
            const approveSql = vi.fn();

            const edited = await runtime.editContent({
                type: 'composer_chart',
                slug: 'orders-by-status',
                patch: rename,
                approveSql,
            });

            expect(update).toHaveBeenCalledExactlyOnceWith(
                account,
                projectUuid,
                'composer-chart-uuid',
                { name: 'Orders by state', description: 'By state' },
            );
            expect(writeFromCode).not.toHaveBeenCalled();
            expect(moveToSpace).not.toHaveBeenCalled();
            expect(preflightWrite).not.toHaveBeenCalled();
            expect(approveSql).not.toHaveBeenCalled();
            expect(edited).toMatchObject({
                href: `/projects/${projectUuid}/composer-charts/orders-by-status`,
                versionUuids: { before: 'version-1', after: 'version-1' },
            });
        });

        it('writes a pipeline change as a new version after approval, keeping the space owner', async () => {
            const { runtime, writeFromCode, update } = makeSpaceEditService();
            const approveSql = vi.fn(async () => {
                expect(writeFromCode).not.toHaveBeenCalled();
            });

            const edited = await runtime.editContent({
                type: 'composer_chart',
                slug: 'orders-by-status',
                patch: changeSql,
                approveSql,
            });

            expect(approveSql).toHaveBeenCalledExactlyOnceWith({
                nodes: [{ nodeId: 'orders', sql: 'select status from orders' }],
                chartName: 'Orders by status',
                sqlChanged: true,
            });
            expect(writeFromCode).toHaveBeenCalledExactlyOnceWith(
                account,
                projectUuid,
                expect.objectContaining({
                    slug: 'orders-by-status',
                    owner: null,
                    liveOwner: { type: 'space', spaceUuid: 'jaffle-uuid' },
                }),
            );
            expect(update).not.toHaveBeenCalled();
            expect(edited).toMatchObject({
                versionUuids: { before: 'version-1', after: 'version-2' },
            });
        });

        it('edits a space chart addressed by its uuid, as an old page link carries it', async () => {
            const { runtime, writeFromCode } = makeSpaceEditService();
            const approveSql = vi.fn();

            await expect(
                runtime.prepareComposerChartEdit({
                    slug: 'composer-chart-uuid',
                    patch: changeSql,
                }),
            ).resolves.toEqual({
                sqlNodes: [
                    { nodeId: 'orders', sql: 'select status from orders' },
                ],
            });
            const edited = await runtime.editContent({
                type: 'composer_chart',
                slug: 'composer-chart-uuid',
                patch: changeSql,
                approveSql,
            });

            expect(approveSql).toHaveBeenCalledOnce();
            expect(writeFromCode).toHaveBeenCalledExactlyOnceWith(
                account,
                projectUuid,
                expect.objectContaining({
                    slug: 'orders-by-status',
                    liveOwner: { type: 'space', spaceUuid: 'jaffle-uuid' },
                }),
            );
            expect(edited).toMatchObject({
                href: `/projects/${projectUuid}/composer-charts/orders-by-status`,
                versionUuids: { before: 'version-1', after: 'version-2' },
            });
        });

        it('renames by uuid a chart whose slug looks like a uuid', async () => {
            const { runtime, update } = makeSpaceEditService({
                slug: '0e3e2a57-3928-4362-aefd-86da011ebaab',
            });

            const edited = await runtime.editContent({
                type: 'composer_chart',
                slug: 'composer-chart-uuid',
                patch: rename,
                approveSql: vi.fn(),
            });

            expect(update).toHaveBeenCalledOnce();
            expect(edited).toMatchObject({
                uuid: 'composer-chart-uuid',
                versionUuids: { before: 'version-1', after: 'version-1' },
            });
        });

        it('runs the version write checks before asking for SQL approval', async () => {
            const { runtime, writeFromCode } = makeSpaceEditService({
                preflightWrite: vi
                    .fn()
                    .mockRejectedValue(new ParameterError('bad chart')),
            });
            const approveSql = vi.fn();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: changeSql,
                    approveSql,
                }),
            ).rejects.toThrow('bad chart');
            expect(approveSql).not.toHaveBeenCalled();
            expect(writeFromCode).not.toHaveBeenCalled();
        });

        it('refuses a root replace that puts the chart on a dashboard', async () => {
            const { runtime, update } = makeSpaceEditService();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: [
                        {
                            op: 'replace',
                            path: '',
                            value: {
                                ...spaceChart,
                                name: 'Renamed',
                                dashboardSlug: 'ops',
                            },
                        },
                    ],
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow('cannot change');
            expect(update).not.toHaveBeenCalled();
        });

        it('checks the pipeline before saving a chart change with no new SQL', async () => {
            const { runtime, writeFromCode } = makeSpaceEditService({
                preflightWrite: vi
                    .fn()
                    .mockRejectedValue(new ForbiddenError('no composer')),
            });

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: [
                        {
                            op: 'replace',
                            path: '/chart/chartConfig',
                            value: { type: 'big_number' },
                        },
                    ],
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(writeFromCode).not.toHaveBeenCalled();
        });

        it('saves nothing when the new SQL is rejected, even with a rename and a move', async () => {
            const { runtime, writeFromCode, update, moveToSpace } =
                makeSpaceEditService();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: [...changeSql, ...rename, ...moveToMarketing],
                    approveSql: vi.fn().mockRejectedValue(new Error('no')),
                }),
            ).rejects.toThrow('no');
            expect(writeFromCode).not.toHaveBeenCalled();
            expect(update).not.toHaveBeenCalled();
            expect(moveToSpace).not.toHaveBeenCalled();
        });

        it('moves the chart when its spaceSlug changes, writing no version', async () => {
            const { runtime, writeFromCode, moveToSpace, update } =
                makeSpaceEditService();

            await runtime.editContent({
                type: 'composer_chart',
                slug: 'orders-by-status',
                patch: moveToMarketing,
                approveSql: vi.fn(),
            });

            expect(moveToSpace).toHaveBeenCalledExactlyOnceWith(account, {
                projectUuid,
                itemUuid: 'composer-chart-uuid',
                targetSpaceUuid: 'marketing-uuid',
            });
            expect(writeFromCode).not.toHaveBeenCalled();
            expect(update).not.toHaveBeenCalled();
        });

        it('writes a version in place, keeping its owner, then moves with its own check', async () => {
            const { runtime, writeFromCode, moveToSpace } =
                makeSpaceEditService();

            await runtime.editContent({
                type: 'composer_chart',
                slug: 'orders-by-status',
                patch: [...changeSql, ...moveToMarketing],
                approveSql: vi.fn(),
            });

            expect(writeFromCode).toHaveBeenCalledExactlyOnceWith(
                account,
                projectUuid,
                expect.objectContaining({
                    owner: null,
                    liveOwner: { type: 'space', spaceUuid: 'jaffle-uuid' },
                }),
            );
            expect(moveToSpace).toHaveBeenCalledExactlyOnceWith(account, {
                projectUuid,
                itemUuid: 'composer-chart-uuid',
                targetSpaceUuid: 'marketing-uuid',
            });
        });

        it('checks write on the chart and the target space before asking for approval', async () => {
            const { runtime, writeFromCode, moveToSpace } =
                makeSpaceEditService({
                    preflightSpaceChartEdit: vi
                        .fn()
                        .mockRejectedValue(
                            new ForbiddenError(
                                "You don't have permission to save composer charts here",
                            ),
                        ),
                });
            const approveSql = vi.fn();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: [...changeSql, ...moveToMarketing],
                    approveSql,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(approveSql).not.toHaveBeenCalled();
            expect(writeFromCode).not.toHaveBeenCalled();
            expect(moveToSpace).not.toHaveBeenCalled();
        });

        it.each([
            ['does not exist', { spaces: [] }],
            ['is outside the agent spaces', { spaceAccess: ['jaffle-uuid'] }],
        ])('refuses a move to a space that %s', async (_, options) => {
            const { runtime, moveToSpace } = makeSpaceEditService(options);

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: moveToMarketing,
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(NotFoundError);
            expect(moveToSpace).not.toHaveBeenCalled();
        });

        it('saves nothing when the chart was renamed while approval waited', async () => {
            const { runtime, writeFromCode, renameElsewhere } =
                makeSpaceEditService();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: changeSql,
                    approveSql: vi.fn(async () => renameElsewhere()),
                }),
            ).rejects.toThrow('changed while this edit waited');
            expect(writeFromCode).not.toHaveBeenCalled();
        });

        it('refuses a move to a path two spaces share', async () => {
            const { runtime, moveToSpace } = makeSpaceEditService({
                spaces: [
                    { uuid: 'marketing-uuid', path: 'marketing' },
                    { uuid: 'other-marketing-uuid', path: 'marketing' },
                ],
            });

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: moveToMarketing,
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(ParameterError);
            expect(moveToSpace).not.toHaveBeenCalled();
        });

        it('refuses putting a space-owned chart on a dashboard', async () => {
            const { runtime, writeFromCode, update } = makeSpaceEditService();

            await expect(
                runtime.editContent({
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: [
                        {
                            op: 'replace',
                            path: '/dashboardSlug',
                            value: 'ops',
                        },
                    ],
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(ParameterError);
            expect(writeFromCode).not.toHaveBeenCalled();
            expect(update).not.toHaveBeenCalled();
        });

        it('warns which dashboards show the chart', async () => {
            const output = await executeEditContent(
                {
                    editContent: makeSpaceEditService({
                        dashboardsShowing: [
                            { uuid: 'ops-uuid', name: 'Ops' },
                            { uuid: 'exec-uuid', name: 'Exec' },
                        ],
                    }).runtime.editContent,
                    siteUrl: 'https://lightdash.example',
                },
                {
                    type: 'composer_chart',
                    slug: 'orders-by-status',
                    patch: rename,
                },
                vi.fn(),
            );

            expect(output).toMatchObject({
                metadata: {
                    status: 'success',
                    warnings: [
                        'This chart shows on 2 dashboards: "Ops", "Exec". Those dashboards show the change too.',
                    ],
                },
            });
        });
    });

    describe('SQL charts', () => {
        const makeSqlChartContent = (
            overrides: Record<string, unknown> = {},
        ) => ({
            name: 'Orders by status',
            description: null,
            slug: 'orders-by-status',
            spaceSlug: 'allowed-space',
            sql: 'select status, count(*) as orders from orders group by 1',
            limit: 500,
            chartKind: 'vertical_bar',
            version: 1,
            config: {
                metadata: { version: 1 },
                type: 'vertical_bar',
                fieldConfig: {
                    x: { reference: 'status', type: 'category' },
                    y: [{ reference: 'orders', aggregation: 'sum' }],
                    groupBy: [],
                },
                display: {},
            },
            ...overrides,
        });

        const userWithoutCustomSql = {
            ...user,
            ability: {
                ...user.ability,
                relevantRuleFor: vi.fn(
                    (_action: string, caslSubject: unknown) =>
                        (caslSubject as { __caslSubjectType__?: string })
                            .__caslSubjectType__ === 'CustomSql'
                            ? null
                            : { inverted: false },
                ),
            },
        } as unknown as SessionUser;

        const sqlChartUuid = 'sql-chart-uuid';
        const sqlChartSpaceUuid = 'allowed-space-uuid';

        // Real SavedSqlService so chart-level CASL rules are evaluated.
        const makeSavedSqlService = () => {
            const sqlChartRow = {
                savedSqlUuid: sqlChartUuid,
                slug: 'orders-by-status',
                project: { projectUuid },
                space: { uuid: sqlChartSpaceUuid },
            };
            return new SavedSqlService({
                savedSqlModel: {
                    getBySlug: vi.fn().mockResolvedValue(sqlChartRow),
                    getByUuid: vi.fn().mockResolvedValue(sqlChartRow),
                },
                spacePermissionService: {
                    resolveAccessBatch: vi.fn(
                        async (_userUuid: string, targets: unknown[]) =>
                            targets.map((target) => ({
                                target,
                                context: {
                                    organizationUuid,
                                    projectUuid,
                                    inheritsFromOrgOrProject: true,
                                    access: [],
                                },
                            })),
                    ),
                },
            } as unknown as ConstructorParameters<typeof SavedSqlService>[0]);
        };

        const userDeniedSqlChartView = {
            ...user,
            ability: new Ability<PossibleAbilities>([
                { subject: 'SavedChart', action: 'view' },
                { subject: 'CustomSql', action: 'manage' },
                {
                    subject: 'SavedChart',
                    action: 'view',
                    inverted: true,
                    conditions: { 'metadata.savedSqlUuid': sqlChartUuid },
                },
            ]),
        } as unknown as SessionUser;

        const makeSqlChartService = ({
            upsertSqlChart = vi.fn().mockResolvedValue({
                charts: [
                    {
                        data: {
                            uuid: 'sql-chart-uuid',
                            slug: 'orders-by-status-1',
                        },
                    },
                ],
                spaces: [],
                dashboards: [],
            }),
            spaceModel,
            agentPermissionService,
        }: {
            upsertSqlChart?: import('vitest').Mock;
            spaceModel?: Record<string, unknown>;
            agentPermissionService?: Pick<
                import('../../../services/AgentPermissionService/AgentPermissionService').AgentPermissionService,
                'assertOperationWithRequest' | 'loadRequest'
            >;
        } = {}) => {
            const getSqlChartsForRead = vi.fn(
                async (_user: SessionUser, _project: string, [slug]) => ({
                    sqlCharts: [makeSqlChartContent({ slug })],
                }),
            );
            const getCurrentContentVersionBySlug = vi
                .fn()
                .mockResolvedValueOnce({ versionUuid: 'version-before' })
                .mockResolvedValue({ versionUuid: 'version-after' });
            const service = makeService({
                spaceModel,
                agentPermissionService,
                savedSqlService: makeSavedSqlService(),
                coderService: {
                    upsertSqlChart,
                    getSqlChartsForRead,
                    getCurrentContentVersionBySlug,
                },
                aiAgentContentValidation:
                    new AiAgentContentValidation() as unknown as Record<
                        string,
                        unknown
                    >,
            });
            return { service, upsertSqlChart, getSqlChartsForRead };
        };

        describe.each([
            { source: 'ai_agent', authenticationType: 'session' },
            { source: 'mcp', authenticationType: 'session' },
            { source: 'mcp', authenticationType: 'oauth' },
            { source: 'mcp', authenticationType: 'pat' },
        ] as const)(
            '$source $authenticationType SQL chart effects',
            ({ source, authenticationType }) => {
                it.each(['create', 'sql', 'name', 'config'] as const)(
                    'refuses %s before approval or saving without Raw SQL',
                    async (change) => {
                        const refusal = new AiAccessRefusedError(
                            AiAccessRefusalReason.AGENT_CAPABILITY_DENIED,
                            {
                                capability: AgentCapability.RawSql,
                                policyLayer: 'org_ceiling',
                            },
                        );
                        const assertOperationWithRequest = vi.fn(
                            async ({
                                operation,
                            }: {
                                operation: { kind: string };
                            }) => {
                                if (operation.kind === 'tool_effect')
                                    throw refusal;
                            },
                        );
                        const { service, upsertSqlChart } = makeSqlChartService(
                            {
                                agentPermissionService: {
                                    loadRequest: vi.fn().mockResolvedValue({
                                        enforcementMode: 'restricted',
                                    }),
                                    assertOperationWithRequest,
                                },
                            },
                        );
                        const effectAccount = {
                            ...account,
                            authentication: {
                                type: authenticationType,
                                source: 'test-credential',
                                token: 'test-token',
                                clientId: 'test-client',
                                scopes: [],
                            },
                        } as Account;
                        const context = makeRuntimeContext({
                            account: effectAccount,
                        });
                        const runtime =
                            source === 'mcp'
                                ? service.createRuntime({ ...context, source })
                                : service.createRuntime(context);
                        const approveSql = vi.fn().mockResolvedValue(undefined);
                        const patchValues = {
                            sql: 'select 1',
                            name: 'New title',
                            config: makeSqlChartContent().config,
                        };
                        const result =
                            change === 'create'
                                ? runtime.createContent({
                                      type: 'sql_chart',
                                      content: makeSqlChartContent() as never,
                                      approveSql,
                                  })
                                : runtime.editContent({
                                      type: 'sql_chart',
                                      slug: 'orders-by-status',
                                      patch: [
                                          {
                                              op: 'replace',
                                              path: `/${change}`,
                                              value: patchValues[change],
                                          },
                                      ],
                                      approveSql,
                                  });
                        if (source === 'mcp' && authenticationType === 'pat') {
                            await expect(result).resolves.toBeDefined();
                            expect(upsertSqlChart).toHaveBeenCalledOnce();
                            expect(
                                assertOperationWithRequest,
                            ).not.toHaveBeenCalled();
                            return;
                        }
                        await expect(result).rejects.toBe(refusal);
                        expect(assertOperationWithRequest).toHaveBeenCalledWith(
                            expect.objectContaining({
                                operation: expect.objectContaining({
                                    kind: 'tool_effect',
                                    key:
                                        change === 'create'
                                            ? 'createContent.sql_chart'
                                            : 'editContent.sql_chart',
                                    account: effectAccount,
                                    organizationUuid,
                                    projectUuid,
                                    surface:
                                        source === 'mcp'
                                            ? AgentActorSurface.MCP
                                            : AgentActorSurface.IN_APP_AGENT,
                                }),
                            }),
                        );
                        expect(approveSql).not.toHaveBeenCalled();
                        expect(upsertSqlChart).not.toHaveBeenCalled();
                    },
                );

                it.each([true, false])(
                    'saves SQL content when the effect is allowed (restricted=%s)',
                    async (managed) => {
                        const assertOperationWithRequest = vi
                            .fn()
                            .mockResolvedValue(undefined);
                        const { service, upsertSqlChart } = makeSqlChartService(
                            {
                                agentPermissionService: {
                                    loadRequest: vi.fn().mockResolvedValue({
                                        enforcementMode: managed
                                            ? 'restricted'
                                            : 'off',
                                    }),
                                    assertOperationWithRequest,
                                },
                            },
                        );
                        const effectAccount = {
                            ...account,
                            authentication: {
                                type: authenticationType,
                                source: 'test-credential',
                                token: 'test-token',
                                clientId: 'test-client',
                                scopes: [],
                            },
                        } as Account;
                        const context = makeRuntimeContext({
                            account: effectAccount,
                        });
                        const runtime =
                            source === 'mcp'
                                ? service.createRuntime({ ...context, source })
                                : service.createRuntime(context);
                        const approveSql = vi.fn().mockResolvedValue(undefined);
                        await runtime.createContent({
                            type: 'sql_chart',
                            content: makeSqlChartContent() as never,
                            approveSql,
                        });
                        await runtime.editContent({
                            type: 'sql_chart',
                            slug: 'orders-by-status',
                            patch: [
                                {
                                    op: 'replace',
                                    path: '/name',
                                    value: 'New title',
                                },
                            ],
                            approveSql,
                        });
                        expect(upsertSqlChart).toHaveBeenCalledTimes(2);
                        if (managed && authenticationType !== 'pat') {
                            expect(
                                assertOperationWithRequest,
                            ).toHaveBeenCalledWith(
                                expect.objectContaining({
                                    operation: expect.objectContaining({
                                        kind: 'tool_effect',
                                        key: 'createContent.sql_chart',
                                    }),
                                }),
                            );
                            expect(
                                assertOperationWithRequest,
                            ).toHaveBeenCalledWith(
                                expect.objectContaining({
                                    operation: expect.objectContaining({
                                        kind: 'tool_effect',
                                        key: 'editContent.sql_chart',
                                    }),
                                }),
                            );
                        } else {
                            expect(
                                assertOperationWithRequest,
                            ).not.toHaveBeenCalled();
                        }
                    },
                );
            },
        );

        it('saves an approved SQL chart with a unique slug on the primary connection', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const approveSql = vi.fn().mockResolvedValue(undefined);
            const runtime = service.createRuntime(makeRuntimeContext());

            const created = await runtime.createContent({
                type: 'sql_chart',
                content: makeSqlChartContent() as never,
                approveSql,
            });

            expect(approveSql).toHaveBeenCalledOnce();
            expect(upsertSqlChart).toHaveBeenCalledWith(
                user,
                projectUuid,
                'orders-by-status',
                expect.not.objectContaining({ connection: expect.anything() }),
                { mode: 'create', authorization: 'space_access' },
            );
            expect(created).toMatchObject({
                type: 'sql_chart',
                uuid: 'sql-chart-uuid',
                content: { slug: 'orders-by-status-1' },
                href: `/projects/${projectUuid}/sql-runner/orders-by-status-1#chart-link`,
            });
        });

        it('writes nothing when the SQL is not approved', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const runtime = service.createRuntime(makeRuntimeContext());

            await expect(
                runtime.createContent({
                    type: 'sql_chart',
                    content: makeSqlChartContent() as never,
                    approveSql: vi
                        .fn()
                        .mockRejectedValue(new Error('rejected')),
                }),
            ).rejects.toThrow('rejected');
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('does not create a SQL chart outside the scoped agent spaces', async () => {
            const { service, upsertSqlChart } = makeSqlChartService({
                spaceModel: denySpaceAccessModel(),
            });
            const approveSql = vi.fn();
            const runtime = service.createRuntime(
                makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
            );

            await expect(
                runtime.createContent({
                    type: 'sql_chart',
                    content: makeSqlChartContent() as never,
                    approveSql,
                }),
            ).rejects.toThrow(NotFoundError);
            expect(approveSql).not.toHaveBeenCalled();
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('names the SQL chart save permission without asking for approval', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const approveSql = vi.fn();
            const runtime = service.createRuntime(
                makeRuntimeContext({ user: userWithoutCustomSql }),
            );

            await expect(
                runtime.createContent({
                    type: 'sql_chart',
                    content: makeSqlChartContent() as never,
                    approveSql,
                }),
            ).rejects.toThrow(/SQL chart save permission/);
            expect(approveSql).not.toHaveBeenCalled();
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('rejects a malformed SQL chart body before asking for approval', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const approveSql = vi.fn();
            const runtime = service.createRuntime(makeRuntimeContext());

            const { sql, ...withoutSql } = makeSqlChartContent();
            await expect(
                runtime.createContent({
                    type: 'sql_chart',
                    content: { ...withoutSql, tableName: 'orders' } as never,
                    approveSql,
                }),
            ).rejects.toThrow(
                'New SQL chart is invalid:\n- / is missing required property "sql"\n- / has unexpected property "tableName"',
            );
            expect(approveSql).not.toHaveBeenCalled();
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('rejects a SQL chart body that picks a connection', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const approveSql = vi.fn();
            const runtime = service.createRuntime(makeRuntimeContext());

            await expect(
                runtime.createContent({
                    type: 'sql_chart',
                    content: makeSqlChartContent({
                        connection: 'secondary',
                        tableName: 'orders',
                    }) as never,
                    approveSql,
                }),
            ).rejects.toThrow(
                'New SQL chart is invalid:\n- /connection is not allowed: SQL charts always run on the primary connection\n- / has unexpected property "tableName"',
            );
            expect(approveSql).not.toHaveBeenCalled();
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('reads a SQL chart by slug', async () => {
            const { service, getSqlChartsForRead } = makeSqlChartService();
            const runtime = service.createRuntime(makeRuntimeContext());

            await expect(
                runtime.readContent({
                    slug: 'orders-by-status',
                    type: 'sql_chart',
                }),
            ).resolves.toMatchObject({
                type: 'sql_chart',
                content: { sql: makeSqlChartContent().sql },
                href: `/projects/${projectUuid}/sql-runner/orders-by-status#chart-link`,
            });
            expect(getSqlChartsForRead).toHaveBeenCalledWith(
                user,
                projectUuid,
                ['orders-by-status'],
            );
        });

        it('does not read a SQL chart the user may not view, even with space access', async () => {
            const { service } = makeSqlChartService();
            const runtime = service.createRuntime(
                makeRuntimeContext({ user: userDeniedSqlChartView }),
            );

            await expect(
                runtime.readContent({
                    slug: 'orders-by-status',
                    type: 'sql_chart',
                }),
            ).rejects.toThrow(ForbiddenError);
        });

        it('saves an edit that leaves the SQL untouched without asking for approval', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const approveSql = vi.fn();
            const runtime = service.createRuntime(makeRuntimeContext());

            const edited = await runtime.editContent({
                slug: 'orders-by-status',
                type: 'sql_chart',
                patch: [{ op: 'replace', path: '/limit', value: 100 }],
                approveSql,
            });

            expect(approveSql).not.toHaveBeenCalled();
            expect(upsertSqlChart).toHaveBeenCalledWith(
                user,
                projectUuid,
                'orders-by-status',
                expect.objectContaining({ limit: 100 }),
                { authorization: 'space_access' },
            );
            expect(edited).toMatchObject({
                type: 'sql_chart',
                uuid: 'sql-chart-uuid',
                href: `/projects/${projectUuid}/sql-runner/orders-by-status#chart-link`,
                versionUuids: {
                    before: 'version-before',
                    after: 'version-after',
                },
            });
        });

        it('asks for approval of the new SQL before saving an edit that changes it', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const approveSql = vi.fn().mockResolvedValue(undefined);
            const runtime = service.createRuntime(makeRuntimeContext());
            const sql = 'select status from orders';

            await runtime.editContent({
                slug: 'orders-by-status',
                type: 'sql_chart',
                patch: [{ op: 'replace', path: '/sql', value: sql }],
                approveSql,
            });

            expect(approveSql).toHaveBeenCalledWith({
                nodes: [{ nodeId: null, sql }],
                chartName: 'Orders by status',
                sqlChanged: true,
            });
            expect(approveSql.mock.invocationCallOrder[0]).toBeLessThan(
                upsertSqlChart.mock.invocationCallOrder[0],
            );
            expect(upsertSqlChart).toHaveBeenCalledWith(
                user,
                projectUuid,
                'orders-by-status',
                expect.objectContaining({ sql }),
                { authorization: 'space_access' },
            );
        });

        it('settles an edit that rewrites the SQL unchanged without new SQL to approve', async () => {
            const { service } = makeSqlChartService();
            const approveSql = vi.fn().mockResolvedValue(undefined);
            const runtime = service.createRuntime(makeRuntimeContext());
            const { sql } = makeSqlChartContent();

            await runtime.editContent({
                slug: 'orders-by-status',
                type: 'sql_chart',
                patch: [{ op: 'replace', path: '/sql', value: sql }],
                approveSql,
            });

            expect(approveSql).toHaveBeenCalledWith({
                nodes: [{ nodeId: null, sql }],
                chartName: 'Orders by status',
                sqlChanged: false,
            });
        });

        it('writes nothing when the new SQL is not approved', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const runtime = service.createRuntime(makeRuntimeContext());

            await expect(
                runtime.editContent({
                    slug: 'orders-by-status',
                    type: 'sql_chart',
                    patch: [
                        {
                            op: 'replace',
                            path: '/sql',
                            value: 'select 1',
                        },
                    ],
                    approveSql: vi
                        .fn()
                        .mockRejectedValue(new Error('rejected')),
                }),
            ).rejects.toThrow('rejected');
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('does not move a SQL chart into a space outside the scoped agent spaces', async () => {
            const hasSpaceWithPathAndUuids = vi
                .fn()
                .mockResolvedValueOnce(true)
                .mockResolvedValue(false);
            const { service, upsertSqlChart } = makeSqlChartService({
                spaceModel: { hasSpaceWithPathAndUuids },
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
            );

            await expect(
                runtime.editContent({
                    slug: 'orders-by-status',
                    type: 'sql_chart',
                    patch: [
                        {
                            op: 'replace',
                            path: '/spaceSlug',
                            value: 'blocked-space',
                        },
                    ],
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(NotFoundError);
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('does not edit a SQL chart in a read-only space', async () => {
            const { service, upsertSqlChart } = makeSqlChartService({
                spaceModel: {
                    hasSpaceWithPathAndUuids: vi.fn().mockResolvedValue(true),
                },
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({
                    spaceAccess: ['write-space-uuid', 'source-space-uuid'],
                    readOnlySpaceUuids: ['source-space-uuid'],
                }),
            );

            await expect(
                withAgentActionScope(user, AgentActorSurface.MCP, true, () =>
                    runtime.editContent({
                        slug: 'orders-by-status',
                        type: 'sql_chart',
                        patch: [
                            { op: 'replace', path: '/name', value: 'Orders' },
                        ],
                        approveSql: vi.fn(),
                    }),
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(upsertSqlChart).not.toHaveBeenCalled();
            expect(service['agentActionLogModel'].insert).toHaveBeenCalledWith(
                expect.objectContaining({
                    policy_layer: 'agent_scope',
                    reason_code: 'content_in_read_only_space',
                }),
            );
        });

        it('refuses an edit without the SQL chart save permission', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const approveSql = vi.fn();
            const runtime = service.createRuntime(
                makeRuntimeContext({ user: userWithoutCustomSql }),
            );

            await expect(
                runtime.editContent({
                    slug: 'orders-by-status',
                    type: 'sql_chart',
                    patch: [{ op: 'replace', path: '/sql', value: 'select 1' }],
                    approveSql,
                }),
            ).rejects.toThrow(/SQL chart save permission/);
            expect(approveSql).not.toHaveBeenCalled();
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('rejects a patch that changes the SQL other than to a literal value', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const approveSql = vi.fn();
            const runtime = service.createRuntime(makeRuntimeContext());

            await expect(
                runtime.editContent({
                    slug: 'orders-by-status',
                    type: 'sql_chart',
                    patch: [
                        { op: 'replace', path: '/sql', value: 'select 2' },
                        { op: 'copy', from: '/description', path: '/sql' },
                    ],
                    approveSql,
                }),
            ).rejects.toThrow(
                'Patch contains disallowed paths:\n- patch[1].path: "copy" cannot change "/sql"; use "replace" with the full SQL string',
            );
            expect(approveSql).not.toHaveBeenCalled();
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('rejects patches to read-only SQL chart fields', async () => {
            const { service, upsertSqlChart } = makeSqlChartService();
            const runtime = service.createRuntime(makeRuntimeContext());

            await expect(
                runtime.editContent({
                    slug: 'orders-by-status',
                    type: 'sql_chart',
                    patch: [
                        {
                            op: 'replace',
                            path: '/connection',
                            value: 'Finance',
                        },
                    ],
                    approveSql: vi.fn(),
                }),
            ).rejects.toThrow(
                'patch[0].path: Patch path "/connection" is not allowed',
            );
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('does not read a SQL chart outside the scoped agent spaces', async () => {
            const { service } = makeSqlChartService({
                spaceModel: denySpaceAccessModel(),
            });
            const runtime = service.createRuntime(
                makeRuntimeContext({ spaceAccess: ['allowed-space-uuid'] }),
            );

            await expect(
                runtime.readContent({
                    slug: 'orders-by-status',
                    type: 'sql_chart',
                }),
            ).rejects.toThrow(NotFoundError);
        });
    });

    describe('syncDbtProject', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        it('returns success when the compile job reaches DONE without polling', async () => {
            const scheduleCompileProject = vi
                .fn()
                .mockResolvedValue({ jobUuid: 'job-done' });
            const get = vi.fn().mockResolvedValue({
                jobStatus: JobStatusType.DONE,
                steps: [],
            });
            const service = makeService({
                scheduleCompileProject,
                jobModel: { get },
            });

            const result = await service
                .createRuntime(makeRuntimeContext())
                .syncDbtProject({ reason: 'picking up net_revenue' });

            expect(scheduleCompileProject).toHaveBeenCalledWith(
                user,
                projectUuid,
                RequestMethod.BACKEND,
            );
            expect(get).toHaveBeenCalledTimes(1);
            expect(result).toEqual({
                status: 'success',
                jobUuid: 'job-done',
                message:
                    'The dbt project compiled successfully and is now up to date.',
            });
        });

        it('returns error with joined step errors when the compile fails', async () => {
            const get = vi.fn().mockResolvedValue({
                jobStatus: JobStatusType.ERROR,
                steps: [
                    { stepError: 'dbt compile failed: model x' },
                    { stepError: null },
                    { stepError: 'ref not found' },
                ],
            });
            const service = makeService({
                scheduleCompileProject: vi
                    .fn()
                    .mockResolvedValue({ jobUuid: 'job-err' }),
                jobModel: { get },
            });

            const result = await service
                .createRuntime(makeRuntimeContext())
                .syncDbtProject({ reason: null });

            expect(result).toEqual({
                status: 'error',
                jobUuid: 'job-err',
                message:
                    'The dbt project sync failed: dbt compile failed: model x; ref not found',
            });
        });

        it('falls back to a generic error message when there are no step errors', async () => {
            const get = vi.fn().mockResolvedValue({
                jobStatus: JobStatusType.ERROR,
                steps: [],
            });
            const service = makeService({
                scheduleCompileProject: vi
                    .fn()
                    .mockResolvedValue({ jobUuid: 'job-err2' }),
                jobModel: { get },
            });

            const result = await service
                .createRuntime(makeRuntimeContext())
                .syncDbtProject({ reason: null });

            expect(result).toEqual({
                status: 'error',
                jobUuid: 'job-err2',
                message: 'The dbt project sync failed during compilation.',
            });
        });

        it('polls while the job is RUNNING and returns success once it is DONE', async () => {
            vi.useFakeTimers();
            try {
                const get = vi
                    .fn()
                    .mockResolvedValueOnce({
                        jobStatus: JobStatusType.RUNNING,
                        steps: [],
                    })
                    .mockResolvedValueOnce({
                        jobStatus: JobStatusType.RUNNING,
                        steps: [],
                    })
                    .mockResolvedValue({
                        jobStatus: JobStatusType.DONE,
                        steps: [],
                    });
                const service = makeService({
                    scheduleCompileProject: vi
                        .fn()
                        .mockResolvedValue({ jobUuid: 'job-poll' }),
                    jobModel: { get },
                });

                const promise = service
                    .createRuntime(makeRuntimeContext())
                    .syncDbtProject({ reason: null });
                await vi.advanceTimersByTimeAsync(6_000);
                const result = await promise;

                expect(get.mock.calls.length).toBeGreaterThan(1);
                expect(result.status).toBe('success');
                expect(result.jobUuid).toBe('job-poll');
            } finally {
                vi.useRealTimers();
            }
        });

        it('returns in_progress when the job is still running at the deadline', async () => {
            vi.useFakeTimers();
            try {
                const get = vi.fn().mockResolvedValue({
                    jobStatus: JobStatusType.RUNNING,
                    steps: [],
                });
                const service = makeService({
                    scheduleCompileProject: vi
                        .fn()
                        .mockResolvedValue({ jobUuid: 'job-running' }),
                    jobModel: { get },
                });

                const promise = service
                    .createRuntime(makeRuntimeContext())
                    .syncDbtProject({ reason: null });
                // Advance past the 90s deadline; the loop polls every 2s but
                // never sees a terminal status, so it must time out.
                await vi.advanceTimersByTimeAsync(90_000);
                const result = await promise;

                expect(result).toEqual({
                    status: 'in_progress',
                    jobUuid: 'job-running',
                    message:
                        'The dbt project is still syncing — the compile has not finished yet.',
                });
            } finally {
                vi.useRealTimers();
            }
        });

        it('propagates a ForbiddenError from scheduleCompileProject without polling', async () => {
            const get = vi.fn();
            const service = makeService({
                scheduleCompileProject: vi
                    .fn()
                    .mockRejectedValue(new ForbiddenError()),
                jobModel: { get },
            });

            await expect(
                service
                    .createRuntime(makeRuntimeContext())
                    .syncDbtProject({ reason: null }),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(get).not.toHaveBeenCalled();
        });
    });
});

describe('AiAgentToolsService createContent composer_chart', () => {
    const tabs = [
        { uuid: 'second-tab', name: 'Second', order: 1 },
        { uuid: 'first-tab', name: 'First', order: 0 },
    ];
    const salesDashboard = {
        uuid: 'sales-uuid',
        slug: 'sales',
        spaceUuid: 'jaffle-uuid',
        filters: { dimensions: [], metrics: [], tableCalculations: [] },
        tabs,
        tiles: [
            { uuid: 'a', tabUuid: 'first-tab', x: 0, y: 0, w: 15, h: 9 },
            { uuid: 'b', tabUuid: 'second-tab', x: 0, y: 0, w: 15, h: 30 },
        ],
    };
    const rawNode = {
        sourceType: 'sql',
        nodeId: 'raw',
        title: 'Orders',
        sql: 'select status, amount from orders',
        limit: 500,
    };
    const shapedNode = {
        sourceType: 'duckdb',
        nodeId: 'shaped',
        title: 'Amount by status',
        sql: 'select status, sum(amount) as amount from raw group by 1',
        references: ['raw'],
        limit: 500,
    };
    const fromNode = {
        from: 'node' as const,
        dashboardSlug: 'sales',
        name: 'Amount by status',
        description: null,
        nodeId: 'shaped',
        sessionId: null,
        vizConfig: {
            type: 'bar' as const,
            x: 'status',
            y: ['amount'],
            groupBy: null,
            stack: null,
            horizontal: null,
            y2: null,
            labels: null,
        },
    };
    const fromJson = {
        from: 'json' as const,
        dashboardSlug: 'sales',
        name: 'Amount by status',
        description: null,
        pipeline: { schemaVersion: 1, terminalNodeId: 'raw', nodes: [rawNode] },
        chart: { chartConfig: { type: 'table' } },
    };

    const makeCreateService = ({
        threadBinding = null,
        boundDashboardSlug = 'ops',
        source = 'ai_agent',
        sessionOwned = true,
    }: {
        threadBinding?: AiAgentToolsRuntimeContext['threadBinding'];
        boundDashboardSlug?: string;
        source?: 'ai_agent' | 'mcp';
        sessionOwned?: boolean;
    } = {}) => {
        const create = vi.fn().mockResolvedValue({
            uuid: 'composer-chart-uuid',
            slug: 'amount-by-status',
            name: 'Amount by status',
        });
        const update = vi.fn().mockResolvedValue(salesDashboard);
        const getDashboard = vi.fn().mockResolvedValue(salesDashboard);
        const preflightCreate = vi.fn().mockResolvedValue(undefined);
        const listComposerQueryNodes = vi
            .fn()
            .mockResolvedValue([rawNode, shapedNode]);
        // Columns stored when query ran the node, so saving runs nothing.
        const findComposerQueryNodeColumns = vi.fn().mockResolvedValue([
            { reference: 'status', type: 'string' },
            { reference: 'amount', type: 'number' },
        ]);
        const service = makeService({
            dashboardService: {
                getByIdOrSlug: vi.fn().mockResolvedValue(salesDashboard),
                update,
            },
            dashboardModel: {
                getByIdOrSlug: vi.fn(async (uuidOrSlug: string) =>
                    uuidOrSlug === 'bound-uuid'
                        ? { uuid: 'bound-uuid', slug: boundDashboardSlug }
                        : getDashboard(),
                ),
            },
            coderService: {
                toStoredComposerChart: vi.fn(async (_project, chart) => chart),
                getComposerChartForRead: vi.fn(async () => ({
                    composerChart: {
                        slug: 'amount-by-status',
                        dashboardSlug: 'sales',
                        spaceSlug: 'jaffle',
                    },
                    spaceUuid: 'space-uuid',
                })),
            },
            composerChartService: {
                isEnabled: vi.fn().mockResolvedValue(true),
                preflightCreate,
                create,
            },
            aiAgentModel: {
                listComposerQueryNodes,
                findComposerQueryNodeColumns,
                useComposerSession: vi.fn().mockResolvedValue(sessionOwned),
            },
        });
        const runtime =
            source === 'mcp'
                ? service.createRuntime(
                      makeRuntimeContext({ source: 'mcp', threadBinding }),
                  )
                : service.createRuntime(
                      makeRuntimeContext({
                          threadBinding,
                          threadUuid: 'thread-uuid',
                      }),
                  );
        return {
            runtime,
            create,
            update,
            getDashboard,
            preflightCreate,
            listComposerQueryNodes,
        };
    };

    it('saves a query node with the nodes it reads, then adds its tile below the first tab, asking no approval', async () => {
        const { runtime, create, update } = makeCreateService();
        const approveSql = vi.fn();

        const created = await runtime.createContent({
            type: 'composer_chart',
            content: fromNode,
            approveSql,
        });

        const [, , saved] = create.mock.calls[0];
        expect(saved).toMatchObject({
            dashboardUuid: 'sales-uuid',
            name: 'Amount by status',
            pipeline: { terminalNodeId: 'shaped' },
        });
        expect(
            saved.pipeline.nodes.map(
                ({ nodeId }: { nodeId: string }) => nodeId,
            ),
        ).toEqual(['raw', 'shaped']);
        expect(approveSql).not.toHaveBeenCalled();
        const [, dashboardUuid, { tiles }] = update.mock.calls[0];
        expect(dashboardUuid).toBe('sales-uuid');
        expect(tiles[2]).toMatchObject({
            type: 'composer_chart',
            tabUuid: 'first-tab',
            y: 9,
            properties: {
                composerChartUuid: 'composer-chart-uuid',
                title: 'Amount by status',
            },
        });
        expect(created).toMatchObject({
            type: 'composer_chart',
            uuid: 'composer-chart-uuid',
        });
        expect(created.href).toContain('/dashboards/sales-uuid/view');
    });

    it('approves the warehouse SQL of full JSON after every write check, then adds its tile to the layout as it is then', async () => {
        const { runtime, create, update, getDashboard, preflightCreate } =
            makeCreateService();
        const tileAddedWhileWaiting = {
            uuid: 'c',
            tabUuid: 'first-tab',
            x: 0,
            y: 9,
            w: 15,
            h: 6,
        };
        const approveSql = vi.fn(async () => {
            expect(preflightCreate).toHaveBeenCalledWith(
                expect.anything(),
                expect.anything(),
                expect.objectContaining({
                    owner: { type: 'dashboard', dashboardUuid: 'sales-uuid' },
                }),
            );
            expect(create).not.toHaveBeenCalled();
            getDashboard.mockResolvedValue({
                ...salesDashboard,
                tiles: [...salesDashboard.tiles, tileAddedWhileWaiting],
            });
        });

        await runtime.createContent({
            type: 'composer_chart',
            content: fromJson,
            approveSql,
        });

        expect(approveSql).toHaveBeenCalledWith({
            nodes: [
                { nodeId: 'raw', sql: 'select status, amount from orders' },
            ],
            chartName: 'Amount by status',
            sqlChanged: true,
        });
        expect(create).toHaveBeenCalled();
        const [, , { tiles }] = update.mock.calls[0];
        expect(tiles.map(({ uuid }: { uuid: string }) => uuid)).toContain('c');
        expect(tiles.at(-1)).toMatchObject({ tabUuid: 'first-tab', y: 15 });
    });

    it('refuses full JSON with warehouse SQL without SQL mode', async () => {
        const { runtime, create } = makeCreateService();

        await expect(
            runtime.createContent({
                type: 'composer_chart',
                content: fromJson,
                approveSql: null,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(create).not.toHaveBeenCalled();
    });

    it('refuses another dashboard in a thread bound to a dashboard', async () => {
        const { runtime, create, update } = makeCreateService({
            threadBinding: { type: 'dashboard', dashboardUuid: 'bound-uuid' },
        });

        await expect(
            runtime.createContent({
                type: 'composer_chart',
                content: fromNode,
                approveSql: vi.fn(),
            }),
        ).rejects.toThrow(ParameterError);
        expect(create).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });

    it('saves to the bound dashboard when it is named by uuid', async () => {
        const { runtime, create } = makeCreateService({
            threadBinding: { type: 'dashboard', dashboardUuid: 'bound-uuid' },
            boundDashboardSlug: 'sales',
        });

        await runtime.createContent({
            type: 'composer_chart',
            content: { ...fromNode, dashboardSlug: 'sales-uuid' },
            approveSql: vi.fn(),
        });

        expect(create).toHaveBeenCalled();
    });

    it('reads MCP nodes only from a query session the caller owns', async () => {
        const { runtime, create, listComposerQueryNodes } = makeCreateService({
            source: 'mcp',
            sessionOwned: false,
        });

        await expect(
            runtime.createContent({
                type: 'composer_chart',
                content: { ...fromNode, sessionId: 'someone-elses' },
                approveSql: vi.fn(),
            }),
        ).rejects.toThrow(/belongs to another user or project/);
        expect(listComposerQueryNodes).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
    });
});

describe('AiAgentToolsService createContent composer_chart in a space', () => {
    const rawNode = {
        sourceType: 'sql',
        nodeId: 'raw',
        title: 'Orders',
        sql: 'select status, amount from orders',
        limit: 500,
    };
    const fromNode = {
        from: 'node' as const,
        dashboardSlug: null,
        spaceSlug: 'jaffle',
        name: 'Orders',
        description: null,
        nodeId: 'raw',
        sessionId: null,
        vizConfig: {
            type: 'bar' as const,
            x: 'status',
            y: ['amount'],
            groupBy: null,
            stack: null,
            horizontal: null,
            y2: null,
            labels: null,
        },
    };
    const fromJson = {
        from: 'json' as const,
        dashboardSlug: null,
        spaceSlug: 'jaffle',
        name: 'Orders',
        description: null,
        pipeline: { schemaVersion: 1, terminalNodeId: 'raw', nodes: [rawNode] },
        chart: { chartConfig: { type: 'table' } },
    };

    const makeSpaceCreateService = ({
        threadBinding = null,
        spaceAccess = null,
        spaces = [{ uuid: 'jaffle-uuid', path: 'jaffle' }],
    }: {
        threadBinding?: AiAgentToolsRuntimeContext['threadBinding'];
        spaceAccess?: string[] | null;
        spaces?: { uuid: string; path: string }[];
    } = {}) => {
        const create = vi.fn().mockResolvedValue({
            uuid: 'composer-chart-uuid',
            slug: 'orders',
            name: 'Orders',
        });
        const preflightCreate = vi.fn().mockResolvedValue(undefined);
        const dashboardService = {
            getByIdOrSlug: vi.fn(),
            update: vi.fn(),
        };
        const service = makeService({
            dashboardService,
            dashboardModel: {
                getByIdOrSlug: vi.fn().mockResolvedValue({
                    uuid: 'bound-uuid',
                    slug: 'ops',
                }),
            },
            spaceModel: {
                hasSpaceWithPathAndUuids: vi.fn().mockResolvedValue(true),
                find: vi.fn(async ({ path }: { path: string }) =>
                    spaces.filter((space) => space.path === path),
                ),
            },
            coderService: {
                toStoredComposerChart: vi.fn(async (_project, chart) => chart),
                getComposerChartForRead: vi.fn(async () => ({
                    composerChart: {
                        slug: 'orders',
                        dashboardSlug: null,
                        spaceSlug: 'jaffle',
                    },
                    composerChartUuid: 'composer-chart-uuid',
                    spaceUuid: 'jaffle-uuid',
                })),
            },
            composerChartService: {
                isEnabled: vi.fn().mockResolvedValue(true),
                preflightCreate,
                create,
            },
            aiAgentModel: {
                listComposerQueryNodes: vi.fn().mockResolvedValue([rawNode]),
                findComposerQueryNodeColumns: vi.fn().mockResolvedValue([
                    { reference: 'status', type: 'string' },
                    { reference: 'amount', type: 'number' },
                ]),
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({
                threadBinding,
                spaceAccess,
                threadUuid: 'thread-uuid',
            }),
        );
        return { runtime, create, preflightCreate, dashboardService };
    };

    it('saves a query node into the named space with no dashboard tile, linking the chart page by slug', async () => {
        const { runtime, create, dashboardService } = makeSpaceCreateService();

        const created = await runtime.createContent({
            type: 'composer_chart',
            content: fromNode,
            approveSql: vi.fn(),
        });

        const [, , saved] = create.mock.calls[0];
        expect(saved).toMatchObject({
            dashboardUuid: null,
            spaceUuid: 'jaffle-uuid',
            name: 'Orders',
        });
        expect(dashboardService.getByIdOrSlug).not.toHaveBeenCalled();
        expect(dashboardService.update).not.toHaveBeenCalled();
        expect(created.href).toBe(
            `/projects/${projectUuid}/composer-charts/orders`,
        );
    });

    it('checks the space owner before asking approval of full JSON warehouse SQL', async () => {
        const { runtime, create, preflightCreate } = makeSpaceCreateService();
        const approveSql = vi.fn(async () => {
            expect(preflightCreate).toHaveBeenCalledWith(
                expect.anything(),
                projectUuid,
                expect.objectContaining({
                    owner: { type: 'space', spaceUuid: 'jaffle-uuid' },
                }),
            );
            expect(create).not.toHaveBeenCalled();
        });

        await runtime.createContent({
            type: 'composer_chart',
            content: fromJson,
            approveSql,
        });

        expect(approveSql).toHaveBeenCalled();
        expect(create).toHaveBeenCalled();
    });

    it('refuses a null dashboard with no space, as a cached MCP tool list sends it', async () => {
        const { runtime, create } = makeSpaceCreateService();
        const { spaceSlug: _, ...withoutSpace } = fromNode;

        await expect(
            runtime.createContent({
                type: 'composer_chart',
                content: withoutSpace,
                approveSql: vi.fn(),
            }),
        ).rejects.toThrow(/spaceSlug/);
        expect(create).not.toHaveBeenCalled();
    });

    it('refuses a space that does not exist or is outside the agent spaces', async () => {
        const missing = makeSpaceCreateService({ spaces: [] });
        await expect(
            missing.runtime.createContent({
                type: 'composer_chart',
                content: fromNode,
                approveSql: vi.fn(),
            }),
        ).rejects.toThrow(NotFoundError);
        expect(missing.create).not.toHaveBeenCalled();

        const outside = makeSpaceCreateService({
            spaceAccess: ['other-space-uuid'],
        });
        await expect(
            outside.runtime.createContent({
                type: 'composer_chart',
                content: fromNode,
                approveSql: vi.fn(),
            }),
        ).rejects.toThrow(NotFoundError);
        expect(outside.create).not.toHaveBeenCalled();
    });

    it('refuses a space chart in a thread bound to a dashboard', async () => {
        const { runtime, create } = makeSpaceCreateService({
            threadBinding: { type: 'dashboard', dashboardUuid: 'bound-uuid' },
        });

        await expect(
            runtime.createContent({
                type: 'composer_chart',
                content: fromNode,
                approveSql: vi.fn(),
            }),
        ).rejects.toThrow(ParameterError);
        expect(create).not.toHaveBeenCalled();
    });
});

describe('AiAgentToolsService runComposerQueries', () => {
    const composerQueries = [
        {
            sourceType: QuerySourceType.SEMANTIC_LAYER,
            nodeId: 'orders',
            exploreName: 'orders',
            dimensions: ['orders_status'],
            metrics: ['orders_total'],
        },
        {
            sourceType: QuerySourceType.DUCKDB,
            nodeId: 'joined',
            sql: 'SELECT * FROM orders',
            references: ['orders'],
        },
    ] as SourceQuery[];

    const submissions = [
        {
            nodeId: 'orders',
            sourceType: QuerySourceType.SEMANTIC_LAYER,
            queryUuid: 'query-1',
        },
        {
            nodeId: 'joined',
            sourceType: QuerySourceType.DUCKDB,
            queryUuid: 'query-2',
        },
    ];

    const readyResults = {
        status: QueryHistoryStatus.READY,
        rows: [{ orders_total: { value: { raw: 42, formatted: '42' } } }],
        totalResults: 1,
        columns: {
            orders_total: {
                reference: 'orders_total',
                type: DimensionType.NUMBER,
            },
        },
    };

    const readyStatuses = {
        statuses: submissions.map(({ queryUuid }) => ({
            queryUuid,
            status: QueryHistoryStatus.READY,
            error: null,
            totalRowCount: 1,
            warehouseExecutionTimeMs: null,
            columns: readyResults.columns,
        })),
    };

    const ordersColumns = {
        orders_status: {
            reference: 'orders_status',
            type: DimensionType.STRING,
        },
    };

    it('submits the pipeline with the AI context and returns the terminal snapshot', async () => {
        const executeSourceQueries = vi
            .fn()
            .mockResolvedValue({ queries: submissions });
        const getAsyncQueryResults = vi.fn().mockResolvedValue(readyResults);
        const service = makeService({
            querySourceService: {
                executeSourceQueries,
                getSourceQueryStatuses: vi
                    .fn()
                    .mockResolvedValue(readyStatuses),
            },
            asyncQueryService: { getAsyncQueryResults },
        });

        const result = await service
            .createRuntime(
                makeRuntimeContext({
                    agentUuid: 'agent-uuid',
                    threadUuid: 'thread-uuid',
                    promptUuid: 'prompt-uuid',
                }),
            )
            .runComposerQueries({
                queries: composerQueries,
                terminalNodeId: 'joined',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
            });

        expect(executeSourceQueries).toHaveBeenCalledWith({
            account,
            projectUuid,
            queries: composerQueries,
            context: QueryExecutionContext.AI,
            querySurface: QuerySurface.SLACK,
            parameters: {},
            userAttributeOverrides: {},
            intrinsicUserAttributeOverrides: null,
            invalidateCache: false,
            aiAttribution: {
                aiAgentUuid: 'agent-uuid',
                threadUuid: 'thread-uuid',
                promptUuid: 'prompt-uuid',
            },
        });
        expect(getAsyncQueryResults).toHaveBeenCalledWith(
            expect.objectContaining({ queryUuid: 'query-2', page: 1 }),
        );
        if (result.status !== 'success') throw new Error('expected success');
        expect(result.submissions).toEqual(submissions);
        expect(result.terminal).toEqual({
            queryUuid: 'query-2',
            columns: readyResults.columns,
            rows: [{ orders_total: 42 }],
            rowCount: 1,
        });
    });

    it.each([
        ['runs', 'ga4-uuid', true],
        ['refuses', 'hubspot-uuid', false],
    ])(
        '%s an integration node for an agent limited to tags by its explores tags',
        async (_case, connectionUuid, runs) => {
            const executeSourceQueries = vi
                .fn()
                .mockResolvedValue({ queries: submissions });
            const liveExplore = (
                name: string,
                uuid: string,
                tags: string[],
            ) => ({
                ...makeExplore({ name, tags }),
                type: ExploreType.API_SOURCE,
                apiSource: { connectionUuid: uuid } as Explore['apiSource'],
            });
            const service = makeService({
                explores: {
                    ga4_sessions: liveExplore('ga4_sessions', 'ga4-uuid', [
                        'ai',
                    ]),
                    hubspot_deals: liveExplore(
                        'hubspot_deals',
                        'hubspot-uuid',
                        [],
                    ),
                },
                querySourceService: {
                    executeSourceQueries,
                    getSourceQueryStatuses: vi
                        .fn()
                        .mockResolvedValue(readyStatuses),
                },
                asyncQueryService: {
                    getAsyncQueryResults: vi
                        .fn()
                        .mockResolvedValue(readyResults),
                },
            });

            const result = service
                .createRuntime(makeRuntimeContext({ tags: ['ai'] }))
                .runComposerQueries({
                    queries: [
                        {
                            sourceType: QuerySourceType.API,
                            nodeId: 'orders',
                            connectionUuid,
                            payload: {},
                        },
                        composerQueries[1],
                    ] as SourceQuery[],
                    terminalNodeId: 'joined',
                    otherUnreadNodeIds: [],
                    sampleNodeIds: [],
                });

            if (runs) {
                await expect(result).resolves.toMatchObject({
                    status: 'success',
                });
            } else {
                await expect(result).rejects.toThrow(
                    'Integration "hubspot-uuid" is not available to this agent',
                );
                expect(executeSourceQueries).not.toHaveBeenCalled();
            }
        },
    );

    it("reads every node's status once the terminal is ready", async () => {
        const getSourceQueryStatuses = vi.fn().mockResolvedValue({
            statuses: [
                {
                    queryUuid: 'query-1',
                    status: QueryHistoryStatus.READY,
                    error: null,
                    totalRowCount: 500,
                    warehouseExecutionTimeMs: 12,
                    columns: ordersColumns,
                },
                {
                    queryUuid: 'query-2',
                    status: QueryHistoryStatus.READY,
                    error: null,
                    totalRowCount: 1,
                    warehouseExecutionTimeMs: 3,
                    columns: readyResults.columns,
                },
            ],
        });
        const service = makeService({
            querySourceService: {
                executeSourceQueries: vi
                    .fn()
                    .mockResolvedValue({ queries: submissions }),
                getSourceQueryStatuses,
            },
            asyncQueryService: {
                getAsyncQueryResults: vi.fn().mockResolvedValue(readyResults),
            },
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .runComposerQueries({
                queries: composerQueries,
                terminalNodeId: 'joined',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
            });

        expect(result.status).toBe('success');
        expect(result.nodeStatuses).toEqual([
            {
                nodeId: 'orders',
                state: QueryHistoryStatus.READY,
                error: null,
                rowCount: 500,
                columns: ordersColumns,
                sample: null,
            },
            {
                nodeId: 'joined',
                state: QueryHistoryStatus.READY,
                error: null,
                rowCount: 1,
                columns: readyResults.columns,
                sample: null,
            },
        ]);
    });

    it('does not report a node successful when its status read says otherwise', async () => {
        const onNodeStatus = vi.fn();
        const service = makeService({
            querySourceService: {
                executeSourceQueries: vi
                    .fn()
                    .mockResolvedValue({ queries: submissions }),
                getSourceQueryStatuses: vi.fn().mockResolvedValue({
                    statuses: [
                        {
                            queryUuid: 'query-1',
                            status: QueryHistoryStatus.EXECUTING,
                            error: null,
                            totalRowCount: null,
                            warehouseExecutionTimeMs: null,
                            columns: null,
                        },
                        {
                            queryUuid: 'query-2',
                            status: QueryHistoryStatus.READY,
                            error: null,
                            totalRowCount: 1,
                            warehouseExecutionTimeMs: 3,
                            columns: readyResults.columns,
                        },
                    ],
                }),
            },
            asyncQueryService: {
                getAsyncQueryResults: vi.fn().mockResolvedValue(readyResults),
            },
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .runComposerQueries({
                queries: composerQueries,
                terminalNodeId: 'joined',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
                onNodeStatus,
            });

        expect(result.nodeStatuses[0]).toEqual({
            nodeId: 'orders',
            state: QueryHistoryStatus.EXECUTING,
            error: null,
            rowCount: null,
            columns: null,
            sample: null,
        });
        expect(onNodeStatus).not.toHaveBeenCalledWith(
            expect.objectContaining({ nodeId: 'orders', status: 'success' }),
        );
    });

    it('returns running with every submission and node status when the terminal outlives the deadline', async () => {
        const executeSourceQueries = vi
            .fn()
            .mockResolvedValue({ queries: submissions });
        const getAsyncQueryResults = vi
            .fn()
            .mockResolvedValue({ status: QueryHistoryStatus.EXECUTING });
        const service = makeService({
            querySourceService: {
                executeSourceQueries,
                getSourceQueryStatuses: vi.fn().mockResolvedValue({
                    statuses: [
                        readyStatuses.statuses[0],
                        {
                            ...readyStatuses.statuses[1],
                            status: QueryHistoryStatus.EXECUTING,
                            totalRowCount: null,
                            columns: null,
                        },
                    ],
                }),
            },
            asyncQueryService: { getAsyncQueryResults },
        });

        await expect(
            service
                .createRuntime(makeRuntimeContext())
                .runComposerQueriesUntilDeadline({
                    queries: composerQueries,
                    terminalNodeId: 'joined',
                    otherUnreadNodeIds: [],
                    sampleNodeIds: [],
                    deadlineMs: Date.now() - 1,
                }),
        ).resolves.toEqual({
            status: 'running',
            submissions,
            nodeStatuses: [
                {
                    nodeId: 'orders',
                    state: QueryHistoryStatus.READY,
                    error: null,
                    rowCount: 1,
                    columns: readyResults.columns,
                    sample: null,
                },
                {
                    nodeId: 'joined',
                    state: QueryHistoryStatus.EXECUTING,
                    error: null,
                    rowCount: null,
                    columns: null,
                    sample: null,
                },
            ],
        });
    });

    it('carries the runtime user attribute overrides into the pipeline', async () => {
        const executeSourceQueries = vi
            .fn()
            .mockResolvedValue({ queries: submissions });
        const getAsyncQueryResults = vi.fn().mockResolvedValue(readyResults);
        const service = makeService({
            querySourceService: {
                executeSourceQueries,
                getSourceQueryStatuses: vi
                    .fn()
                    .mockResolvedValue(readyStatuses),
            },
            asyncQueryService: { getAsyncQueryResults },
        });

        await service
            .createRuntime(makeRuntimeContext(viewerIdentity))
            .runComposerQueries({
                queries: composerQueries,
                terminalNodeId: 'joined',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
            });

        expect(executeSourceQueries).toHaveBeenCalledWith(
            expect.objectContaining(viewerIdentity),
        );
    });

    it('emits per-node status transitions while the pipeline executes', async () => {
        vi.useFakeTimers();
        try {
            const executeSourceQueries = vi
                .fn()
                .mockResolvedValue({ queries: submissions });
            const getAsyncQueryResults = vi
                .fn()
                .mockResolvedValueOnce({ status: QueryHistoryStatus.EXECUTING })
                .mockResolvedValue(readyResults);
            // While the terminal is still running, the upstream node has
            // already finished.
            const getSourceQueryStatuses = vi
                .fn()
                .mockResolvedValueOnce({
                    statuses: [
                        {
                            queryUuid: 'query-1',
                            status: QueryHistoryStatus.READY,
                            error: null,
                        },
                        {
                            queryUuid: 'query-2',
                            status: QueryHistoryStatus.EXECUTING,
                            error: null,
                        },
                    ],
                })
                .mockResolvedValue(readyStatuses);
            const service = makeService({
                querySourceService: {
                    executeSourceQueries,
                    getSourceQueryStatuses,
                },
                asyncQueryService: { getAsyncQueryResults },
            });

            const onNodeStatus = vi.fn();
            const promise = service
                .createRuntime(makeRuntimeContext())
                .runComposerQueries({
                    queries: composerQueries,
                    terminalNodeId: 'joined',
                    otherUnreadNodeIds: [],
                    sampleNodeIds: [],
                    onNodeStatus,
                });
            await vi.advanceTimersByTimeAsync(2_000);
            await promise;

            expect(onNodeStatus.mock.calls.map(([update]) => update)).toEqual([
                {
                    nodeId: 'orders',
                    queryUuid: 'query-1',
                    status: 'running',
                    errorMessage: null,
                },
                {
                    nodeId: 'joined',
                    queryUuid: 'query-2',
                    status: 'running',
                    errorMessage: null,
                },
                {
                    nodeId: 'orders',
                    queryUuid: 'query-1',
                    status: 'success',
                    errorMessage: null,
                },
                {
                    nodeId: 'joined',
                    queryUuid: 'query-2',
                    status: 'success',
                    errorMessage: null,
                },
            ]);
            // Only the still-pending nodes are batch-polled.
            expect(getSourceQueryStatuses).toHaveBeenCalledWith(
                account,
                projectUuid,
                ['query-1', 'query-2'],
            );
        } finally {
            vi.useRealTimers();
        }
    });

    it('marks every node failed when submission throws', async () => {
        const executeSourceQueries = vi
            .fn()
            .mockRejectedValue(new Error('column "missing" does not exist'));
        const service = makeService({
            querySourceService: { executeSourceQueries },
            asyncQueryService: { getAsyncQueryResults: vi.fn() },
        });

        const onNodeStatus = vi.fn();
        await expect(
            service.createRuntime(makeRuntimeContext()).runComposerQueries({
                queries: composerQueries,
                terminalNodeId: 'joined',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
                onNodeStatus,
            }),
        ).rejects.toThrow('column "missing" does not exist');

        expect(onNodeStatus.mock.calls.map(([update]) => update)).toEqual([
            {
                nodeId: 'orders',
                queryUuid: null,
                status: 'error',
                errorMessage: 'column "missing" does not exist',
            },
            {
                nodeId: 'joined',
                queryUuid: null,
                status: 'error',
                errorMessage: 'column "missing" does not exist',
            },
        ]);
    });

    it('returns a failure outcome marking unfinished nodes failed when fetching results throws', async () => {
        const executeSourceQueries = vi
            .fn()
            .mockResolvedValue({ queries: submissions });
        const getAsyncQueryResults = vi
            .fn()
            .mockRejectedValue(new Error('column "missing" does not exist'));
        const service = makeService({
            querySourceService: { executeSourceQueries },
            asyncQueryService: { getAsyncQueryResults },
        });

        const onNodeStatus = vi.fn();
        await expect(
            service.createRuntime(makeRuntimeContext()).runComposerQueries({
                queries: composerQueries,
                terminalNodeId: 'joined',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
                onNodeStatus,
            }),
        ).resolves.toMatchObject({
            status: 'failure',
            error: 'column "missing" does not exist',
        });

        expect(
            onNodeStatus.mock.calls
                .map(([update]) => update)
                .filter((update) => update.status === 'error'),
        ).toEqual([
            {
                nodeId: 'orders',
                queryUuid: 'query-1',
                status: 'error',
                errorMessage: 'column "missing" does not exist',
            },
            {
                nodeId: 'joined',
                queryUuid: 'query-2',
                status: 'error',
                errorMessage: 'column "missing" does not exist',
            },
        ]);
    });

    it('emits error statuses for failing nodes', async () => {
        const executeSourceQueries = vi
            .fn()
            .mockResolvedValue({ queries: submissions });
        const getAsyncQueryResults = vi.fn().mockResolvedValue({
            status: QueryHistoryStatus.ERROR,
            error: 'referenced query failed',
        });
        const getSourceQueryStatuses = vi.fn().mockResolvedValue({
            statuses: [
                {
                    queryUuid: 'query-1',
                    status: QueryHistoryStatus.ERROR,
                    error: 'relation does not exist',
                },
                {
                    queryUuid: 'query-2',
                    status: QueryHistoryStatus.ERROR,
                    error: 'referenced query failed',
                },
            ],
        });
        const service = makeService({
            querySourceService: {
                executeSourceQueries,
                getSourceQueryStatuses,
            },
            asyncQueryService: { getAsyncQueryResults },
        });

        const onNodeStatus = vi.fn();
        await service.createRuntime(makeRuntimeContext()).runComposerQueries({
            queries: composerQueries,
            terminalNodeId: 'joined',
            otherUnreadNodeIds: [],
            sampleNodeIds: [],
            onNodeStatus,
        });

        expect(onNodeStatus.mock.calls.map(([update]) => update)).toEqual([
            {
                nodeId: 'orders',
                queryUuid: 'query-1',
                status: 'running',
                errorMessage: null,
            },
            {
                nodeId: 'joined',
                queryUuid: 'query-2',
                status: 'running',
                errorMessage: null,
            },
            {
                nodeId: 'orders',
                queryUuid: 'query-1',
                status: 'error',
                errorMessage: 'relation does not exist',
            },
            {
                nodeId: 'joined',
                queryUuid: 'query-2',
                status: 'error',
                errorMessage: 'referenced query failed',
            },
        ]);
    });

    it('rejects a terminal node that was not part of the submission', async () => {
        const executeSourceQueries = vi
            .fn()
            .mockResolvedValue({ queries: submissions });
        const service = makeService({
            querySourceService: { executeSourceQueries },
        });

        await expect(
            service.createRuntime(makeRuntimeContext()).runComposerQueries({
                queries: composerQueries,
                terminalNodeId: 'unknown_node',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
            }),
        ).rejects.toThrow('unknown_node');
    });

    it("returns a failure outcome with every node's status when a node fails", async () => {
        const getSourceQueryStatuses = vi.fn().mockResolvedValue({
            statuses: [
                {
                    queryUuid: 'query-1',
                    status: QueryHistoryStatus.READY,
                    error: null,
                    totalRowCount: 12,
                    warehouseExecutionTimeMs: 5,
                    columns: ordersColumns,
                },
                {
                    queryUuid: 'query-2',
                    status: QueryHistoryStatus.ERROR,
                    error: 'column "missing" does not exist',
                    totalRowCount: null,
                    warehouseExecutionTimeMs: null,
                    columns: null,
                },
            ],
        });
        const service = makeService({
            querySourceService: {
                executeSourceQueries: vi
                    .fn()
                    .mockResolvedValue({ queries: submissions }),
                getSourceQueryStatuses,
            },
            asyncQueryService: {
                getAsyncQueryResults: vi.fn().mockResolvedValue({
                    status: QueryHistoryStatus.ERROR,
                    error: 'column "missing" does not exist',
                }),
            },
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .runComposerQueries({
                queries: composerQueries,
                terminalNodeId: 'joined',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
            });

        expect(result).toEqual({
            status: 'failure',
            error: expect.any(String),
            cause: null,
            reportedAtSource: true,
            nodeStatuses: [
                {
                    nodeId: 'orders',
                    state: QueryHistoryStatus.READY,
                    error: null,
                    rowCount: 12,
                    columns: ordersColumns,
                    sample: null,
                },
                {
                    nodeId: 'joined',
                    state: QueryHistoryStatus.ERROR,
                    error: 'column "missing" does not exist',
                    rowCount: null,
                    columns: null,
                    sample: null,
                },
            ],
        });
    });

    it('returns a failure outcome with node statuses when the terminal query is cancelled', async () => {
        const service = makeService({
            querySourceService: {
                executeSourceQueries: vi
                    .fn()
                    .mockResolvedValue({ queries: submissions }),
                getSourceQueryStatuses: vi.fn().mockResolvedValue({
                    statuses: [
                        readyStatuses.statuses[0],
                        {
                            ...readyStatuses.statuses[1],
                            status: QueryHistoryStatus.CANCELLED,
                            totalRowCount: null,
                            columns: null,
                        },
                    ],
                }),
            },
            asyncQueryService: {
                getAsyncQueryResults: vi.fn().mockResolvedValue({
                    status: QueryHistoryStatus.CANCELLED,
                }),
            },
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .runComposerQueries({
                queries: composerQueries,
                terminalNodeId: 'joined',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
            });

        expect(result).toMatchObject({
            status: 'failure',
            nodeStatuses: [
                { nodeId: 'orders', state: QueryHistoryStatus.READY },
                { nodeId: 'joined', state: QueryHistoryStatus.CANCELLED },
            ],
        });
    });

    it('returns a failure outcome with node statuses when the terminal query times out', async () => {
        vi.useFakeTimers();
        try {
            const service = makeService({
                querySourceService: {
                    executeSourceQueries: vi
                        .fn()
                        .mockResolvedValue({ queries: submissions }),
                    getSourceQueryStatuses: vi.fn().mockResolvedValue({
                        statuses: [
                            readyStatuses.statuses[0],
                            {
                                ...readyStatuses.statuses[1],
                                status: QueryHistoryStatus.EXECUTING,
                                totalRowCount: null,
                                columns: null,
                            },
                        ],
                    }),
                },
                asyncQueryService: {
                    getAsyncQueryResults: vi.fn().mockResolvedValue({
                        status: QueryHistoryStatus.EXECUTING,
                    }),
                },
            });

            const promise = service
                .createRuntime(makeRuntimeContext())
                .runComposerQueries({
                    queries: composerQueries,
                    terminalNodeId: 'joined',
                    otherUnreadNodeIds: [],
                    sampleNodeIds: [],
                });
            await vi.advanceTimersByTimeAsync(6 * 60 * 1000);

            await expect(promise).resolves.toMatchObject({
                status: 'failure',
                nodeStatuses: [
                    { nodeId: 'orders', state: QueryHistoryStatus.READY },
                    { nodeId: 'joined', state: QueryHistoryStatus.EXECUTING },
                ],
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it('reads a preview page and takes the row count from the stored total when the node limit exceeds the results page cap', async () => {
        const totalRows = 3000;
        const getAsyncQueryResults = vi.fn(
            async ({ page, pageSize }: { page: number; pageSize: number }) => {
                validatePagination({
                    page,
                    pageSize,
                    queryMaxLimit: 2500,
                    totalRowCount: totalRows,
                });
                return {
                    ...readyResults,
                    rows: Array.from({ length: pageSize }, (_, i) => ({
                        orders_total: { value: { raw: i } },
                    })),
                    totalResults: totalRows,
                };
            },
        );
        const service = makeService({
            maxQueryLimit: 5000,
            querySourceService: {
                executeSourceQueries: vi
                    .fn()
                    .mockResolvedValue({ queries: submissions }),
                getSourceQueryStatuses: vi
                    .fn()
                    .mockResolvedValue(readyStatuses),
            },
            asyncQueryService: { getAsyncQueryResults },
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .runComposerQueries({
                queries: composerQueries.map((query) =>
                    query.nodeId === 'joined'
                        ? { ...query, limit: totalRows }
                        : query,
                ),
                terminalNodeId: 'joined',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
            });

        if (result.status !== 'success') throw new Error('expected success');
        expect(result.terminal.rowCount).toBe(totalRows);
        expect(result.terminal.rows).toHaveLength(
            COMPOSER_QUERY_PREVIEW_ROW_LIMIT,
        );
    });

    it('reads every terminal row when asked, up to the node limit', async () => {
        const totalRows = 3000;
        const getAsyncQueryResults = vi.fn(
            async ({
                page,
                pageSize,
                maxPageSize = 2500,
            }: {
                page: number;
                pageSize: number;
                maxPageSize?: number;
            }) => {
                validatePagination({
                    page,
                    pageSize,
                    queryMaxLimit: maxPageSize,
                    totalRowCount: totalRows,
                });
                return {
                    ...readyResults,
                    rows: Array.from(
                        { length: Math.min(pageSize, totalRows) },
                        (_, i) => ({ orders_total: { value: { raw: i } } }),
                    ),
                    totalResults: totalRows,
                };
            },
        );
        const service = makeService({
            maxQueryLimit: 5000,
            querySourceService: {
                executeSourceQueries: vi
                    .fn()
                    .mockResolvedValue({ queries: submissions }),
                getSourceQueryStatuses: vi
                    .fn()
                    .mockResolvedValue(readyStatuses),
            },
            asyncQueryService: { getAsyncQueryResults },
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .runComposerQueriesUntilDeadline({
                queries: composerQueries.map((query) =>
                    query.nodeId === 'joined'
                        ? { ...query, limit: totalRows }
                        : query,
                ),
                terminalNodeId: 'joined',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
                deadlineMs: Date.now() + 60_000,
                readAllTerminalRows: true,
            });

        if (result.status !== 'success') throw new Error('expected success');
        expect(result.terminal.rows).toHaveLength(totalRows);
    });

    describe('node samples', () => {
        const ordersPage = async (pageSize: number) => ({
            status: QueryHistoryStatus.READY,
            rows: Array.from({ length: 8 }, (_, index) => ({
                orders_status: {
                    value: {
                        raw: `status-${index}`,
                        formatted: `status-${index}`,
                    },
                },
            })).slice(0, pageSize),
            totalResults: 8,
            columns: ordersColumns,
        });
        const runSampled = (
            readOrders: typeof ordersPage,
            sampleNodeIds: string[],
            otherUnreadNodeIds: string[] = [],
        ) =>
            makeService({
                querySourceService: {
                    executeSourceQueries: vi
                        .fn()
                        .mockResolvedValue({ queries: submissions }),
                    getSourceQueryStatuses: vi
                        .fn()
                        .mockResolvedValue(readyStatuses),
                },
                asyncQueryService: {
                    getAsyncQueryResults: vi
                        .fn()
                        .mockImplementation(
                            ({
                                queryUuid,
                                pageSize,
                            }: {
                                queryUuid: string;
                                pageSize: number;
                            }) =>
                                queryUuid === 'query-1'
                                    ? readOrders(pageSize)
                                    : Promise.resolve(readyResults),
                        ),
                },
            })
                .createRuntime(makeRuntimeContext())
                .runComposerQueries({
                    queries: composerQueries,
                    terminalNodeId: 'joined',
                    otherUnreadNodeIds,
                    sampleNodeIds,
                });
        const samplesOf = (result: {
            nodeStatuses: { nodeId: string; sample: unknown }[];
        }) =>
            Object.fromEntries(
                result.nodeStatuses.map(({ nodeId, sample }) => [
                    nodeId,
                    sample,
                ]),
            );

        it('reads at most five rows for each node asked to be sampled', async () => {
            const result = await runSampled(ordersPage, ['orders']);

            expect(result.status).toBe('success');
            expect(samplesOf(result)).toEqual({
                orders: [0, 1, 2, 3, 4].map((index) => ({
                    orders_status: `status-${index}`,
                })),
                joined: null,
            });
        });

        it('reads up to the preview row limit for another unread node', async () => {
            const result = await runSampled(ordersPage, ['orders'], ['orders']);

            expect(samplesOf(result)).toEqual({
                orders: Array.from({ length: 8 }, (_, index) => ({
                    orders_status: `status-${index}`,
                })),
                joined: null,
            });
        });

        it('keeps the rows of another unread node from the wait, without reading them again', async () => {
            let ordersReads = 0;
            const result = await runSampled(
                (pageSize) => {
                    ordersReads += 1;
                    return ordersReads === 1
                        ? ordersPage(pageSize)
                        : Promise.reject(new Error('Access denied'));
                },
                ['orders'],
                ['orders'],
            );

            expect(result.status).toBe('success');
            expect(samplesOf(result).orders).toHaveLength(8);
        });

        it('returns running while another unread node runs past the deadline', async () => {
            const getAsyncQueryResults = vi
                .fn()
                .mockImplementation(({ queryUuid }: { queryUuid: string }) =>
                    Promise.resolve(
                        queryUuid === 'query-1'
                            ? { status: QueryHistoryStatus.EXECUTING }
                            : readyResults,
                    ),
                );
            const result = await makeService({
                querySourceService: {
                    executeSourceQueries: vi
                        .fn()
                        .mockResolvedValue({ queries: submissions }),
                    getSourceQueryStatuses: vi
                        .fn()
                        .mockResolvedValue(readyStatuses),
                },
                asyncQueryService: { getAsyncQueryResults },
            })
                .createRuntime(makeRuntimeContext())
                .runComposerQueriesUntilDeadline({
                    queries: composerQueries,
                    terminalNodeId: 'joined',
                    otherUnreadNodeIds: ['orders'],
                    sampleNodeIds: [],
                    deadlineMs: Date.now() + 100,
                });

            expect(result.status).toBe('running');
        });

        it('reads no sample for a node not asked to be sampled', async () => {
            const result = await runSampled(ordersPage, []);

            expect(samplesOf(result)).toEqual({ orders: null, joined: null });
        });

        it('samples the ready nodes of a run still running at the deadline', async () => {
            const result = await makeService({
                querySourceService: {
                    executeSourceQueries: vi
                        .fn()
                        .mockResolvedValue({ queries: submissions }),
                    getSourceQueryStatuses: vi.fn().mockResolvedValue({
                        statuses: [
                            readyStatuses.statuses[0],
                            {
                                ...readyStatuses.statuses[1],
                                status: QueryHistoryStatus.EXECUTING,
                                totalRowCount: null,
                                columns: null,
                            },
                        ],
                    }),
                },
                asyncQueryService: {
                    getAsyncQueryResults: vi
                        .fn()
                        .mockImplementation(
                            ({
                                queryUuid,
                                pageSize,
                            }: {
                                queryUuid: string;
                                pageSize: number;
                            }) =>
                                queryUuid === 'query-1'
                                    ? ordersPage(pageSize)
                                    : Promise.resolve({
                                          status: QueryHistoryStatus.EXECUTING,
                                      }),
                        ),
                },
            })
                .createRuntime(makeRuntimeContext())
                .runComposerQueriesUntilDeadline({
                    queries: composerQueries,
                    terminalNodeId: 'joined',
                    otherUnreadNodeIds: [],
                    sampleNodeIds: ['orders', 'joined'],
                    deadlineMs: Date.now() - 1,
                });

            expect(result.status).toBe('running');
            expect(samplesOf(result)).toEqual({
                orders: [0, 1, 2, 3, 4].map((index) => ({
                    orders_status: `status-${index}`,
                })),
                joined: null,
            });
        });

        it('gives a null sample and still succeeds when a sample read fails', async () => {
            const result = await runSampled(
                () => Promise.reject(new Error('Access denied')),
                ['orders'],
            );

            expect(result.status).toBe('success');
            expect(samplesOf(result)).toEqual({ orders: null, joined: null });
        });
    });
});

describe('AiAgentToolsService runComposerQueries python failures', () => {
    it('hands the model the python traceback, bounded to its head and tail', async () => {
        const traceback = `run() raised:\nTraceback (most recent call last):\n${'  File "main.py", line 3, in run\n'.repeat(
            500,
        )}KeyError: 'amount'`;
        const service = makeService({
            querySourceService: {
                executeSourceQueries: vi.fn().mockResolvedValue({
                    queries: [
                        {
                            nodeId: 'forecast',
                            sourceType: QuerySourceType.PYTHON,
                            queryUuid: 'query-1',
                        },
                    ],
                }),
                getSourceQueryStatuses: vi.fn().mockResolvedValue({
                    statuses: [
                        {
                            queryUuid: 'query-1',
                            status: QueryHistoryStatus.ERROR,
                            error: traceback,
                        },
                    ],
                }),
            },
            asyncQueryService: {
                getAsyncQueryResults: vi.fn().mockResolvedValue({
                    status: QueryHistoryStatus.ERROR,
                    error: traceback,
                }),
            },
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .runComposerQueries({
                queries: [
                    {
                        sourceType: QuerySourceType.PYTHON,
                        nodeId: 'forecast',
                        code: 'def run(inputs, params):\n    return inputs["o"]',
                        references: {
                            o: '11111111-1111-4111-8111-111111111111',
                        },
                    },
                ],
                terminalNodeId: 'forecast',
                otherUnreadNodeIds: [],
                sampleNodeIds: [],
            });

        if (result.status !== 'failure') throw new Error('expected failure');
        const [{ nodeId, error }] = result.nodeStatuses;
        expect(nodeId).toBe('forecast');
        expect(error).toContain('run() raised:');
        expect(error).toContain("KeyError: 'amount'");
        expect(error!.length).toBeLessThan(4096 + 200);
    });
});

describe('AiAgentToolsService readContent data_app', () => {
    const dataReferences: PersistedDataAppDataReferences = {
        references: [
            {
                kind: 'query',
                explore: 'orders',
                dimensions: ['orders_region'],
                metrics: ['orders_revenue'],
                dimensionFilterFields: ['orders_date'],
                metricFilterFields: [],
                sortFields: ['orders_revenue'],
                parameterKeys: ['region'],
                localFields: [],
                customSql: {
                    tableCalculations: ['SUM(${orders.revenue}) / 2'],
                    customDimensions: [],
                    additionalMetrics: [],
                },
                unresolved: [],
                location,
            },
            {
                kind: 'query',
                explore: 'customers',
                dimensions: ['customers_segment'],
                metrics: ['customers_count'],
                dimensionFilterFields: [],
                metricFilterFields: [],
                sortFields: [],
                parameterKeys: [],
                localFields: [],
                unresolved: ['filters'],
                location,
            },
            {
                kind: 'savedChart',
                chartUuid: 'chart-1',
                filterFields: ['orders_date'],
                unresolved: [],
                location,
            },
            {
                kind: 'externalFetch',
                alias: 'crm',
                path: '/accounts',
                unresolved: [],
                location,
            },
        ],
        parseErrors: [],
        stats: {
            callSites: 4,
            fullyResolved: 3,
            partiallyResolved: 1,
            unresolved: 0,
        },
    };

    const makeReadSource = (
        overrides: Partial<DataAppReadSource> = {},
    ): DataAppReadSource => ({
        app: {
            uuid: 'app-uuid',
            slug: 'sales-forecast',
            name: 'Sales forecast',
            description: 'Forecast revenue by region',
            template: 'dashboard',
            spaceUuid: 'sales-space-uuid',
        },
        spaceSlug: 'sales',
        externalConnections: [{ alias: 'crm', connectionSlug: 'hubspot' }],
        vizSchema: null,
        version: 3,
        versionCount: 4,
        newerVersion: { version: 4, status: 'building' },
        createdBy: { userUuid, firstName: 'Ada', lastName: 'Lovelace' },
        resources: {
            images: [{ imageId: 'image-1' }],
            files: [
                {
                    fileId: 'file-1',
                    filename: 'brief.pdf',
                    mimeType: 'application/pdf',
                },
            ],
            charts: [
                {
                    chartUuid: 'chart-1',
                    chartName: 'Revenue by month',
                    chartKind: 'line',
                    linkLive: true,
                },
                {
                    chartUuid: 'deleted-chart',
                    chartName: 'Deleted chart',
                    chartKind: null,
                },
            ],
            externalConnections: [
                {
                    externalConnectionUuid: 'connection-1',
                    name: 'HubSpot',
                    alias: 'crm',
                },
            ],
            dashboardName: 'Sales overview',
            dashboardUuid: 'dashboard-1',
            clarifications: [
                { question: 'Which region first?', answer: 'EMEA' },
            ],
        },
        dataReferences,
        ...overrides,
    });

    const makeReadService = ({
        source = makeReadSource(),
        spaceModel,
    }: {
        source?: DataAppReadSource;
        spaceModel?: Record<string, unknown>;
    } = {}) => {
        const appGenerateService = {
            readDataApp: vi.fn().mockResolvedValue(source),
        };
        const savedChartModel = {
            getSlugsByUuids: vi
                .fn()
                .mockResolvedValue({ 'chart-1': 'revenue-by-month' }),
        };
        const dashboardModel = {
            getSlugsForUuids: vi
                .fn()
                .mockResolvedValue({ 'dashboard-1': 'sales-overview' }),
        };
        const service = makeService({
            appGenerateService,
            savedChartModel,
            dashboardModel,
            spaceModel,
        });
        return { service, appGenerateService, savedChartModel };
    };

    it('reads the latest ready version as a code-free manifest-shaped view', async () => {
        const { service, appGenerateService, savedChartModel } =
            makeReadService();

        const result = await service
            .createRuntime(makeRuntimeContext())
            .readContent({ slug: 'sales-forecast', type: 'data_app' });

        expect(appGenerateService.readDataApp).toHaveBeenCalledWith(
            user,
            projectUuid,
            'sales-forecast',
        );
        expect(result).toEqual({
            type: 'data_app',
            href: '/projects/project-uuid/apps/app-uuid/view',
            content: {
                slug: 'sales-forecast',
                name: 'Sales forecast',
                description: 'Forecast revenue by region',
                template: 'dashboard',
                version: 3,
                spaceSlug: 'sales',
                externalConnections: [
                    { alias: 'crm', connectionSlug: 'hubspot' },
                ],
                vizSchema: null,
                createdBy: {
                    userUuid,
                    firstName: 'Ada',
                    lastName: 'Lovelace',
                },
                versionCount: 4,
                newerVersion: { version: 4, status: 'building' },
                context: {
                    charts: [
                        {
                            slug: 'revenue-by-month',
                            name: 'Revenue by month',
                            kind: 'line',
                            linkLive: true,
                        },
                    ],
                    dashboard: {
                        slug: 'sales-overview',
                        name: 'Sales overview',
                    },
                    files: ['brief.pdf'],
                    imageCount: 1,
                    externalConnectionAliases: ['crm'],
                },
                dataReferences: {
                    explores: [
                        {
                            name: 'orders',
                            dimensions: ['orders_region'],
                            metrics: ['orders_revenue'],
                            filterFields: ['orders_date'],
                            sortFields: ['orders_revenue'],
                            parameterKeys: ['region'],
                            localFields: [],
                            customSqlFieldCount: 1,
                        },
                        {
                            name: 'customers',
                            dimensions: ['customers_segment'],
                            metrics: ['customers_count'],
                            filterFields: [],
                            sortFields: [],
                            parameterKeys: [],
                            localFields: [],
                            customSqlFieldCount: 0,
                        },
                    ],
                    linkedCharts: [
                        {
                            slug: 'revenue-by-month',
                            filterFields: ['orders_date'],
                        },
                    ],
                    externalConnections: [
                        { alias: 'crm', paths: ['/accounts'] },
                    ],
                    stats: dataReferences.stats,
                    unresolved: ['filters'],
                },
            },
        });
        // One batched lookup covers context charts and linked chart references.
        expect(savedChartModel.getSlugsByUuids).toHaveBeenCalledTimes(1);
        expect(savedChartModel.getSlugsByUuids).toHaveBeenCalledWith([
            'chart-1',
            'deleted-chart',
        ]);
        const serialized = JSON.stringify(result.content);
        expect(serialized).not.toContain('Which region first?');
        expect(serialized).not.toContain('SUM(');
        expect(serialized).not.toContain('src/App.tsx');
    });

    it('includes the viz schema of a project chart type', async () => {
        const vizSchema: DataAppVizSchema = {
            fields: [],
            configOptions: [],
            colorPalette: null,
        };
        const { service } = makeReadService({
            source: makeReadSource({
                app: {
                    uuid: 'viz-uuid',
                    slug: 'funnel-viz',
                    name: 'Funnel',
                    description: '',
                    template: 'data_app_viz',
                    spaceUuid: null,
                },
                spaceSlug: null,
                vizSchema,
                resources: null,
                dataReferences: null,
            }),
        });

        const result = await service
            .createRuntime(makeRuntimeContext())
            .readContent({ slug: 'funnel-viz', type: 'data_app' });

        expect(result.type).toBe('data_app');
        if (result.type !== 'data_app') return;
        expect(result.content.vizSchema).toEqual(vizSchema);
        expect(result.content.spaceSlug).toBeNull();
        expect(result.content.dataReferences).toBeNull();
        expect(result.content.context).toEqual({
            charts: [],
            dashboard: null,
            files: [],
            imageCount: 0,
            externalConnectionAliases: [],
        });
    });

    it('hides personal apps from space-scoped agents', async () => {
        const personal = makeReadSource({
            app: { ...makeReadSource().app, spaceUuid: null },
            spaceSlug: null,
        });
        const { service } = makeReadService({ source: personal });

        await expect(
            service
                .createRuntime(
                    makeRuntimeContext({ spaceAccess: ['sales-space-uuid'] }),
                )
                .readContent({ slug: 'sales-forecast', type: 'data_app' }),
        ).rejects.toThrow(NotFoundError);

        const unrestricted = await service
            .createRuntime(makeRuntimeContext())
            .readContent({ slug: 'sales-forecast', type: 'data_app' });
        expect(unrestricted.type).toBe('data_app');
    });

    it('does not read apps in spaces outside the scoped agent spaces', async () => {
        const { service } = makeReadService();

        await expect(
            service
                .createRuntime(
                    makeRuntimeContext({ spaceAccess: ['other-space-uuid'] }),
                )
                .readContent({ slug: 'sales-forecast', type: 'data_app' }),
        ).rejects.toThrow(NotFoundError);

        const inScope = await service
            .createRuntime(
                makeRuntimeContext({ spaceAccess: ['sales-space-uuid'] }),
            )
            .readContent({ slug: 'sales-forecast', type: 'data_app' });
        expect(inScope.type).toBe('data_app');
    });
});

const query = (
    overrides: Partial<Extract<ExtractedDataReference, { kind: 'query' }>>,
): ExtractedDataReference => ({
    kind: 'query',
    explore: 'orders',
    dimensions: [],
    metrics: [],
    dimensionFilterFields: [],
    metricFilterFields: [],
    sortFields: [],
    parameterKeys: [],
    localFields: [],
    unresolved: [],
    location,
    ...overrides,
});

const persisted = (
    references: ExtractedDataReference[],
    stats = {
        callSites: references.length,
        fullyResolved: references.length,
        partiallyResolved: 0,
        unresolved: 0,
    },
): PersistedDataAppDataReferences => ({
    references,
    parseErrors: [],
    stats,
});

describe('AiAgentToolsService.aggregateDataAppDataReferences', () => {
    it('unions fields across call sites of the same explore', () => {
        const result = AiAgentToolsService.aggregateDataAppDataReferences(
            persisted([
                query({
                    dimensions: ['orders_status'],
                    metrics: ['orders_total'],
                    dimensionFilterFields: ['orders_date'],
                    sortFields: ['orders_total'],
                }),
                query({
                    dimensions: ['orders_status', 'orders_region'],
                    metrics: ['orders_count'],
                    metricFilterFields: ['orders_total'],
                    parameterKeys: ['region'],
                    localFields: ['margin'],
                }),
                query({ explore: 'customers', dimensions: ['customers_id'] }),
            ]),
            {},
        );

        expect(result.explores).toEqual([
            {
                name: 'orders',
                dimensions: ['orders_status', 'orders_region'],
                metrics: ['orders_total', 'orders_count'],
                filterFields: ['orders_date', 'orders_total'],
                sortFields: ['orders_total'],
                parameterKeys: ['region'],
                localFields: ['margin'],
                customSqlFieldCount: 0,
            },
            {
                name: 'customers',
                dimensions: ['customers_id'],
                metrics: [],
                filterFields: [],
                sortFields: [],
                parameterKeys: [],
                localFields: [],
                customSqlFieldCount: 0,
            },
        ]);
    });

    it('folds global filters into the matching explore filter fields', () => {
        const result = AiAgentToolsService.aggregateDataAppDataReferences(
            persisted([
                query({ dimensions: ['orders_status'] }),
                {
                    kind: 'globalFilter',
                    explore: 'orders',
                    field: null,
                    fields: ['orders_region', 'orders_status'],
                    unresolved: [],
                    location,
                },
                {
                    kind: 'globalFilter',
                    explore: 'orders',
                    field: 'orders_status',
                    unresolved: [],
                    location,
                },
            ]),
            {},
        );

        expect(result.explores).toHaveLength(1);
        expect(result.explores[0].filterFields).toEqual([
            'orders_region',
            'orders_status',
        ]);
    });

    it('reduces custom SQL to a count and drops locations', () => {
        const result = AiAgentToolsService.aggregateDataAppDataReferences(
            persisted([
                query({
                    customSql: {
                        tableCalculations: ['SUM(x)'],
                        customDimensions: [{ sql: 'a', table: 'orders' }],
                        additionalMetrics: [
                            { sql: 'b', table: 'orders' },
                            { sql: 'c', table: 'orders' },
                        ],
                    },
                }),
            ]),
            {},
        );

        expect(result.explores[0].customSqlFieldCount).toBe(4);
        expect(JSON.stringify(result)).not.toContain('SUM(x)');
        expect(JSON.stringify(result)).not.toContain('src/App.tsx');
    });

    it('resolves linked charts by slug and drops charts that no longer exist', () => {
        const result = AiAgentToolsService.aggregateDataAppDataReferences(
            persisted([
                {
                    kind: 'savedChart',
                    chartUuid: 'chart-1',
                    filterFields: ['orders_date'],
                    unresolved: [],
                    location,
                },
                {
                    kind: 'savedChart',
                    chartUuid: 'chart-1',
                    filterFields: ['orders_region'],
                    unresolved: [],
                    location,
                },
                {
                    kind: 'savedChart',
                    chartUuid: 'deleted-chart',
                    filterFields: [],
                    unresolved: [],
                    location,
                },
            ]),
            { 'chart-1': 'revenue-by-month' },
        );

        expect(result.linkedCharts).toEqual([
            {
                slug: 'revenue-by-month',
                filterFields: ['orders_date', 'orders_region'],
            },
        ]);
    });

    it('groups external fetch paths by alias', () => {
        const result = AiAgentToolsService.aggregateDataAppDataReferences(
            persisted([
                {
                    kind: 'externalFetch',
                    alias: 'crm',
                    path: '/accounts',
                    unresolved: [],
                    location,
                },
                {
                    kind: 'externalFetch',
                    alias: 'crm',
                    path: null,
                    unresolved: [],
                    location,
                },
                {
                    kind: 'externalFetch',
                    alias: 'crm',
                    path: '/deals',
                    unresolved: [],
                    location,
                },
            ]),
            {},
        );

        expect(result.externalConnections).toEqual([
            { alias: 'crm', paths: ['/accounts', '/deals'] },
        ]);
    });

    it('keeps stats and the union of unresolved part names', () => {
        const stats = {
            callSites: 3,
            fullyResolved: 1,
            partiallyResolved: 1,
            unresolved: 1,
        };
        const result = AiAgentToolsService.aggregateDataAppDataReferences(
            persisted(
                [
                    query({ dimensions: ['orders_status'] }),
                    query({ unresolved: ['filters', 'sorts'] }),
                    query({
                        explore: null,
                        unresolved: ['explore', 'filters'],
                    }),
                ],
                stats,
            ),
            {},
        );

        expect(result.stats).toEqual(stats);
        expect(result.unresolved).toEqual(['explore', 'filters', 'sorts']);
        expect(result.explores.map((explore) => explore.name)).toEqual([
            'orders',
        ]);
    });
});

// Positional `options` arg of AppGenerateService.generateApp / iterateApp.
const GENERATE_APP_OPTIONS_ARG = 11;
const ITERATE_APP_OPTIONS_ARG = 8;
const generateAppOptions = (appGenerateService: {
    generateApp: ReturnType<typeof vi.fn>;
}) => appGenerateService.generateApp.mock.calls[0][GENERATE_APP_OPTIONS_ARG];
const iterateAppOptions = (appGenerateService: {
    iterateApp: ReturnType<typeof vi.fn>;
}) => appGenerateService.iterateApp.mock.calls[0][ITERATE_APP_OPTIONS_ARG];

type DesignModelTheme = { designUuid: string; slug: string; name: string };
// Mirrors the real model: slug lookup on the hit path, the full list only on a miss.
const makeDesignModelWithThemes = (themes: DesignModelTheme[]) => ({
    findByIdOrSlug: vi
        .fn()
        .mockImplementation(async (_org: string, slug: string) =>
            themes.find((theme) => theme.slug === slug),
        ),
    listByOrganization: vi.fn().mockResolvedValue(themes),
});

const amplitudeConnection = {
    externalConnectionUuid: 'conn-amplitude',
    name: 'Amplitude',
    slug: 'amplitude-1',
};

const makeConnectionLookups = (
    existingLinks: { externalConnectionUuid: string; alias: string }[] = [],
) => ({
    lookupExternalConnectionSlugs: vi.fn(async (_user, _project, slugs) =>
        (slugs as string[]).map((slug) =>
            slug === amplitudeConnection.slug
                ? { slug, status: 'found', connection: amplitudeConnection }
                : { slug, status: 'not_found' },
        ),
    ),
    listLinkableExternalConnections: vi
        .fn()
        .mockResolvedValue([amplitudeConnection]),
    listAppExternalConnectionLinks: vi.fn().mockResolvedValue(existingLinks),
});

describe('AiAgentToolsService generateDataApp', () => {
    const makeAppGenerateService = ({
        enabled = true,
        canCreate = true,
        chartStudioAvailable = true,
    }: {
        enabled?: boolean;
        canCreate?: boolean;
        chartStudioAvailable?: boolean;
    } = {}) => ({
        dataAppsEnabledFor: vi.fn().mockResolvedValue(enabled),
        isChartStudioAvailable: vi.fn().mockReturnValue(chartStudioAvailable),
        canCreateDataApp: vi.fn().mockResolvedValue(canCreate),
        generateApp: vi.fn().mockResolvedValue({
            appUuid: 'app-uuid',
            slug: 'revenue-overview',
            version: 1,
        }),
        ...makeConnectionLookups(),
    });

    const dashboardService = {
        getByIdOrSlug: vi.fn().mockResolvedValue({
            uuid: 'dashboard-uuid',
            spaceUuid: 'sales-space-uuid',
        }),
    };
    const savedChartService = {
        get: vi.fn().mockResolvedValue({
            uuid: 'chart-uuid',
            spaceUuid: 'sales-space-uuid',
        }),
    };

    // A prompt inside an Ask AI thread, as the agent runtime provides it.
    const askAiContext = () =>
        makeRuntimeContext({
            promptUuid: 'prompt-uuid',
            threadUuid: 'thread-uuid',
        });

    const runGenerate = (
        service: AiAgentToolsService,
        context: AiAgentToolsRuntimeContext & { source: 'ai_agent' },
        args: Partial<
            Parameters<
                ReturnType<typeof service.createRuntime>['generateDataApp']
            >[0]
        > = {},
    ) =>
        service.createRuntime(context).generateDataApp({
            name: 'Revenue Overview',
            prompt: 'Build a revenue app',
            template: null,
            dashboardSlug: null,
            chartSlugs: null,
            themeSlug: null,
            externalConnectionSlugs: null,
            toolCallId: 'tool-call-1',
            ...args,
        });

    describe('gating', () => {
        it.each([
            [true, true, true],
            [false, true, false],
            [true, false, false],
        ])(
            'enabled=%s canCreate=%s → %s',
            async (enabled, canCreate, expected) => {
                const service = makeService({
                    appGenerateService: makeAppGenerateService({
                        enabled,
                        canCreate,
                    }),
                });
                expect(
                    await service.canGenerateDataApp({ user, projectUuid }),
                ).toBe(expected);
            },
        );

        it.each([
            [true, true, true],
            [false, true, false],
            [true, false, false],
        ])(
            'chart type authoring follows Chart Studio=%s canCreate=%s, not the data apps flag → %s',
            async (chartStudioAvailable, canCreate, expected) => {
                const appGenerateService = makeAppGenerateService({
                    enabled: false,
                    canCreate,
                    chartStudioAvailable,
                });
                const service = makeService({ appGenerateService });
                expect(
                    await service.canAuthorCustomChartTypes({
                        user,
                        projectUuid,
                    }),
                ).toBe(expected);
                expect(
                    appGenerateService.dataAppsEnabledFor,
                ).not.toHaveBeenCalled();
            },
        );
    });

    it('starts a personal ai_agent build linked to the tool call', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({ appGenerateService });

        const result = await runGenerate(service, askAiContext(), {
            template: 'slideshow',
        });

        expect(result).toEqual({
            appUuid: 'app-uuid',
            slug: 'revenue-overview',
            version: 1,
            warnings: [],
        });
        const [calledUser, calledProject, prompt, , , , , template] =
            appGenerateService.generateApp.mock.calls[0];
        const opts = generateAppOptions(appGenerateService);
        expect(calledUser).toBe(user);
        expect(calledProject).toBe(projectUuid);
        expect(prompt).toBe('Build a revenue app');
        expect(template).toBe('slideshow');
        expect(opts).toEqual({
            name: 'Revenue Overview',
            creationExperience: 'ai_agent',
            aiAgentToolCall: {
                promptUuid: 'prompt-uuid',
                toolCallId: 'tool-call-1',
            },
            thread: { origin: 'ai_thread', aiThreadUuid: 'thread-uuid' },
        });
    });

    it('resolves dashboard and chart slugs to references', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            dashboardService,
            savedChartService,
        });

        await runGenerate(service, askAiContext(), {
            dashboardSlug: 'sales-overview',
            chartSlugs: ['revenue'],
        });

        expect(dashboardService.getByIdOrSlug).toHaveBeenCalledWith(
            user,
            'sales-overview',
            { projectUuid },
        );
        expect(savedChartService.get).toHaveBeenCalledWith('revenue', account, {
            projectUuid,
        });
        const [, , , , , charts, dashboard] =
            appGenerateService.generateApp.mock.calls[0];
        expect(charts).toEqual([
            { uuid: 'chart-uuid', includeSampleData: true, linkLive: true },
        ]);
        expect(dashboard).toEqual({
            uuid: 'dashboard-uuid',
            includeSampleData: true,
        });
    });

    it('does not build on charts outside the scoped agent spaces', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({ appGenerateService, savedChartService });

        await expect(
            runGenerate(
                service,
                makeRuntimeContext({
                    promptUuid: 'prompt-uuid',
                    threadUuid: 'thread-uuid',
                    spaceAccess: ['other-space-uuid'],
                }),
                { chartSlugs: ['revenue'] },
            ),
        ).rejects.toThrow(NotFoundError);
        expect(appGenerateService.generateApp).not.toHaveBeenCalled();
    });

    it('requires a prompt to link the build to', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({ appGenerateService });

        await expect(
            runGenerate(service, makeRuntimeContext()),
        ).rejects.toThrow('generateDataApp requires a prompt');
        expect(appGenerateService.generateApp).not.toHaveBeenCalled();
    });

    it('refuses a build from an agent that uses its own AI provider credential', async () => {
        const appGenerateService = makeAppGenerateService();
        const getAgent = vi
            .fn()
            .mockResolvedValue({ providerCredentialUuid: 'cred-uuid' });
        const service = makeService({
            appGenerateService,
            aiAgentModel: { getAgent },
        });

        await expect(
            runGenerate(service, {
                ...askAiContext(),
                agentUuid: 'agent-uuid',
            }),
        ).rejects.toThrow(
            'not yet supported for an agent that uses its own AI provider credential',
        );
        expect(getAgent).toHaveBeenCalledWith({
            organizationUuid,
            agentUuid: 'agent-uuid',
        });
        expect(appGenerateService.generateApp).not.toHaveBeenCalled();
    });

    it('requires the Ask AI thread to record on the new app', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({ appGenerateService });

        await expect(
            runGenerate(
                service,
                makeRuntimeContext({ promptUuid: 'prompt-uuid' }),
            ),
        ).rejects.toThrow('generateDataApp requires a thread');
        expect(appGenerateService.generateApp).not.toHaveBeenCalled();
    });

    it('starts an mcp build with no prompt, thread, or tool-call reference', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({ appGenerateService });

        const result = await service
            .createRuntime(makeRuntimeContext({ source: 'mcp' }))
            .generateDataApp({
                name: 'Revenue Overview',
                prompt: 'Build a revenue app',
                template: null,
                dashboardSlug: null,
                chartSlugs: null,
                themeSlug: null,
                externalConnectionSlugs: null,
                toolCallId: null,
            });

        expect(result).toEqual({
            appUuid: 'app-uuid',
            slug: 'revenue-overview',
            version: 1,
            warnings: [],
        });
        expect(generateAppOptions(appGenerateService)).toEqual({
            name: 'Revenue Overview',
            creationExperience: 'mcp',
        });
    });

    describe('externalConnectionSlugs', () => {
        const runMcpGenerate = (
            service: AiAgentToolsService,
            prompt: string,
            externalConnectionSlugs: string[] | null,
        ) =>
            service
                .createRuntime(makeRuntimeContext({ source: 'mcp' }))
                .generateDataApp({
                    name: 'Product Usage',
                    prompt,
                    template: null,
                    dashboardSlug: null,
                    chartSlugs: null,
                    themeSlug: null,
                    externalConnectionSlugs,
                    toolCallId: null,
                });

        it('links the connections before the build', async () => {
            const appGenerateService = makeAppGenerateService();
            const service = makeService({ appGenerateService });

            const result = await runMcpGenerate(
                service,
                'Show Amplitude events',
                ['amplitude-1'],
            );

            expect(
                generateAppOptions(appGenerateService).externalConnections,
            ).toEqual([
                {
                    externalConnectionUuid: 'conn-amplitude',
                    alias: 'amplitude',
                },
            ]);
            expect(result.warnings).toEqual([]);
        });

        it('warns when the brief names a connection it does not link', async () => {
            const service = makeService({
                appGenerateService: makeAppGenerateService(),
            });

            const result = await runMcpGenerate(
                service,
                'Use the amplitude-1 connection',
                null,
            );

            expect(result.warnings).toEqual([
                expect.stringContaining(
                    'externalConnectionSlugs: ["amplitude-1"]',
                ),
            ]);
        });

        it('rejects an unknown slug and starts no build', async () => {
            const appGenerateService = makeAppGenerateService();
            const service = makeService({ appGenerateService });

            await expect(
                runMcpGenerate(service, 'Show events', ['mixpanel']),
            ).rejects.toThrow(/"mixpanel" was not found/);
            expect(appGenerateService.generateApp).not.toHaveBeenCalled();
        });
    });

    it.each([
        ['pdf', 'pdf'],
        [null, undefined],
    ] as const)(
        'starts the build with template %s → %s',
        async (template, expected) => {
            const appGenerateService = makeAppGenerateService();
            const service = makeService({ appGenerateService });

            await runGenerate(service, askAiContext(), { template });

            const [, , , , , , , builderTemplate] =
                appGenerateService.generateApp.mock.calls[0];
            expect(builderTemplate).toBe(expected);
        },
    );

    it('names an unknown dashboard slug and starts no build', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            dashboardService: {
                getByIdOrSlug: vi
                    .fn()
                    .mockRejectedValue(
                        new NotFoundError('Dashboard not found'),
                    ),
            },
        });

        await expect(
            runGenerate(service, askAiContext(), {
                dashboardSlug: 'no-such-dashboard',
            }),
        ).rejects.toThrow('Dashboard "no-such-dashboard" was not found');
        expect(appGenerateService.generateApp).not.toHaveBeenCalled();
    });

    it('names the unknown chart slug among known ones and starts no build', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            savedChartService: {
                get: vi.fn().mockImplementation(async (slug: string) => {
                    if (slug === 'revenue') {
                        return {
                            uuid: 'chart-uuid',
                            spaceUuid: 'sales-space-uuid',
                        };
                    }
                    throw new NotFoundError('Saved chart not found');
                }),
            },
        });

        await expect(
            runGenerate(service, askAiContext(), {
                chartSlugs: ['revenue', 'no-such-chart'],
            }),
        ).rejects.toThrow('Chart "no-such-chart" was not found');
        expect(appGenerateService.generateApp).not.toHaveBeenCalled();
    });

    describe('themeSlug', () => {
        const makeDesignModel = () =>
            makeDesignModelWithThemes([
                { designUuid: 'brand-uuid', slug: 'brand', name: 'Brand' },
                { designUuid: 'dark-uuid', slug: 'dark', name: 'Dark' },
            ]);

        it('resolves the slug within the organization to the theme uuid', async () => {
            const appGenerateService = makeAppGenerateService();
            const organizationDesignModel = makeDesignModel();
            const service = makeService({
                appGenerateService,
                organizationDesignModel,
            });

            await runGenerate(service, askAiContext(), { themeSlug: 'dark' });

            expect(organizationDesignModel.findByIdOrSlug).toHaveBeenCalledWith(
                organizationUuid,
                'dark',
            );
            expect(
                organizationDesignModel.listByOrganization,
            ).not.toHaveBeenCalled();
            const opts = generateAppOptions(appGenerateService);
            expect(opts).toEqual({
                name: 'Revenue Overview',
                creationExperience: 'ai_agent',
                aiAgentToolCall: {
                    promptUuid: 'prompt-uuid',
                    toolCallId: 'tool-call-1',
                },
                thread: { origin: 'ai_thread', aiThreadUuid: 'thread-uuid' },
                designUuidInput: 'dark-uuid',
            });
        });

        it('names the valid slugs for an unknown slug and starts no build', async () => {
            const appGenerateService = makeAppGenerateService();
            const organizationDesignModel = makeDesignModel();
            const service = makeService({
                appGenerateService,
                organizationDesignModel,
            });

            await expect(
                runGenerate(
                    service,
                    makeRuntimeContext({
                        promptUuid: 'prompt-uuid',
                        threadUuid: 'thread-uuid',
                    }),
                    { themeSlug: 'no-such-theme' },
                ),
            ).rejects.toThrow(
                'Theme "no-such-theme" was not found. Valid theme slugs: brand, dark',
            );
            expect(
                organizationDesignModel.listByOrganization,
            ).toHaveBeenCalledWith(organizationUuid);
            expect(appGenerateService.generateApp).not.toHaveBeenCalled();
        });

        it('passes no theme input when the slug is absent', async () => {
            const appGenerateService = makeAppGenerateService();
            const organizationDesignModel = makeDesignModel();
            const service = makeService({
                appGenerateService,
                organizationDesignModel,
            });

            await runGenerate(service, askAiContext());

            expect(
                organizationDesignModel.findByIdOrSlug,
            ).not.toHaveBeenCalled();
            expect(
                organizationDesignModel.listByOrganization,
            ).not.toHaveBeenCalled();
            const opts = generateAppOptions(appGenerateService);
            expect(opts).not.toHaveProperty('designUuidInput');
        });
    });
});

describe('AiAgentToolsService createCustomChartType', () => {
    const makeAppGenerateService = (
        generateApp = vi.fn().mockResolvedValue({
            appUuid: 'app-uuid',
            slug: 'sankey-flow',
            version: 1,
        }),
    ) => ({ generateApp });

    const runCreate = (
        service: AiAgentToolsService,
        themeSlug: string | null = null,
        vizContext: AppVizBuildContext | null = null,
    ) =>
        service
            .createRuntime(makeRuntimeContext({ source: 'mcp' }))
            .createCustomChartType({
                name: 'Sankey Flow',
                prompt: 'Draw a sankey',
                themeSlug,
                vizContext,
            });

    it('starts a chart type build the way Chart Studio does', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({ appGenerateService });

        const result = await runCreate(service);

        expect(result).toEqual({
            appUuid: 'app-uuid',
            slug: 'sankey-flow',
            version: 1,
        });
        expect(appGenerateService.generateApp).toHaveBeenCalledWith(
            user,
            projectUuid,
            'Draw a sankey',
            [],
            undefined,
            undefined,
            undefined,
            DATA_APP_VIZ_TEMPLATE,
            undefined,
            undefined,
            undefined,
            { name: 'Sankey Flow', creationExperience: 'mcp' },
        );
    });

    it('resolves the theme slug to the theme uuid', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            organizationDesignModel: makeDesignModelWithThemes([
                { designUuid: 'brand-uuid', slug: 'brand', name: 'Brand' },
            ]),
        });

        await runCreate(service, 'brand');

        expect(generateAppOptions(appGenerateService)).toEqual({
            name: 'Sankey Flow',
            creationExperience: 'mcp',
            designUuidInput: 'brand-uuid',
        });
    });

    it('forwards the sample rows to the build', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({ appGenerateService });
        const vizContext = { sampleRows: [{ orders_status: 'shipped' }] };

        await runCreate(service, null, vizContext);

        expect(generateAppOptions(appGenerateService)).toEqual({
            name: 'Sankey Flow',
            creationExperience: 'mcp',
            vizContext,
        });
    });

    it('names the valid slugs for an unknown theme and starts no build', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            organizationDesignModel: makeDesignModelWithThemes([
                { designUuid: 'brand-uuid', slug: 'brand', name: 'Brand' },
            ]),
        });

        await expect(runCreate(service, 'neon')).rejects.toThrow(
            'Theme "neon" was not found. Valid theme slugs: brand',
        );
        expect(appGenerateService.generateApp).not.toHaveBeenCalled();
    });

    it('records a forbidden build as an app create refusal', async () => {
        const error = new ForbiddenError('secret details');
        const service = makeService({
            appGenerateService: makeAppGenerateService(
                vi.fn().mockRejectedValue(error),
            ),
        });

        await expect(
            withAgentActionScope(user, AgentActorSurface.MCP, true, () =>
                runCreate(service),
            ),
        ).rejects.toBe(error);
        expect(service['agentActionLogModel'].insert).toHaveBeenCalledWith(
            expect.objectContaining({
                object_type: 'app',
                action: 'create',
                outcome: 'denied',
                policy_layer: 'casl',
                reason_code: 'content_write_forbidden',
            }),
        );
    });
});

describe('AiAgentToolsService iterateDataApp', () => {
    const makeAppGenerateService = () => ({
        assertCanIterateApp: vi.fn().mockResolvedValue(undefined),
        iterateApp: vi
            .fn()
            .mockResolvedValue({ appUuid: 'app-uuid', version: 2 }),
        ...makeConnectionLookups(),
    });

    const makeAppModel = ({
        spaceUuid = null,
    }: { spaceUuid?: string | null } = {}) => ({
        findAppBySlug: vi.fn().mockResolvedValue({
            app_id: 'app-uuid',
            slug: 'revenue-app',
            space_uuid: spaceUuid,
        }),
    });

    const savedChartService = {
        get: vi.fn().mockResolvedValue({
            uuid: 'chart-uuid',
            spaceUuid: 'sales-space-uuid',
        }),
    };

    const runIterate = (
        service: AiAgentToolsService,
        context: AiAgentToolsRuntimeContext & { source: 'ai_agent' },
        args: Partial<
            Parameters<
                ReturnType<typeof service.createRuntime>['iterateDataApp']
            >[0]
        > = {},
    ) =>
        service.createRuntime(context).iterateDataApp({
            appSlug: 'revenue-app',
            prompt: 'Add an order status filter',
            dashboardSlug: null,
            chartSlugs: null,
            themeSlug: null,
            externalConnectionSlugs: null,
            toolCallId: 'tool-call-1',
            ...args,
        });

    it('keeps existing connection links and adds only new ones', async () => {
        const appGenerateService = {
            ...makeAppGenerateService(),
            ...makeConnectionLookups([
                { externalConnectionUuid: 'conn-other', alias: 'amplitude' },
            ]),
        };
        const service = makeService({
            appGenerateService,
            appModel: makeAppModel(),
        });

        const result = await runIterate(
            service,
            makeRuntimeContext({ promptUuid: 'prompt-uuid' }),
            {
                prompt: 'Add Amplitude events',
                externalConnectionSlugs: ['amplitude-1'],
            },
        );

        const opts = appGenerateService.iterateApp.mock.calls[0][8];
        expect(opts.externalConnections).toEqual([
            { externalConnectionUuid: 'conn-amplitude', alias: 'amplitude_2' },
        ]);
        expect(result.warnings).toEqual([]);
    });

    it('starts an ai_agent build on the resolved app linked to the tool call', async () => {
        const appGenerateService = makeAppGenerateService();
        const appModel = makeAppModel();
        const service = makeService({ appGenerateService, appModel });

        const result = await runIterate(
            service,
            makeRuntimeContext({ promptUuid: 'prompt-uuid' }),
        );

        expect(result).toEqual({
            appUuid: 'app-uuid',
            version: 2,
            warnings: [],
        });
        expect(appModel.findAppBySlug).toHaveBeenCalledWith(
            projectUuid,
            'revenue-app',
        );
        const [
            calledUser,
            calledProject,
            appUuid,
            prompt,
            fileIds,
            ,
            ,
            ,
            opts,
        ] = appGenerateService.iterateApp.mock.calls[0];
        expect(calledUser).toBe(user);
        expect(calledProject).toBe(projectUuid);
        expect(appUuid).toBe('app-uuid');
        expect(prompt).toBe('Add an order status filter');
        expect(fileIds).toEqual([]);
        expect(opts).toEqual({
            creationExperience: 'ai_agent',
            aiAgentToolCall: {
                promptUuid: 'prompt-uuid',
                toolCallId: 'tool-call-1',
            },
        });
    });

    it('reads an unknown slug as not found and starts no build', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: { findAppBySlug: vi.fn().mockResolvedValue(undefined) },
        });

        await expect(
            runIterate(
                service,
                makeRuntimeContext({ promptUuid: 'prompt-uuid' }),
                { appSlug: 'no-such-app' },
            ),
        ).rejects.toThrow('Data app "no-such-app" was not found');
        expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
    });

    it('hides a personal app from a space-scoped agent', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: makeAppModel({ spaceUuid: null }),
        });

        await expect(
            runIterate(
                service,
                makeRuntimeContext({
                    promptUuid: 'prompt-uuid',
                    spaceAccess: ['sales-space-uuid'],
                }),
            ),
        ).rejects.toThrow('Data app "revenue-app" was not found');
        expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
    });

    it('hides an app outside the scoped agent spaces', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: makeAppModel({ spaceUuid: 'finance-space-uuid' }),
        });

        await expect(
            runIterate(
                service,
                makeRuntimeContext({
                    promptUuid: 'prompt-uuid',
                    spaceAccess: ['sales-space-uuid'],
                }),
            ),
        ).rejects.toThrow('Data app "revenue-app" was not found');
        expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
    });

    it('iterates on an app inside the scoped agent spaces', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: makeAppModel({ spaceUuid: 'sales-space-uuid' }),
        });

        await runIterate(
            service,
            makeRuntimeContext({
                promptUuid: 'prompt-uuid',
                spaceAccess: ['sales-space-uuid'],
            }),
        );

        expect(appGenerateService.iterateApp).toHaveBeenCalledTimes(1);
    });

    it('resolves chart slugs to references like the create tool', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: makeAppModel(),
            savedChartService,
        });

        await runIterate(
            service,
            makeRuntimeContext({ promptUuid: 'prompt-uuid' }),
            { chartSlugs: ['revenue'] },
        );

        const [, , , , , charts] = appGenerateService.iterateApp.mock.calls[0];
        expect(charts).toEqual([
            { uuid: 'chart-uuid', includeSampleData: true, linkLive: true },
        ]);
    });

    it('requires a prompt to link the build to', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: makeAppModel(),
        });

        await expect(runIterate(service, makeRuntimeContext())).rejects.toThrow(
            'iterateDataApp requires a prompt',
        );
        expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
    });

    describe('themeSlug', () => {
        const makeDesignModel = () =>
            makeDesignModelWithThemes([
                { designUuid: 'brand-uuid', slug: 'brand', name: 'Brand' },
            ]);

        it('switches the theme alongside the brief', async () => {
            const appGenerateService = makeAppGenerateService();
            const organizationDesignModel = makeDesignModel();
            const service = makeService({
                appGenerateService,
                organizationDesignModel,
                appModel: makeAppModel(),
            });

            await runIterate(
                service,
                makeRuntimeContext({ promptUuid: 'prompt-uuid' }),
                { themeSlug: 'brand' },
            );

            const opts = iterateAppOptions(appGenerateService);
            expect(opts).toEqual({
                creationExperience: 'ai_agent',
                aiAgentToolCall: {
                    promptUuid: 'prompt-uuid',
                    toolCallId: 'tool-call-1',
                },
                designUuidInput: 'brand-uuid',
                themeChangePrompt: 'append',
            });
        });

        it('names the valid slugs for an unknown slug and starts no build', async () => {
            const appGenerateService = makeAppGenerateService();
            const organizationDesignModel = makeDesignModel();
            const service = makeService({
                appGenerateService,
                organizationDesignModel,
                appModel: makeAppModel(),
            });

            await expect(
                runIterate(
                    service,
                    makeRuntimeContext({ promptUuid: 'prompt-uuid' }),
                    { themeSlug: 'no-such-theme' },
                ),
            ).rejects.toThrow(
                'Theme "no-such-theme" was not found. Valid theme slugs: brand',
            );
            expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
        });

        it('says to omit the slug when the organization has no themes', async () => {
            const appGenerateService = makeAppGenerateService();
            const service = makeService({
                appGenerateService,
                organizationDesignModel: makeDesignModelWithThemes([]),
                appModel: makeAppModel(),
            });

            await expect(
                runIterate(
                    service,
                    makeRuntimeContext({ promptUuid: 'prompt-uuid' }),
                    { themeSlug: 'brand' },
                ),
            ).rejects.toThrow(
                new NotFoundError(
                    'Theme "brand" was not found: the organization has no themes. Omit themeSlug.',
                ),
            );
            expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
        });

        it('keeps the app theme when the slug is absent', async () => {
            const appGenerateService = makeAppGenerateService();
            const organizationDesignModel = makeDesignModel();
            const service = makeService({
                appGenerateService,
                organizationDesignModel,
                appModel: makeAppModel(),
            });

            await runIterate(
                service,
                makeRuntimeContext({ promptUuid: 'prompt-uuid' }),
            );

            const opts = iterateAppOptions(appGenerateService);
            expect(opts).not.toHaveProperty('designUuidInput');
            expect(opts).not.toHaveProperty('themeChangePrompt');
        });
    });
});

describe('AiAgentToolsService iterateDataApp over MCP', () => {
    it('refuses a chart type slug and starts no build', async () => {
        const iterateApp = vi.fn();
        const service = makeService({
            appGenerateService: {
                assertCanIterateApp: vi.fn().mockResolvedValue(undefined),
                iterateApp,
                ...makeConnectionLookups(),
            },
            appModel: {
                findAppBySlug: vi.fn().mockResolvedValue({
                    app_id: 'viz-uuid',
                    slug: 'sankey-flow',
                    space_uuid: null,
                    template: DATA_APP_VIZ_TEMPLATE,
                }),
            },
        });

        await expect(
            service
                .createRuntime(makeRuntimeContext({ source: 'mcp' }))
                .iterateDataApp({
                    appSlug: 'sankey-flow',
                    prompt: 'Colour the links',
                    dashboardSlug: null,
                    chartSlugs: null,
                    themeSlug: null,
                    externalConnectionSlugs: null,
                    toolCallId: null,
                }),
        ).rejects.toThrow(
            '"sankey-flow" is a custom chart type. Use iterate_custom_chart_type to change it',
        );
        expect(iterateApp).not.toHaveBeenCalled();
    });

    it('hides an out-of-scope chart type as a missing data app', async () => {
        const iterateApp = vi.fn();
        const service = makeService({
            appGenerateService: {
                assertCanIterateApp: vi.fn().mockResolvedValue(undefined),
                iterateApp,
                ...makeConnectionLookups(),
            },
            appModel: {
                findAppBySlug: vi.fn().mockResolvedValue({
                    app_id: 'viz-uuid',
                    slug: 'sankey-flow',
                    space_uuid: 'finance-space-uuid',
                    template: DATA_APP_VIZ_TEMPLATE,
                }),
            },
        });

        await expect(
            service
                .createRuntime(
                    makeRuntimeContext({
                        source: 'mcp',
                        spaceAccess: ['sales-space-uuid'],
                    }),
                )
                .iterateDataApp({
                    appSlug: 'sankey-flow',
                    prompt: 'Colour the links',
                    dashboardSlug: null,
                    chartSlugs: null,
                    themeSlug: null,
                    externalConnectionSlugs: null,
                    toolCallId: null,
                }),
        ).rejects.toThrow(
            new NotFoundError('Data app "sankey-flow" was not found'),
        );
        expect(iterateApp).not.toHaveBeenCalled();
    });

    it('lets the in-app agent iterate a chart type slug', async () => {
        const iterateApp = vi
            .fn()
            .mockResolvedValue({ appUuid: 'viz-uuid', version: 2 });
        const service = makeService({
            appGenerateService: {
                assertCanIterateApp: vi.fn().mockResolvedValue(undefined),
                iterateApp,
                ...makeConnectionLookups(),
            },
            appModel: {
                findAppBySlug: vi.fn().mockResolvedValue({
                    app_id: 'viz-uuid',
                    slug: 'sankey-flow',
                    space_uuid: null,
                    template: DATA_APP_VIZ_TEMPLATE,
                }),
            },
        });

        await service
            .createRuntime(makeRuntimeContext({ promptUuid: 'prompt-uuid' }))
            .iterateDataApp({
                appSlug: 'sankey-flow',
                prompt: 'Colour the links',
                dashboardSlug: null,
                chartSlugs: null,
                themeSlug: null,
                externalConnectionSlugs: null,
                toolCallId: 'tool-call-1',
            });

        expect(iterateApp).toHaveBeenCalledTimes(1);
    });
});

describe('AiAgentToolsService iterateDataApp without manage rights', () => {
    const refusal = () =>
        new ForbiddenError('Insufficient permissions to modify data apps');

    it.each([
        ['a chart type slug over MCP', 'mcp', DATA_APP_VIZ_TEMPLATE, null],
        ['a data app with an unknown theme over MCP', 'mcp', null, 'neon'],
        [
            'a data app with an unknown theme in the agent',
            'ai_agent',
            null,
            'neon',
        ],
    ] as const)(
        'refuses %s with the permission error and starts no build',
        async (_label, source, template, themeSlug) => {
            const assertCanIterateApp = vi.fn().mockRejectedValue(refusal());
            const iterateApp = vi.fn();
            const organizationDesignModel = makeDesignModelWithThemes([
                { designUuid: 'brand-uuid', slug: 'brand', name: 'Brand' },
            ]);
            const service = makeService({
                appGenerateService: { assertCanIterateApp, iterateApp },
                organizationDesignModel,
                appModel: {
                    findAppBySlug: vi.fn().mockResolvedValue({
                        app_id: 'app-uuid',
                        slug: 'sankey-flow',
                        space_uuid: null,
                        template,
                    }),
                },
            });

            const runtime =
                source === 'mcp'
                    ? service.createRuntime(
                          makeRuntimeContext({ source: 'mcp' }),
                      )
                    : service.createRuntime(
                          makeRuntimeContext({ promptUuid: 'prompt-uuid' }),
                      );

            await expect(
                runtime.iterateDataApp({
                    appSlug: 'sankey-flow',
                    prompt: 'Colour the links',
                    dashboardSlug: null,
                    chartSlugs: null,
                    themeSlug,
                    externalConnectionSlugs: null,
                    toolCallId: source === 'mcp' ? null : 'tool-call-1',
                }),
            ).rejects.toThrow(refusal());
            expect(assertCanIterateApp).toHaveBeenCalledWith(
                user,
                projectUuid,
                'app-uuid',
            );
            expect(
                organizationDesignModel.findByIdOrSlug,
            ).not.toHaveBeenCalled();
            expect(iterateApp).not.toHaveBeenCalled();
        },
    );
});

describe('AiAgentToolsService iterateCustomChartType', () => {
    const vizSchema: DataAppVizSchema = {
        fields: [
            {
                name: 'source',
                label: 'Source',
                type: 'dimension',
                required: true,
            },
        ],
        configOptions: [],
        colorPalette: null,
    } as DataAppVizSchema;

    const makeAppGenerateService = (
        iterateApp = vi.fn().mockResolvedValue({
            appUuid: 'viz-uuid',
            slug: 'sankey-flow',
            version: 3,
        }),
        assertCanIterateApp = vi.fn().mockResolvedValue(undefined),
    ) => ({ assertCanIterateApp, iterateApp, ...makeConnectionLookups() });

    const makeAppModel = ({
        template = DATA_APP_VIZ_TEMPLATE,
        schema = vizSchema,
        spaceUuid = null,
    }: {
        template?: string | null;
        schema?: DataAppVizSchema | null;
        spaceUuid?: string | null;
    } = {}) => ({
        findAppBySlug: vi.fn().mockResolvedValue({
            app_id: 'viz-uuid',
            slug: 'sankey-flow',
            name: 'Sankey Flow',
            space_uuid: spaceUuid,
            template,
        }),
        getLatestReadyVersion: vi
            .fn()
            .mockResolvedValue(
                schema === null ? null : { version: 2, viz_schema: schema },
            ),
    });

    const runIterateChartType = (
        service: AiAgentToolsService,
        vizContext: AppVizBuildContext | null = null,
        spaceAccess: string[] | null = null,
        themeSlug: string | null = null,
    ) =>
        service
            .createRuntime(makeRuntimeContext({ source: 'mcp', spaceAccess }))
            .iterateCustomChartType({
                slug: 'sankey-flow',
                prompt: 'Colour the links by source',
                themeSlug,
                vizContext,
            });

    it('iterates with the latest ready version schema as the contract', async () => {
        const appGenerateService = makeAppGenerateService();
        const appModel = makeAppModel();
        const service = makeService({ appGenerateService, appModel });

        const result = await runIterateChartType(service);

        expect(result).toEqual({
            appUuid: 'viz-uuid',
            slug: 'sankey-flow',
            version: 3,
            name: 'Sankey Flow',
        });
        expect(appModel.getLatestReadyVersion).toHaveBeenCalledWith('viz-uuid');
        expect(appGenerateService.iterateApp).toHaveBeenCalledWith(
            user,
            projectUuid,
            'viz-uuid',
            'Colour the links by source',
            [],
            undefined,
            undefined,
            undefined,
            { creationExperience: 'mcp', vizContext: { schema: vizSchema } },
        );
    });

    it('merges sample rows into the contract', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: makeAppModel(),
        });
        const sampleRows = [{ orders_status: 'shipped' }];

        await runIterateChartType(service, { sampleRows });

        expect(iterateAppOptions(appGenerateService)).toEqual({
            creationExperience: 'mcp',
            vizContext: { schema: vizSchema, sampleRows },
        });
    });

    it('sends no contract when no version is ready yet', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: makeAppModel({ schema: null }),
        });

        await runIterateChartType(service);

        expect(iterateAppOptions(appGenerateService)).toEqual({
            creationExperience: 'mcp',
        });
    });

    describe('themeSlug', () => {
        const brandThemes = () =>
            makeDesignModelWithThemes([
                { designUuid: 'brand-uuid', slug: 'brand', name: 'Brand' },
            ]);

        it('switches the theme alongside the requested change', async () => {
            const appGenerateService = makeAppGenerateService();
            const service = makeService({
                appGenerateService,
                appModel: makeAppModel(),
                organizationDesignModel: brandThemes(),
            });

            await runIterateChartType(service, null, null, 'brand');

            expect(iterateAppOptions(appGenerateService)).toEqual({
                creationExperience: 'mcp',
                vizContext: { schema: vizSchema },
                designUuidInput: 'brand-uuid',
                themeChangePrompt: 'append',
            });
        });

        it('keeps the current theme when no slug is given', async () => {
            const appGenerateService = makeAppGenerateService();
            const service = makeService({
                appGenerateService,
                appModel: makeAppModel(),
                organizationDesignModel: brandThemes(),
            });

            await runIterateChartType(service);

            const opts = iterateAppOptions(appGenerateService);
            expect(opts).not.toHaveProperty('designUuidInput');
            expect(opts).not.toHaveProperty('themeChangePrompt');
        });

        it('names the valid slugs for an unknown theme and starts no build', async () => {
            const appGenerateService = makeAppGenerateService();
            const service = makeService({
                appGenerateService,
                appModel: makeAppModel(),
                organizationDesignModel: brandThemes(),
            });

            await expect(
                runIterateChartType(service, null, null, 'neon'),
            ).rejects.toThrow(
                'Theme "neon" was not found. Valid theme slugs: brand',
            );
            expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
        });
    });

    it('refuses a data app slug, naming iterate_data_app, and starts no build', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: makeAppModel({ template: null }),
        });

        await expect(runIterateChartType(service)).rejects.toThrow(
            '"sankey-flow" is a data app, not a custom chart type. Use iterate_data_app to change it',
        );
        expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
    });

    describe('caller without manage rights', () => {
        const refusal = () =>
            new ForbiddenError('Insufficient permissions to modify data apps');

        it.each([
            ['a chart type', DATA_APP_VIZ_TEMPLATE, null],
            ['a data app', null, null],
            [
                'a chart type with an unknown theme',
                DATA_APP_VIZ_TEMPLATE,
                'neon',
            ],
            ['a data app with an unknown theme', null, 'neon'],
        ])(
            'refuses %s with the permission error and starts no build',
            async (_label, template, themeSlug) => {
                const appGenerateService = makeAppGenerateService(
                    undefined,
                    vi.fn().mockRejectedValue(refusal()),
                );
                const organizationDesignModel = makeDesignModelWithThemes([
                    { designUuid: 'brand-uuid', slug: 'brand', name: 'Brand' },
                ]);
                const service = makeService({
                    appGenerateService,
                    appModel: makeAppModel({ template }),
                    organizationDesignModel,
                });

                await expect(
                    runIterateChartType(service, null, null, themeSlug),
                ).rejects.toThrow(refusal());
                expect(
                    appGenerateService.assertCanIterateApp,
                ).toHaveBeenCalledWith(user, projectUuid, 'viz-uuid');
                expect(
                    organizationDesignModel.findByIdOrSlug,
                ).not.toHaveBeenCalled();
                expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
            },
        );
    });

    it('reads an unknown slug as not found and starts no build', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: { findAppBySlug: vi.fn().mockResolvedValue(undefined) },
        });

        await expect(runIterateChartType(service)).rejects.toThrow(
            'Chart type "sankey-flow" was not found',
        );
        expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
    });

    it.each([
        ['a personal chart type', DATA_APP_VIZ_TEMPLATE, null],
        ['a data app outside scope', null, 'finance-space-uuid'],
    ])(
        'hides %s from a space-scoped agent as a missing chart type',
        async (_label, template, spaceUuid) => {
            const appGenerateService = makeAppGenerateService();
            const service = makeService({
                appGenerateService,
                appModel: makeAppModel({ template, spaceUuid }),
            });

            await expect(
                withAgentActionScope(user, AgentActorSurface.MCP, true, () =>
                    runIterateChartType(service, null, ['sales-space-uuid']),
                ),
            ).rejects.toThrow(
                new NotFoundError('Chart type "sankey-flow" was not found'),
            );
            expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
            expect(
                service['agentActionLogModel'].insert,
            ).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({
                    object_type: 'app',
                    action: 'update',
                    outcome: 'denied',
                    policy_layer: 'agent_scope',
                    reason_code: 'content_outside_agent_scope',
                }),
            );
        },
    );

    it('does not iterate a chart type in a read-only space', async () => {
        const appGenerateService = makeAppGenerateService();
        const service = makeService({
            appGenerateService,
            appModel: makeAppModel({
                template: null,
                spaceUuid: 'source-space-uuid',
            }),
        });

        await expect(
            service
                .createRuntime(
                    makeRuntimeContext({
                        source: 'mcp',
                        spaceAccess: ['write-space-uuid', 'source-space-uuid'],
                        readOnlySpaceUuids: ['source-space-uuid'],
                    }),
                )
                .iterateCustomChartType({
                    slug: 'sankey-flow',
                    prompt: 'Colour the links by source',
                    themeSlug: null,
                    vizContext: null,
                }),
        ).rejects.toThrow(ForbiddenError);
        expect(appGenerateService.iterateApp).not.toHaveBeenCalled();
    });

    it('records a forbidden build as an app update refusal', async () => {
        const error = new ForbiddenError('secret details');
        const service = makeService({
            appGenerateService: makeAppGenerateService(
                vi.fn().mockRejectedValue(error),
            ),
            appModel: makeAppModel(),
        });

        await expect(
            withAgentActionScope(user, AgentActorSurface.MCP, true, () =>
                runIterateChartType(service),
            ),
        ).rejects.toBe(error);
        expect(service['agentActionLogModel'].insert).toHaveBeenCalledWith(
            expect.objectContaining({
                object_type: 'app',
                action: 'update',
                outcome: 'denied',
                policy_layer: 'casl',
                reason_code: 'content_write_forbidden',
            }),
        );
    });
});

describe('AiAgentToolsService listDataAppThemes', () => {
    const organizationDesignModel = {
        listByOrganization: vi.fn().mockResolvedValue([
            {
                designUuid: 'brand-uuid',
                organizationUuid,
                slug: 'brand',
                name: 'Brand',
                isDefault: true,
                description: 'Company colours',
                files: [],
            },
            {
                designUuid: 'dark-uuid',
                organizationUuid,
                slug: 'dark',
                name: 'Dark',
                isDefault: false,
                description: null,
                files: [],
            },
        ]),
    };

    it('returns slug, name, isDefault and description for the organization themes', async () => {
        const service = makeService({ organizationDesignModel });

        const themes = await service
            .createRuntime(makeRuntimeContext())
            .listDataAppThemes();

        expect(organizationDesignModel.listByOrganization).toHaveBeenCalledWith(
            organizationUuid,
        );
        expect(themes).toEqual([
            {
                slug: 'brand',
                name: 'Brand',
                isDefault: true,
                description: 'Company colours',
            },
            { slug: 'dark', name: 'Dark', isDefault: false, description: null },
        ]);
    });

    it('lists the same themes on the MCP runtime', async () => {
        const service = makeService({ organizationDesignModel });

        const themes = await service
            .createRuntime(makeRuntimeContext({ source: 'mcp' }))
            .listDataAppThemes();

        expect(themes.map((theme) => theme.slug)).toEqual(['brand', 'dark']);
    });
});

describe.each(agentActionTestCases)(
    'agent tool action logging: %s',
    (_, surface, enabled, count) => {
        test('compile enqueue is recorded even when compile subsequently fails', async () => {
            const service = makeService({
                jobModel: {
                    get: vi.fn().mockResolvedValue({
                        jobStatus: JobStatusType.ERROR,
                        jobUuid: 'job-1',
                        steps: [],
                    }),
                },
            });
            await withAgentActionScope(user, surface, enabled, () =>
                service
                    .createRuntime(makeRuntimeContext())
                    .syncDbtProject({ reason: null }),
            );
            expect(service['agentActionLogModel'].insert).toHaveBeenCalledTimes(
                count,
            );
            if (count)
                expect(
                    service['agentActionLogModel'].insert,
                ).toHaveBeenCalledWith(
                    expect.objectContaining({
                        object_type: 'project_compile',
                        object_uuid: 'job-1',
                        action: 'enqueue',
                    }),
                );
        });
        test('user name records no supplied name', async () => {
            const service = makeService();
            Object.assign(service['userService'], {
                updateUser: vi.fn().mockResolvedValue(undefined),
            });
            await withAgentActionScope(user, surface, enabled, () =>
                service.createRuntime(makeRuntimeContext()).updateUserName({
                    firstName: 'secret-name',
                    lastName: 'private-name',
                }),
            );
            const insert = vi.mocked(service['agentActionLogModel'].insert);
            expect(insert).toHaveBeenCalledTimes(count);
            if (count)
                expect(insert).toHaveBeenCalledWith(
                    expect.objectContaining({
                        object_type: 'user',
                        object_uuid: userUuid,
                        action: 'update',
                    }),
                );
            expect(JSON.stringify(insert.mock.calls)).not.toContain(
                'secret-name',
            );
        });
        test('user name is refused for a service account', async () => {
            const service = makeService();
            const updateUser = vi.fn().mockResolvedValue(undefined);
            Object.assign(service['userService'], { updateUser });
            await expect(
                withAgentActionScope(user, surface, enabled, () =>
                    service
                        .createRuntime(
                            makeRuntimeContext({
                                user: {
                                    ...user,
                                    serviceAccount: { uuid: 'service-account' },
                                },
                            }),
                        )
                        .updateUserName({
                            firstName: 'Sam',
                            lastName: 'Viewer',
                        }),
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(updateUser).not.toHaveBeenCalled();
        });
        test.each(['chart', 'dashboard'] as const)(
            'scheduled %s records before augmentation failure',
            async (resourceType) => {
                const resource = { uuid: 'resource', spaceUuid: 'space' };
                const service = makeService({
                    savedChartModel: {
                        get: vi.fn().mockResolvedValue(resource),
                    },
                    dashboardModel: {
                        getByIdOrSlug: vi.fn().mockResolvedValue(resource),
                    },
                    savedChartService: {
                        createScheduler: vi
                            .fn()
                            .mockResolvedValue({ schedulerUuid: 'scheduler' }),
                    },
                    dashboardService: {
                        createScheduler: vi
                            .fn()
                            .mockResolvedValue({ schedulerUuid: 'scheduler' }),
                    },
                });
                const runtime = service.createRuntime(makeRuntimeContext());
                await withAgentActionScope(user, surface, enabled, () =>
                    runtime.createScheduledDelivery({
                        resourceType,
                        resourceUuidOrSlug: 'resource',
                        scheduler: {} as never,
                        aiAugmentationPrompt: 'secret prompt',
                    }),
                );
                const insert = vi.mocked(service['agentActionLogModel'].insert);
                expect(insert).toHaveBeenCalledTimes(count);
                if (count)
                    expect(insert).toHaveBeenCalledWith(
                        expect.objectContaining({
                            object_type: 'scheduler',
                            object_uuid: 'scheduler',
                            action: 'create',
                        }),
                    );
                expect(JSON.stringify(insert.mock.calls)).not.toContain(
                    'secret prompt',
                );
            },
        );
        test('CASL denial at tool boundary is redacted', async () => {
            const error = new ForbiddenError('secret details');
            const service = makeService({
                scheduleCompileProject: vi.fn().mockRejectedValue(error),
            });
            await expect(
                withAgentActionScope(user, surface, enabled, () =>
                    service
                        .createRuntime(makeRuntimeContext())
                        .syncDbtProject({ reason: null }),
                ),
            ).rejects.toBe(error);
            const insert = vi.mocked(service['agentActionLogModel'].insert);
            expect(insert).toHaveBeenCalledTimes(count);
            if (count)
                expect(insert).toHaveBeenCalledWith(
                    expect.objectContaining({
                        outcome: 'denied',
                        policy_layer: 'casl',
                        object_uuid: null,
                        reason_code: 'content_write_forbidden',
                    }),
                );
            expect(JSON.stringify(insert.mock.calls)).not.toContain('secret');
        });
        test('space scope denial records the deciding layer', async () => {
            const service = makeService({
                spaceModel: {
                    hasSpaceWithPathAndUuids: vi.fn().mockResolvedValue(false),
                },
            });
            await expect(
                withAgentActionScope(user, surface, enabled, () =>
                    service['assertContentSpaceInScope'](
                        makeRuntimeContext({ spaceAccess: ['space'] }),
                        'secret-path',
                        'not found',
                        'update',
                    ),
                ),
            ).rejects.toThrow(NotFoundError);
            expect(service['agentActionLogModel'].insert).toHaveBeenCalledTimes(
                count,
            );
            if (count)
                expect(
                    service['agentActionLogModel'].insert,
                ).toHaveBeenCalledWith(
                    expect.objectContaining({
                        outcome: 'denied',
                        policy_layer: 'agent_scope',
                        object_uuid: null,
                    }),
                );
        });
    },
);

test('generic tool failures are not policy refusals', async () => {
    const service = makeService({
        scheduleCompileProject: vi
            .fn()
            .mockRejectedValue(new Error('database unavailable')),
    });
    await expect(
        withAgentActionScope(user, agentActionTestCases[0][1], true, () =>
            service
                .createRuntime(makeRuntimeContext())
                .syncDbtProject({ reason: null }),
        ),
    ).rejects.toThrow('database unavailable');
    expect(service['agentActionLogModel'].insert).not.toHaveBeenCalled();
});

test.each(agentActionTestCases)(
    'content write CASL refusal: %s',
    async (_, surface, enabled, count) => {
        const error = new ForbiddenError('private permission details');
        const service = makeService({
            aiAgentContentValidation: { validateNewContent: vi.fn() },
            coderService: { upsertDashboard: vi.fn().mockRejectedValue(error) },
        });
        await expect(
            withAgentActionScope(user, surface, enabled, () =>
                service.createRuntime(makeRuntimeContext()).createContent({
                    type: 'dashboard',
                    content: {
                        slug: 'caller-slug',
                        spaceSlug: 'space',
                    } as never,
                }),
            ),
        ).rejects.toBe(error);
        const insert = vi.mocked(service['agentActionLogModel'].insert);
        expect(insert).toHaveBeenCalledTimes(count);
        if (count)
            expect(insert).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'create',
                    outcome: 'denied',
                    policy_layer: 'casl',
                    object_uuid: null,
                }),
            );
        expect(JSON.stringify(insert.mock.calls)).not.toContain('caller-slug');
        expect(JSON.stringify(insert.mock.calls)).not.toContain(
            'private permission details',
        );
    },
);

test.each(['read', 'update'] as const)(
    'chart scope refusal preserves %s operation through the reader',
    async (action) => {
        const service = makeService({
            coderService: {
                getChartsForRead: vi.fn().mockResolvedValue({
                    charts: [{ slug: 'chart', spaceSlug: 'outside' }],
                }),
            },
            aiAgentContentValidation: { validatePatch: vi.fn() },
            spaceModel: {
                hasSpaceWithPathAndUuids: vi.fn().mockResolvedValue(false),
            },
        });
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['allowed'] }),
        );
        await expect(
            withAgentActionScope(user, agentActionTestCases[1][1], true, () =>
                action === 'read'
                    ? runtime.readContent({ type: 'chart', slug: 'chart' })
                    : runtime.editContent({
                          type: 'chart',
                          slug: 'chart',
                          patch: [],
                      }),
            ),
        ).rejects.toThrow(NotFoundError);
        expect(
            service['agentActionLogModel'].insert,
        ).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                action,
                outcome: 'denied',
                policy_layer: 'agent_scope',
            }),
        );
    },
);

describe.each(agentActionTestCases)(
    'content tool service wiring: %s',
    (_, surface, enabled, count) => {
        test.each(['chart', 'dashboard'] as const)(
            'creates and edits %s through production services',
            async (type) => {
                const content = {
                    name: 'Original',
                    slug: 'content',
                    spaceSlug: 'space',
                    description: null,
                    chartConfig: { type: ChartType.TABLE },
                    metricQuery: {
                        exploreName: 'orders',
                        filters: {},
                        dimensions: [],
                        metrics: [],
                        sorts: [],
                        tableCalculations: [],
                        limit: 100,
                    },
                    tiles: [],
                    tabs: [],
                    filters: {
                        dimensions: [],
                        metrics: [],
                        tableCalculations: [],
                    },
                };
                const stored = {
                    ...content,
                    uuid: 'content-uuid',
                    projectUuid,
                    organizationUuid,
                    spaceUuid: 'space-uuid',
                    versionUuid: 'version-created',
                    dashboardUuid: null,
                };
                const insert = vi.fn().mockResolvedValue(undefined);
                const transaction = Object.assign(new EventEmitter(), {
                    executionPromise: Promise.resolve(),
                });
                const create = vi.fn(async (...args: unknown[]) => {
                    const callback = args.at(-1) as (
                        trx: unknown,
                        version: string,
                        uuid: string,
                    ) => Promise<void>;
                    await callback(transaction, 'version-created', stored.uuid);
                    return stored;
                });
                const version = vi.fn(async (...args: unknown[]) => {
                    const callback = args.at(-1) as (
                        trx: unknown,
                        version: string,
                        uuid: string,
                    ) => Promise<void>;
                    await callback(transaction, 'version-edited', stored.uuid);
                    return { ...stored, versionUuid: 'version-edited' };
                });
                const model = {
                    create,
                    createVersion: version,
                    addVersion: version,
                    get: vi.fn().mockResolvedValue(stored),
                    getByIdOrSlug: vi.fn().mockResolvedValue(stored),
                    find: vi.fn().mockResolvedValue([stored]),
                    updateInTransaction: vi.fn(),
                    update: vi.fn(),
                    renameSlug: vi.fn(),
                    transaction: vi.fn(
                        async (run: (trx: unknown) => Promise<void>) =>
                            run(transaction),
                    ),
                };
                const changes = {
                    charts: [],
                    dashboards: [],
                    spaces: [],
                    [type === 'chart' ? 'charts' : 'dashboards']: [
                        {
                            action: PromotionAction.UPDATE,
                            data: {
                                ...stored,
                                oldUuid: stored.uuid,
                                spacePath: 'space',
                            },
                        },
                    ],
                };
                const promoteService = new PromoteService({
                    savedChartModel: model,
                    dashboardModel: model,
                    agentActionLogModel: { insert },
                } as unknown as ConstructorParameters<
                    typeof PromoteService
                >[0]);
                Object.assign(promoteService, {
                    getPromoteCharts: vi.fn().mockResolvedValue({
                        promotedChart: { chart: stored },
                        upstreamChart: { chart: stored },
                    }),
                    getChartChanges: vi.fn().mockResolvedValue(changes),
                    getPromotedDashboard: vi.fn().mockResolvedValue({
                        promotedDashboard: { dashboard: stored },
                        upstreamDashboard: { dashboard: stored },
                    }),
                    getPromotionDashboardChanges: vi
                        .fn()
                        .mockResolvedValue([changes, []]),
                    getOrCreateDashboard: vi.fn(
                        async (_user: unknown, value: unknown) => value,
                    ),
                });
                const coderService = new CoderService({
                    lightdashConfig: lightdashConfigMock,
                    savedChartModel: model,
                    dashboardModel: model,
                    promoteService,
                    agentActionLogModel: { insert },
                    contentVerificationModel: {
                        getByContent: vi.fn().mockResolvedValue(null),
                    },
                } as unknown as ConstructorParameters<typeof CoderService>[0]);
                Object.assign(coderService, {
                    resolveSyncEnabled: vi.fn().mockResolvedValue(false),
                    projectModel: {
                        get: vi.fn().mockResolvedValue({
                            projectUuid,
                            organizationUuid,
                        }),
                    },
                    prepareDirectAccessReplace: vi
                        .fn()
                        .mockResolvedValue(undefined),
                    findAccessibleSpace: vi
                        .fn()
                        .mockResolvedValue({ uuid: 'space-uuid' }),
                    getOrCreateSpace: vi.fn().mockResolvedValue({
                        space: { uuid: 'space-uuid' },
                        created: false,
                    }),
                    assertContentAccessForMissingSpace: vi.fn(),
                    assertSpaceContentAccess: vi.fn(),
                    assertDashboardUpdateAccess: vi.fn(),
                    assertTileChartsViewAccess: vi.fn(),
                    spacePermissionService: {
                        resolveAccessBatch: vi
                            .fn()
                            .mockResolvedValue(new Map()),
                    },
                    syncVerification: vi.fn(),
                    syncDashboardOwner: vi.fn().mockResolvedValue([]),
                    stampAppliedChartSnapshot: vi.fn(),
                    stampAppliedDashboardSnapshot: vi.fn(),
                    applyDirectAccessPolicy: vi.fn(),
                    getChartsForRead: vi
                        .fn()
                        .mockResolvedValue({ charts: [content] }),
                    getDashboardsForRead: vi
                        .fn()
                        .mockResolvedValue({ dashboards: [content] }),
                    getCurrentContentVersionBySlug: vi
                        .fn()
                        .mockResolvedValue({ versionUuid: 'version' }),
                });
                const service = makeService({
                    coderService: coderService as unknown as Record<
                        string,
                        unknown
                    >,
                    savedChartService: {
                        get: vi.fn().mockResolvedValue(stored),
                    },
                    dashboardService: {
                        getByIdOrSlug: vi.fn().mockResolvedValue(stored),
                    },
                    aiAgentContentValidation: {
                        validateNewContent: vi.fn(),
                        validateContent: vi.fn(),
                        validatePatch: vi.fn(),
                    },
                });
                const runtime = service.createRuntime(makeRuntimeContext());
                await withAgentActionScope(user, surface, enabled, () =>
                    runtime.createContent({ type, content } as never),
                );
                await withAgentActionScope(user, surface, enabled, () =>
                    runtime.editContent({
                        type,
                        slug: content.slug,
                        patch: [
                            { op: 'replace', path: '/name', value: 'Edited' },
                        ],
                    }),
                );
                expect(create).toHaveBeenCalledOnce();
                expect(version).toHaveBeenCalledOnce();
                const createdClaim =
                    create.mock.calls[0][type === 'chart' ? 3 : 4];
                const editedClaim = version.mock.calls[0][5];
                if (count) {
                    expect(createdClaim).toMatchObject({
                        subject: { uuid: userUuid },
                        act: { surface },
                    });
                    expect(editedClaim).toEqual(createdClaim);
                } else {
                    expect(createdClaim).toBeNull();
                    expect(editedClaim).toBeNull();
                }
                expect(insert).toHaveBeenCalledTimes(count * 2);
                if (count) {
                    expect(insert).toHaveBeenNthCalledWith(
                        1,
                        expect.objectContaining({
                            agent_identity: createdClaim,
                            object_type: type,
                            object_uuid: stored.uuid,
                            version_uuid: 'version-created',
                            action: 'create',
                        }),
                        transaction,
                    );
                    expect(insert).toHaveBeenNthCalledWith(
                        2,
                        expect.objectContaining({
                            agent_identity: editedClaim,
                            object_type: type,
                            object_uuid: stored.uuid,
                            version_uuid: 'version-edited',
                            action: 'update',
                        }),
                        transaction,
                    );
                }
            },
        );
    },
);

test.each([
    'runSqlJob',
    'runAsyncQuery',
    'editContent',
    'createContent',
] as const)(
    'checks current agent policy before the runtime %s effect',
    async (method) => {
        const refusal = new AiAccessRefusedError(
            AiAccessRefusalReason.AGENT_CAPABILITY_DENIED,
        );
        const assertOperationWithRequest = vi.fn().mockRejectedValue(refusal);
        const service = makeService({
            agentPermissionService: {
                assertOperationWithRequest,
                loadRequest: vi.fn().mockResolvedValue({
                    enforcementMode: 'restricted',
                }),
            },
        });
        const context = makeRuntimeContext();
        const runtime = service.createRuntime(context);
        await expect(
            (runtime[method] as (args: unknown) => Promise<unknown>)({}),
        ).rejects.toBe(refusal);
        expect(assertOperationWithRequest).toHaveBeenCalledWith(
            expect.objectContaining({
                operation: expect.objectContaining({
                    kind: 'agent_tool',
                    key: {
                        runSqlJob: 'runSql',
                        runAsyncQuery: 'runQuery',
                        editContent: 'editContent',
                        createContent: 'createContent',
                    }[method],
                    projectUuid,
                    surface: AgentActorSurface.IN_APP_AGENT,
                }),
            }),
        );
    },
);

test.each(['off', 'unrestricted', 'query-only restricted'])(
    'content query catches synchronous validation errors in %s mode',
    async (mode) => {
        const assertOperationWithRequest = vi
            .fn()
            .mockImplementation(async ({ operation: { key } }) => {
                if (key !== 'runQuery') {
                    throw new AiAccessRefusedError(
                        AiAccessRefusalReason.AGENT_CAPABILITY_DENIED,
                    );
                }
            });
        const executeAsyncQuery = vi.fn();
        const runtime = makeService({
            agentPermissionService: {
                assertOperationWithRequest,
                loadRequest: vi.fn().mockResolvedValue({
                    enforcementMode:
                        mode === 'query-only restricted' ? 'restricted' : 'off',
                }),
            },
            aiAgentContentValidation: new AiAgentContentValidation(),
            asyncQueryService: { executeAsyncQuery },
        }).createRuntime(makeRuntimeContext());
        const tool = getRunContentQuery({
            ...runtime,
            updateProgress: vi.fn().mockResolvedValue(undefined),
            maxLimit: 100,
            maxContextRows: 10,
            enableDataAccess: true,
            sqlQuerying: null,
        });
        const result = await tool.execute!(
            {
                source: {
                    type: 'metricQuery',
                    tableName: 'orders',
                    metricQuery: { dimensions: 'invalid' },
                },
            } as unknown as Parameters<NonNullable<typeof tool.execute>>[0],
            { toolCallId: 'validation', messages: [], context: {} },
        );
        expect(result).toMatchObject({
            metadata: { status: 'error' },
            result: expect.stringContaining(
                '/metricQuery/dimensions must be array',
            ),
        });
        expect(assertOperationWithRequest).not.toHaveBeenCalled();
        expect(executeAsyncQuery).not.toHaveBeenCalled();
    },
);

test('gates effectful runtime operations before their implementations run', async () => {
    const refusal = new AiAccessRefusedError(
        AiAccessRefusalReason.AGENT_CAPABILITY_DENIED,
    );
    const assertOperationWithRequest = vi.fn().mockRejectedValue(refusal);
    const service = makeService({
        agentPermissionService: {
            assertOperationWithRequest,
            loadRequest: vi.fn().mockResolvedValue({
                enforcementMode: 'restricted',
            }),
        },
    });
    const runtime = service.createRuntime(makeRuntimeContext());
    await Promise.all(
        Object.entries(runtime)
            .filter(
                ([name]) =>
                    !['recordSqlChartRefusal', 'validateContent'].includes(
                        name,
                    ),
            )
            .map(([, execute]) =>
                expect(
                    (execute as (args: unknown) => Promise<unknown>)({}),
                ).rejects.toBe(refusal),
            ),
    );
    expect(assertOperationWithRequest).toHaveBeenCalledTimes(
        Object.keys(runtime).length - 2,
    );
    for (const key of [
        'createScheduledDelivery',
        'syncDbtProject',
        'generateDataApp',
        'updateUserName',
    ]) {
        expect(assertOperationWithRequest).toHaveBeenCalledWith(
            expect.objectContaining({
                operation: expect.objectContaining({
                    key,
                    kind: 'agent_tool',
                    projectUuid,
                }),
            }),
        );
    }
});

const admissionDatabase = knex({ client: MockClient, dialect: 'pg' });
const admissionTracker = getTracker();
beforeEach(() => admissionTracker.reset());
afterAll(async () => admissionDatabase.destroy());

test('SQL admission uses a fresh handle on each invocation of one mapped runtime', async () => {
    const sql = setupPermissionSql(
        admissionDatabase,
        admissionTracker,
        account,
    );
    const getWarehouseTables = vi.fn().mockResolvedValue({});
    const runtime = makeService({
        agentPermissionService: sql.service,
        projectService: { getWarehouseTables },
    }).createRuntime(makeRuntimeContext());
    await runtime.listWarehouseTables(QueryExecutionContext.AI);
    expect(getWarehouseTables).toHaveBeenCalledOnce();
    expectAdmissionSql(admissionTracker, {
        policy: 1,
        groups: 0,
        people: 0,
        membership: 1,
    });
    sql.state.policy.allowedGroupUuids = [];
    await expect(
        runtime.listWarehouseTables(QueryExecutionContext.AI),
    ).rejects.toMatchObject({
        refusal: { reason: AiAccessRefusalReason.AGENT_USER_NOT_ALLOWED },
    });
    expect(getWarehouseTables).toHaveBeenCalledOnce();
    expectAdmissionSql(admissionTracker, {
        policy: 2,
        groups: 0,
        people: 0,
        membership: 1,
    });
});

describe('AiAgentToolsService searchCustomChartTypes', () => {
    const storedSchema = {
        fields: [
            {
                name: 'stage',
                label: 'Stage',
                type: 'dimension',
                required: true,
                multiple: true,
            },
        ],
        configOptions: [
            {
                name: 'sort',
                label: 'Sort',
                type: 'select',
                choices: [{ value: 'desc', label: 'Descending' }],
                default: 'desc',
            },
        ],
        colorPalette: { group: 'Colors' },
        hierarchy: { field: 'stage' },
    };
    const row = {
        app_id: 'viz-uuid',
        slug: 'funnel-viz',
        name: 'Funnel',
        description: '',
        project_uuid: projectUuid,
        viz_schema: storedSchema,
        latest_ready_version: 4,
    };

    const search = (
        args: { query: string } | { slug: string },
        {
            canUseChartTypes = true,
            appModel = {},
        }: { canUseChartTypes?: boolean; appModel?: Record<string, unknown> },
    ) => {
        const service = makeService({
            appGenerateService: {
                canUseChartTypes: vi.fn().mockResolvedValue(canUseChartTypes),
            },
            appModel,
        });
        return (
            service as unknown as {
                searchCustomChartTypes: (
                    context: AiAgentToolsRuntimeContext,
                    a: typeof args,
                ) => Promise<unknown>;
            }
        ).searchCustomChartTypes(makeRuntimeContext({ source: 'mcp' }), args);
    };

    it('refuses a caller who fails the gallery gate', async () => {
        const listDataAppVisualizations = vi.fn();
        await expect(
            search(
                { query: 'funnel' },
                {
                    canUseChartTypes: false,
                    appModel: { listDataAppVisualizations },
                },
            ),
        ).rejects.toThrow(ForbiddenError);
        expect(listDataAppVisualizations).not.toHaveBeenCalled();
    });

    it('returns query matches with version, link and plain schema, without uuids', async () => {
        const listDataAppVisualizations = vi
            .fn()
            .mockResolvedValue({ data: [row] });

        const result = await search(
            { query: 'funnel' },
            { appModel: { listDataAppVisualizations } },
        );

        expect(listDataAppVisualizations).toHaveBeenCalledWith(
            projectUuid,
            {
                page: 1,
                pageSize: AiAgentToolsService.CUSTOM_CHART_TYPES_SEARCH_LIMIT,
            },
            'funnel',
        );
        expect(result).toEqual([
            {
                slug: 'funnel-viz',
                name: 'Funnel',
                description: null,
                version: 4,
                chartStudioUrl: `https://lightdash.example/projects/${projectUuid}/chart-studio/funnel-viz`,
                vizSchema: {
                    fields: [
                        {
                            name: 'stage',
                            label: 'Stage',
                            type: 'dimension',
                            required: true,
                            multiple: true,
                            description: null,
                        },
                    ],
                    configOptions: [
                        {
                            name: 'sort',
                            label: 'Sort',
                            type: 'select',
                            group: null,
                            default: 'desc',
                            choices: [{ value: 'desc', label: 'Descending' }],
                            min: null,
                            max: null,
                        },
                    ],
                    colorPalette: { group: 'Colors' },
                    hierarchy: { field: 'stage' },
                    inputGuidance: null,
                },
            },
        ]);
        expect(JSON.stringify(result)).not.toContain('viz-uuid');
    });

    it('fetches one chart type by slug', async () => {
        const findDataAppVisualizationBySlug = vi
            .fn()
            .mockResolvedValueOnce(row)
            .mockResolvedValueOnce(undefined);
        const appModel = { findDataAppVisualizationBySlug };

        await expect(
            search({ slug: 'funnel-viz' }, { appModel }),
        ).resolves.toMatchObject([{ slug: 'funnel-viz', version: 4 }]);
        await expect(
            search({ slug: 'missing' }, { appModel }),
        ).resolves.toEqual([]);
        expect(findDataAppVisualizationBySlug).toHaveBeenLastCalledWith(
            projectUuid,
            'missing',
        );
    });

    const searchWithLoggerSpy = async (rows: unknown[]) => {
        const service = makeService({
            appGenerateService: {
                canUseChartTypes: vi.fn().mockResolvedValue(true),
            },
            appModel: {
                listDataAppVisualizations: vi
                    .fn()
                    .mockResolvedValue({ data: rows }),
            },
        });
        const warn = vi.spyOn(
            (service as unknown as { logger: { warn: () => void } }).logger,
            'warn',
        );
        const results = await (
            service as unknown as {
                searchCustomChartTypes: (
                    context: AiAgentToolsRuntimeContext,
                    a: { query: string },
                ) => Promise<unknown[]>;
            }
        ).searchCustomChartTypes(makeRuntimeContext({ source: 'mcp' }), {
            query: 'chart',
        });
        return { results, warn };
    };

    it.each([
        {
            name: 'number',
            option: {
                name: 'radius',
                label: 'Radius',
                type: 'number',
                default: 4,
                min: 1,
                max: null,
            },
            expected: { default: 4, choices: null, min: 1, max: null },
        },
        {
            name: 'gradient',
            option: {
                name: 'scale',
                label: 'Scale',
                type: 'gradient',
                showBounds: false,
                default: {
                    colors: ['#000000', '#ffffff'],
                    min: 'auto',
                    max: 10,
                },
            },
            expected: {
                default: {
                    colors: ['#000000', '#ffffff'],
                    min: 'auto',
                    max: 10,
                },
                choices: null,
                min: null,
                max: null,
            },
        },
    ])(
        'maps a $name option to the output schema',
        async ({ option, expected }) => {
            const { results } = await searchWithLoggerSpy([
                {
                    ...row,
                    viz_schema: { ...storedSchema, configOptions: [option] },
                },
            ]);

            const parsed = mcpFindCustomChartTypesOutputSchema.parse({
                results,
            });
            expect(parsed.results[0].vizSchema.configOptions).toEqual([
                {
                    name: option.name,
                    label: option.label,
                    type: option.type,
                    group: null,
                    ...expected,
                },
            ]);
        },
    );

    it('drops a row whose stored schema fails validation and logs a warning', async () => {
        const { results, warn } = await searchWithLoggerSpy([
            { ...row, slug: 'broken-viz', viz_schema: { fields: 'nope' } },
            row,
        ]);

        expect(results).toMatchObject([{ slug: 'funnel-viz' }]);
        expect(warn).toHaveBeenCalledWith(
            expect.stringContaining('"broken-viz"'),
        );
    });

    describe('listCustomChartTypesPage', () => {
        const list = (
            page: number,
            {
                canUseChartTypes = true,
                appModel = {},
            }: {
                canUseChartTypes?: boolean;
                appModel?: Record<string, unknown>;
            },
        ) => {
            const service = makeService({
                appGenerateService: {
                    canUseChartTypes: vi
                        .fn()
                        .mockResolvedValue(canUseChartTypes),
                },
                appModel,
            });
            return (
                service as unknown as {
                    listCustomChartTypesPage: (
                        context: AiAgentToolsRuntimeContext,
                        a: { page: number },
                    ) => Promise<unknown>;
                }
            ).listCustomChartTypesPage(makeRuntimeContext({ source: 'mcp' }), {
                page,
            });
        };

        it('refuses a caller who fails the gallery gate before any query', async () => {
            const listDataAppVisualizations = vi.fn();
            await expect(
                list(1, {
                    canUseChartTypes: false,
                    appModel: { listDataAppVisualizations },
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(listDataAppVisualizations).not.toHaveBeenCalled();
        });

        it('passes the page through without a search and maps items like find', async () => {
            const listDataAppVisualizations = vi.fn().mockResolvedValue({
                data: [row],
                pagination: {
                    page: 2,
                    pageSize: 10,
                    totalResults: 11,
                    totalPageCount: 2,
                },
            });
            const findDataAppVisualizationBySlug = vi
                .fn()
                .mockResolvedValue(row);

            const result = await list(2, {
                appModel: { listDataAppVisualizations },
            });
            const [found] = (await search(
                { slug: 'funnel-viz' },
                { appModel: { findDataAppVisualizationBySlug } },
            )) as unknown[];

            expect(listDataAppVisualizations).toHaveBeenCalledWith(
                projectUuid,
                {
                    page: 2,
                    pageSize:
                        AiAgentToolsService.CUSTOM_CHART_TYPES_LIST_PAGE_SIZE,
                },
            );
            expect(result).toEqual({
                output: {
                    pagination: {
                        page: 2,
                        pageSize: 10,
                        totalResults: 11,
                        totalPageCount: 2,
                    },
                    results: [found],
                },
                skippedOnPage: 0,
            });
            expect(JSON.stringify(result)).not.toContain('viz-uuid');
        });

        it('counts rows dropped for an invalid schema and keeps the totals', async () => {
            const pagination = {
                page: 1,
                pageSize: 10,
                totalResults: 2,
                totalPageCount: 1,
            };
            const listDataAppVisualizations = vi.fn().mockResolvedValue({
                data: [{ ...row, slug: 'broken-viz', viz_schema: {} }, row],
                pagination,
            });

            const result = await list(1, {
                appModel: { listDataAppVisualizations },
            });

            expect(result).toMatchObject({
                output: { pagination, results: [{ slug: 'funnel-viz' }] },
                skippedOnPage: 1,
            });
        });
    });
});

describe('AiAgentToolsService runSqlChartQuery', () => {
    const sqlChart = {
        savedSqlUuid: 'sql-chart-uuid',
        slug: 'orders-by-status',
        name: 'Orders by status',
        sql: 'select status, count(*) as orders from jaffle.orders group by 1',
        limit: 10,
        space: { uuid: 'allowed-space-uuid' },
    };
    const makeSqlChartService = (
        dashboardTiles: unknown[] = [],
        savedSqlChart = sqlChart,
    ) => {
        const executeAsyncSqlChartQuery = vi
            .fn()
            .mockResolvedValue({ queryUuid: 'chart-query' });
        const executeAsyncDashboardSqlChartQuery = vi
            .fn()
            .mockResolvedValue({ queryUuid: 'dashboard-query' });
        const service = makeService({
            savedSqlService: {
                getSqlChart: vi.fn().mockResolvedValue(savedSqlChart),
            },
            dashboardService: {
                getByIdOrSlug: vi.fn().mockResolvedValue({
                    uuid: 'dashboard-uuid',
                    spaceUuid: 'dashboard-space-uuid',
                    filters: { dimensions: [], metrics: [] },
                    tiles: dashboardTiles,
                }),
            },
            asyncQueryService: {
                executeAsyncSqlChartQuery,
                executeAsyncDashboardSqlChartQuery,
                getAsyncQueryResults: vi.fn().mockResolvedValue({
                    status: QueryHistoryStatus.READY,
                    rows: [{ status: 'completed', orders: 97 }],
                    columns: { status: {}, orders: {} },
                }),
                getQueryExecutionStats: vi.fn().mockResolvedValue(null),
            },
        });
        return {
            service,
            executeAsyncSqlChartQuery,
            executeAsyncDashboardSqlChartQuery,
        };
    };

    it('runs a saved SQL chart at its saved limit and returns its rows', async () => {
        const { service, executeAsyncSqlChartQuery } = makeSqlChartService();

        await expect(
            service.createRuntime(makeRuntimeContext()).runSqlChartQuery({
                chartSlug: 'orders-by-status',
                dashboardSlug: null,
            }),
        ).resolves.toEqual({
            queryUuid: 'chart-query',
            rows: [{ status: 'completed', orders: 97 }],
            columns: ['status', 'orders'],
            rowCount: 1,
            executionStats: null,
            sqlChart: {
                uuid: 'sql-chart-uuid',
                slug: 'orders-by-status',
                name: 'Orders by status',
                sql: sqlChart.sql,
            },
            limit: 10,
        });
        expect(executeAsyncSqlChartQuery).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                savedSqlUuid: 'sql-chart-uuid',
                limit: 10,
                context: QueryExecutionContext.AI,
            }),
        );
    });

    it("runs SQL charts and their tiles with the embedded viewer's attributes", async () => {
        const {
            service,
            executeAsyncSqlChartQuery,
            executeAsyncDashboardSqlChartQuery,
        } = makeSqlChartService([
            {
                uuid: 'tile-uuid',
                type: 'sql_chart',
                properties: { savedSqlUuid: 'sql-chart-uuid' },
            },
        ]);
        const runtime = service.createRuntime(
            makeRuntimeContext(viewerIdentity),
        );

        await runtime.runSqlChartQuery({
            chartSlug: 'orders-by-status',
            dashboardSlug: null,
        });
        await runtime.runSqlChartQuery({
            chartSlug: 'orders-by-status',
            dashboardSlug: 'jaffle-dashboard',
        });

        expect(executeAsyncSqlChartQuery).toHaveBeenCalledWith(
            expect.objectContaining(viewerIdentity),
        );
        expect(executeAsyncDashboardSqlChartQuery).toHaveBeenCalledWith(
            expect.objectContaining(viewerIdentity),
        );
    });

    it('clamps a SQL chart saved limit above the AI max', async () => {
        const { service, executeAsyncSqlChartQuery } = makeSqlChartService([], {
            ...sqlChart,
            limit: 10000,
        });

        await expect(
            service.createRuntime(makeRuntimeContext()).runSqlChartQuery({
                chartSlug: 'orders-by-status',
                dashboardSlug: null,
            }),
        ).resolves.toMatchObject({ limit: 500 });
        expect(executeAsyncSqlChartQuery).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ limit: 500 }),
        );
    });

    it('runs a SQL chart tile at its saved limit with its dashboard filters', async () => {
        const { service, executeAsyncDashboardSqlChartQuery } =
            makeSqlChartService([
                {
                    uuid: 'tile-uuid',
                    type: 'sql_chart',
                    properties: { savedSqlUuid: 'sql-chart-uuid' },
                },
            ]);

        await service.createRuntime(makeRuntimeContext()).runSqlChartQuery({
            chartSlug: 'orders-by-status',
            dashboardSlug: 'jaffle-dashboard',
        });

        expect(
            executeAsyncDashboardSqlChartQuery,
        ).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                savedSqlUuid: 'sql-chart-uuid',
                dashboardUuid: 'dashboard-uuid',
                tileUuid: 'tile-uuid',
                dashboardFilters: { dimensions: [], metrics: [] },
                limit: 10,
            }),
        );
    });

    it('refuses a dashboard that does not hold the SQL chart', async () => {
        const { service, executeAsyncDashboardSqlChartQuery } =
            makeSqlChartService();

        await expect(
            service.createRuntime(makeRuntimeContext()).runSqlChartQuery({
                chartSlug: 'orders-by-status',
                dashboardSlug: 'jaffle-dashboard',
            }),
        ).rejects.toThrow('not found on dashboard jaffle-dashboard');
        expect(executeAsyncDashboardSqlChartQuery).not.toHaveBeenCalled();
    });

    it('hides a SQL chart outside the agent spaces', async () => {
        const { service, executeAsyncSqlChartQuery } = makeSqlChartService();
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['other-space-uuid'] }),
        );

        await expect(runtime.getSqlChart('orders-by-status')).rejects.toThrow(
            'SQL chart "orders-by-status" was not found',
        );
        await expect(
            runtime.runSqlChartQuery({
                chartSlug: 'orders-by-status',
                dashboardSlug: null,
            }),
        ).rejects.toThrow('was not found');
        expect(executeAsyncSqlChartQuery).not.toHaveBeenCalled();
    });

    it('lets a dashboard in the agent spaces grant its SQL chart tiles', async () => {
        const { service, executeAsyncDashboardSqlChartQuery } =
            makeSqlChartService([
                {
                    uuid: 'tile-uuid',
                    type: 'sql_chart',
                    properties: { savedSqlUuid: 'sql-chart-uuid' },
                },
            ]);
        const runtime = service.createRuntime(
            makeRuntimeContext({ spaceAccess: ['dashboard-space-uuid'] }),
        );

        await runtime.runSqlChartQuery({
            chartSlug: 'orders-by-status',
            dashboardSlug: 'jaffle-dashboard',
        });

        expect(executeAsyncDashboardSqlChartQuery).toHaveBeenCalledOnce();
    });

    it('refuses saved SQL that reads outside the agent SQL scope', async () => {
        const { service, executeAsyncSqlChartQuery } = makeSqlChartService();
        const runtime = service.createRuntime(
            makeRuntimeContext({ sqlScope: { schemas: ['marketing'] } }),
        );

        await expect(
            runtime.runSqlChartQuery({
                chartSlug: 'orders-by-status',
                dashboardSlug: null,
            }),
        ).rejects.toThrow('jaffle');
        expect(executeAsyncSqlChartQuery).not.toHaveBeenCalled();
    });
});

describe('AiAgentToolsService in a thread bound to a dashboard', () => {
    const boundDashboard = {
        uuid: 'bound-dashboard-uuid',
        slug: 'bound-dashboard',
        spaceUuid: 'space-uuid',
    };
    const otherDashboard = {
        uuid: 'other-dashboard-uuid',
        slug: 'other-dashboard',
        spaceUuid: 'space-uuid',
    };
    const boundContext = () =>
        makeRuntimeContext({
            threadBinding: {
                type: 'dashboard',
                dashboardUuid: boundDashboard.uuid,
            },
        });
    const dashboardModel = () => ({
        getByIdOrSlug: vi.fn(async (uuidOrSlug: string) =>
            [boundDashboard, otherDashboard].find(
                (d) => d.uuid === uuidOrSlug || d.slug === uuidOrSlug,
            ),
        ),
    });
    const contentValidation = () => ({
        validateNewContent: vi.fn(),
        validatePatch: vi.fn(),
        validateContent: vi.fn(),
    });
    const makeDashboard = (slug: string) => ({
        slug,
        name: 'Dashboard',
        description: '',
        spaceSlug: 'space',
        version: 1,
        verified: false,
        verification: null,
        tiles: [],
        tabs: [],
        filters: { dimensions: [], metrics: [], tableCalculations: [] },
    });
    const makeChart = (dashboardSlug: string | undefined) => ({
        name: 'Orders',
        description: '',
        tableName: 'orders',
        slug: 'orders-chart',
        metricQuery: {
            exploreName: 'orders',
            dimensions: [],
            metrics: ['orders_count'],
            filters: {},
            sorts: [],
            limit: 500,
            tableCalculations: [],
        },
        chartConfig: { type: 'table', config: {} },
        tableConfig: { columnOrder: [] },
        spaceSlug: 'space',
        dashboardSlug,
        version: 1,
    });
    const sqlChart = {
        name: 'SQL chart',
        description: null,
        slug: 'sql-chart',
        spaceSlug: 'space',
        sql: 'select 1',
        limit: 500,
        chartKind: 'table',
        version: 1,
        config: {},
    };

    describe('createContent', () => {
        it('rejects a new dashboard', async () => {
            const upsertDashboard = vi.fn();
            const service = makeService({
                dashboardModel: dashboardModel(),
                coderService: { upsertDashboard },
                aiAgentContentValidation: contentValidation(),
            });

            await expect(
                service.createRuntime(boundContext()).createContent({
                    type: 'dashboard',
                    content: makeDashboard('new-dashboard'),
                } as never),
            ).rejects.toThrow(
                'This conversation is bound to the dashboard "bound-dashboard". New dashboards cannot be created here.',
            );
            expect(upsertDashboard).not.toHaveBeenCalled();
        });

        it.each([undefined, otherDashboard.slug])(
            'rejects a new chart saved in %s',
            async (dashboardSlug) => {
                const upsertChart = vi.fn();
                const service = makeService({
                    dashboardModel: dashboardModel(),
                    coderService: { upsertChart },
                    aiAgentContentValidation: contentValidation(),
                });

                await expect(
                    service.createRuntime(boundContext()).createContent({
                        type: 'chart',
                        content: makeChart(dashboardSlug),
                    } as never),
                ).rejects.toThrow(ParameterError);
                expect(upsertChart).not.toHaveBeenCalled();
            },
        );

        it('creates a chart saved in the bound dashboard', async () => {
            const upsertChart = vi.fn().mockResolvedValue({
                charts: [
                    { data: { uuid: 'chart-uuid', slug: 'orders-chart' } },
                ],
            });
            const service = makeService({
                dashboardModel: dashboardModel(),
                savedChartService: {
                    get: vi.fn().mockResolvedValue({ uuid: 'chart-uuid' }),
                },
                coderService: {
                    upsertChart,
                    getChartsForRead: vi.fn().mockResolvedValue({
                        charts: [makeChart(boundDashboard.slug)],
                    }),
                },
                aiAgentContentValidation: contentValidation(),
            });

            await service.createRuntime(boundContext()).createContent({
                type: 'chart',
                content: makeChart(boundDashboard.slug),
            } as never);

            expect(upsertChart).toHaveBeenCalled();
        });

        it('rejects a new SQL chart', async () => {
            const upsertSqlChart = vi.fn();
            const service = makeService({
                dashboardModel: dashboardModel(),
                coderService: { upsertSqlChart },
                aiAgentContentValidation: contentValidation(),
            });

            await expect(
                service.createRuntime(boundContext()).createContent({
                    type: 'sql_chart',
                    content: sqlChart,
                    approveSql: vi.fn(),
                } as never),
            ).rejects.toThrow(ParameterError);
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('rejects a new document', async () => {
            const service = makeService({ dashboardModel: dashboardModel() });

            await expect(
                service.createRuntime(boundContext()).createContent({
                    type: 'document',
                    content: { name: 'Notes', markdown: '' },
                } as never),
            ).rejects.toThrow(ParameterError);
        });

        it('fails closed when the bound dashboard no longer exists', async () => {
            const upsertChart = vi.fn();
            const service = makeService({
                dashboardModel: {
                    getByIdOrSlug: vi
                        .fn()
                        .mockRejectedValue(new NotFoundError('not found')),
                },
                coderService: { upsertChart },
                aiAgentContentValidation: contentValidation(),
            });

            await expect(
                service.createRuntime(boundContext()).createContent({
                    type: 'chart',
                    content: makeChart(boundDashboard.slug),
                } as never),
            ).rejects.toThrow(
                'This conversation is bound to a dashboard that no longer exists',
            );
            expect(upsertChart).not.toHaveBeenCalled();
        });
    });

    describe('editContent', () => {
        const dashboardEditService = (upsertDashboard: import('vitest').Mock) =>
            makeService({
                dashboardModel: dashboardModel(),
                dashboardService: {
                    getByIdOrSlug: vi.fn(async (_user, slug: string) => ({
                        uuid: `${slug}-uuid`,
                    })),
                },
                coderService: {
                    getDashboardsForRead: vi.fn(
                        async (_user, _project, slugs: string[]) => ({
                            dashboards: slugs.map(makeDashboard),
                        }),
                    ),
                    getCurrentContentVersionBySlug: vi
                        .fn()
                        .mockResolvedValue({ versionUuid: 'version' }),
                    upsertDashboard,
                },
                aiAgentContentValidation: contentValidation(),
            });
        const renamePatch = [{ op: 'replace', path: '/name', value: 'New' }];

        it('rejects another dashboard', async () => {
            const upsertDashboard = vi.fn();
            const service = dashboardEditService(upsertDashboard);

            await expect(
                service.createRuntime(boundContext()).editContent({
                    slug: otherDashboard.slug,
                    type: 'dashboard',
                    patch: renamePatch,
                } as never),
            ).rejects.toThrow('Only that dashboard can be edited.');
            expect(upsertDashboard).not.toHaveBeenCalled();
        });

        it('edits the bound dashboard', async () => {
            const upsertDashboard = vi.fn().mockResolvedValue({
                dashboards: [{ data: { uuid: boundDashboard.uuid } }],
            });
            const service = dashboardEditService(upsertDashboard);

            await service.createRuntime(boundContext()).editContent({
                slug: boundDashboard.slug,
                type: 'dashboard',
                patch: renamePatch,
            } as never);

            expect(upsertDashboard).toHaveBeenCalled();
        });

        const chartEditService = (
            storedDashboardSlug: string | undefined,
            upsertChart: import('vitest').Mock,
        ) =>
            makeService({
                dashboardModel: dashboardModel(),
                savedChartService: {
                    get: vi.fn().mockResolvedValue({ uuid: 'chart-uuid' }),
                },
                coderService: {
                    getChartsForRead: vi.fn().mockResolvedValue({
                        charts: [makeChart(storedDashboardSlug)],
                    }),
                    getCurrentContentVersionBySlug: vi
                        .fn()
                        .mockResolvedValue({ versionUuid: 'version' }),
                    upsertChart,
                },
                aiAgentContentValidation: contentValidation(),
            });

        it.each([undefined, otherDashboard.slug])(
            'rejects a chart saved in %s',
            async (storedDashboardSlug) => {
                const upsertChart = vi.fn();
                const service = chartEditService(
                    storedDashboardSlug,
                    upsertChart,
                );

                await expect(
                    service.createRuntime(boundContext()).editContent({
                        slug: 'orders-chart',
                        type: 'chart',
                        patch: renamePatch,
                    } as never),
                ).rejects.toThrow(
                    'Only charts saved in that dashboard can be edited',
                );
                expect(upsertChart).not.toHaveBeenCalled();
            },
        );

        it('rejects moving a chart out of the bound dashboard', async () => {
            const upsertChart = vi.fn();
            const service = chartEditService(boundDashboard.slug, upsertChart);

            await expect(
                service.createRuntime(boundContext()).editContent({
                    slug: 'orders-chart',
                    type: 'chart',
                    patch: [{ op: 'remove', path: '/dashboardSlug' }],
                } as never),
            ).rejects.toThrow(ParameterError);
            expect(upsertChart).not.toHaveBeenCalled();
        });

        it('edits a chart saved in the bound dashboard', async () => {
            const upsertChart = vi.fn().mockResolvedValue({
                charts: [{ data: { uuid: 'chart-uuid' } }],
            });
            const service = chartEditService(boundDashboard.slug, upsertChart);

            await service.createRuntime(boundContext()).editContent({
                slug: 'orders-chart',
                type: 'chart',
                patch: renamePatch,
            } as never);

            expect(upsertChart).toHaveBeenCalled();
        });

        it('rejects SQL charts', async () => {
            const upsertSqlChart = vi.fn();
            const service = makeService({
                dashboardModel: dashboardModel(),
                coderService: { upsertSqlChart },
                aiAgentContentValidation: contentValidation(),
            });

            await expect(
                service.createRuntime(boundContext()).editContent({
                    slug: sqlChart.slug,
                    type: 'sql_chart',
                    patch: renamePatch,
                    approveSql: vi.fn(),
                } as never),
            ).rejects.toThrow(ParameterError);
            expect(upsertSqlChart).not.toHaveBeenCalled();
        });

        it('rejects documents', async () => {
            const service = makeService({ dashboardModel: dashboardModel() });

            await expect(
                service.createRuntime(boundContext()).editContent({
                    slug: 'notes',
                    type: 'document',
                    documentEdit: {},
                } as never),
            ).rejects.toThrow(ParameterError);
        });
    });

    describe('createScheduledDelivery', () => {
        const deliveryService = () => {
            const createChartScheduler = vi
                .fn()
                .mockResolvedValue({ schedulerUuid: 'scheduler' });
            const createDashboardScheduler = vi
                .fn()
                .mockResolvedValue({ schedulerUuid: 'scheduler' });
            const service = makeService({
                dashboardModel: dashboardModel(),
                savedChartModel: {
                    get: vi.fn(async (slug: string) => ({
                        uuid: `${slug}-uuid`,
                        spaceUuid: 'space-uuid',
                        dashboardUuid:
                            slug === 'dashboard-chart'
                                ? boundDashboard.uuid
                                : null,
                    })),
                },
                savedChartService: { createScheduler: createChartScheduler },
                dashboardService: {
                    createScheduler: createDashboardScheduler,
                },
            });
            return { service, createChartScheduler, createDashboardScheduler };
        };
        const deliver = (
            service: AiAgentToolsService,
            resourceType: 'chart' | 'dashboard',
            resourceUuidOrSlug: string,
        ) =>
            service.createRuntime(boundContext()).createScheduledDelivery({
                resourceType,
                resourceUuidOrSlug,
                scheduler: {} as never,
                aiAugmentationPrompt: null,
            });

        it('allows the bound dashboard and the charts saved in it', async () => {
            const { service, createChartScheduler, createDashboardScheduler } =
                deliveryService();

            await deliver(service, 'dashboard', boundDashboard.slug);
            await deliver(service, 'chart', 'dashboard-chart');

            expect(createDashboardScheduler).toHaveBeenCalled();
            expect(createChartScheduler).toHaveBeenCalled();
        });

        it('rejects other dashboards and space charts', async () => {
            const { service, createChartScheduler, createDashboardScheduler } =
                deliveryService();

            await expect(
                deliver(service, 'dashboard', otherDashboard.slug),
            ).rejects.toThrow(ParameterError);
            await expect(
                deliver(service, 'chart', 'space-chart'),
            ).rejects.toThrow(ParameterError);

            expect(createDashboardScheduler).not.toHaveBeenCalled();
            expect(createChartScheduler).not.toHaveBeenCalled();
        });
    });

    it('rejects generating a data app', async () => {
        const generateApp = vi.fn();
        const service = makeService({
            dashboardModel: dashboardModel(),
            appGenerateService: { generateApp },
        });

        await expect(
            service.createRuntime(boundContext()).generateDataApp({
                name: 'App',
                prompt: 'Build an app',
                template: null,
                dashboardSlug: null,
                chartSlugs: null,
                themeSlug: null,
                toolCallId: null,
            } as never),
        ).rejects.toThrow(ParameterError);
        expect(generateApp).not.toHaveBeenCalled();
    });
});

describe('AiAgentToolsService in a thread bound to a chart', () => {
    const boundChart = {
        uuid: 'bound-chart-uuid',
        slug: 'bound-chart',
        projectUuid,
    };
    const boundContext = () =>
        makeRuntimeContext({
            threadBinding: { type: 'chart', chartUuid: boundChart.uuid },
        });
    const savedChartModel = () => ({
        getSummary: vi.fn().mockResolvedValue(boundChart),
        get: vi.fn(async (slug: string) => ({
            uuid: slug === boundChart.slug ? boundChart.uuid : `${slug}-uuid`,
            spaceUuid: 'space-uuid',
            dashboardUuid: null,
        })),
    });
    const contentValidation = () => ({
        validateNewContent: vi.fn(),
        validatePatch: vi.fn(),
        validateContent: vi.fn(),
    });
    const makeChart = (slug: string) => ({
        name: 'Orders',
        description: '',
        tableName: 'orders',
        slug,
        metricQuery: {
            exploreName: 'orders',
            dimensions: [],
            metrics: ['orders_count'],
            filters: {},
            sorts: [],
            limit: 500,
            tableCalculations: [],
        },
        chartConfig: { type: 'table', config: {} },
        tableConfig: { columnOrder: [] },
        spaceSlug: 'space',
        version: 1,
    });
    const renamePatch = [{ op: 'replace', path: '/name', value: 'New' }];

    it.each(['chart', 'dashboard', 'sql_chart'] as const)(
        'rejects creating a %s',
        async (type) => {
            const upsert = vi.fn();
            const service = makeService({
                savedChartModel: savedChartModel(),
                coderService: {
                    upsertChart: upsert,
                    upsertDashboard: upsert,
                    upsertSqlChart: upsert,
                },
                aiAgentContentValidation: contentValidation(),
            });

            await expect(
                service.createRuntime(boundContext()).createContent({
                    type,
                    content: makeChart('new-content'),
                    approveSql: vi.fn(),
                } as never),
            ).rejects.toThrow(
                'This conversation is bound to the chart "bound-chart". New content cannot be created here.',
            );
            expect(upsert).not.toHaveBeenCalled();
        },
    );

    describe('editContent', () => {
        const chartEditService = (upsertChart: import('vitest').Mock) =>
            makeService({
                savedChartModel: savedChartModel(),
                savedChartService: {
                    get: vi.fn().mockResolvedValue({ uuid: boundChart.uuid }),
                },
                coderService: {
                    getChartsForRead: vi.fn(
                        async (_user, _project, slugs: string[]) => ({
                            charts: slugs.map(makeChart),
                        }),
                    ),
                    getCurrentContentVersionBySlug: vi
                        .fn()
                        .mockResolvedValue({ versionUuid: 'version' }),
                    upsertChart,
                },
                aiAgentContentValidation: contentValidation(),
            });

        it('edits the bound chart', async () => {
            const upsertChart = vi.fn().mockResolvedValue({
                charts: [{ data: { uuid: boundChart.uuid } }],
            });
            const service = chartEditService(upsertChart);

            await service.createRuntime(boundContext()).editContent({
                slug: boundChart.slug,
                type: 'chart',
                patch: renamePatch,
            } as never);

            expect(upsertChart).toHaveBeenCalled();
        });

        it.each([
            ['chart', 'other-chart'],
            ['dashboard', 'some-dashboard'],
            ['sql_chart', 'some-sql-chart'],
        ] as const)('rejects editing a %s %s', async (type, slug) => {
            const upsertChart = vi.fn();
            const service = chartEditService(upsertChart);

            await expect(
                service.createRuntime(boundContext()).editContent({
                    slug,
                    type,
                    patch: renamePatch,
                    approveSql: vi.fn(),
                } as never),
            ).rejects.toThrow('Only that chart can be edited.');
            expect(upsertChart).not.toHaveBeenCalled();
        });

        it('rejects documents', async () => {
            const service = makeService({ savedChartModel: savedChartModel() });

            await expect(
                service.createRuntime(boundContext()).editContent({
                    slug: 'notes',
                    type: 'document',
                    documentEdit: {},
                } as never),
            ).rejects.toThrow(ParameterError);
        });
    });

    describe('createScheduledDelivery', () => {
        const deliveryService = () => {
            const createChartScheduler = vi
                .fn()
                .mockResolvedValue({ schedulerUuid: 'scheduler' });
            const createDashboardScheduler = vi
                .fn()
                .mockResolvedValue({ schedulerUuid: 'scheduler' });
            const service = makeService({
                savedChartModel: savedChartModel(),
                dashboardModel: {
                    getByIdOrSlug: vi.fn().mockResolvedValue({
                        uuid: 'dashboard-uuid',
                        spaceUuid: 'space-uuid',
                    }),
                },
                savedChartService: { createScheduler: createChartScheduler },
                dashboardService: {
                    createScheduler: createDashboardScheduler,
                },
            });
            return { service, createChartScheduler, createDashboardScheduler };
        };
        const deliver = (
            service: AiAgentToolsService,
            resourceType: 'chart' | 'dashboard',
            resourceUuidOrSlug: string,
        ) =>
            service.createRuntime(boundContext()).createScheduledDelivery({
                resourceType,
                resourceUuidOrSlug,
                scheduler: {} as never,
                aiAugmentationPrompt: null,
            });

        it('allows the bound chart', async () => {
            const { service, createChartScheduler } = deliveryService();

            await deliver(service, 'chart', boundChart.slug);

            expect(createChartScheduler).toHaveBeenCalled();
        });

        it('rejects an embed actor before touching the scheduler', async () => {
            const { service, createChartScheduler, createDashboardScheduler } =
                deliveryService();
            const runtime = service.createRuntime({
                ...boundContext(),
                isEmbedActor: true,
            });

            await expect(
                runtime.createScheduledDelivery({
                    resourceType: 'chart',
                    resourceUuidOrSlug: boundChart.slug,
                    scheduler: {} as never,
                    aiAugmentationPrompt: null,
                }),
            ).rejects.toThrow(
                'Scheduled deliveries cannot be created from an embedded AI agent thread.',
            );

            expect(createChartScheduler).not.toHaveBeenCalled();
            expect(createDashboardScheduler).not.toHaveBeenCalled();
        });

        it('rejects an anonymous account for a non-embed actor', async () => {
            const { service, createChartScheduler } = deliveryService();
            const runtime = service.createRuntime({
                ...boundContext(),
                account: {
                    ...account,
                    user: { id: 'external', type: 'external' },
                } as unknown as Account,
            });

            await expect(
                runtime.createScheduledDelivery({
                    resourceType: 'chart',
                    resourceUuidOrSlug: boundChart.slug,
                    scheduler: {} as never,
                    aiAugmentationPrompt: null,
                }),
            ).rejects.toThrow('Account is not a registered user');

            expect(createChartScheduler).not.toHaveBeenCalled();
        });

        it('rejects other charts and any dashboard', async () => {
            const { service, createChartScheduler, createDashboardScheduler } =
                deliveryService();

            await expect(
                deliver(service, 'chart', 'other-chart'),
            ).rejects.toThrow(
                'Scheduled deliveries can only be created for that chart.',
            );
            await expect(
                deliver(service, 'dashboard', 'some-dashboard'),
            ).rejects.toThrow(ParameterError);

            expect(createChartScheduler).not.toHaveBeenCalled();
            expect(createDashboardScheduler).not.toHaveBeenCalled();
        });
    });

    it('fails closed when the bound chart no longer exists', async () => {
        const upsertChart = vi.fn();
        const service = makeService({
            savedChartModel: {
                getSummary: vi
                    .fn()
                    .mockRejectedValue(new NotFoundError('not found')),
            },
            coderService: { upsertChart },
            aiAgentContentValidation: contentValidation(),
        });

        await expect(
            service.createRuntime(boundContext()).createContent({
                type: 'chart',
                content: makeChart('new-chart'),
            } as never),
        ).rejects.toThrow(
            'This conversation is bound to a chart that no longer exists',
        );
        expect(upsertChart).not.toHaveBeenCalled();
    });

    it('rejects generating a data app', async () => {
        const generateApp = vi.fn();
        const service = makeService({
            savedChartModel: savedChartModel(),
            appGenerateService: { generateApp },
        });

        await expect(
            service.createRuntime(boundContext()).generateDataApp({
                name: 'App',
                prompt: 'Build an app',
                template: null,
                dashboardSlug: null,
                chartSlugs: null,
                themeSlug: null,
                toolCallId: null,
            } as never),
        ).rejects.toThrow(ParameterError);
        expect(generateApp).not.toHaveBeenCalled();
    });
});

describe('AiAgentToolsService canAuthorContent', () => {
    // An Interactive Viewer: saves content only where a space grant allows it.
    const spaceEditorRules = [
        {
            action: 'view',
            subject: 'Project',
            conditions: { organizationUuid, projectUuid },
        },
        {
            action: 'manage',
            subject: 'Dashboard',
            conditions: {
                projectUuid,
                access: { $elemMatch: { userUuid, role: 'editor' } },
            },
        },
        {
            action: 'manage',
            subject: 'SavedChart',
            conditions: {
                projectUuid,
                access: { $elemMatch: { userUuid, role: 'editor' } },
            },
        },
    ] as const;

    const makeUser = (
        rules: ConstructorParameters<typeof Ability<PossibleAbilities>>[0],
    ): SessionUser =>
        ({
            ...defaultSessionUser,
            userUuid,
            organizationUuid,
            ability: new Ability<PossibleAbilities>(rules),
        }) as SessionUser;

    const serviceWithEditableSpaces = (editableSpaceUuids: string[]) =>
        makeService({
            spaceModel: {
                find: vi
                    .fn()
                    .mockResolvedValue([
                        { uuid: 'space-a' },
                        { uuid: 'space-b' },
                    ]),
            },
            spacePermissionService: {
                getAccessibleSpaceUuids: vi
                    .fn()
                    .mockResolvedValue(editableSpaceUuids),
            },
        });

    it('follows space access in a project, not the project role', async () => {
        const editorUser = makeUser([...spaceEditorRules]);
        expect(
            await serviceWithEditableSpaces(['space-b']).canAuthorContent({
                user: editorUser,
                projectUuid,
                spaceUuids: null,
            }),
        ).toBe(true);
        expect(
            await serviceWithEditableSpaces([]).canAuthorContent({
                user: editorUser,
                projectUuid,
                spaceUuids: null,
            }),
        ).toBe(false);
    });

    it('asks which spaces the user can save charts into', async () => {
        const getAccessibleSpaceUuids = vi.fn().mockResolvedValue([]);
        const editorUser = makeUser([...spaceEditorRules]);
        await makeService({
            spaceModel: { find: vi.fn().mockResolvedValue([{ uuid: 'a' }]) },
            spacePermissionService: { getAccessibleSpaceUuids },
        }).canAuthorContent({
            user: editorUser,
            projectUuid,
            spaceUuids: null,
        });
        expect(getAccessibleSpaceUuids).toHaveBeenCalledWith(
            'create',
            editorUser,
            ['a'],
            { subjectType: 'SavedChart' },
        );
    });

    it('without a project, the role alone decides', async () => {
        const find = vi.fn();
        const service = makeService({ spaceModel: { find } });
        expect(
            await service.canAuthorContent({
                user: makeUser([...spaceEditorRules]),
                projectUuid: undefined,
                spaceUuids: null,
            }),
        ).toBe(true);
        expect(
            await service.canAuthorContent({
                user: makeUser([]),
                projectUuid: undefined,
                spaceUuids: null,
            }),
        ).toBe(false);
        expect(find).not.toHaveBeenCalled();
    });

    it('answers no for a role that can never save content without listing spaces', async () => {
        const find = vi.fn();
        const service = makeService({ spaceModel: { find } });
        expect(
            await service.canAuthorContent({
                user: makeUser([]),
                projectUuid,
                spaceUuids: null,
            }),
        ).toBe(false);
        expect(find).not.toHaveBeenCalled();
    });

    it('counts saving into a space the user may create', async () => {
        const editorUser = makeUser([
            ...spaceEditorRules,
            {
                action: 'create',
                subject: 'Space',
                conditions: { organizationUuid, projectUuid },
            },
        ]);
        expect(
            await serviceWithEditableSpaces([]).canAuthorContent({
                user: editorUser,
                projectUuid,
                spaceUuids: null,
            }),
        ).toBe(true);
    });

    it('with write spaces, counts only those spaces', async () => {
        const find = vi.fn();
        const getAccessibleSpaceUuids = vi.fn().mockResolvedValue([]);
        const editorUser = makeUser([
            ...spaceEditorRules,
            {
                action: 'create',
                subject: 'Space',
                conditions: { organizationUuid, projectUuid },
            },
        ]);
        expect(
            await makeService({
                spaceModel: { find },
                spacePermissionService: { getAccessibleSpaceUuids },
            }).canAuthorContent({
                user: editorUser,
                projectUuid,
                spaceUuids: ['write-space'],
            }),
        ).toBe(false);
        expect(getAccessibleSpaceUuids).toHaveBeenCalledWith(
            'create',
            editorUser,
            ['write-space'],
            { subjectType: 'SavedChart' },
        );
        expect(find).not.toHaveBeenCalled();
    });

    describe('canAuthorDocuments', () => {
        const documentEditorRules = [
            {
                action: 'manage',
                subject: 'Document',
                conditions: {
                    projectUuid,
                    access: { $elemMatch: { userUuid, role: 'editor' } },
                },
            },
        ] as const;

        it('follows Document permissions, not chart permissions', async () => {
            const service = serviceWithEditableSpaces(['space-b']);
            expect(
                await service.canAuthorDocuments({
                    user: makeUser([...documentEditorRules]),
                    projectUuid,
                    spaceUuids: null,
                }),
            ).toBe(true);
            expect(
                await service.canAuthorDocuments({
                    user: makeUser([...spaceEditorRules]),
                    projectUuid,
                    spaceUuids: null,
                }),
            ).toBe(false);
            expect(
                await service.canAuthorContent({
                    user: makeUser([...documentEditorRules]),
                    projectUuid,
                    spaceUuids: null,
                }),
            ).toBe(false);
        });

        it('asks which spaces the user can save Documents into', async () => {
            const getAccessibleSpaceUuids = vi.fn().mockResolvedValue([]);
            const documentUser = makeUser([...documentEditorRules]);
            expect(
                await makeService({
                    spaceModel: {
                        find: vi.fn().mockResolvedValue([{ uuid: 'a' }]),
                    },
                    spacePermissionService: { getAccessibleSpaceUuids },
                }).canAuthorDocuments({
                    user: documentUser,
                    projectUuid,
                    spaceUuids: null,
                }),
            ).toBe(false);
            expect(getAccessibleSpaceUuids).toHaveBeenCalledWith(
                'create',
                documentUser,
                ['a'],
                { subjectType: 'Document' },
            );
        });

        it('with write spaces, counts only those spaces', async () => {
            const getAccessibleSpaceUuids = vi
                .fn()
                .mockResolvedValue(['write-space']);
            const documentUser = makeUser([...documentEditorRules]);
            expect(
                await makeService({
                    spaceModel: { find: vi.fn() },
                    spacePermissionService: { getAccessibleSpaceUuids },
                }).canAuthorDocuments({
                    user: documentUser,
                    projectUuid,
                    spaceUuids: ['write-space'],
                }),
            ).toBe(true);
            expect(getAccessibleSpaceUuids).toHaveBeenCalledWith(
                'create',
                documentUser,
                ['write-space'],
                { subjectType: 'Document' },
            );
        });
    });
});

describe.each(['canAuthorContent', 'canAuthorDocuments'] as const)(
    '%s project ownership',
    (method) => {
        const makeUser = (role: OrganizationMemberRole): SessionUser => ({
            ...defaultSessionUser,
            userUuid,
            organizationUuid,
            ability: defineUserAbility(
                { role, organizationUuid, userUuid, roleUuid: undefined },
                [],
            ),
        });

        it.each([
            ['foreign', OrganizationMemberRole.ADMIN, false],
            ['missing', OrganizationMemberRole.ADMIN, false],
            ['own', OrganizationMemberRole.EDITOR, true],
            ['own', OrganizationMemberRole.VIEWER, false],
        ] as const)(
            'checks a %s project for an organization %s',
            async (project, role, expected) => {
                const service = makeService({
                    projectModel: {
                        getSummary: async () => {
                            if (project === 'missing')
                                throw new NotFoundError('Missing project');
                            return {
                                organizationUuid:
                                    project === 'own'
                                        ? organizationUuid
                                        : 'other-org',
                            };
                        },
                    },
                });
                await expect(
                    service[method]({
                        user: makeUser(role),
                        projectUuid: project,
                        spaceUuids: null,
                    }),
                ).resolves.toBe(expected);
            },
        );

        it('denies a foreign project before checking editable spaces', async () => {
            const getAccessibleSpaceUuids = vi
                .fn()
                .mockResolvedValue(['space-a']);
            const service = makeService({
                projectModel: {
                    getSummary: vi
                        .fn()
                        .mockResolvedValue({ organizationUuid: 'other-org' }),
                },
                spacePermissionService: { getAccessibleSpaceUuids },
            });
            await expect(
                service[method]({
                    user: makeUser(OrganizationMemberRole.ADMIN),
                    projectUuid,
                    spaceUuids: ['space-a'],
                }),
            ).resolves.toBe(false);
            expect(getAccessibleSpaceUuids).not.toHaveBeenCalled();
        });
    },
);
