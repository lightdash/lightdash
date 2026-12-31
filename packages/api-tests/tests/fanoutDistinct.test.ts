import { SEED_PROJECT } from '@lightdash/common';
import { beforeAll, describe, expect, it } from 'vitest';
import { ApiClient, Body } from '../helpers/api-client';
import { login } from '../helpers/auth';
import { getAvailableWarehouseConfigs } from '../helpers/projects';
import { useSharedWarehouseProject } from '../helpers/shared-projects';

const apiUrl = '/api/v2';

type QueryResults = {
    status: string;
    rows: Record<string, { value: { raw: unknown } } | undefined>[];
    error?: { message: string } | string | null;
};

type Row = Record<string, number | string | null>;

type FanoutQuery = {
    explore: string;
    dimensions?: string[];
    metrics: string[];
    filters?: Record<string, unknown>;
};

type FanoutContext = { client: ApiClient; projectUuid: string };

// Warehouses return numerics as numbers or strings.
const normalize = (raw: unknown): number | string | null => {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number') return raw;
    const text = String(raw);
    return text.trim() !== '' && Number.isFinite(Number(text))
        ? Number(text)
        : text;
};

async function waitForResults(
    client: ApiClient,
    projectUuid: string,
    queryUuid: string,
): Promise<QueryResults> {
    // Up to 100s: remote warehouses can be slow to start.
    for (let i = 0; i < 500; i += 1) {
        const resp = await client.get<Body<QueryResults>>(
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
        if (results.status === 'ready') return results;
        await new Promise((resolve) => {
            setTimeout(resolve, 200);
        });
    }
    throw new Error('Query did not finish in time');
}

async function runQuery(
    { client, projectUuid }: FanoutContext,
    query: FanoutQuery,
): Promise<Row[]> {
    const fieldIds = [...(query.dimensions ?? []), ...query.metrics];
    const executeResp = await client.post<Body<{ queryUuid: string }>>(
        `${apiUrl}/projects/${projectUuid}/query/metric-query`,
        {
            context: 'exploreView',
            query: {
                exploreName: query.explore,
                dimensions: query.dimensions ?? [],
                metrics: query.metrics,
                filters: query.filters ?? {},
                sorts: [],
                limit: 500,
                tableCalculations: [],
            },
        },
    );
    expect(executeResp.status).toBe(200);
    const results = await waitForResults(
        client,
        projectUuid,
        executeResp.body.results.queryUuid,
    );
    return results.rows.map((row) =>
        Object.fromEntries(
            fieldIds.map((fieldId) => [
                fieldId,
                normalize(row[fieldId]?.value.raw),
            ]),
        ),
    );
}

async function runTotal(
    context: FanoutContext,
    explore: string,
    metric: string,
): Promise<number> {
    const rows = await runQuery(context, { explore, metrics: [metric] });
    expect(rows).toHaveLength(1);
    const total = Number(rows[0][metric]);
    expect(total).toBeGreaterThan(0);
    return total;
}

const sumOf = (rows: Row[], metric: string) =>
    rows.reduce((sum, row) => sum + Number(row[metric]), 0);

function registerFanoutTests(getContext: () => FanoutContext) {
    it('sum_distinct matches SUM on the table that is not fanned out', async () => {
        const context = getContext();
        const direct = await runTotal(
            context,
            'orders',
            'orders_total_order_amount',
        );
        const deduped = await runTotal(
            context,
            'customers',
            'customers_total_order_amount_deduped',
        );
        expect(deduped).toBeCloseTo(direct, 2);
    });

    it('sum_distinct grouped by its distinct keys adds up to the total', async () => {
        const context = getContext();
        const metric =
            'customer_order_payments_total_payment_by_method_per_order';
        const dimensions = [
            'customer_order_payments_order_id',
            'customer_order_payments_payment_method',
        ];
        const total = await runTotal(
            context,
            'customer_order_payments',
            metric,
        );
        const rows = await runQuery(context, {
            explore: 'customer_order_payments',
            dimensions,
            metrics: [metric],
        });
        // Differing values show the total was not repeated on every row.
        expect(new Set(rows.map((row) => row[metric])).size).toBeGreaterThan(1);
        expect(sumOf(rows, metric)).toBeCloseTo(total, 2);
        rows.forEach((row) => {
            dimensions.forEach((fieldId) => {
                expect(row[fieldId]).not.toBe(null);
            });
        });
    });

    it('sum_distinct grouped by a dimension outside its distinct keys adds up to the total', async () => {
        const context = getContext();
        const metric = 'customer_order_payments_total_payment_amount_deduped';
        const total = await runTotal(
            context,
            'customer_order_payments',
            metric,
        );
        const rows = await runQuery(context, {
            explore: 'customer_order_payments',
            dimensions: ['customer_order_payments_payment_method'],
            metrics: [metric],
        });
        expect(new Set(rows.map((row) => row[metric])).size).toBeGreaterThan(1);
        expect(sumOf(rows, metric)).toBeCloseTo(total, 2);
    });

    it('average_distinct matches AVG on the table that is not fanned out', async () => {
        const context = getContext();
        const direct = await runTotal(
            context,
            'orders',
            'orders_average_order_amount',
        );
        // A whole number would not show integer truncation.
        expect(direct % 1).not.toBe(0);
        const deduped = await runTotal(
            context,
            'customers',
            'customers_avg_order_amount_deduped',
        );
        expect(deduped).toBeCloseTo(direct, 2);
    });

    it('average_distinct is null when every value is null', async () => {
        const metric = 'customers_avg_order_amount_deduped';
        const rows = await runQuery(getContext(), {
            explore: 'customers',
            metrics: [metric],
            filters: {
                dimensions: {
                    id: 'root',
                    and: [
                        {
                            id: 'filter-null-amounts',
                            target: { fieldId: 'orders_amount' },
                            operator: 'isNull',
                            values: [],
                        },
                    ],
                },
            },
        });
        expect(rows).toHaveLength(1);
        expect(rows[0][metric]).toBe(null);
    });
}

// Postgres is covered by the seed project. Databricks has no shared project:
// global setup leaves it out to avoid starting serverless compute on every run.
const remoteWarehouses = getAvailableWarehouseConfigs({
    includePostgres: false,
    includeDatabricks: false,
});

describe('Fanout deduplication with sum_distinct and average_distinct', () => {
    describe('postgres (seed project)', () => {
        let admin: ApiClient;

        beforeAll(async () => {
            admin = await login();
        });

        registerFanoutTests(() => ({
            client: admin,
            projectUuid: SEED_PROJECT.project_uuid,
        }));
    });

    for (const { name } of remoteWarehouses) {
        // Remote warehouses drop a connection now and then ("socket hang up");
        // a retry keeps that transient from failing the run.
        describe(name, { retry: 2 }, () => {
            let admin: ApiClient;
            let projectUuid: string;

            beforeAll(async () => {
                admin = await login();
                projectUuid = await useSharedWarehouseProject(admin, name);
            }, 420_000);

            registerFanoutTests(() => ({ client: admin, projectUuid }));
        });
    }
});
