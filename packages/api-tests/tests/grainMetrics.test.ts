import {
    getDefaultStartOfWeek,
    SEED_PROJECT,
    WeekDay,
    type WarehouseTypes,
} from '@lightdash/common';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

type Cell = string | number | boolean | null;

type GrainMetricCase = {
    name: string;
    explore: string;
    dimensions?: string[];
    metrics: string[];
    filters?: Record<string, unknown>;
    // Rows as [dimensions..., metrics...], in any order.
    expected: Cell[][];
};

const equals = (fieldId: string, value: unknown) => ({
    dimensions: {
        id: 'root',
        and: [
            {
                id: 'filter',
                target: { fieldId },
                operator: 'equals',
                values: [value],
            },
        ],
    },
});

/**
 * Worked examples published by other semantic layers, on the demo project's
 * `semantic_layer_examples` models. The same cases run on DuckDB in
 * `packages/backend/src/utils/QueryBuilder/grainMetrics/priorArt.duckdb.test.ts`.
 */
const CASES: GrainMetricCase[] = [
    {
        name: 'semi-additive: last snapshot date per customer and year',
        explore: 'sl_bank_balances',
        dimensions: ['customer_id', 'balance_date_year'],
        metrics: ['total_balance', 'closing_balance', 'opening_balance'],
        expected: [
            ['cust-001', '2024-01-01', 910, 210, 210],
            ['cust-001', '2025-01-01', 1180, 610, 570],
            ['cust-002', '2025-01-01', 510, 510, 510],
        ],
    },
    {
        name: 'semi-additive: last date vs the last row of every account',
        explore: 'sl_bank_balances',
        dimensions: ['balance_date_year'],
        metrics: [
            'closing_balance',
            'latest_balance',
            'average_closing_balance',
            'closing_balance_per_customer',
        ],
        expected: [
            ['2024-01-01', 210, 410, 210, 210],
            ['2025-01-01', 510, 1120, 255, 510],
        ],
    },
    {
        name: 'semi-additive: no dimensions',
        explore: 'sl_bank_balances',
        metrics: ['opening_balance', 'closing_balance', 'closing_customers'],
        expected: [[210, 510, 1]],
    },
    {
        name: 'semi-additive: month ends with a missing snapshot',
        explore: 'sl_daily_balances',
        dimensions: ['balance_date_month'],
        metrics: [
            'balance_naive',
            'opening_balance',
            'closing_balance',
            'balance_last_per_account',
            'average_balance_last_per_account',
        ],
        expected: [
            ['2026-01-01', 330, 150, 180, 180, 90],
            ['2026-02-01', 310, 160, 150, 220, 110],
        ],
    },
    {
        name: 'semi-additive: additive across days when grouped by the day',
        explore: 'sl_daily_balances',
        dimensions: ['balance_date_day'],
        metrics: ['balance_naive', 'closing_balance'],
        expected: [
            ['2026-01-30', 150, 150],
            ['2026-01-31', 180, 180],
            ['2026-02-27', 160, 160],
            ['2026-02-28', 150, 150],
        ],
    },
    {
        name: 'semi-additive: last date per account',
        explore: 'sl_daily_balances',
        dimensions: ['account'],
        metrics: ['closing_balance'],
        expected: [
            ['A', 150],
            ['B', 70],
        ],
    },
    {
        name: 'semi-additive: global last date vs the last row per user',
        explore: 'sl_user_balances',
        metrics: ['last_balance', 'last_balance_per_user'],
        expected: [[4000, 7250]],
    },
    {
        name: 'level of detail: fixed at the customer, averaged by region',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region'],
        metrics: ['average_orders_per_customer_fixed'],
        expected: [
            ['North', 3],
            ['South', 2],
        ],
    },
    {
        name: 'level of detail: fixed at the customer, no dimensions',
        explore: 'sl_lod_orders',
        metrics: ['average_orders_per_customer_fixed'],
        expected: [[2.5]],
    },
    {
        name: 'level of detail: share of the grand total',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region'],
        metrics: ['revenue', 'overall_revenue', 'share_of_overall_revenue'],
        expected: [
            ['North', 1300, 2100, 0.619],
            ['South', 800, 2100, 0.381],
        ],
    },
    {
        name: 'level of detail: fixed on a selected dimension repeats',
        explore: 'sl_lod_orders',
        dimensions: ['customer_id', 'sl_lod_customers_region'],
        metrics: ['orders_in_region', 'region_revenue', 'revenue'],
        expected: [
            [1, 'North', 6, 1300, 1000],
            [2, 'North', 6, 1300, 300],
            [3, 'South', 4, 800, 600],
            [4, 'South', 4, 800, 200],
        ],
    },
    {
        name: 'level of detail: include, by region',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region'],
        metrics: [
            'average_orders_per_customer',
            'average_revenue_per_customer',
        ],
        expected: [
            ['North', 3, 650],
            ['South', 2, 400],
        ],
    },
    {
        name: 'level of detail: include, by segment',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_segment'],
        metrics: [
            'average_orders_per_customer',
            'average_revenue_per_customer',
        ],
        expected: [
            ['Premium', 3.5, 800],
            ['Standard', 1.5, 250],
        ],
    },
    {
        name: 'level of detail: exclude a selected dimension',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region', 'category'],
        metrics: [
            'revenue',
            'revenue_all_categories',
            'share_of_all_categories',
        ],
        expected: [
            ['North', 'Clothing', 500, 1300, 0.385],
            ['North', 'Electronics', 800, 1300, 0.615],
            ['South', 'Clothing', 100, 800, 0.125],
            ['South', 'Electronics', 700, 800, 0.875],
        ],
    },
    {
        name: 'level of detail: excluding an unselected dimension has no effect',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region'],
        metrics: ['revenue', 'share_of_all_categories'],
        expected: [
            ['North', 1300, 1],
            ['South', 800, 1],
        ],
    },
    {
        name: 'level of detail: exclude a joined dimension',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region', 'sl_lod_customers_segment'],
        metrics: ['revenue', 'share_of_all_segments'],
        expected: [
            ['North', 'Premium', 1000, 0.769],
            ['North', 'Standard', 300, 0.231],
            ['South', 'Premium', 600, 0.75],
            ['South', 'Standard', 200, 0.25],
        ],
    },
    {
        name: 'level of detail: filters apply before fixed and exclude',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region', 'customer_id'],
        metrics: ['region_revenue', 'revenue_all_customers'],
        filters: equals('sl_lod_orders_customer_id', 1),
        expected: [['North', 1, 1000, 1000]],
    },
    {
        name: 'level of detail: not inflated next to a joined-table metric',
        explore: 'sl_lod_orders',
        dimensions: ['sl_lod_customers_region'],
        metrics: [
            'sl_lod_customers_customer_count',
            'average_revenue_per_customer',
            'region_revenue',
        ],
        expected: [
            ['North', 2, 650, 1300],
            ['South', 2, 400, 800],
        ],
    },
];

