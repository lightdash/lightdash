import {
    DbtError,
    DbtProjectType,
    DimensionType,
    getDeferredExploreName,
    InlineErrorType,
    isExploreError,
    SupportedDbtAdapter,
    SupportedDbtVersions,
    WarehouseTypes,
    type CreateWarehouseCredentials,
    type DbtExploreIdentity,
    type DbtManifest,
    type DbtRawModelNode,
    type Explore,
    type ExploreError,
    type LightdashProjectConfig,
    type PrefixedExploreNames,
    type WarehouseClient,
} from '@lightdash/common';
import { type ExploreNaming } from '../../models/ProjectModel/exploreNameAllocation';
import { planPlainExploreNameOwners } from '../../models/ProjectModel/plainExploreNameOwners';
import {
    type BoundExplore,
    type MultiConnectionCarry,
    type ProjectModel,
    type StagedExploreWriteCheck,
} from '../../models/ProjectModel/ProjectModel';
import {
    type CompilableDbtSource,
    type CompileGroupPlan,
} from '../../projectAdapters/CompileGroup';
import { CompileSecretValues } from '../../projectAdapters/sourceFailureIsolation';
import { type SourceProjectFiles } from '../../types';
import { warehouseClientMock } from '../../utils/QueryBuilder/MetricQueryBuilder.mock';
import { validExplore } from '../ProjectService/ProjectService.mock';
import {
    connectionContextFromUser,
    WarehouseCredentialKind,
} from '../WarehouseClientFactory/ConnectionContext';
import {
    type ScopedWarehouseConnection,
    type WarehouseClientFactory,
} from '../WarehouseClientFactory/WarehouseClientFactory';
import {
    MultiConnectionCompiler,
    type FetchSourceManifest,
} from './MultiConnectionCompiler';

const postgres: CreateWarehouseCredentials = {
    type: WarehouseTypes.POSTGRES,
    host: 'postgres',
    port: 5432,
    dbname: 'warehouse',
    schema: 'public',
    user: 'user',
    password: 'password',
};
const trino: CreateWarehouseCredentials = {
    ...postgres,
    type: WarehouseTypes.TRINO,
    port: 8080,
    http_scheme: 'http',
};
const model = (
    project: string,
    name: string,
): DbtRawModelNode & DbtManifest['nodes'][string] => ({
    unique_id: `model.${project}.${name}`,
    resource_type: 'model',
    access: 'public',
    raw_code: 'select 1 as id',
    compiled: true,
    config: { materialized: 'table', snowflake_warehouse: '' },
    name,
    package_name: project,
    path: `${name}.sql`,
    original_file_path: `models/${name}.sql`,
    alias: name,
    relation_name: `"warehouse"."public"."${name}"`,
    schema: 'public',
    database: 'warehouse',
    columns: { id: { name: 'id', description: '', meta: {} } },
    meta: {},
    fqn: [project, name],
    checksum: { name: 'sha256', checksum: 'test' },
    description: '',
    tags: [],
});
const manifest = (
    project: string,
    name: string,
    adapter: SupportedDbtAdapter,
): DbtManifest => {
    const node = model(project, name);
    return {
        metadata: {
            dbt_schema_version:
                'https://schemas.getdbt.com/dbt/manifest/v11.json',
            generated_at: '2026-10-17T00:00:00Z',
            adapter_type: adapter,
            project_name: project,
        },
        nodes: { [node.unique_id]: node },
        metrics: {},
        docs: {},
    };
};
const source = (name: string, precedence: number): CompilableDbtSource => ({
    name,
    precedence,
    projectDbtSourceUuid: `${name}-uuid`,
    projectUuid: 'project',
    isPrimary: false,
    createdAt: new Date('2026-10-17'),
    updatedAt: new Date('2026-10-17'),
    warehouseConnectionUuid: null,
    warehouseLocation: { database: null, schema: null },
    hasCredentialError: false,
    dbtConnection: {
        type: DbtProjectType.GITHUB,
        authorization_method: 'personal_access_token',
        repository: `acme/${name}`,
        branch: 'main',
        project_sub_path: '/',
    },
});
const collect = async <T>(stream: AsyncIterable<T>): Promise<T[]> => {
    const items: T[] = [];
    for await (const item of stream) items.push(item);
    return items;
};
const missing = (project = 'shared_dimensions') =>
    new DbtError(
        `depends on a node named 'calendar' in package or project '${project}' which was not found`,
    );

const harness = ({
    mixed = true,
    extraCredentials = trino,
    providerGroup = 'original',
}: {
    mixed?: boolean;
    extraCredentials?: CreateWarehouseCredentials;
    providerGroup?: 'original' | 'extra' | 'later';
} = {}) => {
    const shared = source('shared', 1);
    const analytics = source('analytics', 2);
    const plans: CompileGroupPlan[] = [
        {
            warehouseConnectionUuid: null,
            connectionName: 'Postgres (jaffle)',
            listedDatabases: {
                listAllDatabases: false,
                additionalDatabases: [],
            },
            sources: providerGroup === 'original' ? [shared] : [],
        },
        {
            warehouseConnectionUuid: 'extra',
            connectionName:
                extraCredentials.type === WarehouseTypes.TRINO
                    ? 'Trino (tpch)'
                    : 'Postgres (extra)',
            listedDatabases: {
                listAllDatabases: false,
                additionalDatabases: [],
            },
            sources:
                providerGroup === 'extra' ? [analytics, shared] : [analytics],
        },
    ];
    if (providerGroup === 'later') {
        plans.push({
            ...plans[0],
            warehouseConnectionUuid: 'later',
            sources: [shared],
        });
    }
    const makeConnection = (
        credentials: CreateWarehouseCredentials,
    ): ScopedWarehouseConnection => {
        const adapter =
            credentials.type === WarehouseTypes.TRINO
                ? SupportedDbtAdapter.TRINO
                : SupportedDbtAdapter.POSTGRES;
        const client: WarehouseClient = {
            ...warehouseClientMock,
            credentials,
            getAdapterType: () => adapter,
            getCatalog: vi.fn(async () => ({
                warehouse: {
                    public: {
                        primary_orders: { id: DimensionType.NUMBER },
                        calendar: { id: DimensionType.NUMBER },
                        orders: { id: DimensionType.NUMBER },
                    },
                },
            })),
        };
        return {
            warehouseClient: client,
            connectionCredentials: credentials,
            warehouseCredentials: credentials,
            deriveClient: () => client,
            aiPlan: null,
            warehouseConnectionUuid: null,
            connectionRoute: null,
            credentialKind: WarehouseCredentialKind.COMPILE,
            tunnelConnectMs: null,
        };
    };
    const withWarehouseClient = vi.fn(
        async (
            request: Parameters<
                WarehouseClientFactory['withWarehouseClient']
            >[0],
            _context: Parameters<
                WarehouseClientFactory['withWarehouseClient']
            >[1],
            callback: Parameters<
                WarehouseClientFactory['withWarehouseClient']
            >[2],
        ) => {
            if (request.kind !== 'compile')
                throw new Error('Expected compile request');
            return callback(makeConnection(request.credentials));
        },
    );
    const saved: BoundExplore[] = [];
    const saveMultiConnectionExplores = vi.fn(
        async (
            _projectUuid: string,
            explores: AsyncIterable<BoundExplore>,
            _carry: MultiConnectionCarry,
            _beforeWrite?: StagedExploreWriteCheck,
            _naming?: ExploreNaming,
        ) => {
            saved.push(...(await collect(explores)));
            return {
                cachedExploreUuids: saved.map(({ explore }) => explore.name),
            };
        },
    );
    const projectModel = {
        countCachedExploresForDbtSource: vi.fn(async () => 2),
        getDbtSourceIdentity: vi.fn(async () => ({
            dbtSourceUuid: 'primary-uuid',
            dbtSourceName: 'primary',
        })),
        getPlainExploreNameOwners: vi.fn<
            ProjectModel['getPlainExploreNameOwners']
        >(async () => new Map()),
        getPrefixedExploreNames: vi.fn(
            async (): Promise<PrefixedExploreNames> => new Map(),
        ),
        saveMultiConnectionExplores,
        upsertMergedManifest: vi.fn(),
        deleteMergedManifest: vi.fn(),
    };
    const saveCompileArtifacts = vi.fn();
    const compiler = new MultiConnectionCompiler({
        projectModel,
        warehouseClientFactory: {
            withWarehouseClient,
        },
        projectDbtSourcesModel: {},
        warehouseConnectionCompileModel: {
            getCatalogCache: vi.fn(async () => undefined),
            saveCompileArtifacts,
        },
    } as unknown as ConstructorParameters<typeof MultiConnectionCompiler>[0]);
    vi.spyOn(compiler, 'planGroups').mockResolvedValue(plans);
    const timings = { gitRefreshMs: null, depsMs: null, manifestMs: 0 };
    const fetchSourceManifest = vi.fn<FetchSourceManifest>(
        async (dbtSource, credentials) => {
            const adapter =
                credentials.type === WarehouseTypes.TRINO
                    ? SupportedDbtAdapter.TRINO
                    : SupportedDbtAdapter.POSTGRES;
            if (dbtSource.name === 'shared') {
                return {
                    manifest: manifest(
                        'shared_dimensions',
                        'calendar',
                        adapter,
                    ),
                    timings,
                };
            }
            throw missing();
        },
    );
    const input: Parameters<typeof compiler.compile>[0] = {
        projectUuid: 'project',
        context: connectionContextFromUser(
            { userUuid: 'user' },
            { organizationUuid: 'org', queryContext: null, purpose: 'compile' },
        ),
        primary: {
            fetchManifest: async () => ({
                manifest: manifest(
                    'primary_project',
                    'primary_orders',
                    SupportedDbtAdapter.POSTGRES,
                ),
                timings,
            }),
            connection: makeConnection(postgres),
            warehouseCredentials: postgres,
            cachedWarehouse: {
                warehouseCatalog: undefined,
                onWarehouseCatalogChange: vi.fn(),
            },
            dbtProjectDir: undefined,
        },
        dbtVersion: SupportedDbtVersions.V1_8,
        mixedWarehouseConnectionsEnabled: mixed,
        concurrency: 2,
        fetchSourceManifest,
        loadExtraCredentials: vi.fn(async (uuid) =>
            uuid === 'later' ? postgres : extraCredentials,
        ),
    };
    return {
        compiler,
        input,
        plans,
        fetchSourceManifest,
        saveMultiConnectionExplores,
        saved,
        withWarehouseClient,
        projectModel,
        saveCompileArtifacts,
    };
};

const primaryDbtSource = (
    warehouseConnectionUuid: string | null = null,
): CompilableDbtSource => ({
    ...source('primary', 0),
    projectDbtSourceUuid: 'primary-uuid',
    isPrimary: true,
    warehouseConnectionUuid,
});

const compileInputWithPrimarySource = (
    h: ReturnType<typeof harness>,
    primarySource = primaryDbtSource(),
) => {
    const fetchPrimaryAsSource = h.input.primary.fetchManifest;
    const fetchOtherSource = h.fetchSourceManifest.getMockImplementation()!;
    h.fetchSourceManifest.mockImplementation(
        async (dbtSource, credentials, connection) =>
            dbtSource.projectDbtSourceUuid ===
            primarySource.projectDbtSourceUuid
                ? fetchPrimaryAsSource()
                : fetchOtherSource(dbtSource, credentials, connection),
    );
    h.plans
        .find(
            (plan) =>
                plan.warehouseConnectionUuid ===
                primarySource.warehouseConnectionUuid,
        )!
        .sources.unshift(primarySource);
    const primaryFetch = vi.fn(async () => {
        throw new Error('The primary source is fetched as a plan source');
    });
    const dbtSources = [
        primarySource,
        ...h.plans
            .flatMap((plan) => plan.sources)
            .filter((planned) => planned !== primarySource),
    ];
    return {
        primaryFetch,
        dbtSources,
        input: {
            ...h.input,
            compileSourcesIndividually: true,
            dbtSources,
            primary: { ...h.input.primary, fetchManifest: primaryFetch },
        },
    };
};

