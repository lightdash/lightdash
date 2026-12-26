import {
    DEFAULT_SPOTLIGHT_CONFIG,
    DimensionType,
    ExploreCompiler,
    ExploreType,
    FieldType,
    FilterOperator,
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
    ordersSqlWhere = undefined,
    ordersPrimaryKey = undefined,
    ordersDimensions = {},
    ordersMetrics = {},
}: {
    ordersSqlTable?: string;
    customersSqlTable?: string;
    customersSqlOn?: string;
    ordersSqlWhere?: string;
    ordersPrimaryKey?: string[];
    ordersDimensions?: UncompiledExplore['tables'][string]['dimensions'];
    ordersMetrics?: UncompiledExplore['tables'][string]['metrics'];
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
        projectParameters: { region: { label: 'Region' } },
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
                sqlWhere: ordersSqlWhere,
                primaryKey: ordersPrimaryKey,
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
                    ...ordersDimensions,
                },
                metrics: {
                    ...ordersMetrics,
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
    `Pre-aggregate "${name}" cannot be used: pre-aggregates don't support user attributes, parameters or Liquid tags in table SQL, primary keys or join conditions`;

const unsupportedSqlFilterWarning = (name: string) =>
    `Pre-aggregate "${name}" cannot be used: pre-aggregates don't support parameters or Liquid tags in sql_filter`;

describe('generatePreAggregateExplores with query-time references in table SQL or join conditions', () => {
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
            name: 'parameter in base table SQL',
            explore: {
                ordersSqlTable: 'analytics_${ld.parameters.region}.orders',
            },
        },
        {
            name: 'Liquid if tag in table SQL',
            explore: {
                ordersSqlTable:
                    "{% if ld.parameters.region == 'eu' %}analytics.orders_eu{% else %}analytics.orders{% endif %}",
            },
        },
        {
            name: 'Liquid tag in a primary key',
            explore: {
                ordersPrimaryKey: [
                    '{% if ld.parameters.region %}id{% else %}order_id{% endif %}',
                ],
            },
        },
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
        'skips the pre-aggregate for a query-time reference in $name',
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

describe('generatePreAggregateExplores with query-time references in fields and sql_filter', () => {
    const distinctKeyExplore = (keySql: string) =>
        buildExplore({
            ordersDimensions: {
                order_key: {
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    name: 'order_key',
                    label: 'Order key',
                    table: 'orders',
                    tableLabel: 'Orders',
                    sql: keySql,
                    hidden: false,
                },
            },
            ordersMetrics: {
                revenue: {
                    fieldType: FieldType.METRIC,
                    type: MetricType.SUM_DISTINCT,
                    name: 'revenue',
                    label: 'Revenue',
                    table: 'orders',
                    tableLabel: 'Orders',
                    sql: '${TABLE}.amount',
                    distinctKeys: ['order_key'],
                    hidden: false,
                },
            },
        });
    const revenueDefinition = { ...definition, metrics: ['revenue'] };

    test('generates a sum_distinct metric whose distinct key has no query-time reference', () => {
        const { preAggregateExplores } = generate(
            distinctKeyExplore('${TABLE}.order_id'),
            revenueDefinition,
        );
        expect(preAggregateExplores).toHaveLength(1);
    });

    test('refuses a sum_distinct metric whose distinct key uses a parameter', () => {
        const { source, preAggregateExplores } = generate(
            distinctKeyExplore(
                "CONCAT(${TABLE}.order_id, '${ld.parameters.region}')",
            ),
            revenueDefinition,
        );
        expect(preAggregateExplores).toHaveLength(0);
        expect(source.warnings?.map((w) => w.message)).toEqual([
            expect.stringContaining('"orders_revenue"'),
        ]);
    });

    test('refuses a dimension using a Liquid query tag', () => {
        const sql =
            "{% if ld.query.fields contains 'x' %}1{% else %}2{% endif %}";
        const { source, preAggregateExplores } = generate(
            buildExplore({
                ordersDimensions: {
                    status: {
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.STRING,
                        name: 'status',
                        label: 'Status',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql,
                        hidden: false,
                    },
                },
            }),
            definition,
        );
        expect(preAggregateExplores).toHaveLength(0);
        expect(source.warnings?.map((w) => w.message)).toEqual([
            expect.stringContaining('"orders_status"'),
        ]);
    });

    test('refuses Liquid output only when the same definition has a Liquid tag that renders it', () => {
        const dimension = (name: string, sql: string) => ({
            fieldType: FieldType.DIMENSION as const,
            type: DimensionType.STRING,
            name,
            label: name,
            table: 'orders',
            tableLabel: 'Orders',
            sql,
            hidden: false,
        });
        const explore = () =>
            buildExplore({
                ordersDimensions: {
                    output: dimension('output', "'{{ ld.parameters.region }}'"),
                    tag: dimension(
                        'tag',
                        '{% if ld.parameters.region %}1{% else %}2{% endif %}',
                    ),
                },
            });

        expect(
            generate(explore(), { ...definition, dimensions: ['output'] })
                .preAggregateExplores,
        ).toHaveLength(1);
        expect(
            generate(explore(), {
                ...definition,
                dimensions: ['output', 'tag'],
            }).preAggregateExplores,
        ).toHaveLength(0);
    });

    test('generates a managed pre-aggregate with a user attribute in sql_filter', () => {
        const { preAggregateExplores } = generate(
            buildExplore({
                ordersSqlWhere:
                    '${orders.status} = ${lightdash.attribute.region}',
            }),
            definition,
        );
        expect(preAggregateExplores).toHaveLength(1);
    });

    test.each([
        ['a parameter', "${orders.status} = '${ld.parameters.region}'"],
        [
            'Liquid beside a user attribute',
            "{% if ld.parameters.region == ${ld.attr.region} %}${orders.status} = 'a'{% endif %}",
        ],
    ])(
        'refuses a managed pre-aggregate with %s in sql_filter',
        (_, sqlWhere) => {
            const { source, preAggregateExplores } = generate(
                buildExplore({ ordersSqlWhere: sqlWhere }),
                definition,
            );
            expect(preAggregateExplores).toHaveLength(0);
            expect(source.warnings?.map((w) => w.message)).toEqual([
                unsupportedSqlFilterWarning(definition.name),
            ]);
        },
    );

    test('keeps a parameter in sql_filter for an external table definition', () => {
        const { preAggregateExplores } = generate(
            buildExplore({
                ordersSqlWhere: "${orders.status} = '${ld.parameters.region}'",
            }),
            { ...definition, table: 'analytics.orders_rollup' },
        );
        expect(preAggregateExplores).toHaveLength(1);
    });

    test('refuses a definition whose own filters use a parameter', () => {
        const { source, preAggregateExplores } = generate(buildExplore({}), {
            ...definition,
            filters: [
                {
                    id: 'status',
                    target: { fieldRef: 'status' },
                    operator: FilterOperator.EQUALS,
                    values: ['${ld.parameters.region}'],
                },
            ],
        });
        expect(preAggregateExplores).toHaveLength(0);
        expect(source.warnings?.map((w) => w.message)).toEqual([
            `Pre-aggregate "${definition.name}" cannot be used: pre-aggregates don't support user attributes or parameters in their filters`,
        ]);
    });

    test('generates a definition with static filters', () => {
        const { preAggregateExplores } = generate(buildExplore({}), {
            ...definition,
            filters: [
                {
                    id: 'status',
                    target: { fieldRef: 'status' },
                    operator: FilterOperator.EQUALS,
                    values: ['completed', '{{first_name}}'],
                },
            ],
        });
        expect(preAggregateExplores).toHaveLength(1);
    });

    test('refuses a definition filtering on an unselected dimension that uses a user attribute', () => {
        const { source, preAggregateExplores } = generate(
            buildExplore({
                ordersDimensions: {
                    visible_region: {
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.STRING,
                        name: 'visible_region',
                        label: 'Visible region',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: "CONCAT(${TABLE}.region, '${ld.attr.region}')",
                        hidden: false,
                    },
                },
            }),
            {
                ...definition,
                filters: [
                    {
                        id: 'region',
                        target: { fieldRef: 'visible_region' },
                        operator: FilterOperator.EQUALS,
                        values: ['emea'],
                    },
                ],
            },
        );
        expect(preAggregateExplores).toHaveLength(0);
        expect(source.warnings?.map((w) => w.message)).toEqual([
            expect.stringContaining('"orders_visible_region"'),
        ]);
    });

    test('generates a definition filtering on an unselected joined dimension', () => {
        const { preAggregateExplores } = generate(buildExplore({}), {
            ...definition,
            filters: [
                {
                    id: 'region',
                    target: { fieldRef: 'customers.region' },
                    operator: FilterOperator.EQUALS,
                    values: ['emea'],
                },
            ],
        });
        expect(preAggregateExplores).toHaveLength(1);
    });

    test('generates a pre-aggregate over table SQL with a static array literal', () => {
        const { preAggregateExplores } = generate(
            buildExplore({
                ordersSqlTable:
                    "(SELECT *, '{{1,2},{3,4}}'::integer[] AS grid FROM analytics.orders)",
            }),
            definition,
        );
        expect(preAggregateExplores).toHaveLength(1);
    });
});
