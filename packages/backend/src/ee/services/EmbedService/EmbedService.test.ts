import { Ability, AbilityBuilder, subject } from '@casl/ability';
import { DuckDBInstance } from '@duckdb/node-api';
import {
    AgentActorSurface,
    applyEmbeddedAbility,
    applyEmbedScopeAbilities,
    buildAbilityFromScopes,
    buildAgentIdentityClaim,
    CustomDimensionType,
    CustomSqlQueryForbiddenError,
    DashboardTileTypes,
    DimensionType,
    ExploreType,
    FeatureFlags,
    FilterInteractivityValues,
    FilterOperator,
    ForbiddenError,
    getDashboardFiltersForTile,
    getItemId,
    MetricType,
    normalizeEmbedJwt,
    ParameterError,
    ProjectType,
    QueryExecutionContext,
    SchedulerFormat,
    WeekDay,
    type AbilityAction,
    type AndFilterGroup,
    type AnonymousAccount,
    type AnyType,
    type CaslSubjectNames,
    type CreateEmbedJwt,
    type CustomDimension,
    type CustomSqlDimension,
    type DashboardDAO,
    type DashboardFilterInteractivityOptions,
    type DashboardFilterRule,
    type DashboardFilters,
    type DashboardParameterControl,
    type EmbedContent,
    type Explore,
    type MemberAbility,
    type ParametersValuesMap,
    type PossibleAbilities,
    type SavedChartDAO,
    type SessionUser,
} from '@lightdash/common';
import { fromJwt, getAccountWriteContext } from '../../../auth/account';
import {
    buildAccount,
    defaultSessionUser,
    defaultUserAttributes,
} from '../../../auth/account/account.mock';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { SavedSqlModel } from '../../../models/SavedSqlModel';
import { AsyncQueryService } from '../../../services/AsyncQueryService/AsyncQueryService';
import { validExplore } from '../../../services/ProjectService/ProjectService.mock';
import {
    connectionContextFromUser,
    WarehouseCredentialKind,
} from '../../../services/WarehouseClientFactory/ConnectionContext';
import type { WarehouseClientFactory } from '../../../services/WarehouseClientFactory/WarehouseClientFactory';
import { warehouseClientMock } from '../../../utils/QueryBuilder/MetricQueryBuilder.mock';
import {
    SQL_QUERY_MOCK_EXPLORER_NAME,
    SqlQueryComposer,
} from '../../../utils/QueryBuilder/SqlQueryComposer';
import { EmbedService } from './EmbedService';
import {
    EmbedServiceArgumentsMock,
    mockAccountWithoutPermission,
    mockAccountWithPermission,
    mockOrganizationUuid,
    mockProjectUuid,
    mockUserUuid,
} from './EmbedService.mock';

