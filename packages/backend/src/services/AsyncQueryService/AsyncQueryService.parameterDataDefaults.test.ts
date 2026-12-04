import { Ability } from '@casl/ability';
import {
    DimensionType,
    ExploreCompiler,
    FieldType,
    FilterOperator,
    NotFoundError,
    ParameterError,
    QueryExecutionContext,
    SupportedDbtAdapter,
    type Account,
    type AnyType,
    type Dimension,
    type Explore,
    type LightdashProjectParameter,
    type MetricQuery,
    type ParametersValuesMap,
    type PossibleAbilities,
    type Table,
} from '@lightdash/common';
import { fromApiKey, fromJwt } from '../../auth/account/account';
import {
    buildAccount,
    defaultJwtToken,
    defaultSessionUser,
} from '../../auth/account/account.mock';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { warehouseClientMock } from '../../utils/QueryBuilder/MetricQueryBuilder.mock';
import { QueryComposer } from '../../utils/QueryBuilder/QueryComposer';
import { AsyncQueryService } from './AsyncQueryService';
import { NoOpPreAggregateStrategy } from './PreAggregateStrategy';
import type { ExecuteAsyncMetricQueryArgs } from './types';

const projectUuid = 'project-uuid';
const organizationUuid = 'organization-uuid';

const source = (
    dimension: string,
    aggregate: 'max' | 'min' = 'max',
): LightdashProjectParameter['default_from_dimension'] => ({
    model: 'snapshots',
    dimension,
    aggregate,
});
const definitions: Record<string, LightdashProjectParameter> = {
    as_of: {
        label: 'As of',
        type: 'date',
        allow_custom_values: true,
        default_from_dimension: source('snapshot_date'),
    },
    min_amount: {
        label: 'Min amount',
        type: 'number',
        allow_custom_values: true,
        default_from_dimension: source('amount', 'min'),
    },
    secret_date: {
        label: 'Secret',
        type: 'date',
        allow_custom_values: true,
        default_from_dimension: source('secret_date'),
    },
    hidden_date: {
        label: 'Hidden',
        type: 'date',
        allow_custom_values: true,
        default_from_dimension: source('hidden_date'),
    },
    loaded: {
        label: 'Loaded',
        type: 'date',
        allow_custom_values: true,
        default_from_dimension: source('loaded_at'),
    },
    looped: {
        label: 'Looped',
        type: 'date',
        allow_custom_values: true,
        default_from_dimension: source('looped_date'),
    },
    status: {
        label: 'Status',
        allow_custom_values: true,
        default_from_dimension: source('status'),
    },
    elsewhere: {
        label: 'Elsewhere',
        type: 'date',
        allow_custom_values: true,
        default_from_dimension: {
            model: 'audits',
            dimension: 'audit_date',
            aggregate: 'max',
        },
    },
};

const dimension = (
    table: string,
    name: string,
    type: DimensionType,
    sql: string,
    extra: Partial<Dimension> = {},
): Dimension => ({
    fieldType: FieldType.DIMENSION,
    type,
    name,
    label: name,
    table,
    tableLabel: table,
    sql,
    hidden: false,
    ...extra,
});
const table = (name: string, dimensions: Dimension[]): Table => ({
    name,
    label: name,
    database: 'db',
    schema: 'public',
    sqlTable: `public.${name}`,
    dimensions: Object.fromEntries(dimensions.map((d) => [d.name, d])),
    metrics: {},
    lineageGraph: {},
});
const compile = (
    name: string,
    tables: Table[],
    projectParameters: Record<string, LightdashProjectParameter>,
): Explore =>
    new ExploreCompiler(warehouseClientMock).compileExplore({
        name,
        label: name,
        tags: [],
        baseTable: name,
        joinedTables: [],
        tables: Object.fromEntries(tables.map((t) => [t.name, t])),
        targetDatabase: SupportedDbtAdapter.POSTGRES,
        meta: {},
        projectParameters,
    });

