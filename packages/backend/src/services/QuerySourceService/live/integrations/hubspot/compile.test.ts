import {
    ApiConnectorType,
    FilterOperator,
    getApiSourceQueryIssues,
    getItemMap,
    ParameterError,
    SupportedDbtAdapter,
    UnitOfTime,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { hubspotIntegration } from '.';
import { type LiveTransport } from '../../calls';
import { compileLiveMetricQuery } from '../../explores/build';
import {
    assertLiveQuery,
    buildLiveExplore,
    type LiveExploreDefinition,
} from '../../explores/definition';
import { connectLiveSource } from '../../liveSource.mock';
import {
    runLiveLocalStepOnFetches,
    toNarrowedRowLimitError,
} from '../../pipeline/pipeline';
import { getSingleLiveFetch, planLiveQuery } from '../../pipeline/plan';
import { type LiveHttpResponse } from '../../types';
import { HUBSPOT_MAX_ROWS } from './api';
import {
    isHubspotSystemProperty,
    toHubspotOwnerLabels,
    toHubspotPropertyColumns,
} from './catalog';
import { compileHubspotQuery } from './compile';
import {
    HUBSPOT_DEAL_PROPERTIES,
    HUBSPOT_OWNER_PROPERTIES,
    HUBSPOT_OWNERS,
    hubspotDeal,
    hubspotSearchPage,
} from './hubspot.fixtures';
import { HUBSPOT_EXPLORES } from './models';

const [DEALS_EXPLORE] = HUBSPOT_EXPLORES;

/** The object's explore as a Refresh that read `properties` and `owners` builds it. */
const withHubspotPropertyFields = (
    definition: LiveExploreDefinition,
    properties: unknown,
    owners?: unknown[],
): LiveExploreDefinition => {
    const extra = hubspotIntegration.model.extend?.({
        properties: { [definition.name]: properties },
        ...(owners ? { owners } : {}),
    }).fields?.[definition.name];
    return {
        ...definition,
        dimensions: [...definition.dimensions, ...(extra?.dimensions ?? [])],
    };
};

const DEFINITION = withHubspotPropertyFields(
    DEALS_EXPLORE,
    HUBSPOT_DEAL_PROPERTIES,
);

const DEALS = buildLiveExplore({
    definition: DEFINITION,
    exploreName: 'hubspot_deals',
    label: 'HubSpot deals',
    connectionUuid: 'connection-uuid',
    integration: ApiConnectorType.HUBSPOT,
    baseVersion: 1,
    capabilities: hubspotIntegration.query.capabilities,
    warehouseSqlBuilder: warehouseSqlBuilderFromType(
        SupportedDbtAdapter.DUCKDB,
    ),
});

const field = (name: string) => `hubspot_deals_${name}`;

const rule = (
    name: string,
    operator: FilterOperator,
    values: unknown[],
    settings?: FilterRule['settings'],
): FilterRule => ({
    id: `${name}-${operator}-${values.join(',')}`,
    target: { fieldId: field(name) },
    operator,
    values,
    ...(settings ? { settings } : {}),
});

const query = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
    exploreName: DEALS.name,
    dimensions: [field('dealname')],
    metrics: [],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
    ...overrides,
});

const filtered = (...rules: FilterRule[]): Partial<MetricQuery> => ({
    filters: { dimensions: { id: 'root', and: rules } },
});

const compile = (metricQuery: MetricQuery) =>
    JSON.parse(
        compileHubspotQuery({
            explore: DEALS,
            metricQuery,
            today: '2026-11-19',
        }).query,
    );