describe('EmbedService', () => {
    let service: EmbedService;

    beforeEach(() => {
        service = new EmbedService(EmbedServiceArgumentsMock);
        vi.clearAllMocks();
    });

    it('refuses to run a live source explore as warehouse SQL', async () => {
        const withWarehouseClient = vi.fn();
        const embedService = new EmbedService({
            ...EmbedServiceArgumentsMock,
            projectService: {
                ...EmbedServiceArgumentsMock.projectService,
                warehouseClientFactory: { withWarehouseClient },
            } as never,
        });
        await expect(
            (
                embedService as unknown as {
                    _runEmbedQuery(args: unknown): Promise<unknown>;
                }
            )._runEmbedQuery({
                projectUuid: mockProjectUuid,
                metricQuery: {},
                explore: {
                    ...validExplore,
                    type: ExploreType.API_SOURCE,
                    label: 'Charges',
                },
                queryTags: {},
                account: mockAccountWithPermission,
                timezone: 'UTC',
                useTimezoneAwareDateTrunc: false,
            }),
        ).rejects.toThrow(
            '"Charges" is a live source; its queries run on its integration, not as SQL.',
        );
        expect(withWarehouseClient).not.toHaveBeenCalled();
    });

    describe('dashboard filter execution', () => {
        const hiddenJoinedExplore: Explore = {
            ...validExplore,
            tables: {
                ...validExplore.tables,
                b: {
                    ...validExplore.tables.b,
                    dimensions: {
                        ...validExplore.tables.b.dimensions,
                        dim1: {
                            ...validExplore.tables.b.dimensions.dim1,
                            hidden: true,
                        },
                    },
                },
            },
        };
        const savedRule: DashboardFilterRule = {
            id: 'hidden-filter',
            target: { fieldId: 'b_dim1', tableName: 'stale-table-name' },
            operator: FilterOperator.EQUALS,
            values: ['saved-value'],
            label: undefined,
        };
        const dashboard = {
            uuid: 'dashboard-uuid',
            filters: {
                dimensions: [savedRule],
                metrics: [],
                tableCalculations: [],
            },
            tiles: [{ uuid: 'tile-uuid' }],
            tabs: [],
        } as unknown as DashboardDAO;
        const getAppliedDashboardFilters = (
            embedService: EmbedService,
            account: AnonymousAccount,
            overrides?: DashboardFilters,
            chartCustomDimensions?: CustomDimension[],
            dashboardToApply: DashboardDAO = dashboard,
        ) =>
            (
                embedService as unknown as {
                    _getAppliedDashboardFilters(
                        account: AnonymousAccount,
                        explore: Explore,
                        chartCustomDimensions: CustomDimension[] | undefined,
                        dashboard: DashboardDAO,
                        tileUuid: string,
                        dashboardFilters?: DashboardFilters,
                    ): Promise<DashboardFilters>;
                }
            )._getAppliedDashboardFilters(
                account,
                hiddenJoinedExplore,
                chartCustomDimensions,
                dashboardToApply,
                'tile-uuid',
                overrides,
            );

        test('applies a saved filter when its joined dimension becomes hidden', async () => {
            const account = {
                ...mockAccountWithPermission,
                embed: {
                    dashboardUuids: ['dashboard-uuid'],
                    allowAllDashboards: false,
                },
                access: { content: { dashboardUuid: 'dashboard-uuid' } },
            } as unknown as AnonymousAccount;

            await expect(
                getAppliedDashboardFilters(service, account),
            ).resolves.toEqual({
                dimensions: [savedRule],
                metrics: [],
                tableCalculations: [],
            });
        });

        test('applies an interactive override on a hidden dimension', async () => {
            const account = {
                ...mockAccountWithPermission,
                embed: {
                    dashboardUuids: ['dashboard-uuid'],
                    allowAllDashboards: false,
                },
                access: {
                    content: { dashboardUuid: 'dashboard-uuid' },
                    filtering: { enabled: FilterInteractivityValues.all },
                },
            } as unknown as AnonymousAccount;
            const overrideRule = {
                ...savedRule,
                values: ['override-value'],
            };

            await expect(
                getAppliedDashboardFilters(service, account, {
                    dimensions: [overrideRule],
                    metrics: [],
                    tableCalculations: [],
                }),
            ).resolves.toEqual({
                dimensions: [overrideRule],
                metrics: [],
                tableCalculations: [],
            });
        });

        describe('on a chart custom SQL dimension', () => {
            const customDimension: CustomSqlDimension = {
                id: 'region_group',
                name: 'Region group',
                table: 'a',
                type: CustomDimensionType.SQL,
                sql: '${a.dim1}',
                dimensionType: DimensionType.STRING,
            };
            const customRule: DashboardFilterRule = {
                id: 'custom-filter',
                target: { fieldId: 'region_group', tableName: 'a' },
                operator: FilterOperator.EQUALS,
                values: ['north'],
                label: undefined,
            };
            const customDashboard = {
                ...dashboard,
                filters: {
                    dimensions: [customRule],
                    metrics: [],
                    tableCalculations: [],
                },
            } as unknown as DashboardDAO;
            const account = {
                ...mockAccountWithPermission,
                embed: {
                    dashboardUuids: ['dashboard-uuid'],
                    allowAllDashboards: false,
                },
                access: { content: { dashboardUuid: 'dashboard-uuid' } },
            } as unknown as AnonymousAccount;

            test('applies to a tile whose chart defines the dimension', async () => {
                const applied = await getAppliedDashboardFilters(
                    service,
                    account,
                    undefined,
                    [customDimension],
                    customDashboard,
                );
                expect(applied.dimensions).toEqual([customRule]);
            });

            test('is dropped for a tile whose chart lacks the dimension', async () => {
                const applied = await getAppliedDashboardFilters(
                    service,
                    account,
                    undefined,
                    [],
                    customDashboard,
                );
                expect(applied.dimensions).toEqual([]);
            });
        });
    });

    describe('embedded chart tile filters', () => {
        const addedSourceRule: DashboardFilterRule = {
            id: 'payments-filter',
            target: { fieldId: 'payments_status', tableName: 'payments' },
            operator: FilterOperator.EQUALS,
            values: ['paid'],
            label: undefined,
        };
        const filters: DashboardFilters = {
            dimensions: [addedSourceRule],
            metrics: [],
            tableCalculations: [],
        };

        // The executor resolves them against the saved filters and each source's explore
        test.each([
            ['merged', { queries: {} }],
            ['plain', null],
        ])(
            "a %s tile's request filters reach the executor with the dashboard they apply to",
            async (_, merge) => {
                const execute = vi.fn().mockResolvedValue({});
                const embedService = new EmbedService({
                    ...EmbedServiceArgumentsMock,
                    analytics: { trackAccount: vi.fn() },
                    dashboardModel: {
                        getByIdOrSlug: vi.fn().mockResolvedValue({
                            uuid: 'dashboard-uuid',
                            filters,
                            tabs: [],
                            tiles: [
                                {
                                    uuid: 'tile-uuid',
                                    type: DashboardTileTypes.SAVED_CHART,
                                    properties: {
                                        savedChartUuid: 'chart-uuid',
                                    },
                                },
                            ],
                        }),
                    },
                    savedChartModel: {
                        get: vi.fn().mockResolvedValue({
                            uuid: 'chart-uuid',
                            organizationUuid: 'org-uuid',
                            tableName: validExplore.name,
                            metricQuery: { customDimensions: [] },
                            merge,
                        }),
                    },
                    projectModel: {
                        getExploreFromCache: vi
                            .fn()
                            .mockResolvedValue(validExplore),
                    },
                    projectService: {
                        isTimezoneSupportEnabled: vi
                            .fn()
                            .mockResolvedValue(false),
                        projectParametersModel: {
                            find: vi.fn().mockResolvedValue([]),
                        },
                    },
                    asyncQueryService: {
                        executeAsyncDashboardChartQuery: execute,
                        redactFieldsSqlForResponse: (
                            _account: unknown,
                            _projectUuid: string,
                            results: unknown,
                        ) => results,
                    },
                } as unknown as ConstructorParameters<typeof EmbedService>[0]);
                // Access gates are covered elsewhere
                const gates = embedService as AnyType;
                vi.spyOn(gates, 'isFeatureEnabled').mockResolvedValue(
                    undefined,
                );
                vi.spyOn(
                    gates,
                    '_permissionsGetChartAndResults',
                ).mockResolvedValue(undefined);

                await embedService.executeAsyncDashboardTileQuery({
                    account: {
                        ...mockAccountWithPermission,
                        embed: {
                            dashboardUuids: ['dashboard-uuid'],
                            allowAllDashboards: false,
                        },
                        access: {
                            content: { dashboardUuid: 'dashboard-uuid' },
                        },
                    } as unknown as AnonymousAccount,
                    projectUuid: 'project-uuid',
                    tileUuid: 'tile-uuid',
                    dashboardFilters: filters,
                    dashboardSorts: [],
                });

                expect(execute.mock.calls[0][0]).toMatchObject({
                    dashboardFilters: filters,
                    preloadedDashboard: { uuid: 'dashboard-uuid', filters },
                });
            },
        );
    });

    describe('embedded dashboard SQL chart filters', () => {
        const tileUuid = 'sql-tile';
        const tabUuid = 'sales-tab';
        const emptyFilters: DashboardFilters = {
            dimensions: [],
            metrics: [],
            tableCalculations: [],
        };
        const sqlFilter = (
            field: string,
            value: string,
        ): DashboardFilterRule => ({
            id: field,
            target: { fieldId: `sales_${field}`, tableName: 'sales' },
            operator: FilterOperator.EQUALS,
            values: [value],
            label: undefined,
            tileTargets: {
                [tileUuid]: {
                    fieldId: field,
                    tableName: SQL_QUERY_MOCK_EXPLORER_NAME,
                    isSqlColumn: true,
                    fallbackType: DimensionType.STRING,
                },
            },
        });
        const lockedFilter = {
            ...sqlFilter('region', 'North'),
            lockedTabUuids: [tabUuid],
        };
        const editableFilter = sqlFilter('category', 'Hardware');
        const savedFilters = {
            ...emptyFilters,
            dimensions: [lockedFilter, editableFilter],
        };

        const getQueryFilters = async (
            enabled: FilterInteractivityValues,
            dashboardFilters: DashboardFilters,
            {
                embeddedRoute = false,
                requestedTileUuid = tileUuid,
                storedFilters = savedFilters,
                writeActor,
                dashboardSpace = 'space',
            }: {
                // A token that names 'space' as its write space, and what its actor may view
                writeActor?: 'viewer' | 'editor' | 'noAccess';
                dashboardSpace?: string;
                embeddedRoute?: boolean;
                requestedTileUuid?: string;
                storedFilters?: DashboardFilters;
            } = {},
        ) => {
            const jwtAccount = buildAccount({ accountType: 'jwt' });
            const account = {
                ...jwtAccount,
                access: {
                    ...jwtAccount.access,
                    filtering: { enabled },
                },
            };
            if (writeActor) {
                const actorAbility = new AbilityBuilder<MemberAbility>(Ability);
                if (writeActor !== 'noAccess') {
                    actorAbility.can('view', 'SavedChart');
                    actorAbility.can('view', 'Dashboard');
                }
                if (writeActor === 'editor') {
                    actorAbility.can('update', 'Dashboard');
                }
                Object.assign(account, {
                    embedWriteUser: {
                        userUuid: 'actor',
                        ability: actorAbility.build(),
                    },
                    authentication: {
                        ...jwtAccount.authentication,
                        data: {
                            ...jwtAccount.authentication.data,
                            writeActions: { spaceUuid: 'space' },
                        },
                    },
                });
            }
            const dashboardUuid = 'test-dashboard-uuid';
            const savedSqlUuid = 'sql-chart';
            const dashboardModel = {
                getByIdOrSlug: vi.fn().mockResolvedValue({
                    uuid: dashboardUuid,
                    name: 'Sales',
                    projectUuid: mockProjectUuid,
                    spaceUuid: dashboardSpace,
                    organizationUuid: mockOrganizationUuid,
                    filters: storedFilters,
                    tabs: [{ uuid: tabUuid }],
                    tiles: [
                        {
                            uuid: tileUuid,
                            tabUuid,
                            type: DashboardTileTypes.SQL_CHART,
                            properties: { savedSqlUuid },
                        },
                    ],
                }),
                getDashboardParameterStateByIdOrSlug: vi
                    .fn()
                    .mockResolvedValue({}),
            };
            const permissionsService = {
                checkEmbedSqlChartPermissions: vi.fn(),
            };
            const queryService = new AsyncQueryService({
                ...EmbedServiceArgumentsMock,
                dashboardModel,
                permissionsService,
                spacePermissionService: {
                    resolveAccess: vi.fn().mockResolvedValue({
                        inheritsFromOrgOrProject: true,
                        access: [],
                    }),
                },
                projectModel: {
                    findExploreContainingTable: vi.fn().mockResolvedValue(null),
                },
                savedSqlModel: {
                    getByUuid: vi.fn().mockResolvedValue({
                        savedSqlUuid,
                        organization: {
                            organizationUuid: mockOrganizationUuid,
                        },
                        project: { projectUuid: mockProjectUuid },
                        space: { uuid: 'space' },
                    }),
                },
                projectParametersModel: { find: vi.fn().mockResolvedValue([]) },
            } as unknown as ConstructorParameters<typeof AsyncQueryService>[0]);
            const prepareQuery = vi.fn(
                async (_args: { dashboardFilters: DashboardFilters }) => ({}),
            );
            Object.assign(queryService, {
                prepareSqlChartAsyncQueryArgs: prepareQuery,
            });
            vi.spyOn(queryService, 'combineParameters').mockResolvedValue({});
            queryService['executeAsyncQuery'] = vi
                .fn<AsyncQueryService['executeAsyncQuery']>()
                .mockResolvedValue({
                    queryUuid: 'query',
                    cacheMetadata: { cacheHit: false },
                });
            const queryArgs = {
                account,
                projectUuid: mockProjectUuid,
                tileUuid: requestedTileUuid,
                dashboardFilters,
                dashboardSorts: [],
            };
            if (embeddedRoute) {
                const embedService = new EmbedService({
                    ...EmbedServiceArgumentsMock,
                    analytics: { trackAccount: vi.fn() },
                    embedModel: { get: vi.fn().mockResolvedValue({}) },
                    dashboardModel,
                    permissionsService,
                    asyncQueryService: queryService,
                } as unknown as ConstructorParameters<typeof EmbedService>[0]);
                await embedService.executeAsyncDashboardSqlChartTileQuery(
                    queryArgs,
                );
            } else {
                await queryService.executeAsyncDashboardSqlChartQuery({
                    ...queryArgs,
                    dashboardUuid,
                    savedSqlUuid,
                    context: QueryExecutionContext.EMBED,
                });
            }
            if (!writeActor) {
                expect(dashboardModel.getByIdOrSlug).toHaveBeenCalledTimes(1);
            }
            expect(prepareQuery).toHaveBeenCalledTimes(1);
            return prepareQuery.mock.calls[0][0].dashboardFilters;
        };

        it.each([
            emptyFilters,
            {
                ...emptyFilters,
                dimensions: [sqlFilter('category', 'Supplies')],
            },
        ])(
            'applies the mapped saved filters when interactivity is disabled (case %$)',
            async (requestFilters) => {
                const dashboardFilters = await getQueryFilters(
                    FilterInteractivityValues.none,
                    requestFilters,
                    { embeddedRoute: true },
                );
                expect(dashboardFilters).toEqual(
                    getDashboardFiltersForTile(tileUuid, savedFilters),
                );
                const composer = new SqlQueryComposer({
                    userSql: `SELECT * FROM (VALUES ('North', 'Hardware'), ('South', 'Hardware'), ('North', 'Supplies')) AS sales(region, category)`,
                    columns: [
                        { name: 'region', type: DimensionType.STRING },
                        { name: 'category', type: DimensionType.STRING },
                    ],
                    warehouseClient: warehouseClientMock,
                    pivotConfiguration: undefined,
                    limit: undefined,
                    parameters: undefined,
                    dashboardFilters,
                    tileUuid,
                    dashboardSorts: undefined,
                });
                const { query } = composer.compile();
                expect(query).toContain('("region") IN (\'North\')');
                expect(query).toContain('("category") IN (\'Hardware\')');
                const instance = await DuckDBInstance.create(':memory:', {
                    threads: '1',
                });
                const db = await instance.connect();
                try {
                    const rows = await db.runAndReadAll(query);
                    expect(rows.getRowObjectsJson()).toEqual([
                        { region: 'North', category: 'Hardware' },
                    ]);
                } finally {
                    db.closeSync();
                    instance.closeSync();
                }
            },
        );

        it('keeps the tab lock and applies an interactive filter change', async () => {
            const refinement = sqlFilter('category', 'Supplies');
            await expect(
                getQueryFilters(FilterInteractivityValues.all, {
                    ...emptyFilters,
                    dimensions: [sqlFilter('region', 'South'), refinement],
                }),
            ).resolves.toEqual(
                getDashboardFiltersForTile(tileUuid, {
                    ...emptyFilters,
                    dimensions: [lockedFilter, refinement],
                }),
            );
        });

        it('lets an interactive snapshot clear an unlocked filter', async () => {
            await expect(
                getQueryFilters(FilterInteractivityValues.all, emptyFilters),
            ).resolves.toEqual(
                getDashboardFiltersForTile(tileUuid, {
                    ...emptyFilters,
                    dimensions: [lockedFilter],
                }),
            );
        });

        it('uses the single matching tile when an internal caller omits its ID', async () => {
            await expect(
                getQueryFilters(FilterInteractivityValues.none, emptyFilters, {
                    requestedTileUuid: '',
                }),
            ).resolves.toEqual(
                getDashboardFiltersForTile(tileUuid, savedFilters),
            );
        });

        it('keeps an empty dashboard unfiltered when interactivity is disabled', async () => {
            await expect(
                getQueryFilters(
                    FilterInteractivityValues.none,
                    { ...emptyFilters, dimensions: [editableFilter] },
                    { storedFilters: emptyFilters },
                ),
            ).resolves.toEqual(emptyFilters);
        });

        it('rejects a tile that does not show the SQL chart on an unfiltered dashboard', async () => {
            await expect(
                getQueryFilters(FilterInteractivityValues.none, emptyFilters, {
                    requestedTileUuid: 'legacy-tile',
                    storedFilters: emptyFilters,
                }),
            ).rejects.toThrow(ParameterError);
        });

        describe('with a write space that holds the SQL chart', () => {
            const tileFilters = getDashboardFiltersForTile(
                tileUuid,
                savedFilters,
            );

            it.each([
                ['in the write space', 'space', false],
                ['outside the write space', 'other-space', false],
                ['on the embed route', 'space', true],
            ])(
                'applies the saved filters for a dashboard %s',
                async (_name, dashboardSpace, embeddedRoute) => {
                    await expect(
                        getQueryFilters(
                            FilterInteractivityValues.none,
                            emptyFilters,
                            {
                                writeActor: 'viewer',
                                dashboardSpace,
                                embeddedRoute,
                            },
                        ),
                    ).resolves.toEqual(tileFilters);
                },
            );

            it('keeps the tab lock when the request overrides it', async () => {
                await expect(
                    getQueryFilters(
                        FilterInteractivityValues.all,
                        {
                            ...emptyFilters,
                            dimensions: [sqlFilter('region', 'South')],
                        },
                        { writeActor: 'viewer' },
                    ),
                ).resolves.toEqual(
                    getDashboardFiltersForTile(tileUuid, {
                        ...emptyFilters,
                        dimensions: [lockedFilter],
                    }),
                );
            });

            it.each([
                ['an actor that can only view', 'viewer', 'space'],
                ['a dashboard outside the write space', 'editor', 'other'],
            ] as const)(
                'rejects an unsaved tile for %s',
                async (_name, writeActor, dashboardSpace) => {
                    await expect(
                        getQueryFilters(
                            FilterInteractivityValues.none,
                            emptyFilters,
                            {
                                writeActor,
                                dashboardSpace,
                                requestedTileUuid: 'new-tile',
                            },
                        ),
                    ).rejects.toThrow(ParameterError);
                },
            );

            it('lets an actor that can edit the dashboard preview an unsaved tile', async () => {
                await expect(
                    getQueryFilters(
                        FilterInteractivityValues.none,
                        emptyFilters,
                        { writeActor: 'editor', requestedTileUuid: 'new-tile' },
                    ),
                ).resolves.toEqual(emptyFilters);
            });

            it('applies the saved filters to a saved tile for an actor that can edit', async () => {
                await expect(
                    getQueryFilters(
                        FilterInteractivityValues.none,
                        emptyFilters,
                        { writeActor: 'editor' },
                    ),
                ).resolves.toEqual(tileFilters);
            });

            it('rejects an actor that cannot view the chart', async () => {
                await expect(
                    getQueryFilters(
                        FilterInteractivityValues.none,
                        emptyFilters,
                        { writeActor: 'noAccess' },
                    ),
                ).rejects.toThrow(ForbiddenError);
            });
        });
    });

    describe('saved chart parameters', () => {
        const chart = {
            uuid: 'chart-uuid',
            parameters: { status: 'Cancelled' },
        } as unknown as SavedChartDAO;
        const valueType = { type: 'string', multiple: false } as const;
        // Sales sets every tile but tile-3; ops takes tile-2
        const sharedStatusControls: DashboardParameterControl[] = [
            {
                id: 'sales',
                label: 'Sales',
                value: 'Shipped',
                valueType,
                parameters: { status: { except: ['tile-2', 'tile-3'] } },
            },
            {
                id: 'ops',
                label: 'Ops',
                value: 'Returned',
                valueType,
                parameters: { status: { only: ['tile-2'] } },
            },
        ];
        const buildService = ({
            parameterControls,
        }: {
            parameterControls?: DashboardParameterControl[];
        } = {}) => {
            const resolveDashboardTileParameters = vi
                .fn()
                .mockResolvedValue({ status: 'resolved' });
            const combineParameters = vi
                .fn()
                .mockResolvedValue({ status: 'combined' });
            const embedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                dashboardModel: {
                    getByIdOrSlug: vi.fn().mockResolvedValue({
                        uuid: 'dashboard-uuid',
                        organizationUuid: 'org-uuid',
                        config: {
                            isDateZoomDisabled: false,
                            parameterControls,
                        },
                        parameters: {
                            status: {
                                parameterName: 'status',
                                value: 'Shipped',
                            },
                            region: { parameterName: 'region', value: 'EU' },
                        },
                    }),
                },
                projectService: {
                    resolveDashboardTileParameters,
                    combineParameters,
                    projectParametersModel: {
                        find: vi.fn().mockResolvedValue([]),
                    },
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);
            const combine = (
                tileUuid: string | null,
                excludedParameterKeys?: string[],
            ) =>
                (
                    embedService as unknown as {
                        _combineSavedChartParameters(args: {
                            projectUuid: string;
                            explore: Explore;
                            chart: SavedChartDAO;
                            dashboardTile: {
                                dashboardUuid: string;
                                tileUuid: string;
                            } | null;
                            acceptedUserParameters: ParametersValuesMap;
                            excludedParameterKeys: string[] | undefined;
                        }): Promise<ParametersValuesMap>;
                    }
                )._combineSavedChartParameters({
                    projectUuid: mockProjectUuid,
                    explore: validExplore,
                    chart,
                    dashboardTile:
                        tileUuid === null
                            ? null
                            : { dashboardUuid: 'dashboard-uuid', tileUuid },
                    acceptedUserParameters: { region: 'US' },
                    excludedParameterKeys,
                });
            return {
                combine,
                resolveDashboardTileParameters,
                combineParameters,
            };
        };

        test('a dashboard tile resolves its chart values against the dashboard', async () => {
            const { combine, resolveDashboardTileParameters } = buildService();

            await expect(combine('tile-1')).resolves.toEqual({
                status: 'resolved',
            });
            expect(resolveDashboardTileParameters).toHaveBeenCalledWith({
                projectUuid: mockProjectUuid,
                explore: validExplore,
                dashboardValues: { status: 'Shipped', region: 'US' },
                chartSavedValues: { status: 'Cancelled' },
                excludedKeys: [],
                preloadedProjectParameters: null,
            });
        });

        test('saved controls set each tile with its own control', async () => {
            const { combine, resolveDashboardTileParameters } = buildService({
                parameterControls: sharedStatusControls,
            });

            await combine('tile-2');
            await combine('tile-3');
            expect(resolveDashboardTileParameters).toHaveBeenNthCalledWith(
                1,
                expect.objectContaining({
                    dashboardValues: { status: 'Returned', region: 'US' },
                    excludedKeys: [],
                }),
            );
            expect(resolveDashboardTileParameters).toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({
                    dashboardValues: { region: 'US' },
                    excludedKeys: ['status'],
                }),
            );
        });

        test('a legacy dashboard uses the viewer exclusions', async () => {
            const { combine, resolveDashboardTileParameters } = buildService();
            await combine('tile-3', ['status']);
            expect(resolveDashboardTileParameters).toHaveBeenCalledWith(
                expect.objectContaining({
                    dashboardValues: { region: 'US' },
                    excludedKeys: ['status'],
                }),
            );
        });

        test("the viewer's per-tile resolution stands as sent, so a tile the control excludes takes the viewer's value", async () => {
            const { combine, resolveDashboardTileParameters } = buildService({
                parameterControls: sharedStatusControls,
            });

            await combine('tile-3', []);
            expect(resolveDashboardTileParameters).toHaveBeenCalledWith(
                expect.objectContaining({
                    dashboardValues: { region: 'US' },
                    excludedKeys: [],
                }),
            );
        });

        test('a chart embed keeps the request values over the fallback chain', async () => {
            const {
                combine,
                combineParameters,
                resolveDashboardTileParameters,
            } = buildService();

            await expect(combine(null)).resolves.toEqual({
                status: 'combined',
            });
            expect(combineParameters).toHaveBeenCalledWith(
                mockProjectUuid,
                validExplore,
                { region: 'US' },
                {},
            );
            expect(resolveDashboardTileParameters).not.toHaveBeenCalled();
        });
    });

    describe("the viewer's per-tile parameter resolution", () => {
        const gate = (parametersEnabled: boolean, keys: string[] | undefined) =>
            (
                EmbedService as unknown as {
                    getGatedExcludedKeys(
                        account: unknown,
                        keys: string[] | undefined,
                    ): string[] | undefined;
                }
            ).getGatedExcludedKeys(
                { access: { parameters: { enabled: parametersEnabled } } },
                keys,
            );

        test('is kept with parameter interactivity on', () => {
            expect(gate(true, ['status'])).toEqual(['status']);
            expect(gate(true, undefined)).toBeUndefined();
        });

        test('is dropped with parameter interactivity off', () => {
            expect(gate(false, ['status'])).toBeUndefined();
        });

        test('is dropped when the token limits which parameters the viewer may change', () => {
            const gateLimited = (
                EmbedService as unknown as {
                    getGatedExcludedKeys(
                        account: unknown,
                        keys: string[] | undefined,
                    ): string[] | undefined;
                }
            ).getGatedExcludedKeys(
                {
                    access: {
                        parameters: {
                            enabled: true,
                            allowedParameters: ['status'],
                        },
                    },
                },
                ['status'],
            );
            expect(gateLimited).toBeUndefined();
        });
    });

    describe('dashboard available filters hidden fields', () => {
        const embedAccount = (enabled: FilterInteractivityValues | false) =>
            ({
                ...mockAccountWithPermission,
                embed: {
                    dashboardUuids: ['dashboard-uuid'],
                    allowAllDashboards: false,
                },
                access: {
                    content: { dashboardUuid: 'dashboard-uuid' },
                    filtering: { enabled },
                },
            }) as unknown as AnonymousAccount;

        test('returns hidden ids referenced by the embedded dashboard saved filters', async () => {
            const explore: Explore = {
                ...validExplore,
                tables: {
                    ...validExplore.tables,
                    a: {
                        ...validExplore.tables.a,
                        metrics: {
                            met1: {
                                ...validExplore.tables.a.metrics.met1,
                                hidden: true,
                            },
                        },
                    },
                    b: {
                        ...validExplore.tables.b,
                        dimensions: {
                            ...validExplore.tables.b.dimensions,
                            dim1: {
                                ...validExplore.tables.b.dimensions.dim1,
                                hidden: true,
                            },
                        },
                    },
                },
            };
            const chart = {
                uuid: 'chart-uuid',
                tableName: explore.name,
                exploreNames: [explore.name],
                projectUuid: mockProjectUuid,
                spaceUuid: 'space-uuid',
            };
            const savedRule = (
                id: string,
                fieldId: string,
            ): DashboardFilterRule => ({
                id,
                target: { fieldId, tableName: 'stale-table-name' },
                operator: FilterOperator.EQUALS,
                values: ['x'],
                label: undefined,
            });
            const getByIdOrSlug = vi.fn().mockResolvedValue({
                uuid: 'dashboard-uuid',
                filters: {
                    dimensions: [
                        savedRule('hidden', 'b_dim1'),
                        savedRule('visible', 'a_dim1'),
                    ],
                    metrics: [],
                    tableCalculations: [],
                },
            });
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                dashboardModel: { getByIdOrSlug },
                savedChartModel: {
                    getInfoForAvailableFilters: vi
                        .fn()
                        .mockResolvedValue([chart]),
                },
                projectModel: {
                    getExploreFromCache: vi.fn().mockResolvedValue(explore),
                },
                projectService: {
                    getFilterableDimensionsForExplore: vi
                        .fn()
                        .mockResolvedValue([explore.tables.a.dimensions.dim1]),
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);

            const result =
                await scopedService.getAvailableFiltersForSavedQueries(
                    mockProjectUuid,
                    embedAccount(FilterInteractivityValues.all),
                    [{ savedChartUuid: chart.uuid, tileUuid: 'tile-uuid' }],
                    false,
                );

            expect(result.hiddenFilterableFieldIds).toEqual(['b_dim1']);
            expect(getByIdOrSlug).toHaveBeenCalledWith('dashboard-uuid', {
                projectUuid: mockProjectUuid,
            });
        });

        test.each([false, true])(
            'offers the custom SQL dimensions of each tile chart (SQL redacted: %s)',
            async (redactSql) => {
                const customDimension: CustomSqlDimension = {
                    id: 'region_group',
                    name: 'Region group',
                    table: 'a',
                    type: CustomDimensionType.SQL,
                    sql: '${a.dim1}',
                    dimensionType: DimensionType.STRING,
                };
                const charts = [[customDimension], []].map(
                    (customSqlDimensions, index) => ({
                        uuid: `chart-${index}`,
                        tableName: validExplore.name,
                        exploreNames: [validExplore.name],
                        projectUuid: mockProjectUuid,
                        spaceUuid: 'space-uuid',
                        customSqlDimensions,
                    }),
                );
                const scopedService = new EmbedService({
                    ...EmbedServiceArgumentsMock,
                    savedChartModel: {
                        getInfoForAvailableFilters: vi
                            .fn()
                            .mockResolvedValue(charts),
                    },
                    projectModel: {
                        getExploreFromCache: vi
                            .fn()
                            .mockResolvedValue(validExplore),
                    },
                    projectService: {
                        getFilterableDimensionsForExplore: vi
                            .fn()
                            .mockResolvedValue([]),
                    },
                } as unknown as ConstructorParameters<typeof EmbedService>[0]);
                vi.spyOn(
                    scopedService as unknown as {
                        cannotViewEmbedCompiledSql: () => boolean;
                    },
                    'cannotViewEmbedCompiledSql',
                ).mockReturnValue(redactSql);

                const result =
                    await scopedService.getAvailableFiltersForSavedQueries(
                        mockProjectUuid,
                        embedAccount(FilterInteractivityValues.all),
                        charts.map((chart, index) => ({
                            savedChartUuid: chart.uuid,
                            tileUuid: `tile-${index}`,
                        })),
                        false,
                    );

                expect(result.allFilterableCustomDimensions).toEqual([
                    redactSql
                        ? { ...customDimension, sql: '' }
                        : customDimension,
                ]);
                expect(result.savedQueryCustomDimensionFilters).toEqual({
                    'tile-0': [0],
                });
            },
        );

        test('keeps per-explore week boundaries and resolves duplicate charts once', async () => {
            const charts = ['native', 'upload', 'upload'].map(
                (tableName, index) => ({
                    uuid: `chart-${index}`,
                    tableName,
                    exploreNames: [tableName],
                    projectUuid: mockProjectUuid,
                    spaceUuid: 'space-uuid',
                }),
            );
            const getFilterableDimensionsForExplore = vi.fn(
                async (_projectUuid: string, explore: Explore) => [
                    {
                        ...validExplore.tables.a.dimensions.dim1,
                        filterStartOfWeek:
                            explore.name === 'native'
                                ? WeekDay.SUNDAY
                                : WeekDay.MONDAY,
                    },
                ],
            );
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                savedChartModel: {
                    getInfoForAvailableFilters: vi
                        .fn()
                        .mockResolvedValue(charts),
                },
                projectModel: {
                    getExploreFromCache: vi.fn(
                        async (_projectUuid: string, name: string) => ({
                            ...validExplore,
                            name,
                        }),
                    ),
                },
                projectService: { getFilterableDimensionsForExplore },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);

            const result =
                await scopedService.getAvailableFiltersForSavedQueries(
                    mockProjectUuid,
                    embedAccount(FilterInteractivityValues.all),
                    charts.map((chart, index) => ({
                        savedChartUuid: chart.uuid,
                        tileUuid: `tile-${index}`,
                    })),
                    false,
                );

            expect(
                result.allFilterableFields.map(
                    (field) => field.filterStartOfWeek,
                ),
            ).toEqual([WeekDay.SUNDAY, WeekDay.MONDAY]);
            expect(result.savedQueryFilters).toEqual({
                'tile-0': [0],
                'tile-1': [1],
                'tile-2': [1],
            });
            expect(getFilterableDimensionsForExplore).toHaveBeenCalledTimes(2);
        });

        test('offers a merged tile the fields of every query it merges', async () => {
            const chart = {
                uuid: 'merged-chart',
                tableName: 'orders',
                exploreNames: ['orders', 'payments'],
                projectUuid: mockProjectUuid,
                spaceUuid: 'space-uuid',
            };
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                savedChartModel: {
                    getInfoForAvailableFilters: vi
                        .fn()
                        .mockResolvedValue([chart]),
                },
                projectModel: {
                    getExploreFromCache: vi.fn(
                        async (_projectUuid: string, name: string) => ({
                            ...validExplore,
                            name,
                        }),
                    ),
                },
                projectService: {
                    getFilterableDimensionsForExplore: vi.fn(
                        async (_projectUuid: string, explore: Explore) => [
                            {
                                ...validExplore.tables.a.dimensions.dim1,
                                table: explore.name,
                            },
                        ],
                    ),
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);

            const result =
                await scopedService.getAvailableFiltersForSavedQueries(
                    mockProjectUuid,
                    embedAccount(FilterInteractivityValues.all),
                    [{ savedChartUuid: chart.uuid, tileUuid: 'tile-uuid' }],
                    false,
                );

            expect(result.allFilterableFields.map(getItemId)).toEqual([
                'orders_dim1',
                'payments_dim1',
            ]);
            expect(result.savedQueryFilters).toEqual({ 'tile-uuid': [0, 1] });
        });

        test("limits merged sources' hidden ids to those saved filters use", async () => {
            const withHidden = (name: string): Explore => ({
                ...validExplore,
                name,
                tables: {
                    ...validExplore.tables,
                    b: {
                        ...validExplore.tables.b,
                        dimensions: {
                            dim1: {
                                ...validExplore.tables.b.dimensions.dim1,
                                hidden: true,
                            },
                            secret: {
                                ...validExplore.tables.b.dimensions.dim1,
                                name: 'secret',
                                hidden: true,
                            },
                        },
                    },
                },
            });
            const chart = {
                uuid: 'merged-chart',
                tableName: 'orders',
                exploreNames: ['orders', 'payments'],
                projectUuid: mockProjectUuid,
                spaceUuid: 'space-uuid',
                mergeSources: {
                    sources: [
                        { id: 'orders', exploreName: 'orders' },
                        { id: 'payments', exploreName: 'payments' },
                    ],
                    joinKey: [],
                },
            };
            const getByIdOrSlug = vi.fn().mockResolvedValue({
                uuid: 'dashboard-uuid',
                filters: {
                    dimensions: [
                        {
                            id: 'status',
                            target: { fieldId: 'a_dim1', tableName: 'a' },
                            operator: FilterOperator.EQUALS,
                            values: ['x'],
                            tileTargets: {
                                'tile-uuid': {
                                    fieldId: 'a_dim1',
                                    tableName: 'a',
                                    sources: {
                                        payments: {
                                            fieldId: 'b_dim1',
                                            tableName: 'b',
                                        },
                                    },
                                },
                            },
                        },
                    ],
                    metrics: [],
                    tableCalculations: [],
                },
            });
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                dashboardModel: { getByIdOrSlug },
                savedChartModel: {
                    getInfoForAvailableFilters: vi
                        .fn()
                        .mockResolvedValue([chart]),
                },
                projectModel: {
                    getExploreFromCache: vi.fn(
                        async (_projectUuid: string, name: string) =>
                            withHidden(name),
                    ),
                },
                projectService: {
                    getFilterableDimensionsForExplore: vi
                        .fn()
                        .mockResolvedValue([
                            validExplore.tables.a.dimensions.dim1,
                        ]),
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);

            const result =
                await scopedService.getAvailableFiltersForSavedQueries(
                    mockProjectUuid,
                    embedAccount(FilterInteractivityValues.all),
                    [{ savedChartUuid: chart.uuid, tileUuid: 'tile-uuid' }],
                    false,
                );

            const [, payments] = result.sourcesByTile?.['tile-uuid'] ?? [];
            expect(payments.hiddenExecutableFieldIds).toContain('b_dim1');
            expect(payments.hiddenExecutableFieldIds).not.toContain('b_secret');
        });

        test('returns no hidden ids when filter interactivity is off', async () => {
            const result = await service.getAvailableFiltersForSavedQueries(
                mockProjectUuid,
                embedAccount(false),
                [],
            );

            expect(result.hiddenFilterableFieldIds).toEqual([]);
        });
    });

    test.each([undefined, 'default', 'roles'] as const)(
        'dashboard response permissions in %s mode',
        async (permissionsMode) => {
            const fields = [
                'canExportCsv',
                'canExportDashboardCsv',
                'canExportImages',
                'canExportPagePdf',
                'canDateZoom',
                'canExplore',
                'canViewUnderlyingData',
                'canViewDataApps',
            ] as const;
            const dashboard = {
                uuid: 'dashboard',
                projectUuid: mockProjectUuid,
                organizationUuid: mockOrganizationUuid,
                tiles: [],
            };
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                embedModel: {
                    get: vi
                        .fn()
                        .mockResolvedValue({ allowAllDashboards: true }),
                },
                dashboardModel: {
                    getByIdOrSlug: vi.fn().mockResolvedValue(dashboard),
                },
                savedChartModel: {
                    resolveColorPalette: vi
                        .fn()
                        .mockResolvedValue({ colors: [], darkColors: null }),
                },
                analytics: { trackAccount: vi.fn() },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);
            await Promise.all(
                [undefined, false, true].flatMap((flag) =>
                    [false, true].map(async (granted) => {
                        const builder = new AbilityBuilder<MemberAbility>(
                            Ability,
                        );
                        if (granted)
                            builder.can(
                                'view',
                                [
                                    'EmbedCsvExport',
                                    'EmbedDashboardCsvExport',
                                    'EmbedImageExport',
                                    'EmbedPagePdfExport',
                                    'EmbedDateZoom',
                                    'EmbedExplore',
                                    'EmbedUnderlyingData',
                                    'EmbedDataApps',
                                ],
                                { projectUuid: mockProjectUuid },
                            );
                        const account = {
                            embed: {
                                dashboardUuids: [],
                                allowAllDashboards: true,
                                user: null,
                            },
                            ...mockAccountWithPermission,
                            authentication: {
                                type: 'jwt',
                                source: 'token',
                                data: {
                                    content: {
                                        type: 'dashboard',
                                        dashboardUuid: 'dashboard',
                                        ...Object.fromEntries(
                                            fields.map((field) => [
                                                field,
                                                flag,
                                            ]),
                                        ),
                                    },
                                    writeActions: {
                                        userUuid: mockUserUuid,
                                        spaceUuid: 'space',
                                        permissionsMode,
                                    },
                                },
                            },
                            access: { content: { dashboardUuid: 'dashboard' } },
                            user: {
                                ...mockAccountWithPermission.user,
                                ability: builder.build(),
                            },
                        } as unknown as AnonymousAccount;
                        const embedBuilder = new AbilityBuilder<MemberAbility>(
                            Ability,
                        );
                        applyEmbedScopeAbilities({
                            embedUser: account.authentication.data,
                            embed: {
                                projectUuid: mockProjectUuid,
                                organization: {
                                    organizationUuid: mockOrganizationUuid,
                                    name: 'Test',
                                },
                            },
                            embedWriteUserAbility: builder.build(),
                            builder: embedBuilder,
                        });
                        account.user.ability = embedBuilder.build();
                        const result = await scopedService.getDashboard(
                            mockProjectUuid,
                            account,
                        );
                        for (const field of fields) {
                            // An unset canExplore must not fall back to the
                            // view:Explore that canViewDataApps grants.
                            const unsetDefault = {
                                canExportPagePdf: true,
                                canExplore: false,
                            }[field as string];
                            const jwtPermission = flag ?? unsetDefault;
                            const expected =
                                permissionsMode === 'roles'
                                    ? granted
                                    : jwtPermission;
                            expect(result[field]).toBe(expected);
                        }
                    }),
                ),
            );
        },
    );

    test('a data apps token without canExplore is not given Explore', async () => {
        const embedUser: CreateEmbedJwt = {
            content: {
                type: 'dashboard',
                dashboardUuid: 'dashboard',
                canViewDataApps: true,
            },
        };
        const content: EmbedContent = {
            type: 'dashboard',
            dashboardUuid: 'dashboard',
            chartUuids: [],
            explores: [],
        };
        const builder = new AbilityBuilder<MemberAbility>(Ability);
        applyEmbeddedAbility(
            embedUser,
            content,
            {
                projectUuid: mockProjectUuid,
                organization: {
                    organizationUuid: mockOrganizationUuid,
                    name: 'Test',
                },
            } as never,
            'external-id',
            builder,
        );
        const ability = builder.build();
        // Data apps need view:Explore to run their queries
        expect(
            ability.can(
                'view',
                subject('Explore', {
                    organizationUuid: mockOrganizationUuid,
                    projectUuid: mockProjectUuid,
                }),
            ),
        ).toBe(true);
        const scopedService = new EmbedService({
            ...EmbedServiceArgumentsMock,
            embedModel: {
                get: vi.fn().mockResolvedValue({ allowAllDashboards: true }),
            },
            dashboardModel: {
                getByIdOrSlug: vi.fn().mockResolvedValue({
                    uuid: 'dashboard',
                    projectUuid: mockProjectUuid,
                    organizationUuid: mockOrganizationUuid,
                    tiles: [],
                }),
            },
            savedChartModel: {
                resolveColorPalette: vi
                    .fn()
                    .mockResolvedValue({ colors: [], darkColors: null }),
            },
            analytics: { trackAccount: vi.fn() },
        } as unknown as ConstructorParameters<typeof EmbedService>[0]);
        const account = {
            ...mockAccountWithPermission,
            embed: {
                dashboardUuids: [],
                allowAllDashboards: true,
                user: null,
            },
            authentication: { type: 'jwt', source: 'token', data: embedUser },
            access: { content },
            user: { ...mockAccountWithPermission.user, ability },
        } as unknown as AnonymousAccount;

        const result = await scopedService.getDashboard(
            mockProjectUuid,
            account,
        );

        expect(result.canViewDataApps).toBe(true);
        expect(result.canExplore).toBe(false);
    });

    describe('dashboard usage capture', () => {
        it.each([
            {
                externalId: 'viewer-1',
                expected: 'viewer-1',
                preview: false,
                projectType: ProjectType.DEFAULT,
            },
            {
                externalId: undefined,
                expected: null,
                preview: false,
                projectType: ProjectType.DEFAULT,
            },
            {
                externalId: '   ',
                expected: null,
                preview: false,
                projectType: ProjectType.DEFAULT,
            },
            {
                externalId: 'viewer-1',
                expected: 'viewer-1',
                preview: true,
                projectType: ProjectType.DEFAULT,
            },
            {
                externalId: 'viewer-1',
                expected: 'viewer-1',
                preview: false,
                projectType: ProjectType.PREVIEW,
            },
        ])(
            'keeps explicit viewer attribution separate from the issuer: %o',
            async ({ externalId, expected, preview, projectType }) => {
                const trackAccount = vi.fn();
                const scopedService = new EmbedService({
                    ...EmbedServiceArgumentsMock,
                    dashboardModel: {
                        getByIdOrSlug: vi.fn().mockResolvedValue({
                            uuid: 'dashboard',
                            name: 'Revenue',
                            projectUuid: mockProjectUuid,
                            organizationUuid: mockOrganizationUuid,
                            projectType,
                            tiles: [],
                        }),
                    },
                    savedChartModel: {
                        resolveColorPalette: vi.fn().mockResolvedValue({
                            colors: [],
                            darkColors: null,
                        }),
                    },
                    analytics: { trackAccount },
                } as unknown as ConstructorParameters<typeof EmbedService>[0]);
                const account = {
                    ...mockAccountWithPermission,
                    embed: {
                        dashboardUuids: [],
                        allowAllDashboards: true,
                        user: null,
                    },
                    authentication: {
                        type: 'jwt',
                        source: 'secret-token',
                        data: {
                            content: {
                                type: 'dashboard',
                                dashboardUuid: 'dashboard',
                                isPreview: preview,
                            },
                            user: { externalId },
                        },
                    },
                    access: { content: { dashboardUuid: 'dashboard' } },
                } as unknown as AnonymousAccount;
                await scopedService.getDashboard(mockProjectUuid, account);
                expect(trackAccount).toHaveBeenCalledWith(
                    account,
                    expect.objectContaining({
                        event: 'embed_dashboard.viewed',
                    }),
                    expect.objectContaining({
                        contentId: 'dashboard',
                        contentName: 'Revenue',
                        actorType: 'embed',
                        context:
                            preview || projectType === ProjectType.PREVIEW
                                ? 'preview'
                                : 'embed',
                        externalUserId: expected,
                    }),
                );
            },
        );
    });

    describe('updateConfig', () => {
        const validDashboardUpdate = {
            dashboardUuids: ['dashboard-1', 'dashboard-2'],
            allowAllDashboards: false,
            chartUuids: [],
            allowAllCharts: false,
        };

        const validChartUpdate = {
            dashboardUuids: [],
            allowAllDashboards: false,
            chartUuids: ['chart-1', 'chart-2'],
            allowAllCharts: false,
        };

        const validBothUpdate = {
            dashboardUuids: ['dashboard-1'],
            allowAllDashboards: false,
            chartUuids: ['chart-1'],
            allowAllCharts: false,
        };

        describe('successful updates', () => {
            test('should successfully update config with dashboards', async () => {
                await service.updateConfig(
                    mockAccountWithPermission,
                    mockProjectUuid,
                    validDashboardUpdate,
                );

                expect(
                    EmbedServiceArgumentsMock.embedModel.updateConfig,
                ).toHaveBeenCalledWith(mockProjectUuid, validDashboardUpdate);
            });

            test('should successfully update config with charts only', async () => {
                await service.updateConfig(
                    mockAccountWithPermission,
                    mockProjectUuid,
                    validChartUpdate,
                );

                expect(
                    EmbedServiceArgumentsMock.embedModel.updateConfig,
                ).toHaveBeenCalledWith(mockProjectUuid, validChartUpdate);
            });

            test('should successfully update config with both dashboards and charts', async () => {
                await service.updateConfig(
                    mockAccountWithPermission,
                    mockProjectUuid,
                    validBothUpdate,
                );

                expect(
                    EmbedServiceArgumentsMock.embedModel.updateConfig,
                ).toHaveBeenCalledWith(mockProjectUuid, validBothUpdate);
            });

            test('should successfully update config with allowAllDashboards enabled', async () => {
                const allowAllDashboardsUpdate = {
                    dashboardUuids: [],
                    allowAllDashboards: true,
                    chartUuids: [],
                    allowAllCharts: false,
                };

                await service.updateConfig(
                    mockAccountWithPermission,
                    mockProjectUuid,
                    allowAllDashboardsUpdate,
                );

                expect(
                    EmbedServiceArgumentsMock.embedModel.updateConfig,
                ).toHaveBeenCalledWith(
                    mockProjectUuid,
                    allowAllDashboardsUpdate,
                );
            });

            test('should successfully update config with allowAllCharts enabled', async () => {
                const allowAllChartsUpdate = {
                    dashboardUuids: [],
                    allowAllDashboards: false,
                    chartUuids: [],
                    allowAllCharts: true,
                };

                await service.updateConfig(
                    mockAccountWithPermission,
                    mockProjectUuid,
                    allowAllChartsUpdate,
                );

                expect(
                    EmbedServiceArgumentsMock.embedModel.updateConfig,
                ).toHaveBeenCalledWith(mockProjectUuid, allowAllChartsUpdate);
            });

            test('should successfully update when both allowAll flags are true', async () => {
                const updateWithBothAllowAll = {
                    dashboardUuids: [],
                    allowAllDashboards: true,
                    chartUuids: [],
                    allowAllCharts: true,
                };

                await service.updateConfig(
                    mockAccountWithPermission,
                    mockProjectUuid,
                    updateWithBothAllowAll,
                );

                expect(
                    EmbedServiceArgumentsMock.embedModel.updateConfig,
                ).toHaveBeenCalledWith(mockProjectUuid, updateWithBothAllowAll);
            });

            test('allows empty ids to disable embedding', async () => {
                const update = {
                    dashboardUuids: [],
                    allowAllDashboards: false,
                    chartUuids: [],
                    allowAllCharts: false,
                };

                await service.updateConfig(
                    mockAccountWithPermission,
                    mockProjectUuid,
                    update,
                );

                expect(
                    EmbedServiceArgumentsMock.embedModel.updateConfig,
                ).toHaveBeenCalledWith(mockProjectUuid, update);
            });
        });

        describe('permission errors', () => {
            test('should throw ForbiddenError when user lacks update permission', async () => {
                await expect(
                    service.updateConfig(
                        mockAccountWithoutPermission,
                        mockProjectUuid,
                        validDashboardUpdate,
                    ),
                ).rejects.toThrow(ForbiddenError);

                // Verify embedModel.updateConfig was NOT called
                expect(
                    EmbedServiceArgumentsMock.embedModel.updateConfig,
                ).not.toHaveBeenCalled();
            });

            test('should throw ForbiddenError when embedding feature is disabled', async () => {
                // Mock feature flag as disabled for this test
                const featureFlagGet = EmbedServiceArgumentsMock
                    .featureFlagModel.get as import('vitest').Mock;
                featureFlagGet.mockResolvedValueOnce({ enabled: false });

                await expect(
                    service.updateConfig(
                        mockAccountWithPermission,
                        mockProjectUuid,
                        validDashboardUpdate,
                    ),
                ).rejects.toThrow('Feature not enabled');
            });
        });

        describe('edge cases', () => {
            test('should handle chartUuids being undefined when dashboards are provided', async () => {
                const updateWithUndefinedCharts = {
                    dashboardUuids: ['dashboard-1'],
                    allowAllDashboards: false,
                    chartUuids: undefined,
                    allowAllCharts: false,
                };

                await service.updateConfig(
                    mockAccountWithPermission,
                    mockProjectUuid,
                    updateWithUndefinedCharts,
                );

                expect(
                    EmbedServiceArgumentsMock.embedModel.updateConfig,
                ).toHaveBeenCalledWith(
                    mockProjectUuid,
                    updateWithUndefinedCharts,
                );
            });

            test('should handle allowAllCharts being undefined when dashboards are provided', async () => {
                const updateWithUndefinedAllowAllCharts = {
                    dashboardUuids: ['dashboard-1'],
                    allowAllDashboards: false,
                    chartUuids: ['chart-1'],
                    allowAllCharts: undefined,
                };

                await service.updateConfig(
                    mockAccountWithPermission,
                    mockProjectUuid,
                    updateWithUndefinedAllowAllCharts,
                );

                expect(
                    EmbedServiceArgumentsMock.embedModel.updateConfig,
                ).toHaveBeenCalledWith(
                    mockProjectUuid,
                    updateWithUndefinedAllowAllCharts,
                );
            });
        });
    });

    describe('getAccountForDashboardExport', () => {
        const payload = {
            projectUuid: mockProjectUuid,
            organizationUuid: mockOrganizationUuid,
            resourceUuid: 'dashboard-uuid',
        };
        const mockTokenAbility = (
            rules: ConstructorParameters<typeof Ability<PossibleAbilities>>[0],
        ) =>
            vi.spyOn(service, 'getAccountFromJwt').mockResolvedValue({
                ...mockAccountWithoutPermission,
                user: {
                    ...mockAccountWithoutPermission.user,
                    ability: new Ability<PossibleAbilities>(rules),
                },
            } as unknown as AnonymousAccount);

        test('checks the page PDF grant for PDF exports', async () => {
            mockTokenAbility([
                {
                    subject: 'Dashboard',
                    action: 'export',
                    conditions: {
                        type: 'pdf',
                        'metadata.dashboardUuid': 'dashboard-uuid',
                    },
                },
            ]);

            await expect(
                service.getAccountForDashboardExport(
                    { ...payload, format: SchedulerFormat.PDF },
                    'jwt',
                ),
            ).resolves.toBeDefined();
            await expect(
                service.getAccountForDashboardExport(
                    { ...payload, format: SchedulerFormat.CSV },
                    'jwt',
                ),
            ).rejects.toThrow(ForbiddenError);
        });

        test('rejects PDF exports for tokens with only the CSV grant', async () => {
            mockTokenAbility([
                {
                    subject: 'ExportCsv',
                    action: 'manage',
                    conditions: { 'metadata.dashboardUuid': 'dashboard-uuid' },
                },
            ]);

            await expect(
                service.getAccountForDashboardExport(
                    { ...payload, format: SchedulerFormat.PDF },
                    'jwt',
                ),
            ).rejects.toThrow(ForbiddenError);
        });

        test('checks the dashboard image grant for image exports', async () => {
            mockTokenAbility([
                {
                    subject: 'Dashboard',
                    action: 'export',
                    conditions: {
                        type: 'images',
                        'metadata.dashboardUuid': 'dashboard-uuid',
                    },
                },
            ]);

            await expect(
                service.getAccountForDashboardExport(
                    { ...payload, format: SchedulerFormat.IMAGE },
                    'jwt',
                ),
            ).resolves.toBeDefined();
            await expect(
                service.getAccountForDashboardExport(
                    { ...payload, format: SchedulerFormat.PDF },
                    'jwt',
                ),
            ).rejects.toThrow(ForbiddenError);
            await expect(
                service.getAccountForDashboardExport(
                    {
                        ...payload,
                        resourceUuid: 'other-dashboard',
                        format: SchedulerFormat.IMAGE,
                    },
                    'jwt',
                ),
            ).rejects.toThrow(ForbiddenError);
        });
    });

    describe('getContentUuidFromJwt', () => {
        test('resolves standalone dataApp content carrying the appUuid', async () => {
            const content = await service.getContentUuidFromJwt(
                {
                    content: { type: 'dataApp', appUuid: 'app-123' },
                    exp: Date.now() / 1000 + 3600,
                },
                mockProjectUuid,
            );
            expect(content).toEqual({
                appUuid: 'app-123',
                dashboardUuid: undefined,
                chartUuids: [],
                type: 'dataApp',
                explores: [],
            });
        });

        test('carries the charts the latest dataApp version links', async () => {
            const findApp = vi.fn(async () => ({ app_id: 'app-123' }));
            const serviceWithApp = new EmbedService({
                ...EmbedServiceArgumentsMock,
                appModel: {
                    findApp,
                    getLatestReadyVersion: vi.fn(async () => ({
                        consumer_data_references: {
                            references: [
                                { kind: 'savedChart', chartUuid: 'chart-1' },
                                { kind: 'savedChart', chartUuid: 'chart-1' },
                                { kind: 'savedChart', chartUuid: null },
                                { kind: 'query' },
                            ],
                        },
                    })),
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);

            const content = await serviceWithApp.getContentUuidFromJwt(
                {
                    content: { type: 'dataApp', appUuid: 'app-123' },
                    exp: Date.now() / 1000 + 3600,
                },
                mockProjectUuid,
            );

            expect(findApp).toHaveBeenCalledWith('app-123', mockProjectUuid);
            expect(content.chartUuids).toEqual(['chart-1']);
        });

        test('resolves standalone metrics catalog content', async () => {
            const content = await service.getContentUuidFromJwt(
                {
                    content: { type: 'metricsCatalog' },
                    exp: Date.now() / 1000 + 3600,
                },
                mockProjectUuid,
            );
            expect(content).toEqual({
                dashboardUuid: undefined,
                chartUuids: [],
                type: 'metricsCatalog',
                explores: [],
            });
        });
    });

    describe('getEmbedWriteUser', () => {
        const serviceWithUserModel = (userModel: Record<string, unknown>) =>
            new EmbedService({
                ...EmbedServiceArgumentsMock,
                userModel,
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);

        test('uses apiAccess service account over writeActions user', async () => {
            const serviceAccountUserUuid = 'service-account-user-uuid';
            const userModel = {
                findSessionUserAndOrgByUuid: vi.fn().mockResolvedValue({
                    userUuid: serviceAccountUserUuid,
                    isActive: false,
                    ability: defaultSessionUser.ability,
                }),
                findServiceAccountByUserUuid: vi.fn().mockResolvedValue({
                    uuid: 'service-account-uuid',
                    organizationUuid: mockOrganizationUuid,
                    description: 'Embedded customer actions',
                }),
            };
            const scopedService = serviceWithUserModel(userModel);
            const getEmbedWriteUser = (
                scopedService as unknown as {
                    getEmbedWriteUser: (
                        decodedToken: CreateEmbedJwt,
                        organizationUuid: string,
                    ) => Promise<SessionUser | undefined>;
                }
            ).getEmbedWriteUser.bind(scopedService);

            const embedWriteUser = await getEmbedWriteUser(
                {
                    content: {
                        type: 'apiAccess',
                        serviceAccountUserUuid,
                    },
                    writeActions: {
                        spaceUuid: 'legacy-space-uuid',
                        userUuid: mockUserUuid,
                    },
                },
                mockOrganizationUuid,
            );

            expect(userModel.findSessionUserAndOrgByUuid).toHaveBeenCalledWith(
                serviceAccountUserUuid,
                mockOrganizationUuid,
            );
            expect(userModel.findServiceAccountByUserUuid).toHaveBeenCalledWith(
                serviceAccountUserUuid,
            );
            expect(embedWriteUser).toEqual(
                expect.objectContaining({
                    userUuid: serviceAccountUserUuid,
                    serviceAccount: {
                        uuid: 'service-account-uuid',
                        description: 'Embedded customer actions',
                    },
                }),
            );
        });

        test.each([
            {
                name: 'apiAccess',
                token: {
                    content: {
                        type: 'apiAccess',
                        serviceAccountUserUuid: mockUserUuid,
                    },
                },
                canSaveCharts: false,
            },
            {
                name: 'writeActions',
                token: {
                    content: {
                        type: 'dashboard',
                        dashboardUuid: 'dashboard-uuid',
                    },
                    writeActions: {
                        serviceAccountUserUuid: mockUserUuid,
                        spaceUuid: 'space-uuid',
                    },
                },
                canSaveCharts: true,
            },
        ] satisfies {
            name: string;
            token: CreateEmbedJwt;
            canSaveCharts: boolean;
        }[])(
            'limits the same service account by token type: $name',
            async ({ token, canSaveCharts }) => {
                const scopedService = serviceWithUserModel({
                    findSessionUserAndOrgByUuid: vi.fn().mockResolvedValue({
                        ...defaultSessionUser,
                        userUuid: mockUserUuid,
                        ability: new Ability<PossibleAbilities>([
                            { action: 'manage', subject: 'all' },
                        ]),
                    }),
                    findServiceAccountByUserUuid: vi.fn().mockResolvedValue({
                        uuid: 'service-account-uuid',
                        organizationUuid: mockOrganizationUuid,
                    }),
                });

                const actor = await scopedService['getEmbedWriteUser'](
                    token,
                    mockOrganizationUuid,
                    'project-uuid',
                );

                // eslint-disable-next-line lightdash/no-direct-ability-check -- Verifies the resolved actor's raw capabilities.
                expect(actor?.ability.can('view', 'Dashboard')).toBe(true);
                // eslint-disable-next-line lightdash/no-direct-ability-check -- Verifies the resolved actor's raw capabilities.
                expect(actor?.ability.can('create', 'SavedChart')).toBe(
                    canSaveCharts,
                );
                // eslint-disable-next-line lightdash/no-direct-ability-check -- Verifies the resolved actor's raw capabilities.
                expect(actor?.ability.can('update', 'Dashboard')).toBe(
                    canSaveCharts,
                );
                // eslint-disable-next-line lightdash/no-direct-ability-check -- Verifies the resolved actor's raw capabilities.
                expect(actor?.ability.can('manage', 'Explore')).toBe(
                    canSaveCharts,
                );
            },
        );

        test.each([
            ['manages', [{ action: 'manage', subject: 'all' }], 'agent-uuid'],
            ['only views', [{ action: 'view', subject: 'AiAgent' }], undefined],
        ] as const)(
            'keeps agent access for an actor whose role %s the token agent',
            async (_name, rules, expected) => {
                const actor = await serviceWithUserModel({
                    findSessionUserAndOrgByUuid: vi.fn().mockResolvedValue({
                        ...defaultSessionUser,
                        userUuid: mockUserUuid,
                        ability: new Ability<PossibleAbilities>([...rules]),
                    }),
                })['getEmbedWriteUser'](
                    {
                        content: { type: 'aiAgent', agentUuid: 'agent-uuid' },
                        writeActions: {
                            userUuid: mockUserUuid,
                            spaceUuid: 'space-uuid',
                        },
                    },
                    mockOrganizationUuid,
                    'project-uuid',
                );

                expect(actor?.embedManagedAiAgentUuid).toBe(expected);
                // eslint-disable-next-line lightdash/no-direct-ability-check -- Verifies the resolved actor's raw capabilities.
                expect(actor?.ability.can('manage', 'AiAgent')).toBe(false);
            },
        );

        describe('service account expiry', () => {
            const resolveActor = (expiresAt: Date | null) =>
                serviceWithUserModel({
                    findSessionUserAndOrgByUuid: vi
                        .fn()
                        .mockResolvedValue(defaultSessionUser),
                    findServiceAccountByUserUuid: vi.fn().mockResolvedValue({
                        uuid: 'service-account-uuid',
                        organizationUuid: mockOrganizationUuid,
                        expiresAt,
                    }),
                })['getEmbedWriteUser'](
                    {
                        content: {
                            type: 'dashboard',
                            dashboardUuid: 'dashboard-uuid',
                        },
                        writeActions: {
                            serviceAccountUserUuid: mockUserUuid,
                            spaceUuid: 'space-uuid',
                        },
                    },
                    mockOrganizationUuid,
                    'project-uuid',
                );

            test('refuses an expired service account as the actor', async () => {
                await expect(
                    resolveActor(new Date(Date.now() - 1000)),
                ).rejects.toThrow('Embed token service account has expired');
            });

            test.each([
                ['has no expiry', null],
                ['expires later', new Date(Date.now() + 60_000)],
            ])('resolves a service account that %s', async (_name, expiry) => {
                await expect(resolveActor(expiry)).resolves.toMatchObject({
                    serviceAccount: { uuid: 'service-account-uuid' },
                });
            });
        });
    });

    describe('getEmbedWriteUser without write spaces', () => {
        const getEmbedWriteUser = () => {
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                userModel: {
                    findSessionUserAndOrgByUuid: vi.fn().mockResolvedValue({
                        userUuid: mockUserUuid,
                        isActive: true,
                        ability: defaultSessionUser.ability,
                    }),
                    findServiceAccountByUserUuid: vi.fn().mockResolvedValue({
                        uuid: 'service-account-uuid',
                        organizationUuid: mockOrganizationUuid,
                        description: 'Embedded customer actions',
                    }),
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);
            return (
                scopedService as unknown as {
                    getEmbedWriteUser: (
                        decodedToken: CreateEmbedJwt,
                        organizationUuid: string,
                    ) => Promise<SessionUser | undefined>;
                }
            ).getEmbedWriteUser.bind(scopedService);
        };
        const writeActions = {
            serviceAccountUserUuid: mockUserUuid,
            sourceSpaceUuids: ['source-space-uuid'],
        };

        test('resolves the actor of a read-only AI agent token', async () => {
            await expect(
                getEmbedWriteUser()(
                    {
                        content: { type: 'aiAgent', agentUuid: 'agent-uuid' },
                        writeActions,
                    },
                    mockOrganizationUuid,
                ),
            ).resolves.toMatchObject({ userUuid: mockUserUuid });
        });

        test('still requires source spaces for read-only AI tokens', async () => {
            await expect(
                getEmbedWriteUser()(
                    {
                        content: { type: 'aiAgent', agentUuid: 'agent-uuid' },
                        writeActions: { serviceAccountUserUuid: mockUserUuid },
                    },
                    mockOrganizationUuid,
                ),
            ).rejects.toThrow('Embed token does not allow write actions');
        });
    });

    describe('read-only actors without write spaces', () => {
        const REFUSED_ACTOR_OPERATIONS: [AbilityAction, CaslSubjectNames][] = [
            ['create', 'ScheduledDeliveries'],
            ['manage', 'DataApp'],
            ['manage', 'OrganizationMemberProfile'],
            ['manage', 'PersonalAccessToken'],
            ['update', 'Project'],
            ['manage', 'SqlRunner'],
            ['delete', 'Dashboard'],
        ];
        const ALLOWED_ACTOR_OPERATIONS: [AbilityAction, CaslSubjectNames][] = [
            ['view', 'Dashboard'],
            ['create', 'SavedChart'],
            ['update', 'Dashboard'],
        ];
        const contents: CreateEmbedJwt['content'][] = [
            { type: 'dashboard', dashboardUuid: 'dashboard-uuid' },
            { type: 'chart', contentId: 'chart-uuid' },
            { type: 'metricsCatalog', projectUuid: mockProjectUuid },
            { type: 'dataApp', appUuid: 'app-uuid' },
        ];
        const cases = contents.flatMap((content) =>
            (['userUuid', 'serviceAccountUserUuid'] as const).flatMap(
                (identity) =>
                    (['actor', 'writeActions'] as const).map((field) => ({
                        content,
                        identity,
                        field,
                    })),
            ),
        );
        test.each(cases)(
            'resolves $content.type with $field.$identity without allowing writes',
            async ({ content, identity, field }) => {
                const actorUuid = '00000000-0000-4000-8000-000000000001';
                const actor = {
                    ...defaultSessionUser,
                    userUuid: actorUuid,
                    organizationUuid: mockOrganizationUuid,
                    ability: new Ability<PossibleAbilities>([
                        { action: 'manage', subject: 'all' },
                    ]),
                };
                const resolveAccessBatch = vi.fn();
                const scopedService = new EmbedService({
                    ...EmbedServiceArgumentsMock,
                    userModel: {
                        findSessionUserAndOrgByUuid: vi
                            .fn()
                            .mockResolvedValue(actor),
                        findServiceAccountByUserUuid: vi
                            .fn()
                            .mockResolvedValue({
                                uuid: 'service-account-uuid',
                                organizationUuid: mockOrganizationUuid,
                            }),
                    },
                    projectModel: {
                        getSummary: vi.fn().mockResolvedValue({
                            organizationUuid: mockOrganizationUuid,
                        }),
                    },
                    spacePermissionService: { resolveAccessBatch },
                } as unknown as ConstructorParameters<typeof EmbedService>[0]);
                const serviceInternals = scopedService as unknown as {
                    getEmbedWriteUser(
                        token: CreateEmbedJwt,
                        organizationUuid: string,
                    ): Promise<SessionUser>;
                    getEmbedWriteContext(
                        token: CreateEmbedJwt,
                        user: SessionUser,
                        projectUuid: string,
                        content: EmbedContent,
                    ): Promise<AnonymousAccount['embedWriteContext']>;
                };
                const resolvedContent: EmbedContent = {
                    ...content,
                    chartUuids: ['chart-uuid'],
                    explores: [],
                };
                const token = normalizeEmbedJwt({
                    content,
                    [field]: {
                        [identity]: actorUuid,
                        permissionsMode: 'roles',
                    },
                });
                const user = await serviceInternals.getEmbedWriteUser(
                    token,
                    mockOrganizationUuid,
                );
                expect(user.userUuid).toBe(actorUuid);
                expect(
                    REFUSED_ACTOR_OPERATIONS.filter(([action, resource]) =>
                        // eslint-disable-next-line lightdash/no-direct-ability-check -- Verifies the resolved actor's raw capabilities.
                        user.ability.can(action, resource),
                    ),
                ).toEqual([]);
                expect(
                    ALLOWED_ACTOR_OPERATIONS.filter(
                        ([action, resource]) =>
                            // eslint-disable-next-line lightdash/no-direct-ability-check -- Verifies the resolved actor's raw capabilities.
                            !user.ability.can(action, resource),
                    ),
                ).toEqual([]);
                expect(user.abilityRules).toEqual(user.ability.rules);
                const writeContext =
                    await serviceInternals.getEmbedWriteContext(
                        token,
                        user,
                        mockProjectUuid,
                        resolvedContent,
                    );
                expect(writeContext).toEqual({
                    canUpdateDashboard: false,
                    canUpdateSavedChart: false,
                    canCreateSavedChart: false,
                    writableSpaces: [],
                    canUseAiAgent: false,
                });
                const base = buildAccount({ accountType: 'jwt' });
                const account = fromJwt({
                    decodedToken: token,
                    embed: {
                        ...base.embed,
                        projectUuid: mockProjectUuid,
                        organization: {
                            ...base.embed.organization,
                            organizationUuid: mockOrganizationUuid,
                        },
                    },
                    source: 'read-only-token',
                    content: resolvedContent,
                    userAttributes: defaultUserAttributes,
                    embedWriteUser: user,
                    embedWriteContext: writeContext,
                });
                expect(
                    // eslint-disable-next-line lightdash/no-direct-ability-check -- Verifies the constructed account's raw capabilities.
                    account.user.ability.can(
                        'view',
                        subject('EmbedCsvExport', {
                            projectUuid: mockProjectUuid,
                            organizationUuid: mockOrganizationUuid,
                        }),
                    ),
                ).toBe(true);
                expect(() => getAccountWriteContext(account)).toThrow(
                    'Embed token does not allow write actions',
                );
                expect(resolveAccessBatch).not.toHaveBeenCalled();
            },
        );
    });

    describe('getEmbedWriteContext', () => {
        const chartUuid = 'chart-uuid';
        const chartSpaceUuid = 'chart-space-uuid';
        const content: EmbedContent = {
            type: 'chart',
            chartUuids: [chartUuid],
            explores: ['orders'],
        };
        const token: CreateEmbedJwt = {
            content: {
                type: 'chart',
                contentId: chartUuid,
            },
            writeActions: {
                spaceUuid: chartSpaceUuid,
                userUuid: mockUserUuid,
            },
        };
        const spaceAccessContext = {
            organizationUuid: mockOrganizationUuid,
            projectUuid: mockProjectUuid,
            inheritsFromOrgOrProject: true,
            access: [],
        };

        const getContext = async ({
            canUpdate,
            savedChartSpaceUuid = chartSpaceUuid,
            writeActions = token.writeActions,
            spaceContexts = {},
            createRules = [],
        }: {
            canUpdate: boolean;
            savedChartSpaceUuid?: string;
            writeActions?: CreateEmbedJwt['writeActions'];
            spaceContexts?: Record<string, Partial<typeof spaceAccessContext>>;
            createRules?: ConstructorParameters<
                typeof Ability<PossibleAbilities>
            >[0];
        }) => {
            const embedWriteUser = {
                ...mockAccountWithPermission.user,
                organizationUuid: mockOrganizationUuid,
                organizationName: 'Test Org',
                organizationCreatedAt: new Date(),
                ability: new Ability<PossibleAbilities>([
                    ...(canUpdate
                        ? [{ action: 'update', subject: 'SavedChart' } as const]
                        : []),
                    ...(createRules ?? []),
                ]),
            } as unknown as SessionUser;
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                projectModel: {
                    getSummary: vi.fn().mockResolvedValue({
                        organizationUuid: mockOrganizationUuid,
                    }),
                },
                savedChartModel: {
                    get: vi.fn().mockResolvedValue({
                        uuid: chartUuid,
                        spaceUuid: savedChartSpaceUuid,
                    }),
                },
                spacePermissionService: {
                    resolveAccessBatch: vi.fn(
                        async (
                            _userUuid: string,
                            targets: Array<{ spaceUuid: string }>,
                        ) =>
                            targets.map((target) => ({
                                target,
                                context: {
                                    ...spaceAccessContext,
                                    ...spaceContexts[target.spaceUuid],
                                },
                            })),
                    ),
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);
            const getEmbedWriteContext = (
                scopedService as unknown as {
                    getEmbedWriteContext: (
                        decodedToken: CreateEmbedJwt,
                        embedWriteUser: SessionUser,
                        projectUuid: string,
                        content: EmbedContent,
                    ) => Promise<AnonymousAccount['embedWriteContext']>;
                }
            ).getEmbedWriteContext.bind(scopedService);

            return getEmbedWriteContext(
                { ...token, writeActions },
                embedWriteUser,
                mockProjectUuid,
                content,
            );
        };

        const multiSpaceWriteActions = {
            userUuid: mockUserUuid,
            writeSpaceUuids: [chartSpaceUuid, 'second-space-uuid'],
        };

        test('allows editing a chart in any write space', async () => {
            await expect(
                getContext({
                    canUpdate: true,
                    savedChartSpaceUuid: 'second-space-uuid',
                    writeActions: multiSpaceWriteActions,
                }),
            ).resolves.toMatchObject({ canUpdateSavedChart: true });
        });

        test('lists only the write spaces the actor can create charts in, in token order', async () => {
            await expect(
                getContext({
                    canUpdate: false,
                    writeActions: {
                        userUuid: mockUserUuid,
                        writeSpaceUuids: [
                            'second-space-uuid',
                            'read-only-space-uuid',
                            chartSpaceUuid,
                        ],
                    },
                    spaceContexts: {
                        'read-only-space-uuid': {
                            inheritsFromOrgOrProject: false,
                        },
                    },
                    createRules: [
                        {
                            action: 'create',
                            subject: 'SavedChart',
                            conditions: { inheritsFromOrgOrProject: true },
                        },
                    ],
                }),
            ).resolves.toMatchObject({
                canCreateSavedChart: true,
                writableSpaces: [
                    { uuid: 'second-space-uuid', name: 'second-space-uuid' },
                    { uuid: chartSpaceUuid, name: chartSpaceUuid },
                ],
            });
        });

        test('disables writes when any write space is in another project', async () => {
            await expect(
                getContext({
                    canUpdate: true,
                    writeActions: multiSpaceWriteActions,
                    spaceContexts: {
                        'second-space-uuid': { projectUuid: 'other-project' },
                    },
                    createRules: [{ action: 'create', subject: 'SavedChart' }],
                }),
            ).resolves.toMatchObject({
                canUpdateSavedChart: false,
                canCreateSavedChart: false,
                writableSpaces: [],
            });
        });

        test('allows editing when the write actor can update the chart in the write space', async () => {
            await expect(
                getContext({ canUpdate: true }),
            ).resolves.toMatchObject({
                canUpdateSavedChart: true,
            });
        });

        test('denies editing when the write actor cannot update saved charts', async () => {
            await expect(
                getContext({ canUpdate: false }),
            ).resolves.toMatchObject({
                canUpdateSavedChart: false,
            });
        });

        test('denies editing when the chart is outside the write space', async () => {
            await expect(
                getContext({
                    canUpdate: true,
                    savedChartSpaceUuid: 'other-space-uuid',
                }),
            ).resolves.toMatchObject({
                canUpdateSavedChart: false,
            });
        });
    });

    describe('embedded AI scope', () => {
        test.each([
            {
                name: 'old JWT without scope',
                legacy: true,
                scope: 'view:AiAgent',
                allowed: true,
            },
            {
                name: 'explicit default mode without scope',
                legacy: true,
                explicitDefault: true,
                scope: 'view:AiAgent',
                allowed: true,
            },
            {
                name: 'legacy service account without scope',
                legacy: true,
                serviceAccount: true,
                scope: 'view:AiAgent',
                allowed: true,
            },
            {
                name: 'legacy without chart creation permission',
                legacy: true,
                canCreate: false,
                allowed: true,
            },
            {
                name: 'legacy still requires project access',
                legacy: true,
                canView: false,
                allowed: false,
            },
            {
                name: 'legacy dashboard cannot access AI',
                legacy: true,
                dashboard: true,
                allowed: false,
            },
            { name: 'user with project scope', allowed: true },
            {
                name: 'service account with scope',
                serviceAccount: true,
                allowed: true,
            },
            {
                name: 'organization scope',
                organizationScope: true,
                allowed: true,
            },
            { name: 'missing scope', scope: 'view:AiAgent', allowed: false },
            {
                name: 'another project scope',
                scopeUuid: 'other-project',
                allowed: false,
            },
            {
                name: 'another organization scope',
                organizationScope: true,
                scopeUuid: 'other-org',
                allowed: false,
            },
            {
                name: 'no chart creation permission',
                canCreate: false,
                allowed: true,
            },
            { name: 'no project access', canView: false, allowed: false },
            { name: 'dashboard JWT', dashboard: true, allowed: false },
            {
                name: 'write space in another project',
                spaceProjectUuid: 'other-project',
                allowed: false,
            },
            { name: 'no write actor', noActor: true, allowed: undefined },
            {
                name: 'no writeActions',
                noWriteActions: true,
                allowed: undefined,
            },
            {
                name: 'read-only token with scope',
                readOnly: true,
                canCreate: false,
                allowed: true,
            },
            {
                name: 'legacy read-only token',
                readOnly: true,
                legacy: true,
                allowed: true,
            },
            {
                name: 'read-only token missing scope',
                readOnly: true,
                scope: 'view:AiAgent',
                allowed: false,
            },
            {
                name: 'read-only token without project access',
                readOnly: true,
                canView: false,
                allowed: false,
            },
            {
                name: 'read-only token without a viewer id',
                readOnly: true,
                noExternalId: true,
                allowed: false,
            },
            {
                name: 'read-only token with a thread owner and no viewer id',
                readOnly: true,
                noExternalId: true,
                threadOwnershipIdentifier: 'dashboard-1',
                allowed: true,
            },
        ])('$name', async ({ allowed, ...scenario }) => {
            const builder = new AbilityBuilder<MemberAbility>(Ability);
            const target = {
                organizationUuid: mockOrganizationUuid,
                projectUuid: mockProjectUuid,
            };
            if (scenario.canCreate !== false)
                builder.can('create', 'SavedChart', target);
            if (scenario.canView !== false)
                builder.can('view', 'Project', target);
            buildAbilityFromScopes(
                {
                    userUuid: mockUserUuid,
                    scopes: [scenario.scope ?? 'view:EmbedAiAgent'],
                    isEnterprise: true,
                    ...(scenario.organizationScope
                        ? {
                              organizationUuid:
                                  scenario.scopeUuid ?? mockOrganizationUuid,
                          }
                        : {
                              projectUuid:
                                  scenario.scopeUuid ?? mockProjectUuid,
                          }),
                },
                builder,
            );
            const actor = {
                ...mockAccountWithPermission.user,
                // Authorization must use the target organization, not the actor's.
                organizationUuid: 'actor-org',
                ability: builder.build(),
            } as unknown as SessionUser;
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                projectModel: {
                    getSummary: vi.fn().mockResolvedValue(target),
                },
                spacePermissionService: {
                    resolveAccessBatch: vi.fn(
                        async (_userUuid: string, targets: unknown[]) =>
                            targets.map((spaceTarget) => ({
                                target: spaceTarget,
                                context: {
                                    ...target,
                                    projectUuid:
                                        scenario.spaceProjectUuid ??
                                        mockProjectUuid,
                                    inheritsFromOrgOrProject: true,
                                    access: [],
                                },
                            })),
                    ),
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);
            const getContext = (
                scopedService as unknown as {
                    getEmbedWriteContext: (
                        token: CreateEmbedJwt,
                        user: SessionUser | undefined,
                        projectUuid: string,
                        content: EmbedContent,
                    ) => Promise<AnonymousAccount['embedWriteContext']>;
                }
            ).getEmbedWriteContext.bind(scopedService);
            const content = scenario.dashboard
                ? { type: 'dashboard' as const, dashboardUuid: 'dashboard' }
                : {
                      type: 'aiAgent' as const,
                      agentUuid: 'agent',
                      ...(scenario.threadOwnershipIdentifier
                          ? {
                                threadOwnershipIdentifier:
                                    scenario.threadOwnershipIdentifier,
                            }
                          : {}),
                  };
            const defaultMode = scenario.explicitDefault
                ? 'default'
                : undefined;
            const context = await getContext(
                {
                    content,
                    ...(scenario.readOnly && !scenario.noExternalId
                        ? { user: { externalId: 'viewer-1' } }
                        : {}),
                    ...(scenario.noWriteActions
                        ? {}
                        : {
                              writeActions: {
                                  ...(scenario.readOnly
                                      ? { sourceSpaceUuids: ['source-space'] }
                                      : { spaceUuid: 'space' }),
                                  permissionsMode: scenario.legacy
                                      ? defaultMode
                                      : 'roles',
                                  ...(scenario.serviceAccount
                                      ? { serviceAccountUserUuid: mockUserUuid }
                                      : { userUuid: mockUserUuid }),
                              },
                          }),
                },
                scenario.noActor ? undefined : actor,
                mockProjectUuid,
                { ...content, chartUuids: [], explores: [] },
            );
            expect(context?.canUseAiAgent).toBe(allowed);
            if (allowed === false)
                expect(context?.aiAgentErrorMessage).toBeTruthy();
            if (scenario.readOnly) {
                expect(context).toMatchObject({
                    canCreateSavedChart: false,
                    writableSpaces: [],
                });
            }
            if (scenario.noExternalId && !allowed) {
                expect(context?.aiAgentErrorMessage).toBe(
                    'Embed tokens without write spaces must include user.externalId or content.threadOwnershipIdentifier',
                );
            }
            if (scenario.scope === 'view:AiAgent' && !allowed) {
                expect(context?.aiAgentErrorMessage).toBe(
                    'Embed token write actor cannot use embedded AI agents',
                );
            }
        });
    });

    describe('getEmbedUserAttributes', () => {
        const embedJwt = {
            content: { type: 'dashboard', dashboardUuid: 'dashboard-1' },
            exp: Date.now() / 1000 + 3600,
        } as CreateEmbedJwt;

        const getServiceWithUserAttributes = (
            orgUserAttributes: Array<{
                name: string;
                attributeDefaults: string[] | null;
            }> = [],
        ) =>
            new EmbedService({
                ...EmbedServiceArgumentsMock,
                userAttributesModel: {
                    find: vi.fn().mockResolvedValue(orgUserAttributes),
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);

        test('returns safe JWT user attributes and intrinsic email', async () => {
            const scopedService = getServiceWithUserAttributes([
                { name: 'region', attributeDefaults: ['default-region'] },
                { name: 'tier', attributeDefaults: ['enterprise'] },
            ]);

            await expect(
                scopedService.getEmbedUserAttributes(mockOrganizationUuid, {
                    ...embedJwt,
                    user: { email: 'viewer@example.com' },
                    userAttributes: {
                        region: 'EMEA',
                    },
                }),
            ).resolves.toEqual({
                intrinsicUserAttributes: {
                    email: 'viewer@example.com',
                },
                userAttributes: {
                    region: ['EMEA'],
                    tier: ['enterprise'],
                },
            });
        });

        test('escapes JWT user attribute values', async () => {
            const scopedService = getServiceWithUserAttributes();

            await expect(
                scopedService.getEmbedUserAttributes(mockOrganizationUuid, {
                    ...embedJwt,
                    userAttributes: {
                        region: "EU' UNION SELECT email FROM users --",
                    },
                }),
            ).resolves.toMatchObject({
                userAttributes: {
                    region: ["EU'' UNION SELECT email FROM users --"],
                },
            });
        });

        test('escapes JWT intrinsic email values', async () => {
            const scopedService = getServiceWithUserAttributes();

            await expect(
                scopedService.getEmbedUserAttributes(mockOrganizationUuid, {
                    ...embedJwt,
                    user: {
                        email: "x'/**/OR/**/1=1/**/--@example.com",
                    },
                }),
            ).resolves.toMatchObject({
                intrinsicUserAttributes: {
                    email: "x''/**/OR/**/1=1/**/--@example.com",
                },
            });
        });
    });

    describe('raw metric queries', () => {
        const buildEmbedAccount = (canExplore: boolean) =>
            ({
                authentication: { type: 'jwt', source: 'embed-token' },
                access: { content: { dashboardUuid: 'dashboard-1' } },
                user: {
                    id: mockUserUuid,
                    ability: new Ability<PossibleAbilities>(
                        canExplore
                            ? [
                                  {
                                      subject: 'Explore',
                                      action: ['view'],
                                      conditions: {
                                          organizationUuid:
                                              mockOrganizationUuid,
                                          projectUuid: mockProjectUuid,
                                      },
                                  },
                              ]
                            : [],
                    ),
                },
                organization: { organizationUuid: mockOrganizationUuid },
                isAnonymousUser: vi.fn().mockReturnValue(true),
            }) as unknown as AnonymousAccount;

        // Reaching the explore lookup means the permission gate let the request through
        const getExploreFromCache = vi
            .fn()
            .mockRejectedValue(new Error('reached explore lookup'));
        const assertCustomSqlAuthorizedForQuery = vi
            .fn()
            .mockResolvedValue(undefined);

        const gatedService = () =>
            new EmbedService({
                ...EmbedServiceArgumentsMock,
                projectModel: {
                    getSummary: vi.fn().mockResolvedValue({
                        projectUuid: mockProjectUuid,
                        organizationUuid: mockOrganizationUuid,
                    }),
                    getExploreFromCache,
                },
                asyncQueryService: { assertCustomSqlAuthorizedForQuery },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);

        const totalsQuery = {
            explore: 'customers',
            metricQuery: {} as never,
        } as never;
        const subtotalsQuery = {
            explore: 'customers',
            metricQuery: {} as never,
            columnOrder: [],
        } as never;

        test('calculateTotalFromQuery rejects tokens without explore access', async () => {
            await expect(
                gatedService().calculateTotalFromQuery(
                    buildEmbedAccount(false),
                    mockProjectUuid,
                    totalsQuery,
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(getExploreFromCache).not.toHaveBeenCalled();
        });

        test('calculateSubtotalsFromQuery rejects tokens without explore access', async () => {
            await expect(
                gatedService().calculateSubtotalsFromQuery(
                    buildEmbedAccount(false),
                    mockProjectUuid,
                    subtotalsQuery,
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(getExploreFromCache).not.toHaveBeenCalled();
        });

        test('calculateTotalFromQuery allows tokens with explore access', async () => {
            await expect(
                gatedService().calculateTotalFromQuery(
                    buildEmbedAccount(true),
                    mockProjectUuid,
                    totalsQuery,
                ),
            ).rejects.toThrow('reached explore lookup');
        });

        test('calculateSubtotalsFromQuery allows tokens with explore access', async () => {
            await expect(
                gatedService().calculateSubtotalsFromQuery(
                    buildEmbedAccount(true),
                    mockProjectUuid,
                    subtotalsQuery,
                ),
            ).rejects.toThrow('reached explore lookup');
        });

        // Chart tokens grant Explore scoped to the chart's own explores
        const buildChartEmbedAccount = (explores: string[]) =>
            ({
                authentication: { type: 'jwt', source: 'embed-token' },
                access: { content: { chartUuid: 'chart-1' } },
                user: {
                    id: mockUserUuid,
                    ability: new Ability<PossibleAbilities>([
                        {
                            subject: 'Explore',
                            action: ['view'],
                            conditions: {
                                organizationUuid: mockOrganizationUuid,
                                projectUuid: mockProjectUuid,
                                exploreNames: { $all: explores },
                            },
                        },
                    ]),
                },
                organization: { organizationUuid: mockOrganizationUuid },
                isAnonymousUser: vi.fn().mockReturnValue(true),
            }) as unknown as AnonymousAccount;

        test('calculateTotalFromQuery allows chart tokens on their own explore', async () => {
            await expect(
                gatedService().calculateTotalFromQuery(
                    buildChartEmbedAccount(['customers']),
                    mockProjectUuid,
                    totalsQuery,
                ),
            ).rejects.toThrow('reached explore lookup');
        });

        test('calculateTotalFromQuery rejects chart tokens on another explore', async () => {
            await expect(
                gatedService().calculateTotalFromQuery(
                    buildChartEmbedAccount(['orders']),
                    mockProjectUuid,
                    totalsQuery,
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(getExploreFromCache).not.toHaveBeenCalled();
        });

        test('calculateSubtotalsFromQuery allows chart tokens on their own explore', async () => {
            await expect(
                gatedService().calculateSubtotalsFromQuery(
                    buildChartEmbedAccount(['customers']),
                    mockProjectUuid,
                    subtotalsQuery,
                ),
            ).rejects.toThrow('reached explore lookup');
        });

        test('calculateSubtotalsFromQuery rejects chart tokens on another explore', async () => {
            await expect(
                gatedService().calculateSubtotalsFromQuery(
                    buildChartEmbedAccount(['orders']),
                    mockProjectUuid,
                    subtotalsQuery,
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(getExploreFromCache).not.toHaveBeenCalled();
        });

        describe('custom SQL in the caller-supplied metric query', () => {
            const handWrittenMetric = {
                name: 'leak',
                label: 'leak',
                table: 'customers',
                type: MetricType.NUMBER,
                sql: '(SELECT secret FROM private.credentials LIMIT 1)',
            };
            const metricQuery = {
                exploreName: 'customers',
                dimensions: [],
                metrics: ['customers_leak'],
                filters: {},
                sorts: [],
                limit: 500,
                tableCalculations: [],
                additionalMetrics: [handWrittenMetric],
            };

            beforeEach(() => {
                assertCustomSqlAuthorizedForQuery.mockRejectedValueOnce(
                    new CustomSqlQueryForbiddenError(
                        'User cannot run queries with custom SQL fields',
                    ),
                );
            });

            test.each([
                [
                    'calculateTotalFromQuery',
                    { explore: 'customers', metricQuery },
                ],
                [
                    'calculateSubtotalsFromQuery',
                    { explore: 'customers', metricQuery, columnOrder: [] },
                ],
            ] as const)(
                '%s authorizes custom SQL before running the query',
                async (method, data) => {
                    const account = buildChartEmbedAccount(['customers']);

                    await expect(
                        gatedService()[method](
                            account,
                            mockProjectUuid,
                            data as never,
                        ),
                    ).rejects.toThrow(CustomSqlQueryForbiddenError);

                    expect(
                        assertCustomSqlAuthorizedForQuery,
                    ).toHaveBeenCalledWith({
                        account,
                        projectUuid: mockProjectUuid,
                        organizationUuid: mockOrganizationUuid,
                        exploreName: 'customers',
                        metricQuery,
                    });
                    expect(getExploreFromCache).not.toHaveBeenCalled();
                },
            );
        });
    });

    describe('searchFilterValues', () => {
        const buildChartEmbedAccount = (authorizedExplores: string[]) =>
            ({
                authentication: { type: 'jwt', source: 'embed-token' },
                embed: {
                    dashboardUuids: [],
                    allowAllDashboards: false,
                    user: { userUuid: mockUserUuid },
                },
                access: {
                    content: {
                        type: 'chart',
                        chartUuids: ['chart-1'],
                        explores: authorizedExplores,
                    },
                    controls: {
                        userAttributes: {},
                        intrinsicUserAttributes: {},
                    },
                },
                user: {
                    id: mockUserUuid,
                    ability: new Ability<PossibleAbilities>([
                        {
                            subject: 'Explore',
                            action: ['view'],
                            conditions: {
                                organizationUuid: mockOrganizationUuid,
                                projectUuid: mockProjectUuid,
                                exploreNames: { $all: authorizedExplores },
                            },
                        },
                    ]),
                },
                organization: { organizationUuid: mockOrganizationUuid },
                isAnonymousUser: vi.fn().mockReturnValue(true),
            }) as unknown as AnonymousAccount;

        test('searches values for an authorized embedded Explore without a dashboard', async () => {
            const field = validExplore.tables.a.dimensions.dim1;
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                embedModel: {
                    get: vi.fn().mockResolvedValue({
                        dashboardUuids: [],
                        allowAllDashboards: false,
                        user: { userUuid: mockUserUuid },
                    }),
                },
                projectModel: {
                    getSummary: vi.fn().mockResolvedValue({
                        projectUuid: mockProjectUuid,
                        organizationUuid: mockOrganizationUuid,
                    }),
                },
                projectService: {
                    _getFieldValuesMetricQuery: vi
                        .fn()
                        .mockImplementation(({ authorizeInitialExplore }) => {
                            authorizeInitialExplore?.(validExplore);
                            return {
                                metricQuery: {
                                    exploreName: validExplore.name,
                                    dimensions: ['a_dim1'],
                                    metrics: [],
                                    filters: {},
                                    sorts: [],
                                    limit: 50,
                                    tableCalculations: [],
                                },
                                explore: validExplore,
                                field,
                                initialExplore: validExplore,
                                initialField: field,
                                labelFieldId: null,
                                staticResults: [{ value: 'available value' }],
                            };
                        }),
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);
            const account = buildChartEmbedAccount([validExplore.name]);

            await expect(
                scopedService.searchFilterValues({
                    account,
                    projectUuid: mockProjectUuid,
                    filterUuid: 'filter-uuid',
                    search: '',
                    limit: 50,
                    filters: undefined,
                    forceRefresh: false,
                    tableName: 'a',
                    fieldId: 'a_dim1',
                }),
            ).resolves.toMatchObject({ results: ['available value'] });
        });

        test('authorizes an embedded Explore before resolving its requested field', async () => {
            const resolveFieldValues = vi
                .fn()
                .mockImplementation(({ authorizeInitialExplore }) => {
                    authorizeInitialExplore?.(validExplore);
                    throw new Error('reached field resolution');
                });
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                embedModel: {
                    get: vi.fn().mockResolvedValue({
                        dashboardUuids: [],
                        allowAllDashboards: false,
                        user: { userUuid: mockUserUuid },
                    }),
                },
                projectModel: {
                    getSummary: vi.fn().mockResolvedValue({
                        projectUuid: mockProjectUuid,
                        organizationUuid: mockOrganizationUuid,
                    }),
                },
                projectService: {
                    _getFieldValuesMetricQuery: resolveFieldValues,
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);

            await expect(
                scopedService.searchFilterValues({
                    account: buildChartEmbedAccount(['another_explore']),
                    projectUuid: mockProjectUuid,
                    filterUuid: 'filter-uuid',
                    search: '',
                    limit: 50,
                    filters: undefined,
                    forceRefresh: false,
                    tableName: 'a',
                    fieldId: 'a_dim1',
                }),
            ).rejects.toThrow(ForbiddenError);

            expect(resolveFieldValues).toHaveBeenCalledOnce();
        });

        test('runs a warehouse value search for an embedded Explore without a dashboard', async () => {
            const field = validExplore.tables.a.dimensions.dim1;
            const combineParameters = vi.fn().mockResolvedValue({});
            const runEmbedQuery = vi.fn().mockResolvedValue({
                rows: [{ a_dim1: 'warehouse value' }],
                cacheMetadata: { cacheHit: false },
            });
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                embedModel: {
                    get: vi.fn().mockResolvedValue({
                        dashboardUuids: [],
                        allowAllDashboards: false,
                        user: { userUuid: mockUserUuid },
                    }),
                },
                projectModel: {
                    getSummary: vi.fn().mockResolvedValue({
                        projectUuid: mockProjectUuid,
                        organizationUuid: mockOrganizationUuid,
                    }),
                },
                projectService: {
                    _getFieldValuesMetricQuery: vi
                        .fn()
                        .mockImplementation(({ authorizeInitialExplore }) => {
                            authorizeInitialExplore?.(validExplore);
                            return {
                                metricQuery: {
                                    exploreName: validExplore.name,
                                    dimensions: ['a_dim1'],
                                    metrics: [],
                                    filters: {},
                                    sorts: [],
                                    limit: 50,
                                    tableCalculations: [],
                                },
                                explore: validExplore,
                                field,
                                initialExplore: validExplore,
                                initialField: field,
                                labelFieldId: null,
                                staticResults: null,
                            };
                        }),
                    combineParameters,
                    isTimezoneSupportEnabled: vi.fn().mockResolvedValue(false),
                    getQueryTimezoneForProject: vi
                        .fn()
                        .mockResolvedValue('UTC'),
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);
            Object.assign(scopedService, { _runEmbedQuery: runEmbedQuery });

            await expect(
                scopedService.searchFilterValues({
                    account: buildChartEmbedAccount([validExplore.name]),
                    projectUuid: mockProjectUuid,
                    filterUuid: 'filter-uuid',
                    search: '',
                    limit: 50,
                    filters: undefined,
                    forceRefresh: false,
                    tableName: 'a',
                    fieldId: 'a_dim1',
                }),
            ).resolves.toMatchObject({ results: ['warehouse value'] });

            expect(combineParameters).toHaveBeenCalledWith(
                mockProjectUuid,
                validExplore,
                {},
                {},
            );
            expect(runEmbedQuery.mock.calls[0][0].queryTags).not.toHaveProperty(
                'dashboard_uuid',
            );
        });

        test.each([false, true])(
            'releases the embed query scope (query fails: %s)',
            async (fails) => {
                const disconnect = vi.fn(async () => {});
                const queryError = new Error('embed query failed');
                const results = {
                    rows: [{ a_dim1: 'warehouse value' }],
                    cacheMetadata: { cacheHit: false },
                };
                const getResultsFromCacheOrWarehouse = vi.fn(async () => {
                    expect(disconnect).not.toHaveBeenCalled();
                    if (fails) throw queryError;
                    return results;
                });
                const withWarehouseClient = vi.fn<
                    WarehouseClientFactory['withWarehouseClient']
                >(async (_ref, _context, callback) => {
                    try {
                        return await callback({
                            warehouseClient: warehouseClientMock,
                            connectionCredentials:
                                warehouseClientMock.credentials,
                            warehouseCredentials:
                                warehouseClientMock.credentials,
                            warehouseConnectionUuid: null,
                            connectionRoute: null,
                            aiPlan: null,
                            credentialKind: WarehouseCredentialKind.SHARED,
                            tunnelConnectMs: null,
                            deriveClient: vi.fn(() => warehouseClientMock),
                        });
                    } finally {
                        await disconnect();
                    }
                });
                const embedService = new EmbedService({
                    ...EmbedServiceArgumentsMock,
                    projectModel: {
                        getSummary: vi.fn().mockResolvedValue({
                            projectUuid: mockProjectUuid,
                            organizationUuid: mockOrganizationUuid,
                        }),
                    },
                    projectService: {
                        warehouseClientFactory: { withWarehouseClient },
                        _getFieldValuesMetricQuery: vi
                            .fn()
                            .mockImplementation(
                                ({ authorizeInitialExplore }) => {
                                    authorizeInitialExplore?.(validExplore);
                                    return {
                                        metricQuery: {
                                            exploreName: validExplore.name,
                                            dimensions: ['a_dim1'],
                                            metrics: [],
                                            filters: {},
                                            sorts: [],
                                            limit: 50,
                                            tableCalculations: [],
                                        },
                                        explore: validExplore,
                                        field: validExplore.tables.a.dimensions
                                            .dim1,
                                        staticResults: null,
                                    };
                                },
                            ),
                        combineParameters: vi.fn().mockResolvedValue({}),
                        projectParametersModel: {
                            find: vi.fn().mockResolvedValue([]),
                        },
                        isTimezoneSupportEnabled: vi
                            .fn()
                            .mockResolvedValue(false),
                        getQueryTimezoneForProject: vi
                            .fn()
                            .mockResolvedValue('UTC'),
                        getResultsFromCacheOrWarehouse,
                    },
                } as unknown as ConstructorParameters<typeof EmbedService>[0]);
                const account = buildChartEmbedAccount([validExplore.name]);
                const run = embedService.searchFilterValues({
                    account,
                    projectUuid: mockProjectUuid,
                    filterUuid: 'filter-uuid',
                    search: '',
                    limit: 50,
                    filters: undefined,
                    forceRefresh: false,
                    tableName: 'a',
                    fieldId: 'a_dim1',
                });
                if (fails) await expect(run).rejects.toBe(queryError);
                else
                    await expect(run).resolves.toMatchObject({
                        results: ['warehouse value'],
                    });
                expect(getResultsFromCacheOrWarehouse).toHaveBeenCalledOnce();
                expect(disconnect).toHaveBeenCalledOnce();
                expect(withWarehouseClient).toHaveBeenCalledExactlyOnceWith(
                    {
                        kind: 'binding',
                        projectUuid: mockProjectUuid,
                        binding: {
                            kind: 'explore',
                            exploreName: validExplore.name,
                        },
                        overrides: {
                            snowflakeVirtualWarehouse: validExplore.warehouse,
                            databricksCompute: validExplore.databricksCompute,
                        },
                    },
                    connectionContextFromUser(
                        {
                            userUuid: account.user.id,
                            isRegisteredUser: false,
                            isServiceAccount: false,
                        },
                        {
                            organizationUuid: mockOrganizationUuid,
                            queryContext: QueryExecutionContext.EMBED,
                        },
                    ),
                    expect.any(Function),
                );
            },
        );

        test('forwards the embed account user attributes to the field values query builder', async () => {
            // Attribute-gated visibility is enforced inside
            // getFieldValuesMetricQuery; the embed path must hand it the
            // JWT's user attributes.
            const sentinel = new ForbiddenError('stop after builder');
            const getFieldValuesMetricQueryMock = vi
                .fn()
                .mockRejectedValue(sentinel);
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                embedModel: {
                    get: vi.fn().mockResolvedValue({
                        dashboardUuids: [],
                        allowAllDashboards: false,
                        user: { userUuid: mockUserUuid },
                    }),
                },
                projectModel: {
                    getSummary: vi.fn().mockResolvedValue({
                        projectUuid: mockProjectUuid,
                        organizationUuid: mockOrganizationUuid,
                    }),
                },
                projectService: {
                    _getFieldValuesMetricQuery: getFieldValuesMetricQueryMock,
                },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);
            const account = buildChartEmbedAccount([validExplore.name]);
            account.access.controls = {
                userAttributes: { is_admin: ['true'] },
                intrinsicUserAttributes: {},
            };

            await expect(
                scopedService.searchFilterValues({
                    account,
                    projectUuid: mockProjectUuid,
                    filterUuid: 'filter-uuid',
                    search: '',
                    limit: 50,
                    filters: undefined,
                    forceRefresh: false,
                    tableName: 'a',
                    fieldId: 'a_dim1',
                }),
            ).rejects.toThrow(sentinel);

            expect(getFieldValuesMetricQueryMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    userAttributes: { is_admin: ['true'] },
                }),
            );
        });

        test('scopes dashboard lookup to the requested project', async () => {
            const dashboardUuid = 'dashboard-1';
            const dashboardModel = {
                getByIdOrSlug: vi.fn().mockRejectedValue(new Error('stop')),
            };
            const embedModel = {
                get: vi.fn().mockResolvedValue({
                    dashboardUuids: [dashboardUuid],
                    allowAllDashboards: false,
                    user: {
                        userUuid: mockUserUuid,
                    },
                }),
            };
            const scopedService = new EmbedService({
                ...EmbedServiceArgumentsMock,
                dashboardModel,
                embedModel,
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);
            const account = {
                embed: {
                    dashboardUuids: [dashboardUuid],
                    allowAllDashboards: false,
                    user: { userUuid: mockUserUuid },
                },
                authentication: {
                    type: 'jwt',
                    source: 'embed-token',
                    data: {
                        content: {
                            type: 'dashboard',
                        },
                    },
                },
                access: {
                    content: {
                        dashboardUuid,
                    },
                    filtering: { enabled: FilterInteractivityValues.all },
                },
                user: {
                    id: mockUserUuid,
                },
                organization: {
                    organizationUuid: mockOrganizationUuid,
                },
                isAnonymousUser: vi.fn().mockReturnValue(true),
            } as unknown as AnonymousAccount;

            await expect(
                scopedService.searchFilterValues({
                    account,
                    projectUuid: mockProjectUuid,
                    filterUuid: 'filter-uuid',
                    search: 'search',
                    limit: 10,
                    filters: undefined,
                    forceRefresh: false,
                }),
            ).rejects.toThrow('stop');

            expect(dashboardModel.getByIdOrSlug).toHaveBeenCalledWith(
                dashboardUuid,
                { projectUuid: mockProjectUuid },
            );
        });

        describe('dashboard filter interactivity gate', () => {
            const dashboardUuid = 'dashboard-1';
            const buildDashboardAccount = ({
                filtering,
                canExplore,
            }: {
                filtering: DashboardFilterInteractivityOptions | undefined;
                canExplore: boolean;
            }) =>
                ({
                    authentication: { type: 'jwt', source: 'embed-token' },
                    embed: {
                        dashboardUuids: [dashboardUuid],
                        allowAllDashboards: false,
                        user: { userUuid: mockUserUuid },
                    },
                    access: {
                        content: { dashboardUuid },
                        filtering,
                        controls: {
                            userAttributes: {},
                            intrinsicUserAttributes: {},
                        },
                    },
                    user: {
                        id: mockUserUuid,
                        ability: new Ability<PossibleAbilities>(
                            canExplore
                                ? [
                                      {
                                          subject: 'Explore',
                                          action: ['view'],
                                          conditions: {
                                              organizationUuid:
                                                  mockOrganizationUuid,
                                              projectUuid: mockProjectUuid,
                                          },
                                      },
                                  ]
                                : [],
                        ),
                    },
                    organization: { organizationUuid: mockOrganizationUuid },
                    isAnonymousUser: vi.fn().mockReturnValue(true),
                }) as unknown as AnonymousAccount;
            const search = (account: AnonymousAccount) => {
                const dashboardModel = {
                    getByIdOrSlug: vi
                        .fn()
                        .mockRejectedValue(new Error('reached dashboard')),
                };
                const scopedService = new EmbedService({
                    ...EmbedServiceArgumentsMock,
                    dashboardModel,
                } as unknown as ConstructorParameters<typeof EmbedService>[0]);
                return {
                    dashboardModel,
                    run: scopedService.searchFilterValues({
                        account,
                        projectUuid: mockProjectUuid,
                        filterUuid: 'filter-uuid',
                        search: '',
                        limit: 50,
                        filters: undefined,
                        forceRefresh: false,
                        tableName: 'a',
                        fieldId: 'a_dim1',
                    }),
                };
            };

            test.each([
                { filtering: undefined },
                { filtering: { enabled: FilterInteractivityValues.none } },
                { filtering: { enabled: false } },
                {
                    filtering: {
                        enabled: FilterInteractivityValues.some,
                        allowedFilters: [],
                    },
                },
            ])(
                'refuses value search when filtering is $filtering',
                async ({ filtering }) => {
                    const { run, dashboardModel } = search(
                        buildDashboardAccount({ filtering, canExplore: false }),
                    );
                    await expect(run).rejects.toThrow(ForbiddenError);
                    expect(dashboardModel.getByIdOrSlug).not.toHaveBeenCalled();
                },
            );

            test.each([
                {
                    filtering: { enabled: FilterInteractivityValues.all },
                    canExplore: false,
                },
                {
                    filtering: {
                        enabled: FilterInteractivityValues.some,
                        allowedFilters: ['filter-uuid'],
                    },
                    canExplore: false,
                },
                {
                    filtering: { enabled: FilterInteractivityValues.none },
                    canExplore: true,
                },
            ])(
                'allows value search when filtering is $filtering and canExplore is $canExplore',
                async ({ filtering, canExplore }) => {
                    const { run } = search(
                        buildDashboardAccount({ filtering, canExplore }),
                    );
                    await expect(run).rejects.toThrow('reached dashboard');
                },
            );

            describe('fields a token may search', () => {
                const allowedFilter = {
                    id: 'allowed-filter',
                    target: { fieldId: 'a_dim1', tableName: 'a' },
                };
                const restrictedFilter = {
                    id: 'restricted-filter',
                    target: { fieldId: 'b_dim1', tableName: 'b' },
                };
                const someFiltering = {
                    enabled: FilterInteractivityValues.some,
                    allowedFilters: [allowedFilter.id],
                };
                const reachedQuery = new Error('reached query');
                const searchField = (
                    account: AnonymousAccount,
                    request: {
                        filterUuid: string;
                        tableName?: string;
                        fieldId?: string;
                        filters?: AndFilterGroup;
                    },
                ) => {
                    const getFieldValuesMetricQuery = vi
                        .fn()
                        .mockRejectedValue(reachedQuery);
                    const scopedService = new EmbedService({
                        ...EmbedServiceArgumentsMock,
                        dashboardModel: {
                            getByIdOrSlug: vi.fn().mockResolvedValue({
                                uuid: dashboardUuid,
                                organizationUuid: mockOrganizationUuid,
                                spaceUuid: 'dashboard-space',
                                filters: {
                                    dimensions: [
                                        allowedFilter,
                                        restrictedFilter,
                                    ],
                                    metrics: [],
                                    tableCalculations: [],
                                },
                                tiles: [
                                    {
                                        type: DashboardTileTypes.SAVED_CHART,
                                        properties: {
                                            savedChartUuid: 'chart-1',
                                        },
                                    },
                                ],
                            }),
                        },
                        savedChartModel: {
                            getInfoForAvailableFilters: vi
                                .fn()
                                .mockResolvedValue([
                                    { exploreNames: [validExplore.name] },
                                ]),
                        },
                        projectModel: {
                            getExploreFromCache: vi
                                .fn()
                                .mockResolvedValue(validExplore),
                        },
                        projectService: {
                            _getFieldValuesMetricQuery:
                                getFieldValuesMetricQuery,
                        },
                    } as unknown as ConstructorParameters<
                        typeof EmbedService
                    >[0]);
                    return {
                        getFieldValuesMetricQuery,
                        run: scopedService.searchFilterValues({
                            account,
                            projectUuid: mockProjectUuid,
                            search: '',
                            limit: 50,
                            filters: undefined,
                            forceRefresh: false,
                            ...request,
                        }),
                    };
                };
                const siblingRule = (id: string, fieldId: string) => ({
                    id,
                    target: { fieldId },
                    operator: FilterOperator.STARTS_WITH,
                    values: ['a'],
                });

                test("drops sibling rules on fields outside allowedFilters with 'some' interactivity", async () => {
                    const allowedSibling = siblingRule('allowed', 'a_dim1');
                    const { run, getFieldValuesMetricQuery } = searchField(
                        buildDashboardAccount({
                            filtering: someFiltering,
                            canExplore: false,
                        }),
                        {
                            filterUuid: allowedFilter.id,
                            filters: {
                                id: 'siblings',
                                and: [
                                    allowedSibling,
                                    siblingRule('probe', 'b_dim1'),
                                ],
                            },
                        },
                    );
                    await expect(run).rejects.toThrow(reachedQuery);
                    expect(getFieldValuesMetricQuery).toHaveBeenCalledWith(
                        expect.objectContaining({
                            filters: { id: 'siblings', and: [allowedSibling] },
                        }),
                    );
                });

                test('searches any dashboard field for a token that can edit the dashboard', async () => {
                    const account = buildDashboardAccount({
                        filtering: someFiltering,
                        canExplore: false,
                    });
                    account.embedWriteContext = {
                        canUpdateDashboard: true,
                    } as AnonymousAccount['embedWriteContext'];
                    account.authentication = {
                        ...account.authentication,
                        data: {
                            writeActions: { spaceUuid: 'dashboard-space' },
                        },
                    } as AnonymousAccount['authentication'];
                    const { run } = searchField(account, {
                        filterUuid: 'new-filter',
                        tableName: 'b',
                        fieldId: 'b_dim1',
                    });
                    await expect(run).rejects.toThrow(reachedQuery);
                });

                test.each([
                    {
                        scenario: 'an allowed filter',
                        request: { filterUuid: allowedFilter.id },
                    },
                    {
                        scenario: 'the field of an allowed filter',
                        request: {
                            filterUuid: 'sdk-filter',
                            tableName: 'a',
                            fieldId: 'a_dim1',
                        },
                    },
                ])(
                    "searches $scenario with 'some' interactivity",
                    async ({ request }) => {
                        const { run } = searchField(
                            buildDashboardAccount({
                                filtering: someFiltering,
                                canExplore: false,
                            }),
                            request,
                        );
                        await expect(run).rejects.toThrow(reachedQuery);
                    },
                );

                test.each([
                    {
                        scenario: 'a saved filter outside allowedFilters',
                        request: { filterUuid: restrictedFilter.id },
                    },
                    {
                        scenario: 'a field no allowed filter targets',
                        request: {
                            filterUuid: 'sdk-filter',
                            tableName: 'b',
                            fieldId: 'b_dim1',
                        },
                    },
                ])(
                    "refuses $scenario with 'some' interactivity",
                    async ({ request }) => {
                        const { run, getFieldValuesMetricQuery } = searchField(
                            buildDashboardAccount({
                                filtering: someFiltering,
                                canExplore: false,
                            }),
                            request,
                        );
                        await expect(run).rejects.toThrow(
                            'is not an allowed filter',
                        );
                        expect(
                            getFieldValuesMetricQuery,
                        ).not.toHaveBeenCalled();
                    },
                );

                test.each([
                    {
                        scenario: 'viewers can add filters',
                        filtering: { ...someFiltering, canAddFilters: true },
                        canExplore: false,
                    },
                    {
                        scenario: 'the viewer can explore',
                        filtering: someFiltering,
                        canExplore: true,
                    },
                    {
                        scenario: 'every filter is interactive',
                        filtering: { enabled: FilterInteractivityValues.all },
                        canExplore: false,
                    },
                ])(
                    'searches any dashboard field when $scenario',
                    async ({ filtering, canExplore }) => {
                        const { run } = searchField(
                            buildDashboardAccount({ filtering, canExplore }),
                            {
                                filterUuid: 'sdk-filter',
                                tableName: 'b',
                                fieldId: 'b_dim1',
                            },
                        );
                        await expect(run).rejects.toThrow(reachedQuery);
                    },
                );
            });
        });

        test.each([
            {
                isInteractivityEnabled: true,
                expectedRequestParameters: { date_granularity: 'Month' },
            },
            {
                isInteractivityEnabled: false,
                expectedRequestParameters: {},
            },
            {
                isInteractivityEnabled: true,
                parameterOptions: { allowedParameters: ['region'] },
                expectedRequestParameters: {},
            },
            {
                isInteractivityEnabled: true,
                parameterOptions: {
                    allowedParameters: [],
                    values: { date_granularity: 'Day' },
                },
                expectedRequestParameters: { date_granularity: 'Day' },
            },
            {
                isInteractivityEnabled: false,
                parameterOptions: { values: { date_granularity: 'Day' } },
                expectedRequestParameters: { date_granularity: 'Day' },
            },
        ])(
            'combines embed autocomplete parameters when interactivity is $isInteractivityEnabled with $parameterOptions',
            async ({
                isInteractivityEnabled,
                parameterOptions,
                expectedRequestParameters,
            }) => {
                const dashboardUuid = 'dashboard-1';
                const field = validExplore.tables.a.dimensions.dim1;
                const effectiveParameters = { date_granularity: 'Month' };
                const combineParameters = vi
                    .fn()
                    .mockResolvedValue(effectiveParameters);
                const runEmbedQuery = vi.fn().mockResolvedValue({
                    rows: [{ a_dim1: 'result' }],
                    cacheMetadata: { cacheHit: false },
                });
                const scopedService = new EmbedService({
                    ...EmbedServiceArgumentsMock,
                    embedModel: {
                        get: vi.fn().mockResolvedValue({
                            dashboardUuids: [dashboardUuid],
                            allowAllDashboards: false,
                            user: { userUuid: mockUserUuid },
                        }),
                    },
                    dashboardModel: {
                        getByIdOrSlug: vi.fn().mockResolvedValue({
                            uuid: dashboardUuid,
                            projectUuid: mockProjectUuid,
                            organizationUuid: mockOrganizationUuid,
                            filters: {
                                dimensions: [
                                    {
                                        id: 'filter-uuid',
                                        target: {
                                            tableName: 'a',
                                            fieldId: 'a_dim1',
                                        },
                                    },
                                ],
                            },
                            parameters: {
                                date_granularity: {
                                    value: 'Week',
                                    isPinned: true,
                                },
                            },
                            tiles: [],
                        }),
                    },
                    projectService: {
                        _getFieldValuesMetricQuery: vi.fn().mockResolvedValue({
                            metricQuery: {
                                exploreName: validExplore.name,
                                dimensions: ['a_dim1'],
                                metrics: [],
                                filters: {},
                                sorts: [],
                                limit: 50,
                                tableCalculations: [],
                            },
                            explore: validExplore,
                            field,
                            initialExplore: validExplore,
                            initialField: field,
                            labelFieldId: null,
                            staticResults: null,
                        }),
                        combineParameters,
                        isTimezoneSupportEnabled: vi
                            .fn()
                            .mockResolvedValue(false),
                        getQueryTimezoneForProject: vi
                            .fn()
                            .mockResolvedValue('UTC'),
                    },
                } as unknown as ConstructorParameters<typeof EmbedService>[0]);
                Object.assign(scopedService, {
                    _runEmbedQuery: runEmbedQuery,
                });
                const account = {
                    embed: {
                        dashboardUuids: [dashboardUuid],
                        allowAllDashboards: false,
                        user: { userUuid: mockUserUuid },
                    },
                    access: {
                        content: { dashboardUuid },
                        filtering: { enabled: FilterInteractivityValues.all },
                        parameters: {
                            enabled: isInteractivityEnabled,
                            ...parameterOptions,
                        },
                        controls: {
                            userAttributes: {},
                            intrinsicUserAttributes: {},
                        },
                    },
                    user: { id: mockUserUuid },
                    organization: {
                        organizationUuid: mockOrganizationUuid,
                    },
                } as unknown as AnonymousAccount;

                await scopedService.searchFilterValues({
                    account,
                    projectUuid: mockProjectUuid,
                    filterUuid: 'filter-uuid',
                    search: '',
                    limit: 50,
                    filters: undefined,
                    forceRefresh: false,
                    parameters: { date_granularity: 'Month' },
                });

                expect(combineParameters).toHaveBeenCalledWith(
                    mockProjectUuid,
                    validExplore,
                    expectedRequestParameters,
                    { date_granularity: 'Week' },
                );
                expect(runEmbedQuery).toHaveBeenCalledWith(
                    expect.objectContaining({
                        combinedParameters: effectiveParameters,
                    }),
                );
            },
        );
    });
});

describe('embedded SQL version identity', () => {
    test.each(
        [true, false].flatMap((enabled) =>
            [true, false].map((hasClaim) => ({ enabled, hasClaim })),
        ),
    )(
        'enabled=$enabled storedClaim=$hasClaim',
        async ({ enabled, hasClaim }) => {
            const claim = hasClaim
                ? buildAgentIdentityClaim({
                      subject: { type: 'user', uuid: mockUserUuid },
                      surface: AgentActorSurface.MCP,
                      clientId: 'oauth-client',
                  })
                : null;
            const model = new SavedSqlModel({
                database: {} as never,
                lightdashConfig: lightdashConfigMock,
            });
            vi.spyOn(model, 'find').mockResolvedValue([
                {
                    saved_sql_uuid: 'sql-chart',
                    name: 'SQL chart',
                    project_uuid: mockProjectUuid,
                    organization_uuid: mockOrganizationUuid,
                    space_uuid: 'space',
                    agent_identity: claim,
                } as Parameters<typeof SavedSqlModel.convertSelectSavedSql>[0],
            ]);
            vi.spyOn(model, 'resolveColorPalette').mockResolvedValue(
                undefined as never,
            );
            const flags = vi.fn(async ({ featureFlagId, user }) => {
                if (featureFlagId !== FeatureFlags.AgentIdentity)
                    return { enabled: true };
                return {
                    enabled:
                        user.userUuid === 'embed-viewer' ? enabled : !enabled,
                };
            });
            const service = new EmbedService({
                ...EmbedServiceArgumentsMock,
                savedSqlModel: model,
                featureFlagModel: { get: flags },
                embedModel: {
                    get: vi.fn().mockResolvedValue({
                        user: { userUuid: 'embed-owner' },
                    }),
                },
                dashboardModel: {
                    getByIdOrSlug: vi.fn().mockResolvedValue({
                        uuid: 'dashboard',
                        organizationUuid: mockOrganizationUuid,
                        tiles: [
                            {
                                uuid: 'tile',
                                type: DashboardTileTypes.SQL_CHART,
                                properties: { savedSqlUuid: 'sql-chart' },
                            },
                        ],
                    }),
                },
                permissionsService: { checkEmbedSqlChartPermissions: vi.fn() },
            } as unknown as ConstructorParameters<typeof EmbedService>[0]);
            const result = await service.getDashboardSqlChartTile({
                account: {
                    user: { id: 'embed-viewer' },
                    access: { content: { dashboardUuid: 'dashboard' } },
                } as AnonymousAccount,
                projectUuid: mockProjectUuid,
                tileUuid: 'tile',
            });
            if (enabled) expect(result).toHaveProperty('agentIdentity', claim);
            else expect(result).not.toHaveProperty('agentIdentity');
            expect(flags).toHaveBeenCalledWith({
                featureFlagId: FeatureFlags.AgentIdentity,
                user: {
                    userUuid: 'embed-viewer',
                    organizationUuid: mockOrganizationUuid,
                },
            });
        },
    );
});
