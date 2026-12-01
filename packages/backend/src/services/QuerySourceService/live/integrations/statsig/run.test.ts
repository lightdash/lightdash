import {
    ApiConnectorType,
    ParameterError,
    TooManyRequestsError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { statsigIntegration } from '.';
import { connectLiveSource } from '../../liveSource.mock';
import { type LiveHttpRequest, type LiveHttpResponse } from '../../sdk';
import { toStatsigError } from './api';
import { summarizeStatsigTest } from './connection';
import {
    CUMULATIVE_EXPOSURES,
    EXPERIMENT,
    GATE,
    metricValue,
    page,
    PULSE_RESULTS,
} from './statsig.fixtures';

const response = (
    body: unknown,
    status = 200,
    headers: Record<string, string> = {},
): LiveHttpResponse => ({ status, headers, body });

const connect = (...responses: LiveHttpResponse[]) => {
    const send =
        vi.fn<(request: LiveHttpRequest) => Promise<LiveHttpResponse>>();
    responses.forEach((item) => send.mockResolvedValueOnce(item));
    return {
        send,
        source: connectLiveSource(
            statsigIntegration,
            { connector: ApiConnectorType.STATSIG },
            send,
        ),
    };
};

const run = (
    source: ReturnType<typeof connect>['source'],
    request: Record<string, unknown>,
    limit = 100,
) => source.run({ query: JSON.stringify(request), limit });

const sent = (send: ReturnType<typeof connect>['send'], call = 0) => {
    const [{ method, path, query }] = send.mock.calls[call];
    return { method, path, query };
};

describe('statsigIntegration experiments', () => {
    it('lists experiments with their values, filtered by Statsig', async () => {
        const { source, send } = connect(response(page([EXPERIMENT])));

        const result = await run(source, {
            kind: 'experiments',
            columns: [
                'id',
                'status',
                'tags',
                'created_date',
                'primary_metrics',
                'allocation',
                'target_exposures',
                'description',
                'is_stale',
            ],
            status: 'active',
            ids: ['checkout_test', 'pricing_test'],
        });

        expect(sent(send)).toEqual({
            method: 'GET',
            path: '/console/v1/experiments',
            query: {
                ids: 'checkout_test,pricing_test',
                status: 'active',
                limit: '100',
                page: '1',
            },
        });
        expect(result.rows).toEqual([
            {
                id: 'checkout_test',
                status: 'active',
                tags: 'checkout, q4',
                created_date: '2026-10-01',
                primary_metrics: 'purchase, revenue',
                allocation: 50,
                target_exposures: null,
                description: null,
                is_stale: false,
            },
        ]);
    });

    it('reads every page until Statsig has no next one', async () => {
        const { source, send } = connect(
            response(page([EXPERIMENT, { id: 'b' }], { hasNext: true })),
            response(page([{ id: 'c' }], { pageNumber: 2 })),
        );

        const result = await run(source, {
            kind: 'experiments',
            columns: ['id'],
        });

        expect(send).toHaveBeenCalledTimes(2);
        expect(sent(send, 1).query).toMatchObject({ page: '2' });
        expect(result.rows.map(({ id }) => id)).toEqual([
            'checkout_test',
            'b',
            'c',
        ]);
        expect(result.hasMoreRows).toBe(false);
    });

    it('stops at the limit and says there are more rows', async () => {
        const { source, send } = connect(
            response(
                page([{ id: 'a' }, { id: 'b' }, { id: 'c' }], {
                    hasNext: true,
                }),
            ),
        );

        const result = await run(
            source,
            { kind: 'experiments', columns: ['id'] },
            2,
        );

        expect(send).toHaveBeenCalledTimes(1);
        expect(result.rows).toHaveLength(2);
        expect(result.hasMoreRows).toBe(true);
    });

    it('refuses an answer in another shape', async () => {
        const { source } = connect(response({ data: 'nope' }));

        await expect(
            run(source, { kind: 'experiments', columns: ['id'] }),
        ).rejects.toThrow();
    });
});

describe('statsigIntegration experiment results', () => {
    it('reads the control group, then one row per test group and metric', async () => {
        const { source, send } = connect(
            response({ data: EXPERIMENT }),
            response(PULSE_RESULTS),
        );

        const result = await run(source, {
            kind: 'experiment_results',
            experimentId: 'checkout_test',
            date: '2026-11-26',
            columns: [
                'results_date',
                'test_group',
                'control_group',
                'metric_name',
                'metric_role',
                'result_error',
                'percent_change',
                'percent_confidence_interval_lower',
                'confidence_interval_upper',
                'p_value',
                'sprt_decision',
            ],
        });

        expect(sent(send, 0)).toMatchObject({
            path: '/console/v1/experiments/checkout_test',
        });
        expect(sent(send, 1)).toEqual({
            method: 'GET',
            path: '/console/v1/experiments/checkout_test/all_variant_pulse_results',
            query: { control: 'grp_control', date: '2026-11-26' },
        });
        expect(result.rows).toEqual([
            {
                results_date: '2026-11-26',
                test_group: 'Short checkout',
                control_group: 'Control',
                metric_name: 'purchase',
                metric_role: 'primary',
                result_error: null,
                percent_change: 4.1,
                percent_confidence_interval_lower: 1.2,
                confidence_interval_upper: 0.03,
                p_value: 0.004,
                sprt_decision: 'alternative',
            },
            {
                results_date: '2026-11-26',
                test_group: 'Short checkout',
                control_group: 'Control',
                metric_name: 'latency',
                metric_role: 'secondary',
                result_error: 'no_data',
                percent_change: null,
                percent_confidence_interval_lower: 1.2,
                confidence_interval_upper: null,
                p_value: 0.004,
                sprt_decision: 'alternative',
            },
        ]);
    });

    it('asks for the whole experiment without a date', async () => {
        const { source, send } = connect(
            response({ data: EXPERIMENT }),
            response(PULSE_RESULTS),
        );

        await run(source, {
            kind: 'experiment_results',
            experimentId: 'checkout_test',
            columns: ['metric_name'],
        });

        expect(sent(send, 1).query).toEqual({ control: 'grp_control' });
    });

    it('compares with the group Statsig marks as control', async () => {
        const { source, send } = connect(
            response({
                data: {
                    id: 'checkout_test',
                    groups: [
                        { id: 'grp_test', name: 'Test' },
                        { id: 'grp_base', name: 'Base', isControl: true },
                    ],
                },
            }),
            response(PULSE_RESULTS),
        );

        await run(source, {
            kind: 'experiment_results',
            experimentId: 'checkout_test',
            columns: ['metric_name'],
        });

        expect(sent(send, 1).query).toEqual({ control: 'grp_base' });
    });

    it('explains an experiment without groups', async () => {
        const { source, send } = connect(
            response({ data: { id: 'draft', groups: [] } }),
        );

        await expect(
            run(source, {
                kind: 'experiment_results',
                experimentId: 'draft',
                columns: ['metric_name'],
            }),
        ).rejects.toThrow(/has no groups yet/);
        expect(send).toHaveBeenCalledTimes(1);
    });

    it('refuses an experiment ID that is not one path segment', async () => {
        const { source, send } = connect();

        await expect(
            run(source, {
                kind: 'experiment_results',
                experimentId: '../gates',
                columns: ['metric_name'],
            }),
        ).rejects.toThrow(ParameterError);
        expect(send).not.toHaveBeenCalled();
    });
});

describe('statsigIntegration experiment exposures', () => {
    it('reads one row per group and day', async () => {
        const { source, send } = connect(response(CUMULATIVE_EXPOSURES));

        const result = await run(source, {
            kind: 'experiment_exposures',
            experimentId: 'checkout_test',
            columns: ['group_name', 'date', 'exposures'],
        });

        expect(sent(send).path).toBe(
            '/console/v1/experiments/checkout_test/cumulative_exposures',
        );
        expect(result.rows).toEqual([
            { group_name: 'Control', date: '2026-11-25', exposures: 100 },
            { group_name: 'Control', date: '2026-11-26', exposures: 180 },
            {
                group_name: 'Short checkout',
                date: '2026-11-25',
                exposures: 98,
            },
        ]);
    });
});

describe('statsigIntegration gates', () => {
    it('lists gates with the stale filters', async () => {
        const { source, send } = connect(response(page([GATE])));

        const result = await run(source, {
            kind: 'gates',
            columns: [
                'id',
                'type_reason',
                'owner_name',
                'is_enabled',
                'last_modified_date',
                'checks_per_hour',
            ],
            type: 'STALE',
            typeReason: 'STALE_PROBABLY_LAUNCHED',
        });

        expect(sent(send)).toEqual({
            method: 'GET',
            path: '/console/v1/gates',
            query: {
                type: 'STALE',
                typeReason: 'STALE_PROBABLY_LAUNCHED',
                limit: '100',
                page: '1',
            },
        });
        expect(result.rows).toEqual([
            {
                id: 'new_search',
                type_reason: 'STALE_PROBABLY_LAUNCHED',
                owner_name: 'Grace',
                is_enabled: true,
                last_modified_date: '2026-06-01',
                checks_per_hour: 1200,
            },
        ]);
    });
});

describe('statsigIntegration metric values', () => {
    it('reads one day a call, each day over its pages', async () => {
        const { source, send } = connect(
            response(page([metricValue('dau', 10)], { hasNext: true })),
            response(page([metricValue('wau', 30)], { pageNumber: 2 })),
            response(page([metricValue('dau', 12)])),
        );

        const result = await run(source, {
            kind: 'metric_values',
            columns: ['date', 'metric_name', 'value'],
            start: '2026-11-25',
            end: '2026-11-26',
            metricType: 'user',
        });

        expect(send.mock.calls.map(([{ query }]) => query)).toEqual([
            {
                date: '2026-11-25',
                metricType: 'user',
                limit: '100',
                page: '1',
            },
            {
                date: '2026-11-25',
                metricType: 'user',
                limit: '100',
                page: '2',
            },
            {
                date: '2026-11-26',
                metricType: 'user',
                limit: '100',
                page: '1',
            },
        ]);
        expect(result.rows).toEqual([
            { date: '2026-11-25', metric_name: 'dau', value: 10 },
            { date: '2026-11-25', metric_name: 'wau', value: 30 },
            { date: '2026-11-26', metric_name: 'dau', value: 12 },
        ]);
    });

    it('names the pages read when the calls run out before the rows do', async () => {
        const fullDay = response(
            page([metricValue('dau', 1)], { hasNext: true }),
        );
        const send =
            vi.fn<(request: LiveHttpRequest) => Promise<LiveHttpResponse>>();
        send.mockResolvedValue(fullDay);
        const source = connectLiveSource(
            statsigIntegration,
            { connector: ApiConnectorType.STATSIG },
            send,
        );

        await expect(
            run(source, {
                kind: 'metric_values',
                columns: ['value'],
                start: '2026-11-01',
                end: '2026-11-30',
            }),
        ).rejects.toThrow(/read 40 pages \(40 rows\) and there are more/);
        expect(send).toHaveBeenCalledTimes(40);
    });

    it.each([
        ['more than 31 days', '2026-10-01', '2026-11-26', /at most 31 days/],
        ['a day the calendar lacks', '2026-02-30', '2026-03-02', /real day/],
        ['a range that ends first', '2026-11-26', '2026-11-20', /ends before/],
    ])('refuses %s before calling', async (_name, start, end, message) => {
        const { source, send } = connect();

        await expect(
            run(source, {
                kind: 'metric_values',
                columns: ['value'],
                start,
                end,
            }),
        ).rejects.toThrow(message);
        expect(send).not.toHaveBeenCalled();
    });
});

describe('toStatsigError', () => {
    it.each([
        [401, WarehouseConnectionError, /Console API key/],
        [403, WarehouseConnectionError, /can't read this/],
        [404, WarehouseQueryError, /experiment ID/],
        [429, TooManyRequestsError, /rate limit/],
    ])('explains %s', (status, type, message) => {
        const error = toStatsigError(
            response({ status, message: 'Experiment not found' }, status),
        );

        expect(error).toBeInstanceOf(type);
        expect(error.message).toMatch(message);
    });
});

describe('summarizeStatsigTest', () => {
    it('counts the experiments of the project', () => {
        expect(
            summarizeStatsigTest({
                ...page([EXPERIMENT]),
                pagination: { totalItems: 1234 },
            }),
        ).toEqual({
            summary: 'The Console API key reaches the Statsig project.',
            facts: [{ label: 'Experiments', value: '1,234' }],
        });
        expect(summarizeStatsigTest({ nope: true })).toBeNull();
    });
});
