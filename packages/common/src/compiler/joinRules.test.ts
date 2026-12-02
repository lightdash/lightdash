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
            {
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "customers" to table "customers" was skipped because source "billing" inventory is unavailable.',
            },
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

    it('lets another source take the plain name when its holder no longer has the model', async () => {
        const orders = joining('sales', 'customers');
        const explores = await compile(
            [orders, node('crm', 'customers'), node('billing', 'invoices')],
            { plainExploreNameOwners: owners([['customers', 'billing']]) },
        );
        const explore = exploreOf(explores, orders);

        expect(joinedModel(explore)).toBe('model.crm_pkg.customers');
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
