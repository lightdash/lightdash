import { LightdashVersionHeader } from '@lightdash/common';
import { login } from '../helpers/auth';

const sessionCookies = (headers: Headers) =>
    headers.getSetCookie().filter((cookie) => cookie.startsWith('connect.sid'));

// Needs a backend that serves the frontend build: the Vite dev server does not proxy /assets
describe('Frontend assets', () => {
    it('answers a signed-in asset request without refreshing the session', async () => {
        const admin = await login();

        const user = await admin.get('/api/v1/user');
        expect(sessionCookies(user.headers)).toHaveLength(1);

        const asset = await admin.get<string>('/assets/does-not-exist.js', {
            failOnStatusCode: false,
        });
        expect(asset.status).toBe(404);
        expect(asset.body).toBe('Not found');
        expect(asset.headers.has(LightdashVersionHeader)).toBe(true);
        expect(sessionCookies(asset.headers)).toEqual([]);
    });
});
