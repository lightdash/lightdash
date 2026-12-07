import {
    convertLightdashModelsToDbtManifest,
    CustomDimensionType,
    DbtSchemaEditor,
    DEFAULT_SPOTLIGHT_CONFIG,
    DimensionType,
    getDeferredExploreName,
    InlineErrorType,
    isExploreError,
    MetricType,
    NotFoundError,
    resolveCustomDimensionWriteback,
    SupportedDbtAdapter,
    SupportedDbtVersions,
    type DbtManifest,
    type DbtModelJoin,
    type DbtRawModelNode,
    type Explore,
    type ExploreError,
    type ProjectContextEntry,
    type WarehouseClient,
} from '@lightdash/common';
import { isMap, parseDocument } from 'yaml';
import { z } from 'zod';
import { rewriteAllocatedExplore } from '../models/ProjectModel/allocatedExploreReferences';
import { warehouseClientMock } from '../utils/QueryBuilder/MetricQueryBuilder.mock';
import {
    mergeCompileGroupManifests,
    type SourceManifest,
} from './CompileGroup';
import { DbtManifestProjectAdapter } from './dbtManifestProjectAdapter';
import { DbtSourceSetProjectAdapter } from './dbtSourceSetProjectAdapter';

type ManifestNode = DbtRawModelNode & DbtManifest['nodes'][string];

const model = (
    project: string,
    name: string,
    overrides: {
        joins?: DbtModelJoin[];
        columns?: string[];
        resourceType?: 'model' | 'seed';
        meta?: Record<string, unknown>;
    } = {},
): ManifestNode => ({
    unique_id: `${overrides.resourceType ?? 'model'}.${project}.${name}`,
    resource_type: overrides.resourceType ?? 'model',
    access: 'public',
    raw_code: 'select 1 as id',
    compiled: true,
    config: { materialized: 'table', snowflake_warehouse: '' },
    name,
    package_name: project,
    path: `${name}.sql`,
    original_file_path: `models/${name}.sql`,
    alias: name,
    relation_name: `"warehouse"."${project}"."${name}"`,
    schema: project,
    database: 'warehouse',
    columns: Object.fromEntries(
        (overrides.columns ?? ['id']).map((column) => [
            column,
            { name: column, description: '', meta: {} },
        ]),
    ),
    meta: {
        ...(overrides.joins ? { joins: overrides.joins } : {}),
        ...overrides.meta,
    },
    fqn: [project, name],
    checksum: { name: 'sha256', checksum: 'test' },
    description: '',
    tags: [],
});

const manifest = (project: string, nodes: ManifestNode[]): DbtManifest => ({
    metadata: {
        dbt_schema_version: 'https://schemas.getdbt.com/dbt/manifest/v11.json',
        generated_at: '2026-12-01T00:00:00Z',
        adapter_type: SupportedDbtAdapter.POSTGRES,
        project_name: project,
    },
    nodes: Object.fromEntries(nodes.map((node) => [node.unique_id, node])),
    metrics: {},
    docs: {},
});

const join = (name: string, sqlOn: string): DbtModelJoin => ({
    join: name,
    sql_on: sqlOn,
});

const jaffle: SourceManifest = {
    name: 'jaffle',
    precedence: 0,
    dbtSourceUuid: 'jaffle-uuid',
    manifest: manifest('jaffle', [
        model('jaffle', 'orders', {
            joins: [
                join('customers', '${orders.id} = ${customers.id}'),
                join('shared__calendar', '${orders.id} = ${calendar.id}'),
                join('payments', '${orders.id} = ${payments.id}'),
                join('country_codes', '${orders.id} = ${country_codes.id}'),
                join('refunds', '${orders.id} = ${refunds.id}'),
            ],
            meta: {
                explores: {
                    orders_by_day: {
                        label: 'Orders by day',
                        joins: [
                            join(
                                'shared__calendar',
                                '${orders.id} = ${calendar.id}',
                            ),
                        ],
                    },
                },
            },
        }),
        model('jaffle', 'customers'),
    ]),
};

const shared: SourceManifest = {
    name: 'shared',
    precedence: 1,
    dbtSourceUuid: 'shared-uuid',
    manifest: manifest('shared_dimensions', [
        model('shared_dimensions', 'calendar'),
        model('shared_dimensions', 'orders'),
        model('shared_dimensions', 'country_codes', { resourceType: 'seed' }),
        model('shared_dimensions', 'empty_model', { columns: [] }),
    ]),
};

