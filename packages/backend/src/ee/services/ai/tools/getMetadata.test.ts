import {
    DimensionType,
    FieldType,
    FilterOperator,
    MetricType,
    SupportedDbtAdapter,
    TimeFrames,
    toolGetMetadataOutputSchema,
    WeekDay,
    type Explore,
    type ModelRequiredFilterRule,
} from '@lightdash/common';
import type { ToolExecutionOptions } from 'ai';
import { executeGetMetadata, getGetMetadata } from './getMetadata';

// A description that enumerates valid filter values, longer than the old 240
// cap. This is the exact pattern that used to be silently cut off, leaving the
// agent unable to see (and therefore filter on) the later values.
const longDescription = `Allowed values: ${Array.from(
    { length: 40 },
    (_, i) => `'value_${i}'`,
).join(', ')}.`;

const makeExplore = (overrides: {
    baseTableDescription?: string;
    fieldDescription?: string;
    requiredFilters?: ModelRequiredFilterRule[];
}): Explore => ({
    targetDatabase: SupportedDbtAdapter.POSTGRES,
    name: 'sales',
    label: 'Sales',
    tags: [],
    spotlight: { visibility: 'show', categories: [] },
    baseTable: 'orders',
    joinedTables: [],
    tables: {
        orders: {
            name: 'orders',
            label: 'Orders',
            database: 'test_db',
            schema: 'public',
            sqlTable: 'orders',
            sqlWhere: undefined,
            uncompiledSqlWhere: undefined,
            description: overrides.baseTableDescription,
            requiredFilters: overrides.requiredFilters,
            dimensions: {
                status: {
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    name: 'status',
                    label: 'Status',
                    table: 'orders',
                    tableLabel: 'Orders',
                    sql: '${TABLE}.status',
                    hidden: false,
                    source: undefined,
                    compiledSql: 'orders.status',
                    tablesReferences: ['orders'],
                    description: overrides.fieldDescription,
                },
            },
            metrics: {},
            lineageGraph: {},
        },
    },
});

const toolCallOptions: ToolExecutionOptions<Record<string, unknown>> = {
    toolCallId: 'test',
    messages: [],
    context: {},
};

// Runs the real tool and checks every path against the tool's output schema.
const executeWith = async (
    availableExplores: Explore[],
    requests: Parameters<typeof executeGetMetadata>[0]['requests'],
) => {
    const tool = getGetMetadata({
        availableExplores,
        projectParameterDefinitions: {},
        queryTimezone: 'UTC',
        startOfWeekByExplore: {},
    });
    if (!tool.execute) throw new Error('getMetadata tool has no execute');
    const output = await tool.execute({ requests }, toolCallOptions);
    return toolGetMetadataOutputSchema.parse(output);
};

const execute = (
    explore: Explore,
    requests: Parameters<typeof executeGetMetadata>[0]['requests'],
) => executeWith([explore], requests);

describe('getMetadata description truncation', () => {
    it('returns a long field description in full (above the old 240 cap)', async () => {
        expect(longDescription.length).toBeGreaterThan(240);

        const explore = makeExplore({ fieldDescription: longDescription });
        const result = await execute(explore, [
            {
                type: 'field',
                fields: [{ exploreId: 'sales', fieldId: 'orders_status' }],
            },
        ]);

        expect(result.metadata).toEqual({ status: 'success' });
        // The full enumerated list must be present — including the last value,
        // which the old 240-char cap dropped.
        expect(result.result).toContain(`description: ${longDescription}`);
        expect(result.result).toContain("'value_39'");
    });

    it('keeps the explore-level summary terse (caps the base table description)', async () => {
        const explore = makeExplore({ baseTableDescription: longDescription });
        const result = await execute(explore, [
            { type: 'explore', exploreIds: ['sales'] },
        ]);

        expect(result.metadata).toEqual({ status: 'success' });
        const descriptionLine = result.result
            .split('\n')
            .find((line) => line.includes('description:'));
        expect(descriptionLine).toBeDefined();
        // Explore summaries stay compact: the description is capped at 240 chars.
        expect(descriptionLine).not.toContain("'value_39'");
    });
});