const primaryOrdersIdentity: DbtExploreIdentity = {
    sourceUuid: 'primary-uuid',
    sourceName: 'primary',
    packageName: 'primary_project',
    uniqueId: 'model.primary_project.primary_orders',
    modelName: 'primary_orders',
};
const calendarIdentity: DbtExploreIdentity = {
    sourceUuid: 'shared-uuid',
    sourceName: 'shared',
    packageName: 'shared_dimensions',
    uniqueId: 'model.shared_dimensions.calendar',
    modelName: 'calendar',
};
const expectExploreIdentities = (
    explores: (Explore | ExploreError)[],
    identities: DbtExploreIdentity[],
) => {
    expect(explores).toHaveLength(identities.length);
    expect(explores.filter(isExploreError)).toEqual([]);
    expect(
        Object.fromEntries(
            explores.map((explore) => [explore.name, explore.dbtModelIdentity]),
        ),
    ).toEqual(
        Object.fromEntries(
            identities.map((identity) => [
                getDeferredExploreName({
                    unique_id: identity.uniqueId,
                    lightdash_source_uuid: identity.sourceUuid ?? undefined,
                }),
                identity,
            ]),
        ),
    );
};

describe('independent source compilation', () => {
    afterEach(() => vi.restoreAllMocks());

    it('keeps a failed source and publishes healthy original and extra sources', async () => {
        const h = harness();
        h.plans[1].sources.push(source('healthy', 3));
        h.fetchSourceManifest.mockImplementation(
            async (dbtSource, credentials) => {
                if (dbtSource.name === 'analytics') throw missing();
                return {
                    manifest: manifest(
                        dbtSource.name === 'shared'
                            ? 'shared_dimensions'
                            : 'healthy',
                        dbtSource.name === 'shared' ? 'calendar' : 'orders',
                        credentials.type === WarehouseTypes.TRINO
                            ? SupportedDbtAdapter.TRINO
                            : SupportedDbtAdapter.POSTGRES,
                    ),
                    timings: {
                        gitRefreshMs: null,
                        depsMs: null,
                        manifestMs: 0,
                    },
                };
            },
        );
        const compilation = await h.compiler.compile(h.input);
        const explores = await collect(compilation.exploreStream);
        expectExploreIdentities(explores, [
            primaryOrdersIdentity,
            calendarIdentity,
            {
                sourceUuid: 'healthy-uuid',
                sourceName: null,
                packageName: 'healthy',
                uniqueId: 'model.healthy.orders',
                modelName: 'orders',
            },
        ]);
        expect(compilation.carry).toEqual({
            kind: 'connections',
            warehouseConnectionUuids: [],
            dbtSourceUuids: ['analytics-uuid'],
        });
        expect(compilation.warnings).toEqual([
            "Source \"analytics\" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.\ndepends on a node named 'calendar' in package or project 'shared_dimensions' which was not found",
        ]);
        expect(compilation.bindingOf(explores[2].name)).toBe('extra');
        expect(compilation.bindingOf(explores[0].name)).toBeNull();
        expect(h.fetchSourceManifest).toHaveBeenCalledTimes(3);
        await compilation.persistArtifacts();
        expect(h.projectModel.upsertMergedManifest).toHaveBeenCalledOnce();
        expect(h.saveCompileArtifacts).toHaveBeenCalledOnce();
    });

    it('masks the secret values the compile holds in source and connection warnings', async () => {
        const knownSecrets = () => {
            const secretValues = new CompileSecretValues();
            secretValues.addWarehouseCredentials({
                ...trino,
                password: 'SyntheticTrinoPw31',
            } as CreateWarehouseCredentials);
            secretValues.addDbtTarget({
                kind: 'target',
                target: {},
                environment: {
                    LIGHTDASH_DBT_PROFILE_VAR_TOKEN: 'syntheticResolvedToken02',
                },
            });
            return secretValues;
        };
        const sourceFailure = harness();
        sourceFailure.input.secretValues = knownSecrets();
        sourceFailure.fetchSourceManifest.mockImplementation(
            async (dbtSource, credentials) => {
                if (dbtSource.name === 'analytics')
                    throw new DbtError(
                        'Runtime Error: token syntheticResolvedToken02 was rejected',
                    );
                return {
                    manifest: manifest(
                        'shared_dimensions',
                        'calendar',
                        credentials.type === WarehouseTypes.TRINO
                            ? SupportedDbtAdapter.TRINO
                            : SupportedDbtAdapter.POSTGRES,
                    ),
                    timings: {
                        gitRefreshMs: null,
                        depsMs: null,
                        manifestMs: 0,
                    },
                };
            },
        );
        const sourceCompilation = await sourceFailure.compiler.compile(
            sourceFailure.input,
        );
        expect(sourceCompilation.warnings).toEqual([
            'Source "analytics" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.\nRuntime Error: token ***** was rejected',
        ]);
        expect(sourceCompilation.skippedSources).toEqual([
            {
                kind: 'source',
                name: 'analytics',
                message: sourceCompilation.warnings[0],
            },
        ]);

        const connectionFailure = harness();
        connectionFailure.input.secretValues = knownSecrets();
        connectionFailure.input.loadExtraCredentials = vi
            .fn()
            .mockRejectedValue(
                new Error('sign-in refused for SyntheticTrinoPw31'),
            );
        expect(
            (await connectionFailure.compiler.compile(connectionFailure.input))
                .warnings,
        ).toEqual([
            'Connection "Trino (tpch)" failed to compile, so its previous explores are kept: sign-in refused for *****',
        ]);
    });

    it('keeps the whole failed connection and persists only successful artifacts', async () => {
        const h = harness();
        h.input.loadExtraCredentials = vi
            .fn()
            .mockRejectedValue(new Error('credentials unavailable'));
        const compilation = await h.compiler.compile(h.input);
        expectExploreIdentities(await collect(compilation.exploreStream), [
            primaryOrdersIdentity,
            calendarIdentity,
        ]);
        expect(compilation.carry).toEqual({
            kind: 'connections',
            warehouseConnectionUuids: ['extra'],
        });
        expect(compilation.warnings).toEqual([
            'Connection "Trino (tpch)" failed to compile, so its previous explores are kept: credentials unavailable',
        ]);
        expect(compilation.skippedSources).toEqual([
            {
                kind: 'connection',
                name: 'Trino (tpch)',
                message:
                    'Connection "Trino (tpch)" failed to compile, so its previous explores are kept: credentials unavailable',
            },
        ]);
        await compilation.persistArtifacts();
        expect(h.projectModel.upsertMergedManifest).toHaveBeenCalledOnce();
        expect(h.saveCompileArtifacts).not.toHaveBeenCalled();
    });

    it('releases each source before fetching the next source at concurrency one', async () => {
        const h = harness({ providerGroup: 'extra' });
        h.input.concurrency = 1;
        const events: string[] = [];
        h.input.primary.releaseDisk = async () => {
            events.push('release primary');
        };
        h.input.releaseSourceDisk = async (dbtSource) => {
            events.push(`release ${dbtSource.name}`);
        };
        h.fetchSourceManifest.mockImplementation(async (dbtSource) => {
            events.push(`fetch ${dbtSource.name}`);
            return {
                manifest: manifest(
                    dbtSource.name,
                    dbtSource.name,
                    SupportedDbtAdapter.POSTGRES,
                ),
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            };
        });
        await h.compiler.compile(h.input);
        expect(events).toEqual([
            'release primary',
            'fetch analytics',
            'release analytics',
            'fetch shared',
            'release shared',
        ]);
    });

    it('rejects colliding manifests instead of carrying the extra connection', async () => {
        const h = harness({ providerGroup: 'extra' });
        const releaseAllSourceDisk = vi.fn(async () => {});
        h.input.releaseAllSourceDisk = releaseAllSourceDisk;
        h.fetchSourceManifest.mockResolvedValue({
            manifest: manifest(
                'duplicate',
                'orders',
                SupportedDbtAdapter.TRINO,
            ),
            timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
        });
        await expect(h.compiler.compile(h.input)).rejects.toThrow(
            'same dbt project name',
        );
        expect(releaseAllSourceDisk).toHaveBeenCalledOnce();
        expect(h.saveCompileArtifacts).not.toHaveBeenCalled();
    });
});

