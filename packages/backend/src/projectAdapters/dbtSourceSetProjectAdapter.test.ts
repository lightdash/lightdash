import {
    DimensionType,
    getDeferredExploreName,
    isExploreError,
    NotFoundError,
    SupportedDbtAdapter,
    SupportedDbtVersions,
    type DbtManifest,
    type DbtModelJoin,
    type DbtRawModelNode,
    type Explore,
    type ExploreError,
    type WarehouseClient,
} from '@lightdash/common';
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

    it.each([true, false])(
        'compiles the same explores as the merged manifest with deferred naming %s',
        async (deferExploreNaming) => {
            const merged = await compileMerged(sources, deferExploreNaming);
            const { explores } = await compileIndividually(
                sources,
                deferExploreNaming,
            );

            expect(explores).toHaveLength(merged.length);
            expect(byName(explores)).toEqual(byName(merged));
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
