import { Ability } from '@casl/ability';
import {
    ForbiddenError,
    NotificationCategory,
    NotificationChannelId,
    SEED_ORG_1,
    SEED_ORG_2,
    type PossibleAbilities,
    type SessionAccount,
} from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { fromSession } from '../../auth/account/account';
import { defaultSessionUser } from '../../auth/account/account.mock';
import { NotificationPreferencesModel } from '../../models/NotificationPreferencesModel';
import { NotificationsModel } from '../../models/NotificationsModel/NotificationsModel';
import { NotificationsService } from './NotificationsService';

const ORGANIZATION = SEED_ORG_1.organization_uuid;

const accountIn = (
    organizationUuid: string,
    { canManage }: { canManage: boolean },
): SessionAccount =>
    fromSession(
        {
            ...defaultSessionUser,
            organizationUuid,
            ability: new Ability<PossibleAbilities>(
                canManage
                    ? [{ subject: 'Organization', action: 'manage' }]
                    : [],
            ),
        },
        'session-cookie',
    );

const admin = accountIn(ORGANIZATION, { canManage: true });

const commentEmails = (enabled: boolean) => ({
    category: NotificationCategory.COMMENTS,
    channel: NotificationChannelId.EMAIL,
    enabled,
});

let database: Knex;
let transaction: Knex.Transaction;
let service: NotificationsService;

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
    service = new NotificationsService({
        notificationsModel: new NotificationsModel({ database: transaction }),
        notificationPreferencesModel: new NotificationPreferencesModel({
            database: transaction,
        }),
    });
});

afterEach(async () => {
    await transaction?.rollback();
});

afterAll(async () => {
    await database?.destroy();
});

describe('organization notification preferences', () => {
    it('are off until an admin turns them on, for that organization only', async () => {
        expect(await service.getOrganizationPreferences(admin)).toEqual([
            commentEmails(false),
        ]);

        await service.updateOrganizationPreference(admin, commentEmails(true));

        expect(await service.getOrganizationPreferences(admin)).toEqual([
            commentEmails(true),
        ]);
        expect(
            await service.getOrganizationPreferences(
                accountIn(SEED_ORG_2.organization_uuid, { canManage: true }),
            ),
        ).toEqual([commentEmails(false)]);
    });

    it('can be turned off again', async () => {
        await service.updateOrganizationPreference(admin, commentEmails(true));

        expect(
            await service.updateOrganizationPreference(
                admin,
                commentEmails(false),
            ),
        ).toEqual([commentEmails(false)]);
    });

    it('can only be read and changed by someone who manages the organization', async () => {
        const member = accountIn(ORGANIZATION, { canManage: false });

        await expect(
            service.getOrganizationPreferences(member),
        ).rejects.toThrow(ForbiddenError);
        await expect(
            service.updateOrganizationPreference(member, commentEmails(true)),
        ).rejects.toThrow(ForbiddenError);
        expect(await service.getOrganizationPreferences(admin)).toEqual([
            commentEmails(false),
        ]);
    });
});