describe('HubSpot fields', () => {
    it('adds a dimension per readable property, people’s own first', () => {
        const names = DEFINITION.dimensions.map(({ name }) => name);
        expect(names).toEqual([
            'record_id',
            'created_at',
            'updated_at',
            'dealname',
            'amount',
            'dealstage',
            'dealstage_label',
            'closedate',
            'contract_date',
            'deal_tags',
            'hs_is_closed_won',
            // The declared Count has its name, so the core adds a suffix
            'count_2',
            'hs_analytics_latest_source_data_1',
        ]);
    });

    it('keeps every readable property as a column, keyed uniquely', () => {
        const keys = toHubspotPropertyColumns(
            {
                results: [
                    { name: 'id', label: 'ID', type: 'string' },
                    { name: 'count', label: 'Count', type: 'number' },
                    {
                        name: 'stage',
                        label: 'Stage',
                        type: 'enumeration',
                        options: [{ value: 'a', label: 'A' }],
                    },
                    { name: 'stage_label', label: 'Label', type: 'string' },
                ],
            },
            undefined,
            ['id', 'created_at', 'updated_at', 'total'],
        ).map(({ key, vendorKey }) => [key, vendorKey]);
        expect(keys).toEqual([
            ['id_2', 'id'],
            ['count', 'count'],
            ['stage', 'stage'],
            ['stage_label_2', 'stage:label'],
            ['stage_label', 'stage_label'],
        ]);
    });

    it('states what HubSpot says of a property: checkboxes hold several values, labels derive from their property', () => {
        const byKey = Object.fromEntries(
            toHubspotPropertyColumns(HUBSPOT_DEAL_PROPERTIES).map((col) => [
                col.key,
                col,
            ]),
        );
        expect(byKey.deal_tags.multiple).toBe(true);
        expect(byKey.hs_is_closed_won.multiple).toBeUndefined();
        expect(byKey.dealstage_label).toMatchObject({
            label: 'Deal Stage',
            derived: { from: 'dealstage', as: 'label' },
        });
        expect(byKey.hs_analytics_latest_source_data_1.system).toBe(true);
    });

    it('types properties and lists option values for agents', () => {
        const byName = Object.fromEntries(
            DEFINITION.dimensions.map((dimension) => [
                dimension.name,
                dimension,
            ]),
        );
        expect(byName.amount.type).toBe('number');
        expect(byName.closedate.type).toBe('timestamp');
        expect(byName.contract_date.type).toBe('date');
        expect(byName.hs_is_closed_won.type).toBe('boolean');
        expect(byName.dealstage.description).toBeUndefined();
        expect(byName.dealstage.aiHint).toBe(
            "Values are HubSpot's internal option names: appointmentscheduled (Appointment Scheduled), closedwon (Closed Won).",
        );
        expect(byName.deal_tags.aiHint).toContain('semicolons');
        expect(byName.dealname.description).toBe('The name given to this deal');
        expect(byName.dealname.aiHint).toBe(
            "Text 'contains' matches whole words or part of one word.",
        );
        expect(byName.amount.aiHint).toBeUndefined();
    });

    it('adds a label field next to a dropdown whose labels differ from its values', () => {
        const byName = Object.fromEntries(
            DEFINITION.dimensions.map((dimension) => [
                dimension.name,
                dimension,
            ]),
        );
        expect(byName.dealstage).toMatchObject({
            apiName: 'dealstage',
            label: 'Deal Stage (internal value)',
        });
        expect(byName.dealstage_label).toMatchObject({
            apiName: 'dealstage:label',
            label: 'Deal Stage',
            type: 'string',
            valueLabels: {
                appointmentscheduled: 'Appointment Scheduled',
                closedwon: 'Closed Won',
            },
        });
        expect(byName.dealstage_label.aiHint).toContain(
            'Filter with these labels: Appointment Scheduled, Closed Won.',
        );
        // No options, so nothing to label
        expect(byName.deal_tags_label).toBeUndefined();
        expect(
            DEALS.apiSource?.fields[field('dealstage_label')].valueLabels,
        ).toEqual(byName.dealstage_label.valueLabels);
    });

    it('names declared fields as HubSpot does', () => {
        expect(DEALS_EXPLORE.dimensions.map(({ label }) => label)).toEqual([
            'Record ID',
            'Create Date',
            'Last Modified Date',
        ]);
    });

    it('keeps most hs_ properties out of the default list', () => {
        expect(isHubspotSystemProperty('hs_secret_thing')).toBe(true);
        expect(
            isHubspotSystemProperty('hs_analytics_latest_source_data_1'),
        ).toBe(true);
        expect(isHubspotSystemProperty('hs_is_closed_won')).toBe(false);
        expect(isHubspotSystemProperty('dealname')).toBe(false);
    });

    it('builds one explore per object, tickets and leads included', () => {
        expect(
            HUBSPOT_EXPLORES.map(({ name, label }) => [name, label]),
        ).toEqual([
            ['deals', 'Deals'],
            ['contacts', 'Contacts'],
            ['companies', 'Companies'],
            ['tickets', 'Tickets'],
            ['leads', 'Leads'],
            ['pipeline_stages', 'Pipeline stages'],
        ]);
    });

    it('shows ticket pipeline and stage by default', () => {
        expect(isHubspotSystemProperty('hs_pipeline')).toBe(false);
        expect(isHubspotSystemProperty('hs_pipeline_stage')).toBe(false);
        expect(isHubspotSystemProperty('hs_ticket_priority')).toBe(false);
    });

    it('lists every pipeline stage with its label, past the usual cap', () => {
        const options = Array.from({ length: 20 }, (_, index) => ({
            value: `${index + 1}`,
            label: `Stage ${index + 1}`,
        }));
        const [stage] = withHubspotPropertyFields(HUBSPOT_EXPLORES[3], {
            results: [
                {
                    name: 'hs_pipeline_stage',
                    label: 'Ticket status',
                    type: 'enumeration',
                    options,
                },
            ],
        }).dimensions.filter(({ name }) => name === 'hs_pipeline_stage');
        expect(stage.aiHint).toContain('1 (Stage 1)');
        expect(stage.aiHint).toContain('20 (Stage 20)');
        expect(stage.aiHint).not.toContain('more');
    });

    it('names owners by full name, then email, adding the email when two share a name', () => {
        expect(toHubspotOwnerLabels(HUBSPOT_OWNERS)).toEqual({
            owners: {
                '101': 'Ada Lovelace',
                '102': 'Alex Kim (alex.one@example.com)',
                '103': 'Alex Kim (alex.two@example.com)',
                '104': 'noname@example.com',
                '105': 'Grace Hopper',
            },
            teams: { '7': 'Sales', '8': 'Support' },
        });
        // Without the owners scope a scan reads none
        expect(toHubspotOwnerLabels(undefined)).toEqual({
            owners: {},
            teams: {},
        });
        // An active owner listed again as archived keeps the active name
        expect(
            toHubspotOwnerLabels([
                { id: '1', firstName: 'Now' },
                { id: '1', firstName: 'Then', archived: true },
                { email: 'no-id@example.com' },
            ]).owners,
        ).toEqual({ '1': 'Now' });
    });

    it('adds a name field next to owner and team properties, custom owner ones included', () => {
        const byName = Object.fromEntries(
            withHubspotPropertyFields(
                DEALS_EXPLORE,
                HUBSPOT_OWNER_PROPERTIES,
                HUBSPOT_OWNERS,
            ).dimensions.map((dimension) => [dimension.name, dimension]),
        );
        expect(byName.hubspot_owner_id).toMatchObject({
            apiName: 'hubspot_owner_id',
            label: 'Deal owner (internal value)',
        });
        expect(byName.hubspot_owner_id.aiHint).toBe(
            'Values are HubSpot IDs; the "Deal owner" field shows names.',
        );
        expect(byName.hubspot_owner_id_label).toMatchObject({
            apiName: 'hubspot_owner_id:label',
            label: 'Deal owner',
            valueLabels: toHubspotOwnerLabels(HUBSPOT_OWNERS).owners,
        });
        expect(byName.hubspot_owner_id_label.aiHint).toContain(
            'Filter with these labels: Ada Lovelace, Alex Kim (alex.one@example.com)',
        );
        expect(byName.account_manager_label.valueLabels).toEqual(
            byName.hubspot_owner_id_label.valueLabels,
        );
        expect(byName.hubspot_team_id_label).toMatchObject({
            apiName: 'hubspot_team_id:label',
            label: 'HubSpot Team',
            valueLabels: { '7': 'Sales', '8': 'Support' },
        });
    });

    it('keeps owner IDs alone when the scan read no owners', () => {
        const names = withHubspotPropertyFields(
            DEALS_EXPLORE,
            HUBSPOT_OWNER_PROPERTIES,
        ).dimensions.map(({ name }) => name);
        expect(names).toContain('hubspot_owner_id');
        expect(names).not.toContain('hubspot_owner_id_label');
        expect(names).not.toContain('hubspot_team_id_label');
    });

    it('keeps the declared fields when the list is unreadable', () => {
        expect(withHubspotPropertyFields(DEALS_EXPLORE, {})).toEqual(
            DEALS_EXPLORE,
        );
    });
});

