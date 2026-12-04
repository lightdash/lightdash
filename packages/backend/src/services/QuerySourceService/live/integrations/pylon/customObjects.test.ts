import {
    ApiConnectorType,
    FilterOperator,
    LIVE_INTEGRATION_CATALOG,
    ParameterError,
    SupportedDbtAdapter,
    TooManyRequestsError,
    type MetricQuery,
    type PylonApiSource,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { pylonIntegration } from '.';
import {
    buildLiveExplore,
    type LiveExploreDefinition,
} from '../../explores/definition';
import { findAccessRule } from '../../integration';
import { connectLiveSource } from '../../liveSource.mock';
import { type LiveHttpResponse } from '../../types';
import { compilePylonQuery } from './compile';
import { PYLON_EXPLORES } from './models';
import { pylonCustomObject, pylonCustomObjectPage } from './pylon.fixtures';

const SETTINGS: PylonApiSource = {
    connector: ApiConnectorType.PYLON,
    customObjectTypes: ['renewals', 'accounts'],
};

const response = (body: unknown, status = 200): LiveHttpResponse => ({
    status,
    headers: {},
    body,
});

/** Answers each call by its path, else with one page of renewals. */
const connect = (
    answers: Record<string, LiveHttpResponse> = {},
    settings: PylonApiSource = SETTINGS,
) => {
    const send = vi.fn((call: { path: string }) =>
        Promise.resolve(
            answers[call.path] ??
                response(
                    pylonCustomObjectPage([
                        pylonCustomObject('r1'),
                        pylonCustomObject('r2', {
                            custom_fields: {
                                owner_note: { slug: 'owner_note', value: 'x' },
                                name: { slug: 'name', value: 'clash' },
                            },
                        }),
                    ]),
                ),
        ),
    );
    return {
        send,
        source: connectLiveSource(pylonIntegration, settings, send),
    };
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

const findExplore = (explores: LiveExploreDefinition[], name: string) => {
    const explore = explores.find((candidate) => candidate.name === name);
    if (!explore) throw new Error(`No ${name} explore`);
    return explore;
};

describe('Pylon custom objects', () => {
    it('reads no custom objects and adds none when the source names no types', async () => {
        const { source, send } = connect(
            {},
            { connector: ApiConnectorType.PYLON },
        );

        const explores = await source.discover();

        expect(
            send.mock.calls.filter(([call]) =>
                call.path.startsWith('/custom-objects'),
            ),
        ).toEqual([]);
        expect(explores.map(({ name }) => name)).toEqual(
            PYLON_EXPLORES.map(({ name }) => name),
        );
    });

    it('offers each named type as an explore, with the custom fields its records carry', async () => {
        const { source, send } = connect();

        const explores = await source.discover();

        expect(
            send.mock.calls
                .map(([call]) => call)
                .filter((call) => call.path.startsWith('/custom-objects')),
        ).toEqual([
            expect.objectContaining({
                method: 'POST',
                path: '/custom-objects/renewals/search',
                body: { limit: 100 },
            }),
            expect.objectContaining({
                path: '/custom-objects/accounts/search',
            }),
        ]);
        expect(explores.map(({ name }) => name)).toEqual([
            ...PYLON_EXPLORES.map(({ name }) => name),
            'renewals',
            // A type named like a fixed explore keeps out of its way
            'custom_accounts',
        ]);
        const renewals = findExplore(explores, 'renewals');
        expect(renewals).toMatchObject({
            apiName: 'renewals',
            label: 'Renewals',
            dateRange: null,
        });
        expect(
            renewals.dimensions.map(({ name, apiName, label }) => [
                name,
                apiName,
                label,
            ]),
        ).toEqual([
            ['id', 'id', 'ID'],
            ['name', 'name', 'Name'],
            ['account_name', 'account_name', 'Account'],
            ['account_id', 'account_id', 'Account ID'],
            ['created_at', 'created_at', 'Created'],
            ['updated_at', 'updated_at', 'Updated'],
            ['custom_fields_stage', 'custom_fields.stage', 'Stage'],
            ['custom_fields_products', 'custom_fields.products', 'Products'],
            [
                'custom_fields_renewal_date',
                'custom_fields.renewal-date',
                'Renewal date',
            ],
            [
                'custom_fields_owner_note',
                'custom_fields.owner_note',
                'Owner note',
            ],
            ['custom_fields_name', 'custom_fields.name', 'Name'],
        ]);
        expect(renewals.aiHint).toContain('at most 999 records');
        expect(
            renewals.dimensions.find(({ name }) => name === 'account_name')
                ?.aiHint,
        ).toBe('Filter Account ID, not this field.');
    });

    it('keeps the custom fields an earlier Refresh saw', async () => {
        const first = await connect().source.scan();
        const { source } = connect({
            '/custom-objects/renewals/search': response(
                pylonCustomObjectPage([]),
            ),
        });

        const metadata = await source.scan(first);

        expect(metadata).toMatchObject({
            customObjects: [
                {
                    type: 'renewals',
                    fields: expect.arrayContaining([
                        'stage',
                        'products',
                        'owner_note',
                    ]),
                },
                expect.anything(),
            ],
        });
    });

    it('fails the Refresh naming a type Pylon refuses, so the last good scan stays', async () => {
        const { source } = connect({
            '/custom-objects/accounts/search': response(
                { errors: ['Custom objects are not enabled'] },
                403,
            ),
        });

        await expect(source.scan()).rejects.toThrow(ParameterError);
        await expect(source.scan()).rejects.toThrow(
            'Pylon couldn\'t read the custom object type "accounts"',
        );
    });

    it('fails a throttled Refresh as throttled', async () => {
        const { source } = connect({
            '/custom-objects/renewals/search': response({}, 429),
        });

        await expect(source.scan()).rejects.toBeInstanceOf(
            TooManyRequestsError,
        );
    });

    it('lets a source search only the custom object types it names', async () => {
        const explores = await connect().source.discover();
        const { rules } = pylonIntegration.connection.access(
            SETTINGS,
            explores,
        );
        const search = (type: string) => ({
            method: 'POST' as const,
            path: `/custom-objects/${type}/search`,
        });

        expect(findAccessRule(rules, search('renewals'))).toMatchObject({
            exact: true,
            entry: 'renewals',
        });
        expect(findAccessRule(rules, search('secrets'))).toBeUndefined();
        expect(
            findAccessRule(rules, {
                method: 'GET',
                path: '/custom-objects/renewals',
            }),
        ).toBeUndefined();
        expect(
            findAccessRule(
                pylonIntegration.connection.access(
                    { connector: ApiConnectorType.PYLON },
                    explores,
                ).rules,
                search('renewals'),
            ),
        ).toBeUndefined();
    });

    it('compiles filters on record and custom fields into one search', async () => {
        const renewals = build(
            findExplore(await connect().source.discover(), 'renewals'),
        );
        const metricQuery: MetricQuery = {
            exploreName: renewals.name,
            dimensions: [
                'pylon_renewals_name',
                'pylon_renewals_custom_fields_stage',
                'pylon_renewals_account_name',
            ],
            metrics: [],
            filters: {
                dimensions: {
                    id: 'root',
                    and: [
                        {
                            id: 'stage',
                            target: {
                                fieldId: 'pylon_renewals_custom_fields_stage',
                            },
                            operator: FilterOperator.EQUALS,
                            values: ['negotiation'],
                        },
                        {
                            id: 'account',
                            target: { fieldId: 'pylon_renewals_account_id' },
                            operator: FilterOperator.EQUALS,
                            values: ['acc-1'],
                        },
                    ],
                },
            },
            sorts: [],
            limit: 10,
            tableCalculations: [],
        };

        const { query } = compilePylonQuery({
            explore: renewals,
            metricQuery,
            today: '2026-11-30',
        });

        expect(JSON.parse(query)).toEqual({
            kind: 'custom_objects',
            type: 'renewals',
            filters: [
                { field: 'stage', operator: 'in', values: ['negotiation'] },
                { field: 'account', operator: 'in', values: ['acc-1'] },
            ],
            columns: ['name', 'custom_fields.stage', 'account_name'],
        });
    });

    it('reads records page by page, with account names and joined values', async () => {
        const send = vi
            .fn()
            .mockResolvedValueOnce(
                response(
                    pylonCustomObjectPage([pylonCustomObject('r1')], 'next'),
                ),
            )
            .mockResolvedValueOnce(
                response(
                    pylonCustomObjectPage([
                        pylonCustomObject('r2', {
                            relations: null,
                            custom_fields: null,
                        }),
                    ]),
                ),
            )
            .mockResolvedValueOnce(
                response({
                    data: [
                        {
                            id: 'acc-1',
                            name: 'Acme',
                            type: 'customer',
                            created_at: '2025-01-01T00:00:00Z',
                        },
                    ],
                }),
            );
        const source = connectLiveSource(pylonIntegration, SETTINGS, send);

        const result = await source.run({
            query: JSON.stringify({
                kind: 'custom_objects',
                type: 'renewals',
                filters: [],
                columns: [
                    'id',
                    'account_name',
                    'created_at',
                    'custom_fields.products',
                    'custom_fields.renewal-date',
                ],
            }),
            limit: 500,
        });

        expect(send.mock.calls.map(([call]) => [call.path, call.body])).toEqual(
            [
                ['/custom-objects/renewals/search', { limit: 100 }],
                [
                    '/custom-objects/renewals/search',
                    { limit: 100, cursor: 'next' },
                ],
                [
                    '/accounts/search',
                    expect.objectContaining({
                        filter: {
                            field: 'account_id',
                            operator: 'in',
                            values: ['acc-1'],
                        },
                    }),
                ],
            ],
        );
        expect(result.rows).toEqual([
            {
                id: 'r1',
                account_name: 'Acme',
                created_at: '2026-10-01',
                'custom_fields.products': 'support_plus, analytics',
                'custom_fields.renewal-date': '2027-01-31',
            },
            {
                id: 'r2',
                account_name: null,
                created_at: '2026-10-01',
                'custom_fields.products': null,
                'custom_fields.renewal-date': null,
            },
        ]);
        expect(result.hasMoreRows).toBe(false);
    });

    it.each([
        [{ kind: 'custom_objects', columns: ['id'] }, 'take a type'],
        [
            { kind: 'custom_objects', type: '../issues', columns: ['id'] },
            'type must be a Pylon custom object type slug',
        ],
        [
            { kind: 'issues', type: 'renewals', columns: ['number'] },
            'take a type',
        ],
        [
            { kind: 'issues', columns: ['custom_fields.a/b'] },
            "isn't a issues column",
        ],
    ])('refuses a malformed request %#', async (request, message) => {
        const send = vi.fn();

        await expect(
            connectLiveSource(pylonIntegration, SETTINGS, send).run({
                query: JSON.stringify({ filters: [], ...request }),
                limit: 10,
            }),
        ).rejects.toThrow(message);
        expect(send).not.toHaveBeenCalled();
    });

    it('stores the types an admin names, each once', () => {
        const { settings, getTarget } =
            LIVE_INTEGRATION_CATALOG[ApiConnectorType.PYLON];

        const parsed = settings.parse({
            connector: ApiConnectorType.PYLON,
            customObjectTypes: ['renewals', 'renewals', 'projects'],
        });

        expect(parsed.customObjectTypes).toEqual(['renewals', 'projects']);
        expect(getTarget(parsed)).toBe('Pylon workspace: renewals, projects');
        expect(
            settings.safeParse({
                connector: ApiConnectorType.PYLON,
                customObjectTypes: ['../issues'],
            }).success,
        ).toBe(false);
    });
});
