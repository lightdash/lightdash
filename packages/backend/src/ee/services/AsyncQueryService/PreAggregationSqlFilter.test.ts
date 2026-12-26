// Compiles real pre-aggregate queries. A sql_filter on a joined table's field
// must target the materialized column, not the source join alias.
import {
    CustomDimensionType,
    DEFAULT_SPOTLIGHT_CONFIG,
    DimensionType,
    ExploreCompiler,
    FieldType,
    MetricType,
    SupportedDbtAdapter,
    type MetricQuery,
    type UncompiledExplore,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { type ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { buildPreAggregateExplore } from '../../preAggregates/buildPreAggregateExplore';
import {
    PreAggregationDuckDbClient,
    PreAggregationDuckDbResolveReason,
    type ResolvePreAggregationDuckDbArgs,
} from './PreAggregationDuckDbClient';
import { PreAggregationExternalResolver } from './PreAggregationExternalResolver';

const EXTERNAL_TABLE = '`analytics`.`orders_rollup_mv`';

const uncompiledSourceExplore = (sqlWhere: string): UncompiledExplore => ({
    name: 'orders',
    label: 'Orders',
    tags: [],
    baseTable: 'orders',
    targetDatabase: SupportedDbtAdapter.BIGQUERY,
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
            sqlOn: '${orders.customer_id} = ${customers.id}',
        },
    ],
    tables: {
        orders: {
            name: 'orders',
            label: 'Orders',
            database: 'db',
            schema: 'jaffle',
            sqlTable: '`db`.`jaffle`.`orders`',
            sqlWhere,
            lineageGraph: {},
            dimensions: {
                customer_id: {
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.NUMBER,
                    name: 'customer_id',
                    label: 'Customer id',
                    table: 'orders',
                    tableLabel: 'Orders',
                    sql: '${TABLE}.customer_id',
                    hidden: false,
                },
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
            },
            metrics: {
                total_order_amount: {
                    fieldType: FieldType.METRIC,
                    type: MetricType.SUM,
                    name: 'total_order_amount',
                    label: 'Total order amount',
                    table: 'orders',
                    tableLabel: 'Orders',
                    sql: '${TABLE}.amount',
                    hidden: false,
                },
            },
        },
        customers: {
            name: 'customers',
            label: 'Customers',
            database: 'db',
            schema: 'jaffle',
            sqlTable: '`db`.`jaffle`.`customers`',
            lineageGraph: {},
            dimensions: {
                id: {
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.NUMBER,
                    name: 'id',
                    label: 'Id',
                    table: 'customers',
                    tableLabel: 'Customers',
                    sql: '${TABLE}.id',
                    hidden: false,
                },
                segment: {
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    name: 'segment',
                    label: 'Segment',
                    table: 'customers',
                    tableLabel: 'Customers',
                    sql: '${TABLE}.segment',
                    hidden: false,
                },
            },
            metrics: {},
        },
    },
});

const metricQuery: MetricQuery = {
    exploreName: '__preagg__orders__orders_rollup',
    dimensions: ['orders_status'],
    metrics: ['orders_total_order_amount'],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
};

const resolveWithSqlFilter = async (sqlWhere: string) => {
    const compiler = new ExploreCompiler(
        warehouseSqlBuilderFromType(SupportedDbtAdapter.BIGQUERY),
    );
    const sourceExplore = compiler.compileExplore(
        uncompiledSourceExplore(sqlWhere),
    );

    const preAggExplore = buildPreAggregateExplore(
        sourceExplore,
        {
            name: 'orders_rollup',
            dimensions: ['status', 'customers.segment'],
            metrics: ['total_order_amount'],
            table: EXTERNAL_TABLE,
        },
        null,
    );

    const projectModel = {
        getExploreFromCache: vi.fn().mockResolvedValue(preAggExplore),
    };
    const resolver = new PreAggregationExternalResolver({
        lightdashConfig: {
            ...lightdashConfigMock,
            preAggregates: {
                ...lightdashConfigMock.preAggregates,
                enabled: true,
            },
        },
        projectModel: projectModel as unknown as ProjectModel,
    });

    const args: ResolvePreAggregationDuckDbArgs = {
        projectUuid: 'projectUuid',
        metricQuery,
        timezone: 'UTC',
        dateZoom: undefined,
        parameters: undefined,
        preAggregationRoute: {
            sourceExploreName: 'orders',
            preAggregateName: 'orders_rollup',
            mode: 'opportunistic',
            externalTable: EXTERNAL_TABLE,
        },
        fieldsMap: {},
        pivotConfiguration: undefined,
        startOfWeek: undefined,
        userAccessControls: {
            userAttributes: { segment: ['gold'] },
            intrinsicUserAttributes: {},
        },
        availableParameterDefinitions: {},
    };

    return resolver.resolve(args);
};

