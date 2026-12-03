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
import { searchConsoleIntegration } from '.';
import { compileLiveMetricQuery } from '../../explores/build';
import { buildLiveExplore } from '../../explores/definition';
import { escapeRe2 } from '../../query/escapeRe2';
import {
    compileSearchConsoleQuery,
    getSearchConsoleEarliestDate,
} from './compile';
import { SEARCH_CONSOLE_PERFORMANCE_EXPLORE } from './models';

const EXPLORE = 'search_console_performance';
const MAX_ROWS = 99_999;

const explore = buildLiveExplore({
    definition: SEARCH_CONSOLE_PERFORMANCE_EXPLORE,
    exploreName: EXPLORE,
    label: 'lightdash.com',
    connectionUuid: 'connection-uuid',
    integration: ApiConnectorType.SEARCH_CONSOLE,
    baseVersion: 1,
    capabilities: searchConsoleIntegration.query.capabilities,
    warehouseSqlBuilder: warehouseSqlBuilderFromType(
        SupportedDbtAdapter.DUCKDB,
    ),
});

const field = (name: string) => `${EXPLORE}_${name}`;

const rule = (
    name: string,
    operator: FilterOperator,
    values: unknown[],
): FilterRule => ({
    id: `${name}-${operator}`,
    target: { fieldId: field(name) },
    operator,
    values,
});

const query = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
    exploreName: EXPLORE,
    dimensions: [field('query')],
    metrics: [field('clicks'), field('ctr')],
    filters: {},
    sorts: [{ fieldId: field('clicks'), descending: true }],
    limit: 10,
    tableCalculations: [],
    ...overrides,
});

const compile = (metricQuery: MetricQuery) => {
    const compiled = compileSearchConsoleQuery({
        explore,
        metricQuery,
        today: '2026-11-04',
        maxRows: MAX_ROWS,
    });
    return { ...compiled, request: JSON.parse(compiled.query) };
};

const compileLive = (metricQuery: MetricQuery) => {
    const compiled = compileLiveMetricQuery({
        explore,
        metricQuery,
        timezone: 'UTC',
        now: new Date('2026-11-04T12:00:00Z'),
    });
    return { ...compiled, request: JSON.parse(compiled.query) };
};

describe('Search Console semantic layer', () => {
    test('keeps its field ids stable', () => {
        expect(Object.keys(explore.apiSource?.fields ?? {})).toMatchSnapshot();
    });
});