const orders = (projectParameters = definitions) =>
    compile(
        'orders',
        [
            table('orders', [
                dimension('orders', 'id', DimensionType.NUMBER, '${TABLE}.id'),
                ...Object.keys(projectParameters).map((name) =>
                    dimension(
                        'orders',
                        `${name}_flag`,
                        DimensionType.STRING,
                        `\${ld.parameters.${name}}`,
                    ),
                ),
                ...(projectParameters.as_of
                    ? [
                          dimension(
                              'orders',
                              'liquid_flag',
                              DimensionType.STRING,
                              "{% if ld.parameters.as_of == '2026-01-01' %}1{% else %}0{% endif %}",
                          ),
                      ]
                    : []),
            ]),
        ],
        projectParameters,
    );
const snapshots = compile(
    'snapshots',
    [
        table('snapshots', [
            dimension(
                'snapshots',
                'snapshot_date',
                DimensionType.DATE,
                '${TABLE}.d',
            ),
            dimension(
                'snapshots',
                'amount',
                DimensionType.NUMBER,
                '${TABLE}.amount',
            ),
            dimension(
                'snapshots',
                'status',
                DimensionType.STRING,
                '${TABLE}.status',
            ),
            dimension(
                'snapshots',
                'loaded_at',
                DimensionType.TIMESTAMP,
                '${TABLE}.loaded_at',
            ),
            dimension(
                'snapshots',
                'secret_date',
                DimensionType.DATE,
                '${TABLE}.secret',
                { requiredAttributes: { team: 'finance' } },
            ),
            dimension(
                'snapshots',
                'hidden_date',
                DimensionType.DATE,
                '${TABLE}.hidden',
                { hidden: true },
            ),
            dimension(
                'snapshots',
                'looped_date',
                DimensionType.DATE,
                'CASE WHEN ${TABLE}.d <= ${ld.parameters.as_of} THEN ${TABLE}.d END',
            ),
            dimension(
                'snapshots',
                'is_current',
                DimensionType.STRING,
                '${TABLE}.d = ${ld.parameters.as_of}',
            ),
        ]),
    ],
    definitions,
);
const audits = compile(
    'audits',
    [
        table('audits', [
            dimension('audits', 'audit_date', DimensionType.DATE, '${TABLE}.d'),
        ]),
    ],
    definitions,
);

const ordersQuery = (
    dimensions: string[],
    filters: MetricQuery['filters'] = {},
): MetricQuery => ({
    exploreName: 'orders',
    dimensions,
    metrics: [],
    filters,
    sorts: [],
    limit: 10,
    tableCalculations: [],
});

const lookupValues: Record<string, unknown> = {
    snapshots_snapshot_date_default_max: '2026-11-30T00:00:00.000Z',
    snapshots_amount_default_min: '12.5',
    snapshots_status_default_max: 'shipped',
    snapshots_hidden_date_default_max: '2026-10-01',
    snapshots_secret_date_default_max: '2026-09-01',
};

