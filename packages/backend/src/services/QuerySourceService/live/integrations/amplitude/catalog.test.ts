import {
    ApiConnectorType,
    FilterOperator,
    SupportedDbtAdapter,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { amplitudeIntegration } from '.';
import { buildLiveExplore } from '../../explores/definition';
import {
    connectLiveSource,
    getExploresWithDiscoveredFields,
} from '../../liveSource.mock';
import { type LiveHttpRequest } from '../../types';
import { AMPLITUDE_MAX_SCANNED_PROPERTIES } from './catalog';
import { compileAmplitudeQuery } from './compile';
import { AMPLITUDE_EXPLORES } from './models';

const userProperty = (name: string, extra: Record<string, unknown> = {}) => ({
    user_property: name,
    description: '',
    type: 'any',
    is_hidden: false,
    deleted: false,
    ...extra,
});

const eventProperty = (name: string, extra: Record<string, unknown> = {}) => ({
    event_type: null,
    event_property: name,
    description: '',
    type: 'any',
    is_hidden: false,
    ...extra,
});

/** Answers the Taxonomy API's user and event property lists. */
const connect = (users: unknown, events: unknown = { data: [] }) => {
    const send = vi.fn((request: LiveHttpRequest) =>
        Promise.resolve({
            status: 200,
            headers: {},
            body: request.path.endsWith('/event-property') ? events : users,
        }),
    );
    return {
        send,
        source: connectLiveSource(
            amplitudeIntegration,
            { connector: ApiConnectorType.AMPLITUDE },
            send,
        ),
    };
};

const toEventsExplore = async (
    source: ReturnType<typeof connect>['source'],
    name = 'events',
) => {
    const definition = (await source.discover()).find(
        (discovered) => discovered.name === name,
    )!;
    return buildLiveExplore({
        definition,
        exploreName: `amplitude_${name}`,
        label: 'Amplitude',
        connectionUuid: 'connection-uuid',
        integration: ApiConnectorType.AMPLITUDE,
        baseVersion: 1,
        capabilities: amplitudeIntegration.query.capabilities,
        warehouseSqlBuilder: warehouseSqlBuilderFromType(
            SupportedDbtAdapter.DUCKDB,
        ),
    });
};

const compileEvents = (
    explore: Awaited<ReturnType<typeof toEventsExplore>>,
    {
        dimensions,
        metrics = ['amplitude_events_event_count'],
        filters = [],
    }: {
        dimensions: string[];
        metrics?: string[];
        filters?: {
            fieldId: string;
            operator: FilterOperator;
            values: (string | number)[];
        }[];
    },
) =>
    JSON.parse(
        compileAmplitudeQuery({
            explore,
            metricQuery: {
                exploreName: explore.name,
                dimensions,
                metrics,
                filters: {
                    dimensions: {
                        id: 'root',
                        and: filters.map(({ fieldId, operator, values }) => ({
                            id: fieldId,
                            target: { fieldId },
                            operator,
                            values,
                        })),
                    },
                },
                sorts: [],
                limit: 500,
                tableCalculations: [],
            },
            today: '2026-11-09',
        }).query,
    );

describe('amplitudeCatalog discovery', () => {
    it("keeps the project's visible custom user properties from the Taxonomy API", async () => {
        const { send, source } = connect({
            success: true,
            data: [
                userProperty('country'),
                userProperty('gp:plan', { description: ' Billing plan ' }),
                userProperty('gp:flag_ai-insights'),
                userProperty('gp:old', { deleted: true }),
                userProperty('gp:secret', { is_hidden: true }),
                userProperty('gp:bad/name'),
            ],
        });

        expect(await source.scan()).toEqual({
            userProperties: [
                { name: 'gp:plan', description: 'Billing plan' },
                { name: 'gp:flag_ai-insights', description: null },
            ],
            eventProperties: [],
        });
        expect(send.mock.calls.map(([request]) => request.path).sort()).toEqual(
            ['/api/2/taxonomy/event-property', '/api/2/taxonomy/user-property'],
        );
    });

    it(`keeps at most ${AMPLITUDE_MAX_SCANNED_PROPERTIES} properties`, async () => {
        const { source } = connect({
            data: Array.from(
                { length: AMPLITUDE_MAX_SCANNED_PROPERTIES + 5 },
                (_, i) => userProperty(`gp:p${i}`),
            ),
        });
        const metadata = (await source.scan()) as {
            userProperties: unknown[];
        };
        expect(metadata.userProperties).toHaveLength(
            AMPLITUDE_MAX_SCANNED_PROPERTIES,
        );
    });

    it('adds each property as a user property dimension on Events, Users and Funnel', async () => {
        const { source } = connect({
            data: [userProperty('gp:plan', { description: 'Billing plan' })],
        });
        const discovered = await source.discover();

        expect(
            getExploresWithDiscoveredFields(AMPLITUDE_EXPLORES, discovered),
        ).toEqual(['events', 'users', 'funnel']);
        const events = discovered.find(({ name }) => name === 'events');
        expect(
            events?.dimensions.find(({ name }) => name === 'gp_plan'),
        ).toMatchObject({
            apiName: 'gp:plan',
            label: 'plan',
            description: 'Billing plan',
            groups: ['User properties'],
            filterOperators: ['equals', 'notEquals'],
        });
    });

    it('sends a custom property by its gp: name in segments and group-bys', async () => {
        const { source } = connect({
            data: [userProperty('gp:plan'), userProperty('gp:role')],
        });
        const explore = await toEventsExplore(source);
        const request = compileEvents(explore, {
            dimensions: ['amplitude_events_gp_plan'],
            filters: [
                {
                    fieldId: 'amplitude_events_gp_role',
                    operator: FilterOperator.NOT_EQUALS,
                    values: ['admin'],
                },
            ],
        });
        expect(request).toMatchObject({
            endpoint: 'segmentation',
            segments: [{ prop: 'gp:role', op: 'is not', values: ['admin'] }],
            groupBy: 'gp:plan',
        });
    });
});

describe('amplitudeCatalog event properties', () => {
    it('keeps each visible event property once', async () => {
        const { source } = connect(
            { data: [] },
            {
                data: [
                    eventProperty('path', { description: ' Page path ' }),
                    eventProperty('path', { event_type: 'Page Viewed' }),
                    eventProperty('$price'),
                    eventProperty('internal', { is_hidden: true }),
                    eventProperty('old', { deleted: true }),
                    eventProperty('bad/name'),
                ],
            },
        );
        expect(await source.scan()).toEqual({
            userProperties: [],
            eventProperties: [
                { name: 'path', description: 'Page path' },
                { name: '$price', description: null },
            ],
        });
    });

    it('adds each event property to Events and Funnel, apart from a user property of the same name', async () => {
        const { source } = connect(
            { data: [] },
            { data: [eventProperty('path'), eventProperty('os')] },
        );
        const discovered = await source.discover();

        expect(
            getExploresWithDiscoveredFields(AMPLITUDE_EXPLORES, discovered),
        ).toEqual(['events', 'funnel']);
        const events = discovered.find(({ name }) => name === 'events');
        expect(
            events?.dimensions.find(({ name }) => name === 'event_path'),
        ).toMatchObject({
            apiName: 'event.path',
            label: 'path',
            description:
                'The path event property, as sent to Amplitude with each event.',
            groups: ['Event properties'],
            filterOperators: ['equals', 'notEquals'],
        });
        expect(
            events?.dimensions.find(({ name }) => name === 'event_os'),
        ).toMatchObject({ apiName: 'event.os' });
        expect(
            events?.dimensions.find(({ name }) => name === 'os'),
        ).toMatchObject({ apiName: 'os' });
    });

    it('filters and groups every selected event by an event property', async () => {
        const { source } = connect(
            { data: [userProperty('gp:plan')] },
            { data: [eventProperty('path'), eventProperty('browser')] },
        );
        const explore = await toEventsExplore(source);
        const request = compileEvents(explore, {
            dimensions: [
                'amplitude_events_event_type',
                'amplitude_events_event_path',
            ],
            filters: [
                {
                    fieldId: 'amplitude_events_event_type',
                    operator: FilterOperator.EQUALS,
                    values: ['Page Viewed', 'Signed Up'],
                },
                {
                    fieldId: 'amplitude_events_event_browser',
                    operator: FilterOperator.EQUALS,
                    values: ['Chrome'],
                },
                {
                    fieldId: 'amplitude_events_gp_plan',
                    operator: FilterOperator.EQUALS,
                    values: ['pro'],
                },
            ],
        });
        expect(request).toEqual({
            endpoint: 'segmentation',
            start: '2026-10-10',
            end: '2026-11-08',
            segments: [{ prop: 'gp:plan', op: 'is', values: ['pro'] }],
            interval: null,
            events: ['Page Viewed', 'Signed Up'],
            metrics: ['totals'],
            groupBy: null,
            eventFilters: [{ prop: 'browser', op: 'is', values: ['Chrome'] }],
            eventGroupBy: 'path',
        });
    });

    it('groups by one user or event property at a time', async () => {
        const { source } = connect(
            { data: [userProperty('gp:plan')] },
            { data: [eventProperty('path')] },
        );
        const explore = await toEventsExplore(source);
        expect(() =>
            compileEvents(explore, {
                dimensions: [
                    'amplitude_events_gp_plan',
                    'amplitude_events_event_path',
                ],
            }),
        ).toThrow(/one user or event property at a time/);
    });
});

describe('amplitudeCatalog funnel event properties', () => {
    const steps = {
        fieldId: 'amplitude_funnel_step_event',
        operator: FilterOperator.EQUALS,
        values: ['Page Viewed', 'Signed Up'],
    };
    const toFunnel = async () => {
        const { source } = connect(
            { data: [userProperty('gp:plan')] },
            { data: [eventProperty('path'), eventProperty('chart_type')] },
        );
        return toEventsExplore(source, 'funnel');
    };

    it('filters the first step by an event property by default', async () => {
        const request = compileEvents(await toFunnel(), {
            dimensions: ['amplitude_funnel_step_number'],
            metrics: ['amplitude_funnel_users'],
            filters: [
                steps,
                {
                    fieldId: 'amplitude_funnel_event_path',
                    operator: FilterOperator.EQUALS,
                    values: ['/pricing', '/signup'],
                },
                {
                    fieldId: 'amplitude_funnel_conversion_window_days',
                    operator: FilterOperator.EQUALS,
                    values: [7],
                },
            ],
        });
        expect(request).toEqual({
            endpoint: 'funnel',
            start: '2026-10-10',
            end: '2026-11-08',
            steps: ['Page Viewed', 'Signed Up'],
            conversionWindowDays: 7,
            groupBy: null,
            stepFilters: [
                {
                    step: 1,
                    prop: 'path',
                    op: 'is',
                    values: ['/pricing', '/signup'],
                },
            ],
        });
    });

    it('filters and groups the step Event property step names', async () => {
        const request = compileEvents(await toFunnel(), {
            dimensions: [
                'amplitude_funnel_step_number',
                'amplitude_funnel_event_chart_type',
            ],
            metrics: ['amplitude_funnel_users'],
            filters: [
                steps,
                {
                    fieldId: 'amplitude_funnel_event_chart_type',
                    operator: FilterOperator.NOT_EQUALS,
                    values: ['table'],
                },
                {
                    fieldId: 'amplitude_funnel_property_step',
                    operator: FilterOperator.EQUALS,
                    values: [2],
                },
            ],
        });
        expect(request).toMatchObject({
            steps: ['Page Viewed', 'Signed Up'],
            groupBy: null,
            stepFilters: [
                {
                    step: 2,
                    prop: 'chart_type',
                    op: 'is not',
                    values: ['table'],
                },
            ],
            stepGroupBy: { step: 2, prop: 'chart_type' },
        });
    });

    it('refuses an Event property step the funnel lacks', async () => {
        const explore = await toFunnel();
        expect(() =>
            compileEvents(explore, {
                dimensions: ['amplitude_funnel_step_number'],
                metrics: ['amplitude_funnel_users'],
                filters: [
                    steps,
                    {
                        fieldId: 'amplitude_funnel_event_path',
                        operator: FilterOperator.EQUALS,
                        values: ['/pricing'],
                    },
                    {
                        fieldId: 'amplitude_funnel_property_step',
                        operator: FilterOperator.EQUALS,
                        values: [3],
                    },
                ],
            }),
        ).toThrow(/one step of the funnel, from 1 to 2/);
    });

    it('refuses Event property step without an event property', async () => {
        const explore = await toFunnel();
        expect(() =>
            compileEvents(explore, {
                dimensions: ['amplitude_funnel_step_number'],
                metrics: ['amplitude_funnel_users'],
                filters: [
                    steps,
                    {
                        fieldId: 'amplitude_funnel_property_step',
                        operator: FilterOperator.EQUALS,
                        values: [2],
                    },
                ],
            }),
        ).toThrow(/add an event property filter or dimension/);
    });

    it('groups a funnel by one user or event property at a time', async () => {
        const explore = await toFunnel();
        expect(() =>
            compileEvents(explore, {
                dimensions: [
                    'amplitude_funnel_gp_plan',
                    'amplitude_funnel_event_path',
                ],
                metrics: ['amplitude_funnel_users'],
                filters: [steps],
            }),
        ).toThrow(/one user or event property at a time/);
    });
});