describe('compileSearchConsoleQuery', () => {
    test('compiles a top-queries question into one request in API order', () => {
        const { request, fieldIdsByColumn, localSorts, requestLimit, limit } =
            compileLive(query());
        expect(request).toEqual({
            startDate: '2026-10-07',
            endDate: '2026-11-03',
            dimensions: ['query'],
            rowLimit: 10,
        });
        expect(fieldIdsByColumn).toEqual({
            query: field('query'),
            clicks: field('clicks'),
            ctr: field('ctr'),
        });
        expect(localSorts).toEqual([]);
        expect([requestLimit, limit]).toEqual([10, 10]);
    });

    test('fetches every row and sorts locally when ordered by anything but clicks', () => {
        const sorts = [{ fieldId: field('ctr'), descending: true }];
        const { request, localSorts, requestLimit, limit } = compileLive(
            query({ sorts }),
        );
        expect(request.rowLimit).toBe(MAX_ROWS);
        // Named if the read runs past the pages one query may read
        expect(request.sortedBy).toBe('Click-through rate');
        expect(localSorts).toEqual(sorts);
        expect([requestLimit, limit]).toEqual([MAX_ROWS, 10]);
    });

    test('sorts locally by clicks when grouping by date, which the API returns by date', () => {
        const sorts = [{ fieldId: field('clicks'), descending: true }];
        const { request, localSorts, requestLimit, limit } = compileLive(
            query({ dimensions: [field('date')], sorts }),
        );
        expect(request.rowLimit).toBe(MAX_ROWS);
        expect(localSorts).toEqual(sorts);
        expect([requestLimit, limit]).toEqual([MAX_ROWS, 10]);
    });

    test('sends the date filter as dates and the rest as one AND group', () => {
        const { request } = compile(
            query({
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            rule('date', FilterOperator.IN_THE_PAST, [7]),
                            rule('page', FilterOperator.INCLUDE, ['/docs']),
                            rule('country', FilterOperator.NOT_EQUALS, [
                                'usa',
                                'gbr',
                            ]),
                        ],
                    },
                },
            }),
        );
        expect(request.startDate).toBe('2026-10-28');
        expect(request.endDate).toBe('2026-11-04');
        expect(request.dimensionFilterGroups).toEqual([
            {
                groupType: 'and',
                filters: [
                    {
                        dimension: 'page',
                        operator: 'contains',
                        expression: '/docs',
                    },
                    {
                        dimension: 'country',
                        operator: 'notEquals',
                        expression: 'usa',
                    },
                    {
                        dimension: 'country',
                        operator: 'notEquals',
                        expression: 'gbr',
                    },
                ],
            },
        ]);
    });

    test('drops "is not null", which every Search Console value meets', () => {
        const { request } = compile(
            query({
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [rule('device', FilterOperator.NOT_NULL, [])],
                    },
                },
            }),
        );
        expect(request.dimensionFilterGroups).toBeUndefined();
    });
    const filtersFor = (...rules: FilterRule[]) =>
        compile(query({ filters: { dimensions: { id: 'root', and: rules } } }))
            .request.dimensionFilterGroups[0].filters;

    test.each([
        [FilterOperator.STARTS_WITH, ['/blog'], 'includingRegex', '^/blog'],
        [FilterOperator.ENDS_WITH, ['.html'], 'includingRegex', '\\.html$'],
        [
            FilterOperator.STARTS_WITH,
            ['/blog', '/docs'],
            'includingRegex',
            '^(/blog|/docs)',
        ],
        [FilterOperator.ENDS_WITH, ['/a', '/b'], 'includingRegex', '(/a|/b)$'],
        [FilterOperator.EQUALS, ['a', 'b'], 'includingRegex', '^(a|b)$'],
        [FilterOperator.INCLUDE, ['a', 'b'], 'includingRegex', '(a|b)'],
        [FilterOperator.EQUALS, ['a.b'], 'equals', 'a.b'],
        [FilterOperator.INCLUDE, ['a.b'], 'contains', 'a.b'],
    ])(
        'compiles %s %j to %s %s',
        (operator, values, apiOperator, expression) => {
            expect(filtersFor(rule('page', operator, values))).toEqual([
                { dimension: 'page', operator: apiOperator, expression },
            ]);
        },
    );

    test('ANDs several negative values as separate filters', () => {
        expect(
            filtersFor(rule('query', FilterOperator.NOT_EQUALS, ['a', 'b'])),
        ).toEqual([
            { dimension: 'query', operator: 'notEquals', expression: 'a' },
            { dimension: 'query', operator: 'notEquals', expression: 'b' },
        ]);
    });

    test('escapes RE2 metacharacters so values match literally', () => {
        expect(escapeRe2('a.b?c(d|e)')).toBe('a\\.b\\?c\\(d\\|e\\)');
        expect(escapeRe2('[x]{1}^$*+\\')).toBe(
            '\\[x\\]\\{1\\}\\^\\$\\*\\+\\\\',
        );
        expect(
            filtersFor(
                rule('query', FilterOperator.EQUALS, ['what is a.b?', 'x|y']),
            ),
        ).toEqual([
            {
                dimension: 'query',
                operator: 'includingRegex',
                expression: '^(what is a\\.b\\?|x\\|y)$',
            },
        ]);
    });

    test.each([
        [FilterOperator.GREATER_THAN, '2026-10-02', '2026-11-04'],
        [FilterOperator.GREATER_THAN_OR_EQUAL, '2026-10-01', '2026-11-04'],
        [FilterOperator.LESS_THAN, '2025-07-04', '2026-09-30'],
        [FilterOperator.LESS_THAN_OR_EQUAL, '2025-07-04', '2026-10-01'],
    ])(
        'fills the open side of "%s" with today or the earliest retained day',
        (operator, startDate, endDate) => {
            const { request } = compile(
                query({
                    filters: {
                        dimensions: {
                            id: 'root',
                            and: [rule('date', operator, ['2026-10-01'])],
                        },
                    },
                }),
            );
            expect(request).toMatchObject({ startDate, endDate });
        },
    );

    test.each([
        [FilterOperator.GREATER_THAN_OR_EQUAL, '2026-12-01'],
        [FilterOperator.LESS_THAN, '2025-01-01'],
    ])(
        'refuses "%s" %s, which leaves no day to read, with the range it has',
        (operator, date) => {
            expect(() =>
                compile(
                    query({
                        filters: {
                            dimensions: {
                                id: 'root',
                                and: [rule('date', operator, [date])],
                            },
                        },
                    }),
                ),
            ).toThrow(
                'Search Console has data from 2025-07-04 to 2026-11-04. Pick a date in that range.',
            );
        },
    );
});