describe('external pre-aggregate + sql_filter referencing a joined field', () => {
    test('serves with a user-attribute filter on the materialized column', async () => {
        const result = await resolveWithSqlFilter(
            '${customers.segment} = ${lightdash.attributes.segment}',
        );

        expect(result.resolved).toBe(true);
        if (!result.resolved) throw new Error('unreachable');

        expect(result.query).toContain(`FROM ${EXTERNAL_TABLE} AS \`orders\``);
        expect(result.query).toContain('`orders`.`customers_segment`');
        expect(result.query).toContain("'gold'");
        expect(result.query).not.toContain('JOIN');
        expect(result.query).not.toMatch(/`customers`\./);
    });

    test('serves with a static joined-field filter on the materialized column', async () => {
        const result = await resolveWithSqlFilter(
            "${customers.segment} = 'gold'",
        );

        expect(result.resolved).toBe(true);
        if (!result.resolved) throw new Error('unreachable');

        expect(result.query).toContain(`FROM ${EXTERNAL_TABLE} AS \`orders\``);
        expect(result.query).toContain("`orders`.`customers_segment` = 'gold'");
        expect(result.query).not.toContain('JOIN');
        expect(result.query).not.toMatch(/`customers`\./);
    });
});

const resolveManaged = (query: Partial<MetricQuery>) => {
    const sourceExplore = new ExploreCompiler(
        warehouseSqlBuilderFromType(SupportedDbtAdapter.BIGQUERY),
    ).compileExplore(
        uncompiledSourceExplore(
            '${customers.segment} = ${lightdash.attributes.segment}',
        ),
    );
    const preAggExplore = buildPreAggregateExplore(
        sourceExplore,
        {
            name: 'orders_rollup',
            dimensions: ['status', 'customers.segment'],
            metrics: ['total_order_amount'],
        },
        null,
    );
    const client = new PreAggregationDuckDbClient({
        lightdashConfig: {
            ...lightdashConfigMock,
            preAggregates: {
                ...lightdashConfigMock.preAggregates,
                enabled: true,
            },
        },
        preAggregateModel: {
            getActiveMaterialization: vi.fn().mockResolvedValue({
                materializationUuid: 'materialization',
                queryUuid: 'query',
                materializationUri: 's3://bucket/own.parquet',
                format: 'parquet',
                columns: null,
                materializedAt: new Date(),
                totalBytes: 1,
            }),
            findMaterializationUrisForProject: vi.fn(),
        },
        projectModel: {
            getExploreFromCache: vi.fn().mockResolvedValue(preAggExplore),
        },
    });
    return client.resolve({
        projectUuid: 'projectUuid',
        metricQuery: { ...metricQuery, ...query },
        timezone: 'UTC',
        dateZoom: undefined,
        parameters: undefined,
        preAggregationRoute: {
            sourceExploreName: 'orders',
            preAggregateName: 'orders_rollup',
            mode: 'opportunistic',
        },
        fieldsMap: {},
        pivotConfiguration: undefined,
        startOfWeek: undefined,
        userAccessControls: {
            userAttributes: { segment: ['gold'] },
            intrinsicUserAttributes: {},
        },
        availableParameterDefinitions: {},
    });
};

const withCalculation = (sql: string): Partial<MetricQuery> => ({
    tableCalculations: [{ name: 'calc', displayName: 'Calc', sql }],
});

describe('managed pre-aggregate', () => {
    test('serves a joined-field sql_filter from the materialization', async () => {
        const result = await resolveManaged({});

        if (!result.resolved) throw new Error(result.reason);
        expect(result.query).toContain(
            `FROM read_parquet('s3://bucket/own.parquet') AS "orders"`,
        );
        expect(result.query).toContain(`"orders"."customers_segment" = 'gold'`);
        expect(result.query).not.toContain('JOIN');
        expect(result.query).not.toMatch(/"customers"\./);
    });

    test.each([
        'SUM(${orders.total_order_amount}) OVER (ORDER BY ${orders.status})',
        "CASE WHEN ${orders.status} = 'read_parquet(x)' THEN 1 ELSE 0 END",
        '(SELECT max(i) FROM generate_series(1, 3) AS t(i))',
    ])('serves user SQL that reads no files: %s', async (sql) => {
        const result = await resolveManaged(withCalculation(sql));

        expect(result.resolved).toBe(true);
    });

    test.each<[string, Partial<MetricQuery>]>([
        [
            'another materialization',
            withCalculation(
                "(SELECT count(*) FROM read_parquet('s3://bucket/other.parquet'))",
            ),
        ],
        [
            'its own materialization, without the filter',
            withCalculation(
                "(SELECT count(*) FROM read_parquet('s3://bucket/own.parquet'))",
            ),
        ],
        [
            'a quoted function name',
            withCalculation(
                `(SELECT count(*) FROM "read_parquet"/**/('s3://bucket/other.parquet'))`,
            ),
        ],
        [
            'a file path as a table',
            withCalculation(
                "(SELECT count(*) FROM 's3://bucket/other.parquet')",
            ),
        ],
        [
            'a custom SQL dimension',
            {
                dimensions: ['custom'],
                customDimensions: [
                    {
                        id: 'custom',
                        name: 'Custom',
                        table: 'orders',
                        type: CustomDimensionType.SQL,
                        dimensionType: DimensionType.STRING,
                        sql: "(SELECT max(x) FROM read_csv('s3://bucket/other.csv') AS t(x))",
                    },
                ],
            },
        ],
    ])('refuses user SQL that reads %s', async (_, query) => {
        expect(await resolveManaged(query)).toEqual({
            resolved: false,
            reason: PreAggregationDuckDbResolveReason.RESOLVE_ERROR,
        });
    });
});
