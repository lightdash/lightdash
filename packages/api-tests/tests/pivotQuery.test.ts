import { SEED_PROJECT } from '@lightdash/common';
import { beforeAll, describe, expect, it } from 'vitest';
import { ApiClient, Body } from '../helpers/api-client';
import { login } from '../helpers/auth';
import { getAvailableWarehouseConfigs } from '../helpers/projects';
import { useSharedWarehouseProject } from '../helpers/shared-projects';

const apiUrl = '/api/v2';

const fieldReference = (fieldId: string) => `\${${fieldId}}`;

type PivotResults = {
    status: string;
    columns?: Record<string, unknown>;
    rows: Record<string, unknown>[];
    pivotDetails?: {
        valuesColumns?: Array<{
            referenceField: string;
            pivotValues: Array<{ referenceField: string; value: unknown }>;
        }>;
        totalColumnCount?: number;
    } | null;
    error?: { message: string } | string | null;
};

/**
 * POST a pivoted metric query and poll until the results are ready.
 *
 * Driving the API directly (no browser) avoids the explore-page auto-fetch
 * that races the pivoted vs non-pivoted result polls in the equivalent UI test.
 */
async function runPivotQuery(
    client: ApiClient,
    projectUuid: string,
    query: Record<string, unknown>,
    pivotConfiguration: Record<string, unknown>,
): Promise<PivotResults> {
    const executeResp = await client.post<Body<{ queryUuid: string }>>(
        `${apiUrl}/projects/${projectUuid}/query/metric-query`,
        { context: 'exploreView', query, pivotConfiguration },
    );
    expect(executeResp.status).toBe(200);
    const { queryUuid } = executeResp.body.results;

    // Up to 60s (300 × 200ms) to tolerate slow CI / cold caches.
    for (let i = 0; i < 300; i += 1) {
        const resp = await client.get<Body<PivotResults>>(
            `${apiUrl}/projects/${projectUuid}/query/${queryUuid}?page=1&pageSize=500`,
        );
        const { results } = resp.body;
        if (results.error) {
            const message =
                typeof results.error === 'string'
                    ? results.error
                    : results.error.message;
            throw new Error(`Query failed: ${message}`);
        }
        if (results.status === 'ready') {
            return results;
        }
        await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error('Pivot query did not complete in time');
}

const getColumnIds = (results: PivotResults): string[] => [
    ...Object.keys(results.columns ?? {}),
    ...results.rows.flatMap((row) => Object.keys(row)),
];

const getValuesColumnReferences = (results: PivotResults): string[] =>
    (results.pivotDetails?.valuesColumns ?? []).map(
        (column) => column.referenceField,
    );

const getRawValues = (
    rows: Record<string, unknown>[],
    fieldId: string,
): unknown[] =>
    rows
        .map((row) => {
            const cell = row[fieldId] as
                | { value?: { raw?: unknown } }
                | undefined;
            return cell?.value?.raw ?? cell;
        })
        .filter((value) => value !== undefined && value !== null);

type PivotTestContext = { client: ApiClient; projectUuid: string };

function registerPivotQueryTests(
    label: string,
    getContext: () => PivotTestContext,
) {
    it(`[${label}] excludes a sort-only metric from pivoted results`, async () => {
        const { client, projectUuid } = getContext();
        const query = {
            exploreName: 'orders',
            dimensions: ['customers_customer_id', 'orders_is_completed'],
            metrics: ['orders_total_order_amount', 'orders_unique_order_count'],
            filters: {},
            sorts: [{ fieldId: 'orders_total_order_amount', descending: true }],
            limit: 500,
            tableCalculations: [],
            additionalMetrics: [],
            metricOverrides: {},
        };

        // orders_unique_order_count is displayed; orders_total_order_amount is
        // only used to sort, so it must not leak into the pivoted output.
        const pivotConfiguration = {
            indexColumn: {
                reference: 'customers_customer_id',
                type: 'category',
            },
            groupByColumns: [{ reference: 'orders_is_completed' }],
            valuesColumns: [
                { reference: 'orders_unique_order_count', aggregation: 'any' },
            ],
            sortOnlyColumns: [
                { reference: 'orders_total_order_amount', aggregation: 'any' },
            ],
            sortBy: [
                { reference: 'orders_total_order_amount', direction: 'DESC' },
            ],
        };

        const results = await runPivotQuery(
            client,
            projectUuid,
            query,
            pivotConfiguration,
        );

        expect(results.rows.length).toBeGreaterThan(1);
        expect(
            getColumnIds(results).some((columnId) =>
                columnId.includes('orders_total_order_amount'),
            ),
        ).toBe(false);
        expect(getValuesColumnReferences(results)).not.toContain(
            'orders_total_order_amount',
        );
    });

    it(`[${label}] excludes a sort-only table calculation from pivoted results`, async () => {
        const { client, projectUuid } = getContext();
        const query = {
            exploreName: 'orders',
            dimensions: ['customers_customer_id', 'orders_is_completed'],
            metrics: ['orders_total_order_amount'],
            filters: {},
            sorts: [{ fieldId: 'revenue_rank', descending: false }],
            limit: 500,
            tableCalculations: [
                {
                    name: 'revenue_rank',
                    displayName: 'Revenue rank',
                    type: 'number',
                    sql: `rank() over (order by ${fieldReference(
                        'orders.total_order_amount',
                    )} desc)`,
                },
            ],
            additionalMetrics: [],
            metricOverrides: {},
        };

        // revenue_rank is only used to sort, so it must not become a value column.
        const pivotConfiguration = {
            indexColumn: {
                reference: 'customers_customer_id',
                type: 'category',
            },
            groupByColumns: [{ reference: 'orders_is_completed' }],
            valuesColumns: [
                { reference: 'orders_total_order_amount', aggregation: 'any' },
            ],
            sortOnlyColumns: [
                { reference: 'revenue_rank', aggregation: 'any' },
            ],
            sortBy: [{ reference: 'revenue_rank', direction: 'ASC' }],
        };

        const results = await runPivotQuery(
            client,
            projectUuid,
            query,
            pivotConfiguration,
        );

        expect(results.rows.length).toBeGreaterThan(1);
        expect(getValuesColumnReferences(results)).not.toContain(
            'revenue_rank',
        );
    });

    it(`[${label}] keeps a self-sorted x-axis table calculation as an index column`, async () => {
        const { client, projectUuid } = getContext();
        const query = {
            exploreName: 'orders',
            dimensions: [
                'customers_first_name',
                'customers_last_name',
                'orders_order_date_week',
            ],
            metrics: ['orders_total_order_amount'],
            filters: {},
            sorts: [{ fieldId: 'customer_label', descending: false }],
            limit: 500,
            tableCalculations: [
                {
                    name: 'customer_label',
                    displayName: 'Customer label',
                    type: 'string',
                    sql: `concat(${fieldReference(
                        'customers.first_name',
                    )}, ' ', ${fieldReference('customers.last_name')})`,
                },
            ],
            additionalMetrics: [],
            metricOverrides: {},
        };

        // customer_label is the x-axis sorted by itself, so it stays an index
        // column (not a sort-only column) and its values appear in the output.
        const pivotConfiguration = {
            indexColumn: [
                { reference: 'customer_label', type: 'category' },
                { reference: 'customers_first_name', type: 'category' },
                { reference: 'customers_last_name', type: 'category' },
            ],
            groupByColumns: [{ reference: 'orders_order_date_week' }],
            valuesColumns: [
                { reference: 'orders_total_order_amount', aggregation: 'any' },
            ],
            sortBy: [{ reference: 'customer_label', direction: 'ASC' }],
        };

        const results = await runPivotQuery(
            client,
            projectUuid,
            query,
            pivotConfiguration,
        );

        const labels = getRawValues(results.rows, 'customer_label');
        expect(labels.length).toBeGreaterThan(1);
        expect(new Set(labels).size).toBeGreaterThan(1);
    });

    it(`[${label}] keeps a self-sorted x-axis metric as an index column`, async () => {
        const { client, projectUuid } = getContext();
        const query = {
            exploreName: 'orders',
            dimensions: ['orders_is_completed'],
            metrics: ['orders_unique_order_count', 'orders_total_order_amount'],
            filters: {},
            sorts: [{ fieldId: 'orders_unique_order_count', descending: true }],
            limit: 500,
            tableCalculations: [],
            additionalMetrics: [],
            metricOverrides: {},
        };

        // orders_unique_order_count is the x-axis metric sorted by itself, so it
        // stays an index column and its values appear in the output.
        const pivotConfiguration = {
            indexColumn: {
                reference: 'orders_unique_order_count',
                type: 'category',
            },
            groupByColumns: [{ reference: 'orders_is_completed' }],
            valuesColumns: [
                { reference: 'orders_total_order_amount', aggregation: 'any' },
            ],
            sortBy: [
                { reference: 'orders_unique_order_count', direction: 'DESC' },
            ],
        };

        const results = await runPivotQuery(
            client,
            projectUuid,
            query,
            pivotConfiguration,
        );

        expect(
            getRawValues(results.rows, 'orders_unique_order_count').length,
        ).toBeGreaterThan(0);
    });

    it.each([
        ['without a sort', []],
        [
            'sorted by a metric',
            [{ reference: 'orders_unique_order_count', direction: 'DESC' }],
        ],
    ])(
        `[${label}] groups into series by a float dimension %s`,
        async (_, sortBy) => {
            const { client, projectUuid } = getContext();
            // Decimal literals are FLOAT64 on BigQuery, which refuses them as
            // a PARTITION BY key.
            const query = {
                exploreName: 'orders',
                dimensions: ['orders_is_completed', 'status_score'],
                metrics: ['orders_unique_order_count'],
                filters: {},
                sorts: [],
                limit: 500,
                tableCalculations: [],
                additionalMetrics: [],
                metricOverrides: {},
                customDimensions: [
                    {
                        id: 'status_score',
                        name: 'Status score',
                        table: 'orders',
                        type: 'sql',
                        sql: `CASE WHEN ${fieldReference(
                            'orders.status',
                        )} = 'completed' THEN 0.5 WHEN ${fieldReference(
                            'orders.status',
                        )} = 'placed' THEN 0.25 ELSE 0.125 END`,
                        dimensionType: 'number',
                    },
                ],
            };
            const pivotConfiguration = {
                indexColumn: {
                    reference: 'orders_is_completed',
                    type: 'category',
                },
                groupByColumns: [{ reference: 'status_score' }],
                valuesColumns: [
                    {
                        reference: 'orders_unique_order_count',
                        aggregation: 'any',
                    },
                ],
                sortBy,
            };

            const results = await runPivotQuery(
                client,
                projectUuid,
                query,
                pivotConfiguration,
            );

            const seriesScores = (results.pivotDetails?.valuesColumns ?? [])
                .flatMap((column) => column.pivotValues)
                .map(({ value }) => Number(value))
                .sort((a, b) => a - b);
            expect(seriesScores).toEqual([0.125, 0.25, 0.5]);
            // Snowflake returns no column count yet
            if (label !== 'snowflake') {
                expect(results.pivotDetails?.totalColumnCount).toBe(3);
            }
            expect(results.rows).toHaveLength(2);
        },
    );
}

// Postgres is covered by the seed project below. Databricks is excluded to avoid
// starting serverless compute for this suite.
// Trino is skipped: its CI host is intermittently unreachable (ETIMEDOUT).
const pivotWarehouseEntries = getAvailableWarehouseConfigs({
    includePostgres: false,
    includeDatabricks: false,
}).filter(({ name }) => name !== 'trino');

describe('Pivot query API', () => {
    // Postgres: reuse the already-seeded project (no create/refresh needed).
    describe('postgres (seed project)', () => {
        let admin: ApiClient;

        beforeAll(async () => {
            admin = await login();
        });

        registerPivotQueryTests('postgres', () => ({
            client: admin,
            projectUuid: SEED_PROJECT.project_uuid,
        }));
    });

    // Every other warehouse: run the same pivot suite against the shared
    // project global setup created for it. Skipped when creds are absent.
    for (const { name } of pivotWarehouseEntries) {
        // Remote warehouses drop a connection now and then ("socket hang up");
        // one retry keeps that transient from failing the run.
        describe(name, { retry: 1 }, () => {
            let admin: ApiClient;
            let projectUuid: string;

            beforeAll(async () => {
                admin = await login();
                projectUuid = await useSharedWarehouseProject(admin, name);
            }, 420_000);

            registerPivotQueryTests(name, () => ({
                client: admin,
                projectUuid,
            }));
        });
    }
});