describe('compileHubspotQuery', () => {
    it('lists the selected properties with their types and one native sort', () => {
        expect(
            compile(
                query({
                    dimensions: [
                        field('record_id'),
                        field('dealname'),
                        field('amount'),
                        field('closedate'),
                    ],
                    sorts: [{ fieldId: field('amount'), descending: true }],
                }),
            ),
        ).toEqual({
            kind: 'records',
            object: 'deals',
            columns: [
                { name: 'id', type: 'string' },
                { name: 'dealname', type: 'string' },
                { name: 'amount', type: 'number' },
                { name: 'closedate', type: 'timestamp' },
            ],
            filters: [],
            sort: { propertyName: 'amount', direction: 'DESCENDING' },
        });
    });

    it('never sorts on our side', () => {
        const { localSorts } = compileHubspotQuery({
            explore: DEALS,
            metricQuery: query({
                sorts: [{ fieldId: field('dealname'), descending: false }],
            }),
            today: '2026-11-19',
        });
        expect(localSorts).toEqual([]);
    });

    it('refuses a second sort, which HubSpot can’t apply', () => {
        expect(() =>
            compile(
                query({
                    sorts: [
                        { fieldId: field('amount'), descending: true },
                        { fieldId: field('dealname'), descending: false },
                    ],
                }),
            ),
        ).toThrow(ParameterError);
    });

    it('turns text, choice, number and boolean filters into one group', () => {
        expect(
            compile(
                query(
                    filtered(
                        rule('dealname', FilterOperator.INCLUDE, ['renewal']),
                        rule('dealstage', FilterOperator.EQUALS, [
                            'closedwon',
                            'AppointmentScheduled',
                        ]),
                        rule('dealstage', FilterOperator.NOT_EQUALS, ['lost']),
                        rule('amount', FilterOperator.IN_BETWEEN, [100, 5000]),
                        rule('hs_is_closed_won', FilterOperator.EQUALS, [true]),
                    ),
                ),
            ).filters,
        ).toEqual([
            {
                propertyName: 'dealname',
                operator: 'CONTAINS_TOKEN',
                value: '*renewal*',
            },
            {
                propertyName: 'dealstage',
                operator: 'IN',
                values: ['closedwon', 'appointmentscheduled'],
            },
            { propertyName: 'dealstage', operator: 'NEQ', value: 'lost' },
            {
                propertyName: 'amount',
                operator: 'BETWEEN',
                value: '100',
                highValue: '5000',
            },
            { propertyName: 'hs_is_closed_won', operator: 'EQ', value: 'true' },
        ]);
    });

    it('turns "is not null" and "is null" into HAS_PROPERTY and NOT_HAS_PROPERTY', () => {
        const metricQuery = query(
            filtered(
                rule('dealname', FilterOperator.NOT_NULL, []),
                rule('closedate', FilterOperator.NULL, []),
                rule('dealstage_label', FilterOperator.NOT_NULL, []),
            ),
        );
        expect(
            getApiSourceQueryIssues(DEALS.apiSource!, metricQuery, {
                itemsMap: getItemMap(DEALS),
            }),
        ).toEqual([]);
        expect(compile(metricQuery).filters).toEqual([
            { propertyName: 'dealname', operator: 'HAS_PROPERTY' },
            { propertyName: 'closedate', operator: 'NOT_HAS_PROPERTY' },
            { propertyName: 'dealstage', operator: 'HAS_PROPERTY' },
        ]);
    });

    it('turns date filters into epoch milliseconds over whole UTC days', () => {
        const start = Date.parse('2026-10-20T00:00:00Z');
        const end = Date.parse('2026-11-20T00:00:00Z');
        expect(
            compile(
                query(
                    filtered(
                        rule('closedate', FilterOperator.IN_THE_PAST, [30], {
                            unitOfTime: UnitOfTime.days,
                        }),
                    ),
                ),
            ).filters,
        ).toEqual([
            {
                propertyName: 'closedate',
                operator: 'GTE',
                value: String(start),
            },
            { propertyName: 'closedate', operator: 'LT', value: String(end) },
        ]);
        expect(
            compile(
                query(
                    filtered(
                        rule('created_at', FilterOperator.GREATER_THAN, [
                            '2026-01-01',
                        ]),
                    ),
                ),
            ).filters,
        ).toHaveLength(1);
    });

    it('reaches into the future for "in the next", such as close dates', () => {
        const next = (count: number, settings: Record<string, unknown>) =>
            compile(
                query(
                    filtered(
                        rule(
                            'closedate',
                            FilterOperator.IN_THE_NEXT,
                            [count],
                            settings,
                        ),
                    ),
                ),
            ).filters;
        expect(next(90, { unitOfTime: UnitOfTime.days })).toEqual([
            {
                propertyName: 'closedate',
                operator: 'GTE',
                value: String(Date.parse('2026-11-19T00:00:00Z')),
            },
            {
                propertyName: 'closedate',
                operator: 'LT',
                value: String(Date.parse('2027-02-18T00:00:00Z')),
            },
        ]);
        expect(next(1, { unitOfTime: UnitOfTime.quarters })[1]).toEqual({
            propertyName: 'closedate',
            operator: 'LT',
            value: String(Date.parse('2027-02-20T00:00:00Z')),
        });
        expect(() =>
            next(2, { unitOfTime: UnitOfTime.weeks, completed: true }),
        ).toThrow(ParameterError);
        expect(() => next(3, { unitOfTime: UnitOfTime.hours })).toThrow(
            ParameterError,
        );
    });

    it('reads "in the current" to the end of the period, future days included', () => {
        const current = (unitOfTime: UnitOfTime) =>
            compile(
                query(
                    filtered(
                        rule('closedate', FilterOperator.IN_THE_CURRENT, [1], {
                            unitOfTime,
                        }),
                    ),
                ),
            ).filters;
        const bound = (date: string) => String(Date.parse(`${date}T00:00:00Z`));
        expect(current(UnitOfTime.months)).toEqual([
            {
                propertyName: 'closedate',
                operator: 'GTE',
                value: bound('2026-11-01'),
            },
            {
                propertyName: 'closedate',
                operator: 'LT',
                value: bound('2026-12-01'),
            },
        ]);
        expect(current(UnitOfTime.quarters)[1].value).toBe(bound('2027-01-01'));
        expect(current(UnitOfTime.weeks)[1].value).toBe(bound('2026-11-23'));
        expect(current(UnitOfTime.days)[1].value).toBe(bound('2026-11-20'));
    });

    it('says a date range counts as two of HubSpot’s six conditions', () => {
        const between = (name: string) =>
            rule(name, FilterOperator.IN_BETWEEN, ['2026-01-01', '2026-02-01']);
        expect(() =>
            compile(
                query(
                    filtered(
                        between('closedate'),
                        between('created_at'),
                        between('updated_at'),
                        rule('dealstage', FilterOperator.EQUALS, ['closedwon']),
                    ),
                ),
            ),
        ).toThrow('a date range counts as two');
    });

    it('counts from the search total, with the filters', () => {
        expect(
            compile(
                query({
                    dimensions: [],
                    metrics: [field('count')],
                    sorts: [{ fieldId: field('count'), descending: true }],
                    ...filtered(
                        rule('dealstage', FilterOperator.EQUALS, ['closedwon']),
                    ),
                }),
            ),
        ).toEqual({
            kind: 'count',
            object: 'deals',
            filters: [
                {
                    propertyName: 'dealstage',
                    operator: 'EQ',
                    value: 'closedwon',
                },
            ],
        });
    });

    it('refuses Count split by a property', () => {
        expect(() =>
            compile(
                query({
                    dimensions: [field('dealstage')],
                    metrics: [field('count')],
                }),
            ),
        ).toThrow("HubSpot search returns one total, so Count can't be split");
    });

    it('lets the shared check pass Count split by a declared field', () => {
        const issues = getApiSourceQueryIssues(
            DEALS.apiSource!,
            query({
                dimensions: [field('created_at')],
                metrics: [field('count')],
            }),
            { itemsMap: getItemMap(DEALS) },
        );
        expect(issues).toEqual([]);
    });

    it('lets the shared check refuse OR filters', () => {
        const issues = getApiSourceQueryIssues(
            DEALS.apiSource!,
            query({
                filters: {
                    dimensions: {
                        id: 'root',
                        or: [
                            rule('dealname', FilterOperator.EQUALS, ['a']),
                            rule('amount', FilterOperator.EQUALS, [1]),
                        ],
                    },
                },
            }),
            { itemsMap: getItemMap(DEALS) },
        );
        expect(issues).not.toHaveLength(0);
    });

    it('asks for no more rows than the limit', () => {
        const compiled = compileLiveMetricQuery({
            explore: DEALS,
            metricQuery: query({ limit: 50 }),
            timezone: 'UTC',
            now: new Date('2026-11-19T12:00:00Z'),
        });
        expect(compiled.requestLimit).toBe(50);
        expect(compiled.requestLimit).toBeLessThan(HUBSPOT_MAX_ROWS);
    });

    it('asks for the first rows up to the cap when the limit is past it', () => {
        const compiled = compileLiveMetricQuery({
            explore: DEALS,
            metricQuery: query({ limit: 5000 }),
            timezone: 'UTC',
            now: new Date('2026-11-19T12:00:00Z'),
        });
        expect(compiled.requestLimit).toBe(HUBSPOT_MAX_ROWS);
        expect(compiled.limit).toBe(5000);
    });
});

