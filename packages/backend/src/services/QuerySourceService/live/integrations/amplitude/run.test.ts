import {
    ApiConnectorType,
    ParameterError,
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { amplitudeIntegration } from '.';
import { connectLiveSource } from '../../liveSource.mock';
import {
    getLiveQueryFailure,
    isLiveSourceErrorReportable,
} from '../../query/outcome';
import { type LiveHttpRequest, type LiveHttpResponse } from '../../types';
import { toRetentionCohortDate } from './run';

const jsonResponse = (
    body: unknown,
    status = 200,
    headers: Record<string, string> = {},
): LiveHttpResponse => ({ status, headers, body });

const connect = (...responses: LiveHttpResponse[]) => {
    const send = vi.fn();
    responses.forEach((response) => send.mockResolvedValueOnce(response));
    return {
        send,
        source: connectLiveSource(
            amplitudeIntegration,
            { connector: ApiConnectorType.AMPLITUDE },
            send,
        ),
    };
};

const RANGE = { start: '2026-10-01', end: '2026-10-03' };

/** The query parameters of the nth call, repeated keys kept in order. */
const paramsOf = (send: ReturnType<typeof vi.fn>, call = 0) => {
    const request = send.mock.calls[call][0] as LiveHttpRequest;
    return [...new URLSearchParams(request.rawQuery).entries()];
};

describe('amplitudeIntegration run', () => {
    it('reads event segmentation per event and metric, merging rows by date and group', async () => {
        const series = (values: number[][]) =>
            jsonResponse({
                data: {
                    series: values,
                    seriesLabels: ['United States', 'Spain'],
                    seriesCollapsed: values.map((v) => [
                        { value: v.reduce((a, b) => a + b, 0) },
                    ]),
                    xValues: ['2026-10-01', '2026-10-02'],
                },
            });
        const { send, source } = connect(
            series([
                [10, 20],
                [1, 2],
            ]),
            series([
                [5, 8],
                [1, 1],
            ]),
        );

        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'segmentation',
                ...RANGE,
                segments: [{ prop: 'platform', op: 'is', values: ['iOS'] }],
                interval: 1,
                events: ['Purchase'],
                metrics: ['totals', 'uniques'],
                groupBy: 'country',
            }),
            limit: 100,
        });

        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[0][0]).toMatchObject({
            method: 'GET',
            path: '/api/2/events/segmentation',
        });
        expect(paramsOf(send)).toEqual([
            [
                'e',
                '{"event_type":"Purchase","group_by":[{"type":"user","value":"country"}]}',
            ],
            ['m', 'totals'],
            ['start', '20261001'],
            ['end', '20261003'],
            ['s', '[{"prop":"platform","op":"is","values":["iOS"]}]'],
            ['i', '1'],
            ['limit', '1000'],
        ]);
        expect(result.rows).toEqual([
            {
                date: '2026-10-01',
                event_type: 'Purchase',
                country: 'United States',
                event_count: 10,
                unique_users: 5,
            },
            {
                date: '2026-10-02',
                event_type: 'Purchase',
                country: 'United States',
                event_count: 20,
                unique_users: 8,
            },
            {
                date: '2026-10-01',
                event_type: 'Purchase',
                country: 'Spain',
                event_count: 1,
                unique_users: 1,
            },
            {
                date: '2026-10-02',
                event_type: 'Purchase',
                country: 'Spain',
                event_count: 2,
                unique_users: 1,
            },
        ]);
        expect(result.hasMoreRows).toBe(false);
    });

    it('reads hourly segmentation as one timestamp row per hour', async () => {
        const { send, source } = connect(
            jsonResponse({
                data: {
                    series: [[3, 0, 2]],
                    seriesLabels: [0],
                    seriesCollapsed: [[{ setId: '', value: 5 }]],
                    xValues: [
                        '2026-10-20T00:00:00',
                        '2026-10-20T01:00:00',
                        '2026-10-20T02:00:00',
                    ],
                },
            }),
        );

        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'segmentation',
                start: '2026-10-20',
                end: '2026-10-20',
                interval: -3_600_000,
                events: ['Page Viewed'],
                metrics: ['totals'],
                groupBy: null,
            }),
            limit: 100,
        });

        expect(paramsOf(send)).toContainEqual(['i', '-3600000']);
        expect(result.columns).toEqual([
            { name: 'hour', type: 'timestamp' },
            { name: 'event_type', type: 'string' },
            { name: 'event_count', type: 'number' },
        ]);
        expect(result.rows).toEqual([
            {
                hour: '2026-10-20T00:00:00',
                event_type: 'Page Viewed',
                event_count: 3,
            },
            {
                hour: '2026-10-20T01:00:00',
                event_type: 'Page Viewed',
                event_count: 0,
            },
            {
                hour: '2026-10-20T02:00:00',
                event_type: 'Page Viewed',
                event_count: 2,
            },
        ]);
    });

    it('refuses an hourly interval for active users', async () => {
        const { source } = connect();
        await expect(
            source.run({
                query: JSON.stringify({
                    endpoint: 'users',
                    ...RANGE,
                    interval: -3_600_000,
                    metrics: ['active'],
                    groupBy: null,
                }),
                limit: 10,
            }),
        ).rejects.toThrow(/interval/);
    });

    it("uses Amplitude's collapsed value for a whole-range total", async () => {
        const { source } = connect(
            jsonResponse({
                data: {
                    series: [[3, 4]],
                    seriesLabels: [[0, 'Sign Up']],
                    seriesCollapsed: [[{ value: 6 }]],
                    xValues: ['2026-10-01', '2026-10-02'],
                },
            }),
        );
        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'segmentation',
                ...RANGE,
                interval: null,
                events: ['Sign Up'],
                metrics: ['uniques'],
                groupBy: null,
            }),
            limit: 100,
        });
        // Uniques over the range, not the sum of the days
        expect(result.rows).toEqual([
            { event_type: 'Sign Up', unique_users: 6 },
        ]);
    });

    it('reads active users grouped by the labels in seriesMeta', async () => {
        const { send, source } = connect(
            jsonResponse({
                data: {
                    series: [[100], [40]],
                    seriesMeta: ['iOS', 'Android'],
                    xValues: ['2026-10-01'],
                },
            }),
        );
        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'users',
                ...RANGE,
                interval: 30,
                metrics: ['active'],
                groupBy: 'platform',
            }),
            limit: 100,
        });
        expect(paramsOf(send)).toContainEqual(['g', 'platform']);
        expect(result.rows).toEqual([
            { month: '2026-10-01', platform: 'iOS', active_users: 100 },
            { month: '2026-10-01', platform: 'Android', active_users: 40 },
        ]);
    });

    it('sends each funnel step as its own e parameter and reads one row per step', async () => {
        const { send, source } = connect(
            jsonResponse({
                data: [
                    {
                        events: ['Sign Up', 'Purchase'],
                        cumulativeRaw: [200, 50],
                        cumulative: [1, 0.25],
                        stepByStep: [1, 0.25],
                        avgTransTimes: [0, 3_600_000],
                    },
                ],
            }),
        );
        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'funnel',
                ...RANGE,
                steps: ['Sign Up', 'Purchase'],
                conversionWindowDays: 7,
            }),
            limit: 100,
        });
        expect(paramsOf(send)).toEqual([
            ['e', '{"event_type":"Sign Up"}'],
            ['e', '{"event_type":"Purchase"}'],
            ['start', '20261001'],
            ['end', '20261003'],
            ['mode', 'ordered'],
            ['n', 'active'],
            ['cs', '604800'],
        ]);
        expect(result.rows).toEqual([
            {
                step_number: 1,
                step_event: 'Sign Up',
                users: 200,
                conversion_rate: 1,
                step_conversion_rate: 1,
                average_time_to_convert_seconds: null,
            },
            {
                step_number: 2,
                step_event: 'Purchase',
                users: 50,
                conversion_rate: 0.25,
                step_conversion_rate: 0.25,
                average_time_to_convert_seconds: 3_600,
            },
        ]);
    });

    it('reads a funnel grouped by a user property as each step per group', async () => {
        const group = (groupValue: string, users: [number, number]) => ({
            groupValue,
            meta: { segment: groupValue, segments: [groupValue] },
            events: ['Sign Up', 'Purchase'],
            cumulativeRaw: users,
            cumulative: [1, users[1] / users[0]],
            stepByStep: [1, users[1] / users[0]],
            avgTransTimes: [0, 60_000],
        });
        const { send, source } = connect(
            jsonResponse({
                data: [group('Web', [80, 20]), group('iOS', [40, 30])],
            }),
        );
        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'funnel',
                ...RANGE,
                steps: ['Sign Up', 'Purchase'],
                conversionWindowDays: 30,
                groupBy: 'platform',
            }),
            limit: 100,
        });
        expect(paramsOf(send)).toEqual(
            expect.arrayContaining([
                ['g', 'platform'],
                ['limit', '1000'],
            ]),
        );
        expect(result.columns.map(({ name }) => name)).toEqual([
            'platform',
            'step_number',
            'step_event',
            'users',
            'conversion_rate',
            'step_conversion_rate',
            'average_time_to_convert_seconds',
        ]);
        expect(
            result.rows.map(({ platform, step_number: step, users }) => [
                platform,
                step,
                users,
            ]),
        ).toEqual([
            ['Web', 1, 80],
            ['Web', 2, 20],
            ['iOS', 1, 40],
            ['iOS', 2, 30],
        ]);
        expect(result.rows[3]).toMatchObject({
            conversion_rate: 0.75,
            average_time_to_convert_seconds: 60,
        });
    });

    it("filters a funnel's steps by their own event properties and groups by one step's", async () => {
        const group = (byProp: string, users: [number, number]) => ({
            groupValue: '',
            meta: { segmentIndex: 0, byProp },
            events: ['Signed Up', 'Chart Created (≠ table)'],
            cumulativeRaw: users,
            cumulative: [1, users[1] / users[0]],
            stepByStep: [1, users[1] / users[0]],
            avgTransTimes: [0, 60_000],
        });
        const { send, source } = connect(
            jsonResponse({
                data: [
                    group('Did Not Reach Step', [69, 0]),
                    group('bar', [19, 19]),
                ],
            }),
        );
        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'funnel',
                ...RANGE,
                steps: ['Signed Up', 'Chart Created'],
                conversionWindowDays: 7,
                stepFilters: [
                    { step: 1, prop: 'plan', op: 'is', values: ['pro'] },
                    {
                        step: 2,
                        prop: 'chart_type',
                        op: 'is not',
                        values: ['table'],
                    },
                ],
                stepGroupBy: { step: 2, prop: 'chart_type' },
            }),
            limit: 100,
        });
        expect(paramsOf(send)).toEqual([
            [
                'e',
                '{"event_type":"Signed Up","filters":[{"subprop_type":"event","subprop_key":"plan","subprop_op":"is","subprop_value":["pro"]}]}',
            ],
            [
                'e',
                '{"event_type":"Chart Created","filters":[{"subprop_type":"event","subprop_key":"chart_type","subprop_op":"is not","subprop_value":["table"]}],"group_by":[{"type":"event","value":"chart_type"}]}',
            ],
            ['start', '20261001'],
            ['end', '20261003'],
            ['mode', 'ordered'],
            ['n', 'active'],
            ['cs', '604800'],
            ['limit', '1000'],
        ]);
        expect(result.columns[0]).toEqual({
            name: 'event.chart_type',
            type: 'string',
        });
        expect(
            result.rows.map((row) => [
                row['event.chart_type'],
                row.step_number,
                row.users,
            ]),
        ).toEqual([
            ['Did Not Reach Step', 1, 69],
            ['Did Not Reach Step', 2, 0],
            ['bar', 1, 19],
            ['bar', 2, 19],
        ]);
    });

    it('refuses a funnel step filter on a step the funnel lacks', async () => {
        const { send, source } = connect();
        await expect(
            source.run({
                query: JSON.stringify({
                    endpoint: 'funnel',
                    ...RANGE,
                    steps: ['Sign Up', 'Purchase'],
                    conversionWindowDays: 7,
                    stepFilters: [
                        { step: 3, prop: 'path', op: 'is', values: ['/'] },
                    ],
                }),
                limit: 100,
            }),
        ).rejects.toThrow('name a step the funnel has');
        expect(send).not.toHaveBeenCalled();
    });

    it('refuses grouping a funnel by a user and an event property together', async () => {
        const { source } = connect();
        await expect(
            source.run({
                query: JSON.stringify({
                    endpoint: 'funnel',
                    ...RANGE,
                    steps: ['Sign Up', 'Purchase'],
                    conversionWindowDays: 7,
                    groupBy: 'country',
                    stepGroupBy: { step: 1, prop: 'path' },
                }),
                limit: 100,
            }),
        ).rejects.toThrow('one user or event property, not both');
    });

    it('refuses a funnel group without a value instead of merging it', async () => {
        const { source } = connect(
            jsonResponse({
                data: [{ cumulativeRaw: [1, 0] }],
            }),
        );
        await expect(
            source.run({
                query: JSON.stringify({
                    endpoint: 'funnel',
                    ...RANGE,
                    steps: ['Sign Up', 'Purchase'],
                    conversionWindowDays: 30,
                    groupBy: 'platform',
                }),
                limit: 100,
            }),
        ).rejects.toThrow(/without a platform value/);
    });

    it('reads retention cohorts by their datetimes, skipping the cohort size', async () => {
        const entries = (counts: number[], outof: number, running = 0) =>
            counts.map((count, index) => ({
                count,
                outof,
                incomplete: index >= counts.length - running,
            }));
        const { source } = connect(
            jsonResponse({
                data: {
                    series: [
                        {
                            dates: ['Oct 02, 2026', 'Oct 01, 2026'],
                            datetimes: ['2026-10-02', '2026-10-01'],
                            values: {
                                'Oct 02, 2026': entries([50, 50, 10], 50, 1),
                                'Oct 01, 2026': entries([40, 40, 20], 40),
                            },
                            combined: entries([90, 90, 30], 90),
                        },
                    ],
                    seriesMeta: [{ segmentIndex: 0, eventIndex: 0 }],
                },
            }),
        );
        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'retention',
                ...RANGE,
                interval: 1,
                startEvent: '_new',
                returnEvent: '_active',
                byCohort: true,
            }),
            limit: 100,
        });
        expect(result.rows).toEqual([
            {
                date: '2026-10-01',
                period: 0,
                retained_users: 40,
                cohort_users: 40,
                retention_rate: 1,
            },
            {
                date: '2026-10-01',
                period: 1,
                retained_users: 20,
                cohort_users: 40,
                retention_rate: 0.5,
            },
            {
                date: '2026-10-02',
                period: 0,
                retained_users: 50,
                cohort_users: 50,
                retention_rate: 1,
            },
            {
                date: '2026-10-02',
                period: 1,
                retained_users: 10,
                cohort_users: 50,
                retention_rate: 0.2,
            },
        ]);
    });

    it('reads both session reports into one row per day', async () => {
        const { send, source } = connect(
            jsonResponse({
                data: {
                    series: [[300, 240]],
                    xValues: ['2026-10-01', '2026-10-02'],
                },
            }),
            jsonResponse({
                data: {
                    series: [[1.5, 2]],
                    xValues: ['2026-10-01', '2026-10-02'],
                },
            }),
        );
        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'sessions',
                ...RANGE,
                metrics: ['average', 'peruser'],
            }),
            limit: 100,
        });
        expect(send.mock.calls.map(([request]) => request.path)).toEqual([
            '/api/2/sessions/average',
            '/api/2/sessions/peruser',
        ]);
        expect(result.rows).toEqual([
            {
                date: '2026-10-01',
                average_session_length_seconds: 300,
                sessions_per_user: 1.5,
            },
            {
                date: '2026-10-02',
                average_session_length_seconds: 240,
                sessions_per_user: 2,
            },
        ]);
    });

    it("lists the project's event names for an event field's suggestions", async () => {
        const { send, source } = connect(
            jsonResponse({
                data: [
                    {
                        value: 'Signed Up',
                        display: 'Signed Up',
                        deleted: false,
                    },
                    { value: 'ce:Checkout', display: 'Checkout' },
                    { value: 'Old Event', deleted: true },
                    { value: 'Add To Cart', hidden: true },
                ],
            }),
        );

        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'event_names',
                column: 'step_event',
            }),
            limit: 100,
        });

        const request = send.mock.calls[0][0] as LiveHttpRequest;
        expect(request.path).toBe('/api/2/events/list');
        expect(result.columns).toEqual([
            { name: 'step_event', type: 'string' },
        ]);
        expect(result.rows).toEqual([
            { step_event: 'Add To Cart' },
            { step_event: 'ce:Checkout' },
            { step_event: 'Signed Up' },
        ]);
    });

    it('keeps rows within the limit and says there were more', async () => {
        const { source } = connect(
            jsonResponse({
                data: {
                    series: [[1, 2, 3]],
                    xValues: ['2026-10-01', '2026-10-02', '2026-10-03'],
                },
            }),
        );
        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'sessions',
                ...RANGE,
                metrics: ['average'],
            }),
            limit: 2,
        });
        expect(result.rows).toHaveLength(2);
        expect(result.hasMoreRows).toBe(true);
    });

    it('says there were more rows when grouping reaches the group limit', async () => {
        const labels = Array.from({ length: 1000 }, (_, i) => `City ${i}`);
        const { source } = connect(
            jsonResponse({
                data: {
                    series: labels.map(() => [1]),
                    seriesLabels: labels,
                    seriesCollapsed: labels.map(() => [{ value: 1 }]),
                    xValues: ['2026-10-01'],
                },
            }),
        );
        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'segmentation',
                ...RANGE,
                interval: null,
                events: ['_all'],
                metrics: ['totals'],
                groupBy: 'city',
            }),
            limit: 5000,
        });
        expect(result.rows).toHaveLength(1000);
        expect(result.rows[0]).toMatchObject({ event_type: 'All events' });
        expect(result.hasMoreRows).toBe(true);
    });

    it('reads an empty grouped report as no rows', async () => {
        const { source } = connect(
            jsonResponse({
                data: {
                    series: [[0, 0]],
                    seriesCollapsed: [[0]],
                    seriesLabels: [0],
                    seriesMeta: [{ segmentIndex: 0 }],
                    xValues: ['2026-09-01', '2026-10-01'],
                },
            }),
        );
        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'users',
                ...RANGE,
                interval: 30,
                metrics: ['new'],
                groupBy: 'country',
            }),
            limit: 10,
        });
        expect(result.rows).toEqual([]);
    });

    it('refuses a group without a label instead of merging it', async () => {
        const { source } = connect(
            jsonResponse({
                data: {
                    series: [[1], [2]],
                    seriesLabels: ['Spain', {}],
                    seriesCollapsed: [[{ value: 1 }], [{ value: 2 }]],
                    xValues: ['2026-10-01'],
                },
            }),
        );
        await expect(
            source.run({
                query: JSON.stringify({
                    endpoint: 'segmentation',
                    ...RANGE,
                    interval: null,
                    events: ['Purchase'],
                    metrics: ['totals'],
                    groupBy: 'country',
                }),
                limit: 10,
            }),
        ).rejects.toThrow(/without a country label/);
    });

    it('refuses a malformed request before calling', async () => {
        const { send, source } = connect();
        await expect(
            source.run({
                query: JSON.stringify({
                    endpoint: 'funnel',
                    ...RANGE,
                    steps: ['Only one'],
                    conversionWindowDays: 30,
                }),
                limit: 10,
            }),
        ).rejects.toThrow(/at least two steps/);
        await expect(
            source.run({
                query: JSON.stringify({
                    endpoint: 'sessions',
                    start: '2026-10-05',
                    end: '2026-10-01',
                    metrics: ['average'],
                }),
                limit: 10,
            }),
        ).rejects.toBeInstanceOf(ParameterError);
        await expect(
            source.run({
                query: JSON.stringify({
                    endpoint: 'segmentation',
                    ...RANGE,
                    interval: 1,
                    events: ['A', 'B', 'C', 'D', 'E', 'F'],
                    metrics: ['totals', 'uniques', 'average', 'pct_dau'],
                    groupBy: null,
                }),
                limit: 10,
            }),
        ).rejects.toThrow(/events × metrics/);
        expect(send).not.toHaveBeenCalled();
    });

    it('refuses an unexpected response shape', async () => {
        const { source } = connect(jsonResponse({ data: { rows: [] } }));
        await expect(
            source.run({
                query: JSON.stringify({
                    endpoint: 'sessions',
                    ...RANGE,
                    metrics: ['average'],
                }),
                limit: 10,
            }),
        ).rejects.toThrow();
    });

    it.each([
        [
            401,
            'Invalid credentials',
            WarehouseConnectionError,
            /API key and secret key/,
        ],
        [403, 'Forbidden', WarehouseConnectionError, /data region/],
        [
            400,
            'Invalid e parameter',
            WarehouseQueryError,
            /rejected the request: Invalid e parameter/,
        ],
        [
            400,
            {
                error: {
                    http_code: 400,
                    message: 'Invalid chart definition',
                    metadata: { details: 'Invalid user property country' },
                },
            },
            WarehouseQueryError,
            /rejected the request: Invalid user property country\.$/,
        ],
        [
            403,
            {
                error: {
                    http_code: 403,
                    message: 'Unspecified Error',
                    metadata: { details: 'Invalid API Key' },
                },
            },
            WarehouseConnectionError,
            /denied access: Invalid API Key\./,
        ],
        [500, '<html>oops</html>', UnexpectedServerError, /returned 500\.$/],
    ])('explains a %i response', async (status, body, ErrorType, message) => {
        const { source } = connect(jsonResponse(body, status));
        const run = source.run({
            query: JSON.stringify({
                endpoint: 'sessions',
                ...RANGE,
                metrics: ['average'],
            }),
            limit: 10,
        });
        await expect(run).rejects.toBeInstanceOf(ErrorType);
        await expect(run).rejects.toThrow(message);
    });

    it('refuses an event name the project lacks, saying names are case-sensitive', async () => {
        const { source } = connect(jsonResponse('Invalid signed_up', 400));
        const run = source.run({
            query: JSON.stringify({
                endpoint: 'segmentation',
                ...RANGE,
                interval: 1,
                events: ['signed_up'],
                metrics: ['totals'],
                groupBy: null,
            }),
            limit: 10,
        });
        const error = await run.catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ParameterError);
        expect((error as ParameterError).message).toBe(
            'Amplitude has no event named "signed_up" in this project. Event names are case-sensitive raw names, not display names: copy them from Data > Events in Amplitude rather than trying other spellings.',
        );
        const { errorCode } = getLiveQueryFailure(error);
        expect(errorCode).toBe('live_source.refused.unknown_value');
        expect(isLiveSourceErrorReportable(errorCode!)).toBe(false);
    });

    it('refuses a user property the project lacks', async () => {
        const { source } = connect(
            jsonResponse(
                {
                    error: {
                        message: 'Invalid chart definition',
                        metadata: { details: 'Invalid user property country' },
                    },
                },
                400,
            ),
        );
        const run = source.run({
            query: JSON.stringify({
                endpoint: 'segmentation',
                ...RANGE,
                interval: 1,
                events: ['_all'],
                metrics: ['totals'],
                groupBy: 'country',
            }),
            limit: 10,
        });
        await expect(run).rejects.toThrow(
            'Amplitude has no user property "country" in this project.',
        );
    });

    it('filters and groups every event by an event property', async () => {
        const grouped = (event: string) =>
            jsonResponse({
                data: {
                    series: [[46], [13]],
                    seriesLabels: [
                        [0, '/onboarding'],
                        [0, '(none)'],
                    ],
                    seriesCollapsed: [[{ value: 46 }], [{ value: 13 }]],
                    xValues: [event],
                },
            });
        const { send, source } = connect(
            grouped('2026-10-01'),
            grouped('2026-10-01'),
        );

        const result = await source.run({
            query: JSON.stringify({
                endpoint: 'segmentation',
                ...RANGE,
                interval: null,
                events: ['Page Viewed', 'Signed Up'],
                metrics: ['totals'],
                groupBy: null,
                eventFilters: [
                    { prop: 'browser', op: 'is', values: ['Chrome'] },
                ],
                eventGroupBy: 'path',
            }),
            limit: 100,
        });

        const filters =
            '"filters":[{"subprop_type":"event","subprop_key":"browser","subprop_op":"is","subprop_value":["Chrome"]}]';
        const groupBy = '"group_by":[{"type":"event","value":"path"}]';
        expect(paramsOf(send, 0)[0]).toEqual([
            'e',
            `{"event_type":"Page Viewed",${filters},${groupBy}}`,
        ]);
        expect(paramsOf(send, 1)[0]).toEqual([
            'e',
            `{"event_type":"Signed Up",${filters},${groupBy}}`,
        ]);
        expect(paramsOf(send, 0)).toContainEqual(['limit', '1000']);
        expect(result.columns.map(({ name }) => name)).toEqual([
            'event_type',
            'event.path',
            'event_count',
        ]);
        expect(result.rows).toEqual([
            {
                event_type: 'Page Viewed',
                'event.path': '/onboarding',
                event_count: 46,
            },
            {
                event_type: 'Page Viewed',
                'event.path': '(none)',
                event_count: 13,
            },
            {
                event_type: 'Signed Up',
                'event.path': '/onboarding',
                event_count: 46,
            },
            {
                event_type: 'Signed Up',
                'event.path': '(none)',
                event_count: 13,
            },
        ]);
    });

    it('refuses grouping by a user and an event property together', async () => {
        const { source } = connect();
        await expect(
            source.run({
                query: JSON.stringify({
                    endpoint: 'segmentation',
                    ...RANGE,
                    interval: 1,
                    events: ['_all'],
                    metrics: ['totals'],
                    groupBy: 'country',
                    eventGroupBy: 'path',
                }),
                limit: 10,
            }),
        ).rejects.toThrow('Group by one user or event property, not both');
    });

    it('refuses an event property the project lacks', async () => {
        const { source } = connect(
            jsonResponse(
                {
                    error: {
                        message: 'Invalid chart definition',
                        metadata: {
                            details:
                                "Invalid event property 'nope'. This property does not exist on this event type",
                        },
                    },
                },
                400,
            ),
        );
        const run = source.run({
            query: JSON.stringify({
                endpoint: 'segmentation',
                ...RANGE,
                interval: 1,
                events: ['_all'],
                metrics: ['totals'],
                groupBy: null,
                eventGroupBy: 'nope',
            }),
            limit: 10,
        });
        const error = await run.catch((e: unknown) => e);
        expect((error as Error).message).toBe(
            'Amplitude has no event property "nope" in this project. Property names are case-sensitive raw names: copy them from Data > Properties in Amplitude, or Refresh the source.',
        );
        expect(getLiveQueryFailure(error).errorCode).toBe(
            'live_source.refused.unknown_value',
        );
    });

    describe('saved charts', () => {
        const saved = (queryType: string, data: unknown): LiveHttpResponse =>
            jsonResponse({ data, perQueryMetadata: [{ queryType }] });
        const segmentation = saved('MULTI_SEGMENTATION', {
            series: [
                [
                    { setId: '', value: 4 },
                    { setId: '', value: 6 },
                ],
            ],
            seriesCollapsed: [[{ setId: '', value: 9 }]],
            seriesLabels: [0],
            seriesMeta: [{ segmentIndex: 0, eventIndex: 0 }],
            xValues: ['2026-10-01', '2026-10-02'],
        });
        const request = (overrides: Record<string, unknown>) =>
            JSON.stringify({
                endpoint: 'saved_chart',
                chartId: 'yw8qnhzr',
                chartType: 'segmentation',
                dimensions: ['date'],
                metrics: ['value'],
                ...overrides,
            });

        it("reads a saved segmentation's points by date from the chart's id", async () => {
            const { send, source } = connect(segmentation);
            const result = await source.run({ query: request({}), limit: 100 });
            expect(send.mock.calls[0][0]).toMatchObject({
                method: 'GET',
                path: '/api/3/chart/yw8qnhzr/query',
            });
            expect(result.columns).toEqual([
                { name: 'date', type: 'date' },
                { name: 'value', type: 'number' },
            ]);
            expect(result.rows).toEqual([
                { date: '2026-10-01', value: 4 },
                { date: '2026-10-02', value: 6 },
            ]);
        });

        it("reads a saved segmentation's collapsed total without Date", async () => {
            const { source } = connect(segmentation);
            const result = await source.run({
                query: request({ dimensions: [] }),
                limit: 100,
            });
            expect(result.rows).toEqual([{ value: 9 }]);
        });

        it('refuses dropping a grouping the chart has several values of', async () => {
            const { source } = connect(
                saved('MULTI_SEGMENTATION', {
                    series: [[1], [2]],
                    seriesLabels: [
                        [0, 'Web'],
                        [0, 'iOS'],
                    ],
                    xValues: ['2026-10-01'],
                }),
            );
            await expect(
                source.run({ query: request({}), limit: 100 }),
            ).rejects.toThrow(
                'Amplitude chart yw8qnhzr has several values of Series, Series label: add them to the dimensions, or rows would repeat.',
            );
        });

        it('reads a saved funnel per segment, group and step', async () => {
            const { source } = connect(
                saved('FUNNEL', [
                    {
                        groupValue: '',
                        meta: { segmentIndex: 0 },
                        events: ['Sign Up', 'Purchase'],
                        cumulativeRaw: [94, 25],
                        cumulative: [1, 0.266],
                        stepByStep: [1, 0.266],
                        avgTransTimes: [10, 60_000],
                    },
                ]),
            );
            const result = await source.run({
                query: request({
                    chartId: '1np5syil',
                    chartType: 'funnel',
                    dimensions: ['segment_index', 'step_number', 'step_event'],
                    metrics: ['users', 'average_time_to_convert_seconds'],
                }),
                limit: 100,
            });
            expect(result.rows).toEqual([
                {
                    segment_index: 1,
                    step_number: 1,
                    step_event: 'Sign Up',
                    users: 94,
                    average_time_to_convert_seconds: null,
                },
                {
                    segment_index: 1,
                    step_number: 2,
                    step_event: 'Purchase',
                    users: 25,
                    average_time_to_convert_seconds: 60,
                },
            ]);
        });

        it('reads saved retention as the combined curve, or per cohort', async () => {
            const entry = (count: number) => ({ count, outof: 4 });
            const retention = () =>
                saved('RETENTION', {
                    series: [
                        {
                            dates: ['Oct 2, 2026', 'Oct 1, 2026'],
                            datetimes: ['2026-10-02', '2026-10-01'],
                            values: {
                                'Oct 2, 2026': [entry(2), entry(2), entry(1)],
                                'Oct 1, 2026': [entry(2), entry(2), entry(0)],
                            },
                            combined: [entry(4), entry(4), entry(1)],
                        },
                    ],
                    seriesLabels: [''],
                });
            const { source } = connect(retention(), retention());
            const combined = await source.run({
                query: request({
                    chartId: '9tsdo7bi',
                    chartType: 'retention',
                    dimensions: ['period'],
                    metrics: ['retention_rate'],
                }),
                limit: 100,
            });
            expect(combined.rows).toEqual([
                { period: 0, retention_rate: 1 },
                { period: 1, retention_rate: 0.25 },
            ]);
            const cohorts = await source.run({
                query: request({
                    chartId: '9tsdo7bi',
                    chartType: 'retention',
                    dimensions: ['date', 'period'],
                    metrics: ['retained_users'],
                }),
                limit: 100,
            });
            expect(cohorts.rows).toEqual([
                { date: '2026-10-01', period: 0, retained_users: 2 },
                { date: '2026-10-01', period: 1, retained_users: 0 },
                { date: '2026-10-02', period: 0, retained_users: 2 },
                { date: '2026-10-02', period: 1, retained_users: 1 },
            ]);
        });

        it('refuses a chart of another type, naming the explore to use', async () => {
            const { source } = connect(segmentation);
            await expect(
                source.run({
                    query: request({
                        chartType: 'funnel',
                        dimensions: ['step_number'],
                        metrics: ['users'],
                    }),
                    limit: 100,
                }),
            ).rejects.toThrow(
                'Amplitude chart yw8qnhzr is saved as Event Segmentation: read it from Saved segmentation, not Saved funnel.',
            );
        });

        it('refuses chart types saved chart explores do not read', async () => {
            const { source } = connect(saved('STICKINESS', {}));
            await expect(
                source.run({ query: request({}), limit: 100 }),
            ).rejects.toThrow('is a STICKINESS chart');
        });

        it('refuses a chart the project lacks', async () => {
            const { source } = connect(
                jsonResponse(
                    {
                        error: {
                            message: 'Unspecified Error',
                            metadata: { details: 'Chart not found' },
                        },
                    },
                    404,
                ),
            );
            const error = await source
                .run({ query: request({}), limit: 100 })
                .catch((e: unknown) => e);
            expect((error as Error).message).toMatch(
                /^Amplitude has no chart yw8qnhzr in this project/,
            );
            expect(getLiveQueryFailure(error).errorCode).toBe(
                'live_source.refused.unknown_value',
            );
        });

        it("refuses columns outside the chart type's and malformed ids before calling", async () => {
            const { send, source } = connect();
            await expect(
                source.run({
                    query: request({ metrics: ['users'] }),
                    limit: 100,
                }),
            ).rejects.toThrow("Read only the columns of the chart's type");
            await expect(
                source.run({
                    query: request({ chartId: '../users' }),
                    limit: 100,
                }),
            ).rejects.toThrow('Unknown chart id');
            expect(send).not.toHaveBeenCalled();
        });
    });

    it('passes on how long to wait after a 429', async () => {
        const { source } = connect(
            jsonResponse({ error: 'Too many requests' }, 429, {
                'retry-after': '30',
            }),
        );
        const run = source.run({
            query: JSON.stringify({
                endpoint: 'sessions',
                ...RANGE,
                metrics: ['average'],
            }),
            limit: 10,
        });
        await expect(run).rejects.toBeInstanceOf(TooManyRequestsError);
        await expect(run).rejects.toThrow(/retry in 30 seconds/);
    });
});

describe('toRetentionCohortDate', () => {
    it('picks the year that puts the cohort in the range', () => {
        expect(
            toRetentionCohortDate('Dec 30', '2026-12-15', '2027-01-10'),
        ).toBe('2026-12-30');
        expect(toRetentionCohortDate('Jan 4', '2026-12-15', '2027-01-10')).toBe(
            '2027-01-04',
        );
        expect(
            toRetentionCohortDate('2026-10-01', '2026-10-01', '2026-10-31'),
        ).toBe('2026-10-01');
        expect(
            toRetentionCohortDate('Oct 20, 2026', '2026-10-01', '2026-10-31'),
        ).toBe('2026-10-20');
        expect(
            toRetentionCohortDate('Nov 2026', '2026-08-01', '2026-11-23'),
        ).toBe('2026-11-01');
        expect(
            toRetentionCohortDate('Week 4', '2026-10-01', '2026-10-31'),
        ).toBe(null);
    });
});