const finance: SourceManifest = {
    name: 'finance',
    precedence: 2,
    dbtSourceUuid: 'finance-uuid',
    manifest: manifest('finance', [
        model('finance', 'payments', {
            joins: [
                join('orders', '${payments.id} = ${orders.id}'),
                join('jaffle__customers', '${payments.id} = ${customers.id}'),
            ],
        }),
        model('finance', 'refunds'),
        model('finance', 'ledger'),
    ]),
    selectedModelIds: ['model.finance.payments', 'model.finance.refunds'],
};

const catalogFor = (sources: SourceManifest[]) => {
    const schemas: Record<string, Record<string, unknown>> = {};
    sources.forEach((source) =>
        Object.values(source.manifest.nodes).forEach((node) => {
            const { schema, name } = node as DbtRawModelNode;
            schemas[schema] = {
                ...schemas[schema],
                [name]: { id: DimensionType.NUMBER },
            };
        }),
    );
    return { warehouse: schemas };
};

const clientFor = (sources: SourceManifest[]) => {
    const getCatalog = vi.fn(async () => catalogFor(sources));
    const warehouseClient = {
        ...warehouseClientMock,
        getAdapterType: () => SupportedDbtAdapter.POSTGRES,
        getCatalog,
    } as unknown as WarehouseClient;
    return { warehouseClient, getCatalog };
};

const adapterArgs = (sources: SourceManifest[]) => {
    const { warehouseClient, getCatalog } = clientFor(sources);
    return {
        getCatalog,
        args: {
            warehouseClient,
            cachedWarehouse: {
                warehouseCatalog: undefined,
                onWarehouseCatalogChange: vi.fn(),
            },
            dbtVersion: SupportedDbtVersions.V1_8,
        },
    };
};

const compileMerged = async (
    sources: SourceManifest[],
    deferExploreNaming: boolean,
) => {
    const merged = mergeCompileGroupManifests(sources);
    const { args } = adapterArgs(sources);
    return new DbtManifestProjectAdapter({
        ...args,
        parsedManifest: merged.manifest,
        selectedModelIds: merged.selectedModelIds,
    }).compileAllExplores(undefined, false, true, deferExploreNaming);
};

const compileIndividually = async (
    sources: SourceManifest[],
    deferExploreNaming: boolean,
) => {
    const { args, getCatalog } = adapterArgs(sources);
    const explores = await new DbtSourceSetProjectAdapter({
        ...args,
        sources,
    }).compileAllExplores(undefined, false, true, deferExploreNaming);
    return { explores, getCatalog };
};

const byName = (explores: (Explore | ExploreError)[]) =>
    Object.fromEntries(
        [...explores]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((explore) => [explore.name, explore]),
    );

const deferredName = (source: SourceManifest, uniqueId: string) =>
    getDeferredExploreName({
        unique_id: uniqueId,
        lightdash_source_uuid: source.dbtSourceUuid,
    });

const compiled = (
    explores: (Explore | ExploreError)[],
    name: string,
): Explore => {
    const explore = explores.find((candidate) => candidate.name === name);
    if (!explore || isExploreError(explore))
        throw new Error(`Explore ${name} did not compile`);
    return explore;
};

