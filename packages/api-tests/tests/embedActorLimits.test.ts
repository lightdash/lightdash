import {
    CreateEmbedJwt,
    JWT_HEADER_NAME,
    SEED_PROJECT,
    ServiceAccountScope,
} from '@lightdash/common';
import { randomUUID } from 'crypto';
import { ApiClient, Body } from '../helpers/api-client';
import { login } from '../helpers/auth';
import {
    testContentName,
    TestResourceTracker,
    uniqueName,
} from '../helpers/test-isolation';

const projectUuid = SEED_PROJECT.project_uuid;
const EMBED_API_PREFIX = `/api/v1/embed/${projectUuid}`;
const withProject = `projectUuid=${projectUuid}`;

type ChartExtras = {
    customDimensions?: object[];
    tableCalculations?: object[];
};

const ordersChart = (
    name: string,
    spaceUuid: string,
    { customDimensions = [], tableCalculations = [] }: ChartExtras = {},
) => ({
    name,
    description: 'embed actor limits api test',
    tableName: 'orders',
    spaceUuid,
    metricQuery: {
        exploreName: 'orders',
        dimensions: ['orders_status'],
        metrics: ['orders_total_order_amount'],
        filters: {},
        sorts: [],
        limit: 10,
        tableCalculations,
        additionalMetrics: [],
        customDimensions,
    },
    chartConfig: { type: 'table', config: {} },
    tableConfig: {
        columnOrder: ['orders_status', 'orders_total_order_amount'],
    },
});

const sqlDimension = {
    id: 'embed_sql_dimension',
    name: 'embed sql dimension',
    type: 'sql',
    table: 'orders',
    sql: '1',
    dimensionType: 'number',
};
const sqlTableCalculation = {
    name: 'embed_sql_calc',
    displayName: 'embed sql calc',
    sql: '1',
};