describe('getMetadata group AI hints', () => {
    it('resolves group hints only when rendering a field for the agent', async () => {
        const explore = makeExplore({});
        explore.tables.orders.groupDetails = {
            settlements: {
                label: 'Settlements',
                aiHint: 'Use for zephyr settlement questions.',
            },
        };
        explore.tables.orders.dimensions.status.groups = ['settlements'];

        const result = await execute(explore, [
            {
                type: 'field',
                fields: [{ exploreId: 'sales', fieldId: 'orders_status' }],
            },
        ]);

        expect(result.result).toContain(
            'hint: Use for zephyr settlement questions.',
        );
    });

    it('ignores malformed explore, field, and group hints', async () => {
        const explore = makeExplore({});
        explore.aiHint = { invalid: true } as unknown as string[];
        explore.tables.orders.dimensions.status.aiHint = [
            'Valid field hint.',
            { Formula: 'clicks + keys' },
        ] as unknown as string[];
        explore.tables.orders.dimensions.status.groups = ['settlements'];
        explore.tables.orders.groupDetails = {
            settlements: {
                label: 'Settlements',
                aiHint: { invalid: true } as unknown as string[],
            },
        };

        const exploreResult = await execute(explore, [
            { type: 'explore', exploreIds: ['sales'] },
        ]);
        const fieldResult = await execute(explore, [
            {
                type: 'field',
                fields: [{ exploreId: 'sales', fieldId: 'orders_status' }],
            },
        ]);

        expect(exploreResult.metadata).toEqual({ status: 'success' });
        expect(exploreResult.result).not.toContain('[object Object]');
        expect(fieldResult.metadata).toEqual({ status: 'success' });
        expect(fieldResult.result).toContain('hint: Valid field hint.');
        expect(fieldResult.result).not.toContain('[object Object]');
    });
});

describe('getMetadata explore field listing', () => {
    // The explore summary must list the base table's field ids directly: when
    // field discovery (grep/FTS) misbehaves, this is the agent's ground-truth
    // escape hatch before claiming a field doesn't exist. Pointing back at
    // grepFields ("use grepFields to list them") was circular.
    it('lists base-table field ids in the explore summary', async () => {
        const explore = makeExplore({});
        const result = await execute(explore, [
            { type: 'explore', exploreIds: ['sales'] },
        ]);

        expect(result.metadata).toEqual({ status: 'success' });
        expect(result.result).toContain('orders_status');
        expect(result.result).not.toContain('use grepFields to list them');
    });

    it('does not list hidden fields', async () => {
        const explore = makeExplore({});
        explore.tables.orders.dimensions.secret = {
            ...explore.tables.orders.dimensions.status,
            name: 'secret',
            label: 'Secret',
            hidden: true,
        };
        const result = await execute(explore, [
            { type: 'explore', exploreIds: ['sales'] },
        ]);
        expect(result.result).not.toContain('orders_secret');
    });

    it('does not return hidden fields when requested directly', async () => {
        const explore = makeExplore({});
        explore.tables.orders.dimensions.secret = {
            ...explore.tables.orders.dimensions.status,
            name: 'secret',
            label: 'Secret',
            hidden: true,
        };

        const result = await execute(explore, [
            {
                type: 'field',
                fields: [{ exploreId: 'sales', fieldId: 'orders_secret' }],
            },
        ]);

        expect(result.metadata).toEqual({ status: 'success' });
        expect(result.result).toBe(
            'Field "orders_secret" not found in explore "sales".',
        );
    });

    it('redirects to explores where a missing field is actually reachable', async () => {
        // The agent frequently pairs a real fieldId (surfaced by grepFields
        // across the whole catalog) with the wrong explore. A bare "not found"
        // is a dead end that sends it back to grep in a loop; the error must
        // say where the field IS reachable.
        const sales = makeExplore({});
        const billing: Explore = {
            ...sales,
            name: 'billing',
            label: 'Billing',
            tables: {
                orders: {
                    ...sales.tables.orders,
                    dimensions: {},
                },
            },
        };

        const result = await executeWith(
            [billing, sales],
            [
                {
                    type: 'field',
                    fields: [
                        { exploreId: 'billing', fieldId: 'orders_status' },
                    ],
                },
            ],
        );

        expect(result.result).toContain(
            'Field "orders_status" not found in explore "billing"',
        );
        expect(result.result).toContain('It IS available in: sales');
    });

    it('truncates very wide base tables with a "+N more" marker', async () => {
        const explore = makeExplore({});
        for (let i = 0; i < 150; i += 1) {
            explore.tables.orders.dimensions[`attr_${i}`] = {
                ...explore.tables.orders.dimensions.status,
                name: `attr_${i}`,
                label: `Attr ${i}`,
            };
        }
        const result = await execute(explore, [
            { type: 'explore', exploreIds: ['sales'] },
        ]);
        expect(result.result).toMatch(/\+\d+ more \(grepFields lists them\)/);
    });

    it('shows required and suggested filters distinctly', async () => {
        const explore = makeExplore({
            requiredFilters: [
                {
                    id: 'required-filter',
                    target: { fieldRef: 'created_at' },
                    operator: FilterOperator.IN_THE_PAST,
                    values: [90],
                    required: true,
                },
                {
                    id: 'default-filter',
                    target: { fieldRef: 'status' },
                    operator: FilterOperator.EQUALS,
                    values: ['active'],
                    required: false,
                },
            ],
        });
        const result = await execute(explore, [
            { type: 'explore', exploreIds: ['sales'] },
        ]);

        expect(result.result).toContain('table filters:');
        expect(result.result).toContain(
            'required orders_created_at inThePast [90]',
        );
        expect(result.result).toContain(
            'suggested orders_status equals ["active"]',
        );
        expect(result.result).not.toContain('must be applied');
    });
});

