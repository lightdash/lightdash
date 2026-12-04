import {
    ApiConnectorType,
    FilterOperator,
    ParameterError,
    SupportedDbtAdapter,
    UnitOfTime,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { statsigIntegration } from '.';
import {
    buildLiveExplore,
    type LiveExploreDefinition,
} from '../../explores/definition';
import { compileStatsigQuery } from './compile';
import {
    STATSIG_EXPERIMENT_DIMENSION_RESULTS_EXPLORE,
    STATSIG_EXPERIMENT_EXPOSURES_EXPLORE,
    STATSIG_EXPERIMENT_RESULTS_EXPLORE,
    STATSIG_EXPERIMENTS_EXPLORE,
    STATSIG_GATE_RULE_RESULTS_EXPLORE,
    STATSIG_GATES_EXPLORE,
    STATSIG_METRIC_VALUES_EXPLORE,
    STATSIG_RECENT_EVENTS_EXPLORE,
} from './models';
import { statsigRequestSchema } from './run';

const build = (definition: LiveExploreDefinition) =>
    buildLiveExplore({
        definition,
        exploreName: `statsig_${definition.name}`,
        label: 'Statsig',
        connectionUuid: 'connection-uuid',
        integration: ApiConnectorType.STATSIG,
        baseVersion: 1,
        capabilities: statsigIntegration.query.capabilities,
        warehouseSqlBuilder: warehouseSqlBuilderFromType(
            SupportedDbtAdapter.DUCKDB,
        ),
    });

const EXPERIMENTS = build(STATSIG_EXPERIMENTS_EXPLORE);
const RESULTS = build(STATSIG_EXPERIMENT_RESULTS_EXPLORE);
const EXPOSURES = build(STATSIG_EXPERIMENT_EXPOSURES_EXPLORE);
const GATES = build(STATSIG_GATES_EXPLORE);
const METRIC_VALUES = build(STATSIG_METRIC_VALUES_EXPLORE);
const DIMENSION_RESULTS = build(STATSIG_EXPERIMENT_DIMENSION_RESULTS_EXPLORE);
const RULE_RESULTS = build(STATSIG_GATE_RULE_RESULTS_EXPLORE);
const EVENTS = build(STATSIG_RECENT_EVENTS_EXPLORE);

const rule = (
    fieldId: string,
    operator: FilterOperator,
    values: unknown[],
    settings?: FilterRule['settings'],
): FilterRule => ({
    id: `${fieldId}-${operator}-${values.join(',')}`,
    target: { fieldId },
    operator,
    values,
    ...(settings ? { settings } : {}),
});

const query = (
    explore: typeof EXPERIMENTS,
    overrides: Partial<MetricQuery> = {},
): MetricQuery => ({
    exploreName: explore.name,
    dimensions: [],
    metrics: [],
    filters: {},
    sorts: [],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

const filters = (...rules: FilterRule[]): MetricQuery['filters'] => ({
    dimensions: { id: 'root', and: rules },
});

const compile = (explore: typeof EXPERIMENTS, metricQuery: MetricQuery) => {
    const { query: request, localSorts } = compileStatsigQuery({
        explore,
        metricQuery,
        today: '2026-11-27',
    });
    // What compile writes is what run accepts
    return {
        request: statsigRequestSchema.parse(JSON.parse(request)),
        localSorts,
    };
};

const field = (explore: typeof EXPERIMENTS, name: string) =>
    `${explore.name}_${name}`;

describe('compileStatsigQuery', () => {
    it('lists experiments by status, sorting the rows read', () => {
        const sorts = [
            { fieldId: field(EXPERIMENTS, 'created_date'), descending: true },
        ];
        const { request, localSorts } = compile(
            EXPERIMENTS,
            query(EXPERIMENTS, {
                dimensions: [
                    field(EXPERIMENTS, 'name'),
                    field(EXPERIMENTS, 'creator_name'),
                    field(EXPERIMENTS, 'created_date'),
                ],
                filters: filters(
                    rule(field(EXPERIMENTS, 'status'), FilterOperator.EQUALS, [
                        'active',
                    ]),
                ),
                sorts,
            }),
        );

        expect(request).toEqual({
            kind: 'experiments',
            columns: ['name', 'creator_name', 'created_date'],
            status: 'active',
        });
        expect(localSorts).toEqual(sorts);
    });

    it('sends several experiment IDs as one list', () => {
        const { request } = compile(
            EXPERIMENTS,
            query(EXPERIMENTS, {
                dimensions: [field(EXPERIMENTS, 'id')],
                filters: filters(
                    rule(field(EXPERIMENTS, 'id'), FilterOperator.EQUALS, [
                        'checkout_test',
                        ' pricing_test ',
                    ]),
                ),
            }),
        );

        expect(request).toMatchObject({
            ids: ['checkout_test', 'pricing_test'],
        });
    });

    it('refuses a status Statsig does not have, and two statuses', () => {
        const withStatus = (values: string[]) => () =>
            compile(
                EXPERIMENTS,
                query(EXPERIMENTS, {
                    dimensions: [field(EXPERIMENTS, 'id')],
                    filters: filters(
                        rule(
                            field(EXPERIMENTS, 'status'),
                            FilterOperator.EQUALS,
                            values,
                        ),
                    ),
                }),
            );

        expect(withStatus(['running'])).toThrow(/Statsig has no "running"/);
        expect(withStatus(['active', 'setup'])).toThrow(/with one value/);
    });

    it('reads one experiment results for one day', () => {
        const { request } = compile(
            RESULTS,
            query(RESULTS, {
                dimensions: [
                    field(RESULTS, 'test_group'),
                    field(RESULTS, 'metric_name'),
                    field(RESULTS, 'percent_change'),
                ],
                filters: filters(
                    rule(
                        field(RESULTS, 'experiment_id'),
                        FilterOperator.EQUALS,
                        ['checkout_test'],
                    ),
                    rule(
                        field(RESULTS, 'results_date'),
                        FilterOperator.EQUALS,
                        ['2026-11-20T00:00:00.000Z'],
                    ),
                ),
            }),
        );

        expect(request).toEqual({
            kind: 'experiment_results',
            columns: ['test_group', 'metric_name', 'percent_change'],
            experimentId: 'checkout_test',
            date: '2026-11-20',
        });
    });

    it.each([
        ['results', RESULTS],
        ['exposures', EXPOSURES],
    ])('needs one experiment for %s', (_name, explore) => {
        const withIds = (ids: string[] | null) => () =>
            compile(
                explore,
                query(explore, {
                    dimensions: [field(explore, 'experiment_id')],
                    ...(ids
                        ? {
                              filters: filters(
                                  rule(
                                      field(explore, 'experiment_id'),
                                      FilterOperator.EQUALS,
                                      ids,
                                  ),
                              ),
                          }
                        : {}),
                }),
            );

        expect(withIds(null)).toThrow(ParameterError);
        expect(withIds(null)).toThrow(/Filter Experiment ID/);
        expect(withIds(['a', 'b'])).toThrow(/with one value/);
        expect(withIds(['checkout_test'])()).toMatchObject({
            request: { experimentId: 'checkout_test' },
        });
    });

    it('lists stale gates by reason', () => {
        const { request } = compile(
            GATES,
            query(GATES, {
                dimensions: [field(GATES, 'name'), field(GATES, 'type_reason')],
                filters: filters(
                    rule(field(GATES, 'type'), FilterOperator.EQUALS, [
                        'STALE',
                    ]),
                ),
            }),
        );

        expect(request).toEqual({
            kind: 'gates',
            columns: ['name', 'type_reason'],
            type: 'STALE',
        });
    });

    it('reads the last 7 full days of metric values without a date filter', () => {
        const { request } = compile(
            METRIC_VALUES,
            query(METRIC_VALUES, {
                dimensions: [
                    field(METRIC_VALUES, 'date'),
                    field(METRIC_VALUES, 'value'),
                ],
                filters: filters(
                    rule(
                        field(METRIC_VALUES, 'metric_name'),
                        FilterOperator.EQUALS,
                        ['dau'],
                    ),
                ),
            }),
        );

        expect(request).toEqual({
            kind: 'metric_values',
            columns: ['date', 'value'],
            start: '2026-11-20',
            end: '2026-11-26',
            metricName: 'dau',
        });
    });

    it('reads the date filter as the metric value range', () => {
        const { request } = compile(
            METRIC_VALUES,
            query(METRIC_VALUES, {
                dimensions: [field(METRIC_VALUES, 'date')],
                filters: filters(
                    rule(
                        field(METRIC_VALUES, 'date'),
                        FilterOperator.IN_THE_PAST,
                        [30],
                        { unitOfTime: UnitOfTime.days },
                    ),
                ),
            }),
        );

        expect(request).toMatchObject({
            start: '2026-10-28',
            end: '2026-11-27',
        });
    });

    it('reads one metric of one test group by dimension', () => {
        const equals = (name: string, value: string) =>
            rule(field(DIMENSION_RESULTS, name), FilterOperator.EQUALS, [
                value,
            ]);
        const compileWith =
            (...rules: FilterRule[]) =>
            () =>
                compile(
                    DIMENSION_RESULTS,
                    query(DIMENSION_RESULTS, {
                        dimensions: [
                            field(DIMENSION_RESULTS, 'dimension_value'),
                            field(DIMENSION_RESULTS, 'percent_change'),
                        ],
                        filters: filters(...rules),
                    }),
                );
        const experiment = equals('experiment_id', 'checkout_test');
        const metric = equals('metric_id', 'purchase::event_count');
        const testGroup = equals('test_group_id', 'grp_test');

        expect(compileWith(experiment, metric, testGroup)().request).toEqual({
            kind: 'experiment_dimension_results',
            columns: ['dimension_value', 'percent_change'],
            experimentId: 'checkout_test',
            metricId: 'purchase::event_count',
            testGroupId: 'grp_test',
        });
        expect(compileWith(experiment, testGroup)).toThrow(/Filter Metric ID/);
        expect(compileWith(experiment, metric)).toThrow(/Filter Test group ID/);
        expect(compileWith(metric, testGroup)).toThrow(/Filter Experiment ID/);
    });

    it('reads the rule results of one gate, or one rule', () => {
        const compileWith =
            (...rules: FilterRule[]) =>
            () =>
                compile(
                    RULE_RESULTS,
                    query(RULE_RESULTS, {
                        dimensions: [
                            field(RULE_RESULTS, 'rule_name'),
                            field(RULE_RESULTS, 'test_mean'),
                        ],
                        filters: filters(...rules),
                    }),
                );
        const gate = rule(
            field(RULE_RESULTS, 'gate_id'),
            FilterOperator.EQUALS,
            ['new_search'],
        );

        expect(compileWith(gate)().request).toEqual({
            kind: 'gate_rule_results',
            columns: ['rule_name', 'test_mean'],
            gateId: 'new_search',
        });
        expect(
            compileWith(
                gate,
                rule(field(RULE_RESULTS, 'rule_id'), FilterOperator.EQUALS, [
                    'rule_1',
                ]),
            )().request,
        ).toMatchObject({ ruleId: 'rule_1' });
        expect(compileWith()).toThrow(/Filter Gate ID/);
    });

    it('reads today and yesterday of events without a timestamp filter, by event name', () => {
        const { request } = compile(
            EVENTS,
            query(EVENTS, {
                dimensions: [
                    field(EVENTS, 'timestamp'),
                    field(EVENTS, 'user_id'),
                ],
                filters: filters(
                    rule(field(EVENTS, 'event_name'), FilterOperator.EQUALS, [
                        'add_to_cart',
                    ]),
                ),
            }),
        );

        expect(request).toEqual({
            kind: 'recent_events',
            columns: ['timestamp', 'user_id'],
            start: '2026-11-26',
            end: '2026-11-27',
            eventName: 'add_to_cart',
        });
        expect(statsigRequestSchema.safeParse(request).success).toBe(true);
    });

    it('reads a timestamp filter as the days of events', () => {
        const compileWith = (filter: FilterRule) =>
            compile(
                EVENTS,
                query(EVENTS, {
                    dimensions: [field(EVENTS, 'event_name')],
                    filters: filters(filter),
                }),
            ).request;

        expect(
            compileWith(
                rule(
                    field(EVENTS, 'timestamp'),
                    FilterOperator.IN_THE_PAST,
                    [3],
                    {
                        unitOfTime: UnitOfTime.days,
                        completed: false,
                    },
                ),
            ),
        ).toMatchObject({ start: '2026-11-24', end: '2026-11-27' });
        expect(
            compileWith(
                rule(field(EVENTS, 'timestamp'), FilterOperator.IN_BETWEEN, [
                    '2026-11-20T08:00:00.000Z',
                    '2026-11-22T17:30:00.000Z',
                ]),
            ),
        ).toMatchObject({ start: '2026-11-20', end: '2026-11-22' });
    });
});
