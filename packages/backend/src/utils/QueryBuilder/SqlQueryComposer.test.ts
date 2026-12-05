import {
    DimensionType,
    FilterOperator,
    PivotConfiguration,
    SortByDirection,
    SupportedDbtAdapter,
    UnitOfTime,
    VizAggregationOptions,
    VizIndexType,
    WeekDay,
    type DashboardFilters,
    type DateRangeParameterValue,
} from '@lightdash/common';
import { warehouseClientMock } from './MetricQueryBuilder.mock';
import {
    SQL_QUERY_MOCK_EXPLORER_NAME,
    SqlQueryColumn,
    SqlQueryComposer,
} from './SqlQueryComposer';

const USER_SQL = 'SELECT category, region, revenue FROM sales';

const COLUMNS: SqlQueryColumn[] = [
    { name: 'category', type: DimensionType.STRING },
    { name: 'region', type: DimensionType.STRING },
    { name: 'revenue', type: DimensionType.NUMBER },
];

const PIVOT_CONFIGURATION: PivotConfiguration = {
    indexColumn: [{ reference: 'category', type: VizIndexType.CATEGORY }],
    valuesColumns: [
        { reference: 'revenue', aggregation: VizAggregationOptions.SUM },
    ],
    groupByColumns: [{ reference: 'region' }],
    sortBy: [{ reference: 'category', direction: SortByDirection.ASC }],
};

const baseArgs = {
    userSql: USER_SQL,
    columns: COLUMNS,
    warehouseClient: warehouseClientMock,
    limit: 500,
    parameters: undefined,
    dateRangeContext: null,
    dashboardFilters: undefined,
    tileUuid: undefined,
    dashboardSorts: undefined,
};

