import {
    SchedulerFormat,
    SEED_DATA_APP_VIZ,
    SEED_PROJECT,
    type HealthState,
} from '@lightdash/common';
import { ApiClient, SITE_URL, type Body } from '../helpers/api-client';
import { login } from '../helpers/auth';
import { waitForJobCompletion } from '../helpers/polling';
import { testContentName } from '../helpers/test-isolation';

const apiUrl = '/api/v1';

const NO_BROWSER = 'No headless browser on this instance';

const hasHeadlessBrowser = async (client: ApiClient) =>
    (await client.get<Body<HealthState>>(`${apiUrl}/health`)).body.results
        .hasHeadlessBrowser;

// Sends a delivery now and waits for the worker to render and send it
// A busy worker can hold a delivery in the queue for minutes
const DELIVERY_TIMEOUT_MS = 300_000;

const deliverNow = async (
    client: ApiClient,
    content: Record<string, unknown>,
) => {
    const sent = await client.post<Body<{ jobId: string }>>(
        `${apiUrl}/schedulers/send`,
        {
            name: testContentName('render session delivery'),
            cron: '59 23 * * *',
            timezone: 'UTC',
            format: SchedulerFormat.IMAGE,
            options: {},
            targets: [{ recipient: 'render-session@example.com' }],
            dashboardUuid: null,
            savedChartUuid: null,
            savedSqlUuid: null,
            appUuid: null,
            appName: null,
            enabled: true,
            includeLinks: true,
            ...content,
        },
    );
    // Throws if the job reports an error
    await waitForJobCompletion(
        client,
        sent.body.results.jobId,
        DELIVERY_TIMEOUT_MS,
    );
};

describe('Lightdash headless browser', () => {
    // These endpoints may not be available in all environments
    it.skipIf(!process.env.HEADLESS_BROWSER_ENABLED)(
        'Should test simple callback endpoint',
        async () => {
            const client = new ApiClient();
            const resp = await client.get(
                `${apiUrl}/headless-browser/callback/callback-arg`,
            );
            expect(resp.status).toBe(200);
            expect(resp.body).toHaveProperty('flag', 'callback-arg');
        },
    );

    it.skipIf(!process.env.HEADLESS_BROWSER_ENABLED)(
        'Should make a single request to headless browser',
        async () => {
            const client = new ApiClient();
            const resp = await client.get<{
                request: { flag: string };
                response: { flag: string };
            }>(`${apiUrl}/headless-browser/test/single-test`);
            expect(resp.status).toBe(200);
            expect(resp.body.request).toHaveProperty('flag', 'single-test');
            expect(resp.body.response).toHaveProperty('flag', 'single-test');
        },
    );

    // A render that cannot authenticate its own requests never reaches the tiles
    it('Should render a dashboard export as the signed-in user', async ({
        skip,
    }) => {
        const client = await login();
        skip(!(await hasHeadlessBrowser(client)), NO_BROWSER);

        const dashboards = await client.get<Body<Array<{ uuid: string }>>>(
            `${apiUrl}/projects/${SEED_PROJECT.project_uuid}/dashboards`,
        );
        const [dashboard] = dashboards.body.results;
        expect(dashboard).toBeDefined();

        const exported = await client.post<Body<string>>(
            `${apiUrl}/dashboards/${dashboard.uuid}/export`,
            { queryFilters: '', gridWidth: 1400 },
        );
        expect(exported.status).toBe(200);

        const imagePath = new URL(exported.body.results).pathname;
        const image = await fetch(`${SITE_URL}${imagePath}`);
        expect(image.status).toBe(200);
        expect(image.headers.get('content-type')).toContain('image/png');
    });

    it('Should render a chart export as the signed-in user', async ({
        skip,
    }) => {
        const client = await login();
        skip(!(await hasHeadlessBrowser(client)), NO_BROWSER);

        const charts = await client.get<Body<Array<{ uuid: string }>>>(
            `${apiUrl}/projects/${SEED_PROJECT.project_uuid}/charts`,
        );
        const [chart] = charts.body.results;
        expect(chart).toBeDefined();

        const exported = await client.post<Body<string>>(
            `${apiUrl}/saved/${chart.uuid}/export`,
            {},
        );
        expect(exported.status).toBe(200);
        expect(exported.body.results).toContain('/api/v1/slack/preview/');
    });

    it(
        'Should deliver a scheduled dashboard image and PDF rendered as its owner',
        async ({ skip }) => {
            const client = await login();
            skip(!(await hasHeadlessBrowser(client)), NO_BROWSER);

            const dashboards = await client.get<Body<Array<{ uuid: string }>>>(
                `${apiUrl}/projects/${SEED_PROJECT.project_uuid}/dashboards`,
            );
            await deliverNow(client, {
                options: { withPdf: true },
                dashboardUuid: dashboards.body.results[0].uuid,
            });
        },
        DELIVERY_TIMEOUT_MS + 30_000,
    );

    it(
        'Should deliver a scheduled data app image rendered as its owner',
        async ({ skip }) => {
            const client = await login();
            skip(!(await hasHeadlessBrowser(client)), NO_BROWSER);
            const app = await client.get(
                `${apiUrl}/ee/projects/${SEED_PROJECT.project_uuid}/apps/${SEED_DATA_APP_VIZ.appUuid}?limit=1`,
                { failOnStatusCode: false },
            );
            skip(app.status !== 200, 'Data apps are not available here');

            await deliverNow(client, {
                appUuid: SEED_DATA_APP_VIZ.appUuid,
                appName: SEED_DATA_APP_VIZ.name,
            });
        },
        DELIVERY_TIMEOUT_MS + 30_000,
    );

    it('Should return forbidden error with invalid token', async () => {
        const client = new ApiClient();
        const resp = await client.post(
            `${apiUrl}/headless-browser/login`,
            { token: 'invalid-token' },
            { failOnStatusCode: false },
        );
        expect(resp.status).toBe(403);
        expect(resp.body).toHaveProperty('status', 'error');
    });
});
