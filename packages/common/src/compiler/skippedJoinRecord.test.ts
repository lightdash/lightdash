import { SupportedDbtAdapter, type DbtModelNode } from '../types/dbt';
import { isExploreError, type Explore } from '../types/explore';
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

const joining = (target: string, alias?: string): DbtModelNode => {
    const orders = node('sales', 'orders');
    orders.meta = {
        joins: [
            {
                join: target,
                ...(alias !== undefined ? { alias } : {}),
                sql_on: '${orders.id} = ${target.id}',
            },
        ],
    };
    return orders;
};

const source = (name: string) => ({
    sourceUuid: `${name}-id`,
    sourceName: name,
});

const compileOrders = async (
    orders: DbtModelNode,
    others: DbtModelNode[],
    options: {
        plainExploreNameOwners?: PlainExploreNameOwners;
        joinAvailability?: DbtJoinAvailability;
    },
): Promise<Explore> => {
    const models = [orders, ...others];
    const explores = await convertExplores(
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
    const explore = explores.find(
        (candidate) =>
            !isExploreError(candidate) &&
            candidate.dbtModelIdentity?.uniqueId === orders.unique_id,
    );
    if (explore === undefined || isExploreError(explore))
        throw new Error('orders explore not compiled');
    return explore;
};

describe('skipped join record', () => {
    it('records the alias, model and source of a join into a source that failed', async () => {
        const explore = await compileOrders(
            joining('billing__customers', 'buyer'),
            [node('crm', 'customers')],
            {
                plainExploreNameOwners: new Map(),
                joinAvailability: { unavailableSources: [source('billing')] },
            },
        );

        expect(explore.warnings).toEqual([
            expect.objectContaining({
                skippedJoin: {
                    alias: 'buyer',
                    modelName: 'customers',
                    sources: [source('billing')],
                },
            }),
        ]);
    });

    it('records a bare join to a model whose plain name belongs to a source that failed', async () => {
        const explore = await compileOrders(
            joining('customers'),
            [node('crm', 'customers')],
            {
                plainExploreNameOwners: new Map([
                    ['customers', source('billing')],
                ]),
                joinAvailability: { unavailableSources: [source('billing')] },
            },
        );

        expect(explore.warnings).toEqual([
            expect.objectContaining({
                skippedJoin: {
                    alias: 'customers',
                    modelName: 'customers',
                    sources: [source('billing')],
                },
            }),
        ]);
    });

    it('records every source that Lightdash cannot read for a bare join with no plain name owner', async () => {
        const explore = await compileOrders(
            joining('payments'),
            [node('crm', 'customers')],
            {
                plainExploreNameOwners: new Map(),
                joinAvailability: {
                    unavailableSources: [source('cli_b'), source('cli_a')],
                },
            },
        );

        expect(explore.warnings).toEqual([
            expect.objectContaining({
                skippedJoin: {
                    alias: 'payments',
                    modelName: 'payments',
                    sources: [source('cli_b'), source('cli_a')],
                },
            }),
        ]);
    });

    it('records no source for a join to a readable source that lacks the model', async () => {
        const explore = await compileOrders(
            joining('crm__no_such_model'),
            [node('crm', 'customers')],
            {
                plainExploreNameOwners: new Map(),
                joinAvailability: { unavailableSources: [source('cli_a')] },
            },
        );

        expect(explore.warnings).toHaveLength(1);
        expect(explore.warnings?.[0]).not.toHaveProperty('skippedJoin');
    });
});
