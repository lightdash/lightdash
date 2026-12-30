import {
    ApiConnectorType,
    FilterOperator,
    getApiSourceQueryIssues,
    getItemMap,
    ParameterError,
    SupportedDbtAdapter,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { ga4Integration } from '.';
import { compileLiveMetricQuery } from '../../explores/build';
import { buildLiveExplore } from '../../explores/definition';
import { compileGa4Query, GA4_EARLIEST_DATE } from './compile';
import { GA4_REPORT_EXPLORE } from './models';

const EXPLORE = 'ga4_report';

const buildExplore = (definition = GA4_REPORT_EXPLORE) =>
    buildLiveExplore({
        definition,
        exploreName: EXPLORE,
        label: 'Marketing site',
        connectionUuid: 'connection-uuid',
        integration: ApiConnectorType.GA4,
        baseVersion: 1,
        capabilities: ga4Integration.query.capabilities,
        warehouseSqlBuilder: warehouseSqlBuilderFromType(
            SupportedDbtAdapter.DUCKDB,
        ),
    });

/** The report with the fields a Refresh adds over stored `metadata`. */
const withMetadataFields = (property: unknown) => {
    const added = ga4Integration.model.extend?.({ property }).fields?.report;
    return {
        ...GA4_REPORT_EXPLORE,
        dimensions: [
            ...GA4_REPORT_EXPLORE.dimensions,
            ...(added?.dimensions ?? []),
        ],
        metrics: [...GA4_REPORT_EXPLORE.metrics, ...(added?.metrics ?? [])],
    };
};

const field = (name: string) => `${EXPLORE}_${name}`;

const rule = (
    name: string,
    operator: FilterOperator,
    values: unknown[] = [],
): FilterRule => ({
    id: `${name}-${operator}`,
    target: { fieldId: field(name) },
    operator,
    values,
});

const query = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
    exploreName: EXPLORE,
    dimensions: [field('session_default_channel_group')],
    metrics: [field('sessions')],
    filters: {},
    sorts: [],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

const compile = (metricQuery: MetricQuery, explore = buildExplore()) => {
    const compiled = compileGa4Query({
        explore,
        metricQuery,
        today: '2026-11-04',
    });
    return { ...compiled, request: JSON.parse(compiled.query) };
};

const compileLive = (metricQuery: MetricQuery, explore = buildExplore()) => {
    const compiled = compileLiveMetricQuery({
        explore,
        metricQuery,
        timezone: 'UTC',
        now: new Date('2026-11-04T12:00:00Z'),
    });
    return { ...compiled, request: JSON.parse(compiled.query) };
};

describe('GA4 semantic layer', () => {
    test('keeps its field ids stable', () => {
        expect(
            Object.keys(buildExplore().apiSource?.fields ?? {}),
        ).toMatchSnapshot();
    });
});

describe('compileGa4Query', () => {
    test('asks for the demographic dimensions by their GA4 names', () => {
        const { request } = compileLive(
            query({
                dimensions: [
                    field('user_age_bracket'),
                    field('user_gender'),
                    field('branding_interest'),
                    field('language'),
                ],
                metrics: [field('active_users')],
            }),
        );
        expect(request.dimensions).toEqual([
            { name: 'userAgeBracket' },
            { name: 'userGender' },
            { name: 'brandingInterest' },
            { name: 'language' },
        ]);
    });

    test('compiles a query into one runReport body', () => {
        const { request, fieldIdsByColumn, localSorts, requestLimit } =
            compileLive(
                query({
                    sorts: [{ fieldId: field('sessions'), descending: true }],
                }),
            );
        expect(request).toEqual({
            dateRanges: [{ startDate: '28daysAgo', endDate: '1daysAgo' }],
            dimensions: [{ name: 'sessionDefaultChannelGroup' }],
            metrics: [{ name: 'sessions' }],
            orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
        });
        expect(fieldIdsByColumn).toEqual({
            sessionDefaultChannelGroup: field('session_default_channel_group'),
            sessions: field('sessions'),
        });
        expect(localSorts).toEqual([]);
        expect(requestLimit).toBe(100);
    });

    test('sorts by a metric as a metric, whether or not it is selected', () => {
        const { request } = compile(
            query({
                metrics: [field('sessions')],
                sorts: [{ fieldId: field('total_users'), descending: true }],
            }),
        );
        expect(request.orderBys).toEqual([
            { metric: { metricName: 'totalUsers' }, desc: true },
        ]);
    });

    test("refuses a sort on a metric the query doesn't select, before any call", () => {
        const explore = buildExplore();
        expect(
            getApiSourceQueryIssues(
                explore.apiSource!,
                query({
                    sorts: [
                        { fieldId: field('total_users'), descending: true },
                    ],
                }),
                { itemsMap: getItemMap(explore) },
            ).map(({ code, fieldId }) => [code, fieldId]),
        ).toEqual([['live_source.refused.sort', field('total_users')]]);
    });

    test('sends the date filter as the date range', () => {
        const { request } = compile(
            query({
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            rule('date', FilterOperator.IN_BETWEEN, [
                                '2026-10-01',
                                '2026-10-31',
                            ]),
                        ],
                    },
                },
            }),
        );
        expect(request.dateRanges).toEqual([
            { startDate: '2026-10-01', endDate: '2026-10-31' },
        ]);
        expect(request.dimensionFilter).toBeUndefined();
    });

    test('compiles AND, OR and negated dimension filters', () => {
        const { request } = compile(
            query({
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            rule('country', FilterOperator.EQUALS, [
                                'GB',
                                'US',
                            ]),
                            {
                                id: 'either',
                                or: [
                                    rule(
                                        'page_path',
                                        FilterOperator.STARTS_WITH,
                                        ['/docs'],
                                    ),
                                    rule(
                                        'session_source',
                                        FilterOperator.NOT_EQUALS,
                                        ['google'],
                                    ),
                                ],
                            },
                            rule('session_medium', FilterOperator.NOT_NULL),
                        ],
                    },
                },
            }),
        );
        expect(request.dimensionFilter).toEqual({
            andGroup: {
                expressions: [
                    {
                        filter: {
                            fieldName: 'country',
                            inListFilter: {
                                values: ['GB', 'US'],
                                caseSensitive: true,
                            },
                        },
                    },
                    {
                        orGroup: {
                            expressions: [
                                {
                                    filter: {
                                        fieldName: 'pagePath',
                                        stringFilter: {
                                            matchType: 'BEGINS_WITH',
                                            value: '/docs',
                                            caseSensitive: true,
                                        },
                                    },
                                },
                                {
                                    notExpression: {
                                        filter: {
                                            fieldName: 'sessionSource',
                                            stringFilter: {
                                                matchType: 'EXACT',
                                                value: 'google',
                                                caseSensitive: true,
                                            },
                                        },
                                    },
                                },
                            ],
                        },
                    },
                    {
                        notExpression: {
                            filter: {
                                fieldName: 'sessionMedium',
                                emptyFilter: {},
                            },
                        },
                    },
                ],
            },
        });
    });

    test('skips filters without values, as warehouse queries do', () => {
        const { request } = compile(
            query({
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [rule('country', FilterOperator.EQUALS, [])],
                    },
                },
            }),
        );
        expect(request.dimensionFilter).toBeUndefined();
    });

    test('compiles metric filters as a metricFilter', () => {
        const { request } = compile(
            query({
                filters: {
                    metrics: {
                        id: 'metrics',
                        and: [
                            rule(
                                'sessions',
                                FilterOperator.GREATER_THAN,
                                [100],
                            ),
                            rule('sessions', FilterOperator.IN_BETWEEN, [1, 5]),
                        ],
                    },
                },
            }),
        );
        expect(request.metricFilter).toEqual({
            andGroup: {
                expressions: [
                    {
                        filter: {
                            fieldName: 'sessions',
                            numericFilter: {
                                operation: 'GREATER_THAN',
                                value: { doubleValue: 100 },
                            },
                        },
                    },
                    {
                        filter: {
                            fieldName: 'sessions',
                            betweenFilter: {
                                fromValue: { doubleValue: 1 },
                                toValue: { doubleValue: 5 },
                            },
                        },
                    },
                ],
            },
        });
    });

    test('asks for a metric it drops when the query has none', () => {
        const { request, fieldIdsByColumn } = compileLive(
            query({ metrics: [], sorts: [] }),
        );
        expect(request.metrics).toEqual([{ name: 'eventCount' }]);
        expect(fieldIdsByColumn).toEqual({
            sessionDefaultChannelGroup: field('session_default_channel_group'),
        });
    });

    test('maps custom fields to the column names the connector returns', () => {
        const explore = buildExplore(
            withMetadataFields({
                dimensions: [
                    {
                        apiName: 'customEvent:plan_type',
                        uiName: 'Plan type',
                        customDefinition: true,
                    },
                ],
            }),
        );
        const { request, fieldIdsByColumn } = compileLive(
            query({ dimensions: [field('custom_event_plan_type')] }),
            explore,
        );
        expect(request.dimensions).toEqual([{ name: 'customEvent:plan_type' }]);
        expect(fieldIdsByColumn.customEvent_plan_type).toBe(
            field('custom_event_plan_type'),
        );
    });
});