const buildService = ({
    projectDefinitions = definitions,
    explores = [snapshots, audits],
    rows = lookupValues,
}: {
    projectDefinitions?: Record<string, LightdashProjectParameter>;
    explores?: Explore[];
    rows?: Record<string, unknown>;
} = {}) => {
    const triggerExplores = [orders(projectDefinitions), snapshots, audits];
    const exploreByName = (name: string) =>
        [...triggerExplores, ...explores].find((e) => e.name === name);
    const deps: Record<string, unknown> = {
        lightdashConfig: lightdashConfigMock,
        preAggregateStrategy: new NoOpPreAggregateStrategy(),
        prometheusMetrics: undefined,
        projectModel: {
            getSummary: vi.fn(async () => ({ organizationUuid })),
            getProjectWarehouseConfig: vi.fn(async () => ({
                queryTimezone: null,
            })),
            findExploreByTableName: vi.fn(async (_: string, name: string) =>
                explores.find((e) => e.baseTable === name),
            ),
            findJoinAliasExplore: vi.fn(async () => undefined),
            getExploreFromCache: vi.fn(async (_: string, name: string) =>
                exploreByName(name),
            ),
        },
        projectParametersModel: {
            find: vi.fn(async () =>
                Object.entries(projectDefinitions).map(([name, config]) => ({
                    name,
                    config,
                })),
            ),
        },
        dashboardModel: {
            getByIdOrSlug: vi.fn(async () => ({
                tiles: [
                    {
                        type: 'saved_chart',
                        properties: { savedChartUuid: 'chart-on-tile' },
                    },
                ],
                parameters: {},
            })),
        },
        savedChartModel: {
            getInfoForAvailableFilters: vi.fn(async () => [
                { exploreNames: ['snapshots'] },
            ]),
        },
    };
    const service = new AsyncQueryService(
        new Proxy(deps, {
            get: (target, key: string) => (key in target ? target[key] : {}),
        }) as never,
    );
    const anyService = service as AnyType;
    vi.spyOn(anyService, 'getUserAttributes').mockResolvedValue({
        userAttributes: {},
        intrinsicUserAttributes: {},
    });
    vi.spyOn(anyService, 'resolveTimezoneContext').mockResolvedValue({
        resolvedTimezone: 'UTC',
        displayTimezone: null,
        enabled: false,
    });
    vi.spyOn(
        anyService,
        'getExploreForMetricQueryExecution',
    ).mockImplementation(async (args: AnyType) => ({
        explore: exploreByName(args.exploreName),
        userAccessControls: {
            userAttributes: {},
            intrinsicUserAttributes: {},
        },
    }));
    vi.spyOn(
        anyService,
        'getWarehouseCredentialsWithConnection',
    ).mockResolvedValue({
        warehouseCredentials: warehouseClientMock.credentials,
        warehouseConnectionUuid: null,
        connectionRoute: null,
        aiPlan: null,
    });
    vi.spyOn(anyService, 'assertCustomSqlAuthorizedForQuery').mockResolvedValue(
        undefined,
    );
    vi.spyOn(anyService, 'isResultIdentityEnabled').mockResolvedValue(false);
    vi.spyOn(anyService, 'getPreAggregationRoutingDecision').mockResolvedValue({
        target: 'warehouse',
    });
    const executed: { queryComposer: QueryComposer; lookup: boolean }[] = [];
    vi.spyOn(anyService, 'executeAsyncQuery').mockImplementation(
        async (args: AnyType) => {
            const lookup = args.queryComposer.getMetricQuery().limit === 1;
            executed.push({ queryComposer: args.queryComposer, lookup });
            return {
                queryUuid: lookup ? `lookup-${executed.length}` : 'tile',
                cacheMetadata: { cacheHit: false },
            };
        },
    );
    const run = vi.spyOn(
        anyService,
        'runAsyncMetricQueryWithoutPermissionCheck',
    );
    vi.spyOn(service, 'pollForQueryCompletion').mockResolvedValue(undefined);
    vi.spyOn(anyService, 'getReadyQueryResults').mockImplementation(
        async () => ({ rows: [rows], fields: {}, cacheMetadata: {} }),
    );
    const lookups = () => executed.filter((e) => e.lookup);
    const tiles = () => executed.filter((e) => !e.lookup);
    const lookupArgs = () =>
        run.mock.calls
            .map(([args]) => args as ExecuteAsyncMetricQueryArgs)
            .filter((args) => args.isDataDefaultLookup);
    return { service, anyService, lookups, tiles, lookupArgs };
};

const withAbility = <T extends Account>(account: T): T => {
    // eslint-disable-next-line no-param-reassign
    account.user.ability = new Ability<PossibleAbilities>([
        { action: 'manage', subject: 'all' },
    ]);
    return account;
};
const sessionAccount = () => withAbility(buildAccount());

