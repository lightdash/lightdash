import knex from 'knex';
import { getTracker, MockClient, Tracker } from 'knex-mock-client';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import { PasswordResetLinkModel } from './PasswordResetLinkModel';

describe('PasswordResetLinkModel', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new PasswordResetLinkModel({
        database,
        lightdashConfig: lightdashConfigMock,
    });
    const limit = { maxLinks: 3, windowSeconds: 60 * 60 };
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    let tracker: Tracker;

    const mockEmailWithRecentLinks = (count: number) => {
        tracker.on
            .select('from "emails"')
            .response([{ email_id: 7, email: 'user@example.com' }]);
        tracker.on
            .select('from "password_reset_links"')
            .response([{ count: String(count) }]);
        tracker.on
            .insert('password_reset_links')
            .response([{ email_id: 7, expires_at: expiresAt }]);
    };

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    it('creates a link while the email is under the limit', async () => {
        mockEmailWithRecentLinks(2);

        const link = await model.createWithinLimit(
            'code',
            expiresAt,
            'user@example.com',
            limit,
        );

        expect(link).toMatchObject({
            code: 'code',
            email: 'user@example.com',
            expiresAt,
        });
        expect(tracker.history.insert).toHaveLength(1);
    });

    it('creates nothing once the email has reached the limit', async () => {
        mockEmailWithRecentLinks(3);

        const link = await model.createWithinLimit(
            'code',
            expiresAt,
            'user@example.com',
            limit,
        );

        expect(link).toBeUndefined();
        expect(tracker.history.insert).toHaveLength(0);
    });

    it("counts only that email's links inside the window, under a row lock", async () => {
        mockEmailWithRecentLinks(0);

        await model.createWithinLimit(
            'code',
            expiresAt,
            'user@example.com',
            limit,
        );

        const [lockEmail, countLinks] = tracker.history.select;
        expect(lockEmail.sql).toContain('for update');
        expect(lockEmail.bindings).toContain('user@example.com');
        expect(countLinks.sql).toContain('"email_id" = $1');
        expect(countLinks.sql).toContain(
            "created_at >= NOW() - ($2 * INTERVAL '1 second')",
        );
        expect(countLinks.bindings).toEqual([7, 60 * 60]);
    });
});