describe('joins after independent source compilation', () => {
    afterEach(() => vi.restoreAllMocks());

    it.each(['meta', 'config'] as const)(
        'keeps same-source joins in base, inherited and explicit explores from %s',
        async (location) => {
            const h = harness();
            const orders = model('analytics', 'orders');
            const calendar = model('analytics', 'calendar');
            const joins = [
                {
                    join: 'calendar',
                    alias: 'order_calendar',
                    sql_on: '${orders.id} = ${order_calendar.id}',
                },
            ];
            const metadata = {
                joins,
                explores: {
                    inherited_orders: {},
                    explicit_orders: { joins },
                    unjoined_orders: { joins: [] },
                },
            };
            if (location === 'meta') orders.meta = metadata;
            else
                orders.config = {
                    materialized: 'table',
                    snowflake_warehouse: '',
                    meta: metadata,
                };
            h.fetchSourceManifest.mockImplementation(async (dbtSource) => ({
                manifest:
                    dbtSource.name === 'shared'
                        ? manifest(
                              'shared_dimensions',
                              'calendar',
                              SupportedDbtAdapter.POSTGRES,
                          )
                        : {
                              ...manifest(
                                  'analytics',
                                  'orders',
                                  SupportedDbtAdapter.TRINO,
                              ),
                              nodes: {
                                  [orders.unique_id]: orders,
                                  [calendar.unique_id]: calendar,
                              },
                          },
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            }));
            const compilation = await h.compiler.compile(h.input);
            const explores = await collect(compilation.exploreStream);
            expect(explores.filter(isExploreError)).toEqual([]);
            const orderExplores = explores.filter(
                (explore) =>
                    explore.dbtModelIdentity?.uniqueId === orders.unique_id,
            ) as Explore[];
            expect(orderExplores).toHaveLength(4);
            for (const explore of orderExplores) {
                expect(compilation.bindingOf(explore.name)).toBe('extra');
                expect(explore.warnings ?? []).toEqual([]);
                if (explore.name === 'unjoined_orders') {
                    expect(explore.joinedTables).toEqual([]);
                    expect(explore.tables.order_calendar).toBeUndefined();
                } else {
                    expect(explore.joinedTables).toHaveLength(1);
                    expect(explore.tables.order_calendar).toMatchObject({
                        dbtSourceUuid: 'analytics-uuid',
                        dbtPackageName: 'analytics',
                        dbtModelUniqueId: calendar.unique_id,
                    });
                }
            }
            expect(h.fetchSourceManifest).toHaveBeenCalledTimes(2);
            expect(compilation.carry).toEqual({
                kind: 'connections',
                warehouseConnectionUuids: [],
            });
        },
    );

    it.each([true, false])(
        'skips a bare join to another connection with mixed connections enabled=%s',
        async (mixed) => {
            const h = harness({ mixed });
            const orders = model('analytics', 'orders');
            const joins = [
                { join: 'calendar', sql_on: '${orders.id} = ${calendar.id}' },
            ];
            orders.meta = {
                joins,
                explores: { inherited_orders: {}, explicit_orders: { joins } },
            };
            h.fetchSourceManifest.mockImplementation(async (dbtSource) => ({
                manifest:
                    dbtSource.name === 'shared'
                        ? manifest(
                              'shared_dimensions',
                              'calendar',
                              SupportedDbtAdapter.POSTGRES,
                          )
                        : {
                              ...manifest(
                                  'analytics',
                                  'orders',
                                  SupportedDbtAdapter.TRINO,
                              ),
                              nodes: { [orders.unique_id]: orders },
                          },
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            }));
            const compilation = await h.compiler.compile(h.input);
            const explores = await collect(compilation.exploreStream);
            expect(explores.filter(isExploreError)).toEqual([]);
            const orderExplores = explores.filter(
                (explore) =>
                    explore.dbtModelIdentity?.uniqueId === orders.unique_id,
            ) as Explore[];
            expect(orderExplores).toHaveLength(3);
            for (const explore of orderExplores) {
                expect(explore.joinedTables).toEqual([]);
                expect(explore.tables.calendar).toBeUndefined();
                expect(explore.warnings).toEqual([
                    expect.objectContaining({
                        type: InlineErrorType.MISSING_TABLE,
                        message: expect.stringContaining(
                            mixed
                                ? 'Joins across connections are not supported'
                                : 'model is not available',
                        ),
                    }),
                ]);
            }
            expect(
                explores.some(
                    (explore) =>
                        explore.dbtModelIdentity?.uniqueId ===
                        calendarIdentity.uniqueId,
                ),
            ).toBe(true);
            expect(h.fetchSourceManifest).toHaveBeenCalledTimes(2);
        },
    );

    it.each(['disabled', 'uncompiled', 'selector-excluded', 'absent'] as const)(
        'resolves bare and qualified additional-explore joins with an own-source target that is %s',
        async (state) => {
            const h = harness();
            h.plans.splice(1);
            const orders = model('primary_project', 'primary_orders');
            const calendar = model('primary_project', 'calendar');
            const joins = [
                {
                    join: 'calendar',
                    sql_on: '${primary_orders.id} = ${calendar.id}',
                },
            ];
            orders.meta = {
                joins,
                explores: {
                    inherited_orders: {},
                    explicit_orders: { joins },
                    qualified_orders: {
                        joins: [
                            {
                                ...joins[0],
                                join: 'shared__calendar',
                                alias: 'calendar',
                            },
                        ],
                    },
                },
            };
            const primaryManifest = {
                ...manifest(
                    'primary_project',
                    'primary_orders',
                    SupportedDbtAdapter.POSTGRES,
                ),
                nodes: {
                    [orders.unique_id]: orders,
                    ...(state === 'disabled' || state === 'absent'
                        ? {}
                        : {
                              [calendar.unique_id]: {
                                  ...calendar,
                                  compiled: state !== 'uncompiled',
                              },
                          }),
                },
                disabled:
                    state === 'disabled'
                        ? {
                              [calendar.unique_id]: [
                                  {
                                      ...calendar,
                                      config: {
                                          ...calendar.config,
                                          enabled: false,
                                      },
                                  },
                              ],
                          }
                        : {},
            };
            h.input.primary.fetchManifest = async () => ({
                manifest: primaryManifest,
                ...(state === 'selector-excluded'
                    ? { selectedModelIds: [orders.unique_id] }
                    : {}),
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            });
            const compilation = await h.compiler.compile(h.input);
            const explores = await collect(compilation.exploreStream);
            expect(explores.filter(isExploreError)).toEqual([]);
            const orderExplores = explores.filter(
                (explore) =>
                    explore.dbtModelIdentity?.uniqueId === orders.unique_id,
            ) as Explore[];
            expect(orderExplores).toHaveLength(4);
            for (const explore of orderExplores) {
                if (explore.name === 'qualified_orders' || state === 'absent') {
                    expect(explore.joinedTables).toHaveLength(1);
                    expect(explore.tables.calendar).toMatchObject({
                        dbtSourceUuid: 'shared-uuid',
                        dbtModelUniqueId: calendarIdentity.uniqueId,
                    });
                    expect(explore.warnings ?? []).toEqual([]);
                } else {
                    expect(explore.joinedTables).toEqual([]);
                    expect(explore.tables.calendar).toBeUndefined();
                    expect(explore.warnings).toEqual([
                        expect.objectContaining({
                            type: InlineErrorType.MISSING_TABLE,
                            message: expect.stringContaining(
                                'own-source model is disabled or excluded',
                            ),
                        }),
                    ]);
                }
            }
        },
    );

    it.each([1, 2])(
        'resolves a qualified additional-explore join to declared latest version %s',
        async (latestVersion) => {
            const h = harness();
            h.plans.splice(1);
            const orders = model('primary_project', 'primary_orders');
            orders.meta = {
                explores: {
                    versioned_orders: {
                        joins: [
                            {
                                join: 'shared__calendar',
                                alias: 'calendar',
                                sql_on: '${primary_orders.id} = ${calendar.id}',
                            },
                        ],
                    },
                },
            };
            h.input.primary.fetchManifest = async () => ({
                manifest: {
                    ...manifest(
                        'primary_project',
                        'primary_orders',
                        SupportedDbtAdapter.POSTGRES,
                    ),
                    nodes: { [orders.unique_id]: orders },
                },
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            });
            const calendars = [2, 1].map((version) => ({
                ...model('shared_dimensions', 'calendar'),
                unique_id: `model.shared_dimensions.calendar.v${version}`,
                version,
                latest_version: latestVersion,
                relation_name: `"warehouse"."public"."calendar_v${version}"`,
            }));
            h.fetchSourceManifest.mockResolvedValue({
                manifest: {
                    ...manifest(
                        'shared_dimensions',
                        'calendar',
                        SupportedDbtAdapter.POSTGRES,
                    ),
                    nodes: Object.fromEntries(
                        calendars.map((calendar) => [
                            calendar.unique_id,
                            calendar,
                        ]),
                    ),
                },
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            });
            const compilation = await h.compiler.compile(h.input);
            const explores = await collect(compilation.exploreStream);
            expect(explores.filter(isExploreError)).toEqual([]);
            const explore = explores.find(
                (item) => item.name === 'versioned_orders',
            ) as Explore;
            expect(explore.joinedTables).toHaveLength(1);
            expect(explore.warnings ?? []).toEqual([]);
            expect(explore.tables.calendar).toMatchObject({
                dbtSourceUuid: 'shared-uuid',
                dbtModelUniqueId: `model.shared_dimensions.calendar.v${latestVersion}`,
                sqlTable: `"warehouse"."public"."calendar_v${latestVersion}"`,
            });
        },
    );
});

describe('external model stubs after independent source compilation', () => {
    afterEach(() => vi.restoreAllMocks());

    it.each([
        ['analytics', 'shared'],
        ['shared', 'analytics'],
    ])(
        'keeps the real source model when %s compiles before %s',
        async (first, second) => {
            const h = harness();
            h.plans.splice(1);
            h.plans[0].sources = [source(first, 1), source(second, 2)];
            const calendar = model('shared_dimensions', 'calendar');
            const stub = {
                ...calendar,
                path: '',
                original_file_path: '',
                relation_name: 'stale_calendar',
            };
            const orders = model('analytics', 'orders');
            orders.meta = {
                joins: [
                    {
                        join: 'calendar',
                        sql_on: '${orders.id} = ${calendar.id}',
                    },
                ],
            };
            h.fetchSourceManifest.mockImplementation(async (dbtSource) => ({
                manifest:
                    dbtSource.name === 'shared'
                        ? manifest(
                              'shared_dimensions',
                              'calendar',
                              SupportedDbtAdapter.POSTGRES,
                          )
                        : {
                              ...manifest(
                                  'analytics',
                                  'orders',
                                  SupportedDbtAdapter.POSTGRES,
                              ),
                              nodes: {
                                  [orders.unique_id]: orders,
                                  [stub.unique_id]: stub,
                              },
                          },
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            }));
            const compilation = await h.compiler.compile(h.input);
            const explores = await collect(compilation.exploreStream);
            expect(explores.filter(isExploreError)).toEqual([]);
            const calendars = explores.filter(
                (explore) =>
                    explore.dbtModelIdentity?.uniqueId === calendar.unique_id,
            );
            expect(calendars).toHaveLength(1);
            expect(calendars[0].dbtModelIdentity?.sourceUuid).toBe(
                'shared-uuid',
            );
            const ordersExplore = explores.find(
                (explore) =>
                    explore.dbtModelIdentity?.uniqueId === orders.unique_id,
            ) as Explore;
            expect(ordersExplore.joinedTables).toHaveLength(1);
            expect(ordersExplore.tables.calendar).toMatchObject({
                dbtSourceUuid: 'shared-uuid',
                sqlTable: calendar.relation_name,
            });
            expect(compilation.warnings).toEqual([]);
        },
    );

    it('does not let selected external stubs select an excluded real model or create orphan explores', async () => {
        const h = harness();
        h.plans.splice(1);
        h.plans[0].sources.push(source('analytics', 2));
        const calendar = model('shared_dimensions', 'calendar');
        const stub = { ...calendar, path: '', original_file_path: '' };
        const orphan = {
            ...model('missing_source', 'orphan'),
            path: '',
            original_file_path: '',
        };
        const orders = model('analytics', 'orders');
        orders.meta = {
            joins: [
                { join: 'calendar', sql_on: '${orders.id} = ${calendar.id}' },
                { join: 'orphan', sql_on: '${orders.id} = ${orphan.id}' },
            ],
        };
        h.fetchSourceManifest.mockImplementation(async (dbtSource) => ({
            manifest:
                dbtSource.name === 'shared'
                    ? manifest(
                          'shared_dimensions',
                          'calendar',
                          SupportedDbtAdapter.POSTGRES,
                      )
                    : {
                          ...manifest(
                              'analytics',
                              'orders',
                              SupportedDbtAdapter.POSTGRES,
                          ),
                          nodes: {
                              [orders.unique_id]: orders,
                              [stub.unique_id]: stub,
                              [orphan.unique_id]: orphan,
                          },
                      },
            selectedModelIds:
                dbtSource.name === 'shared'
                    ? []
                    : [orders.unique_id, stub.unique_id, orphan.unique_id],
            timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
        }));
        const compilation = await h.compiler.compile(h.input);
        const explores = await collect(compilation.exploreStream);
        expect(explores.filter(isExploreError)).toEqual([]);
        expect(
            explores
                .map((explore) => explore.dbtModelIdentity?.uniqueId)
                .sort(),
        ).toEqual([orders.unique_id, primaryOrdersIdentity.uniqueId].sort());
        const ordersExplore = explores.find(
            (explore) =>
                explore.dbtModelIdentity?.uniqueId === orders.unique_id,
        ) as Explore;
        expect(ordersExplore.joinedTables).toEqual([]);
        expect(ordersExplore.tables.calendar).toBeUndefined();
        expect(ordersExplore.tables.orphan).toBeUndefined();
        expect(ordersExplore.warnings).toHaveLength(2);
        expect(ordersExplore.warnings).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    type: InlineErrorType.MISSING_TABLE,
                    message: expect.stringContaining('calendar'),
                }),
                expect.objectContaining({
                    type: InlineErrorType.MISSING_TABLE,
                    message: expect.stringContaining('orphan'),
                }),
            ]),
        );
    });
});