describe('DbtSourceSetProjectAdapter', () => {
    const sources = [finance, shared, jaffle];

    it('compiles written-back SQL for a prefixed model with local and qualified joins', async () => {
        const orderModel = model('shared_dimensions', 'orders', {
            joins: [
                join('locations', '${orders.id} = ${locations.id}'),
                join(
                    'finance__payments',
                    '${orders.id} = ${finance__payments.id}',
                ),
            ],
        });
        const source = {
            ...shared,
            manifest: manifest('shared_dimensions', [
                orderModel,
                model('shared_dimensions', 'locations'),
            ]),
        };
        const otherSource = {
            ...jaffle,
            manifest: manifest('jaffle', [
                model('jaffle', 'orders', {
                    joins: [
                        join(
                            'shared__orders',
                            '${orders.id} = ${shared__orders.id}',
                        ),
                        join('locations', '${orders.id} = ${locations.id}'),
                        join(
                            'finance__payments',
                            '${orders.id} = ${finance__payments.id}',
                        ),
                    ],
                }),
            ]),
        };
        const modelSources = [otherSource, source, finance];
        const name = deferredName(source, orderModel.unique_id);
        const { explores } = await compileIndividually(modelSources, true);
        const publishedName = 'shared__orders';
        const orders = rewriteAllocatedExplore(
            compiled(explores, name),
            new Map([[name, publishedName]]),
        );
        const writeback = await resolveCustomDimensionWriteback(
            orders,
            {
                id: 'combined_id',
                name: 'Combined ID',
                table: publishedName,
                type: CustomDimensionType.SQL,
                dimensionType: DimensionType.NUMBER,
                sql: '${shared__orders.id} + ${locations.id} + ${finance__payments.id}',
            },
            async () => undefined,
        );
        const output = new DbtSchemaEditor(`version: 2
models:
  - name: orders
    columns:
      - name: id
`)
            .addCustomDimensions([writeback], warehouseClientMock)
            .toString();
        const writtenDimension = parseDocument(output).getIn([
            'models',
            0,
            'columns',
            0,
            'meta',
            'additional_dimensions',
            'combined_id',
        ]);
        if (!isMap(writtenDimension))
            throw new Error('Missing written-back dimension');
        const dimension = z
            .object({
                label: z.string(),
                type: z.literal(DimensionType.NUMBER),
                sql: z.string(),
            })
            .parse(writtenDimension.toJSON());
        const updatedSource = {
            ...source,
            manifest: manifest('shared_dimensions', [
                {
                    ...orderModel,
                    columns: {
                        id: {
                            ...orderModel.columns.id,
                            meta: {
                                additional_dimensions: {
                                    combined_id: dimension,
                                },
                            },
                        },
                    },
                },
                model('shared_dimensions', 'locations'),
            ]),
        };
        const refreshed = await compileIndividually(
            [otherSource, updatedSource, finance],
            true,
        );
        const refreshedOrders = compiled(refreshed.explores, name);
        expect(
            refreshedOrders.tables[name].dimensions.combined_id,
        ).toMatchObject({
            sql: '${id} + ${locations.id} + ${finance__payments.id}',
            compiledSql: `("${name}".id) + ("locations".id) + ("finance__payments".id)`,
            tablesReferences: expect.arrayContaining([
                name,
                'locations',
                'finance__payments',
            ]),
        });
        expect(
            refreshedOrders.tables[name].dimensions.combined_id
                .compilationError,
        ).toBeUndefined();
        const joinedOrders = compiled(
            refreshed.explores,
            deferredName(otherSource, 'model.jaffle.orders'),
        ).tables.shared__orders;
        expect(joinedOrders.dimensions.combined_id.compiledSql).toBe(
            '("shared__orders".id) + ("locations".id) + ("finance__payments".id)',
        );
    });

    it('groups a large source without copying its growing model list', async () => {
        const names = Array.from(
            { length: 128 },
            (_, index) => `orders_${index}`,
        );
        const largeSource: SourceManifest = {
            name: 'large',
            precedence: 0,
            dbtSourceUuid: 'large-source-uuid',
            manifest: manifest(
                'large',
                names.map((name) => model('large', name)),
            ),
        };
        const { args } = adapterArgs([largeSource]);
        const adapter = new DbtSourceSetProjectAdapter({
            ...args,
            sources: [largeSource],
        });
        const mapSet = vi.spyOn(Map.prototype, 'set');
        const assemble = async () => {
            try {
                const stream = await adapter.prepareExploreStream();
                const modelLists = new Set(
                    mapSet.mock.calls.flatMap(([key, value]) =>
                        key === largeSource.dbtSourceUuid &&
                        Array.isArray(value)
                            ? [value]
                            : [],
                    ),
                );
                const copiedReferences = [...modelLists]
                    .slice(0, -1)
                    .reduce((count, list) => count + list.length, 0);
                return { stream, copiedReferences };
            } finally {
                mapSet.mockRestore();
            }
        };
        const { stream, copiedReferences } = await assemble();
        const explores: (Explore | ExploreError)[] = [];
        for await (const explore of stream) explores.push(explore);

        expect(explores.filter(isExploreError)).toEqual([]);
        expect(explores.map(({ name }) => name)).toEqual(names);
        expect(copiedReferences).toBe(0);
    });

    it('reports duplicate context IDs and keeps the entry from the first source', async () => {
        const sharedEntry: ProjectContextEntry = {
            id: 'order-status',
            kind: 'definition',
            content: 'An order has a status.',
            terms: [],
            objects: [],
        };
        const contextSources = [shared, jaffle].map((source) => ({
            ...source,
            projectFiles: {
                lightdashProjectConfig: { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
                projectContext: [
                    source === jaffle
                        ? sharedEntry
                        : { ...sharedEntry, content: 'An order has a state.' },
                ],
            },
        }));
        const { args } = adapterArgs(contextSources);
        const adapter = new DbtSourceSetProjectAdapter({
            ...args,
            sources: contextSources,
        });

        expect(await adapter.getProjectContext()).toEqual([sharedEntry]);
        expect(adapter.getProjectFileWarnings()).toEqual([
            'Project context entry "order-status" is defined in sources "jaffle" and "shared". The entry from "jaffle" is used.',
        ]);
    });

    it('uses published explore names in context references of the same source', async () => {
        const entry: ProjectContextEntry = {
            id: 'order-status',
            kind: 'context',
            content: 'An order has a status.',
            terms: [],
            objects: [
                'orders',
                { type: 'explore', name: 'orders' },
                { type: 'field', explore: 'orders', fieldId: 'orders_id' },
                { type: 'explore', name: 'calendar' },
                { type: 'explore', name: 'shared__orders' },
            ],
        };
        const ownSource = {
            ...jaffle,
            manifest: manifest('jaffle', [model('jaffle', 'orders')]),
            projectFiles: {
                lightdashProjectConfig: { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
                projectContext: [entry],
            },
        };
        const contextSources = [ownSource, shared];
        const { args } = adapterArgs(contextSources);
        const adapter = new DbtSourceSetProjectAdapter({
            ...args,
            sources: contextSources,
        });
        const stagedExplores = await adapter.compileAllExplores(
            undefined,
            false,
            true,
            true,
        );
        const published = stagedExplores.map((explore) => {
            const identity = explore.dbtModelIdentity;
            if (
                identity?.modelName === 'orders' ||
                identity?.modelName === 'calendar'
            ) {
                return rewriteAllocatedExplore(
                    explore,
                    new Map([
                        [
                            explore.name,
                            `${identity.sourceName}__${identity.modelName}`,
                        ],
                    ]),
                );
            }
            return explore;
        });

        expect(await adapter.getProjectContext(published)).toEqual([
            {
                ...entry,
                objects: [
                    'jaffle__orders',
                    { type: 'explore', name: 'jaffle__orders' },
                    {
                        type: 'field',
                        explore: 'jaffle__orders',
                        fieldId: 'jaffle__orders_id',
                    },
                    { type: 'explore', name: 'calendar' },
                    { type: 'explore', name: 'shared__orders' },
                ],
            },
        ]);
    });

    it.each([true, false])(
        'compiles the same explores as the merged manifest with deferred naming %s',
        async (deferExploreNaming) => {
            const merged = await compileMerged(sources, deferExploreNaming);
            const { explores } = await compileIndividually(
                sources,
                deferExploreNaming,
            );

            if (deferExploreNaming) {
                const ordersName = deferredName(jaffle, 'model.jaffle.orders');
                const mergedOrders = compiled(merged, ordersName);
                expect(mergedOrders.tables.country_codes.dbtSourceName).toBe(
                    undefined,
                );
                const individualOrders = compiled(explores, ordersName);
                delete individualOrders.tables.country_codes.dbtSourceName;
            }

            const withoutErrorSource = (explore: Explore | ExploreError) => {
                if (!isExploreError(explore)) return explore;
                const { dbtSourceUuid, ...unstamped } =
                    explore as ExploreError & { dbtSourceUuid?: string };
                return unstamped;
            };

            expect(explores).toHaveLength(merged.length);
            expect(byName(explores.map(withoutErrorSource))).toEqual(
                byName(merged),
            );
        },
    );

    it('joins models from other sources without compiling them as explores', async () => {
        const { explores } = await compileIndividually(sources, true);
        const orders = compiled(
            explores,
            deferredName(jaffle, 'model.jaffle.orders'),
        );

        expect(orders.joinedTables.map(({ table }) => table).sort()).toEqual([
            'country_codes',
            'customers',
            'payments',
            'refunds',
            'shared__calendar',
        ]);
        expect(Object.keys(orders.tables).sort()).toEqual(
            [
                orders.baseTable,
                ...orders.joinedTables.map(({ table }) => table),
            ].sort(),
        );
        expect(
            explores.filter(
                (explore) =>
                    explore.dbtModelIdentity?.uniqueId ===
                    'model.finance.payments',
            ),
        ).toHaveLength(1);
    });

    it.each(['cli', 'failed'])(
        'keeps a same-source seed join when the %s source inventory is unavailable',
        async (sourceName) => {
            const shop: SourceManifest = {
                name: 'shop',
                precedence: 0,
                dbtSourceUuid: 'shop-uuid',
                manifest: manifest('shop_dbt', [
                    model('shop_dbt', 'orders', {
                        joins: [
                            join(
                                'country_codes',
                                '${orders.id} = ${country_codes.id}',
                            ),
                        ],
                    }),
                    model('shop_dbt', 'country_codes', {
                        resourceType: 'seed',
                    }),
                ]),
            };
            const { args } = adapterArgs([shop]);
            const explores = await new DbtSourceSetProjectAdapter({
                ...args,
                sources: [shop],
                nameSingleSource: true,
                joinAvailability: {
                    unavailableSources: [
                        { sourceUuid: `${sourceName}-uuid`, sourceName },
                    ],
                },
            }).compileAllExplores(undefined, false, true, true);
            const orders = compiled(
                explores,
                deferredName(shop, 'model.shop_dbt.orders'),
            );

            expect(orders.joinedTables.map(({ table }) => table)).toEqual([
                'country_codes',
            ]);
            expect(orders.tables.country_codes).toMatchObject({
                dbtSourceName: 'shop',
                dbtSourceUuid: 'shop-uuid',
                dbtModelUniqueId: 'seed.shop_dbt.country_codes',
            });
            expect(orders.warnings ?? []).toEqual([]);
            expect(explores).toHaveLength(1);
        },
    );

    it('reports an ambiguous cross-source join on the source that declares it', async () => {
        const { explores } = await compileIndividually(sources, true);
        const payments = compiled(
            explores,
            deferredName(finance, 'model.finance.payments'),
        );

        expect(payments.joinedTables.map(({ table }) => table)).toEqual([
            'jaffle__customers',
        ]);
        expect(payments.warnings?.map(({ message }) => message)).toEqual([
            'Join "orders" to table "orders" was skipped because the bare model name is ambiguous. Use one of: jaffle__orders, shared__orders.',
        ]);
    });

    it('joins the model that holds the plain explore name and says how to reach the other one', async () => {
        const { args } = adapterArgs(sources);
        const explores = await new DbtSourceSetProjectAdapter({
            ...args,
            sources,
            plainExploreNameOwners: new Map([
                ['orders', { sourceUuid: 'shared-uuid', sourceName: 'shared' }],
            ]),
        }).compileAllExplores(undefined, false, true, true);
        const payments = compiled(
            explores,
            deferredName(finance, 'model.finance.payments'),
        );

        expect(payments.tables.orders).toMatchObject({
            dbtSourceUuid: 'shared-uuid',
            dbtModelUniqueId: 'model.shared_dimensions.orders',
        });
        expect(payments.warnings).toEqual([
            {
                type: InlineErrorType.EXPLORE_NAME_COLLISION,
                message:
                    'Join "orders" uses the model from source "shared". Use "jaffle__orders" for the model from source "jaffle".',
            },
        ]);
    });

    describe('a join to the first source by its source name', () => {
        const firstSource: SourceManifest = {
            name: 'dbt_project',
            precedence: 0,
            dbtSourceUuid: 'first-source-uuid',
            manifest: manifest('jaffle_shop', [
                model('jaffle_shop', 'customers'),
            ]),
        };
        const pgOrders: SourceManifest = {
            name: 'pg_orders',
            precedence: 1,
            dbtSourceUuid: 'pg-orders-uuid',
            manifest: manifest('postgres_dev', [
                model('postgres_dev', 'pg_orders', {
                    joins: [
                        join(
                            'dbt_project__customers',
                            '${pg_orders.id} = ${dbt_project__customers.id}',
                        ),
                    ],
                }),
            ]),
        };
        const otherSource: SourceManifest = {
            name: 'other_models',
            precedence: 2,
            dbtSourceUuid: 'other-models-uuid',
            manifest: manifest('other_models', [
                model('other_models', 'customers'),
            ]),
        };

        it('is skipped while the first source is removed and no source holds its name', async () => {
            const { explores } = await compileIndividually(
                [pgOrders, otherSource],
                true,
            );
            const orders = compiled(
                explores,
                deferredName(pgOrders, 'model.postgres_dev.pg_orders'),
            );

            expect(orders.joinedTables).toEqual([]);
            expect(orders.warnings?.map(({ message }) => message)).toEqual([
                'Join "dbt_project__customers" to table "dbt_project__customers" was skipped because the model is not available in this project. Check that the model exists, is included by the project\'s tags/selector, and compiles successfully, then refresh the project.',
            ]);
        });

        it('reaches the model of the first source again when it returns under its own name', async () => {
            const { explores } = await compileIndividually(
                [firstSource, pgOrders, otherSource],
                true,
            );
            const orders = compiled(
                explores,
                deferredName(pgOrders, 'model.postgres_dev.pg_orders'),
            );

            expect(orders.joinedTables.map(({ table }) => table)).toEqual([
                'dbt_project__customers',
            ]);
            expect(orders.tables.dbt_project__customers).toMatchObject({
                dbtSourceUuid: 'first-source-uuid',
                dbtModelUniqueId: 'model.jaffle_shop.customers',
            });
        });

        it('reaches the model of a source that already holds the name in a project that was saved before the name was reserved', async () => {
            const holder: SourceManifest = {
                ...otherSource,
                name: 'dbt_project',
            };
            const { explores } = await compileIndividually(
                [{ ...firstSource, name: 'dbt_project_2' }, pgOrders, holder],
                true,
            );
            const orders = compiled(
                explores,
                deferredName(pgOrders, 'model.postgres_dev.pg_orders'),
            );

            expect(orders.tables.dbt_project__customers).toMatchObject({
                dbtSourceUuid: 'other-models-uuid',
                dbtModelUniqueId: 'model.other_models.customers',
            });
        });
    });

    it('applies a selector to its own source only', async () => {
        const { explores } = await compileIndividually(sources, true);

        expect(
            explores.map((explore) => explore.dbtModelIdentity?.uniqueId),
        ).not.toContain('model.finance.ledger');
        expect(
            explores.map((explore) => explore.dbtModelIdentity?.uniqueId),
        ).toContain('model.shared_dimensions.orders');
    });

    it('looks up warehouse types once for all sources', async () => {
        const { getCatalog } = await compileIndividually(sources, true);

        expect(getCatalog).toHaveBeenCalledTimes(1);
    });

    it.each([
        [true, 'jaffle'],
        [false, undefined],
    ])(
        'names the explores of a single source only when asked (%s)',
        async (nameSingleSource, expectedSourceName) => {
            const { args } = adapterArgs([jaffle]);
            const explores = await new DbtSourceSetProjectAdapter({
                ...args,
                sources: [jaffle],
                nameSingleSource,
            }).compileAllExplores(undefined, false, true, true);
            const tables = explores
                .filter((explore) => !isExploreError(explore))
                .map((explore) => explore.tables?.[explore.baseTable ?? '']);

            expect(tables.length).toBeGreaterThan(0);
            tables.forEach((table) => {
                expect(table?.dbtSourceUuid).toBe(jaffle.dbtSourceUuid);
                expect(table?.dbtSourceName).toBe(expectedSourceName);
            });
        },
    );

    it('keeps compiling when one source has no models', async () => {
        const empty: SourceManifest = {
            name: 'empty',
            precedence: 3,
            dbtSourceUuid: 'empty-uuid',
            manifest: manifest('empty', []),
        };
        const withEmpty = await compileIndividually([...sources, empty], true);
        const withoutEmpty = await compileIndividually(sources, true);

        expect(withEmpty.explores).toHaveLength(withoutEmpty.explores.length);
    });

    describe('with a Lightdash YAML source', () => {
        const yamlModel = (
            name: string,
            joins?: DbtModelJoin[],
        ): Parameters<
            typeof convertLightdashModelsToDbtManifest
        >[0]['models'][number] => ({
            type: 'model',
            name,
            sql_from: `yaml_schema.${name}`,
            sourcePath: `models/${name}.yml`,
            ...(joins ? { joins } : {}),
            dimensions: [
                {
                    name: 'id',
                    type: DimensionType.NUMBER,
                    sql: '${TABLE}.id',
                },
            ],
        });
        const yaml: SourceManifest = {
            name: 'yaml',
            precedence: 3,
            dbtSourceUuid: 'yaml-uuid',
            manifest: convertLightdashModelsToDbtManifest({
                adapterType: SupportedDbtAdapter.POSTGRES,
                projectName: 'lightdash_yaml_acme_semantic',
                models: [
                    yamlModel('accounts', [
                        join(
                            'jaffle__customers',
                            '${accounts.id} = ${customers.id}',
                        ),
                    ]),
                    yamlModel('regions'),
                ],
            }),
        };
        const consumer: SourceManifest = {
            name: 'consumer',
            precedence: 4,
            dbtSourceUuid: 'consumer-uuid',
            manifest: manifest('consumer', [
                model('consumer', 'invoices', {
                    joins: [join('regions', '${invoices.id} = ${regions.id}')],
                }),
            ]),
        };
        const mixed = [jaffle, shared, finance, yaml, consumer];
        const find = (
            explores: (Explore | ExploreError)[],
            uniqueId: string,
        ): Explore => {
            const explore = explores.find(
                (candidate) =>
                    candidate.dbtModelIdentity?.uniqueId === uniqueId,
            );
            if (!explore || isExploreError(explore))
                throw new Error(`Explore for ${uniqueId} did not compile`);
            return explore;
        };

        it('compiles YAML models beside dbt models and stamps their source', async () => {
            const { explores } = await compileIndividually(mixed, true);
            const accounts = find(
                explores,
                'model.lightdash_yaml_acme_semantic.accounts',
            );

            expect(accounts.name).toBe(
                deferredName(
                    yaml,
                    'model.lightdash_yaml_acme_semantic.accounts',
                ),
            );
            expect(accounts.tables[accounts.baseTable]).toMatchObject({
                sqlTable: 'yaml_schema.accounts',
                dbtSourceUuid: 'yaml-uuid',
                dbtSourceName: 'yaml',
                dbtPackageName: 'lightdash_yaml_acme_semantic',
            });
            expect(
                explores.filter(
                    (explore) =>
                        explore.dbtModelIdentity?.sourceUuid === 'yaml-uuid',
                ),
            ).toHaveLength(2);
        });

        it('joins a YAML model to a dbt model and a dbt model to a YAML model', async () => {
            const { explores } = await compileIndividually(mixed, true);
            const accounts = find(
                explores,
                'model.lightdash_yaml_acme_semantic.accounts',
            );
            const invoices = find(explores, 'model.consumer.invoices');

            expect(accounts.joinedTables.map(({ table }) => table)).toEqual([
                'jaffle__customers',
            ]);
            expect(accounts.tables.jaffle__customers).toMatchObject({
                dbtSourceUuid: 'jaffle-uuid',
                dbtModelUniqueId: 'model.jaffle.customers',
            });
            expect(invoices.joinedTables.map(({ table }) => table)).toEqual([
                'regions',
            ]);
            expect(invoices.tables.regions).toMatchObject({
                sqlTable: 'yaml_schema.regions',
                dbtSourceUuid: 'yaml-uuid',
            });
            expect(invoices.warnings ?? []).toEqual([]);
        });

        it('looks up warehouse types for dbt models only', async () => {
            const { getCatalog } = await compileIndividually(mixed, true);

            expect(getCatalog).toHaveBeenCalledTimes(1);
            const [requested] = getCatalog.mock.calls[0] as unknown as [
                { schema: string }[],
            ];
            expect(
                [...new Set(requested.map(({ schema }) => schema))].sort(),
            ).toEqual(['consumer', 'finance', 'jaffle', 'shared_dimensions']);
        });

        it('compiles a project whose sources are all Lightdash YAML without the warehouse catalog', async () => {
            const { explores, getCatalog } = await compileIndividually(
                [{ ...yaml, precedence: 0 }],
                true,
            );

            expect(getCatalog).not.toHaveBeenCalled();
            expect(explores).toHaveLength(2);
            expect(
                find(explores, 'model.lightdash_yaml_acme_semantic.accounts')
                    .warnings,
            ).toEqual([
                expect.objectContaining({
                    message: expect.stringContaining('jaffle__customers'),
                }),
            ]);
        });

        it('keeps a YAML model with a broken metric and reports the metric as a warning', async () => {
            const broken = structuredClone(yaml);
            const node = broken.manifest.nodes[
                'model.lightdash_yaml_acme_semantic.regions'
            ] as DbtRawModelNode;
            node.meta = {
                ...node.meta,
                metrics: {
                    broken: { type: MetricType.SUM, sql: '${missing}' },
                },
            };
            node.config = { ...node.config!, meta: node.meta };

            const { explores } = await compileIndividually(
                [jaffle, shared, finance, broken],
                true,
            );
            const regions = explores.find(
                (explore) =>
                    explore.dbtModelIdentity?.uniqueId ===
                    'model.lightdash_yaml_acme_semantic.regions',
            );

            expect(regions && !isExploreError(regions)).toBe(true);
            expect(regions?.warnings).toEqual([
                expect.objectContaining({
                    message: expect.stringContaining(
                        'Metric "broken" failed to compile',
                    ),
                }),
            ]);
            expect(
                find(explores, 'model.lightdash_yaml_acme_semantic.accounts'),
            ).toBeDefined();
        });
    });

    describe('with a project config in each source', () => {
        const categorised = (
            source: SourceManifest,
            uniqueId: string,
            category: string,
        ): SourceManifest => {
            const copy = structuredClone(source);
            const node = copy.manifest.nodes[uniqueId] as DbtRawModelNode;
            node.meta = {
                ...node.meta,
                spotlight: { categories: [category] },
                metrics: {
                    row_count: { type: MetricType.COUNT, sql: '${TABLE}.id' },
                },
            };
            return copy;
        };
        const jaffleWithConfig: SourceManifest = {
            ...categorised(jaffle, 'model.jaffle.customers', 'sales'),
            projectFiles: {
                lightdashProjectConfig: {
                    spotlight: {
                        default_visibility: 'show',
                        categories: { sales: { label: 'Sales' } },
                    },
                    parameters: { region: { label: 'Region' } },
                },
                projectContext: [],
            },
        };
        const financeWithConfig: SourceManifest = {
            ...categorised(finance, 'model.finance.refunds', 'money'),
            projectFiles: {
                lightdashProjectConfig: {
                    spotlight: {
                        default_visibility: 'hide',
                        categories: {
                            money: { label: 'Money' },
                            sales: { label: 'Finance sales' },
                        },
                    },
                    parameters: { currency: { label: 'Currency' } },
                },
                projectContext: [],
            },
        };
        const compileWith = async (configured: SourceManifest[]) => {
            const all = [shared, ...configured];
            const { args } = adapterArgs(all);
            const adapter = new DbtSourceSetProjectAdapter({
                ...args,
                sources: all,
            });
            return {
                adapter,
                explores: await adapter.compileAllExplores(
                    undefined,
                    false,
                    true,
                    true,
                ),
            };
        };
        const refunds = (explores: (Explore | ExploreError)[]) =>
            explores.find(
                (explore) =>
                    explore.dbtModelIdentity?.uniqueId ===
                    'model.finance.refunds',
            );

        it('fails a model whose category is defined only in a config file that was not read', async () => {
            const { explores } = await compileWith([
                jaffleWithConfig,
                { ...financeWithConfig, projectFiles: undefined },
            ]);

            expect(refunds(explores)).toMatchObject({
                errors: [
                    expect.objectContaining({
                        message: expect.stringContaining(
                            'Invalid spotlight categories',
                        ),
                    }),
                ],
            });
        });

        it('compiles every source with the config merged from all sources', async () => {
            const { adapter, explores } = await compileWith([
                jaffleWithConfig,
                financeWithConfig,
            ]);

            expect(explores.filter(isExploreError)).toEqual([
                expect.objectContaining({
                    dbtModelIdentity: expect.objectContaining({
                        uniqueId: 'model.shared_dimensions.empty_model',
                    }),
                }),
            ]);
            expect(await adapter.getLightdashProjectConfig()).toEqual({
                spotlight: {
                    default_visibility: 'show',
                    categories: {
                        sales: { label: 'Sales' },
                        money: { label: 'Money' },
                    },
                },
                parameters: {
                    region: { label: 'Region' },
                    currency: { label: 'Currency' },
                },
            });
            expect(adapter.getProjectFileWarnings()).toEqual([
                'Project config "spotlight.categories.sales" is defined in sources "jaffle" and "finance" with different values. The value from "jaffle" is used.',
            ]);
        });
    });

    it.each([true, false])(
        'gives each error explore the source of its model with deferred naming %s',
        async (deferExploreNaming) => {
            const broken: SourceManifest = {
                name: 'broken',
                precedence: 3,
                dbtSourceUuid: 'broken-uuid',
                manifest: manifest('broken', [
                    model('broken', 'bad_metric', {
                        meta: {
                            spotlight: { categories: ['undefined_category'] },
                        },
                    }),
                ]),
            };
            const { explores } = await compileIndividually(
                [shared, broken],
                deferExploreNaming,
            );

            expect(
                explores.filter(isExploreError).map((explore) => ({
                    uniqueId: explore.dbtModelIdentity?.uniqueId,
                    dbtSourceUuid: (
                        explore as ExploreError & { dbtSourceUuid?: string }
                    ).dbtSourceUuid,
                    errors: explore.errors.length,
                })),
            ).toEqual([
                {
                    uniqueId: deferExploreNaming
                        ? 'model.broken.bad_metric'
                        : undefined,
                    dbtSourceUuid: 'broken-uuid',
                    errors: 1,
                },
                {
                    uniqueId: deferExploreNaming
                        ? 'model.shared_dimensions.empty_model'
                        : undefined,
                    dbtSourceUuid: 'shared-uuid',
                    errors: 1,
                },
            ]);
        },
    );

    it('fails when no source has models', async () => {
        const { args } = adapterArgs([]);
        const adapter = new DbtSourceSetProjectAdapter({
            ...args,
            sources: [
                {
                    name: 'empty',
                    precedence: 0,
                    dbtSourceUuid: 'empty-uuid',
                    manifest: manifest('empty', []),
                },
            ],
        });

        await expect(
            adapter.compileAllExplores(undefined, false, true, true),
        ).rejects.toBeInstanceOf(NotFoundError);
    });
});
