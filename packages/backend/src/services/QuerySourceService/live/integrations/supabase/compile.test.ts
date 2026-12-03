import {
    ApiConnectorType,
    FilterOperator,
    getApiSourceQueryIssues,
    getItemMap,
    SupportedDbtAdapter,
    UnitOfTime,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { supabaseIntegration } from '.';
import { buildLiveExplore } from '../../explores/definition';
import { parseLiveRequest } from '../../integration';
import {
    readSupabaseColumns,
    SUPABASE_STRUCTURED_FILTERS,
    toSupabaseTable,
} from './catalog';
import { compileSupabaseQuery } from './compile';
import { ORDERS_TABLE, toSupabaseTableExplore } from './supabase.fixtures';

const DEFINITION = {
    ...toSupabaseTableExplore('orders', ORDERS_TABLE),
    name: 'table',
};

const EXPLORE = buildLiveExplore({
    definition: DEFINITION,
    exploreName: 'orders_table',
    label: 'Orders',
    connectionUuid: 'connection-uuid',
    integration: ApiConnectorType.SUPABASE,
    baseVersion: 1,
    capabilities: supabaseIntegration.query.capabilities,
    warehouseSqlBuilder: warehouseSqlBuilderFromType(
        SupportedDbtAdapter.DUCKDB,
    ),
});

const TODAY = '2026-11-30';

const rule = (
    field: string,
    operator: FilterOperator,
    values: unknown[] = [],
): FilterRule => ({
    id: `${field}-${operator}`,
    target: { fieldId: `orders_table_${field}` },
    operator,
    values,
});

const query = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
    exploreName: 'orders_table',
    dimensions: ['orders_table_status', 'orders_table_amount'],
    metrics: [],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
    ...overrides,
});

const compile = (metricQuery: MetricQuery) =>
    JSON.parse(
        compileSupabaseQuery({ explore: EXPLORE, metricQuery, today: TODAY })
            .query,
    );

const withFilters = (rules: FilterRule[]) =>
    query({
        filters: { dimensions: { id: 'root', and: rules } },
    });

describe('Supabase columns', () => {
    it('turns each column into a dimension of its type', () => {
        expect(
            DEFINITION.dimensions.map(({ name, apiName, type, label }) => ({
                name,
                apiName,
                type,
                label,
            })),
        ).toEqual([
            { name: 'id', apiName: 'id', type: 'number', label: 'Id' },
            {
                name: 'created_at',
                apiName: 'created_at',
                type: 'timestamp',
                label: 'Created at',
            },
            {
                name: 'order_date',
                apiName: 'order_date',
                type: 'date',
                label: 'Order date',
            },
            {
                name: 'status',
                apiName: 'status',
                type: 'string',
                label: 'Status',
            },
            {
                name: 'amount',
                apiName: 'amount',
                type: 'number',
                label: 'Amount',
            },
            {
                name: 'is_paid',
                apiName: 'is_paid',
                type: 'boolean',
                label: 'Is paid',
            },
            {
                name: 'metadata',
                apiName: 'metadata',
                type: 'string',
                label: 'Metadata',
            },
            { name: 'tags', apiName: 'tags', type: 'string', label: 'Tags' },
            {
                name: 'customer_name',
                apiName: 'Customer Name',
                type: 'string',
                label: 'Customer name',
            },
        ]);
    });

    it('keeps column comments and drops key markers', () => {
        const byName = Object.fromEntries(
            DEFINITION.dimensions.map((field) => [field.name, field]),
        );
        expect(byName.id.description).toBe('This is a Primary Key.');
        expect(byName.status.description).toBe('Order state');
        expect(byName.amount.description).toBeUndefined();
    });

    it('gives clashing names a suffix and reads an unknown shape as no columns', () => {
        const { columns } = toSupabaseTable(
            'table',
            readSupabaseColumns({
                properties: { 'a-b': {}, a_b: {}, 'A B': {} },
            }),
        );
        expect(columns.map(({ key }) => key)).toEqual([
            'a_b',
            'a_b_2',
            'a_b_3',
        ]);
        expect(readSupabaseColumns({ nope: true })).toEqual([]);
    });

    it('only checks geometry and XML columns for being empty', () => {
        const { columns } = toSupabaseTable(
            'table',
            readSupabaseColumns({
                properties: {
                    location: { type: 'string', format: 'point' },
                    body: { type: 'string', format: 'xml' },
                },
            }),
        );
        expect(columns.map(({ filterOperators }) => filterOperators)).toEqual([
            SUPABASE_STRUCTURED_FILTERS,
            SUPABASE_STRUCTURED_FILTERS,
        ]);
    });
});