describe('compileGa4Query dates', () => {
    const dateRangesFor = (dateRule: FilterRule) =>
        compile(
            query({
                filters: { dimensions: { id: 'root', and: [dateRule] } },
            }),
        ).request.dateRanges;

    test.each([
        [
            {
                ...rule('date', FilterOperator.IN_THE_CURRENT, [1]),
                settings: { unitOfTime: 'months' },
            },
            { startDate: '2026-11-01', endDate: 'today' },
        ],
        [
            {
                ...rule('date', FilterOperator.IN_THE_CURRENT, [1]),
                settings: { unitOfTime: 'weeks' },
            },
            { startDate: '2026-11-02', endDate: 'today' },
        ],
        [
            rule('date', FilterOperator.GREATER_THAN, ['2026-10-01']),
            { startDate: '2026-10-02', endDate: 'today' },
        ],
        [
            rule('date', FilterOperator.GREATER_THAN_OR_EQUAL, ['2026-10-01']),
            { startDate: '2026-10-01', endDate: 'today' },
        ],
        [
            rule('date', FilterOperator.LESS_THAN, ['2026-10-01']),
            { startDate: GA4_EARLIEST_DATE, endDate: '2026-09-30' },
        ],
        [
            {
                ...rule('date', FilterOperator.NOT_IN_THE_PAST, [7]),
                settings: { unitOfTime: 'days', completed: false },
            },
            { startDate: GA4_EARLIEST_DATE, endDate: '8daysAgo' },
        ],
    ])('compiles %j to one date range', (dateRule, dateRange) => {
        expect(dateRangesFor(dateRule)).toEqual([dateRange]);
    });

    test('groups by week, month and year of the date and reads them as dates', () => {
        const { request, periodColumns, fieldIdsByColumn } = compileLive(
            query({
                dimensions: [
                    field('date_week'),
                    field('date_month'),
                    field('date_year'),
                ],
            }),
        );
        expect(request.dimensions).toEqual([
            { name: 'isoYearIsoWeek' },
            { name: 'yearMonth' },
            { name: 'year' },
        ]);
        expect(periodColumns).toEqual({
            isoYearIsoWeek: 'iso_week',
            yearMonth: 'year_month',
            year: 'year',
        });
        expect(fieldIdsByColumn.yearMonth).toBe(field('date_month'));
    });

    // 28 days before 4 Nov is 7 Oct
    test.each([
        [[], { startDate: '28daysAgo', endDate: '1daysAgo' }],
        [['date'], { startDate: '28daysAgo', endDate: '1daysAgo' }],
        [['date_week'], { startDate: '28daysAgo', endDate: '1daysAgo' }],
        [['date_month'], { startDate: '2026-10-01', endDate: '1daysAgo' }],
        [['date_year'], { startDate: '2026-10-01', endDate: '1daysAgo' }],
    ])(
        'without a date filter, grouped by %j, reads from the 1st of the month only by month or year',
        (dimensions, dateRange) => {
            expect(
                compile(query({ dimensions: dimensions.map(field) })).request
                    .dateRanges,
            ).toEqual([dateRange]);
        },
    );

    test.each([
        [
            'a month',
            ['2026-10-01', '2026-10-31'],
            { startDate: '2026-10-01', endDate: '2026-10-31' },
        ],
        [
            'a year',
            ['2025-01-01', '2025-12-31'],
            { startDate: '2025-01-01', endDate: '2025-12-31' },
        ],
    ])(
        'reads exactly %s filtered on Date while grouped by month and year',
        (_, values, dateRange) => {
            expect(
                compile(
                    query({
                        dimensions: [field('date_month'), field('date_year')],
                        filters: {
                            dimensions: {
                                id: 'root',
                                and: [
                                    rule(
                                        'date',
                                        FilterOperator.IN_BETWEEN,
                                        values,
                                    ),
                                ],
                            },
                        },
                    }),
                ).request.dateRanges,
            ).toEqual([dateRange]);
        },
    );

    test.each(['date_month', 'date_year'])(
        'refuses a filter on %s before calling, pointing at Date',
        (name) => {
            expect(
                getApiSourceQueryIssues(
                    buildExplore().apiSource!,
                    query({
                        dimensions: [field(name)],
                        filters: {
                            dimensions: {
                                id: 'root',
                                and: [
                                    rule(name, FilterOperator.EQUALS, [
                                        '2026-10-01',
                                    ]),
                                ],
                            },
                        },
                    }),
                ),
            ).toEqual([
                expect.objectContaining({
                    code: 'live_source.refused.filter_operator',
                    fieldId: field(name),
                }),
            ]);
        },
    );
});

