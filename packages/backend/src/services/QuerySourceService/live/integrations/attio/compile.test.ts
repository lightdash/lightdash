import {
    ApiConnectorType,
    FilterOperator,
    getApiSourceQueryIssues,
    getItemMap,
    SupportedDbtAdapter,
    UnitOfTime,
    type FilterGroup,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { attioIntegration } from '.';
import { compileLiveMetricQuery } from '../../explores/build';
import { buildLiveExplore } from '../../explores/definition';
import { ATTIO_MAX_RECORDS } from './api';
import { ATTIO_DEAL_ATTRIBUTES } from './attio.fixtures';
import {
    isAttioSystemField,
    readAttioAttributes,
    toAttioAttributeColumns,
    toAttioObject,
} from './catalog';
import { compileAttioQuery } from './compile';
import { ATTIO_EXPLORES } from './models';

const DEALS_EXPLORE = ATTIO_EXPLORES.find(({ name }) => name === 'deals')!;

/** The deals explore with the fields a scan of `attributes` adds. */
const withScannedFields = (attributes: unknown) => {
    const scanned = attioIntegration.model.extend!({
        attributes: { deals: attributes },
    }).fields?.deals;
    return {
        ...DEALS_EXPLORE,
        dimensions: [
            ...DEALS_EXPLORE.dimensions,
            ...(scanned?.dimensions ?? []),
        ],
        metrics: [...DEALS_EXPLORE.metrics, ...(scanned?.metrics ?? [])],
    };
};

const DEFINITION = withScannedFields(ATTIO_DEAL_ATTRIBUTES);

const DEALS = buildLiveExplore({
    definition: DEFINITION,
    exploreName: 'attio_deals',
    label: 'Attio deals',
    connectionUuid: 'connection-uuid',
    integration: ApiConnectorType.ATTIO,
    baseVersion: 1,
    capabilities: attioIntegration.query.capabilities,
    warehouseSqlBuilder: warehouseSqlBuilderFromType(
        SupportedDbtAdapter.DUCKDB,
    ),
});

const field = (name: string) => `attio_deals_${name}`;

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
    dimensions: [],
    metrics: [],
    filters: {},
    sorts: [],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

const compile = (metricQuery: MetricQuery) => {
    const { query: request, localSorts } = compileAttioQuery({
        explore: DEALS,
        metricQuery,
        today: '2026-11-17',
    });
    return { request: JSON.parse(request), localSorts };
};

const filterBy = (group: FilterGroup) =>
    compile(
        query({
            dimensions: [field('name')],
            filters: { dimensions: group },
        }),
    ).request.filter;

describe('Attio scanned fields', () => {
    const names = (kind: 'dimensions' | 'metrics') =>
        DEFINITION[kind].map(({ name, apiName }) => `${name} ${apiName}`);

    it('adds a dimension per attribute, reading the property each type keeps its value in', () => {
        expect(names('dimensions')).toEqual([
            'record_id record_id',
            'web_url web_url',
            'created_at created_at',
            'name name',
            'stage_status stage.status',
            'stage_active_from stage.active_from',
            'value_currency_value value.currency_value',
            'probability probability',
            'close_date close_date',
            'is_won is_won',
            'categories_option categories.option',
            'owner_referenced_actor_id owner.referenced_actor_id',
            'owner_member_name owner.member_name',
            'associated_company_target_record_id associated_company.target_record_id',
            'point_of_contact_full_name point_of_contact.full_name',
            'contact_email_email_address contact_email.email_address',
            // Every attribute keeps its column, whatever its slug
            'count count',
            'stage__entered_at stage__entered_at',
            'arr__usd arr__usd',
        ]);
    });

    const byName = new Map(
        DEFINITION.dimensions.map((dimension) => [dimension.name, dimension]),
    );

    it('labels and describes an attribute as Attio has it', () => {
        expect(byName.get('name')).toMatchObject({
            label: 'Deal name',
            description: 'What the deal is called.',
        });
        expect(byName.get('probability')).toMatchObject({
            label: 'Probability',
            description: 'The Probability attribute in Attio.',
        });
    });

    it('labels derived fields after their attribute', () => {
        expect(byName.get('stage_active_from')).toMatchObject({
            label: 'Deal stage entered at',
            description:
                'When the record moved into its current Deal stage value, in UTC.',
            type: 'timestamp',
            filterOperators: [],
        });
        expect(byName.get('owner_member_name')).toMatchObject({
            label: 'Deal owner name',
            description: 'Name of the workspace member in Deal owner.',
            type: 'string',
            filterOperators: [],
        });
    });

    it('tells the AI agent how multi-select attributes and owner names read', () => {
        expect(byName.get('categories_option')?.aiHint).toBe(
            'Multi-select attribute: values are joined with commas.',
        );
        expect(byName.get('owner_member_name')?.aiHint).toContain(
            'user_management:read',
        );
        expect(byName.get('stage_active_from')?.aiHint).toBeUndefined();
    });

    it('states in the catalog what a column is derived from and that it holds several values', () => {
        const columns = toAttioAttributeColumns(ATTIO_DEAL_ATTRIBUTES);
        const byKey = new Map(columns.map((col) => [col.key, col]));
        expect(byKey.get('stage_active_from')?.derived).toEqual({
            from: 'stage_status',
            as: 'entered_at',
        });
        expect(byKey.get('owner_member_name')?.derived).toEqual({
            from: 'owner_referenced_actor_id',
            as: 'name',
        });
        expect(byKey.get('stage_status')?.derived).toBeUndefined();
        expect(byKey.get('categories_option')?.multiple).toBe(true);
        expect(byKey.get('name')?.multiple).toBeUndefined();
    });

    it('names the value of an attribute whose slug is the record link field', () => {
        const [website] = toAttioAttributeColumns({
            data: [{ api_slug: 'web_url', title: 'Website', type: 'text' }],
        });
        // `web_url` alone reads the link to the record in Attio
        expect(website).toMatchObject({
            vendorKey: 'web_url.value',
            label: 'Website',
            filterOperators: [],
        });
    });

    it('starts reference ids off', () => {
        const off = DEFINITION.dimensions
            .filter(({ onByDefault }) => onByDefault === false)
            .map(({ name }) => name);
        expect(off).toEqual([
            'owner_referenced_actor_id',
            'associated_company_target_record_id',
        ]);
    });

    it('adds no metrics', () => {
        expect(names('metrics')).toEqual([]);
    });

    it('keeps record and member ids out of the default field list', () => {
        expect(isAttioSystemField('owner.referenced_actor_id')).toBe(true);
        expect(isAttioSystemField('associated_company.target_record_id')).toBe(
            true,
        );
        expect(isAttioSystemField('stage.status')).toBe(false);
        expect(isAttioSystemField('owner.member_name')).toBe(false);
    });

    it('adds nothing from an attribute list it cannot read', () => {
        expect(withScannedFields({ data: 'x' }).dimensions).toEqual(
            DEALS_EXPLORE.dimensions,
        );
    });
});

describe('Attio explores', () => {
    it('has one explore per standard object, companies first', () => {
        expect(ATTIO_EXPLORES.map(({ name, label }) => [name, label])).toEqual([
            ['companies', 'Companies'],
            ['people', 'People'],
            ['deals', 'Deals'],
            ['users', 'Users'],
            ['workspaces', 'Workspaces'],
        ]);
        expect(attioIntegration.model.explores).toStrictEqual(ATTIO_EXPLORES);
    });

    it('reads each object from its explore name', () => {
        expect(toAttioObject('people')).toBe('people');
        // The explore of a source not refreshed since it read one object
        expect(() => toAttioObject('records')).toThrow(
            "Refresh the source's fields",
        );
    });

    it("reads one object's attributes from a scan, and none from anything else", () => {
        const scanned = { deals: ATTIO_DEAL_ATTRIBUTES };
        expect(readAttioAttributes(scanned, 'deals')).toBe(
            ATTIO_DEAL_ATTRIBUTES,
        );
        expect(readAttioAttributes(scanned, 'people')).toBeUndefined();
        expect(readAttioAttributes(null, 'deals')).toBeUndefined();
        // A scan from before objects had their own explores
        expect(
            readAttioAttributes(ATTIO_DEAL_ATTRIBUTES, 'deals'),
        ).toBeUndefined();
    });
});

describe('compileAttioQuery', () => {
    it('lists the selected columns, sorted by Attio', () => {
        expect(
            compile(
                query({
                    dimensions: [field('name'), field('value_currency_value')],
                    sorts: [
                        {
                            fieldId: field('value_currency_value'),
                            descending: true,
                        },
                    ],
                }),
            ),
        ).toEqual({
            request: {
                object: 'deals',
                columns: ['name', 'value.currency_value'],
                sorts: [
                    {
                        attribute: 'value',
                        field: 'currency_value',
                        direction: 'desc',
                    },
                ],
            },
            localSorts: [],
        });
    });

    it('sorts by created_at as the record attribute', () => {
        expect(
            compile(
                query({
                    dimensions: [field('created_at')],
                    sorts: [
                        { fieldId: field('created_at'), descending: false },
                    ],
                }),
            ).request.sorts,
        ).toEqual([{ attribute: 'created_at', direction: 'asc' }]);
    });

    it('sorts every column itself when Attio cannot sort one of them', () => {
        const sorts = [
            { fieldId: field('name'), descending: false },
            { fieldId: field('stage_status'), descending: false },
        ];
        expect(compile(query({ dimensions: [field('name')], sorts }))).toEqual({
            request: {
                object: 'deals',
                columns: ['name'],
                readsAllRecords: true,
            },
            localSorts: sorts,
        });
    });

    it('reads every record, refused past the cap, when the local step combines them', () => {
        const { query: request } = compileAttioQuery({
            explore: DEALS,
            metricQuery: query({ dimensions: [field('name')] }),
            today: '2026-11-17',
            readsEveryRow: true,
        });
        expect(JSON.parse(request)).toEqual({
            object: 'deals',
            columns: ['name'],
            readsAllRecords: true,
        });
    });

    it('filters text and names by their property, several values with $or', () => {
        expect(
            filterBy({
                id: 'root',
                and: [
                    rule('name', FilterOperator.INCLUDE, ['acme', 'globex']),
                    rule(
                        'point_of_contact_full_name',
                        FilterOperator.STARTS_WITH,
                        ['Ada'],
                    ),
                    rule(
                        'contact_email_email_address',
                        FilterOperator.NOT_EQUALS,
                        ['x@example.com'],
                    ),
                ],
            }),
        ).toEqual({
            $and: [
                {
                    $or: [
                        { name: { $contains: 'acme' } },
                        { name: { $contains: 'globex' } },
                    ],
                },
                { point_of_contact: { full_name: { $starts_with: 'Ada' } } },
                {
                    $not: {
                        contact_email: {
                            email_address: { $eq: 'x@example.com' },
                        },
                    },
                },
            ],
        });
    });

    it('matches statuses and select options by title', () => {
        expect(
            filterBy({
                id: 'root',
                and: [
                    rule('stage_status', FilterOperator.EQUALS, [
                        'Won',
                        'Lost',
                    ]),
                    rule('categories_option', FilterOperator.NOT_EQUALS, [
                        'SMB',
                    ]),
                ],
            }),
        ).toEqual({
            $and: [
                { $or: [{ stage: 'Won' }, { stage: 'Lost' }] },
                { $not: { categories: 'SMB' } },
            ],
        });
    });

    it('filters numbers, currencies and checkboxes', () => {
        expect(
            filterBy({
                id: 'root',
                and: [
                    rule(
                        'value_currency_value',
                        FilterOperator.GREATER_THAN_OR_EQUAL,
                        ['500'],
                    ),
                    rule('probability', FilterOperator.IN_BETWEEN, [0.2, 0.8]),
                    rule('is_won', FilterOperator.EQUALS, [true]),
                ],
            }),
        ).toEqual({
            $and: [
                { value: { currency_value: { $gte: 500 } } },
                { probability: { $gte: 0.2, $lte: 0.8 } },
                { is_won: { $eq: true } },
            ],
        });
    });

    it('matches every value picked on a checkbox, not only the first', () => {
        const isWon = (values: boolean[]) =>
            filterBy({
                id: 'root',
                and: [rule('is_won', FilterOperator.EQUALS, values)],
            });
        expect(isWon([true, false])).toEqual({
            $or: [{ is_won: { $eq: true } }, { is_won: { $eq: false } }],
        });
        expect(isWon([false, false])).toEqual({ is_won: { $eq: false } });
    });

    it('refuses a number filter that is not a number', () => {
        expect(() =>
            filterBy({
                id: 'root',
                and: [
                    rule('value_currency_value', FilterOperator.LESS_THAN, [
                        'lots',
                    ]),
                ],
            }),
        ).toThrow('must be a number');
    });

    it('filters dates as whole UTC days, and created_at as a timestamp', () => {
        expect(
            filterBy({
                id: 'root',
                and: [
                    rule('close_date', FilterOperator.IN_BETWEEN, [
                        '2026-12-01',
                        '2026-12-31',
                    ]),
                    rule('created_at', FilterOperator.IN_THE_PAST, [7], {
                        unitOfTime: UnitOfTime.days,
                        completed: false,
                    }),
                ],
            }),
        ).toEqual({
            $and: [
                { close_date: { $gte: '2026-12-01', $lt: '2027-01-01' } },
                {
                    created_at: {
                        $gte: '2026-11-10T00:00:00.000Z',
                        $lt: '2026-11-18T00:00:00.000Z',
                    },
                },
            ],
        });
    });

    it('leaves the far side of a one-sided date filter open, so future dates match', () => {
        expect(
            filterBy({
                id: 'root',
                and: [
                    rule('close_date', FilterOperator.GREATER_THAN, [
                        '2026-12-01',
                    ]),
                    rule('created_at', FilterOperator.LESS_THAN_OR_EQUAL, [
                        '2026-01-31',
                    ]),
                ],
            }),
        ).toEqual({
            $and: [
                { close_date: { $gte: '2026-12-02' } },
                { created_at: { $lt: '2026-02-01T00:00:00.000Z' } },
            ],
        });
    });

    it('keeps OR groups and nested groups', () => {
        const group: FilterGroup = {
            id: 'root',
            or: [
                rule('stage_status', FilterOperator.EQUALS, ['Won']),
                {
                    id: 'nested',
                    and: [
                        rule('is_won', FilterOperator.EQUALS, [false]),
                        rule(
                            'value_currency_value',
                            FilterOperator.GREATER_THAN,
                            [1000],
                        ),
                        {
                            ...rule('name', FilterOperator.EQUALS, ['x']),
                            disabled: true,
                        },
                    ],
                },
            ],
        };
        expect(
            getApiSourceQueryIssues(
                DEALS.apiSource!,
                query({
                    dimensions: [field('name')],
                    filters: { dimensions: group },
                }),
                { itemsMap: getItemMap(DEALS) },
            ),
        ).toEqual([]);
        expect(filterBy(group)).toEqual({
            $or: [
                { stage: 'Won' },
                {
                    $and: [
                        { is_won: { $eq: false } },
                        { value: { currency_value: { $gt: 1000 } } },
                    ],
                },
            ],
        });
    });

    it('reads every matching record when the rows are sorted here', () => {
        const compiled = compileLiveMetricQuery({
            explore: DEALS,
            metricQuery: query({
                dimensions: [field('name'), field('stage_status')],
                sorts: [{ fieldId: field('stage_status'), descending: true }],
                limit: 10,
            }),
            timezone: 'UTC',
            now: new Date('2026-11-17T12:00:00Z'),
        });
        expect(compiled.requestLimit).toBe(ATTIO_MAX_RECORDS);
        expect(compiled.fieldIdsByColumn).toEqual({
            name: field('name'),
            'stage.status': field('stage_status'),
        });
    });
});