describe('compileHubspotQuery label fields', () => {
    it('reads the property with its labels', () => {
        expect(
            compile(
                query({
                    dimensions: [field('dealstage'), field('dealstage_label')],
                }),
            ).columns,
        ).toEqual([
            { name: 'dealstage', type: 'string' },
            {
                name: 'dealstage:label',
                type: 'string',
                labels: {
                    appointmentscheduled: 'Appointment Scheduled',
                    closedwon: 'Closed Won',
                },
            },
        ]);
    });

    it('filters by label as the internal value, keeping values it doesn’t know', () => {
        expect(
            compile(
                query(
                    filtered(
                        rule('dealstage_label', FilterOperator.EQUALS, [
                            'closed won',
                            'appointmentscheduled',
                        ]),
                    ),
                ),
            ).filters,
        ).toEqual([
            {
                propertyName: 'dealstage',
                operator: 'IN',
                values: ['closedwon', 'appointmentscheduled'],
            },
        ]);
    });

    it('filters by a label as every value that has it, such as stages named alike in two pipelines', () => {
        const stages = withHubspotPropertyFields(DEALS_EXPLORE, {
            results: [
                {
                    name: 'dealstage',
                    label: 'Deal Stage',
                    type: 'enumeration',
                    options: [
                        { value: 'closedwon', label: 'Closed Won' },
                        { value: '1234', label: 'Closed Won' },
                        { value: 'lost', label: 'Closed Lost' },
                    ],
                },
            ],
        });
        const explore = buildLiveExplore({
            definition: stages,
            exploreName: 'hubspot_deals',
            label: 'HubSpot deals',
            connectionUuid: 'connection-uuid',
            integration: ApiConnectorType.HUBSPOT,
            baseVersion: 1,
            capabilities: hubspotIntegration.query.capabilities,
            warehouseSqlBuilder: warehouseSqlBuilderFromType(
                SupportedDbtAdapter.DUCKDB,
            ),
        });
        expect(
            JSON.parse(
                compileHubspotQuery({
                    explore,
                    metricQuery: query({
                        dimensions: [field('dealstage_label')],
                        ...filtered(
                            rule('dealstage_label', FilterOperator.NOT_EQUALS, [
                                'closed won',
                            ]),
                        ),
                    }),
                    today: '2026-11-27',
                }).query,
            ).filters,
        ).toEqual([
            {
                propertyName: 'dealstage',
                operator: 'NOT_IN',
                // Numeric IDs come first, as JavaScript orders object keys
                values: ['1234', 'closedwon'],
            },
        ]);
    });

    it('sorts labels on our side, since HubSpot sorts internal values', () => {
        const compiled = compileHubspotQuery({
            explore: DEALS,
            metricQuery: query({
                dimensions: [field('dealstage_label')],
                sorts: [
                    { fieldId: field('dealstage_label'), descending: false },
                ],
            }),
            today: '2026-11-19',
        });
        expect(JSON.parse(compiled.query).sort).toBeUndefined();
        expect(compiled.localSorts).toEqual([
            { fieldId: field('dealstage_label'), descending: false },
        ]);
    });
});

