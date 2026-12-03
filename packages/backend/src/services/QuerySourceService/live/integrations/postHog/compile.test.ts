import {
    ApiConnectorType,
    CustomDimensionType,
    DimensionType,
    FilterOperator,
    MetricType,
    ParameterError,
    SupportedDbtAdapter,
    TimeFrames,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { postHogIntegration } from '.';
import { compileLiveMetricQuery } from '../../explores/build';
import { buildLiveExplore } from '../../explores/definition';
import { POSTHOG_MAX_SCANNED_PROPERTIES } from './catalog';
import { compilePostHogQuery } from './compile';
import { POSTHOG_EVENTS_EXPLORE, withPostHogPropertyFields } from './models';

const EXPLORE = 'posthog_events';
const warehouseSqlBuilder = warehouseSqlBuilderFromType(
    SupportedDbtAdapter.CLICKHOUSE,
);

const buildExplore = (definition = POSTHOG_EVENTS_EXPLORE) =>
    buildLiveExplore({
        definition,
        exploreName: EXPLORE,
        label: 'Product',
        connectionUuid: 'connection-uuid',
        integration: ApiConnectorType.POSTHOG,
        baseVersion: 1,
        capabilities: postHogIntegration.query.capabilities,
        warehouseSqlBuilder,
    });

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
    dimensions: [field('week'), field('browser')],
    metrics: [field('unique_users'), field('event_count')],
    filters: {},
    sorts: [{ fieldId: field('unique_users'), descending: true }],
    limit: 20,
    tableCalculations: [],
    ...overrides,
});

const compile = (metricQuery: MetricQuery, explore = buildExplore()) =>
    compilePostHogQuery({
        explore,
        metricQuery,
        warehouseSqlBuilder,
        timezone: 'UTC',
    });

const compileLive = (metricQuery: MetricQuery, explore = buildExplore()) =>
    compileLiveMetricQuery({
        explore,
        metricQuery,
        timezone: 'UTC',
        now: new Date('2026-11-04T12:00:00Z'),
    });

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-04T12:00:00Z'));
});

afterEach(() => {
    vi.useRealTimers();
});

describe('PostHog semantic layer', () => {
    test('keeps its field ids stable', () => {
        expect(
            Object.keys(buildExplore().apiSource?.fields ?? {}),
        ).toMatchSnapshot();
    });
});

describe('compilePostHogQuery', () => {
    test('compiles one HogQL query, reading the last 30 days by default', () => {
        const { query: hogql, ...compiled } = compileLive(query());
        expect(hogql).toMatchSnapshot();
        expect(hogql).toContain(
            `(toDate("${EXPLORE}".timestamp)) >= ('2026-10-05')`,
        );
        expect(hogql).not.toContain('LIMIT');
        expect(compiled).toEqual({
            requestLimit: 20,
            limit: 20,
            fieldIdsByColumn: {
                c0: field('week'),
                c1: field('browser'),
                c2: field('unique_users'),
                c3: field('event_count'),
            },
            localSorts: [],
        });
    });

    test('uses the date filter instead of the default, even inside an OR', () => {
        const { query: hogql } = compile(
            query({
                filters: {
                    dimensions: {
                        id: 'root',
                        or: [
                            rule('date', FilterOperator.IN_BETWEEN, [
                                '2026-10-01',
                                '2026-10-31',
                            ]),
                            rule('event', FilterOperator.EQUALS, ['$pageview']),
                        ],
                    },
                },
            }),
        );
        expect(hogql).toContain(
            `(toDate("${EXPLORE}".timestamp)) >= ('2026-10-01')`,
        );
        expect(hogql).toContain(`("${EXPLORE}".event) IN ('$pageview')`);
        expect(hogql).not.toContain("'2026-10-05'");
    });

    test('keeps the default when the date filter is disabled', () => {
        const { query: hogql } = compile(
            query({
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            {
                                ...rule('date', FilterOperator.EQUALS, [
                                    '2026-10-01',
                                ]),
                                disabled: true,
                            },
                        ],
                    },
                },
            }),
        );
        expect(hogql).toContain("'2026-10-05'");
    });

    test.each(['week', 'month', 'timestamp'])(
        'uses a filter on %s instead of the default',
        (name) => {
            const { query: hogql } = compile(
                query({
                    filters: {
                        dimensions: {
                            id: 'root',
                            and: [
                                rule(name, FilterOperator.EQUALS, [
                                    '2026-10-12',
                                ]),
                            ],
                        },
                    },
                }),
            );
            expect(hogql).toContain('2026-10-12');
            expect(hogql).not.toContain("'2026-10-05'");
        },
    );

    test('keeps the default when the week is only checked for null', () => {
        const { query: hogql } = compile(
            query({
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [rule('week', FilterOperator.NOT_NULL)],
                    },
                },
            }),
        );
        expect(hogql).toContain("'2026-10-05'");
    });

    test('applies metric filters after aggregating and sorts by position', () => {
        const { query: hogql } = compile(
            query({
                filters: {
                    metrics: {
                        id: 'metrics',
                        and: [
                            rule(
                                'event_count',
                                FilterOperator.GREATER_THAN,
                                [5],
                            ),
                        ],
                    },
                },
                sorts: [
                    { fieldId: field('week'), descending: false },
                    { fieldId: field('event_count'), descending: true },
                ],
            }),
        );
        expect(hogql).toContain(`("${field('event_count')}") > (5)`);
        expect(hogql).toMatch(/\) AS live_query\nORDER BY c0 ASC, c3 DESC$/);
    });
});