describe('generation-local source availability', () => {
    afterEach(() => vi.restoreAllMocks());

    it.each([
        { group: 'original', elsewhere: false, firstRun: false },
        { group: 'extra', elsewhere: false, firstRun: false },
        { group: 'original', elsewhere: true, firstRun: false },
        { group: 'extra', elsewhere: true, firstRun: false },
        { group: 'original', elsewhere: false, firstRun: true },
        { group: 'extra', elsewhere: false, firstRun: true },
    ] as const)(
        'keeps foreign fallback bounded to $group (elsewhere $elsewhere, first run $firstRun)',
        async ({ group, elsewhere, firstRun }) => {
            const h = harness({
                providerGroup: group,
                extraCredentials: postgres,
            });
            const offline = source('offline', 3);
            const consumerGroupIndex = group === 'original' ? 0 : 1;
            const failureGroupIndex = elsewhere
                ? 1 - consumerGroupIndex
                : consumerGroupIndex;
            h.plans[failureGroupIndex].sources.push(offline);
            h.projectModel.countCachedExploresForDbtSource.mockResolvedValue(
                firstRun ? 0 : 2,
            );
            const consumerPackage =
                group === 'original' ? 'primary_project' : 'analytics_project';
            const consumerName =
                group === 'original' ? 'primary_orders' : 'orders';
            const consumer = model(consumerPackage, consumerName);
            const join = (target: string) => [
                {
                    join: target,
                    alias: 'target',
                    sql_on: `\${${consumerName}.id} = \${target.id}`,
                },
            ];
            consumer.meta = {
                explores: {
                    foreign_bare: { joins: join('calendar') },
                    own: { joins: join(consumerName) },
                    explicit_healthy: { joins: join('shared__calendar') },
                    explicit_failed: { joins: join('offline__orders') },
                },
            };
            const consumerManifest = {
                ...manifest(
                    consumerPackage,
                    consumerName,
                    SupportedDbtAdapter.POSTGRES,
                ),
                nodes: { [consumer.unique_id]: consumer },
            };
            const timings = { gitRefreshMs: null, depsMs: null, manifestMs: 0 };
            let failed = firstRun;
            h.input.primary.fetchManifest = async () => ({
                manifest:
                    group === 'original'
                        ? consumerManifest
                        : manifest(
                              'primary_project',
                              'primary_orders',
                              SupportedDbtAdapter.POSTGRES,
                          ),
                timings,
            });
            h.fetchSourceManifest.mockImplementation(async (s) => {
                if (s.name === 'offline' && failed)
                    throw new DbtError('Synthetic manifest failure');
                if (s.name === 'analytics')
                    return {
                        manifest:
                            group === 'extra'
                                ? consumerManifest
                                : manifest(
                                      'analytics_project',
                                      'orders',
                                      SupportedDbtAdapter.POSTGRES,
                                  ),
                        timings,
                    };
                if (s.name === 'shared')
                    return {
                        manifest: manifest(
                            'shared_dimensions',
                            'calendar',
                            SupportedDbtAdapter.POSTGRES,
                        ),
                        timings,
                    };
                return {
                    manifest: manifest(
                        'offline_project',
                        'orders',
                        SupportedDbtAdapter.POSTGRES,
                    ),
                    timings,
                };
            });
            await [firstRun, true, true, false].reduce(
                async (previous, failing) => {
                    await previous;
                    failed = failing;
                    const compilation = await h.compiler.compile(h.input);
                    const rows = await collect(compilation.exploreStream);
                    const find = (name: string) =>
                        rows.find((e) => e.name === name) as Explore;
                    const blocked = failing && !elsewhere;
                    expect(find('foreign_bare').joinedTables).toHaveLength(
                        blocked ? 0 : 1,
                    );
                    if (blocked)
                        expect(find('foreign_bare').warnings).toEqual([
                            expect.objectContaining({
                                type: InlineErrorType.MISSING_TABLE,
                                message: expect.stringContaining(
                                    'source inventory is unavailable: offline',
                                ),
                            }),
                        ]);
                    else
                        expect(
                            find('foreign_bare').tables.target,
                        ).toMatchObject({
                            dbtSourceUuid: 'shared-uuid',
                            dbtPackageName: 'shared_dimensions',
                            dbtModelUniqueId:
                                'model.shared_dimensions.calendar',
                        });
                    expect(find('own').joinedTables).toHaveLength(1);
                    expect(find('own').tables.target.dbtPackageName).toBe(
                        consumerPackage,
                    );
                    expect(
                        find('explicit_healthy').tables.target,
                    ).toMatchObject({
                        dbtSourceUuid: 'shared-uuid',
                        dbtPackageName: 'shared_dimensions',
                        dbtModelUniqueId: 'model.shared_dimensions.calendar',
                    });
                    if (blocked) {
                        expect(find('explicit_failed').joinedTables).toEqual(
                            [],
                        );
                        expect(find('explicit_failed').warnings).toEqual([
                            expect.objectContaining({
                                message: expect.stringContaining(
                                    'source "offline" inventory is unavailable',
                                ),
                            }),
                        ]);
                        expect(compilation.carry).toMatchObject({
                            dbtSourceUuids: ['offline-uuid'],
                        });
                        expect(
                            compilation.naming?.models.some(
                                (m) => m.sourceUuid === 'offline-uuid',
                            ),
                        ).toBe(false);
                    }
                },
                Promise.resolve(),
            );
        },
    );

    it('keeps a pending generation unavailable after a later generation recovers', async () => {
        const h = harness();
        h.plans.splice(1);
        h.plans[0].sources.push(source('offline', 2));
        const orders = model('primary_project', 'primary_orders');
        orders.meta = {
            joins: [
                {
                    join: 'calendar',
                    sql_on: '${primary_orders.id} = ${calendar.id}',
                },
            ],
        };
        h.input.primary.fetchManifest = async () => ({
            manifest: {
                ...manifest(
                    'primary_project',
                    'primary_orders',
                    SupportedDbtAdapter.POSTGRES,
                ),
                nodes: { [orders.unique_id]: orders },
            },
            timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
        });
        const fetch = h.fetchSourceManifest.getMockImplementation()!;
        let failing = true;
        h.fetchSourceManifest.mockImplementation(async (...args) => {
            if (args[0].name !== 'offline') return fetch(...args);
            if (failing) throw new DbtError('Synthetic failure');
            return {
                manifest: manifest(
                    'offline',
                    'orders',
                    SupportedDbtAdapter.POSTGRES,
                ),
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            };
        });
        const pending = await h.compiler.compile(h.input);
        failing = false;
        const recovered = await h.compiler.compile(h.input);
        const recoveredRows = await collect(recovered.exploreStream);
        const pendingRows = await collect(pending.exploreStream);
        expect(
            (
                recoveredRows.find(
                    (e) => e.dbtModelIdentity?.uniqueId === orders.unique_id,
                ) as Explore
            ).joinedTables,
        ).toHaveLength(1);
        expect(
            (
                pendingRows.find(
                    (e) => e.dbtModelIdentity?.uniqueId === orders.unique_id,
                ) as Explore
            ).joinedTables,
        ).toEqual([]);
    });
    it('retains unavailable model identity after validation fails without marking a whole source failed', async () => {
        const h = harness();
        h.plans.splice(1);
        h.plans[0].sources.push(source('invalid', 2));
        const orders = model('primary_project', 'primary_orders');
        orders.meta = {
            joins: [
                {
                    join: 'calendar',
                    alias: 'target',
                    sql_on: '${primary_orders.id} = ${target.id}',
                },
            ],
        };
        h.input.primary.fetchManifest = async () => ({
            manifest: {
                ...manifest(
                    'primary_project',
                    'primary_orders',
                    SupportedDbtAdapter.POSTGRES,
                ),
                nodes: { [orders.unique_id]: orders },
            },
            timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
        });
        const fetch = h.fetchSourceManifest.getMockImplementation()!;
        h.fetchSourceManifest.mockImplementation(async (...args) => {
            if (args[0].name !== 'invalid') return fetch(...args);
            const invalid = manifest(
                'invalid_project',
                'calendar',
                SupportedDbtAdapter.POSTGRES,
            );
            (
                invalid.nodes[
                    'model.invalid_project.calendar'
                ] as DbtRawModelNode
            ).columns = {};
            return {
                manifest: invalid,
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            };
        });
        const compilation = await h.compiler.compile(h.input);
        const rows = await collect(compilation.exploreStream);
        const consumer = rows.find(
            (e) => e.dbtModelIdentity?.uniqueId === orders.unique_id,
        ) as Explore;
        expect(consumer.joinedTables).toEqual([]);
        expect(consumer.warnings).toEqual([
            expect.objectContaining({
                message: expect.stringContaining('ambiguous'),
            }),
        ]);
        expect(
            rows.find(
                (e) =>
                    e.dbtModelIdentity?.uniqueId ===
                    'model.invalid_project.calendar',
            ),
        ).toMatchObject({
            errors: [expect.anything()],
            dbtModelIdentity: {
                sourceUuid: 'invalid-uuid',
                packageName: 'invalid_project',
            },
        });
        expect(compilation.carry).not.toHaveProperty('dbtSourceUuids');
    });

    it('fails the compile when the primary source fails and sources do not compile individually', async () => {
        const h = harness();
        h.input.primary.fetchManifest = async () => {
            throw missing('primary_project');
        };

        await expect(h.compiler.compile(h.input)).rejects.toThrow(
            'primary_project',
        );
    });

    it('keeps the primary source like any other source when it fails and sources compile individually', async () => {
        const h = harness();
        h.input.primary.fetchManifest = async () => {
            throw missing('primary_project');
        };
        const { input, primaryFetch } = compileInputWithPrimarySource(h);

        const compilation = await h.compiler.compile(input);

        expect(primaryFetch).not.toHaveBeenCalled();
        expectExploreIdentities(await collect(compilation.exploreStream), [
            calendarIdentity,
        ]);
        expect(compilation.carry).toEqual({
            kind: 'connections',
            warehouseConnectionUuids: [],
            dbtSourceUuids: ['primary-uuid', 'analytics-uuid'],
        });
        expect(compilation.naming?.refreshedSourceUuids).toEqual([
            'shared-uuid',
        ]);
        expect(compilation.warnings).toEqual([
            "Source \"primary\" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.\ndepends on a node named 'calendar' in package or project 'primary_project' which was not found",
            "Source \"analytics\" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.\ndepends on a node named 'calendar' in package or project 'shared_dimensions' which was not found",
        ]);
        await compilation.persistArtifacts();
        expect(h.projectModel.upsertMergedManifest).toHaveBeenCalledOnce();
    });

    it('fails the compile when no source compiles', async () => {
        const h = harness();
        h.input.primary.fetchManifest = async () => {
            throw missing('primary_project');
        };
        h.fetchSourceManifest.mockRejectedValue(missing());
        const { input } = compileInputWithPrimarySource(h);

        await expect(h.compiler.compile(input)).rejects.toThrow(
            'primary_project',
        );
        await expect(h.compiler.compile(input)).rejects.toThrow(
            /^Every source failed to compile\.\nSource "primary" failed: [^\n]*\ndepends on a node named 'calendar' in package or project 'primary_project' which was not found\nSource "shared" failed: /,
        );
        expect(h.projectModel.deleteMergedManifest).not.toHaveBeenCalled();
    });

    it('names a failed connection with the failed sources when nothing compiles', async () => {
        const h = harness();
        h.input.primary.fetchManifest = async () => {
            throw missing('primary_project');
        };
        h.fetchSourceManifest.mockRejectedValue(missing());
        h.input.loadExtraCredentials = vi
            .fn()
            .mockRejectedValue(new Error('credentials unavailable'));
        const { input } = compileInputWithPrimarySource(h);

        await expect(h.compiler.compile(input)).rejects.toThrow(
            /^Every source failed to compile\.\nSource "primary" failed: [^\n]*\n[^\n]*\nSource "shared" failed: [^\n]*\n[^\n]*\nConnection "Trino \(tpch\)" failed to compile, so its previous explores are kept: credentials unavailable$/,
        );
    });

    it('compiles two Lightdash YAML sources that read the same repository and folder', async () => {
        const h = harness();
        const yamlManifest = (): DbtManifest => {
            const node = {
                ...model('lightdash_yaml_org_repo_models', 'calendar'),
                lightdash_yaml_model: true,
            };
            return {
                ...manifest(
                    'lightdash_yaml_org_repo_models',
                    'calendar',
                    SupportedDbtAdapter.POSTGRES,
                ),
                nodes: { [node.unique_id]: node },
            };
        };
        h.input.primary.fetchManifest = async () => ({
            manifest: yamlManifest(),
            timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
        });
        h.fetchSourceManifest.mockImplementation(async (dbtSource) => {
            if (dbtSource.name === 'analytics') throw missing();
            return {
                manifest: yamlManifest(),
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            };
        });
        const { input } = compileInputWithPrimarySource(h);

        const compilation = await h.compiler.compile(input);
        const explores = await collect(compilation.exploreStream);

        expect(
            explores.map((explore) => explore.dbtModelIdentity?.uniqueId),
        ).toEqual([
            'model.lightdash_yaml_org_repo_models.calendar',
            'model.lightdash_yaml_org_repo_models_shareduuid.calendar',
        ]);
    });

    it('compiles the sources of a project with no dbt connection of its own and carries its own explores', async () => {
        const h = harness();
        h.fetchSourceManifest.mockImplementation(
            async (dbtSource, credentials) => ({
                manifest: manifest(
                    dbtSource.name === 'shared'
                        ? 'shared_dimensions'
                        : 'analytics',
                    dbtSource.name === 'shared' ? 'calendar' : 'orders',
                    credentials.type === WarehouseTypes.TRINO
                        ? SupportedDbtAdapter.TRINO
                        : SupportedDbtAdapter.POSTGRES,
                ),
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            }),
        );
        const primaryFetch = vi.fn(async () => {
            throw new Error('A project with no dbt connection has no manifest');
        });
        const dbtSources = h.plans.flatMap((plan) => plan.sources);

        const compilation = await h.compiler.compile({
            ...h.input,
            compileSourcesIndividually: true,
            dbtSources,
            primary: { ...h.input.primary, fetchManifest: primaryFetch },
        });
        const explores = await collect(compilation.exploreStream);

        expect(primaryFetch).not.toHaveBeenCalled();
        expect(
            explores.map((explore) => explore.dbtModelIdentity?.sourceUuid),
        ).toEqual(['shared-uuid', 'analytics-uuid']);
        expect(compilation.carry).toEqual({
            kind: 'connections',
            warehouseConnectionUuids: [],
            dbtSourceUuids: ['primary-uuid'],
        });
        expect(compilation.naming?.refreshedSourceUuids).toEqual([
            'shared-uuid',
            'analytics-uuid',
        ]);
        expect(compilation.warnings).toEqual([]);
    });

    it.each([
        [2, 'this refresh could not read the models of source "primary"'],
        [0, 'source "primary" was removed from the project'],
    ])(
        'keeps a bare join on the project source with %s previously saved explores',
        async (savedCount, reason) => {
            const h = harness({ providerGroup: 'extra' });
            h.projectModel.countCachedExploresForDbtSource.mockResolvedValue(
                savedCount,
            );
            const orders = model('analytics', 'orders');
            orders.meta.joins = [
                {
                    join: 'calendar',
                    sql_on: '${orders.id} = ${calendar.id}',
                },
            ];
            h.fetchSourceManifest.mockImplementation(async (dbtSource) => ({
                manifest:
                    dbtSource.name === 'analytics'
                        ? {
                              ...manifest(
                                  'analytics',
                                  'orders',
                                  SupportedDbtAdapter.TRINO,
                              ),
                              nodes: { [orders.unique_id]: orders },
                          }
                        : manifest(
                              'shared_dimensions',
                              'calendar',
                              SupportedDbtAdapter.TRINO,
                          ),
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            }));
            h.projectModel.getPlainExploreNameOwners.mockImplementationOnce(
                async (_projectUuid, primarySourceUuid, sources) =>
                    planPlainExploreNameOwners({
                        primarySourceUuid,
                        sources,
                        allocations: [
                            {
                                name: 'calendar',
                                model_name: 'calendar',
                                source_key: 'primary',
                                is_reserved: false,
                            },
                        ],
                        cachedExplores: [],
                    }),
            );

            const compilation = await h.compiler.compile({
                ...h.input,
                compileSourcesIndividually: true,
                dbtSources: h.plans.flatMap((plan) => plan.sources),
            });
            const explores = await collect(compilation.exploreStream);

            expect(
                explores.find(
                    (explore) =>
                        explore.dbtModelIdentity?.uniqueId ===
                        'model.analytics.orders',
                ),
            ).toMatchObject({
                joinedTables: [],
                warnings: [
                    expect.objectContaining({
                        message: `Join "calendar" to table "calendar" was skipped because ${reason}.`,
                    }),
                ],
            });
        },
    );

    describe('a source that the Lightdash CLI deploys', () => {
        const cliSource = (): CompilableDbtSource => ({
            ...source('marketing_cli', 3),
            dbtConnection: { type: DbtProjectType.NONE },
        });
        const primaryFetch = () =>
            vi.fn(async () => {
                throw new Error(
                    'A project with no dbt connection has no manifest',
                );
            });

        it('compiles the pulled sources and keeps the explores of the CLI source', async () => {
            const h = harness();
            h.fetchSourceManifest.mockImplementation(
                async (dbtSource, credentials) => {
                    const adapter =
                        credentials.type === WarehouseTypes.TRINO
                            ? SupportedDbtAdapter.TRINO
                            : SupportedDbtAdapter.POSTGRES;
                    if (dbtSource.name !== 'shared')
                        return {
                            manifest: manifest('analytics', 'orders', adapter),
                            timings: {
                                gitRefreshMs: null,
                                depsMs: null,
                                manifestMs: 0,
                            },
                        };
                    const joining = manifest(
                        'shared_dimensions',
                        'calendar',
                        adapter,
                    );
                    (
                        joining.nodes[
                            'model.shared_dimensions.calendar'
                        ] as DbtRawModelNode
                    ).meta = {
                        joins: [
                            {
                                join: 'marketing_cli__campaigns',
                                alias: 'campaigns',
                                sql_on: '${calendar.id} = ${campaigns.id}',
                            },
                        ],
                    };
                    return {
                        manifest: joining,
                        timings: {
                            gitRefreshMs: null,
                            depsMs: null,
                            manifestMs: 0,
                        },
                    };
                },
            );
            const pulledSources = h.plans.flatMap((plan) => plan.sources);
            const onSourceWarning = vi.fn(async () => undefined);

            const compilation = await h.compiler.compile({
                ...h.input,
                onSourceWarning,
                compileSourcesIndividually: true,
                dbtSources: [...pulledSources, cliSource()],
                primary: { ...h.input.primary, fetchManifest: primaryFetch() },
            });
            const explores = await collect(compilation.exploreStream);

            expect(h.compiler.planGroups).toHaveBeenCalledWith(
                'project',
                pulledSources,
            );
            expect(
                h.fetchSourceManifest.mock.calls.map(
                    ([dbtSource]) => dbtSource.name,
                ),
            ).not.toContain('marketing_cli');
            expect(compilation.carry).toEqual({
                kind: 'connections',
                warehouseConnectionUuids: [],
                dbtSourceUuids: ['primary-uuid', 'marketing_cli-uuid'],
            });
            expect(compilation.naming?.refreshedSourceUuids).toEqual([
                'shared-uuid',
                'analytics-uuid',
            ]);
            expect(compilation.warnings).toEqual([]);
            expect(compilation.naming).not.toHaveProperty('failedSources');
            expect(onSourceWarning).not.toHaveBeenCalled();
            const calendar = explores.find(
                (explore) =>
                    explore.dbtModelIdentity?.uniqueId ===
                    'model.shared_dimensions.calendar',
            ) as Explore;
            expect(calendar.joinedTables).toEqual([]);
            expect(calendar.warnings?.map(({ message }) => message)).toEqual([
                'Join "campaigns" to table "marketing_cli__campaigns" was skipped because source "marketing_cli" inventory is unavailable.',
            ]);
        });

        it('stamps a deploy to the CLI source with that source and keeps every other source', async () => {
            const marketing = cliSource();
            const sales = {
                ...source('sales_cli', 4),
                dbtConnection: { type: DbtProjectType.NONE },
            };
            const compiler = new MultiConnectionCompiler({
                projectModel: {
                    getDbtSourceIdentity: vi.fn(async () => ({
                        dbtSourceUuid: 'primary-uuid',
                        dbtSourceName: 'primary',
                    })),
                    getPrimaryDbtSourceBinding: vi.fn(),
                },
                projectDbtSourcesModel: {
                    getSourcesWithBindings: vi.fn(async () => [
                        source('shared', 1),
                        marketing,
                        sales,
                    ]),
                },
                warehouseClientFactory: {},
                warehouseConnectionCompileModel: {},
            } as unknown as ConstructorParameters<
                typeof MultiConnectionCompiler
            >[0]);
            const deployed: Explore = {
                ...validExplore,
                name: 'campaigns',
                baseTable: 'campaigns',
                tables: {
                    campaigns: { ...validExplore.tables.a, name: 'campaigns' },
                },
            };

            const prepared = await compiler.prepareSourceDeploy({
                projectUuid: 'project',
                projectDbtSourceUuid: marketing.projectDbtSourceUuid,
                explores: [deployed],
            });
            const [explore] = (await collect(
                prepared.exploreStream,
            )) as Explore[];

            expect(prepared.carry).toEqual({
                kind: 'otherDbtSources',
                dbtSourceUuid: 'marketing_cli-uuid',
                warehouseConnectionUuid: null,
            });
            expect(explore.tables[explore.baseTable]).toMatchObject({
                dbtSourceUuid: 'marketing_cli-uuid',
                dbtSourceName: 'marketing_cli',
            });
        });

        it('lists a source that the CLI deploys as not read', async () => {
            const h = harness({ extraCredentials: postgres });
            h.fetchSourceManifest.mockImplementation(async (dbtSource) => ({
                manifest: manifest(
                    dbtSource.name === 'shared'
                        ? 'shared_dimensions'
                        : 'analytics_project',
                    dbtSource.name === 'shared' ? 'calendar' : 'orders',
                    SupportedDbtAdapter.POSTGRES,
                ),
                timings: { gitRefreshMs: null, depsMs: null, manifestMs: 0 },
            }));

            const compilation = await h.compiler.compile({
                ...h.input,
                compileSourcesIndividually: true,
                dbtSources: [
                    ...h.plans.flatMap((plan) => plan.sources),
                    cliSource(),
                ],
                primary: { ...h.input.primary, fetchManifest: primaryFetch() },
            });

            expect(compilation.compiledSources).toEqual({
                strategy: 'individual_sources',
                sources: [
                    {
                        sourceUuid: 'shared-uuid',
                        sourceName: 'shared',
                        status: 'compiled',
                    },
                    {
                        sourceUuid: 'analytics-uuid',
                        sourceName: 'analytics',
                        status: 'compiled',
                    },
                    {
                        sourceUuid: 'marketing_cli-uuid',
                        sourceName: 'marketing_cli',
                        status: 'not_read',
                    },
                ],
            });
        });

        it('names the source that a deploy fills', async () => {
            const marketing = cliSource();
            const compiler = new MultiConnectionCompiler({
                projectModel: {
                    getDbtSourceIdentity: vi.fn(async () => ({
                        dbtSourceUuid: 'primary-uuid',
                        dbtSourceName: 'primary',
                    })),
                    getPrimaryDbtSourceBinding: vi.fn(async () => null),
                },
                projectDbtSourcesModel: {
                    getSourcesWithBindings: vi.fn(async () => [marketing]),
                },
                warehouseClientFactory: {},
                warehouseConnectionCompileModel: {},
            } as unknown as ConstructorParameters<
                typeof MultiConnectionCompiler
            >[0]);

            const named = await compiler.prepareSourceDeploy({
                projectUuid: 'project',
                projectDbtSourceUuid: marketing.projectDbtSourceUuid,
                explores: [],
            });
            const primary = await compiler.prepareSourceDeploy({
                projectUuid: 'project',
                projectDbtSourceUuid: null,
                explores: [],
            });

            expect(named.deployedSource).toEqual({
                sourceUuid: 'marketing_cli-uuid',
                sourceName: 'marketing_cli',
            });
            expect(primary.deployedSource).toEqual({
                sourceUuid: 'primary-uuid',
                sourceName: 'primary',
            });
        });

        it('refuses the refresh before anything is saved when the CLI deploys every source', async () => {
            const h = harness();
            const fetchPrimary = primaryFetch();

            await expect(
                h.compiler.compile({
                    ...h.input,
                    compileSourcesIndividually: true,
                    dbtSources: [cliSource()],
                    primary: {
                        ...h.input.primary,
                        fetchManifest: fetchPrimary,
                    },
                }),
            ).rejects.toThrow(
                'The Lightdash CLI deploys every source of this project, so there is nothing to refresh. Run "lightdash deploy --source <source name>" to update its explores.',
            );
            expect(h.compiler.planGroups).not.toHaveBeenCalled();
            expect(fetchPrimary).not.toHaveBeenCalled();
            expect(h.fetchSourceManifest).not.toHaveBeenCalled();
            expect(h.saveMultiConnectionExplores).not.toHaveBeenCalled();
            expect(h.projectModel.deleteMergedManifest).not.toHaveBeenCalled();
        });
    });

    it.each(['unassigned', 'failed', 'CLI'])(
        'publishes the extra manifest when the original connection is %s',
        async (originalConnection) => {
            const h = harness({ extraCredentials: postgres });
            h.plans[0].sources =
                originalConnection === 'failed'
                    ? [source('unavailable', 1)]
                    : [];
            h.plans[1].sources = [];
            const { input } = compileInputWithPrimarySource(
                h,
                primaryDbtSource('extra'),
            );

            if (originalConnection === 'CLI') {
                input.dbtSources.push({
                    ...source('deployed', 1),
                    dbtConnection: { type: DbtProjectType.NONE },
                });
            }
            const compilation = await h.compiler.compile(input);
            const explores = await collect(compilation.exploreStream);
            await compilation.persistArtifacts();

            expectExploreIdentities(explores, [primaryOrdersIdentity]);
            expect(h.saveCompileArtifacts).toHaveBeenCalledWith(
                'project',
                'extra',
                expect.objectContaining({ manifest: expect.any(Buffer) }),
            );
            expect(h.projectModel.upsertMergedManifest).not.toHaveBeenCalled();
            expect(h.projectModel.deleteMergedManifest).toHaveBeenCalledTimes(
                originalConnection === 'unassigned' ? 1 : 0,
            );
        },
    );

    it('compiles a rebound primary source in the group of its connection', async () => {
        const h = harness({ extraCredentials: postgres });
        h.plans[1].sources = [];
        const { input, primaryFetch } = compileInputWithPrimarySource(
            h,
            primaryDbtSource('extra'),
        );

        const compilation = await h.compiler.compile(input);
        const explores = await collect(compilation.exploreStream);

        expect(primaryFetch).not.toHaveBeenCalled();
        expect(
            Object.fromEntries(
                explores.map((explore) => [
                    explore.dbtModelIdentity?.uniqueId,
                    compilation.bindingOf(explore.name),
                ]),
            ),
        ).toEqual({
            'model.shared_dimensions.calendar': null,
            'model.primary_project.primary_orders': 'extra',
        });
        expect(compilation.naming?.refreshedSourceUuids).toEqual([
            'shared-uuid',
            'primary-uuid',
        ]);
        expect(compilation.carry).toEqual({
            kind: 'connections',
            warehouseConnectionUuids: [],
        });
    });

    it('publishes the same explores when each source compiles on its own', async () => {
        const run = async (compileSourcesIndividually: boolean) => {
            const h = harness();
            h.plans[1].sources.push(source('healthy', 3));
            h.fetchSourceManifest.mockImplementation(
                async (dbtSource, credentials) => {
                    if (dbtSource.name === 'analytics') throw missing();
                    return {
                        manifest: manifest(
                            dbtSource.name === 'shared'
                                ? 'shared_dimensions'
                                : 'healthy',
                            dbtSource.name === 'shared' ? 'calendar' : 'orders',
                            credentials.type === WarehouseTypes.TRINO
                                ? SupportedDbtAdapter.TRINO
                                : SupportedDbtAdapter.POSTGRES,
                        ),
                        timings: {
                            gitRefreshMs: null,
                            depsMs: null,
                            manifestMs: 0,
                        },
                    };
                },
            );
            const primarySourceInput = compileSourcesIndividually
                ? compileInputWithPrimarySource(h)
                : null;
            const compilation = await h.compiler.compile(
                primarySourceInput?.input ?? h.input,
            );
            const explores = await collect(compilation.exploreStream);
            expect(compilation.naming?.compileSourcesIndividually).toBe(
                compileSourcesIndividually,
            );
            if (primarySourceInput) {
                expect(primarySourceInput.primaryFetch).not.toHaveBeenCalled();
                expect(h.compiler.planGroups).toHaveBeenCalledWith(
                    'project',
                    primarySourceInput.dbtSources,
                );
                expect(h.fetchSourceManifest).toHaveBeenCalledWith(
                    expect.objectContaining({
                        projectDbtSourceUuid: 'primary-uuid',
                    }),
                    postgres,
                    expect.anything(),
                );
            }
            return {
                explores,
                bindings: explores.map((explore) =>
                    compilation.bindingOf(explore.name),
                ),
                carry: compilation.carry,
                warnings: compilation.warnings,
                naming: compilation.naming?.models,
            };
        };

        const merged = await run(false);
        const individual = await run(true);
        const withHealthySourceName = (explore: Explore | ExploreError) =>
            explore.dbtModelIdentity?.sourceUuid === 'healthy-uuid' &&
            !isExploreError(explore)
                ? {
                      ...explore,
                      dbtModelIdentity: {
                          ...explore.dbtModelIdentity,
                          sourceName: 'healthy',
                      },
                      tables: Object.fromEntries(
                          Object.entries(explore.tables).map(
                              ([name, table]) => [
                                  name,
                                  table.dbtSourceUuid === 'healthy-uuid'
                                      ? { ...table, dbtSourceName: 'healthy' }
                                      : table,
                              ],
                          ),
                      ),
                  }
                : explore;

        expect(individual.explores).toHaveLength(3);
        expect(individual).toEqual({
            ...merged,
            explores: merged.explores.map(withHealthySourceName),
            naming: merged.naming?.map((identity) =>
                identity.sourceUuid === 'healthy-uuid'
                    ? { ...identity, sourceName: 'healthy' }
                    : identity,
            ),
        });
    });
});