// The `sl_user_balances` seed rows.
const USER_BALANCES: Array<{ date: string; balance: number }> = [
    { date: '2019-12-31', balance: 1500 },
    { date: '2020-01-03', balance: 2000 },
    { date: '2020-01-09', balance: 3000 },
    { date: '2020-01-12', balance: 1500 },
    { date: '2020-01-14', balance: 1250 },
    { date: '2020-01-14', balance: 2000 },
    { date: '2020-01-15', balance: 4000 },
];

const DAY_MS = 24 * 60 * 60 * 1000;

const getWeekStart = (date: string, startOfWeek: WeekDay): string => {
    const time = Date.parse(`${date}T00:00:00Z`);
    // getUTCDay counts from Sunday; WeekDay counts from Monday.
    const weekDay = (new Date(time).getUTCDay() + 6) % 7;
    const daysIntoWeek = (weekDay - startOfWeek + 7) % 7;
    return new Date(time - daysIntoWeek * DAY_MS).toISOString().slice(0, 10);
};

// Each week's balance on its first snapshot date, as [week, balance] rows.
const firstBalanceByWeek = (startOfWeek: WeekDay): Cell[][] => {
    const firstDateByWeek = new Map<string, string>();
    USER_BALANCES.forEach(({ date }) => {
        const week = getWeekStart(date, startOfWeek);
        const firstDate = firstDateByWeek.get(week);
        if (firstDate === undefined || date < firstDate) {
            firstDateByWeek.set(week, date);
        }
    });
    return Array.from(firstDateByWeek, ([week, firstDate]) => [
        week,
        USER_BALANCES.filter(({ date }) => date === firstDate).reduce(
            (sum, { balance }) => sum + balance,
            0,
        ),
    ]);
};

