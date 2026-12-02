import { login } from '../helpers/auth';

describe('Frontend assets', () => {
    it('answers a signed-in asset request without refreshing the session', async () => {
        const admin = await login();

        const user = await admin.get('/api/v1/user');
        expect(user.headers.getSetCookie()).not.toEqual([]);

        const asset = await admin.get('/assets/does-not-exist.js', {
            failOnStatusCode: false,
        });
        expect(asset.status).toBe(404);
        expect(asset.headers.getSetCookie()).toEqual([]);
    });
});