describe('join rules across connections when sources compile individually', () => {
    afterEach(() => vi.restoreAllMocks());

    const timings = { gitRefreshMs: null, depsMs: null, manifestMs: 0 };
    const manifestOf = (
        project: string,
        adapter: SupportedDbtAdapter,
        nodes: (DbtRawModelNode & DbtManifest['nodes'][string])[],
    ): DbtManifest => ({
        ...manifest(project, nodes[0].name, adapter),
        nodes: Object.fromEntries(nodes.map((node) => [node.unique_id, node])),
    });
    const ordersJoining = (base: string, qualified?: string) => {
        const orders = model('analytics', 'orders');
        const joinTo = (target: string) => [
            {
                join: target,
                alias: 'target',
                sql_on: '${orders.id} = ${target.id}',
            },
        ];
        orders.meta = {
            joins: joinTo(base),
            ...(qualified
                ? {
                      explores: {
                          qualified_orders: { joins: joinTo(qualified) },
                      },
                  }
                : {}),
        };
        return orders;
    };
    const adapterFor = (credentials: CreateWarehouseCredentials) =>
        credentials.type === WarehouseTypes.TRINO
            ? SupportedDbtAdapter.TRINO
            : SupportedDbtAdapter.POSTGRES;
    const setUp = ({
        orders,
        failing = [],
        owners = [],
    }: {
        orders: DbtRawModelNode & DbtManifest['nodes'][string];
        failing?: string[];
        owners?: [string, string][];
    }) => {
        const h = harness();
        h.plans[1].sources.push(source('other', 3));
        h.fetchSourceManifest.mockImplementation(
            async (dbtSource, credentials) => {
                if (failing.includes(dbtSource.name)) throw missing();
                const adapter = adapterFor(credentials);
                if (dbtSource.name === 'analytics')
                    return {
                        manifest: manifestOf('analytics', adapter, [orders]),
                        timings,
                    };
                if (dbtSource.name === 'other')
                    return {
                        manifest: manifestOf('other_pkg', adapter, [
                            model('other_pkg', 'calendar'),
                        ]),
                        timings,
                    };
                return {
                    manifest: manifest(
                        'shared_dimensions',
                        'calendar',
                        adapter,
                    ),
                    timings,
                };
            },
        );
        h.projectModel.getPlainExploreNameOwners.mockResolvedValue(
            new Map(
                owners.map(([name, sourceName]) => [
                    name,
                    { sourceUuid: `${sourceName}-uuid`, sourceName },
                ]),
            ),
        );
        return { h, ...compileInputWithPrimarySource(h) };
    };
    const compiledOrders = async (
        h: ReturnType<typeof harness>,
        input: Parameters<MultiConnectionCompiler['compile']>[0],
    ) => {
        const explores = await collect(
            (await h.compiler.compile(input)).exploreStream,
        );
        return explores.filter(
            (explore) =>
                explore.dbtModelIdentity?.uniqueId === 'model.analytics.orders',
        ) as Explore[];
    };

    it('never re-points a bare join at a model on its own connection when another source holds the plain name', async () => {
        const { h, input } = setUp({
            orders: ordersJoining('calendar'),
            owners: [['calendar', 'shared']],
        });

        const [orders] = await compiledOrders(h, input);

        expect(orders.joinedTables).toEqual([]);
        expect(orders.warnings).toEqual([
            {
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "target" was skipped: model "calendar" is on connection "Postgres (jaffle)", and this explore runs on connection "Trino (tpch)". Joins across connections are not supported.',
            },
        ]);
        expect(h.projectModel.getPlainExploreNameOwners).toHaveBeenCalledWith(
            'project',
            'primary-uuid',
            input.dbtSources,
        );
    });

    it('says a join with a source name is across connections', async () => {
        const { h, input } = setUp({
            orders: ordersJoining('primary__primary_orders'),
            owners: [['primary_orders', 'primary']],
        });

        const [orders] = await compiledOrders(h, input);

        expect(orders.joinedTables).toEqual([]);
        expect(orders.warnings).toEqual([
            {
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "target" was skipped: model "primary_orders" is on connection "Postgres (jaffle)", and this explore runs on connection "Trino (tpch)". Joins across connections are not supported.',
            },
        ]);
    });

    it('skips a join to a source that failed on another connection without taking another model', async () => {
        const { h, input } = setUp({
            orders: ordersJoining('calendar', 'shared__calendar'),
            failing: ['shared'],
            owners: [['calendar', 'shared']],
        });

        const orders = await compiledOrders(h, input);

        expect(orders).toHaveLength(2);
        orders.forEach((explore) => {
            expect(explore.joinedTables).toEqual([]);
            expect(explore.warnings).toEqual([
                expect.objectContaining({
                    type: InlineErrorType.MISSING_TABLE,
                    message:
                        'Join "target" to table "shared__calendar" was skipped because source "shared" inventory is unavailable.',
                }),
            ]);
        });
    });

    it('records the join skipped for a source that failed on another connection', async () => {
        const { h, input } = setUp({
            orders: ordersJoining('calendar', 'shared__calendar'),
            failing: ['shared'],
            owners: [['calendar', 'shared']],
        });

        const orders = await compiledOrders(h, input);

        expect(orders.map((explore) => explore.warnings)).toEqual([
            [
                expect.objectContaining({
                    skippedJoin: {
                        alias: 'target',
                        modelName: 'calendar',
                        sources: [
                            { sourceUuid: 'shared-uuid', sourceName: 'shared' },
                        ],
                    },
                }),
            ],
            [
                expect.objectContaining({
                    skippedJoin: {
                        alias: 'target',
                        modelName: 'calendar',
                        sources: [
                            { sourceUuid: 'shared-uuid', sourceName: 'shared' },
                        ],
                    },
                }),
            ],
        ]);
    });

    it('gives the models of a source alone on its connection its source name', async () => {
        const { h, input } = setUp({ orders: model('analytics', 'orders') });
        h.plans[1].sources = h.plans[1].sources.filter(
            (planned) => planned.name === 'analytics',
        );

        const [orders] = await compiledOrders(h, input);

        expect(orders.dbtModelIdentity?.sourceName).toBe('analytics');
        expect(orders.tables[orders.baseTable]).toMatchObject({
            dbtSourceUuid: 'analytics-uuid',
            dbtSourceName: 'analytics',
        });
    });
});