// The project's start of week setting, or its warehouse's default.
async function getProjectStartOfWeek(
    client: ApiClient,
    projectUuid: string,
): Promise<WeekDay> {
    const resp = await client.get<
        Body<{
            warehouseConnection: {
                type: WarehouseTypes;
                startOfWeek?: WeekDay | null;
            };
        }>
    >(`/api/v1/projects/${projectUuid}`);
    expect(resp.status).toBe(200);
    const { type, startOfWeek } = resp.body.results.warehouseConnection;
    return startOfWeek ?? getDefaultStartOfWeek(type);
}

const qualify = (explore: string, fieldId: string) =>
    fieldId.startsWith('sl_') ? fieldId : `${explore}_${fieldId}`;

const normalize = (raw: unknown): Cell => {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number') return Math.round(raw * 1000) / 1000;
    if (typeof raw === 'boolean') return raw;
    const text = String(raw);
    if (/^-?\d+(\.\d+)?$/.test(text)) {
        return Math.round(Number(text) * 1000) / 1000;
    }
    // Dates come back as dates or timestamps depending on the warehouse.
    return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : text;
};

const sortRows = (rows: Cell[][]) =>
    [...rows].sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b)),
    );

// Ratios of decimals keep two decimal places on Trino (0.62 for 0.619), so
// numbers match when they agree to two decimal places.
const NUMBER_TOLERANCE = 0.0051;

function expectRowsToMatch(actual: Cell[][], expected: Cell[][]) {
    const expectedRows = sortRows(expected);
    const matches =
        actual.length === expectedRows.length &&
        actual.every(
            (row, rowIndex) =>
                row.length === expectedRows[rowIndex].length &&
                row.every((cell, cellIndex) => {
                    const expectedCell = expectedRows[rowIndex][cellIndex];
                    return typeof cell === 'number' &&
                        typeof expectedCell === 'number'
                        ? Math.abs(cell - expectedCell) <= NUMBER_TOLERANCE
                        : cell === expectedCell;
                }),
        );
    // On a mismatch, compare exactly so the failure shows the differing rows.
    if (!matches) expect(actual).toEqual(expectedRows);
}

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

async function runCase(
    client: ApiClient,
    projectUuid: string,
    testCase: GrainMetricCase,
): Promise<{ queryUuid: string; rows: Cell[][] }> {
    const dimensions = (testCase.dimensions ?? []).map((fieldId) =>
        qualify(testCase.explore, fieldId),
    );
    const metrics = testCase.metrics.map((fieldId) =>
        qualify(testCase.explore, fieldId),
    );
    const executeResp = await client.post<Body<{ queryUuid: string }>>(
        `${apiUrl}/projects/${projectUuid}/query/metric-query`,
        {
            context: 'exploreView',
            query: {
                exploreName: testCase.explore,
                dimensions,
                metrics,
                filters: testCase.filters ?? {},
                sorts: [],
                limit: 500,
                tableCalculations: [],
            },
        },
    );
    expect(executeResp.status).toBe(200);
    const { queryUuid } = executeResp.body.results;
    const results = await waitForResults(client, projectUuid, queryUuid);
    const rows = results.rows.map((row) =>
        [...dimensions, ...metrics].map((fieldId) =>
            normalize(row[fieldId]?.value.raw),
        ),
    );
    return { queryUuid, rows: sortRows(rows) };
}

