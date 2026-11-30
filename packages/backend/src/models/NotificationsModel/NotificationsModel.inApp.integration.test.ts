import {
    SEED_ORG_1,
    SEED_ORG_1_ADMIN,
    SEED_ORG_1_EDITOR,
    SEED_ORG_2,
} from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { NotificationsModel } from './NotificationsModel';

describe('NotificationsModel in-app notifications', () => {
    let database: Knex;
    let transaction: Knex.Transaction;

    beforeAll(() => {
        if (!process.env.PGDATABASE && !process.env.PGCONNECTIONURI) {
            throw new Error('Set a seeded PostgreSQL database for this test');
        }
        database = knex({
            client: 'pg',
            connection: process.env.PGCONNECTIONURI ?? {
                host: process.env.PGHOST,
                port: Number(process.env.PGPORT ?? 5432),
                user: process.env.PGUSER,
                password: process.env.PGPASSWORD,
                database: process.env.PGDATABASE,
            },
            pool: { min: 0, max: 1 },
        });
    });

    beforeEach(async () => {
        transaction = await database.transaction();
    });

    afterEach(async () => {
        await transaction?.rollback();
    });

    afterAll(async () => {
        await database?.destroy();
    });

    it('keeps one personal notification per event across retries and preserves its read state', async () => {
        const eventUuid = randomUUID();
        const notifications = new NotificationsModel({
            database: transaction,
        });
        const recipient = SEED_ORG_1_ADMIN.user_uuid;
        const org = SEED_ORG_1.organization_uuid;
        const notice = {
            userUuid: recipient,
            organizationUuid: org,
            eventKey: `analysis-ready:${eventUuid}`,
            title: `Completed analysis ${eventUuid}`,
            message: 'Analysis results are available. '.repeat(15),
            path: `/projects/test/analysis?filter=${'x'.repeat(300)}`,
        };
        const read = async (userUuid: string, organizationUuid: string) =>
            (
                await notifications.getInAppNotifications({
                    userUuid,
                    organizationUuid,
                })
            ).filter((item) => item.metadata.title === notice.title);
        await notifications.createInAppNotification(notice);
        const [item] = await read(recipient, org);
        expect(item).toMatchObject({
            metadata: { title: notice.title },
            message: notice.message,
            viewed: false,
            url: notice.path,
        });
        expect(await read(recipient, SEED_ORG_2.organization_uuid)).toEqual([]);
        expect(await read(SEED_ORG_1_EDITOR.user_uuid, org)).toEqual([]);
        expect(
            await notifications.updateNotification(
                SEED_ORG_1_EDITOR.user_uuid,
                item.notificationId,
                { viewed: true },
            ),
        ).toBe(0);
        await notifications.updateNotification(recipient, item.notificationId, {
            viewed: true,
        });
        await notifications.createInAppNotification(notice);
        expect(await read(recipient, org)).toEqual([{ ...item, viewed: true }]);
        await notifications.createInAppNotification({
            ...notice,
            eventKey: `analysis-ready:${randomUUID()}`,
        });
        expect(await read(recipient, org)).toHaveLength(2);

        await notifications.createInAppNotification({
            ...notice,
            userUuid: SEED_ORG_1_EDITOR.user_uuid,
            path: null,
            severity: 'warning',
        });
        const [otherItem] = await read(SEED_ORG_1_EDITOR.user_uuid, org);
        expect(otherItem.notificationId).not.toBe(item.notificationId);
        expect(otherItem.metadata.severity).toBe('warning');
        expect(item.metadata.severity).toBeUndefined();
        expect(otherItem.viewed).toBe(false);
        expect(otherItem.url).toBeUndefined();
    });
});
