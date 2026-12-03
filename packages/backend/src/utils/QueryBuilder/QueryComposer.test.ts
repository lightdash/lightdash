import {
    createVirtualView,
    CustomFormatType,
    DimensionType,
    ExploreType,
    FilterOperator,
    MetricQuery,
    MetricType,
    PivotConfiguration,
    SortByDirection,
    SupportedDbtAdapter,
    TableCalculationTotalMode,
    TableCalculationType,
    UnitOfTime,
    VizAggregationOptions,
    VizIndexType,
} from '@lightdash/common';
import {
    EXPLORE,
    INTRINSIC_USER_ATTRIBUTES,
    METRIC_QUERY,
    QUERY_BUILDER_UTC_TIMEZONE,
    warehouseClientMock,
} from './MetricQueryBuilder.mock';
import {
    QueryComposer,
    QueryComposerContext,
    TotalConfiguration,
} from './QueryComposer';

const CONTEXT: QueryComposerContext = {
    explore: EXPLORE,
    warehouseSqlBuilder: warehouseClientMock,
    intrinsicUserAttributes: INTRINSIC_USER_ATTRIBUTES,
    userAttributes: {},
    timezone: QUERY_BUILDER_UTC_TIMEZONE,
    availableParameterDefinitions: {},
    parameters: {},
    dateZoom: undefined,
    pivotDimensions: undefined,
    pivotItemsMap: undefined,
    continueOnError: undefined,
    useTimezoneAwareDateTrunc: undefined,
    columnTimezone: undefined,
    applyDateZoomToFilters: undefined,
};

test.each([
    ['number', { p: 7 }, "IN ('7')"],
    ['string', { p: 'a' }, "IN ('${ld.parameters.p}')"],
] as const)(
    'custom metric filter referencing a %s parameter',
    (type, parameters, expected) => {
        const compile = (values: QueryComposerContext['parameters']) =>
            new QueryComposer(
                {
                    metricQuery: {
                        ...METRIC_QUERY,
                        dimensions: [],
                        metrics: ['table1_custom'],
                        sorts: [],
                        tableCalculations: [],
                        additionalMetrics: [
                            {
                                name: 'custom',
                                table: 'table1',
                                type: MetricType.COUNT,
                                sql: '${TABLE}.shared',
                                filters: [
                                    {
                                        id: 'filter',
                                        target: { fieldRef: 'table1.shared' },
                                        operator: FilterOperator.EQUALS,
                                        values: ['${ld.parameters.p}'],
                                    },
                                ],
                            },
                        ],
                    },
                },
                {
                    ...CONTEXT,
                    availableParameterDefinitions: { p: { label: 'p', type } },
                    parameters: values,
                },
            ).compile();

        expect(compile(parameters).query).toContain(expected);
        expect([...compile({}).missingParameterReferences]).toEqual(
            type === 'number' ? ['p'] : [],
        );
    },
);

const PIVOT_CONFIGURATION: PivotConfiguration = {
    indexColumn: [{ reference: 'table1_dim1', type: VizIndexType.CATEGORY }],
    valuesColumns: [
        {
            reference: 'table1_metric1',
            aggregation: VizAggregationOptions.SUM,
        },
    ],
    groupByColumns: undefined,
    sortBy: [{ reference: 'table1_dim1', direction: SortByDirection.ASC }],
};

// Pivoted source: index on table1_dim1, pivot (groupBy) on table1_shared,
// value on table1_metric1. Supports every totals grain.
const TOTALS_SOURCE_METRIC_QUERY: MetricQuery = {
    exploreName: 'table1',
    dimensions: ['table1_dim1', 'table1_shared'],
    metrics: ['table1_metric1'],
    filters: {},
    sorts: [{ fieldId: 'table1_dim1', descending: false }],
    limit: 500,
    tableCalculations: [],
};

const TOTALS_SOURCE_PIVOT_CONFIGURATION: PivotConfiguration = {
    indexColumn: { reference: 'table1_dim1', type: VizIndexType.CATEGORY },
    valuesColumns: [
        {
            reference: 'table1_metric1',
            aggregation: VizAggregationOptions.SUM,
        },
    ],
    groupByColumns: [{ reference: 'table1_shared' }],
    sortBy: [{ reference: 'table1_dim1', direction: SortByDirection.ASC }],
};