describe('SqlQueryComposer', () => {
    it('retains the controls used to substitute user SQL for result provenance', () => {
        const controls = {
            userAttributes: { region: ['EU'] },
            intrinsicUserAttributes: { email: 'person@example.test' },
        };
        const composer = new SqlQueryComposer(
            { ...baseArgs, pivotConfiguration: undefined },
            controls,
        );
        expect(composer.getUserAccessControls()).toEqual(controls);
        expect(
            new SqlQueryComposer({
                ...baseArgs,
                pivotConfiguration: undefined,
            }).getUserAccessControls(),
        ).toBeUndefined();
    });
    it('does not infer semantic lineage from raw SQL column names', () => {
        expect(
            new SqlQueryComposer({
                ...baseArgs,
                pivotConfiguration: undefined,
            }).getSemanticUsage(),
        ).toEqual({ status: 'unavailable', references: [] });
    });
    it('wraps the user SQL and builds the mock metric query when there is no pivot', () => {
        const composer = new SqlQueryComposer({
            ...baseArgs,
            pivotConfiguration: undefined,
        });

        const compiled = composer.compile();

        // No filters and a user FROM subquery: the user SQL is returned with a
        // LIMIT appended rather than wrapped in an outer SELECT (PROD-7880).
        expect(compiled.query).toMatchSnapshot();
        // Without a pivot, getSql returns the base query.
        expect(composer.getSql({ columnLimit: 100 })).toBe(compiled.query);

        // Mock MetricQuery metadata carrier built from the discovered columns.
        const metricQuery = composer.getMetricQuery();
        expect(metricQuery.exploreName).toBe(SQL_QUERY_MOCK_EXPLORER_NAME);
        expect(metricQuery.metrics).toEqual([]);
        expect(metricQuery.dimensions).toEqual([
            `${SQL_QUERY_MOCK_EXPLORER_NAME}_category`,
            `${SQL_QUERY_MOCK_EXPLORER_NAME}_region`,
            `${SQL_QUERY_MOCK_EXPLORER_NAME}_revenue`,
        ]);
        expect(composer.getExplore().name).toBe(SQL_QUERY_MOCK_EXPLORER_NAME);
    });

    it('wraps the base query with the pivot query when a pivot is set', () => {
        const composer = new SqlQueryComposer({
            ...baseArgs,
            pivotConfiguration: PIVOT_CONFIGURATION,
        });

        const sql = composer.getSql({ columnLimit: 100 });

        // The pivot SQL wraps (and therefore differs from) the base query.
        expect(sql).not.toBe(composer.compile().query);
        expect(sql).toMatchSnapshot();
        expect(composer.getPivotConfiguration()).toBe(PIVOT_CONFIGURATION);
    });

    it('hoists leading scripting statements above the pivot query', () => {
        const composer = new SqlQueryComposer({
            ...baseArgs,
            userSql: `DECLARE lookback_days INT64 DEFAULT 30;\n${USER_SQL} WHERE days > lookback_days;`,
            pivotConfiguration: PIVOT_CONFIGURATION,
        });

        const sql = composer.getSql({ columnLimit: 100 });

        expect(
            sql.startsWith('DECLARE lookback_days INT64 DEFAULT 30;\nWITH'),
        ).toBe(true);
        expect(sql).not.toContain('(DECLARE');
        expect(sql).toContain(
            'original_query AS (SELECT category, region, revenue FROM sales WHERE days > lookback_days)',
        );
    });

    it('hoists scripting statements before applying dashboard filters', () => {
        const dashboardFilters: DashboardFilters = {
            dimensions: [
                {
                    id: 'filter-category',
                    label: undefined,
                    operator: FilterOperator.EQUALS,
                    target: {
                        fieldId: 'category',
                        tableName: SQL_QUERY_MOCK_EXPLORER_NAME,
                        isSqlColumn: true,
                        fallbackType: DimensionType.STRING,
                    },
                    values: ['hardware'],
                    tileTargets: {
                        tile_1: {
                            fieldId: 'category',
                            tableName: SQL_QUERY_MOCK_EXPLORER_NAME,
                            isSqlColumn: true,
                            fallbackType: DimensionType.STRING,
                        },
                    },
                },
            ],
            metrics: [],
            tableCalculations: [],
        };
        const composer = new SqlQueryComposer({
            ...baseArgs,
            userSql: `DECLARE lookback_days INT64 DEFAULT 30;\n${USER_SQL} WHERE days > lookback_days;`,
            dashboardFilters,
            tileUuid: 'tile_1',
            pivotConfiguration: PIVOT_CONFIGURATION,
        });

        const sql = composer.getSql({ columnLimit: 100 });

        expect(
            sql.startsWith('DECLARE lookback_days INT64 DEFAULT 30;\nWITH'),
        ).toBe(true);
        expect(sql).not.toContain('(DECLARE');
        expect(sql).toContain('("category") IN (\'hardware\')');
    });

    it('escapes active quote characters in raw SQL chart column references', () => {
        const dashboardFilters: DashboardFilters = {
            dimensions: [
                {
                    id: 'filter-total-revenue',
                    label: undefined,
                    operator: FilterOperator.GREATER_THAN,
                    target: {
                        fieldId: 'total"revenue',
                        tableName: SQL_QUERY_MOCK_EXPLORER_NAME,
                        isSqlColumn: true,
                        fallbackType: DimensionType.NUMBER,
                    },
                    values: [100],
                    tileTargets: {
                        tile_1: {
                            fieldId: 'total"revenue',
                            tableName: SQL_QUERY_MOCK_EXPLORER_NAME,
                            isSqlColumn: true,
                            fallbackType: DimensionType.NUMBER,
                        },
                    },
                },
            ],
            metrics: [],
            tableCalculations: [],
        };
        const composer = new SqlQueryComposer({
            ...baseArgs,
            columns: [{ name: 'total"revenue', type: DimensionType.NUMBER }],
            dashboardFilters,
            tileUuid: 'tile_1',
            pivotConfiguration: undefined,
        });

        expect(
            composer.getExplore().tables[SQL_QUERY_MOCK_EXPLORER_NAME]
                .dimensions['total"revenue'].sql,
        ).toBe('"total""revenue"');
        expect(composer.compile().query).toContain(
            '("total""revenue") > (100)',
        );
    });
});

describe('SqlQueryComposer Snowflake timestamps', () => {
    // SQL Runner, SQL charts and run_sql return timestamps as the warehouse does
    it('selects timestamp columns bare, without the UTC wrap', () => {
        const composer = new SqlQueryComposer({
            ...baseArgs,
            userSql: 'SELECT created_at FROM events',
            columns: [{ name: 'created_at', type: DimensionType.TIMESTAMP }],
            warehouseClient: {
                ...warehouseClientMock,
                getAdapterType: () => SupportedDbtAdapter.SNOWFLAKE,
            },
            pivotConfiguration: {
                indexColumn: [
                    { reference: 'created_at', type: VizIndexType.TIME },
                ],
                valuesColumns: [],
                groupByColumns: undefined,
                sortBy: undefined,
            },
        });
        const sql = composer.getSql({ columnLimit: 100 });
        expect(sql).toContain('created_at');
        expect(sql).not.toContain('CONVERT_TIMEZONE');
    });
});