describe('names a source alone in its compile group', () => {
    afterEach(() => vi.restoreAllMocks());

    const timings = { gitRefreshMs: null, depsMs: null, manifestMs: 0 };
    const yamlManifest = (): DbtManifest => {
        const node = {
            ...model('lightdash_yaml_org_repo_models', 'orders'),
            lightdash_yaml_model: true,
        };
        return {
            ...manifest(
                'lightdash_yaml_org_repo_models',
                'orders',
                SupportedDbtAdapter.POSTGRES,
            ),
            nodes: { [node.unique_id]: node },
        };
    };
    const withAnalytics = (
        h: ReturnType<typeof harness>,
        analyticsManifest: () => DbtManifest,
    ) => {
        const fetchOther = h.fetchSourceManifest.getMockImplementation()!;
        h.fetchSourceManifest.mockImplementation(
            async (dbtSource, credentials, connection) =>
                dbtSource.name === 'analytics'
                    ? { manifest: analyticsManifest(), timings }
                    : fetchOther(dbtSource, credentials, connection),
        );
    };
    const namingOf = async (
        h: ReturnType<typeof harness>,
        input: Parameters<MultiConnectionCompiler['compile']>[0],
        uniqueId: string,
    ) => {
        const compilation = await h.compiler.compile(input);
        await collect(compilation.exploreStream);
        return compilation.naming?.models.find(
            (identity) => identity.uniqueId === uniqueId,
        );
    };

    it('names the models of a dbt source alone on another connection by its source name', async () => {
        const h = harness();
        withAnalytics(h, () =>
            manifest('analytics_pkg', 'orders', SupportedDbtAdapter.TRINO),
        );
        const { input } = compileInputWithPrimarySource(h);

        expect(
            await namingOf(h, input, 'model.analytics_pkg.orders'),
        ).toMatchObject({
            sourceUuid: 'analytics-uuid',
            sourceName: 'analytics',
            packageName: 'analytics_pkg',
        });
    });

    it('names the models of a Lightdash YAML source alone on another connection by its source name', async () => {
        const h = harness();
        withAnalytics(h, yamlManifest);
        const { input } = compileInputWithPrimarySource(h);

        expect(
            await namingOf(
                h,
                input,
                'model.lightdash_yaml_org_repo_models.orders',
            ),
        ).toMatchObject({
            sourceUuid: 'analytics-uuid',
            sourceName: 'analytics',
        });
    });

    it('names the models of the first source alone on its connection by its source name', async () => {
        const h = harness({ providerGroup: 'extra' });
        withAnalytics(h, () =>
            manifest('analytics_pkg', 'orders', SupportedDbtAdapter.TRINO),
        );
        const { input } = compileInputWithPrimarySource(h);

        expect(h.plans[0].sources.map(({ name }) => name)).toEqual(['primary']);
        expect(
            await namingOf(h, input, 'model.primary_project.primary_orders'),
        ).toMatchObject({
            sourceUuid: 'primary-uuid',
            sourceName: 'primary',
            packageName: 'primary_project',
        });
    });

    it('keeps the package namespace for a source alone on its connection when sources do not compile individually', async () => {
        const h = harness();
        withAnalytics(h, () =>
            manifest('analytics_pkg', 'orders', SupportedDbtAdapter.TRINO),
        );

        expect(
            await namingOf(h, h.input, 'model.analytics_pkg.orders'),
        ).toMatchObject({
            sourceUuid: 'analytics-uuid',
            sourceName: null,
            packageName: 'analytics_pkg',
        });
    });
});

