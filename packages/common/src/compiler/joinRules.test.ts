import { SupportedDbtAdapter, type DbtModelNode } from '../types/dbt';
import {
    InlineErrorType,
    isExploreError,
    type Explore,
    type ExploreError,
} from '../types/explore';
import { DimensionType } from '../types/field';
import { DEFAULT_SPOTLIGHT_CONFIG } from '../types/lightdashProjectConfig';
import { warehouseClientMock } from './exploreCompiler.mock';
import {
    convertExplores,
    type DbtJoinAvailability,
    type PlainExploreNameOwners,
    type PrefixedExploreNames,
} from './translator';
import { model } from './translator.mock';

const node = (source: string, name: string): DbtModelNode => ({
    ...structuredClone(model),
    name,
    alias: name,
    unique_id: `model.${source}_pkg.${name}`,
    package_name: `${source}_pkg`,
    lightdash_source_name: source,
    lightdash_source_uuid: `${source}-id`,
    relation_name: `${source}.${name}`,
    columns: { id: { name: 'id', data_type: DimensionType.NUMBER, meta: {} } },
    meta: {},
});

const joining = (source: string, target: string): DbtModelNode => {
    const orders = node(source, 'orders');
    orders.meta = {
        joins: [{ join: target, sql_on: '${orders.id} = ${customers.id}' }],
    };
    return orders;
};

const owners = (entries: [string, string][]): PlainExploreNameOwners =>
    new Map(
        entries.map(([name, source]) => [
            name,
            { sourceUuid: `${source}-id`, sourceName: source },
        ]),
    );

const prefixed = (entries: [string, string][]): PrefixedExploreNames =>
    entries.reduce((names, [modelName, source]) => {
        names.set(modelName, [
            ...(names.get(modelName) ?? []),
            {
                sourceUuid: `${source}-id`,
                exploreName: `${source}__${modelName}`,
            },
        ]);
        return names;
    }, new Map<string, { sourceUuid: string; exploreName: string }[]>());

const unavailable = (...sources: string[]): DbtJoinAvailability => ({
    unavailableSources: sources.map((source) => ({
        sourceUuid: `${source}-id`,
        sourceName: source,
    })),
});