describe('SqlQueryComposer date_range parameters', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    const period: DateRangeParameterValue = {
        operator: FilterOperator.IN_THE_PAST,
        values: [14],
        settings: { unitOfTime: UnitOfTime.days, completed: false },
    };
    const rangeArgs = {
        ...baseArgs,
        userSql:
            'SELECT * FROM sales WHERE day BETWEEN ${ld.parameters.period.start} AND ${lightdash.parameters.period.end} AND region = ${ld.parameters.region}',
        pivotConfiguration: undefined,
        parameters: { period, region: 'EU' },
    };

    it('substitutes the resolved dates and reports the range as its rule', () => {
        const composer = new SqlQueryComposer({
            ...rangeArgs,
            dateRangeContext: {
                parameterDefinitions: {
                    period: { label: 'Period', type: 'date_range' },
                    region: { label: 'Region' },
                },
                timezone: 'UTC',
                startOfWeek: WeekDay.MONDAY,
            },
        });
        expect(composer.getSql({ columnLimit: 100 })).toContain(
            "day BETWEEN CAST('2026-11-20' AS DATE) AND CAST('2026-12-04' AS DATE) AND region = 'EU'",
        );
        expect(composer.getMissingParameterReferences()).toEqual([]);
        expect(composer.getUsedParameters()).toEqual({
            period,
            region: 'EU',
        });
        expect(composer.getResolvedDateRanges()).toEqual({
            period: { start: '2026-11-20', end: '2026-12-04' },
        });
    });

    it('casts range ends to DATE when a response echoes them back', () => {
        const composer = new SqlQueryComposer({
            ...rangeArgs,
            parameters: {
                period,
                region: 'EU',
                'period.start': '2000-01-01',
                'period.end': '2000-01-02',
            },
            dateRangeContext: {
                parameterDefinitions: {
                    period: { label: 'Period', type: 'date_range' },
                    region: { label: 'Region' },
                },
                timezone: 'UTC',
                startOfWeek: WeekDay.MONDAY,
            },
        });
        expect(composer.getSql({ columnLimit: 100 })).toContain(
            "day BETWEEN CAST('2026-11-20' AS DATE) AND CAST('2026-12-04' AS DATE)",
        );
    });

    it('keeps an existing date parameter a quoted string', () => {
        const composer = new SqlQueryComposer({
            ...baseArgs,
            userSql: 'SELECT * FROM sales WHERE day >= ${ld.parameters.as_of}',
            pivotConfiguration: undefined,
            parameters: { as_of: '2026-01-01' },
            dateRangeContext: {
                parameterDefinitions: {
                    as_of: { label: 'As of', type: 'date' },
                },
                timezone: 'UTC',
                startOfWeek: WeekDay.MONDAY,
            },
        });
        expect(composer.getSql({ columnLimit: 100 })).toContain(
            "day >= '2026-01-01'",
        );
    });

    it('resolves against the given timezone', () => {
        const composer = new SqlQueryComposer({
            ...rangeArgs,
            dateRangeContext: {
                parameterDefinitions: {
                    period: { label: 'Period', type: 'date_range' },
                },
                timezone: 'Pacific/Kiritimati',
                startOfWeek: WeekDay.MONDAY,
            },
        });
        expect(composer.getSql({ columnLimit: 100 })).toContain(
            "BETWEEN CAST('2026-11-21' AS DATE) AND CAST('2026-12-05' AS DATE)",
        );
    });

    it.each([
        [WeekDay.MONDAY, '2026-11-30'],
        [WeekDay.SUNDAY, '2026-11-29'],
    ])(
        'starts weeks on the context week start, not the SQL engine default',
        (startOfWeek, weekStart) => {
            expect(
                SqlQueryComposer.resolveParameters(
                    {
                        period: {
                            operator: FilterOperator.IN_THE_CURRENT,
                            values: [1],
                            settings: { unitOfTime: UnitOfTime.weeks },
                        },
                    },
                    {
                        parameterDefinitions: {
                            period: { label: 'Period', type: 'date_range' },
                        },
                        timezone: 'UTC',
                        startOfWeek,
                    },
                    'SELECT ${ld.parameters.period.start}',
                ).parameters['period.start'],
            ).toBe(weekStart);
        },
    );

    it('leaves .start/.end missing on paths without a date range context', () => {
        const composer = new SqlQueryComposer({
            ...rangeArgs,
            dateRangeContext: null,
        });
        expect(composer.getMissingParameterReferences().sort()).toEqual([
            'period.end',
            'period.start',
        ]);
    });
});