describe('QueryComposer', () => {
    it('compiles a metric query and returns the base SQL via getSql when there is no pivot', () => {
        const composer = new QueryComposer(
            { metricQuery: METRIC_QUERY, pivotConfiguration: undefined },
            CONTEXT,
        );

        const compiled = composer.compile();

        expect(compiled.query).toMatchSnapshot();
        expect(Object.keys(compiled.fields)).toEqual(
            expect.arrayContaining(['table1_dim1', 'table1_metric1']),
        );

        // Without a pivot configuration, getSql returns the compiled base query.
        expect(composer.getSql({ columnLimit: 100 })).toBe(compiled.query);
    });

    it('wraps the base query with the pivot query when a pivot configuration is set', () => {
        const composer = new QueryComposer(
            {
                metricQuery: METRIC_QUERY,
                pivotConfiguration: PIVOT_CONFIGURATION,
            },
            CONTEXT,
        );

        const sql = composer.getSql({ columnLimit: 100 });

        // The pivot SQL wraps (and therefore differs from) the base query.
        expect(sql).not.toBe(composer.compile().query);
        expect(sql).toMatchSnapshot();
    });

    describe('getters', () => {
        it('combines user access controls only when both attribute maps are in context', () => {
            const withAttributes = new QueryComposer(
                { metricQuery: METRIC_QUERY },
                CONTEXT,
            );
            expect(withAttributes.getUserAccessControls()).toEqual({
                userAttributes: {},
                intrinsicUserAttributes: INTRINSIC_USER_ATTRIBUTES,
            });

            const withoutAttributes = new QueryComposer(
                { metricQuery: METRIC_QUERY },
                {
                    explore: EXPLORE,
                    warehouseSqlBuilder: warehouseClientMock,
                },
            );
            expect(withoutAttributes.getUserAccessControls()).toBeUndefined();
        });

        it('applies metric format overrides from the source query in getFields', () => {
            const composer = new QueryComposer(
                {
                    metricQuery: {
                        ...METRIC_QUERY,
                        metricOverrides: {
                            table1_metric1: {
                                formatOptions: {
                                    type: CustomFormatType.PERCENT,
                                    round: 1,
                                },
                            },
                        },
                    },
                },
                CONTEXT,
            );

            const fields = composer.getFields();
            const baseFields = composer.compile().fields;

            expect(fields.table1_metric1).toEqual({
                ...baseFields.table1_metric1,
                format: '#,##0.0%',
                separator: undefined,
            });
            // Fields without an override pass through untouched.
            expect(fields.table1_dim1).toEqual(baseFields.table1_dim1);
        });
    });

    describe('totalConfiguration', () => {
        const CASES: Array<TotalConfiguration> = [
            { kind: 'grandTotal', subtotalDimensions: undefined },
            { kind: 'columnTotal', subtotalDimensions: undefined },
            { kind: 'rowTotal', subtotalDimensions: undefined },
            { kind: 'columnSubtotal', subtotalDimensions: ['table1_dim1'] },
            { kind: 'rowSubtotal', subtotalDimensions: ['table1_dim1'] },
        ];

        it.each(CASES)(
            'collapses the source query into the totals grain for kind "$kind"',
            ({ kind, subtotalDimensions }) => {
                const composer = new QueryComposer(
                    {
                        metricQuery: TOTALS_SOURCE_METRIC_QUERY,
                        pivotConfiguration: TOTALS_SOURCE_PIVOT_CONFIGURATION,
                        totalConfiguration: { kind, subtotalDimensions },
                    },
                    CONTEXT,
                );

                expect(composer.getSql({ columnLimit: 100 })).toMatchSnapshot();
            },
        );

        describe('metric-filtered source (filtered dimension groups)', () => {
            const METRIC_FILTERED_TOTALS_SOURCE: MetricQuery = {
                ...TOTALS_SOURCE_METRIC_QUERY,
                filters: {
                    metrics: {
                        id: 'root',
                        and: [
                            {
                                id: '1',
                                target: { fieldId: 'table1_metric1' },
                                operator: FilterOperator.GREATER_THAN,
                                values: [10],
                            },
                        ],
                    },
                },
            };

            it.each([
                { kind: 'columnTotal' as const, subtotalDimensions: undefined },
                {
                    kind: 'columnSubtotal' as const,
                    subtotalDimensions: ['table1_dim1'],
                },
            ])(
                'restricts the totals query to the filtered dimension groups for kind "$kind"',
                ({ kind, subtotalDimensions }) => {
                    const composer = new QueryComposer(
                        {
                            metricQuery: METRIC_FILTERED_TOTALS_SOURCE,
                            pivotConfiguration:
                                TOTALS_SOURCE_PIVOT_CONFIGURATION,
                            totalConfiguration: { kind, subtotalDimensions },
                        },
                        CONTEXT,
                    );

                    const sql = composer.getSql({ columnLimit: 100 });
                    // The metric filter must not survive into the collapsed
                    // totals grain; it is enforced by the semi-join instead.
                    expect(sql).toContain('source_dimension_groups');
                    expect(sql).toMatchSnapshot();
                },
            );

            it('restricts a metric-only source without emitting an empty SELECT DISTINCT', () => {
                const composer = new QueryComposer(
                    {
                        metricQuery: {
                            ...METRIC_FILTERED_TOTALS_SOURCE,
                            dimensions: [],
                            sorts: [],
                        },
                        pivotConfiguration: undefined,
                        totalConfiguration: {
                            kind: 'grandTotal',
                            subtotalDimensions: undefined,
                        },
                    },
                    CONTEXT,
                );

                const sql = composer.getSql({ columnLimit: 100 });
                // No dimensions to group by: the semi-join still has to
                // gate on whether the single source row passed the filter.
                expect(sql).toContain('source_dimension_groups');
                expect(sql).not.toMatch(/SELECT DISTINCT\s+FROM/);
                expect(sql).toMatchSnapshot();
            });

            it('sums sum-of-rows table calcs over the shared filtered-groups CTE', () => {
                const composer = new QueryComposer(
                    {
                        metricQuery: {
                            ...METRIC_FILTERED_TOTALS_SOURCE,
                            tableCalculations: [
                                {
                                    name: 'metric_plus_two',
                                    displayName: 'Metric plus two',
                                    sql: '${table1.metric1} + 2',
                                    type: TableCalculationType.NUMBER,
                                    totalMode:
                                        TableCalculationTotalMode.SUM_OF_ROWS,
                                },
                            ],
                        },
                        pivotConfiguration: undefined,
                        totalConfiguration: {
                            kind: 'grandTotal',
                            subtotalDimensions: undefined,
                        },
                    },
                    CONTEXT,
                );

                const sql = composer.getSql({ columnLimit: 100 });
                expect(sql).toContain('source_aggregations');
                // Restriction and aggregations share one source embed.
                expect(sql.match(/source_rows AS \(/g)).toHaveLength(1);
                expect(sql).toMatchSnapshot();
            });
        });
    });
});

describe('QueryComposer Snowflake virtual view timestamps', () => {
    const snowflakeSqlBuilder = {
        ...warehouseClientMock,
        getAdapterType: () => SupportedDbtAdapter.SNOWFLAKE,
    };
    const COLUMN = '"created_at"';
    const WRAPPED = `TO_TIMESTAMP_NTZ(CONVERT_TIMEZONE('UTC', ${COLUMN}))`;
    const virtualView = (sqlBuilder: typeof warehouseClientMock) =>
        createVirtualView(
            'vv',
            'SELECT 1',
            [
                { reference: 'created_at', type: DimensionType.TIMESTAMP },
                { reference: 'signup_date', type: DimensionType.DATE },
            ],
            sqlBuilder,
        );
    const metricQuery: MetricQuery = {
        exploreName: 'vv',
        dimensions: ['vv_created_at', 'vv_created_at_day', 'vv_signup_date'],
        metrics: [],
        filters: {
            dimensions: {
                id: 'root',
                and: [
                    {
                        id: 'absolute',
                        target: { fieldId: 'vv_created_at' },
                        operator: FilterOperator.GREATER_THAN,
                        values: ['2026-10-27T00:00:00Z'],
                    },
                    {
                        id: 'relative',
                        target: { fieldId: 'vv_created_at' },
                        operator: FilterOperator.IN_THE_PAST,
                        values: [7],
                        settings: { unitOfTime: UnitOfTime.days },
                    },
                ],
            },
        },
        sorts: [{ fieldId: 'vv_created_at_day', descending: false }],
        limit: 500,
        tableCalculations: [],
    };
    const compile = (
        context: Partial<QueryComposerContext> &
            Pick<QueryComposerContext, 'explore'>,
    ) =>
        new QueryComposer(
            { metricQuery },
            {
                ...CONTEXT,
                warehouseSqlBuilder: snowflakeSqlBuilder,
                timezone: 'America/New_York',
                useTimezoneAwareDateTrunc: true,
                columnTimezone: 'UTC',
                dataTimezone: 'Asia/Tokyo',
                convertTimestampsToUtc: true,
                ...context,
            },
        ).compile().query;

    // Timezone support off: no query-timezone wrap, but dbt dimensions still carry the UTC wrap
    it.each([true, false])(
        'reads the column through the UTC wrap everywhere, exactly once (timezone support %s)',
        (useTimezoneAwareDateTrunc) => {
            const sql = compile({
                explore: virtualView(snowflakeSqlBuilder),
                useTimezoneAwareDateTrunc,
            });

            const occurrences = (needle: string) =>
                sql.split(needle).length - 1;
            // select, group by, sort and both filters all use the wrapped column
            expect(occurrences(WRAPPED)).toBeGreaterThanOrEqual(4);
            expect(occurrences(COLUMN)).toBe(occurrences(WRAPPED));
            expect(sql).not.toContain(
                `CONVERT_TIMEZONE('UTC', TO_TIMESTAMP_NTZ(CONVERT_TIMEZONE`,
            );
            expect(sql).toContain('"signup_date"');
            expect(sql).not.toContain(`CONVERT_TIMEZONE('UTC', "signup_date")`);
        },
    );

    // A timezone-aware value is bucketed by its UTC day, not by its own offset
    it('truncates the UTC value when no query or data timezone is set', () => {
        const context = {
            explore: virtualView(snowflakeSqlBuilder),
            timezone: 'UTC',
            dataTimezone: undefined,
        };
        expect(compile(context)).toContain(`DATE_TRUNC('DAY', ${WRAPPED})`);
        expect(
            compile({ ...context, convertTimestampsToUtc: false }),
        ).toContain(`DATE_TRUNC('DAY', ${COLUMN})`);
    });

    it('opts out when timestamp conversion is disabled', () => {
        const sql = compile({
            explore: virtualView(snowflakeSqlBuilder),
            convertTimestampsToUtc: false,
        });
        expect(sql).not.toContain('TO_TIMESTAMP_NTZ');
    });

    it.each([true, false])(
        'does not wrap a dbt dimension again (timezone support %s)',
        (useTimezoneAwareDateTrunc) => {
            const dbtExplore = {
                ...virtualView(snowflakeSqlBuilder),
                type: ExploreType.DEFAULT,
            };
            expect(
                compile({ explore: dbtExplore, useTimezoneAwareDateTrunc }),
            ).toBe(
                compile({
                    explore: dbtExplore,
                    useTimezoneAwareDateTrunc,
                    convertTimestampsToUtc: false,
                }),
            );
        },
    );

    it('leaves other warehouses byte-identical', () => {
        const explore = virtualView(warehouseClientMock);
        const context = {
            explore,
            warehouseSqlBuilder: warehouseClientMock,
            columnTimezone: 'Asia/Tokyo',
        };
        expect(compile(context)).toBe(
            compile({ ...context, convertTimestampsToUtc: false }),
        );
    });
});
