import {
    DimensionType,
    FieldType,
    FilterOperator,
    MetricType,
    QueryExecutionContext,
    TimeFrames,
    type FilterRule,
    type ItemsMap,
    type MetricQuery,
} from '@lightdash/common';
import {
    BailReason,
    classifyReuse,
    EXACT_REPEAT,
    normalizeQuery,
    ReuseStep,
    type NormalizedQuery,
} from './classify';

const dimension = (name: string, extra: Record<string, unknown> = {}) => ({
    fieldType: FieldType.DIMENSION,
    type: DimensionType.STRING,
    name,
    label: name,
    table: 'orders',
    tableLabel: 'Orders',
    sql: '',
    hidden: false,
    ...extra,
});

const metric = (name: string, type: MetricType) => ({
    fieldType: FieldType.METRIC,
    type,
    name,
    label: name,
    table: 'orders',
    tableLabel: 'Orders',
    sql: '',
    hidden: false,
});

const fields = {
    orders_status: dimension('status'),
    orders_country: dimension('country'),
    orders_created_day: dimension('created_day', {
        type: DimensionType.DATE,
        timeInterval: TimeFrames.DAY,
        timeIntervalBaseDimensionName: 'created',
    }),
    orders_created_week: dimension('created_week', {
        type: DimensionType.DATE,
        timeInterval: TimeFrames.WEEK,
        timeIntervalBaseDimensionName: 'created',
    }),
    orders_created_month: dimension('created_month', {
        type: DimensionType.DATE,
        timeInterval: TimeFrames.MONTH,
        timeIntervalBaseDimensionName: 'created',
    }),
    orders_revenue: metric('revenue', MetricType.SUM),
    orders_count: metric('count', MetricType.COUNT),
    orders_average: metric('average', MetricType.AVERAGE),
    orders_customers: metric('customers', MetricType.COUNT_DISTINCT),
} as unknown as ItemsMap;

const baseQuery: MetricQuery = {
    exploreName: 'orders',
    dimensions: ['orders_status', 'orders_country'],
    metrics: ['orders_revenue', 'orders_count'],
    filters: {},
    sorts: [{ fieldId: 'orders_revenue', descending: true }],
    limit: 500,
    tableCalculations: [],
};

const rule = (
    fieldId: string,
    operator: FilterOperator,
    values: unknown[],
    id = 'id',
): FilterRule => ({ id, target: { fieldId }, operator, values });

const build = (
    overrides: Partial<MetricQuery> = {},
    extra: {
        totalRowCount?: number | null;
        context?: string;
        isPivoted?: boolean;
        usedParameters?: unknown;
    } = {},
): NormalizedQuery => {
    const query = normalizeQuery({
        metricQuery: { ...baseQuery, ...overrides },
        fields,
        usedParameters: extra.usedParameters ?? {},
        dateZoom: null,
        isPivoted: extra.isPivoted ?? false,
        context: extra.context ?? QueryExecutionContext.EXPLORE,
        totalRowCount:
            extra.totalRowCount === undefined ? 40 : extra.totalRowCount,
    });
    if (!query) throw new Error('Query did not normalize');
    return query;
};

const statusIsCompleted = rule('orders_status', FilterOperator.EQUALS, [
    'completed',
]);