// The actor is an admin service account, so every refusal below comes from the embed limit.
describe('Embed token actor limits', () => {
    let admin: ApiClient;
    let embedEnabled = true;
    const tracker = new TestResourceTracker();
    let writeSpaceUuid: string;
    let otherSpaceUuid: string;
    let childSpaceUuid: string;
    let writeSpaceChartUuid: string;
    let otherSpaceChartUuid: string;
    let dashboardUuid: string;
    let token: string;
    let serviceAccountUuid: string | undefined;

    const embed = () => ({
        headers: { [JWT_HEADER_NAME]: token },
        failOnStatusCode: false,
    });
    const client = () => new ApiClient();

    const createSpace = async (name: string, parentSpaceUuid?: string) => {
        const resp = await admin.post<Body<{ uuid: string }>>(
            `/api/v1/projects/${projectUuid}/spaces`,
            { name: testContentName(name), isPrivate: false, parentSpaceUuid },
        );
        tracker.trackSpace(resp.body.results.uuid);
        return resp.body.results.uuid;
    };

    const saveChart = async (name: string, extras?: ChartExtras) => {
        const resp = await client().post<Body<{ uuid: string }>>(
            `/api/v1/projects/${projectUuid}/saved`,
            ordersChart(uniqueName(name), writeSpaceUuid, extras),
            embed(),
        );
        if (resp.status === 200) tracker.trackChart(resp.body.results.uuid);
        return resp;
    };

    const list = (contentType: 'chart' | 'space', query: string) =>
        client().get<Body<{ data: { uuid: string }[] }>>(
            `/api/v2/content?contentTypes=${contentType}&pageSize=100&${query}`,
            embed(),
        );
    const listCharts = (query: string) => list('chart', query);

    const createChart = async (spaceUuid: string) => {
        const resp = await admin.post<Body<{ uuid: string }>>(
            `/api/v1/projects/${projectUuid}/saved`,
            ordersChart(uniqueName('embed limits chart'), spaceUuid),
        );
        tracker.trackChart(resp.body.results.uuid);
        return resp.body.results.uuid;
    };

    beforeAll(async () => {
        admin = await login();
        const configResp = await admin.get(`${EMBED_API_PREFIX}/config`, {
            failOnStatusCode: false,
        });
        if (configResp.status === 403) {
            embedEnabled = false;
            return;
        }

        writeSpaceUuid = await createSpace('embed limits write space');
        otherSpaceUuid = await createSpace('embed limits other space');
        childSpaceUuid = await createSpace(
            'embed limits child space',
            writeSpaceUuid,
        );
        writeSpaceChartUuid = await createChart(writeSpaceUuid);
        otherSpaceChartUuid = await createChart(otherSpaceUuid);
        const dashboard = await admin.post<Body<{ uuid: string }>>(
            `/api/v1/projects/${projectUuid}/dashboards`,
            {
                name: testContentName('embed limits dashboard'),
                spaceUuid: writeSpaceUuid,
                tiles: [],
                tabs: [],
            },
        );
        dashboardUuid = dashboard.body.results.uuid;
        tracker.trackDashboard(dashboardUuid);

        const serviceAccount = await admin.post<
            Body<{ uuid: string; userUuid: string }>
        >('/api/v1/service-accounts', {
            description: uniqueName('embed limits actor'),
            expiresAt: null,
            scopes: [ServiceAccountScope.SYSTEM_ADMIN],
        });
        serviceAccountUuid = serviceAccount.body.results.uuid;

        const jwt: CreateEmbedJwt = {
            content: {
                type: 'aiAgent',
                agentUuid: randomUUID(),
                projectUuid,
            },
            writeActions: {
                serviceAccountUserUuid: serviceAccount.body.results.userUuid,
                spaceUuid: writeSpaceUuid,
            },
            user: { externalId: 'embed-limits-viewer' },
            expiresIn: '1h',
        };
        const urlResp = await admin.post<Body<{ url: string }>>(
            `${EMBED_API_PREFIX}/get-embed-url`,
            jwt,
        );
        [, token] = urlResp.body.results.url.split('#');
    });

    afterAll(async () => {
        if (!admin) return;
        await tracker.cleanup(admin);
        if (serviceAccountUuid) {
            await admin.delete(
                `/api/v1/service-accounts/${serviceAccountUuid}`,
            );
        }
    });

    beforeEach((ctx) => {
        if (!embedEnabled) ctx.skip();
    });

    describe('keeps what an embed needs', () => {
        it.each<[string, ChartExtras]>([
            ['a plain chart', {}],
            [
                'a chart with a custom SQL dimension',
                { customDimensions: [sqlDimension] },
            ],
            [
                'a chart with a SQL table calculation',
                { tableCalculations: [sqlTableCalculation] },
            ],
        ])('saves %s in the write space', async (name, extras) => {
            const resp = await saveChart(`embed limits ${name}`, extras);
            expect(resp.status).toBe(200);
        });

        it('saves a new version of a chart and reads it back', async () => {
            const { metricQuery, chartConfig, tableConfig, tableName } =
                ordersChart('unused', writeSpaceUuid);
            const version = await client().post(
                `/api/v1/saved/${writeSpaceChartUuid}/version?${withProject}`,
                { tableName, metricQuery, chartConfig, tableConfig },
                embed(),
            );
            expect(version.status).toBe(200);
            const read = await client().get(
                `/api/v1/saved/${writeSpaceChartUuid}?${withProject}`,
                embed(),
            );
            expect(read.status).toBe(200);
        });

        it('creates a dashboard in the write space', async () => {
            const resp = await client().post<Body<{ uuid: string }>>(
                `/api/v1/projects/${projectUuid}/dashboards`,
                {
                    name: testContentName('embed limits new dashboard'),
                    spaceUuid: writeSpaceUuid,
                    tiles: [],
                    tabs: [],
                },
                embed(),
            );
            expect([200, 201]).toContain(resp.status);
            tracker.trackDashboard(resp.body.results.uuid);
        });

        it('runs a chart from the write space', async () => {
            const resp = await client().post(
                `/api/v2/projects/${projectUuid}/query/chart`,
                { chartUuid: writeSpaceChartUuid },
                embed(),
            );
            expect(resp.status).toBe(200);
        });

        it('lists the charts of its own spaces only', async () => {
            const resp = await listCharts(`projectUuids=${projectUuid}`);
            expect(resp.status).toBe(200);
            const uuids = resp.body.results.data.map(({ uuid }) => uuid);
            expect(uuids).toContain(writeSpaceChartUuid);
            expect(uuids).not.toContain(otherSpaceChartUuid);
        });
    });

    describe('refuses what an embed does not need', () => {
        it('lists its own project whatever project is requested', async () => {
            const resp = await listCharts(
                `${withProject}&projectUuids=${randomUUID()}`,
            );
            expect(resp.status).toBe(200);
            expect(resp.body.results.data.map(({ uuid }) => uuid)).toContain(
                writeSpaceChartUuid,
            );
        });

        it('leaves out a child space the token does not name', async () => {
            const query = `projectUuids=${projectUuid}&spaceUuids=${writeSpaceUuid}`;
            const asAdmin = await admin.get<Body<{ data: { uuid: string }[] }>>(
                `/api/v2/content?contentTypes=space&pageSize=100&${query}`,
            );
            expect(asAdmin.body.results.data.map(({ uuid }) => uuid)).toContain(
                childSpaceUuid,
            );
            const resp = await list('space', query);
            expect(resp.status).toBe(200);
            expect(
                resp.body.results.data.map(({ uuid }) => uuid),
            ).not.toContain(childSpaceUuid);
        });

        it('does not create a space', async () => {
            const resp = await client().post<Body<{ uuid: string }>>(
                `/api/v1/projects/${projectUuid}/spaces`,
                { name: testContentName('embed limits refused space') },
                embed(),
            );
            if (resp.status === 200) tracker.trackSpace(resp.body.results.uuid);
            expect(resp.status).toBe(403);
        });

        it.each<[string, () => Promise<{ status: number }>]>([
            [
                'listing a space the token does not name',
                () =>
                    listCharts(
                        `projectUuids=${projectUuid}&spaceUuids=${otherSpaceUuid}`,
                    ),
            ],
            [
                'listing content shared with the actor',
                () =>
                    listCharts(`projectUuids=${projectUuid}&sharedWithMe=true`),
            ],
            [
                'creating a scheduled delivery',
                () =>
                    client().post(
                        `/api/v1/dashboards/${dashboardUuid}/schedulers?${withProject}`,
                        {
                            name: uniqueName('embed limits delivery'),
                            cron: '0 9 * * 1',
                            format: 'image',
                            options: {},
                            targets: [{ recipient: 'nobody@example.com' }],
                        },
                        embed(),
                    ),
            ],
            [
                'deleting a chart in the write space',
                () =>
                    client().delete(
                        `/api/v1/saved/${writeSpaceChartUuid}?${withProject}`,
                        embed(),
                    ),
            ],
            [
                'listing organization members',
                () => client().get(`/api/v1/org/users?${withProject}`, embed()),
            ],
            [
                'listing service accounts',
                () =>
                    client().get(
                        `/api/v1/service-accounts?${withProject}`,
                        embed(),
                    ),
            ],
            [
                'running SQL',
                () =>
                    client().post(
                        `/api/v2/projects/${projectUuid}/query/sql`,
                        { sql: 'select 1', limit: 1 },
                        embed(),
                    ),
            ],
        ])('refuses %s', async (_name, request) => {
            const { status } = await request();
            expect(status).toBe(403);
        });
    });
});