const embedAccount = (content: AnyType) =>
    withAbility(
        fromJwt({
            decodedToken: { ...defaultJwtToken, content },
            embed: {
                projectUuid,
                organization: {
                    organizationUuid,
                    name: 'Org',
                    createdAt: new Date('2024-01-01'),
                },
                encodedSecret: 'secret',
                dashboardUuids: [],
                allowAllDashboards: true,
                chartUuids: [],
                allowAllCharts: true,
                allowAllApps: false,
                appUuids: [],
                createdAt: '2024-01-01',
                user: null,
            },
            source: 'jwt',
            content,
            userAttributes: {
                userAttributes: {},
                intrinsicUserAttributes: {},
            },
        }),
    );
const dashboardEmbed = () =>
    embedAccount({
        type: 'dashboard',
        dashboardUuid: 'dashboard-uuid',
        chartUuids: [],
        explores: [],
    });
const chartEmbed = () =>
    embedAccount({
        type: 'chart',
        contentId: 'chart-uuid',
        chartUuids: [],
        explores: [],
    });

const runQuery = (
    service: AsyncQueryService,
    account: Account,
    metricQuery: MetricQuery,
    extra: Partial<ExecuteAsyncMetricQueryArgs> = {},
) =>
    service.executeAsyncMetricQuery({
        account,
        projectUuid,
        metricQuery,
        context: QueryExecutionContext.EXPLORE,
        ...extra,
    });

const failure = (name: string, sourceName: string, reason: string) =>
    `Couldn't load the default value for parameter "${name}" (${sourceName}): ${reason}`;
const NO_ACCESS = "you don't have access to its source";