describe('classifyReuse', () => {
    it('recognises an exact repeat', () => {
        expect(classifyReuse(build(), build())).toEqual({
            derivable: true,
            rule: EXACT_REPEAT,
            steps: [],
        });
    });

    it('serves a sort change from a complete result', () => {
        const child = build({
            sorts: [{ fieldId: 'orders_revenue', descending: false }],
        });
        expect(classifyReuse(build(), child)).toEqual({
            derivable: true,
            rule: ReuseStep.SORT,
            steps: [ReuseStep.SORT],
        });
    });

    it('refuses a sort change on a truncated result', () => {
        const parent = build({}, { totalRowCount: 500 });
        const child = build({
            sorts: [{ fieldId: 'orders_revenue', descending: false }],
        });
        expect(classifyReuse(parent, child)).toEqual({
            derivable: false,
            reason: BailReason.PARENT_TRUNCATED,
        });
    });

    it('serves a lower limit from a truncated result', () => {
        const parent = build({}, { totalRowCount: 500 });
        expect(classifyReuse(parent, build({ limit: 100 }))).toEqual({
            derivable: true,
            rule: ReuseStep.LIMIT,
            steps: [ReuseStep.LIMIT],
        });
    });

    it('ignores a limit that the complete result already fits in', () => {
        expect(classifyReuse(build(), build({ limit: 100 }))).toMatchObject({
            rule: EXACT_REPEAT,
        });
    });

    it('serves a query that drops a metric', () => {
        const child = build({ metrics: ['orders_revenue'] });
        expect(classifyReuse(build(), child)).toMatchObject({
            rule: ReuseStep.PROJECTION,
        });
    });

    it('serves an added filter on a selected dimension', () => {
        const child = build({
            filters: { dimensions: { id: 'g', and: [statusIsCompleted] } },
        });
        expect(classifyReuse(build(), child)).toMatchObject({
            rule: ReuseStep.FILTER,
            steps: [ReuseStep.FILTER],
        });
    });

    it('ignores filter ids when comparing filters', () => {
        const withId = (id: string) =>
            build({
                filters: {
                    dimensions: {
                        id,
                        and: [{ ...statusIsCompleted, id }],
                    },
                },
            });
        expect(classifyReuse(withId('a'), withId('b'))).toMatchObject({
            rule: EXACT_REPEAT,
        });
    });

    it('refuses an added filter on a dimension the result lacks', () => {
        const child = build({
            filters: {
                dimensions: {
                    id: 'g',
                    and: [
                        rule(
                            'orders_created_day',
                            FilterOperator.IN_THE_PAST,
                            [7],
                        ),
                    ],
                },
            },
        });
        expect(classifyReuse(build(), child)).toEqual({
            derivable: false,
            reason: BailReason.FILTER_NOT_NARROWER,
        });
    });

    it('serves a filter that keeps a subset of the selected values', () => {
        const filterOn = (values: string[]) =>
            build({
                filters: {
                    dimensions: {
                        id: 'g',
                        and: [
                            rule(
                                'orders_status',
                                FilterOperator.EQUALS,
                                values,
                            ),
                        ],
                    },
                },
            });
        expect(
            classifyReuse(
                filterOn(['completed', 'shipped']),
                filterOn(['completed']),
            ),
        ).toMatchObject({ rule: ReuseStep.FILTER });
        expect(
            classifyReuse(
                filterOn(['completed']),
                filterOn(['completed', 'shipped']),
            ),
        ).toEqual({
            derivable: false,
            reason: BailReason.FILTER_NOT_NARROWER,
        });
    });

    it('refuses a removed filter', () => {
        const parent = build({
            filters: { dimensions: { id: 'g', and: [statusIsCompleted] } },
        });
        expect(classifyReuse(parent, build())).toEqual({
            derivable: false,
            reason: BailReason.FILTER_NOT_NARROWER,
        });
    });

    it('rolls up additive metrics to fewer dimensions', () => {
        const child = build({ dimensions: ['orders_status'] });
        expect(classifyReuse(build(), child)).toMatchObject({
            rule: ReuseStep.REAGGREGATE,
        });
    });

    it('refuses to roll up a distinct count', () => {
        const metrics = ['orders_customers'];
        expect(
            classifyReuse(
                build({ metrics }),
                build({ metrics, dimensions: ['orders_status'] }),
            ),
        ).toEqual({
            derivable: false,
            reason: BailReason.NON_ADDITIVE_METRIC,
        });
    });

    it('reports an average as recoverable by decomposition', () => {
        const metrics = ['orders_average'];
        expect(
            classifyReuse(
                build({ metrics }),
                build({ metrics, dimensions: ['orders_status'] }),
            ),
        ).toEqual({
            derivable: false,
            reason: BailReason.DECOMPOSABLE_METRIC,
        });
    });

    it('filters a non-additive metric without rolling it up', () => {
        const metrics = ['orders_customers'];
        const child = build({
            metrics,
            filters: { dimensions: { id: 'g', and: [statusIsCompleted] } },
        });
        expect(classifyReuse(build({ metrics }), child)).toMatchObject({
            rule: ReuseStep.FILTER,
        });
    });

    it('derives a month from a day', () => {
        const parent = build({ dimensions: ['orders_created_day'] });
        const child = build({ dimensions: ['orders_created_month'] });
        expect(classifyReuse(parent, child)).toMatchObject({
            rule: ReuseStep.TIME_GRAIN,
            steps: [ReuseStep.REAGGREGATE, ReuseStep.TIME_GRAIN],
        });
    });

    it('refuses to derive a month from a week or a day from a month', () => {
        const day = build({ dimensions: ['orders_created_day'] });
        const week = build({ dimensions: ['orders_created_week'] });
        const month = build({ dimensions: ['orders_created_month'] });
        expect(classifyReuse(week, month)).toEqual({
            derivable: false,
            reason: BailReason.DIMENSION_NOT_IN_PARENT,
        });
        expect(classifyReuse(month, day)).toEqual({
            derivable: false,
            reason: BailReason.DIMENSION_NOT_IN_PARENT,
        });
    });

    it('serves a total from the grouped result', () => {
        const total = build(
            {},
            { context: QueryExecutionContext.CALCULATE_TOTAL },
        );
        expect(classifyReuse(build(), total)).toMatchObject({
            rule: ReuseStep.TOTAL,
        });
    });

    it('refuses a rollup when the parent filtered on a metric', () => {
        const filters = {
            metrics: {
                id: 'g',
                and: [
                    rule('orders_revenue', FilterOperator.GREATER_THAN, [100]),
                ],
            },
        };
        expect(
            classifyReuse(
                build({ filters }),
                build({ filters, dimensions: ['orders_status'] }),
            ),
        ).toEqual({
            derivable: false,
            reason: BailReason.PARENT_POST_AGGREGATION_FILTER,
        });
    });

    it('recomputes table calculations when the rows under them change', () => {
        const tableCalculations = [
            { name: 'share', displayName: 'Share', sql: '1' },
        ];
        const child = build({
            tableCalculations,
            filters: { dimensions: { id: 'g', and: [statusIsCompleted] } },
        });
        expect(
            classifyReuse(build({ tableCalculations }), child),
        ).toMatchObject({
            steps: [ReuseStep.TABLE_CALC, ReuseStep.FILTER],
        });
    });

    it('refuses pivoted queries, new metrics and changed parameters', () => {
        expect(
            classifyReuse(build(), build({}, { isPivoted: true })),
        ).toMatchObject({ reason: BailReason.PIVOTED });
        expect(
            classifyReuse(
                build({ metrics: ['orders_revenue'] }),
                build({ metrics: ['orders_revenue', 'orders_count'] }),
            ),
        ).toMatchObject({ reason: BailReason.METRIC_NOT_IN_PARENT });
        expect(
            classifyReuse(
                build(),
                build({}, { usedParameters: { region: 'emea' } }),
            ),
        ).toMatchObject({ reason: BailReason.CONTEXT_CHANGED });
    });
});
