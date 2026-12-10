import { OrganizationMemberRole } from '@lightdash/common';
import { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { KnexSessionStore } from '../../../auth/KnexSessionStore';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { FeatureFlagModel } from '../../../models/FeatureFlagModel/FeatureFlagModel';
import { UserModel } from '../../../models/UserModel';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../testing/migratedDatabase';
import { EmailTableName } from '../../entities/emails';
import { PasswordLoginTableName } from '../../entities/passwordLogins';
import { PasswordResetTableName } from '../../entities/passwordResetLinks';
import { SessionTableName } from '../../entities/sessions';
import { UserTableName } from '../../entities/users';

const DAY_MS = 86400000;

let migrated: MigratedDatabase;
let database: Knex;
let userModel: UserModel;

beforeAll(async () => {
    migrated = await createMigratedDatabase();
    database = migrated.database;
    userModel = new UserModel({
        database,
        lightdashConfig: lightdashConfigMock,
        featureFlagModel: new FeatureFlagModel({
            database,
            lightdashConfig: lightdashConfigMock,
        }),
    });
});
afterAll(async () => {
    await migrated?.destroy();
});

const createUserWithResetLink = async () => {
    const [user] = await database(UserTableName)
        .insert({
            first_name: 'Reset',
            last_name: 'Check',
            is_marketing_opted_in: false,
            is_tracking_anonymized: false,
            is_setup_complete: true,
            is_active: true,
        })
        .returning(['user_id', 'user_uuid']);
    const [email] = await database(EmailTableName)
        .insert({
            user_id: user.user_id,
            email: `${randomUUID()}@example.com`,
            is_primary: true,
        })
        .returning('email_id');
    await database(PasswordResetTableName).insert({
        email_id: email.email_id,
        code_hash: randomUUID(),
        expires_at: new Date(Date.now() + DAY_MS),
    });
    return { userId: user.user_id, userUuid: user.user_uuid };
};

// Mirrors what express-session and passport.serializeUser write
const sessionData = (userUuid: string, sessionVersion: number) => ({
    cookie: {
        path: '/',
        httpOnly: true,
        originalMaxAge: DAY_MS,
        expires: new Date(Date.now() + DAY_MS),
    },
    passport: {
        user: { id: userUuid, organization: randomUUID(), sessionVersion },
    },
});

const insertSession = async (userUuid: string, sessionVersion: number) => {
    const sid = randomUUID();
    await database(SessionTableName).insert({
        sid,
        sess: sessionData(userUuid, sessionVersion),
        expired: new Date(Date.now() + DAY_MS),
    });
    return sid;
};

const sessionSids = async () =>
    (await database(SessionTableName).select('sid')).map((row) => row.sid);

describe('UserModel.setPasswordAndEndSessions', () => {
    it('sets the password, ends the sessions and uses up the reset links of that user only', async () => {
        const user = await createUserWithResetLink();
        const other = await createUserWithResetLink();
        const sid = await insertSession(user.userUuid, 0);
        const otherSid = await insertSession(other.userUuid, 0);

        await userModel.setPasswordAndEndSessions(
            user.userUuid,
            'new-password1!',
        );

        const sids = await sessionSids();
        expect(sids).not.toContain(sid);
        expect(sids).toContain(otherSid);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            1,
        );
        await expect(userModel.getSessionVersion(other.userUuid)).resolves.toBe(
            0,
        );
        await expect(
            database(PasswordLoginTableName).where('user_id', user.userId),
        ).resolves.toHaveLength(1);
        const links = await database(PasswordResetTableName)
            .innerJoin(
                EmailTableName,
                `${EmailTableName}.email_id`,
                `${PasswordResetTableName}.email_id`,
            )
            .select(`${EmailTableName}.user_id`);
        expect(links.map((link) => link.user_id)).not.toContain(user.userId);
        expect(links.map((link) => link.user_id)).toContain(other.userId);
    });

    it('keeps a session ended when a late save writes its row back', async () => {
        const user = await createUserWithResetLink();
        const staleVersion = await userModel.getSessionVersion(user.userUuid);
        const sid = await insertSession(user.userUuid, staleVersion ?? 0);
        const store = new KnexSessionStore(database, { cleanupInterval: 0 });
        await store.ready;

        await userModel.setPasswordAndEndSessions(
            user.userUuid,
            'new-password1!',
        );
        // A request that loaded the session before the reset saves it after
        const stale = sessionData(user.userUuid, staleVersion ?? 0);
        await new Promise<void>((resolve, reject) => {
            store.set(sid, stale as never, (error) =>
                error ? reject(error) : resolve(),
            );
        });

        // The row is back, but it carries the version from before the reset
        expect(await sessionSids()).toContain(sid);
        const row = await database(SessionTableName).where('sid', sid).first();
        const stored = row?.sess as ReturnType<typeof sessionData>;
        const current = await userModel.getSessionVersion(user.userUuid);
        expect(stored.passport.user.sessionVersion).toBe(staleVersion);
        expect(current).not.toBe(staleVersion);
    });

    it('changes nothing when the password is refused', async () => {
        const user = await createUserWithResetLink();
        const sid = await insertSession(user.userUuid, 0);

        await expect(
            userModel.setPasswordAndEndSessions(user.userUuid, 'short'),
        ).rejects.toThrow();

        expect(await sessionSids()).toContain(sid);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            0,
        );
    });
});

describe('UserModel.endSessions', () => {
    it('ends the sessions of that user only and keeps the password and reset links', async () => {
        const user = await createUserWithResetLink();
        const other = await createUserWithResetLink();
        const sid = await insertSession(user.userUuid, 0);
        const otherSid = await insertSession(other.userUuid, 0);

        await userModel.endSessions(user.userUuid);

        const sids = await sessionSids();
        expect(sids).not.toContain(sid);
        expect(sids).toContain(otherSid);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            1,
        );
        await expect(userModel.getSessionVersion(other.userUuid)).resolves.toBe(
            0,
        );
        await expect(
            database(PasswordResetTableName)
                .innerJoin(
                    EmailTableName,
                    `${EmailTableName}.email_id`,
                    `${PasswordResetTableName}.email_id`,
                )
                .where(`${EmailTableName}.user_id`, user.userId),
        ).resolves.toHaveLength(1);
    });
});

describe('UserModel.endSessionsOfOrganization', () => {
    const createOrganizationWithMember = async () => {
        const [organization] = await database('organizations')
            .insert({ organization_name: 'Sign out all' })
            .returning(['organization_id', 'organization_uuid']);
        const user = await createUserWithResetLink();
        await database('organization_memberships').insert({
            user_id: user.userId,
            organization_id: organization.organization_id,
            role: OrganizationMemberRole.MEMBER,
        });
        return { ...user, organizationUuid: organization.organization_uuid };
    };

    it('ends the sessions of the members of that organization only', async () => {
        const member = await createOrganizationWithMember();
        const outsider = await createOrganizationWithMember();
        const sid = await insertSession(member.userUuid, 0);
        const outsiderSid = await insertSession(outsider.userUuid, 0);

        await expect(
            userModel.endSessionsOfOrganization(member.organizationUuid),
        ).resolves.toBe(1);

        const sids = await sessionSids();
        expect(sids).not.toContain(sid);
        expect(sids).toContain(outsiderSid);
        await expect(
            userModel.getSessionVersion(member.userUuid),
        ).resolves.toBe(1);
        await expect(
            userModel.getSessionVersion(outsider.userUuid),
        ).resolves.toBe(0);
    });
});