function registerGrainMetricTests(
    getContext: () => { client: ApiClient; projectUuid: string },
) {
    it.each(CASES)('$name', async (testCase) => {
        const { client, projectUuid } = getContext();
        const { rows } = await runCase(client, projectUuid, testCase);
        expectRowsToMatch(rows, testCase.expected);
    });

    it('semi-additive: first balance of each week follows the start of week', async () => {
        const { client, projectUuid } = getContext();
        const startOfWeek = await getProjectStartOfWeek(client, projectUuid);
        const { rows } = await runCase(client, projectUuid, {
            name: 'first balance of each week',
            explore: 'sl_user_balances',
            dimensions: ['balance_date_week'],
            metrics: ['first_balance'],
            expected: [],
        });
        expectRowsToMatch(rows, firstBalanceByWeek(startOfWeek));
    });

    it('totals come from the warehouse, not from summing the result rows', async () => {
        const { client, projectUuid } = getContext();
        const { queryUuid } = await runCase(client, projectUuid, {
            name: 'source query',
            explore: 'sl_bank_balances',
            dimensions: ['customer_id', 'balance_date_year'],
            metrics: ['total_balance', 'closing_balance', 'latest_balance'],
            expected: [],
        });
        const totalResp = await client.post<Body<{ queryUuid: string }>>(
            `${apiUrl}/projects/${projectUuid}/query/${queryUuid}/calculate-total`,
            { kind: 'columnTotal' },
        );
        expect(totalResp.status).toBe(200);
        const totals = await waitForResults(
            client,
            projectUuid,
            totalResp.body.results.queryUuid,
        );
        expect(totals.rows).toHaveLength(1);
        const [total] = totals.rows;
        // Last date overall, and every account's own last row.
        expect(
            [
                'sl_bank_balances_total_balance',
                'sl_bank_balances_closing_balance',
                'sl_bank_balances_latest_balance',
            ].map((fieldId) => normalize(total[fieldId]?.value.raw)),
        ).toEqual([2600, 510, 1120]);
    });
}

// Postgres is covered by the seed project. Every other warehouse needs the
// demo project's `semantic_layer_examples` tables in its jaffle dataset.
// Databricks has no shared project: global setup leaves it out to avoid
// starting serverless compute on every run.
const remoteWarehouses = getAvailableWarehouseConfigs({
    includePostgres: false,
    includeDatabricks: false,
});

const UNREACHABLE_HOST =
    /status code (499|502|503|504)\b|ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|socket hang up/;

describe('Semi-additive and level of detail metrics', () => {
    describe('postgres (seed project)', () => {
        let admin: ApiClient;

        beforeAll(async () => {
            admin = await login();
        });

        registerGrainMetricTests(() => ({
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
            let unreachable: string | undefined;

            beforeAll(async () => {
                admin = await login();
                try {
                    projectUuid = await useSharedWarehouseProject(admin, name);
                } catch (error) {
                    if (
                        name !== 'trino' ||
                        !(error instanceof Error) ||
                        !UNREACHABLE_HOST.test(error.message)
                    )
                        throw error;
                    unreachable = error.message;
                }
            }, 420_000);

            beforeEach((ctx) => {
                if (unreachable)
                    ctx.skip(
                        `The ${name} host is not reachable: ${unreachable}`,
                    );
            });

            registerGrainMetricTests(() => ({
                client: admin,
                projectUuid,
            }));
        });
    }
});
