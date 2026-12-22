import {
    DEFAULT_SPOTLIGHT_CONFIG,
    DimensionType,
    ExploreCompiler,
    ExploreType,
    FieldType,
    isExploreError,
    MetricType,
    SupportedDbtAdapter,
    type Explore,
    type ExploreError,
    type PreAggregateDef,
    type UncompiledExplore,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { generatePreAggregateExplores } from './generatePreAggregateExplores';

const definition: PreAggregateDef = {
    name: 'orders_rollup',
    dimensions: ['status'],
    metrics: ['order_count'],
};

const joinedDefinition: PreAggregateDef = {
    name: 'orders_by_customer',
    dimensions: ['status', 'customers.region'],
    metrics: ['order_count'],
};

const buildExplore = ({
    ordersSqlTable = 'analytics.orders',
    customersSqlTable = 'analytics.customers',
    customersSqlOn = '${orders.customer_id} = ${customers.customer_id}',
}: {
    ordersSqlTable?: string;
    customersSqlTable?: string;
    customersSqlOn?: string;
}): Explore =>
    new ExploreCompiler(
        warehouseSqlBuilderFromType(SupportedDbtAdapter.POSTGRES),
    ).compileExplore({
        name: 'orders',
        label: 'Orders',
        tags: [],
        baseTable: 'orders',
        targetDatabase: SupportedDbtAdapter.POSTGRES,
        groupLabel: undefined,
        warehouse: undefined,
        sqlPath: undefined,
        ymlPath: undefined,
        databricksCompute: undefined,
        spotlightConfig: DEFAULT_SPOTLIGHT_CONFIG,
        meta: {},
        joinedTables: [
            {
                table: 'customers',
                sqlOn: customersSqlOn,
            },
        ],
        tables: {
            orders: {
                name: 'orders',
                label: 'Orders',
                database: 'db',
                schema: 'analytics',
                sqlTable: ordersSqlTable,
                lineageGraph: {},
                dimensions: {
                    status: {
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.STRING,
                        name: 'status',
                        label: 'Status',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.status',
                        hidden: false,
                    },
                    customer_id: {
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.STRING,
                        name: 'customer_id',
                        label: 'Customer id',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.customer_id',
                        hidden: false,
                    },
                },
                metrics: {
                    order_count: {
                        fieldType: FieldType.METRIC,
                        type: MetricType.COUNT,
                        name: 'order_count',
                        label: 'Order count',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.order_id',
                        hidden: false,
                    },
                },
            },
            customers: {
                name: 'customers',
                label: 'Customers',
                database: 'db',
                schema: 'analytics',
                sqlTable: customersSqlTable,
                lineageGraph: {},
                dimensions: {
                    customer_id: {
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.STRING,
                        name: 'customer_id',
                        label: 'Customer id',
                        table: 'customers',
                        tableLabel: 'Customers',
                        sql: '${TABLE}.customer_id',
                        hidden: false,
                    },
                    region: {
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.STRING,
                        name: 'region',
                        label: 'Region',
                        table: 'customers',
                        tableLabel: 'Customers',
                        sql: '${TABLE}.region',
                        hidden: false,
                    },
                },
                metrics: {},
            },
        },
    } satisfies UncompiledExplore);

const generate = (explore: Explore, preAggregateDef: PreAggregateDef) => {
    const generated = generatePreAggregateExplores({
        compiledExplores: [explore],
        parsedPreAggregates: [preAggregateDef],
        startOfWeek: null,
    });
    const isPreAggregate = (e: Explore | ExploreError): e is Explore =>
        !isExploreError(e) && e.type === ExploreType.PRE_AGGREGATE;
    const source = generated.find(
        (e): e is Explore => !isExploreError(e) && !isPreAggregate(e),
    );
    if (!source) throw new Error('Expected the source explore');
    return { source, preAggregateExplores: generated.filter(isPreAggregate) };
};

const unsupportedWarning = (name: string) =>
    `Pre-aggregate "${name}" cannot be used: pre-aggregates don't support user attributes in table SQL or join conditions`;

describe('generatePreAggregateExplores with user attributes in table SQL or join conditions', () => {
    test('generates the pre-aggregate when there are no user attributes', () => {
        const { source, preAggregateExplores } = generate(
            buildExplore({}),
            joinedDefinition,
        );

        expect(preAggregateExplores).toHaveLength(1);
        expect(source.preAggregates).toEqual([joinedDefinition]);
    });

    test.each<{
        name: string;
        explore: Parameters<typeof buildExplore>[0];
    }>([
        {
            name: 'base table SQL',
            explore: {
                ordersSqlTable:
                    'analytics_${lightdash.attribute.region}.orders',
            },
        },
        {
            name: 'joined table SQL the pre-aggregate does not read',
            explore: {
                customersSqlTable: 'analytics_${ld.attr.region}.customers',
            },
        },
        {
            name: 'join condition',
            explore: {
                customersSqlOn:
                    "${orders.customer_id} = ${customers.customer_id} AND ${customers.region} = '${lightdash.attribute.region}'",
            },
        },
        {
            name: 'intrinsic user reference in table SQL',
            explore: {
                ordersSqlTable:
                    "(SELECT * FROM analytics.orders WHERE owner = '${lightdash.user.email}')",
            },
        },
    ])(
        'skips the pre-aggregate for a user attribute in $name',
        ({ explore }) => {
            const { source, preAggregateExplores } = generate(
                buildExplore(explore),
                definition,
            );

            expect(preAggregateExplores).toHaveLength(0);
            expect(source.preAggregates).toEqual([]);
            expect(source.warnings?.map((w) => w.message)).toEqual([
                unsupportedWarning(definition.name),
            ]);
        },
    );

    const userAttributeExplore = () =>
        buildExplore({
            ordersSqlTable: 'analytics_${lightdash.attribute.region}.orders',
        });

    test.each<{ name: string; preAggregateDef: PreAggregateDef }>([
        {
            name: 'an external table definition',
            preAggregateDef: {
                ...definition,
                table: 'analytics.orders_rollup',
            },
        },
        {
            name: 'a definition with another problem',
            preAggregateDef: { ...definition, dimensions: ['missing'] },
        },
    ])('reports the user attribute reason for $name', ({ preAggregateDef }) => {
        const { source, preAggregateExplores } = generate(
            userAttributeExplore(),
            preAggregateDef,
        );

        expect(preAggregateExplores).toHaveLength(0);
        expect(source.warnings?.map((w) => w.message)).toEqual([
            unsupportedWarning(definition.name),
        ]);
    });
});