describe('compileSupabaseQuery', () => {
    it('selects the dimensions by column name', () => {
        expect(
            compile(
                query({
                    dimensions: [
                        'orders_table_customer_name',
                        'orders_table_amount',
                    ],
                }),
            ),
        ).toEqual({
            table: 'orders',
            select: ['Customer Name', 'amount'],
            tieBreakers: ['Customer Name', 'amount'],
        });
    });

    it('breaks ties with the other selected columns, skipping JSON and arrays', () => {
        const compiled = compileSupabaseQuery({
            explore: EXPLORE,
            today: TODAY,
            metricQuery: query({
                dimensions: [
                    'orders_table_status',
                    'orders_table_metadata',
                    'orders_table_tags',
                    'orders_table_id',
                ],
                sorts: [{ fieldId: 'orders_table_id', descending: true }],
            }),
        });
        expect(JSON.parse(compiled.query)).toMatchObject({
            order: [{ column: 'id', ascending: false }],
            tieBreakers: ['status'],
        });
    });

    it('sorts in Supabase', () => {
        const compiled = compileSupabaseQuery({
            explore: EXPLORE,
            today: TODAY,
            metricQuery: query({
                sorts: [
                    { fieldId: 'orders_table_amount', descending: true },
                    { fieldId: 'orders_table_status', descending: false },
                ],
            }),
        });
        expect(compiled.localSorts).toEqual([]);
        expect(JSON.parse(compiled.query).order).toEqual([
            { column: 'amount', ascending: false },
            { column: 'status', ascending: true },
        ]);
    });

    it('translates each filter', () => {
        expect(
            compile(
                withFilters([
                    rule('status', FilterOperator.EQUALS, ['paid']),
                    rule('status', FilterOperator.NOT_EQUALS, ['void', 'lost']),
                    rule('customer_name', FilterOperator.INCLUDE, [
                        'acme',
                        'globex',
                    ]),
                    rule('status', FilterOperator.STARTS_WITH, ['pa']),
                    rule('amount', FilterOperator.GREATER_THAN, [100]),
                    rule('is_paid', FilterOperator.EQUALS, [true]),
                    rule('metadata', FilterOperator.NOT_NULL),
                    rule('order_date', FilterOperator.IN_BETWEEN, [
                        '2026-01-01',
                        '2026-01-31',
                    ]),
                    rule('created_at', FilterOperator.LESS_THAN, [
                        '2026-02-01',
                    ]),
                ]),
            ).filters,
        ).toEqual([
            { column: 'status', operator: 'eq', value: 'paid' },
            { column: 'status', operator: 'not_in', value: ['void', 'lost'] },
            {
                column: 'Customer Name',
                operator: 'ilike',
                value: ['*acme*', '*globex*'],
            },
            { column: 'status', operator: 'ilike', value: 'pa*' },
            { column: 'amount', operator: 'gt', value: '100' },
            { column: 'is_paid', operator: 'eq', value: 'true' },
            { column: 'metadata', operator: 'not_null' },
            { column: 'order_date', operator: 'gte', value: '2026-01-01' },
            { column: 'order_date', operator: 'lte', value: '2026-01-31' },
            {
                column: 'created_at',
                operator: 'lt',
                value: '2026-02-01T00:00:00.000Z',
            },
        ]);
    });

    it('runs "in the current" saved with no values', () => {
        expect(
            compile(
                withFilters([
                    {
                        ...rule(
                            'order_date',
                            FilterOperator.IN_THE_CURRENT,
                            [],
                        ),
                        values: undefined,
                        settings: { unitOfTime: UnitOfTime.months },
                    },
                ]),
            ).filters,
        ).toEqual([
            { column: 'order_date', operator: 'gte', value: '2026-11-01' },
            { column: 'order_date', operator: 'lt', value: '2026-12-01' },
        ]);
    });

    it('runs "in the last" and "in the current" as whole UTC days', () => {
        expect(
            compile(
                withFilters([
                    rule('created_at', FilterOperator.IN_THE_PAST, [30]),
                    {
                        ...rule(
                            'order_date',
                            FilterOperator.IN_THE_CURRENT,
                            [1],
                        ),
                        settings: { unitOfTime: UnitOfTime.months },
                    },
                ]),
            ).filters,
        ).toEqual([
            {
                column: 'created_at',
                operator: 'gte',
                value: '2026-10-31T00:00:00.000Z',
            },
            {
                column: 'created_at',
                operator: 'lt',
                value: '2026-12-01T00:00:00.000Z',
            },
            { column: 'order_date', operator: 'gte', value: '2026-11-01' },
            { column: 'order_date', operator: 'lt', value: '2026-12-01' },
        ]);
    });

    it('passes the shared check for relative dates and refuses hours', () => {
        const metricQuery = withFilters([
            rule('created_at', FilterOperator.IN_THE_PAST, [30]),
        ]);
        expect(
            getApiSourceQueryIssues(EXPLORE.apiSource!, metricQuery),
        ).toEqual([]);
        expect(() =>
            compile(
                withFilters([
                    {
                        ...rule('created_at', FilterOperator.IN_THE_PAST, [6]),
                        settings: { unitOfTime: UnitOfTime.hours },
                    },
                ]),
            ),
        ).toThrow('Supabase filters "in the last" by whole days, not hours.');
    });

    it('lets the shared check refuse what Supabase cannot filter', () => {
        const issues = getApiSourceQueryIssues(
            EXPLORE.apiSource!,
            withFilters([
                rule('created_at', FilterOperator.EQUALS, ['2026-01-01']),
                rule('metadata', FilterOperator.EQUALS, ['{}']),
            ]),
            { itemsMap: getItemMap(EXPLORE) },
        );
        expect(issues.length).toBeGreaterThan(0);
    });

    it('needs a column', () => {
        expect(() => compile(query({ dimensions: [] }))).toThrow(
            'Pick at least one column',
        );
    });

    it('writes a request the integration reads back', () => {
        const compiled = compileSupabaseQuery({
            explore: EXPLORE,
            today: TODAY,
            metricQuery: withFilters([
                rule('status', FilterOperator.EQUALS, ['paid', 'open']),
            ]),
        });
        expect(() =>
            parseLiveRequest(supabaseIntegration, compiled.query),
        ).not.toThrow();
    });

    it('reads the table the explore stands for, typing its columns', () => {
        const explore = buildLiveExplore({
            definition: {
                ...toSupabaseTableExplore('customers', {
                    properties: {
                        id: { type: 'integer', format: 'bigint' },
                        'Full Name': { type: 'string', format: 'text' },
                        joined: { type: 'string', format: 'date' },
                        tags: { type: 'array', format: 'text[]' },
                    },
                }),
                name: 'customers',
            },
            exploreName: 'orders_customers',
            label: 'Customers',
            connectionUuid: 'connection-uuid',
            integration: ApiConnectorType.SUPABASE,
            baseVersion: 1,
            capabilities: supabaseIntegration.query.capabilities,
            warehouseSqlBuilder: warehouseSqlBuilderFromType(
                SupportedDbtAdapter.DUCKDB,
            ),
        });
        const types = Object.fromEntries(
            Object.values(getItemMap(explore)).map((item) => [
                item.name,
                'type' in item ? item.type : null,
            ]),
        );
        expect(types).toEqual({
            id: 'number',
            full_name: 'string',
            joined: 'date',
            tags: 'string',
        });
        const compiled = compileSupabaseQuery({
            explore,
            today: TODAY,
            metricQuery: query({
                exploreName: 'orders_customers',
                dimensions: ['orders_customers_full_name'],
            }),
        });
        expect(JSON.parse(compiled.query)).toEqual({
            table: 'customers',
            select: ['Full Name'],
            tieBreakers: ['Full Name'],
        });
    });
});
