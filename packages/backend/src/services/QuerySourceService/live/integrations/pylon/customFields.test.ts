import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    SupportedDbtAdapter,
    TooManyRequestsError,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { pylonIntegration } from '.';
import {
    buildLiveExplore,
    type LiveExploreDefinition,
} from '../../explores/definition';
import { findAccessRule } from '../../integration';
import { connectLiveSource } from '../../liveSource.mock';
import { type LiveHttpRequest, type LiveHttpResponse } from '../../types';
import { compilePylonQuery } from './compile';
import { PYLON_EXPLORES, PYLON_ISSUES_EXPLORE } from './models';
import {
    PYLON_ACCOUNT_CUSTOM_FIELDS,
    PYLON_ISSUE_CUSTOM_FIELDS,
} from './pylon.fixtures';

const SETTINGS = { connector: ApiConnectorType.PYLON } as const;

const response = (body: unknown, status = 200): LiveHttpResponse => ({
    status,
    headers: {},
    body,
});

const DEFINITIONS: Record<string, LiveHttpResponse> = {
    issue: response(PYLON_ISSUE_CUSTOM_FIELDS),
    account: response(PYLON_ACCOUNT_CUSTOM_FIELDS),
    contact: response({ data: [], request_id: 'request' }),
};

/** Answers the custom-fields list by its object type. */
const connect = (answers: Record<string, LiveHttpResponse> = DEFINITIONS) => {
    const send = vi.fn((call: LiveHttpRequest) =>
        Promise.resolve(
            answers[call.query?.object_type ?? ''] ?? response({ data: [] }),
        ),
    );
    return {
        send,
        source: connectLiveSource(pylonIntegration, SETTINGS, send),
    };
};

const findExplore = (explores: LiveExploreDefinition[], name: string) => {
    const explore = explores.find((candidate) => candidate.name === name);
    if (!explore) throw new Error(`No ${name} explore`);
    return explore;
};

const build = (definition: LiveExploreDefinition) =>
    buildLiveExplore({
        definition,
        exploreName: `pylon_${definition.name}`,
        label: 'Pylon',
        connectionUuid: 'connection-uuid',
        integration: ApiConnectorType.PYLON,
        baseVersion: 1,
        capabilities: pylonIntegration.query.capabilities,
        warehouseSqlBuilder: warehouseSqlBuilderFromType(
            SupportedDbtAdapter.DUCKDB,
        ),
    });

const rule = (
    fieldId: string,
    operator: FilterOperator,
    values: unknown[],
): FilterRule => ({
    id: `${fieldId}-${operator}`,
    target: { fieldId },
    operator,
    values,
});

const query = (
    exploreName: string,
    overrides: Partial<MetricQuery>,
): MetricQuery => ({
    exploreName,
    dimensions: [],
    metrics: [],
    filters: {},
    sorts: [],
    limit: 10,
    tableCalculations: [],
    ...overrides,
});

const issuePage = (customFields: Record<string, unknown>) =>
    response({
        data: [
            {
                id: 'issue-1',
                number: 1,
                title: 'Issue 1',
                link: 'https://app.usepylon.com/issues?issueNumber=1',
                state: 'new',
                type: 'conversation',
                source: 'slack',
                account: null,
                assignee: null,
                team: null,
                number_of_touches: 0,
                tags: [],
                created_at: '2026-11-01T09:30:00Z',
                updated_at: '2026-11-02T10:00:00Z',
                custom_fields: customFields,
            },
        ],
        request_id: 'request',
    });