describe('GA4 metadata fields', () => {
    test('adds custom fields and key events, but not standard fields', () => {
        const definition = withMetadataFields({
            dimensions: [
                { apiName: 'country', uiName: 'Country' },
                {
                    apiName: 'customUser:tier',
                    uiName: ' Tier ',
                    customDefinition: true,
                },
                // Reads like a declared column: kept, under a free key
                {
                    apiName: 'customEvent:plan',
                    uiName: 'Plan',
                    customDefinition: true,
                },
                {
                    apiName: 'customEvent:Plan',
                    uiName: 'Plan (legacy)',
                    customDefinition: true,
                },
            ],
            metrics: [
                {
                    apiName: 'keyEvents:purchase',
                    uiName: 'Key events (purchase)',
                },
                {
                    apiName: 'customEvent:value',
                    uiName: 'Value',
                    customDefinition: true,
                },
                { apiName: 'sessions', uiName: 'Sessions' },
            ],
        });
        expect(
            definition.dimensions
                .slice(GA4_REPORT_EXPLORE.dimensions.length)
                .map(({ name, apiName, label }) => ({ name, apiName, label })),
        ).toEqual([
            {
                name: 'custom_user_tier',
                apiName: 'customUser:tier',
                label: 'Tier',
            },
            {
                name: 'custom_event_plan',
                apiName: 'customEvent:plan',
                label: 'Plan',
            },
            {
                name: 'custom_event_plan_2',
                apiName: 'customEvent:Plan',
                label: 'Plan (legacy)',
            },
        ]);
        expect(
            definition.metrics
                .slice(GA4_REPORT_EXPLORE.metrics.length)
                .map(({ name, type, aggregation }) => ({
                    name,
                    type,
                    aggregation,
                })),
        ).toEqual([
            {
                name: 'key_events_purchase',
                type: 'number',
                aggregation: { aggregation: 'non_additive' },
            },
            {
                name: 'custom_event_value',
                type: 'number',
                aggregation: { aggregation: 'non_additive' },
            },
        ]);
    });

    test('hints at the safe default rules of custom definitions', () => {
        const definition = withMetadataFields({
            dimensions: [
                { apiName: 'customUser:tier', customDefinition: true },
            ],
            metrics: [{ apiName: 'customEvent:value', customDefinition: true }],
        });
        expect(definition.dimensions.at(-1)?.aiHint).toMatch(/scope/);
        expect(definition.metrics.at(-1)?.aiHint).toMatch(/do not sum/);
    });

    test('adds no fields when metadata is unreadable', () => {
        expect(withMetadataFields('nope')).toEqual(GA4_REPORT_EXPLORE);
    });
});