describe('parameter defaults from data', () => {
    it('looks up an ad-hoc query default once and runs the query once', async () => {
        const { service, lookups, tiles } = buildService();
        const result = await runQuery(
            service,
            sessionAccount(),
            ordersQuery(['orders_as_of_flag']),
        );
        expect(result.usedParametersValues).toEqual({ as_of: '2026-11-30' });
        expect(lookups()).toHaveLength(1);
        expect(tiles()).toHaveLength(1);
        expect(lookups()[0].queryComposer.getMetricQuery()).toEqual(
            expect.objectContaining({
                exploreName: 'snapshots',
                dimensions: [],
                metrics: ['snapshots_snapshot_date_default_max'],
                limit: 1,
            }),
        );
    });

    it.each([
        [
            'an API token',
            () => withAbility(fromApiKey(defaultSessionUser, 'pat')),
        ],
        ['a signed-in user', sessionAccount],
    ])('resolves for %s', async (_name, account) => {
        const { service } = buildService();
        const result = await runQuery(
            service,
            account(),
            ordersQuery(['orders_min_amount_flag', 'orders_status_flag']),
        );
        expect(result.usedParametersValues).toEqual({
            min_amount: 12.5,
            status: 'shipped',
        });
    });

    it.each([
        QueryExecutionContext.SCHEDULED_CHART,
        QueryExecutionContext.API,
        QueryExecutionContext.DASHBOARD,
        QueryExecutionContext.CHART,
    ])('resolves in the %s context', async (context) => {
        const { service, lookupArgs } = buildService();
        const result = await runQuery(
            service,
            sessionAccount(),
            ordersQuery(['orders_as_of_flag']),
            { context, invalidateCache: true },
        );
        expect(result.usedParametersValues).toEqual({ as_of: '2026-11-30' });
        expect(lookupArgs()[0]).toEqual(
            expect.objectContaining({ context, invalidateCache: true }),
        );
    });

    it('runs an agent-style lookup with the same attribute overrides', async () => {
        const { service, lookupArgs } = buildService();
        const overrides = {
            userAttributeOverrides: { team: ['finance'] },
            intrinsicUserAttributeOverrides: { email: 'agent@example.com' },
        };
        const result = await service.executeMetricQueryAndGetResults({
            account: sessionAccount(),
            projectUuid,
            metricQuery: ordersQuery(['orders_secret_date_flag']),
            context: QueryExecutionContext.AI,
            ...overrides,
        });
        expect(result.queryUuid).toBe('tile');
        expect(lookupArgs()[0]).toEqual(expect.objectContaining(overrides));
    });

    it('resolves for a saved chart', async () => {
        const { service, anyService, lookups, tiles } = buildService();
        vi.spyOn(anyService, 'getViewableSavedChart').mockResolvedValue({
            uuid: 'chart-uuid',
            organizationUuid,
            tableName: 'orders',
            parameters: {},
            metricQuery: ordersQuery(['orders_as_of_flag']),
            chartConfig: { type: 'table' },
            tableConfig: { columnOrder: [] },
        });
        vi.spyOn(
            anyService,
            'getExploreWithUserAccessControls',
        ).mockResolvedValue({
            explore: orders(),
            userAccessControls: {
                userAttributes: {},
                intrinsicUserAttributes: {},
            },
        });
        anyService.analyticsModel = {
            addChartViewEvent: vi.fn(async () => undefined),
        };
        anyService.organizationSettingsModel = {
            get: vi.fn(async () => ({ queryLimit: null, csvCellsLimit: null })),
        };
        const result = await service.executeAsyncSavedChartQuery({
            account: sessionAccount(),
            projectUuid,
            chartUuid: 'chart-uuid',
            context: QueryExecutionContext.CHART,
        });
        expect(result.usedParametersValues).toEqual({ as_of: '2026-11-30' });
        expect(lookups()).toHaveLength(1);
        expect(tiles()).toHaveLength(1);
    });

    it.each([
        ['a chart-saved value', {}, '2026-11-30'],
        ['a dashboard value', { as_of: '2026-01-15' }, '2026-01-15'],
    ])(
        'resolves a dashboard tile over %s',
        async (_name, dashboardValues, expected) => {
            const { service, anyService, lookups } = buildService();
            vi.spyOn(
                anyService,
                'getExploreWithUserAccessControls',
            ).mockResolvedValue({
                explore: orders(),
                userAccessControls: {
                    userAttributes: {},
                    intrinsicUserAttributes: {},
                },
            });
            vi.spyOn(
                anyService,
                'checkDashboardChartQueryPermissions',
            ).mockResolvedValue(undefined);
            vi.spyOn(
                anyService,
                'getDashboardTileParameterLayer',
            ).mockResolvedValue({ dashboardValues, excludedKeys: [] });
            anyService.spaceModel = {
                getSpaceSummary: vi.fn(async () => ({})),
            };
            anyService.analyticsModel = {
                addChartViewEvent: vi.fn(async () => undefined),
            };
            anyService.organizationSettingsModel = {
                get: vi.fn(async () => ({
                    queryLimit: null,
                    csvCellsLimit: null,
                })),
            };
            const result = await service.executeAsyncDashboardChartQuery({
                account: sessionAccount(),
                projectUuid,
                chartUuid: 'chart-uuid',
                tileUuid: 'tile-uuid',
                dashboardUuid: 'dashboard-uuid',
                dashboardFilters: {
                    dimensions: [],
                    metrics: [],
                    tableCalculations: [],
                },
                dashboardSorts: [],
                context: QueryExecutionContext.DASHBOARD,
                preloadedSavedChart: {
                    uuid: 'chart-uuid',
                    projectUuid,
                    organizationUuid,
                    tableName: 'orders',
                    parameters: { as_of: '2020-01-01' },
                    metricQuery: ordersQuery(['orders_as_of_flag']),
                    chartConfig: { type: 'table' },
                    tableConfig: { columnOrder: [] },
                } as AnyType,
            });
            expect(result.usedParametersValues).toEqual({ as_of: expected });
            expect(lookups()).toHaveLength(expected === '2026-11-30' ? 1 : 0);
        },
    );

    it('resolves for a cost estimate', async () => {
        const { anyService } = buildService();
        const queryComposer: QueryComposer =
            await anyService.prepareMetricQueryAsyncQueryArgs({
                account: sessionAccount(),
                projectUuid,
                metricQuery: ordersQuery(['orders_as_of_flag']),
                explore: orders(),
                warehouseSqlBuilder: warehouseClientMock,
                parameters: {},
                context: QueryExecutionContext.EXPLORE,
            });
        expect(queryComposer.getUsedParameters()).toEqual({
            as_of: '2026-11-30',
        });
    });

    it('resolves a reference typed into a filter value', async () => {
        const { service, lookups, tiles } = buildService();
        await runQuery(
            service,
            sessionAccount(),
            ordersQuery(['orders_id'], {
                dimensions: {
                    id: 'filter',
                    and: [
                        {
                            id: 'rule',
                            target: { fieldId: 'orders_id' },
                            operator: FilterOperator.GREATER_THAN,
                            values: ['${ld.parameters.min_amount}'],
                        },
                    ],
                },
            }),
        );
        expect(lookups()).toHaveLength(1);
        expect(tiles()[0].queryComposer.getSql({ columnLimit: 100 })).toContain(
            '> (12.5)',
        );
    });

    it('resolves a reference read only in Liquid', async () => {
        const { service, lookups } = buildService();
        await runQuery(
            service,
            sessionAccount(),
            ordersQuery(['orders_liquid_flag']),
        );
        expect(lookups()).toHaveLength(1);
    });

    it.each([
        ['an empty string', { status: '' }, ['orders_status_flag']],
        ['an empty list', { status: [] }, ['orders_status_flag']],
        ['zero', { min_amount: 0 }, ['orders_min_amount_flag']],
    ])(
        'does not look up a parameter set to %s',
        async (_name, parameters, dimensions) => {
            const { service, lookups } = buildService();
            await runQuery(service, sessionAccount(), ordersQuery(dimensions), {
                parameters: parameters as ParametersValuesMap,
            });
            expect(lookups()).toHaveLength(0);
        },
    );

    it('changes nothing for a project without data defaults', async () => {
        const projectDefinitions = {
            region: { label: 'Region', default: 'EU', options: ['EU'] },
        };
        const { service, anyService, lookups, tiles } = buildService({
            projectDefinitions,
        });
        const compileSpy = vi.spyOn(QueryComposer.prototype, 'compile');
        const prepare =
            anyService.prepareMetricQueryAsyncQueryArgs.bind(anyService);
        const prepared: { composer: QueryComposer; compiles: number }[] = [];
        vi.spyOn(
            anyService,
            'prepareMetricQueryAsyncQueryArgs',
        ).mockImplementation(async (args: AnyType) => {
            const before = compileSpy.mock.calls.length;
            const composer = await prepare(args);
            prepared.push({
                composer,
                compiles: compileSpy.mock.calls.length - before,
            });
            return composer;
        });
        await runQuery(
            service,
            sessionAccount(),
            ordersQuery(['orders_region_flag']),
        );
        expect(prepared).toHaveLength(1);
        expect(prepared[0].compiles).toBe(0);
        expect(prepared[0].composer.getParameters()).toEqual({ region: 'EU' });
        expect(lookups()).toHaveLength(0);
        expect(tiles()).toHaveLength(1);
        compileSpy.mockRestore();
    });

    describe('embeds', () => {
        it('resolves on a dashboard embed when a tile uses the source model', async () => {
            const { service } = buildService();
            const result = await runQuery(
                service,
                dashboardEmbed(),
                ordersQuery(['orders_as_of_flag']),
            );
            expect(result.usedParametersValues).toEqual({
                as_of: '2026-11-30',
            });
        });

        it('fails on a dashboard embed when no tile uses the source model', async () => {
            const { service, lookups } = buildService();
            await expect(
                runQuery(
                    service,
                    dashboardEmbed(),
                    ordersQuery(['orders_elsewhere_flag']),
                ),
            ).rejects.toThrow(
                new ParameterError(
                    failure('elsewhere', 'max of audits.audit_date', NO_ACCESS),
                ),
            );
            expect(lookups()).toHaveLength(0);
        });

        it('fails the same way on a dashboard embed with no chart tiles', async () => {
            const { service, anyService } = buildService();
            anyService.savedChartModel.getInfoForAvailableFilters = vi.fn(
                async () => {
                    throw new NotFoundError('Saved queries not found');
                },
            );
            await expect(
                runQuery(
                    service,
                    dashboardEmbed(),
                    ordersQuery(['orders_as_of_flag']),
                ),
            ).rejects.toThrow(
                new ParameterError(
                    failure(
                        'as_of',
                        'max of snapshots.snapshot_date',
                        NO_ACCESS,
                    ),
                ),
            );
        });

        it('resolves on a chart embed when the source is in the chart explore', async () => {
            const { service } = buildService();
            const result = await runQuery(service, chartEmbed(), {
                ...ordersQuery(['snapshots_is_current']),
                exploreName: 'snapshots',
            });
            expect(result.usedParametersValues).toEqual({
                as_of: '2026-11-30',
            });
        });

        it('fails on a chart embed when the source is in another model', async () => {
            const { service } = buildService();
            await expect(
                runQuery(
                    service,
                    chartEmbed(),
                    ordersQuery(['orders_as_of_flag']),
                ),
            ).rejects.toThrow(
                new ParameterError(
                    failure(
                        'as_of',
                        'max of snapshots.snapshot_date',
                        NO_ACCESS,
                    ),
                ),
            );
        });
    });

    it.each([
        ['a signed-in user', sessionAccount],
        ['an embed', dashboardEmbed],
    ])(
        'fails for %s when user attributes hide the source',
        async (_name, account) => {
            const { service, lookups } = buildService();
            const error = await runQuery(
                service,
                account(),
                ordersQuery(['orders_secret_date_flag']),
            ).catch((e: Error) => e);
            expect(error).toBeInstanceOf(ParameterError);
            expect((error as Error).message).toBe(
                failure(
                    'secret_date',
                    'max of snapshots.secret_date',
                    NO_ACCESS,
                ),
            );
            expect(lookups()).toHaveLength(0);
        },
    );

    it('fails for an agent-style call whose overrides hide the source', async () => {
        const { service } = buildService();
        await expect(
            service.executeMetricQueryAndGetResults({
                account: sessionAccount(),
                projectUuid,
                metricQuery: ordersQuery(['orders_secret_date_flag']),
                context: QueryExecutionContext.AI,
                userAttributeOverrides: { team: ['sales'] },
            }),
        ).rejects.toThrow(
            failure('secret_date', 'max of snapshots.secret_date', NO_ACCESS),
        );
    });

    it('fails clearly when the source reads another data default, without running it', async () => {
        const { service, lookupArgs, lookups } = buildService();
        await expect(
            runQuery(
                service,
                sessionAccount(),
                ordersQuery(['orders_looped_flag']),
            ),
        ).rejects.toThrow(
            failure(
                'looped',
                'max of snapshots.looped_date',
                'its source reads parameter "as_of", whose default also comes from data',
            ),
        );
        expect(lookupArgs()).toHaveLength(1);
        expect(lookups()).toHaveLength(0);
    });

    it('fails a date parameter whose source is not a date dimension', async () => {
        const { service } = buildService();
        await expect(
            runQuery(
                service,
                sessionAccount(),
                ordersQuery(['orders_loaded_flag']),
            ),
        ).rejects.toThrow(
            failure(
                'loaded',
                'max of snapshots.loaded_at',
                'its source is not a date dimension',
            ),
        );
    });

    it('fails when the source has no value', async () => {
        const { service } = buildService({ rows: {} });
        await expect(
            runQuery(
                service,
                sessionAccount(),
                ordersQuery(['orders_as_of_flag']),
            ),
        ).rejects.toThrow(
            failure(
                'as_of',
                'max of snapshots.snapshot_date',
                'its source has no value',
            ),
        );
    });

    it('resolves from a hidden dimension', async () => {
        const { service } = buildService();
        const result = await runQuery(
            service,
            sessionAccount(),
            ordersQuery(['orders_hidden_date_flag']),
        );
        expect(result.usedParametersValues).toEqual({
            hidden_date: '2026-10-01',
        });
    });
});