describe('Search Console field kinds', () => {
    it('refuses a metric used as a dimension and a dimension filter, before any call', () => {
        expect(
            getApiSourceQueryIssues(
                explore.apiSource!,
                query({
                    dimensions: [field('clicks')],
                    metrics: [field('impressions')],
                    sorts: [],
                    filters: {
                        dimensions: {
                            id: 'root',
                            and: [
                                rule('ctr', FilterOperator.GREATER_THAN, [0.1]),
                            ],
                        },
                    },
                }),
                { itemsMap: getItemMap(explore) },
            )
                .filter(({ code }) => code === 'live_source.refused.field_kind')
                .map(({ fieldId }) => fieldId),
        ).toEqual([field('clicks'), field('ctr')]);
    });
});

describe('getSearchConsoleEarliestDate', () => {
    test('goes back 16 months', () => {
        expect(getSearchConsoleEarliestDate('2026-11-04')).toBe('2025-07-04');
    });

    test('keeps to the last day of a shorter month', () => {
        expect(getSearchConsoleEarliestDate('2026-06-30')).toBe('2025-02-28');
        expect(getSearchConsoleEarliestDate('2027-06-29')).toBe('2026-02-28');
        expect(getSearchConsoleEarliestDate('2025-06-29')).toBe('2024-02-29');
    });
});

describe('Search Console search type and appearance', () => {
    const typeFilter = (operator: FilterOperator, values: unknown[]) => ({
        dimensions: {
            id: 'root',
            and: [rule('search_type', operator, values)],
        },
    });

    test('reads a search type filter as the request type, not a dimension', () => {
        const { request } = compile(
            query({
                dimensions: [field('query'), field('search_type')],
                filters: typeFilter(FilterOperator.EQUALS, ['image']),
            }),
        );
        expect(request.type).toBe('image');
        expect(request.dimensions).toEqual(['query']);
        expect(request.dimensionFilterGroups).toBeUndefined();
    });

    test('leaves the type to Google, which reads web, without a filter', () => {
        const { request } = compile(
            query({ dimensions: [field('search_type')] }),
        );
        expect(request.type).toBeUndefined();
        expect(request.dimensions).toEqual([]);
    });

    test.each([
        ['two values', FilterOperator.EQUALS, ['web', 'image']],
        ['an unknown type', FilterOperator.EQUALS, ['discover']],
        ['another operator', FilterOperator.NOT_EQUALS, ['web']],
    ])('refuses a search type filter with %s', (_, operator, values) => {
        expect(() =>
            compile(query({ filters: typeFilter(operator, values) })),
        ).toThrow(
            'Search Console reads one search type per query: filter Search type to equal one of web, image, video or news.',
        );
    });

    test('sends search appearance as its API dimension', () => {
        const { request } = compile(
            query({ dimensions: [field('search_appearance')] }),
        );
        expect(request.dimensions).toEqual(['searchAppearance']);
    });

    test('refuses search appearance with another dimension, but not with a filter', () => {
        const issuesOf = (metricQuery: MetricQuery) =>
            getApiSourceQueryIssues(explore.apiSource!, metricQuery, {
                itemsMap: getItemMap(explore),
            });
        expect(
            issuesOf(
                query({
                    dimensions: [field('search_appearance'), field('page')],
                    sorts: [],
                }),
            ),
        ).not.toEqual([]);
        expect(
            issuesOf(
                query({
                    dimensions: [field('search_appearance')],
                    filters: {
                        dimensions: {
                            id: 'root',
                            and: [
                                rule('country', FilterOperator.EQUALS, ['usa']),
                            ],
                        },
                    },
                    sorts: [],
                }),
            ),
        ).toEqual([]);
    });
});