describe('getMetadata default time dimensions', () => {
    it('shows the metric resolved model-level defaultTimeDimension', async () => {
        const explore = makeExplore({});
        explore.tables.orders.defaultTimeDimension = {
            field: 'created_at',
            interval: TimeFrames.MONTH,
        };
        explore.tables.orders.metrics.revenue = {
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            name: 'revenue',
            label: 'Revenue',
            table: 'orders',
            tableLabel: 'Orders',
            sql: 'SUM(${TABLE}.revenue)',
            hidden: false,
            compiledSql: 'SUM(orders.revenue)',
            tablesReferences: ['orders'],
        };

        const result = await execute(explore, [
            {
                type: 'field',
                fields: [{ exploreId: 'sales', fieldId: 'orders_revenue' }],
            },
        ]);

        expect(result.result).toContain(
            'default_time_dimension: orders_created_at',
        );
        expect(result.result).toContain(
            'default_time_dimension_granularity: orders_created_at_month',
        );

        const structured = executeGetMetadata(
            {
                requests: [
                    {
                        type: 'field',
                        fields: [
                            {
                                exploreId: 'sales',
                                fieldId: 'orders_revenue',
                            },
                        ],
                    },
                ],
            },
            {
                availableExplores: [explore],
                projectParameterDefinitions: {},
                queryTimezone: 'UTC',
                startOfWeekByExplore: {},
            },
        );
        expect(structured.structuredContent.fields[0]).toMatchObject({
            status: 'found',
            defaultTimeDimension: 'orders_created_at',
            defaultTimeDimensionGranularity: 'orders_created_at_month',
        });
    });
});