describe('Pylon custom fields', () => {
    it('lists the custom fields of issues, accounts and contacts on a Refresh', async () => {
        const { source, send } = connect();

        await source.scan();

        expect(
            send.mock.calls.map(([call]) => [
                call.method,
                call.path,
                call.query,
            ]),
        ).toEqual([
            ['GET', '/custom-fields', { object_type: 'issue' }],
            ['GET', '/custom-fields', { object_type: 'account' }],
            ['GET', '/custom-fields', { object_type: 'contact' }],
        ]);
    });

    it('adds a typed dimension per custom field, keeping the declared priority', async () => {
        const explores = await connect().source.discover();
        const issues = findExplore(explores, 'issues');
        const declared = PYLON_ISSUES_EXPLORE.dimensions.length;

        expect(
            issues.dimensions
                .slice(declared)
                .map(({ name, apiName, label, type, filterOperators }) => ({
                    name,
                    apiName,
                    label,
                    type,
                    filterOperators,
                })),
        ).toEqual([
            {
                name: 'custom_fields_product_area',
                apiName: 'custom_fields.product_area',
                label: 'Product Area',
                type: DimensionType.STRING,
                filterOperators: [
                    FilterOperator.EQUALS,
                    FilterOperator.NOT_EQUALS,
                    FilterOperator.NULL,
                    FilterOperator.NOT_NULL,
                ],
            },
            expect.objectContaining({
                name: 'custom_fields_chat_widget_os',
                apiName: 'custom_fields.chat_widget.os',
                type: DimensionType.STRING,
            }),
            expect.objectContaining({
                name: 'custom_fields_bot_replies',
                type: DimensionType.NUMBER,
                filterOperators: [
                    FilterOperator.GREATER_THAN,
                    FilterOperator.LESS_THAN,
                    FilterOperator.NULL,
                    FilterOperator.NOT_NULL,
                ],
            }),
            expect.objectContaining({
                name: 'custom_fields_escalated',
                type: DimensionType.BOOLEAN,
                filterOperators: [FilterOperator.EQUALS],
            }),
            expect.objectContaining({
                name: 'custom_fields_last_bot_reply_at',
                type: DimensionType.DATE,
            }),
            expect.objectContaining({
                name: 'custom_fields_title',
                apiName: 'custom_fields.title',
                label: 'Title (custom)',
            }),
        ]);
        expect(
            issues.dimensions.filter(({ name }) => name === 'priority'),
        ).toHaveLength(1);
        expect(
            issues.dimensions.find(
                ({ name }) => name === 'custom_fields_product_area',
            )?.aiHint,
        ).toBe(
            'Several values are joined with commas; "is" keeps records with any of them. Filter by option slug: charts (Charts), dashboards (Dashboards).',
        );
        expect(
            findExplore(explores, 'accounts')
                .dimensions.slice(-2)
                .map(({ name, type }) => [name, type]),
        ).toEqual([
            ['custom_fields_attio_tier', DimensionType.STRING],
            ['custom_fields_calendar_next_meeting_date', DimensionType.DATE],
        ]);
        expect(findExplore(explores, 'contacts').dimensions).toEqual(
            findExplore(PYLON_EXPLORES as never, 'contacts').dimensions,
        );
    });

    it("leaves out the custom fields of an object the token can't read", async () => {
        const { source } = connect({
            ...DEFINITIONS,
            issue: response({ errors: ['Forbidden'] }, 403),
        });

        const explores = await source.discover();

        expect(findExplore(explores, 'issues').dimensions).toEqual(
            PYLON_ISSUES_EXPLORE.dimensions,
        );
        expect(findExplore(explores, 'accounts').dimensions.length).toBe(
            findExplore(PYLON_EXPLORES as never, 'accounts').dimensions.length +
                2,
        );
    });

    it('fails a throttled Refresh, so the last good scan stays', async () => {
        const { source } = connect({
            ...DEFINITIONS,
            account: response({}, 429),
        });

        await expect(source.scan()).rejects.toBeInstanceOf(
            TooManyRequestsError,
        );
    });

    it.each([
        ['a revoked token', response({ errors: ['Unauthorized'] }, 401)],
        ['a server error', response({}, 502)],
    ])(
        'fails the Refresh on %s, so the last good scan stays',
        async (_, answer) => {
            const { source } = connect({ ...DEFINITIONS, contact: answer });

            await expect(source.scan()).rejects.toThrow();
        },
    );

    it('fails the Refresh when Pylon times out', async () => {
        const send = vi.fn((call: LiveHttpRequest) =>
            call.query?.object_type === 'account'
                ? Promise.reject(new Error('The request timed out'))
                : Promise.resolve(DEFINITIONS[call.query?.object_type ?? '']),
        );

        await expect(
            connectLiveSource(pylonIntegration, SETTINGS, send).scan(),
        ).rejects.toThrow('timed out');
    });

    it('reads every page of custom field definitions', async () => {
        const send = vi.fn((call: LiveHttpRequest) => {
            if (call.query?.object_type !== 'contact') {
                return Promise.resolve(response({ data: [] }));
            }
            const field = (slug: string) => ({
                slug,
                label: slug,
                type: 'text',
            });
            return Promise.resolve(
                call.query.cursor
                    ? response({ data: [field('region')] })
                    : response({
                          data: [field('tier')],
                          pagination: { cursor: 'next', has_next_page: true },
                      }),
            );
        });

        const explores = await connectLiveSource(
            pylonIntegration,
            SETTINGS,
            send,
        ).discover();

        expect(
            findExplore(explores, 'contacts')
                .dimensions.slice(-2)
                .map(({ name }) => name),
        ).toEqual(['custom_fields_tier', 'custom_fields_region']);
        expect(
            send.mock.calls
                .map(([call]) => call.query)
                .filter((q) => q?.object_type === 'contact'),
        ).toEqual([
            { object_type: 'contact' },
            { object_type: 'contact', cursor: 'next' },
        ]);
    });

    it('declares the filters custom number and boolean fields offer', () => {
        const { operators } = pylonIntegration.query.capabilities.filters;

        expect(operators.number).toEqual(
            expect.arrayContaining([
                FilterOperator.GREATER_THAN,
                FilterOperator.NULL,
                FilterOperator.NOT_NULL,
            ]),
        );
        expect(operators.boolean).toEqual([FilterOperator.EQUALS]);
    });

    it('keeps the explores of a scan stored before custom fields', () => {
        const extension = pylonIntegration.model.extend!({
            customObjects: [],
        });

        expect(extension.fields?.issues?.dimensions).toEqual([]);
    });

    it('lets a Refresh list custom fields, and nothing under them', () => {
        const { rules } = pylonIntegration.connection.access(
            SETTINGS,
            PYLON_EXPLORES,
        );

        expect(
            findAccessRule(rules, { method: 'GET', path: '/custom-fields' }),
        ).toMatchObject({ exact: true });
        expect(
            findAccessRule(rules, {
                method: 'GET',
                path: '/custom-fields/cf-1',
            }),
        ).toBeUndefined();
    });

    it('filters custom fields by slug, with their types', async () => {
        const issues = build(
            findExplore(await connect().source.discover(), 'issues'),
        );

        const { query: compiled } = compilePylonQuery({
            explore: issues,
            metricQuery: query(issues.name, {
                dimensions: [
                    'pylon_issues_number',
                    'pylon_issues_custom_fields_bot_replies',
                    'pylon_issues_custom_fields_escalated',
                    'pylon_issues_custom_fields_last_bot_reply_at',
                    'pylon_issues_custom_fields_product_area',
                ],
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            rule(
                                'pylon_issues_custom_fields_product_area',
                                FilterOperator.EQUALS,
                                ['charts'],
                            ),
                            rule(
                                'pylon_issues_custom_fields_bot_replies',
                                FilterOperator.GREATER_THAN,
                                [-1],
                            ),
                            rule(
                                'pylon_issues_custom_fields_escalated',
                                FilterOperator.EQUALS,
                                [true],
                            ),
                            rule(
                                'pylon_issues_custom_fields_last_bot_reply_at',
                                FilterOperator.IN_BETWEEN,
                                ['2026-11-01', '2026-11-10'],
                            ),
                            rule(
                                'pylon_issues_custom_fields_chat_widget_os',
                                FilterOperator.NULL,
                                [],
                            ),
                        ],
                    },
                },
            }),
            today: '2026-11-30',
        });
        const request = JSON.parse(compiled);

        expect(request.filters.slice(1)).toEqual([
            {
                field: 'product_area',
                operator: 'in',
                values: ['charts'],
            },
            { field: 'bot_replies', operator: 'greater_than', value: '-1' },
            { field: 'escalated', operator: 'in', values: ['true'] },
            {
                field: 'last_bot_reply_at',
                operator: 'time_range',
                values: ['2026-11-01T00:00:00Z', '2026-11-11T00:00:00Z'],
            },
            { field: 'chat_widget.os', operator: 'is_unset' },
        ]);
        expect(request.customFieldTypes).toEqual({
            'custom_fields.bot_replies': 'number',
            'custom_fields.escalated': 'boolean',
            'custom_fields.last_bot_reply_at': 'date',
        });
    });

    it('reads custom field values as their types', async () => {
        const send = vi.fn().mockResolvedValue(
            issuePage({
                bot_replies: { value: '3' },
                escalated: { value: 'true' },
                last_bot_reply_at: { value: '2026-11-04T13:00:00Z' },
                product_area: { value: '', values: ['charts', 'dashboards'] },
                'chat_widget.os': { value: 'macOS' },
                priority: { value: 'high' },
            }),
        );

        const result = await connectLiveSource(
            pylonIntegration,
            SETTINGS,
            send,
        ).run({
            query: JSON.stringify({
                kind: 'issues',
                filters: [],
                columns: [
                    'number',
                    'priority',
                    'custom_fields.bot_replies',
                    'custom_fields.escalated',
                    'custom_fields.last_bot_reply_at',
                    'custom_fields.product_area',
                    'custom_fields.chat_widget.os',
                    'custom_fields.missing',
                ],
                customFieldTypes: {
                    'custom_fields.bot_replies': 'number',
                    'custom_fields.escalated': 'boolean',
                    'custom_fields.last_bot_reply_at': 'date',
                },
            }),
            limit: 10,
        });

        expect(result.columns.slice(2, 5).map(({ type }) => type)).toEqual([
            DimensionType.NUMBER,
            DimensionType.BOOLEAN,
            DimensionType.DATE,
        ]);
        expect(result.rows).toEqual([
            {
                number: 1,
                priority: 'high',
                'custom_fields.bot_replies': 3,
                'custom_fields.escalated': true,
                'custom_fields.last_bot_reply_at': '2026-11-04',
                'custom_fields.product_area': 'charts, dashboards',
                'custom_fields.chat_widget.os': 'macOS',
                'custom_fields.missing': null,
            },
        ]);
    });
});
