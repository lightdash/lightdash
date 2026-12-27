import {
    OrganizationMemberRole,
    PasswordLoginBlockedError,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { createHash, randomUUID } from 'node:crypto';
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
        .returning(['email_id', 'email']);
    const resetCode = randomUUID();
    await database(PasswordResetTableName).insert({
        email_id: email.email_id,
        code_hash: createHash('sha256').update(resetCode).digest('hex'),
        expires_at: new Date(Date.now() + DAY_MS),
    });
    return {
        userId: user.user_id,
        userUuid: user.user_uuid,
        email: email.email as string,
        resetCode,
    };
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
            { resetCode: user.resetCode },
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
            { resetCode: user.resetCode },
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
            userModel.setPasswordAndEndSessions(user.userUuid, 'short', {
                resetCode: user.resetCode,
            }),
        ).rejects.toThrow();

        expect(await sessionSids()).toContain(sid);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            0,
        );
    });
});

describe('lock from failed password sign-ins', () => {
    const addResetLink = async (userId: number) => {
        const email = await database(EmailTableName)
            .where('user_id', userId)
            .first('email_id');
        const resetCode = randomUUID();
        await database(PasswordResetTableName).insert({
            email_id: email!.email_id,
            code_hash: createHash('sha256').update(resetCode).digest('hex'),
            expires_at: new Date(Date.now() + DAY_MS),
        });
        return resetCode;
    };

    const createLockedUser = async () => {
        const user = await createUserWithResetLink();
        await userModel.setPasswordAndEndSessions(
            user.userUuid,
            'first-password1!',
            { resetCode: user.resetCode },
        );
        const wrongSignIns = Array.from({ length: 5 }).reduce<Promise<void>>(
            (previous) =>
                previous.then(async () => {
                    await userModel
                        .getUserByPrimaryEmailAndPassword(
                            user.email,
                            'wrong-password1!',
                        )
                        .catch(() => undefined);
                }),
            Promise.resolve(),
        );
        await wrongSignIns;
        return user;
    };

    const lockState = (userId: number) =>
        database(PasswordLoginTableName)
            .where('user_id', userId)
            .first('failed_attempt_count', 'blocked_until');

    it('locks the account after five wrong passwords, even for the right one', async () => {
        const user = await createLockedUser();

        await expect(
            userModel.getUserByPrimaryEmailAndPassword(
                user.email,
                'first-password1!',
            ),
        ).rejects.toThrow(PasswordLoginBlockedError);
    });

    it('lets the owner sign in straight after a password reset', async () => {
        const user = await createLockedUser();

        await userModel.setPasswordAndEndSessions(
            user.userUuid,
            'second-password1!',
            { resetCode: await addResetLink(user.userId) },
        );

        expect(await lockState(user.userId)).toEqual({
            failed_attempt_count: 0,
            blocked_until: null,
        });
        const signedIn = await userModel.getUserByPrimaryEmailAndPassword(
            user.email,
            'second-password1!',
        );
        expect(signedIn.userUuid).toBe(user.userUuid);
    });

    it('clears the lock when a signed-in owner changes the password', async () => {
        const user = await createLockedUser();

        await userModel.setPasswordAndEndSessions(
            user.userUuid,
            'second-password1!',
            { currentPassword: 'first-password1!' },
        );

        expect(await lockState(user.userId)).toEqual({
            failed_attempt_count: 0,
            blocked_until: null,
        });
    });

    it('keeps the lock when the reset is refused', async () => {
        const user = await createLockedUser();
        const before = await lockState(user.userId);
        expect(before?.failed_attempt_count).toBe(5);
        expect(before?.blocked_until?.getTime()).toBeGreaterThan(Date.now());

        await expect(
            userModel.setPasswordAndEndSessions(
                user.userUuid,
                'second-password1!',
                { resetCode: randomUUID() },
            ),
        ).rejects.toThrow('Password reset link expired');

        expect(await lockState(user.userId)).toEqual(before);
    });
});

