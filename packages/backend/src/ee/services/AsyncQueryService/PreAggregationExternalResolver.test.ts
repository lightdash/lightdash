import {
    CustomDimensionType,
    DimensionType,
    ExploreType,
    FieldType,
    FilterOperator,
    MetricType,
    SortByDirection,
    SupportedDbtAdapter,
    TableCalculationType,
    UnitOfTime,
    VizAggregationOptions,
    VizIndexType,
    WeekDay,
    type Explore,
    type ItemsMap,
    type MetricQuery,
    type TableCalculation,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { type ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import {
    PreAggregationDuckDbResolveReason,
    type ResolvePreAggregationDuckDbArgs,
} from './PreAggregationDuckDbClient';
import { PreAggregationExternalResolver } from './PreAggregationExternalResolver';

const EXTERNAL_TABLE = '"analytics"."orders_rollup_mv"';

// Baked external pre-aggregate explore, as produced by buildPreAggregateExplore
const externalPreAggExplore: Explore = {
    name: '__preagg__orders__orders_rollup',
    label: 'Orders rollup',
    tags: [],
    baseTable: 'orders',
    joinedTables: [],
    targetDatabase: SupportedDbtAdapter.POSTGRES,
    type: ExploreType.PRE_AGGREGATE,
    preAggregateSource: {
        sourceExploreName: 'orders',
        preAggregateName: 'orders_rollup',
        externalTable: EXTERNAL_TABLE,
    },
    preAggregates: [],
    tables: {
        orders: {
            name: 'orders',
            label: 'Orders',
            database: 'db',
            schema: 'analytics',
            sqlTable: EXTERNAL_TABLE,
            lineageGraph: {},
            dimensions: {
                status: {
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    name: 'status',
                    label: 'Status',
                    table: 'orders',
                    tableLabel: 'Orders',
                    sql: 'orders.orders_status',
                    compiledSql: 'orders.orders_status',
                    tablesReferences: ['orders'],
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
                    sql: 'orders.orders_total_order_amount',
                    compiledSql: 'SUM(orders.orders_total_order_amount)',
                    tablesReferences: ['orders'],
                    hidden: false,
                },
            },
        },
    },
};

const metricQuery: MetricQuery = {
    exploreName: '__preagg__orders__orders_rollup',
    dimensions: ['orders_status'],
    metrics: ['orders_total_order_amount'],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
};

describe('PreAggregationExternalResolver', () => {
    const getResolver = ({
        enabled = true,
        explore = externalPreAggExplore,
    }: {
        enabled?: boolean;
        explore?: Explore;
    } = {}) => {
        const projectModel = {
            getExploreFromCache: vi.fn().mockResolvedValue(explore),
        };
        const resolver = new PreAggregationExternalResolver({
            lightdashConfig: {
                ...lightdashConfigMock,
                preAggregates: {
                    ...lightdashConfigMock.preAggregates,
                    enabled,
                },
            },
            projectModel: projectModel as unknown as ProjectModel,
        });
        return { resolver, projectModel };
    };

    const baseResolveArgs: ResolvePreAggregationDuckDbArgs = {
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
        dateRangeSettings: {
            timezone: 'UTC',
            startOfWeek: WeekDay.MONDAY,
            now: new Date(),
        },
        userAccessControls: {
            userAttributes: {},
            intrinsicUserAttributes: {},
        },
        availableParameterDefinitions: {},
    };

    test('resolves project-dialect SQL with the external table in FROM and no client override', async () => {
        const { resolver, projectModel } = getResolver();

        const result = await resolver.resolve(baseResolveArgs);

        expect(result.resolved).toBe(true);
        if (!result.resolved) throw new Error('unreachable');
        expect(result.query).toContain(`FROM ${EXTERNAL_TABLE} AS "orders"`);
        expect(result.query).toContain('SUM(orders.orders_total_order_amount)');
        expect(result).not.toHaveProperty('warehouseClient');
        expect(projectModel.getExploreFromCache).toHaveBeenCalledWith(
            'projectUuid',
            '__preagg__orders__orders_rollup',
        );
    });

    test('recompiles SQL custom dimensions against materialized columns', async () => {
        const { resolver } = getResolver();

        const result = await resolver.resolve({
            ...baseResolveArgs,
            metricQuery: {
                ...metricQuery,
                dimensions: ['status_present'],
                customDimensions: [
                    {
                        id: 'status_present',
                        type: CustomDimensionType.SQL,
                        name: 'Status present',
                        table: 'orders',
                        sql: '${orders.status} IS NOT NULL',
                        dimensionType: DimensionType.BOOLEAN,
                    },
                ],
            },
        });

        expect(result.resolved).toBe(true);
        if (!result.resolved) throw new Error('unreachable');
        expect(result.query).toContain(
            '((orders.orders_status) IS NOT NULL) AS "status_present"',
        );
        expect(result.query).toContain(`FROM ${EXTERNAL_TABLE} AS "orders"`);
    });

    test('recompiles SQL custom dimensions from joined tables against materialized columns', async () => {
        const { resolver } = getResolver({
            explore: {
                ...externalPreAggExplore,
                tables: {
                    ...externalPreAggExplore.tables,
                    value_stream: {
                        ...externalPreAggExplore.tables.orders,
                        name: 'value_stream',
                        label: 'Value Stream',
                        dimensions: {
                            pillar_name: {
                                fieldType: FieldType.DIMENSION,
                                type: DimensionType.STRING,
                                name: 'pillar_name',
                                label: 'Pillar name',
                                table: 'value_stream',
                                tableLabel: 'Value Stream',
                                sql: 'orders.value_stream_pillar_name',
                                compiledSql: 'orders.value_stream_pillar_name',
                                tablesReferences: ['orders'],
                                hidden: false,
                            },
                        },
                        metrics: {},
                    },
                },
            },
        });

        const result = await resolver.resolve({
            ...baseResolveArgs,
            metricQuery: {
                ...metricQuery,
                dimensions: ['is_labeled'],
                metrics: [],
                customDimensions: [
                    {
                        id: 'is_labeled',
                        type: CustomDimensionType.SQL,
                        name: 'Is labeled',
                        table: 'value_stream',
                        sql: 'NOT ${value_stream.pillar_name} IS NULL',
                        dimensionType: DimensionType.BOOLEAN,
                    },
                ],
            },
        });

        expect(result.resolved).toBe(true);
        if (!result.resolved) throw new Error('unreachable');
        expect(result.query).toContain(
            '(NOT (orders.value_stream_pillar_name) IS NULL) AS "is_labeled"',
        );
        expect(result.query).toContain(`FROM ${EXTERNAL_TABLE} AS "orders"`);
        expect(result.query).not.toContain('JOIN');
    });

    test('recompiles SQL custom dimension filters against materialized columns', async () => {
        const { resolver } = getResolver();

        const result = await resolver.resolve({
            ...baseResolveArgs,
            metricQuery: {
                ...metricQuery,
                dimensions: [],
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            {
                                id: 'custom-filter',
                                target: { fieldId: 'status_present' },
                                operator: FilterOperator.EQUALS,
                                values: [true],
                            },
                        ],
                    },
                },
                customDimensions: [
                    {
                        id: 'status_present',
                        type: CustomDimensionType.SQL,
                        name: 'Status present',
                        table: 'orders',
                        sql: '${orders.status} IS NOT NULL',
                        dimensionType: DimensionType.BOOLEAN,
                    },
                ],
            },
        });

        expect(result.resolved).toBe(true);
        if (!result.resolved) throw new Error('unreachable');
        expect(result.query).toContain('WHERE');
        expect(result.query).toContain('(orders.orders_status) IS NOT NULL');
    });

    test('compiles SQL table calculations on top of the aggregated metric', async () => {
        const { resolver } = getResolver();

        const result = await resolver.resolve({
            ...baseResolveArgs,
            metricQuery: {
                ...metricQuery,
                tableCalculations: [
                    {
                        name: 'double_amount',
                        displayName: 'Double amount',
                        sql: '${orders.total_order_amount} * 2',
                    },
                ],
            },
        });

        expect(result.resolved).toBe(true);
        if (!result.resolved) throw new Error('unreachable');
        expect(result.query).toContain(`FROM ${EXTERNAL_TABLE} AS "orders"`);
        expect(result.query).toContain(
            '"orders_total_order_amount" * 2 AS "double_amount"',
        );
    });

    test('compiles pivot_offset SQL table calculations for pivoted queries', async () => {
        const explore: Explore = {
            ...externalPreAggExplore,
            tables: {
                orders: {
                    ...externalPreAggExplore.tables.orders,
                    dimensions: {
                        ...externalPreAggExplore.tables.orders.dimensions,
                        order_date_day: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.DATE,
                            name: 'order_date_day',
                            label: 'Order date day',
                            table: 'orders',
                            tableLabel: 'Orders',
                            sql: 'orders.orders_order_date_day',
                            compiledSql: 'orders.orders_order_date_day',
                            tablesReferences: ['orders'],
                            hidden: false,
                        },
                    },
                },
            },
        };
        const { resolver } = getResolver({ explore });
        const dailyDiff: TableCalculation = {
            name: 'daily_diff',
            displayName: 'Daily diff',
            type: TableCalculationType.NUMBER,
            sql: '${orders.total_order_amount} - pivot_offset(${orders.total_order_amount}, -1)',
        };
        const fieldsMap: ItemsMap = { daily_diff: dailyDiff };

        const result = await resolver.resolve({
            ...baseResolveArgs,
            metricQuery: {
                ...metricQuery,
                dimensions: ['orders_order_date_day', 'orders_status'],
                sorts: [{ fieldId: 'orders_order_date_day', descending: true }],
                tableCalculations: [dailyDiff],
            },
            fieldsMap,
            pivotConfiguration: {
                indexColumn: [
                    {
                        reference: 'orders_status',
                        type: VizIndexType.CATEGORY,
                    },
                ],
                valuesColumns: [
                    {
                        reference: 'orders_total_order_amount',
                        aggregation: VizAggregationOptions.ANY,
                    },
                    {
                        reference: 'daily_diff',
                        aggregation: VizAggregationOptions.ANY,
                    },
                ],
                groupByColumns: [{ reference: 'orders_order_date_day' }],
                sortBy: [
                    {
                        reference: 'orders_order_date_day',
                        direction: SortByDirection.DESC,
                    },
                ],
            },
        });

        expect(result.resolved).toBe(true);
        if (!result.resolved) throw new Error('unreachable');
        expect(result.query).toContain(`FROM ${EXTERNAL_TABLE} AS "orders"`);
        expect(result.query).toContain(
            '"orders_total_order_amount_any" - CASE WHEN LAG("column_index", 1) OVER (PARTITION BY "row_index" ORDER BY "column_index") = "column_index" + (-1) THEN LAG("orders_total_order_amount_any", 1) OVER (PARTITION BY "row_index" ORDER BY "column_index") ELSE NULL END AS "daily_diff_any"',
        );
        expect(result.query).not.toContain('pivot_offset');
    });

    test('resolves row_total() from pivotDimensions when no pivotConfiguration is sent', async () => {
        const { resolver } = getResolver();
        const share: TableCalculation = {
            name: 'share',
            displayName: 'Share',
            type: TableCalculationType.NUMBER,
            sql: '${orders.total_order_amount} / row_total(${orders.total_order_amount})',
        };

        const result = await resolver.resolve({
            ...baseResolveArgs,
            metricQuery: {
                ...metricQuery,
                tableCalculations: [share],
            },
            fieldsMap: { share },
            pivotConfiguration: undefined,
            pivotDimensions: ['orders_status'],
        });

        expect(result.resolved).toBe(true);
        if (!result.resolved) throw new Error('unreachable');
        expect(result.query).toContain(
            '"orders_total_order_amount__row_total"',
        );
        expect(result.query).not.toContain(
            '"orders_total_order_amount" / "orders_total_order_amount"',
        );
    });

    test('resolves a range with the source week start, project timezone and moment', async () => {
        // The clock has moved on a week; the source query's moment holds
        vi.useFakeTimers().setSystemTime(new Date('2026-12-11T10:00:00Z'));
        try {
            const { resolver } = getResolver();
            const result = await resolver.resolve({
                ...baseResolveArgs,
                metricQuery: {
                    ...metricQuery,
                    dimensions: ['week_start'],
                    customDimensions: [
                        {
                            id: 'week_start',
                            type: CustomDimensionType.SQL,
                            name: 'Week start',
                            table: 'orders',
                            sql: '${ld.parameters.period.start}',
                            dimensionType: DimensionType.DATE,
                        },
                    ],
                },
                availableParameterDefinitions: {
                    period: { label: 'Period', type: 'date_range' },
                },
                parameters: {
                    period: {
                        operator: FilterOperator.IN_THE_CURRENT,
                        values: [1],
                        settings: { unitOfTime: UnitOfTime.weeks },
                    },
                },
                // Postgres would start the week on Monday 30 Nov; Kiritimati is already Saturday
                dateRangeSettings: {
                    timezone: 'Pacific/Kiritimati',
                    startOfWeek: WeekDay.SUNDAY,
                    now: new Date('2026-12-04T10:00:00Z'),
                },
            });
            if (!result.resolved) throw new Error('unresolved');
            expect(result.query).toContain("CAST('2026-11-29' AS DATE)");
        } finally {
            vi.useRealTimers();
        }
    });

    test('returns unresolved when pre-aggregates are disabled', async () => {
        const { resolver, projectModel } = getResolver({ enabled: false });

        const result = await resolver.resolve(baseResolveArgs);

        expect(result).toEqual({
            resolved: false,
            reason: PreAggregationDuckDbResolveReason.PRE_AGGREGATES_DISABLED,
        });
        expect(projectModel.getExploreFromCache).not.toHaveBeenCalled();
    });

    test('returns unresolved when the cached explore has no external table', async () => {
        const { resolver } = getResolver({
            explore: {
                ...externalPreAggExplore,
                preAggregateSource: {
                    sourceExploreName: 'orders',
                    preAggregateName: 'orders_rollup',
                },
            },
        });

        const result = await resolver.resolve(baseResolveArgs);

        expect(result).toEqual({
            resolved: false,
            reason: PreAggregationDuckDbResolveReason.RESOLVE_ERROR,
        });
    });
});