const compile = async (
    models: DbtModelNode[],
    options: {
        plainExploreNameOwners?: PlainExploreNameOwners;
        prefixedExploreNames?: PrefixedExploreNames;
        joinAvailability?: DbtJoinAvailability;
    } = {},
) =>
    convertExplores(
        models,
        false,
        SupportedDbtAdapter.POSTGRES,
        warehouseClientMock,
        { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
        {
            allowPartialCompilation: true,
            deferExploreNaming: true,
            includeModelIdentity: true,
            modelInventory: models,
            ...options,
        },
    );

const exploreOf = (
    explores: (Explore | ExploreError)[],
    joiningModel: DbtModelNode,
): Explore => {
    const explore = explores.find(
        (candidate) =>
            candidate.dbtModelIdentity?.uniqueId === joiningModel.unique_id,
    );
    if (!explore || isExploreError(explore))
        throw new Error(`${joiningModel.unique_id} did not compile`);
    return explore;
};

const joinedModel = (explore: Explore) => {
    const [joinedTable] = explore.joinedTables;
    return joinedTable
        ? explore.tables[joinedTable.table].dbtModelUniqueId
        : undefined;
};

describe('bare join names across sources', () => {
    it('uses the model from the joining source first and says how to reach the other one', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile(
            [orders, node('sales', 'customers'), node('crm', 'customers')],
            { plainExploreNameOwners: owners([['customers', 'crm']]) },
        );
        const explore = exploreOf(explores, orders);

        expect(joinedModel(explore)).toBe('model.sales_pkg.customers');
        expect(explore.warnings).toEqual([
            {
                type: InlineErrorType.EXPLORE_NAME_COLLISION,
                message:
                    'Join "customers" uses the model from source "sales". Use "crm__customers" for the model from source "crm".',
            },
        ]);
    });

    it('uses the model that holds the plain explore name when the joining source has none', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile(
            [
                orders,
                node('crm', 'customers'),
                node('billing', 'customers'),
                node('archive', 'customers'),
            ],
            { plainExploreNameOwners: owners([['customers', 'billing']]) },
        );
        const explore = exploreOf(explores, orders);

        expect(joinedModel(explore)).toBe('model.billing_pkg.customers');
        expect(explore.warnings).toEqual([
            {
                type: InlineErrorType.EXPLORE_NAME_COLLISION,
                message:
                    'Join "customers" uses the model from source "billing". Use "archive__customers" for the model from source "archive". Use "crm__customers" for the model from source "crm".',
            },
        ]);
    });

    it('keeps a bare name ambiguous when no source holds the plain explore name', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile(
            [orders, node('crm', 'customers'), node('billing', 'customers')],
            { plainExploreNameOwners: owners([]) },
        );
        const explore = exploreOf(explores, orders);

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            expect.objectContaining({
                type: InlineErrorType.MISSING_TABLE,
                message: expect.stringContaining(
                    'the bare model name is ambiguous. Use one of: billing__customers, crm__customers',
                ),
            }),
        ]);
    });

    it('uses the only model with the name when no source holds the plain explore name yet', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile([orders, node('crm', 'customers')], {
            plainExploreNameOwners: owners([]),
        });
        const explore = exploreOf(explores, orders);

        expect(joinedModel(explore)).toBe('model.crm_pkg.customers');
        expect(explore.warnings ?? []).toEqual([]);
    });

    it('joins the only model after the old first source is removed', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile([orders, node('store', 'customers')], {
            plainExploreNameOwners: owners([]),
            joinAvailability: {
                unavailableSources: [
                    {
                        sourceUuid: 'shop-id',
                        sourceName: 'shop',
                        withoutSavedExplores: true,
                    },
                ],
            },
        });
        const explore = exploreOf(explores, orders);

        expect(joinedModel(explore)).toBe('model.store_pkg.customers');
        expect(explore.warnings ?? []).toEqual([]);
    });

    it('reaches a model that does not hold the plain explore name by its source name', async () => {
        const orders = joining('sales', 'crm__customers');
        const explores = await compile(
            [orders, node('crm', 'customers'), node('billing', 'customers')],
            { plainExploreNameOwners: owners([['customers', 'billing']]) },
        );
        const explore = exploreOf(explores, orders);

        expect(joinedModel(explore)).toBe('model.crm_pkg.customers');
        expect(explore.warnings ?? []).toEqual([]);
    });

    it('skips the join when the source that holds the plain explore name failed', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile([orders, node('crm', 'customers')], {
            plainExploreNameOwners: owners([['customers', 'billing']]),
            joinAvailability: unavailable('billing'),
        });
        const explore = exploreOf(explores, orders);

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            expect.objectContaining({
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "customers" to table "customers" was skipped because this refresh could not read the models of source "billing".',
            }),
        ]);
    });

    it('says when the first source was removed without using another model with the same name', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile([orders, node('crm', 'customers')], {
            plainExploreNameOwners: owners([['customers', 'billing']]),
            joinAvailability: {
                unavailableSources: [
                    {
                        sourceUuid: 'billing-id',
                        sourceName: 'billing',
                        withoutSavedExplores: true,
                    },
                ],
            },
        });
        const explore = exploreOf(explores, orders);
        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            expect.objectContaining({
                message:
                    'Join "customers" to table "customers" was skipped because source "billing" was removed from the project.',
            }),
        ]);
    });

    it('never joins another model with the name when the source that holds the plain explore name compiles elsewhere', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile([orders, node('crm', 'customers')], {
            plainExploreNameOwners: owners([['customers', 'billing']]),
        });
        const explore = exploreOf(explores, orders);

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            expect.objectContaining({
                type: InlineErrorType.MISSING_TABLE,
                message: expect.stringMatching(
                    /^Join "customers" to table "billing__customers" was skipped because the model is not available in this project\./,
                ),
            }),
        ]);
    });

    it('skips the join when the source that holds the plain explore name no longer has the model', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile(
            [orders, node('crm', 'customers'), node('billing', 'invoices')],
            { plainExploreNameOwners: owners([['customers', 'billing']]) },
        );
        const explore = exploreOf(explores, orders);

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            {
                type: InlineErrorType.MISSING_TABLE,
                message: expect.stringMatching(
                    /^Join "customers" to model "customers" was skipped because it is not available from source "billing"\./,
                ),
            },
        ]);
    });

    it('skips the join when the joining source holds the plain explore name and no longer has the model', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile([orders, node('crm', 'customers')], {
            plainExploreNameOwners: owners([['customers', 'sales']]),
        });
        const explore = exploreOf(explores, orders);

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            {
                type: InlineErrorType.MISSING_TABLE,
                message: expect.stringMatching(
                    /^Join "customers" to model "customers" was skipped because it is not available from source "sales"\./,
                ),
            },
        ]);
    });

    it('keeps the ambiguous refusal without plain name owners', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile([
            orders,
            node('crm', 'customers'),
            node('billing', 'customers'),
        ]);
        const explore = exploreOf(explores, orders);

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            expect.objectContaining({
                message: expect.stringContaining(
                    'the bare model name is ambiguous',
                ),
            }),
        ]);
    });

    it('says the model is not available when the join names a readable source that lacks it, while another source cannot be read', async () => {
        const orders = joining('sales', 'crm__no_such_model');
        const explores = await compile([orders, node('crm', 'customers')], {
            plainExploreNameOwners: owners([]),
            joinAvailability: unavailable('cli_a'),
        });
        const explore = exploreOf(explores, orders);

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            {
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "crm__no_such_model" to table "crm__no_such_model" was skipped because the model is not available in this project. Check that the model exists, is included by the project\'s tags/selector, and compiles successfully, then refresh the project.',
            },
        ]);
    });

    it('names the sources it cannot read without placing the model in them when no readable source has a bare name', async () => {
        const orders = joining('sales', 'payments');
        const explores = await compile([orders, node('crm', 'customers')], {
            plainExploreNameOwners: owners([]),
            joinAvailability: unavailable('cli_b', 'cli_a'),
        });
        const explore = exploreOf(explores, orders);

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            expect.objectContaining({
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "payments" to table "payments" was skipped because no source that Lightdash can read has the model, and Lightdash cannot read the models of these sources: cli_a, cli_b.',
            }),
        ]);
    });

    it('skips a bare join to a model of another source that holds no plain name yet while a source cannot be read', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile([orders, node('crm', 'customers')], {
            plainExploreNameOwners: owners([]),
            joinAvailability: unavailable('cli_a'),
        });
        const explore = exploreOf(explores, orders);

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            expect.objectContaining({
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "customers" to table "customers" was skipped because the bare model name can also match a model in these sources, whose models Lightdash cannot read: cli_a. Use one of: crm__customers.',
            }),
        ]);
    });

    it('keeps the unavailable inventory reason without plain name owners', async () => {
        const orders = joining('sales', 'crm__no_such_model');
        const explores = await compile([orders, node('crm', 'customers')], {
            joinAvailability: unavailable('offline'),
        });
        const explore = exploreOf(explores, orders);

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            {
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "crm__no_such_model" to table "crm__no_such_model" was skipped because source inventory is unavailable: offline.',
            },
        ]);
    });

    it('adds no warning without plain name owners when the joining source has the model', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile([
            orders,
            node('sales', 'customers'),
            node('crm', 'customers'),
        ]);
        const explore = exploreOf(explores, orders);

        expect(joinedModel(explore)).toBe('model.sales_pkg.customers');
        expect(explore.warnings ?? []).toEqual([]);
    });
});