describe('project config when sources compile individually on several connections', () => {
    afterEach(() => vi.restoreAllMocks());

    const configWithCategory = (
        category: string,
        contextId: string,
    ): SourceProjectFiles => ({
        lightdashProjectConfig: {
            spotlight: {
                default_visibility: 'show',
                categories: { [category]: { label: category } },
            },
        },
        projectContext: [
            {
                id: contextId,
                kind: 'context',
                content: `About ${contextId}`,
                terms: [],
                objects: [],
            },
        ],
    });
    const sourceSetups: Record<
        string,
        {
            project: string;
            model: string;
            usesCategory: string;
            projectFiles: SourceProjectFiles;
        }
    > = {
        primary: {
            project: 'primary_project',
            model: 'primary_orders',
            usesCategory: 'from_later',
            projectFiles: configWithCategory('from_primary', 'primary_context'),
        },
        analytics: {
            project: 'analytics',
            model: 'orders',
            usesCategory: 'from_later',
            projectFiles: configWithCategory(
                'from_analytics',
                'analytics_context',
            ),
        },
        shared: {
            project: 'shared_dimensions',
            model: 'calendar',
            usesCategory: 'from_analytics',
            projectFiles: configWithCategory('from_later', 'later_context'),
        },
    };
    const threeConnections = () => {
        const h = harness({ providerGroup: 'later' });
        const { input } = compileInputWithPrimarySource(h);
        h.fetchSourceManifest.mockImplementation(
            async (dbtSource, credentials) => {
                const setup = sourceSetups[dbtSource.name];
                const fetched = manifest(
                    setup.project,
                    setup.model,
                    credentials.type === WarehouseTypes.TRINO
                        ? SupportedDbtAdapter.TRINO
                        : SupportedDbtAdapter.POSTGRES,
                );
                const node = Object.values(fetched.nodes)[0] as DbtRawModelNode;
                node.meta = {
                    spotlight: { categories: [setup.usesCategory] },
                };
                return {
                    manifest: fetched,
                    timings: {
                        gitRefreshMs: null,
                        depsMs: null,
                        manifestMs: 0,
                    },
                    projectFiles: setup.projectFiles,
                };
            },
        );
        return { h, input };
    };
    const failCatalogOn = (
        h: ReturnType<typeof harness>,
        type: CreateWarehouseCredentials['type'],
    ) => {
        const withClient = h.withWarehouseClient.getMockImplementation()!;
        h.withWarehouseClient.mockImplementation(
            async (request, context, callback) =>
                withClient(request, context, async (connection) =>
                    callback(
                        connection.connectionCredentials.type === type
                            ? {
                                  ...connection,
                                  warehouseClient: {
                                      ...connection.warehouseClient,
                                      getCatalog: vi.fn(async () => {
                                          throw new Error(
                                              'catalog unavailable',
                                          );
                                      }),
                                  },
                              }
                            : connection,
                    ),
                ),
        );
    };
    const categoryErrors = (explores: (Explore | ExploreError)[]) =>
        Object.fromEntries(
            explores.map((explore) => [
                explore.dbtModelIdentity?.modelName,
                isExploreError(explore)
                    ? explore.errors.map(({ message }) => message)
                    : [],
            ]),
        );

    it('compiles every connection with the config of every source', async () => {
        const { h, input } = threeConnections();

        const compilation = await h.compiler.compile(input);
        const explores = await collect(compilation.exploreStream);

        expect(categoryErrors(explores)).toEqual({
            primary_orders: [],
            orders: [],
            calendar: [],
        });
        expect(
            await compilation.originalAdapter.getLightdashProjectConfig(),
        ).toEqual({
            spotlight: {
                default_visibility: 'show',
                categories: {
                    from_primary: { label: 'from_primary' },
                    from_analytics: { label: 'from_analytics' },
                    from_later: { label: 'from_later' },
                },
            },
        });
    });

    it('takes no config from a connection that fails after its sources were fetched', async () => {
        const { h, input } = threeConnections();
        failCatalogOn(h, WarehouseTypes.TRINO);

        const compilation = await h.compiler.compile(input);
        const explores = await collect(compilation.exploreStream);

        expect(compilation.warnings).toEqual([
            'Connection "Trino (tpch)" failed to compile, so its previous explores are kept: catalog unavailable',
        ]);
        expect(categoryErrors(explores)).toEqual({
            primary_orders: [],
            calendar: [expect.stringContaining('Invalid spotlight categories')],
        });
        expect(
            await compilation.originalAdapter.getLightdashProjectConfig(),
        ).toEqual({
            spotlight: {
                default_visibility: 'show',
                categories: {
                    from_primary: { label: 'from_primary' },
                    from_later: { label: 'from_later' },
                },
            },
        });
        expect(
            (await compilation.originalAdapter.getProjectContext()).map(
                ({ id }) => id,
            ),
        ).toEqual(['primary_context', 'later_context']);
    });

    it('takes no config from a source that fails to load', async () => {
        const { h, input } = threeConnections();
        const fetchSource = h.fetchSourceManifest.getMockImplementation()!;
        h.fetchSourceManifest.mockImplementation(
            async (dbtSource, credentials, connection) => {
                if (dbtSource.name === 'analytics') throw missing();
                return fetchSource(dbtSource, credentials, connection);
            },
        );

        const compilation = await h.compiler.compile(input);

        expect(
            Object.keys(
                (await compilation.originalAdapter.getLightdashProjectConfig())
                    .spotlight.categories ?? {},
            ),
        ).toEqual(['from_primary', 'from_later']);
    });

    const lastSavedConfig: LightdashProjectConfig = {
        spotlight: {
            default_visibility: 'show',
            categories: {
                from_primary: { label: 'Old primary label', color: 'gray' },
                from_analytics: { label: 'from_analytics', color: 'gray' },
                from_later: { label: 'from_later', color: 'gray' },
            },
        },
    };

    it('keeps the last saved config of the sources of a connection that fails', async () => {
        const { h, input } = threeConnections();
        failCatalogOn(h, WarehouseTypes.TRINO);
        const loadLastSavedProjectConfig = vi.fn(async () => lastSavedConfig);

        const compilation = await h.compiler.compile({
            ...input,
            loadLastSavedProjectConfig,
        });
        const explores = await collect(compilation.exploreStream);

        expect(compilation.warnings).toEqual([
            'Connection "Trino (tpch)" failed to compile, so its previous explores are kept and the project config of its sources from the last successful refresh is still in use: catalog unavailable',
        ]);
        expect(categoryErrors(explores)).toEqual({
            primary_orders: [],
            calendar: [],
        });
        expect(
            await compilation.originalAdapter.getLightdashProjectConfig(),
        ).toEqual({
            spotlight: {
                default_visibility: 'show',
                categories: {
                    from_primary: { label: 'from_primary' },
                    from_later: { label: 'from_later' },
                    from_analytics: { label: 'from_analytics', color: 'gray' },
                },
            },
        });
        expect(loadLastSavedProjectConfig).toHaveBeenCalledTimes(1);
    });

    it('keeps the last saved config of a source that fails to load on another connection', async () => {
        const { h, input } = threeConnections();
        const fetchSource = h.fetchSourceManifest.getMockImplementation()!;
        h.fetchSourceManifest.mockImplementation(
            async (dbtSource, credentials, connection) => {
                if (dbtSource.name === 'analytics') throw missing();
                return fetchSource(dbtSource, credentials, connection);
            },
        );

        const compilation = await h.compiler.compile({
            ...input,
            loadLastSavedProjectConfig: async () => lastSavedConfig,
        });
        const explores = await collect(compilation.exploreStream);

        expect(categoryErrors(explores)).toEqual({
            primary_orders: [],
            calendar: [],
        });
        expect(
            Object.keys(
                (await compilation.originalAdapter.getLightdashProjectConfig())
                    .spotlight.categories ?? {},
            ),
        ).toEqual(['from_primary', 'from_later', 'from_analytics']);
    });

    it('reads no saved config when every connection compiles', async () => {
        const { h, input } = threeConnections();
        const loadLastSavedProjectConfig = vi.fn(async () => lastSavedConfig);

        const compilation = await h.compiler.compile({
            ...input,
            loadLastSavedProjectConfig,
        });
        await collect(compilation.exploreStream);

        expect(loadLastSavedProjectConfig).not.toHaveBeenCalled();
    });

    const deployedCliSource = (): CompilableDbtSource => ({
        ...source('marketing_cli', 3),
        dbtConnection: { type: DbtProjectType.NONE },
    });

    it.each([
        {
            kind: 'a project with no dbt connection of its own',
            withPrimary: false,
            cliSources: [],
        },
        {
            kind: 'a project with a source that the Lightdash CLI deploys',
            withPrimary: true,
            cliSources: [deployedCliSource()],
        },
    ])(
        'keeps the deployed config of $kind when every source compiles',
        async ({ withPrimary, cliSources }) => {
            const { h, input } = threeConnections();
            const loadLastSavedProjectConfig = vi.fn(async () => ({
                spotlight: {
                    default_visibility: 'show' as const,
                    categories: {
                        deployed: { label: 'Deployed', color: 'blue' },
                    },
                },
            }));
            const listedSources = withPrimary
                ? input.dbtSources
                : input.dbtSources.filter((planned) => !planned.isPrimary);
            if (!withPrimary)
                h.plans.splice(
                    0,
                    h.plans.length,
                    ...h.plans.map((plan) => ({
                        ...plan,
                        sources: plan.sources.filter(
                            (planned) => !planned.isPrimary,
                        ),
                    })),
                );

            const compilation = await h.compiler.compile({
                ...input,
                dbtSources: [...listedSources, ...cliSources],
                loadLastSavedProjectConfig,
            });
            await collect(compilation.exploreStream);

            expect(loadLastSavedProjectConfig).toHaveBeenCalledTimes(1);
            expect(
                (await compilation.originalAdapter.getLightdashProjectConfig())
                    .spotlight.categories?.deployed,
            ).toEqual({ label: 'Deployed', color: 'blue' });
        },
    );
});

