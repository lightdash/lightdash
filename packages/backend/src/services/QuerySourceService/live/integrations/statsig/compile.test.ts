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
    STATSIG_EXPERIMENT_EXPOSURES_EXPLORE,
    STATSIG_EXPERIMENT_RESULTS_EXPLORE,
    STATSIG_EXPERIMENTS_EXPLORE,
    STATSIG_GATES_EXPLORE,
    STATSIG_METRIC_VALUES_EXPLORE,
} from './model';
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
});
