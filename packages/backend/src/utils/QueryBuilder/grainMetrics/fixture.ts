import { type DuckDBConnection } from '@duckdb/node-api';
import {
    convertModelMetric,
    DimensionType,
    ExploreCompiler,
    FieldType,
    JoinRelationship,
    MetricType,
    SemiAdditivePosition,
    SupportedDbtAdapter,
    TimeFrames,
    WarehouseTypes,
    type DbtModelLightdashMetric,
    type Dimension,
    type Explore,
    type ExploreJoin,
    type MetricQuery,
    type PivotConfiguration,
    type Table,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { QueryComposer } from '../QueryComposer';

type DimensionDef = {
    type: DimensionType;
    sql?: string;
    timeInterval?: TimeFrames;
    timeIntervalBaseDimensionName?: string;
};

const table = (
    name: string,
    primaryKey: string,
    dimensions: Record<string, DimensionDef>,
    metrics: Record<string, DbtModelLightdashMetric>,
): Table => ({
    name,
    label: name,
    database: 'memory',
    schema: 'main',
    sqlTable: `"${name}"`,
    primaryKey: [primaryKey],
    lineageGraph: {},
    dimensions: Object.fromEntries(
        Object.entries(dimensions).map(([dimName, def]) => {
            const dimension: Dimension = {
                fieldType: FieldType.DIMENSION,
                type: def.type,
                name: dimName,
                label: dimName,
                table: name,
                tableLabel: name,
                sql: def.sql ?? `\${TABLE}.${dimName}`,
                hidden: false,
                ...(def.timeInterval
                    ? {
                          timeInterval: def.timeInterval,
                          timeIntervalBaseDimensionName:
                              def.timeIntervalBaseDimensionName,
                      }
                    : {}),
            };
            return [dimName, dimension];
        }),
    ),
    metrics: Object.fromEntries(
        Object.entries(metrics).map(([metricName, metric]) => [
            metricName,
            convertModelMetric({
                modelName: name,
                name: metricName,
                metric,
                tableLabel: name,
            }),
        ]),
    ),
});

const string = { type: DimensionType.STRING };
const number = { type: DimensionType.NUMBER };
const date = { type: DimensionType.DATE };

// Declares metrics in their YAML shape and converts them like the YAML parser does.
export const TABLES: Record<string, Table> = {
    accounts: table(
        'accounts',
        'account_id',
        { account_id: number, region: string, segment: string },
        {
            account_count: {
                type: MetricType.COUNT,
                sql: '${TABLE}.account_id',
            },
        },
    ),
    balances: table(
        'balances',
        'balance_id',
        {
            balance_id: number,
            account_id: number,
            snapshot_date: date,
            snapshot_month: {
                type: DimensionType.DATE,
                sql: "CAST(DATE_TRUNC('month', ${TABLE}.snapshot_date) AS DATE)",
            },
            balance: number,
        },
        {
            total_balance: { type: MetricType.SUM, sql: '${TABLE}.balance' },
            ending_balance: {
                type: MetricType.SUM,
                sql: '${TABLE}.balance',
                semi_additive: { time_dimension: 'snapshot_date' },
            },
            opening_balance: {
                type: MetricType.SUM,
                sql: '${TABLE}.balance',
                semi_additive: {
                    time_dimension: 'snapshot_date',
                    position: SemiAdditivePosition.FIRST,
                },
            },
            latest_balance_per_account: {
                type: MetricType.SUM,
                sql: '${TABLE}.balance',
                semi_additive: {
                    time_dimension: 'snapshot_date',
                    position: SemiAdditivePosition.LAST,
                    group_by: ['accounts.account_id'],
                },
            },
            ending_average_balance: {
                type: MetricType.AVERAGE,
                sql: '${TABLE}.balance',
                semi_additive: { time_dimension: 'snapshot_date' },
            },
            ending_balance_per_account: {
                type: MetricType.NUMBER,
                sql: '${ending_balance} / NULLIF(${ending_accounts}, 0)',
            },
            ending_accounts: {
                type: MetricType.COUNT_DISTINCT,
                sql: '${TABLE}.account_id',
                semi_additive: { time_dimension: 'snapshot_date' },
            },
        },
    ),
    transactions: table(
        'transactions',
        'txn_id',
        {
            txn_id: number,
            account_id: number,
            merchant_id: string,
            txn_date: date,
            txn_date_month: {
                type: DimensionType.DATE,
                sql: "CAST(DATE_TRUNC('month', ${TABLE}.txn_date) AS DATE)",
                timeInterval: TimeFrames.MONTH,
                timeIntervalBaseDimensionName: 'txn_date',
            },
            amount: number,
        },
        {
            total_amount: { type: MetricType.SUM, sql: '${TABLE}.amount' },
            avg_account_spend: {
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                level_of_detail: {
                    include: ['accounts.account_id'],
                    aggregate: 'average',
                },
            },
            max_account_spend: {
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                level_of_detail: {
                    include: 'accounts.account_id',
                    aggregate: 'max',
                },
            },
            median_account_spend: {
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                level_of_detail: {
                    include: ['accounts.account_id'],
                    aggregate: 'median',
                },
            },
            median_txn_by_region: {
                type: MetricType.MEDIAN,
                sql: '${TABLE}.amount',
                level_of_detail: { fixed: ['accounts.region'] },
            },
            region_spend: {
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                level_of_detail: { fixed: ['accounts.region'] },
            },
            spend_all_segments: {
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                level_of_detail: { exclude: ['accounts.segment'] },
            },
            spend_all_dates: {
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                level_of_detail: { exclude: ['txn_date'] },
            },
            spend_all_months: {
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                level_of_detail: { exclude: ['txn_date_month'] },
            },
            overall_spend: {
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                level_of_detail: { fixed: [] },
            },
            share_of_region_spend: {
                type: MetricType.NUMBER,
                sql: '${total_amount} / NULLIF(${spend_all_segments}, 0)',
            },
            top_account_spend: {
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                level_of_detail: {
                    fixed: ['accounts.region', 'accounts.account_id'],
                    aggregate: 'max',
                },
            },
            account_spend_range: {
                type: MetricType.NUMBER,
                sql: '${max_account_spend} - ${avg_account_spend}',
            },
        },
    ),
    merchants: table(
        'merchants',
        'merchant_id',
        { merchant_id: string, category: string },
        {},
    ),
};

const JOINS: ExploreJoin[] = [
    {
        table: 'balances',
        sqlOn: '${accounts.account_id} = ${balances.account_id}',
        relationship: JoinRelationship.ONE_TO_MANY,
    },
    {
        table: 'transactions',
        sqlOn: '${accounts.account_id} = ${transactions.account_id}',
        relationship: JoinRelationship.ONE_TO_MANY,
    },
    {
        table: 'merchants',
        sqlOn: '${transactions.merchant_id} = ${merchants.merchant_id}',
        relationship: JoinRelationship.MANY_TO_ONE,
    },
];

const ADAPTERS: Record<WarehouseTypes, SupportedDbtAdapter> = {
    [WarehouseTypes.BIGQUERY]: SupportedDbtAdapter.BIGQUERY,
    [WarehouseTypes.POSTGRES]: SupportedDbtAdapter.POSTGRES,
    [WarehouseTypes.REDSHIFT]: SupportedDbtAdapter.REDSHIFT,
    [WarehouseTypes.SNOWFLAKE]: SupportedDbtAdapter.SNOWFLAKE,
    [WarehouseTypes.DATABRICKS]: SupportedDbtAdapter.DATABRICKS,
    [WarehouseTypes.TRINO]: SupportedDbtAdapter.TRINO,
    [WarehouseTypes.CLICKHOUSE]: SupportedDbtAdapter.CLICKHOUSE,
    [WarehouseTypes.ATHENA]: SupportedDbtAdapter.ATHENA,
    [WarehouseTypes.DUCKDB]: SupportedDbtAdapter.DUCKDB,
    [WarehouseTypes.FABRIC]: SupportedDbtAdapter.FABRIC,
};

export const buildExplore = (
    warehouseType: WarehouseTypes = WarehouseTypes.DUCKDB,
    tables: Record<string, Table> = TABLES,
    joins: ExploreJoin[] = JOINS,
): Explore =>
    new ExploreCompiler(
        warehouseSqlBuilderFromType(ADAPTERS[warehouseType]),
    ).compileExplore({
        name: 'accounts',
        label: 'accounts',
        tags: [],
        baseTable: 'accounts',
        joinedTables: joins,
        tables,
        targetDatabase: ADAPTERS[warehouseType],
        meta: {},
    });

export const metricQuery = (overrides: Partial<MetricQuery>): MetricQuery => ({
    exploreName: 'accounts',
    dimensions: [],
    metrics: [],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
    ...overrides,
});

export const composeSql = (
    explore: Explore,
    query: MetricQuery,
    options: {
        pivotConfiguration?: PivotConfiguration;
        totalConfiguration?: ConstructorParameters<
            typeof QueryComposer
        >[0]['totalConfiguration'];
        dateZoom?: ConstructorParameters<typeof QueryComposer>[1]['dateZoom'];
        underlyingDataMetricId?: string;
        timezone?: string;
        useTimezoneAwareDateTrunc?: boolean;
    } = {},
): string =>
    new QueryComposer(
        {
            metricQuery: query,
            pivotConfiguration: options.pivotConfiguration,
            totalConfiguration: options.totalConfiguration,
        },
        {
            explore,
            warehouseSqlBuilder: warehouseSqlBuilderFromType(
                explore.targetDatabase,
            ),
            intrinsicUserAttributes: {},
            userAttributes: {},
            timezone: options.timezone ?? 'UTC',
            useTimezoneAwareDateTrunc: options.useTimezoneAwareDateTrunc,
            availableParameterDefinitions: {},
            parameters: {},
            dateZoom: options.dateZoom,
            underlyingDataMetricId: options.underlyingDataMetricId,
        },
    ).getSql({ columnLimit: 100 });

// Account 4 reports only in January and account 2 stops in February, so that
// "last date" and "last row per account" give different results.
export const seed = async (db: DuckDBConnection) => {
    await db.run(`
        CREATE TABLE accounts AS SELECT * FROM (VALUES
            (1, 'EU', 'retail'), (2, 'EU', 'business'),
            (3, 'US', 'retail'), (4, 'US', 'retail')
        ) t(account_id, region, segment);
        CREATE TABLE balances AS SELECT * FROM (VALUES
            (1, 1, DATE '2024-01-31', 100), (2, 2, DATE '2024-01-31', 200),
            (3, 3, DATE '2024-01-31', 300), (4, 4, DATE '2024-01-31', 400),
            (5, 1, DATE '2024-02-29', 110), (6, 2, DATE '2024-02-29', 210),
            (7, 3, DATE '2024-02-29', 310),
            (8, 1, DATE '2024-03-31', 120), (9, 3, DATE '2024-03-31', 320)
        ) t(balance_id, account_id, snapshot_date, balance);
        CREATE TABLE transactions AS SELECT * FROM (VALUES
            (1, 1, 'm1', DATE '2024-01-05', 10), (2, 1, 'm2', DATE '2024-02-10', 20),
            (3, 2, 'm1', DATE '2024-01-07', 30),
            (4, 3, 'm2', DATE '2024-01-09', 40), (5, 3, 'm1', DATE '2024-03-01', 50),
            (6, 3, 'm2', DATE '2024-03-02', 60)
        ) t(txn_id, account_id, merchant_id, txn_date, amount);
        CREATE TABLE merchants AS SELECT * FROM (VALUES
            ('m1', 'grocery'), ('m2', 'travel')
        ) t(merchant_id, category);
    `);
};