describe('compileHubspotQuery pipeline stages', () => {
    const PIPELINES = buildLiveExplore({
        definition: HUBSPOT_EXPLORES.find(
            ({ name }) => name === 'pipeline_stages',
        )!,
        exploreName: 'hubspot_pipeline_stages',
        label: 'HubSpot pipeline stages',
        connectionUuid: 'connection-uuid',
        integration: ApiConnectorType.HUBSPOT,
        baseVersion: 1,
        capabilities: hubspotIntegration.query.capabilities,
        warehouseSqlBuilder: warehouseSqlBuilderFromType(
            SupportedDbtAdapter.DUCKDB,
        ),
    });
    const stageField = (name: string) => `hubspot_pipeline_stages_${name}`;
    const compileStages = (overrides: Partial<MetricQuery>) =>
        compileHubspotQuery({
            explore: PIPELINES,
            metricQuery: {
                ...query(),
                exploreName: PIPELINES.name,
                dimensions: [
                    stageField('stage_id'),
                    stageField('stage_label'),
                    stageField('probability'),
                ],
                ...overrides,
            },
            today: '2026-11-19',
        });
    const objectRule = (operator: FilterOperator, values: string[]) => ({
        filters: {
            dimensions: {
                id: 'root',
                and: [
                    {
                        id: 'object',
                        target: { fieldId: stageField('object_type') },
                        operator,
                        values,
                    },
                ],
            },
        },
    });

    it('reads both objects’ pipelines, sorting here', () => {
        const compiled = compileStages({
            sorts: [{ fieldId: stageField('stage_label'), descending: true }],
        });
        expect(JSON.parse(compiled.query)).toEqual({
            kind: 'pipeline_stages',
            objects: ['deals', 'tickets'],
            columns: [
                { name: 'stageId', type: 'string' },
                { name: 'stageLabel', type: 'string' },
                { name: 'probability', type: 'number' },
            ],
        });
        expect(compiled.localSorts).toEqual([
            { fieldId: stageField('stage_label'), descending: true },
        ]);
    });

    it('reads only the objects an Object filter keeps', () => {
        expect(
            JSON.parse(
                compileStages(objectRule(FilterOperator.EQUALS, ['tickets']))
                    .query,
            ).objects,
        ).toEqual(['tickets']);
        expect(
            JSON.parse(
                compileStages(
                    objectRule(FilterOperator.NOT_EQUALS, ['tickets']),
                ).query,
            ).objects,
        ).toEqual(['deals']);
        expect(
            JSON.parse(
                compileStages(objectRule(FilterOperator.EQUALS, ['Tickets']))
                    .query,
            ).objects,
        ).toEqual(['tickets']);
        expect(() =>
            compileStages(objectRule(FilterOperator.EQUALS, ['contacts'])),
        ).toThrow('leave no pipelines');
    });

    it('lets the shared check refuse filters on other fields', () => {
        const issues = getApiSourceQueryIssues(
            PIPELINES.apiSource!,
            {
                ...query(),
                exploreName: PIPELINES.name,
                dimensions: [stageField('stage_label')],
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            {
                                id: 'stage',
                                target: { fieldId: stageField('stage_label') },
                                operator: FilterOperator.EQUALS,
                                values: ['Closed Won'],
                            },
                        ],
                    },
                },
            },
            { itemsMap: getItemMap(PIPELINES) },
        );
        expect(issues.length).toBeGreaterThan(0);
    });
});