describe('bare join names and models saved with a source prefix', () => {
    it('never moves a bare join to a model of another source after the owner of the plain name stops publishing the model', async () => {
        const orders = joining('shop', 'customers');
        const models = [
            orders,
            node('erp', 'customers'),
            node('crm', 'invoices'),
        ];
        const firstRefresh = exploreOf(
            await compile(models, {
                plainExploreNameOwners: owners([['customers', 'crm']]),
                prefixedExploreNames: prefixed([['customers', 'erp']]),
            }),
            orders,
        );
        const secondRefresh = exploreOf(
            await compile(models, {
                plainExploreNameOwners: owners([]),
                prefixedExploreNames: prefixed([['customers', 'erp']]),
            }),
            orders,
        );

        expect(firstRefresh.joinedTables).toEqual([]);
        expect(secondRefresh.joinedTables).toEqual([]);
        expect(secondRefresh.warnings).toEqual([
            {
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "customers" to table "customers" was skipped because a model with this name has an explore name with a source prefix and is reached only by that name. Use one of: erp__customers.',
            },
        ]);
    });

    it('names the saved prefixed name and the qualified name of a model with no saved name', async () => {
        const orders = joining('shop', 'customers');
        const explore = exploreOf(
            await compile(
                [orders, node('erp', 'customers'), node('fin', 'customers')],
                {
                    plainExploreNameOwners: owners([]),
                    prefixedExploreNames: new Map([
                        [
                            'customers',
                            [
                                {
                                    sourceUuid: 'erp-id',
                                    exploreName: 'erp_pkg__customers',
                                },
                            ],
                        ],
                    ]),
                },
            ),
            orders,
        );

        expect(explore.joinedTables).toEqual([]);
        expect(explore.warnings).toEqual([
            {
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "customers" to table "customers" was skipped because a model with this name has an explore name with a source prefix and is reached only by that name. Use one of: erp_pkg__customers, fin__customers.',
            },
        ]);
    });

    it('reaches a model saved with a source prefix by that name', async () => {
        const orders = joining('shop', 'erp__customers');
        const explore = exploreOf(
            await compile([orders, node('erp', 'customers')], {
                plainExploreNameOwners: owners([]),
                prefixedExploreNames: prefixed([['customers', 'erp']]),
            }),
            orders,
        );

        expect(joinedModel(explore)).toBe('model.erp_pkg.customers');
        expect(explore.warnings ?? []).toEqual([]);
    });

    it('reaches a model of the joining source by the plain name when it is saved with a source prefix', async () => {
        const orders = joining('shop', 'customers');
        const explore = exploreOf(
            await compile(
                [orders, node('shop', 'customers'), node('crm', 'customers')],
                {
                    plainExploreNameOwners: owners([['customers', 'crm']]),
                    prefixedExploreNames: prefixed([['customers', 'shop']]),
                },
            ),
            orders,
        );

        expect(joinedModel(explore)).toBe('model.shop_pkg.customers');
    });

    it('still uses the only model with the name when that model has no saved name', async () => {
        const orders = joining('shop', 'customers');
        const explore = exploreOf(
            await compile([orders, node('erp', 'customers')], {
                plainExploreNameOwners: owners([]),
                prefixedExploreNames: prefixed([['invoices', 'erp']]),
            }),
            orders,
        );

        expect(joinedModel(explore)).toBe('model.erp_pkg.customers');
        expect(explore.warnings ?? []).toEqual([]);
    });
});

