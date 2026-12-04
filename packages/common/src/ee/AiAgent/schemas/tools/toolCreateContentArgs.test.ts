import {
    createContentToolDefinition,
    mcpCreateContentToolDefinition,
} from './toolDefinitions';

const chart = {
    name: 'Orders by status',
    slug: 'orders-by-status',
    description: 'Orders by status',
    spaceSlug: 'jaffle-shop',
    version: 1,
    contentType: 'chart',
    verified: false,
    tableName: 'orders',
    metricQuery: {
        exploreName: 'orders',
        dimensions: ['orders_status'],
        metrics: ['orders_unique_order_count'],
        filters: {},
        sorts: [],
        limit: 500,
        tableCalculations: [],
    },
    chartConfig: { type: 'table' },
};

describe.each([
    ['without Documents', createContentToolDefinition],
    ['with Documents', mcpCreateContentToolDefinition],
])('create_content input %s', (_, definition) => {
    const { inputSchema } = definition.for('mcp');
    const errorFor = (content: unknown) =>
        inputSchema
            .safeParse({ type: 'chart', content })
            .error?.issues.map(({ path, message }) => ({ path, message }));

    test.each([
        ['omitted', chart],
        ['null', { ...chart, dashboardSlug: null }],
        ['set', { ...chart, dashboardSlug: 'orders' }],
    ])('accepts a chart with dashboardSlug %s', (_label, content) => {
        expect(errorFor(content)).toBeUndefined();
    });

    test('names the wrong keys of the closest content shape', () => {
        const { tableName, ...withoutTable } = chart;
        expect(errorFor({ ...withoutTable, verified: 'no' })).toEqual([
            {
                path: ['content'],
                message:
                    'verified: Invalid input: expected boolean, received string; tableName: Invalid input: expected string, received undefined',
            },
        ]);
        expect(errorFor('{}')).toEqual([
            {
                path: ['content'],
                message: 'Invalid input: expected object, received string',
            },
        ]);
    });

    test('lists the keys of each shape when the sent keys fit several', () => {
        const { tableName, metricQuery, chartConfig, ...sharedKeys } = chart;
        expect(errorFor(sharedKeys)).toEqual([
            {
                path: ['content'],
                message:
                    'Several shapes fit. Give valid keys for one: (tiles, tabs) or (tableName, metricQuery)',
            },
        ]);
    });

    test('rejects a long string without reading each character', () => {
        const start = performance.now();
        expect(errorFor('x'.repeat(5_000_000))).toHaveLength(1);
        expect(performance.now() - start).toBeLessThan(1000);
    });
});