describe('explores that join a source that failed', () => {
    afterEach(() => vi.restoreAllMocks());

    const timings = { gitRefreshMs: null, depsMs: null, manifestMs: 0 };
    const calendarJoiningPrimary = () => {
        const joining = manifest(
            'shared_dimensions',
            'calendar',
            SupportedDbtAdapter.POSTGRES,
        );
        (
            joining.nodes['model.shared_dimensions.calendar'] as DbtRawModelNode
        ).meta = {
            joins: [
                {
                    join: 'primary_orders',
                    sql_on: '${calendar.id} = ${primary_orders.id}',
                },
            ],
        };
        return joining;
    };
    const failingPrimaryInput = (h: ReturnType<typeof harness>) => {
        const { input } = compileInputWithPrimarySource(h);
        h.projectModel.getPlainExploreNameOwners.mockResolvedValue(
            new Map([
                [
                    'primary_orders',
                    { sourceUuid: 'primary-uuid', sourceName: 'primary' },
                ],
            ]),
        );
        h.fetchSourceManifest.mockImplementation(async (dbtSource) => {
            if (dbtSource.name === 'primary')
                throw new DbtError('The primary repository is broken');
            if (dbtSource.name === 'shared')
                return { manifest: calendarJoiningPrimary(), timings };
            return {
                manifest: manifest(
                    'analytics_project',
                    'orders',
                    SupportedDbtAdapter.POSTGRES,
                ),
                timings,
            };
        });
        return input;
    };

    it('names each source that failed in the naming of the save', async () => {
        const h = harness({ extraCredentials: postgres });
        const input = failingPrimaryInput(h);

        const compilation = await h.compiler.compile(input);
        const explores = await collect(compilation.exploreStream);
        const calendar = explores.find(
            (explore) =>
                explore.dbtModelIdentity?.uniqueId ===
                'model.shared_dimensions.calendar',
        ) as Explore;

        expect(calendar.joinedTables).toEqual([]);
        expect(calendar.warnings?.map(({ message }) => message)).toEqual([
            'Join "primary_orders" to table "primary_orders" was skipped because this refresh could not read the models of source "primary".',
        ]);
        expect(compilation.naming?.failedSources).toEqual([
            { sourceUuid: 'primary-uuid', sourceName: 'primary' },
        ]);

        await h.compiler.save('project', compilation);
        expect(h.saveMultiConnectionExplores).toHaveBeenCalledWith(
            'project',
            expect.anything(),
            compilation.carry,
            undefined,
            expect.objectContaining({
                failedSources: [
                    { sourceUuid: 'primary-uuid', sourceName: 'primary' },
                ],
            }),
        );
    });

    it('names the sources of a connection that failed', async () => {
        const h = harness({ extraCredentials: postgres });
        const input = failingPrimaryInput(h);
        h.fetchSourceManifest.mockImplementation(async (dbtSource) => {
            if (dbtSource.name === 'shared')
                return { manifest: calendarJoiningPrimary(), timings };
            return {
                manifest: manifest(
                    'primary_project',
                    'primary_orders',
                    SupportedDbtAdapter.POSTGRES,
                ),
                timings,
            };
        });
        const compilation = await h.compiler.compile({
            ...input,
            loadExtraCredentials: vi
                .fn()
                .mockRejectedValue(new Error('credentials unavailable')),
        });
        await collect(compilation.exploreStream);

        expect(compilation.carry).toMatchObject({
            warehouseConnectionUuids: ['extra'],
        });
        expect(compilation.naming?.failedSources).toEqual([
            { sourceUuid: 'analytics-uuid', sourceName: 'analytics' },
        ]);
    });

    it('keeps the first source by identity when its new connection fails', async () => {
        const h = harness({ extraCredentials: postgres });
        const { input } = compileInputWithPrimarySource(h, {
            ...primaryDbtSource(),
            warehouseConnectionUuid: 'extra',
        });

        const compilation = await h.compiler.compile({
            ...input,
            loadExtraCredentials: vi
                .fn()
                .mockRejectedValue(new Error('credentials unavailable')),
        });

        expect(await collect(compilation.exploreStream)).not.toHaveLength(0);
        expect(compilation.carry).toMatchObject({
            kind: 'connections',
            warehouseConnectionUuids: ['extra'],
            dbtSourceUuids: expect.arrayContaining(['primary-uuid']),
        });
    });

    it('names no source when every source compiles', async () => {
        const h = harness({ extraCredentials: postgres });
        const input = failingPrimaryInput(h);
        h.fetchSourceManifest.mockImplementation(async (dbtSource) => ({
            manifest:
                dbtSource.name === 'shared'
                    ? calendarJoiningPrimary()
                    : manifest(
                          dbtSource.name === 'primary'
                              ? 'primary_project'
                              : 'analytics_project',
                          dbtSource.name === 'primary'
                              ? 'primary_orders'
                              : 'orders',
                          SupportedDbtAdapter.POSTGRES,
                      ),
            timings,
        }));

        const compilation = await h.compiler.compile(input);
        await collect(compilation.exploreStream);

        expect(compilation.naming).not.toHaveProperty('failedSources');
    });

    it('lists every source with its status when sources compile individually', async () => {
        const h = harness({ extraCredentials: postgres });
        const input = failingPrimaryInput(h);

        const compilation = await h.compiler.compile(input);

        expect(compilation.compiledSources).toEqual({
            strategy: 'individual_sources',
            sources: [
                {
                    sourceUuid: 'primary-uuid',
                    sourceName: 'primary',
                    status: 'skipped',
                },
                {
                    sourceUuid: 'shared-uuid',
                    sourceName: 'shared',
                    status: 'compiled',
                },
                {
                    sourceUuid: 'analytics-uuid',
                    sourceName: 'analytics',
                    status: 'compiled',
                },
            ],
        });
    });

    it('lists the project source and the sources of each connection when sources merge', async () => {
        const h = harness({ extraCredentials: postgres });
        const offline = source('offline', 3);
        h.plans[0].sources.push(offline);
        h.fetchSourceManifest.mockImplementation(async (dbtSource) => {
            if (dbtSource.name === 'offline')
                throw new DbtError('Synthetic manifest failure');
            return {
                manifest:
                    dbtSource.name === 'shared'
                        ? manifest(
                              'shared_dimensions',
                              'calendar',
                              SupportedDbtAdapter.POSTGRES,
                          )
                        : manifest(
                              'analytics_project',
                              'orders',
                              SupportedDbtAdapter.POSTGRES,
                          ),
                timings,
            };
        });

        const compilation = await h.compiler.compile(h.input);

        expect(compilation.compiledSources).toEqual({
            strategy: 'merged_manifest',
            sources: [
                {
                    sourceUuid: 'primary-uuid',
                    sourceName: 'primary',
                    status: 'compiled',
                },
                {
                    sourceUuid: 'shared-uuid',
                    sourceName: 'shared',
                    status: 'compiled',
                },
                {
                    sourceUuid: 'offline-uuid',
                    sourceName: 'offline',
                    status: 'skipped',
                },
                {
                    sourceUuid: 'analytics-uuid',
                    sourceName: 'analytics',
                    status: 'compiled',
                },
            ],
        });
    });

    it('lists the sources of a connection that failed as skipped', async () => {
        const h = harness({ extraCredentials: postgres });

        const compilation = await h.compiler.compile({
            ...h.input,
            loadExtraCredentials: vi
                .fn()
                .mockRejectedValue(new Error('credentials unavailable')),
        });

        expect(compilation.compiledSources?.sources).toEqual([
            {
                sourceUuid: 'primary-uuid',
                sourceName: 'primary',
                status: 'compiled',
            },
            {
                sourceUuid: 'shared-uuid',
                sourceName: 'shared',
                status: 'compiled',
            },
            {
                sourceUuid: 'analytics-uuid',
                sourceName: 'analytics',
                status: 'skipped',
            },
        ]);
    });

    it('names no source when sources do not compile individually', async () => {
        const h = harness({ extraCredentials: postgres });
        const offline = source('offline', 3);
        h.plans[0].sources.push(offline);
        h.fetchSourceManifest.mockImplementation(async (dbtSource) => {
            if (dbtSource.name === 'offline')
                throw new DbtError('Synthetic manifest failure');
            return {
                manifest:
                    dbtSource.name === 'shared'
                        ? manifest(
                              'shared_dimensions',
                              'calendar',
                              SupportedDbtAdapter.POSTGRES,
                          )
                        : manifest(
                              'analytics_project',
                              'orders',
                              SupportedDbtAdapter.POSTGRES,
                          ),
                timings,
            };
        });

        const compilation = await h.compiler.compile(h.input);
        await collect(compilation.exploreStream);

        expect(compilation.carry).toMatchObject({
            dbtSourceUuids: ['offline-uuid'],
        });
        expect(compilation.naming).not.toHaveProperty('failedSources');
    });
});

describe('a bare join to a model of another source saved with a source prefix', () => {
    afterEach(() => vi.restoreAllMocks());

    const timings = { gitRefreshMs: null, depsMs: null, manifestMs: 0 };

    it('skips the join and names the prefixed name', async () => {
        const h = harness({ extraCredentials: postgres });
        const { input } = compileInputWithPrimarySource(h);
        h.projectModel.getPrefixedExploreNames.mockResolvedValue(
            new Map([
                [
                    'primary_orders',
                    [
                        {
                            sourceUuid: 'primary-uuid',
                            exploreName: 'primary__primary_orders',
                        },
                    ],
                ],
            ]),
        );
        h.fetchSourceManifest.mockImplementation(async (dbtSource) => {
            if (dbtSource.name === 'shared') {
                const joining = manifest(
                    'shared_dimensions',
                    'calendar',
                    SupportedDbtAdapter.POSTGRES,
                );
                (
                    joining.nodes[
                        'model.shared_dimensions.calendar'
                    ] as DbtRawModelNode
                ).meta = {
                    joins: [
                        {
                            join: 'primary_orders',
                            sql_on: '${calendar.id} = ${primary_orders.id}',
                        },
                    ],
                };
                return { manifest: joining, timings };
            }
            return {
                manifest: manifest(
                    dbtSource.name === 'primary'
                        ? 'primary_project'
                        : 'analytics_project',
                    dbtSource.name === 'primary' ? 'primary_orders' : 'orders',
                    SupportedDbtAdapter.POSTGRES,
                ),
                timings,
            };
        });

        const explores = await collect(
            (await h.compiler.compile(input)).exploreStream,
        );
        const calendar = explores.find(
            (explore) =>
                explore.dbtModelIdentity?.uniqueId ===
                'model.shared_dimensions.calendar',
        ) as Explore;

        expect(calendar.joinedTables).toEqual([]);
        expect(calendar.warnings?.map(({ message }) => message)).toEqual([
            'Join "primary_orders" to table "primary_orders" was skipped because a model with this name has an explore name with a source prefix and is reached only by that name. Use one of: primary__primary_orders.',
        ]);
        expect(h.projectModel.getPrefixedExploreNames).toHaveBeenCalledWith(
            'project',
            'primary-uuid',
            input.dbtSources,
        );
    });
});