describe('proof checked with the write', () => {
    const passwordHash = async (userId: number) =>
        (
            await database(PasswordLoginTableName)
                .where('user_id', userId)
                .first('password_hash')
        )?.password_hash;

    it('refuses a reset code that an earlier reset used up', async () => {
        const user = await createUserWithResetLink();
        const proof = { resetCode: user.resetCode };
        await userModel.setPasswordAndEndSessions(
            user.userUuid,
            'first-password1!',
            proof,
        );
        const hash = await passwordHash(user.userId);

        await expect(
            userModel.setPasswordAndEndSessions(
                user.userUuid,
                'second-password1!',
                proof,
            ),
        ).rejects.toThrow('Password reset link expired');

        expect(await passwordHash(user.userId)).toBe(hash);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            1,
        );
    });

    it('lets only one of two overlapping resets with the same code through', async () => {
        const user = await createUserWithResetLink();
        const proof = { resetCode: user.resetCode };

        const results = await Promise.allSettled([
            userModel.setPasswordAndEndSessions(
                user.userUuid,
                'first-password1!',
                proof,
            ),
            userModel.setPasswordAndEndSessions(
                user.userUuid,
                'second-password1!',
                proof,
            ),
        ]);

        expect(results.map((result) => result.status).sort()).toEqual([
            'fulfilled',
            'rejected',
        ]);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            1,
        );
    });

    it('refuses the reset code of another user and an expired one', async () => {
        const user = await createUserWithResetLink();
        const other = await createUserWithResetLink();
        await expect(
            userModel.setPasswordAndEndSessions(
                user.userUuid,
                'new-password1!',
                { resetCode: other.resetCode },
            ),
        ).rejects.toThrow('Password reset link expired');

        await database.raw(
            `update ${PasswordResetTableName}
             set created_at = now() - interval '2 days', expires_at = now() - interval '1 second'
             where code_hash = ?`,
            [createHash('sha256').update(user.resetCode).digest('hex')],
        );
        await expect(
            userModel.setPasswordAndEndSessions(
                user.userUuid,
                'new-password1!',
                { resetCode: user.resetCode },
            ),
        ).rejects.toThrow('Password reset link expired');
        expect(await passwordHash(user.userId)).toBeUndefined();
    });

    it('checks the current password against the one stored at write time', async () => {
        const user = await createUserWithResetLink();
        // A user without a password sets their first one
        await userModel.setPasswordAndEndSessions(
            user.userUuid,
            'first-password1!',
            { currentPassword: '' },
        );
        const hash = await passwordHash(user.userId);

        await expect(
            userModel.setPasswordAndEndSessions(
                user.userUuid,
                'second-password1!',
                { currentPassword: 'wrong-password1!' },
            ),
        ).rejects.toThrow('Password not recognized.');
        expect(await passwordHash(user.userId)).toBe(hash);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            1,
        );

        await userModel.setPasswordAndEndSessions(
            user.userUuid,
            'second-password1!',
            { currentPassword: 'first-password1!' },
        );
        expect(await passwordHash(user.userId)).not.toBe(hash);
    });

    it('returns the current primary email and whether there was a password', async () => {
        const user = await createUserWithResetLink();
        await expect(
            userModel.setPasswordAndEndSessions(
                user.userUuid,
                'first-password1!',
                { currentPassword: '' },
            ),
        ).resolves.toEqual({ hadPassword: false, primaryEmail: user.email });

        const newEmail = `${randomUUID()}@example.com`;
        await userModel.updateUser(user.userUuid, user.email, {
            email: newEmail,
        });

        await expect(
            userModel.setPasswordAndEndSessions(
                user.userUuid,
                'second-password1!',
                { currentPassword: 'first-password1!' },
            ),
        ).resolves.toEqual({ hadPassword: true, primaryEmail: newEmail });
    });

    it('gives a password sign-in the session version its password was checked at', async () => {
        const user = await createUserWithResetLink();
        await userModel.setPasswordAndEndSessions(
            user.userUuid,
            'first-password1!',
            { resetCode: user.resetCode },
        );

        const signedIn = await userModel.getUserByPrimaryEmailAndPassword(
            user.email,
            'first-password1!',
        );
        expect(signedIn.sessionVersion).toBe(1);

        // A change that commits after the check makes that version stale
        await userModel.setPasswordAndEndSessions(
            user.userUuid,
            'second-password1!',
            { currentPassword: 'first-password1!' },
        );
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            2,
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

describe('UserModel.updateUser', () => {
    it('ends the sessions of that user with the email change when asked to', async () => {
        const user = await createUserWithResetLink();
        const other = await createUserWithResetLink();
        const sid = await insertSession(user.userUuid, 0);
        const otherSid = await insertSession(other.userUuid, 0);

        const updated = await userModel.updateUser(
            user.userUuid,
            user.email,
            { email: `${randomUUID()}@example.com` },
            false,
            { endSessionsOnEmailChange: true, callerSessionId: sid },
        );

        // The version this change moved to, for keeping the caller signed in
        expect(updated.endedCallerSessionAtVersion).toBe(1);
        const sids = await sessionSids();
        expect(sids).not.toContain(sid);
        expect(sids).toContain(otherSid);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            1,
        );
    });

    it('does not report the session of a caller that signed out before the change', async () => {
        const user = await createUserWithResetLink();
        const otherSid = await insertSession(user.userUuid, 0);
        // An ordinary sign-out deletes the row and leaves the version alone
        const signedOutSid = randomUUID();

        const updated = await userModel.updateUser(
            user.userUuid,
            user.email,
            { email: `${randomUUID()}@example.com` },
            false,
            { endSessionsOnEmailChange: true, callerSessionId: signedOutSid },
        );

        expect(updated).not.toHaveProperty('endedCallerSessionAtVersion');
        expect(await sessionSids()).not.toContain(otherSid);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            1,
        );
    });

    it('does not report a session that belongs to another user', async () => {
        const user = await createUserWithResetLink();
        const other = await createUserWithResetLink();
        const otherSid = await insertSession(other.userUuid, 0);

        const updated = await userModel.updateUser(
            user.userUuid,
            user.email,
            { email: `${randomUUID()}@example.com` },
            false,
            { endSessionsOnEmailChange: true, callerSessionId: otherSid },
        );

        expect(updated).not.toHaveProperty('endedCallerSessionAtVersion');
        expect(await sessionSids()).toContain(otherSid);
    });

    it('keeps the sessions when the email stays the same', async () => {
        const user = await createUserWithResetLink();
        const sid = await insertSession(user.userUuid, 0);

        const updated = await userModel.updateUser(
            user.userUuid,
            user.email,
            { firstName: 'Renamed', email: user.email },
            false,
            { endSessionsOnEmailChange: true, callerSessionId: sid },
        );

        expect(updated).not.toHaveProperty('endedCallerSessionAtVersion');
        expect(await sessionSids()).toContain(sid);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            0,
        );
    });

    it('keeps the sessions and the old email when the new one is taken', async () => {
        const user = await createUserWithResetLink();
        const other = await createUserWithResetLink();
        const sid = await insertSession(user.userUuid, 0);

        await expect(
            userModel.updateUser(
                user.userUuid,
                user.email,
                { email: other.email },
                false,
                { endSessionsOnEmailChange: true },
            ),
        ).rejects.toThrow();

        expect(await sessionSids()).toContain(sid);
        await expect(userModel.getSessionVersion(user.userUuid)).resolves.toBe(
            0,
        );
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