describe('parameter defaults from data in SQL charts', () => {
    const prepareSqlChart = (account: Account, sql: string) => {
        const { anyService } = buildService();
        const discovered: string[] = [];
        anyService.warehouseClientFactory = {
            withWarehouseClient: async (
                _binding: unknown,
                _context: unknown,
                callback: AnyType,
            ) =>
                callback({
                    warehouseClient: {
                        ...warehouseClientMock,
                        getQueryFields: vi.fn(async (query: string) => {
                            discovered.push(query);
                            return { value: { type: DimensionType.STRING } };
                        }),
                    },
                    warehouseCredentials: warehouseClientMock.credentials,
                    warehouseConnectionUuid: null,
                    connectionRoute: null,
                    aiPlan: null,
                }),
        };
        return {
            discovered,
            prepared: anyService.prepareSqlChartAsyncQueryArgs({
                account,
                projectUuid,
                organizationUuid,
                sql,
                context: QueryExecutionContext.SQL_CHART,
            }),
        };
    };

    it('runs the SQL with the looked-up value', async () => {
        const { discovered, prepared } = prepareSqlChart(
            sessionAccount(),
            'SELECT * FROM t WHERE d = ${ld.parameters.as_of}',
        );
        await prepared;
        expect(discovered[0]).toContain("'2026-11-30'");
    });

    it('fails clearly when the default cannot load', async () => {
        const { prepared } = prepareSqlChart(
            sessionAccount(),
            'SELECT * FROM t WHERE d = ${ld.parameters.loaded}',
        );
        await expect(prepared).rejects.toThrow(
            failure(
                'loaded',
                'max of snapshots.loaded_at',
                'its source is not a date dimension',
            ),
        );
    });

    it('refuses a chart embed, which has no explore to hold the source', async () => {
        const { prepared } = prepareSqlChart(
            chartEmbed(),
            'SELECT * FROM t WHERE d = ${ld.parameters.as_of}',
        );
        await expect(prepared).rejects.toThrow(
            failure('as_of', 'max of snapshots.snapshot_date', NO_ACCESS),
        );
    });
});