describe('a source whose name an explore name cannot hold', () => {
    const repositoryCustomers = (): DbtModelNode => ({
        ...node('fixture/repository', 'customers'),
        unique_id: 'model.repository_pkg.customers',
        package_name: 'repository_pkg',
        lightdash_source_uuid: 'repository-id',
        relation_name: 'repository.customers',
    });
    const joiningSavedName = (target: string): DbtModelNode => {
        const orders = node('shop', 'orders');
        orders.meta = {
            joins: [
                {
                    join: target,
                    sql_on: `\${orders.id} = \${${target}.id}`,
                },
            ],
        };
        return orders;
    };

    it('reaches the model by its saved explore name and compiles the join', async () => {
        const orders = joiningSavedName('fixture_repository__customers');
        const explore = exploreOf(
            await compile([orders, repositoryCustomers()], {
                plainExploreNameOwners: owners([]),
                prefixedExploreNames: new Map([
                    [
                        'customers',
                        [
                            {
                                sourceUuid: 'repository-id',
                                exploreName: 'fixture_repository__customers',
                            },
                        ],
                    ],
                ]),
            }),
            orders,
        );

        expect(joinedModel(explore)).toBe('model.repository_pkg.customers');
        expect(explore.joinedTables[0].compiledSqlOn).not.toContain('${');
        expect(explore.warnings ?? []).toEqual([]);
    });
});