describe('getMetadata parameters', () => {
    const makeParameterizedExplore = (): Explore => {
        const explore = makeExplore({});
        explore.tables.orders.parameters = {
            metric: {
                label: 'Metric',
                description: 'Switches what Selected Metric returns',
                options: ['revenue', 'active_users'],
                default: 'revenue',
            },
        };
        explore.tables.orders.dimensions.selected_metric = {
            fieldType: FieldType.DIMENSION,
            type: DimensionType.NUMBER,
            name: 'selected_metric',
            label: 'Selected Metric',
            table: 'orders',
            tableLabel: 'Orders',
            sql: "${ld.parameters.orders.metric} = 'revenue'",
            hidden: false,
            source: undefined,
            compiledSql: "'revenue' = 'revenue'",
            tablesReferences: ['orders'],
            parameterReferences: ['orders.metric'],
        };
        return explore;
    };

    it('returns the resolved date for a relative date default', () => {
        vi.useFakeTimers({ now: new Date('2026-09-17T23:30:00Z') });
        try {
            const explore = makeParameterizedExplore();
            explore.tables.orders.parameters = {
                period_from: {
                    label: 'From',
                    type: 'date',
                    default: '7 days ago',
                },
            };
            explore.tables.orders.dimensions.selected_metric.parameterReferences =
                ['orders.period_from'];
            const structured = executeGetMetadata(
                { requests: [{ type: 'explore', exploreIds: ['sales'] }] },
                {
                    availableExplores: [explore],
                    projectParameterDefinitions: {},
                    queryTimezone: 'Pacific/Auckland',
                    startOfWeekByExplore: {},
                },
            );
            expect(structured.structuredContent.explores[0]).toMatchObject({
                parameters: [
                    { name: 'orders.period_from', default: '2026-09-11' },
                ],
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it('returns the resolved dates for a date range default', () => {
        vi.useFakeTimers({ now: new Date('2026-09-17T23:30:00Z') });
        try {
            const explore = makeParameterizedExplore();
            explore.tables.orders.dimensions.selected_metric.parameterReferences =
                ['period.start', 'period.end'];
            const structured = executeGetMetadata(
                { requests: [{ type: 'explore', exploreIds: ['sales'] }] },
                {
                    availableExplores: [explore],
                    projectParameterDefinitions: {
                        period: {
                            label: 'Period',
                            type: 'date_range',
                            default: 'inThePast 7 days',
                        },
                    },
                    queryTimezone: 'Pacific/Auckland',
                    startOfWeekByExplore: {},
                },
            );
            expect(structured.structuredContent.explores[0]).toMatchObject({
                parameters: [
                    {
                        name: 'period',
                        type: 'date_range',
                        // The rule, as a query sends it back, with its dates
                        default: {
                            operator: 'inThePast',
                            values: [7],
                            settings: { unitOfTime: 'days', completed: false },
                        },
                        defaultDates: {
                            start: '2026-09-11',
                            end: '2026-09-18',
                        },
                    },
                ],
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it.each([
        [SupportedDbtAdapter.POSTGRES, {}, '2026-09-14'],
        [SupportedDbtAdapter.BIGQUERY, {}, '2026-09-13'],
        [
            SupportedDbtAdapter.BIGQUERY,
            { sales: WeekDay.WEDNESDAY },
            '2026-09-16',
        ],
        // Another connection's week start doesn't apply to this explore
        [
            SupportedDbtAdapter.BIGQUERY,
            { other: WeekDay.WEDNESDAY },
            '2026-09-13',
        ],
    ])(
        'starts a default week on the %s warehouse week (configured: %o)',
        (targetDatabase, startOfWeekByExplore, weekStart) => {
            vi.useFakeTimers({ now: new Date('2026-09-17T12:00:00Z') });
            try {
                const explore = {
                    ...makeParameterizedExplore(),
                    targetDatabase,
                };
                explore.tables.orders.dimensions.selected_metric.parameterReferences =
                    ['period.start'];
                const structured = executeGetMetadata(
                    { requests: [{ type: 'explore', exploreIds: ['sales'] }] },
                    {
                        availableExplores: [explore],
                        projectParameterDefinitions: {
                            period: {
                                label: 'Period',
                                type: 'date_range',
                                default: 'inTheCurrent week',
                            },
                        },
                        queryTimezone: 'UTC',
                        startOfWeekByExplore,
                    },
                );
                const explored = structured.structuredContent.explores[0];
                if (explored.status !== 'found') throw new Error('not found');
                expect(explored.parameters[0].defaultDates?.start).toBe(
                    weekStart,
                );
            } finally {
                vi.useRealTimers();
            }
        },
    );

    it('omits only field inventories for internal preload while preserving rules and parameters', () => {
        const explore = makeParameterizedExplore();
        explore.aiHint = 'Use net revenue after refunds.';
        const args = {
            requests: [{ type: 'explore' as const, exploreIds: ['sales'] }],
        };
        const dependencies = {
            availableExplores: [explore],
            projectParameterDefinitions: {},
            queryTimezone: 'UTC',
            startOfWeekByExplore: {},
        };
        const full = executeGetMetadata(args, dependencies);
        const compact = executeGetMetadata(args, dependencies, {
            includeFieldLists: false,
        });
        expect(compact.structuredContent).toEqual(full.structuredContent);
        expect(compact.result).toContain('Use net revenue after refunds.');
        expect(compact.result).toContain('orders.metric');
        expect(compact.result).toContain('default: "revenue"');
        expect(compact.result).toContain('options: revenue, active_users');
        expect(compact.result).not.toContain('base dimensions');
        expect(compact.result).not.toContain('base metrics');
        expect(full.result).toContain('base dimensions');
    });

    it('renders referenced parameter definitions on the explore', async () => {
        const result = await execute(makeParameterizedExplore(), [
            { type: 'explore', exploreIds: ['sales'] },
        ]);

        expect(result.result).toContain('  parameters — ');
        expect(result.result).toContain('orders.metric');
        expect(result.result).toContain('default: "revenue"');
        expect(result.result).toContain('options: revenue, active_users');
    });

    it('omits the parameters block when nothing references one', async () => {
        const result = await execute(makeExplore({}), [
            { type: 'explore', exploreIds: ['sales'] },
        ]);

        expect(result.result).not.toContain('  parameters — ');
    });

    it('includes referenced project-level parameter definitions', () => {
        const explore = makeExplore({});
        explore.tables.orders.dimensions.status.parameterReferences = [
            'region',
        ];

        const structured = executeGetMetadata(
            { requests: [{ type: 'explore', exploreIds: ['sales'] }] },
            {
                availableExplores: [explore],
                queryTimezone: 'UTC',
                startOfWeekByExplore: {},
                projectParameterDefinitions: {
                    region: {
                        label: 'Region',
                        type: 'string',
                        default: 'emea',
                    },
                },
            },
        );

        expect(structured.structuredContent.explores[0]).toMatchObject({
            status: 'found',
            parameters: [
                {
                    name: 'region',
                    label: 'Region',
                    type: 'string',
                    default: 'emea',
                    options: null,
                },
            ],
        });
    });

    it('marks parameter-driven fields with their required parameters', async () => {
        const explore = makeParameterizedExplore();
        const result = await execute(explore, [
            {
                type: 'field',
                fields: [
                    { exploreId: 'sales', fieldId: 'orders_selected_metric' },
                ],
            },
        ]);

        expect(result.result).toContain('requires parameters: orders.metric');

        const structured = executeGetMetadata(
            {
                requests: [
                    {
                        type: 'field',
                        fields: [
                            {
                                exploreId: 'sales',
                                fieldId: 'orders_selected_metric',
                            },
                        ],
                    },
                ],
            },
            {
                availableExplores: [explore],
                projectParameterDefinitions: {},
                queryTimezone: 'UTC',
                startOfWeekByExplore: {},
            },
        );
        expect(structured.structuredContent.fields[0]).toMatchObject({
            status: 'found',
            requiredParameters: ['orders.metric'],
        });
    });
});

describe('fast source details', () => {
    it('adds whole join predicates and table filters only when enabled', () => {
        const explore = makeExplore({});
        explore.joinedTables = [
            {
                table: 'users',
                sqlOn: '${orders.user_id} = ${users.id}',
                compiledSqlOn: 'orders.user_id = users.id',
                always: true,
            },
        ];
        explore.tables.orders.sqlWhere = 'orders.deleted_at IS NULL';
        const args = {
            requests: [{ type: 'explore' as const, exploreIds: ['sales'] }],
        };
        const dependencies = {
            availableExplores: [explore],
            projectParameterDefinitions: {},
            queryTimezone: 'UTC',
            startOfWeekByExplore: {},
        };
        const legacy = executeGetMetadata(args, dependencies);
        const fast = executeGetMetadata(args, {
            ...dependencies,
            includeSourceDetails: true,
        });
        expect(fast.result).toContain(explore.joinedTables[0].sqlOn);
        expect(fast.result).toContain('orders.deleted_at IS NULL');
        expect(legacy.result).not.toContain('sqlOn');
        expect(legacy.result).not.toContain('orders.deleted_at IS NULL');
        expect(fast.structuredContent).toEqual(legacy.structuredContent);
        expect(
            executeGetMetadata(args, {
                ...dependencies,
                includeSourceDetails: false,
            }),
        ).toEqual(legacy);
    });
});

describe('getMetadata warehouse tables', () => {
    const exploreWithJoins = () => {
        const explore = makeExplore({});
        explore.tables.orders.sqlTable =
            '`example-project`.`analytics`.`fact_orders`';
        explore.tables.users = {
            ...explore.tables.orders,
            name: 'users',
            sqlTable: '"analytics"."public"."dim_customer"',
        };
        explore.tables.trips = {
            ...explore.tables.orders,
            name: 'trips',
            sqlTable: '(select * from raw.trips where valid)',
        };
        explore.joinedTables = ['users', 'trips'].map((table) => ({
            table,
            sqlOn: '',
            compiledSqlOn: '',
        }));
        return explore;
    };

    it('shows the warehouse table behind the base and joined tables', async () => {
        const output = await execute(exploreWithJoins(), [
            { type: 'explore', exploreIds: ['sales'] },
        ]);

        expect(output.result).toContain(
            '  base table: orders\n  warehouse table: example-project.analytics.fact_orders\n',
        );
        expect(output.result).toContain(
            ': users (analytics.public.dim_customer), trips (custom SQL source)',
        );
        expect(output.structuredContent).toMatchObject({
            explores: [
                {
                    warehouseTables: [
                        {
                            table: 'orders',
                            warehouseTable:
                                'example-project.analytics.fact_orders',
                        },
                        {
                            table: 'users',
                            warehouseTable: 'analytics.public.dim_customer',
                        },
                        { table: 'trips', warehouseTable: null },
                    ],
                },
            ],
        });
    });

    it('labels a base table read from custom SQL', async () => {
        const explore = makeExplore({});
        explore.tables.orders.sqlTable = 'SELECT 1 AS id';

        const output = await execute(explore, [
            { type: 'explore', exploreIds: ['sales'] },
        ]);

        expect(output.result).toContain(
            '  warehouse table: none (custom SQL source)',
        );
    });
});

describe('getMetadata structured output', () => {
    it('returns structuredContent that carries the facts rendered in the text', async () => {
        const explore = makeExplore({ fieldDescription: 'Order status' });
        const output = await execute(explore, [
            { type: 'explore', exploreIds: ['sales', 'missing'] },
            {
                type: 'field',
                fields: [
                    { exploreId: 'sales', fieldId: 'orders_status' },
                    { exploreId: 'sales', fieldId: 'orders_nope' },
                ],
            },
        ]);

        expect(toolGetMetadataOutputSchema.safeParse(output).success).toBe(
            true,
        );
        expect(output.metadata).toEqual({ status: 'success' });
        expect(output.structuredContent).toEqual({
            explores: [
                {
                    exploreId: 'sales',
                    status: 'found',
                    label: 'Sales',
                    description: null,
                    hint: null,
                    baseTable: 'orders',
                    joinedTables: [],
                    warehouseTables: [
                        { table: 'orders', warehouseTable: 'orders' },
                    ],
                    requiredFilters: [],
                    parameters: [],
                    baseDimensions: { count: 1, fieldIds: ['orders_status'] },
                    baseMetrics: { count: 0, fieldIds: [] },
                },
                {
                    exploreId: 'missing',
                    status: 'not_found',
                    error: 'Explore "missing" not found or not available to this agent.',
                },
            ],
            fields: [
                {
                    exploreId: 'sales',
                    fieldId: 'orders_status',
                    status: 'found',
                    kind: 'dimension',
                    fieldType: 'string',
                    label: 'Status',
                    filterType: 'string',
                    isFromJoinedTable: false,
                    joinedTableName: null,
                    caseSensitiveFilters: true,
                    defaultTimeDimension: null,
                    defaultTimeDimensionGranularity: null,
                    requiredParameters: [],
                    description: 'Order status',
                    hint: null,
                },
                {
                    exploreId: 'sales',
                    fieldId: 'orders_nope',
                    status: 'not_found',
                    error: 'Field "orders_nope" not found in explore "sales".',
                },
            ],
        });

        // The text and the structured content are one computation rendered twice.
        expect(output.result).toContain('Explore: sales (Sales)');
        expect(output.result).toContain('base dimensions (1): orders_status');
        expect(output.result).toContain(
            'Explore "missing" not found or not available to this agent.',
        );
        expect(output.result).toContain(
            'sales/orders_status  [dimension string]',
        );
        expect(output.result).toContain('description: Order status');
        expect(output.result).toContain(
            'Field "orders_nope" not found in explore "sales".',
        );
    });

    it('returns { error } as structuredContent when execution throws', async () => {
        const explore = makeExplore({});
        Object.defineProperty(explore, 'joinedTables', {
            get: () => {
                throw new Error('explore cache corrupted');
            },
        });

        const output = await execute(explore, [
            { type: 'explore', exploreIds: ['sales'] },
        ]);

        expect(toolGetMetadataOutputSchema.safeParse(output).success).toBe(
            true,
        );
        expect(output.metadata).toEqual({ status: 'error' });
        expect(output.result).toContain('Error getting metadata');
        expect(output.result).toContain('explore cache corrupted');
        expect(output.structuredContent).toEqual({ error: output.result });
    });
});