describe('parameter defaults from data in View underlying data', () => {
    it('keeps the fields whose default loads and drops only those whose default fails', async () => {
        const { service, anyService } = buildService();
        const explore = orders();
        vi.spyOn(anyService, 'assertCanReadStoredResults').mockResolvedValue(
            undefined,
        );
        vi.spyOn(
            anyService,
            'assertSavedChartQuerySourceAccess',
        ).mockResolvedValue(undefined);
        vi.spyOn(
            anyService,
            'getExploreWithUserAccessControls',
        ).mockResolvedValue({
            explore,
            userAccessControls: {
                userAttributes: {},
                intrinsicUserAttributes: {},
            },
        });
        anyService.queryHistoryModel = {
            get: vi.fn(async () => ({
                queryUuid: 'source-query',
                metricQuery: ordersQuery(['orders_id']),
                fields: { orders_id: explore.tables.orders.dimensions.id },
                requestParameters: {},
            })),
        };
        anyService.organizationSettingsModel = {
            get: vi.fn(async () => ({ queryLimit: null, csvCellsLimit: null })),
        };
        const result = await service.executeAsyncUnderlyingDataQuery({
            account: sessionAccount(),
            projectUuid,
            underlyingDataSourceQueryUuid: 'source-query',
            context: QueryExecutionContext.VIEW_UNDERLYING_DATA,
            filters: {},
        });
        expect(result.metricQuery.dimensions).toEqual(
            expect.arrayContaining(['orders_as_of_flag', 'orders_status_flag']),
        );
        expect(result.metricQuery.dimensions).not.toContain(
            'orders_secret_date_flag',
        );
        expect(result.usedParametersValues).toEqual(
            expect.objectContaining({ as_of: '2026-11-30', status: 'shipped' }),
        );
    });
});
