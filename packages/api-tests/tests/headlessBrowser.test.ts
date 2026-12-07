import { ApiClient } from '../helpers/api-client';

const apiUrl = '/api/v1';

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

    it('Should return forbidden error with invalid token', async () => {
        const client = new ApiClient();
        const resp = await client.post(
            `${apiUrl}/headless-browser/login`,
            { token: 'invalid-token' },
            { failOnStatusCode: false },
        );
        // 503 while the HEADLESS_BROWSER_DISABLED kill switch is on
        expect([403, 503]).toContain(resp.status);
        expect(resp.body).toHaveProperty('status', 'error');
    });
});