describe('HubSpot Count', () => {
    const NOW = new Date('2026-11-19T12:00:00Z');

    const plan = (metricQuery: MetricQuery) =>
        planLiveQuery({
            explore: DEALS,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });

    const deal = (id: string, dealstage: string) => {
        const record = hubspotDeal(id);
        return { ...record, properties: { ...record.properties, dealstage } };
    };

    const page = (body: unknown): LiveHttpResponse => ({
        status: 200,
        headers: {},
        body,
    });

    /** Plans the query, runs its one fetch on HubSpot and composes the rows. */
    const runQuery = async (metricQuery: MetricQuery, send: LiveTransport) => {
        const source = connectLiveSource(
            hubspotIntegration,
            { connector: ApiConnectorType.HUBSPOT },
            send,
        );
        const pipeline = plan(metricQuery);
        const fetch = getSingleLiveFetch(pipeline);
        // As the async query path runs it: a refusal for too many rows
        // names the filters that narrow it
        const result = await source
            .run({
                query: fetch.query.payload.query,
                limit: fetch.query.limit!,
            })
            .catch((error) => {
                throw toNarrowedRowLimitError(fetch, error);
            });
        return runLiveLocalStepOnFetches({
            pipeline,
            resultsByNodeId: { vendor: result },
            fields: getItemMap(DEALS),
            label: 'HubSpot',
            maxRows: HUBSPOT_MAX_ROWS,
        });
    };

    it('answers Count alone from the search total, in one call, however many records match', async () => {
        const send = vi
            .fn()
            .mockResolvedValue(page(hubspotSearchPage([], 12_345)));
        const countQuery = query({
            dimensions: [],
            metrics: [field('count')],
            ...filtered(
                rule('dealstage', FilterOperator.EQUALS, ['closedwon']),
            ),
        });

        expect(plan(countQuery).local.kind).toBe('pass_through');
        const { rows } = await runQuery(countQuery, send);

        expect(send).toHaveBeenCalledTimes(1);
        expect(rows).toEqual([{ [field('count')]: 12_345 }]);
    });

    it('counts the records by the fields Count is split by', async () => {
        const send = vi
            .fn()
            .mockResolvedValue(
                page(
                    hubspotSearchPage(
                        [
                            deal('1', 'closedwon'),
                            deal('2', 'closedwon'),
                            deal('3', 'closedlost'),
                        ],
                        3,
                    ),
                ),
            );
        const splitQuery = query({
            dimensions: [field('dealstage')],
            metrics: [field('count')],
            sorts: [{ fieldId: field('count'), descending: true }],
        });

        expect(() => assertLiveQuery(DEALS, splitQuery)).not.toThrow();
        expect(plan(splitQuery).local).toMatchObject({
            kind: 'regroup',
            metrics: [
                {
                    fieldId: field('count'),
                    aggregate: 'count',
                    reads: field('record_id'),
                },
            ],
        });
        const { rows } = await runQuery(splitQuery, send);

        expect(send).toHaveBeenCalledTimes(1);
        expect(send.mock.calls[0][0].body.properties).toEqual(['dealstage']);
        expect(rows).toEqual([
            { [field('dealstage')]: 'closedwon', [field('count')]: 2 },
            { [field('dealstage')]: 'closedlost', [field('count')]: 1 },
        ]);
    });

    it('refuses Count split by a field when more records match than it reads', async () => {
        const send = vi.fn().mockImplementation(async () =>
            page(
                hubspotSearchPage(
                    Array.from({ length: 200 }, (_, index) =>
                        deal(`${index}`, 'closedwon'),
                    ),
                    5000,
                    'next',
                ),
            ),
        );

        await expect(
            runQuery(
                query({
                    dimensions: [field('dealstage')],
                    metrics: [field('count')],
                }),
                send,
            ),
        ).rejects.toThrow(
            'This HubSpot query has more than 1,000 rows, the most one query can read, so its result would be incomplete. Narrow the date range, add a filter or remove a dimension. Filter by Create Date, Deal Stage (internal value) or Record ID to narrow it.',
        );
        // The first page's total says so: no page past it is read
        expect(send).toHaveBeenCalledTimes(1);
    });

    it('plans Count alone with a metric filter as a count of records, not the search total', () => {
        const filteredCount = query({
            dimensions: [],
            metrics: [field('count')],
            filters: {
                metrics: {
                    id: 'metrics',
                    and: [
                        {
                            id: 'over',
                            target: { fieldId: field('count') },
                            operator: FilterOperator.GREATER_THAN,
                            values: [10],
                        },
                    ],
                },
            },
        });

        expect(plan(filteredCount).local.kind).toBe('regroup');
    });
});