describe('compilePostHogQuery with SQL features', () => {
    test('selects table calculations as columns of the HogQL query', () => {
        const { query: hogql, fieldIdsByColumn } = compileLive(
            query({
                tableCalculations: [
                    {
                        name: 'events_per_user',
                        displayName: 'Events per user',
                        sql: `\${${EXPLORE}.event_count} / \${${EXPLORE}.unique_users}`,
                    },
                ],
                sorts: [{ fieldId: 'events_per_user', descending: true }],
            }),
        );
        expect(fieldIdsByColumn.c4).toBe('events_per_user');
        expect(hogql).toContain('"events_per_user" AS c4');
        expect(hogql).toContain('ORDER BY c4 DESC');
    });

    test('counts sessions without the empty session ID of events outside one', () => {
        const { query: hogql } = compile(
            query({
                dimensions: [field('week')],
                metrics: [field('unique_sessions')],
                sorts: [],
            }),
        );
        expect(hogql).toContain(
            `COUNT(DISTINCT nullIf("${EXPLORE}".$session_id, ''))`,
        );
    });

    test('compiles custom dimensions and custom metrics on event properties', () => {
        const { query: hogql, fieldIdsByColumn } = compile(
            query({
                dimensions: ['host'],
                metrics: [field('distinct_paths')],
                sorts: [],
                customDimensions: [
                    {
                        id: 'host',
                        name: 'Host',
                        table: EXPLORE,
                        type: CustomDimensionType.SQL,
                        sql: '${TABLE}.properties.$host',
                        dimensionType: DimensionType.STRING,
                    },
                ],
                additionalMetrics: [
                    {
                        name: 'distinct_paths',
                        label: 'Distinct paths',
                        table: EXPLORE,
                        type: MetricType.COUNT_DISTINCT,
                        sql: '${TABLE}.properties.$pathname',
                    },
                ],
            }),
        );
        expect(fieldIdsByColumn).toEqual({
            c0: 'host',
            c1: field('distinct_paths'),
        });
        expect(hogql).toContain(`"${EXPLORE}".properties.$host`);
        expect(hogql).toContain(
            `COUNT(DISTINCT "${EXPLORE}".properties.$pathname)`,
        );
    });

    test('shifts period-over-period dates with dateSub, which HogQL accepts', () => {
        const { query: hogql } = compile(
            query({
                dimensions: [field('date')],
                metrics: [field('event_count'), field('event_count_previous')],
                sorts: [],
                additionalMetrics: [
                    {
                        name: 'event_count_previous',
                        label: 'Event count (previous week)',
                        table: EXPLORE,
                        type: MetricType.SUM,
                        sql: '1',
                        generationType: 'periodOverPeriod',
                        baseMetricId: field('event_count'),
                        timeDimensionId: field('date'),
                        granularity: TimeFrames.WEEK,
                        periodOffset: 1,
                    },
                ],
            }),
        );
        expect(hogql).toMatch(/dateSub\(/);
        expect(hogql).not.toMatch(/date_sub\(/i);
    });
});

describe('withPostHogPropertyFields', () => {
    const results = (
        ...definitions: { name: string; property_type?: string | null }[]
    ) => ({ results: definitions });

    test('adds event and person properties with their types', () => {
        const definition = withPostHogPropertyFields(POSTHOG_EVENTS_EXPLORE, {
            event: results(
                { name: 'plan', property_type: 'String' },
                { name: '$screen_width', property_type: 'Numeric' },
                { name: 'is_trial', property_type: 'Boolean' },
            ),
            person: results({ name: 'email', property_type: null }),
        });
        expect(
            definition.dimensions
                .slice(POSTHOG_EVENTS_EXPLORE.dimensions.length)
                .map(({ name, type, sql }) => ({ name, type, sql })),
        ).toEqual([
            {
                name: 'property_plan',
                type: DimensionType.STRING,
                sql: '${TABLE}.properties.plan',
            },
            {
                name: 'property_screen_width',
                type: DimensionType.NUMBER,
                sql: 'toFloat(${TABLE}.properties.$screen_width)',
            },
            {
                name: 'property_is_trial',
                type: DimensionType.BOOLEAN,
                sql: '${TABLE}.properties.is_trial',
            },
            {
                name: 'person_email',
                type: DimensionType.STRING,
                sql: '${TABLE}.person.properties.email',
            },
        ]);
    });

    test('skips covered, clashing and unquotable properties', () => {
        const definition = withPostHogPropertyFields(POSTHOG_EVENTS_EXPLORE, {
            event: results(
                { name: '$browser' },
                { name: 'plan' },
                { name: 'Plan' },
                { name: "x') OR 1=1 --" },
                { name: 'with space' },
            ),
            person: results({ name: 'id' }),
        });
        expect(
            definition.dimensions
                .slice(POSTHOG_EVENTS_EXPLORE.dimensions.length)
                .map(({ name, apiName }) => ({ name, apiName })),
        ).toEqual([{ name: 'property_plan', apiName: 'properties.plan' }]);
    });

    test('caps each kind and ignores unreadable definitions', () => {
        const many = results(
            ...Array.from(
                { length: POSTHOG_MAX_SCANNED_PROPERTIES + 5 },
                (_, index) => ({ name: `p${index}` }),
            ),
        );
        const definition = withPostHogPropertyFields(POSTHOG_EVENTS_EXPLORE, {
            event: many,
            person: { detail: 'Not found' },
        });
        expect(
            definition.dimensions.length -
                POSTHOG_EVENTS_EXPLORE.dimensions.length,
        ).toBe(POSTHOG_MAX_SCANNED_PROPERTIES);
    });
});
