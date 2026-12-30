import { OrganizationMemberRole } from '@lightdash/common';
import { randomUUID } from 'crypto';
import { Knex } from 'knex';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import { PendingSignupsTableName } from '../database/entities/pendingSignups';
import { SessionTableName } from '../database/entities/sessions';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { EmailModel } from './EmailModel';
import { FeatureFlagModel } from './FeatureFlagModel/FeatureFlagModel';
import { PendingSignupModel } from './PendingSignupModel';
import { UserModel } from './UserModel';

const limits = { maxSignups: 3, windowSeconds: 3600 };
const attempts = { maxAttempts: 3, expirySeconds: 900 };

describe('Self-serve sign-up (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let database: Knex;
    let pendingSignups: PendingSignupModel;
    let users: UserModel;

    const uniqueEmail = () => `signup-${randomUUID()}@example.com`;

    const age = (pendingSignupUuid: string, seconds: number) =>
        database.raw(
            `UPDATE ?? SET created_at = NOW() - (? * INTERVAL '1 second') WHERE pending_signup_uuid = ?`,
            [PendingSignupsTableName, seconds, pendingSignupUuid],
        );

    const createSession = async (userUuid: string) => {
        const sid = randomUUID();
        await database(SessionTableName).insert({
            sid,
            sess: { passport: { user: { id: userUuid } } },
            expired: new Date(Date.now() + 60_000),
        });
        return sid;
    };

    const hasSession = async (sid: string) =>
        (await database(SessionTableName).where('sid', sid).first()) !==
        undefined;

    beforeAll(async () => {
        migrated = await createMigratedDatabase();
        database = migrated.database;
        pendingSignups = new PendingSignupModel({ database });
        users = new UserModel({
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

    describe('PendingSignupModel', () => {
        test('accepts the right passcode and counts the attempt', async () => {
            const created = await pendingSignups.createWithinLimit(
                { email: 'Mixed.Case@Example.com', passcode: '123456' },
                limits,
            );

            expect(created?.email).toBe('mixed.case@example.com');
            const attempt = await pendingSignups.attemptPasscode(
                created!.pendingSignupUuid,
                '123456',
                attempts,
            );
            expect(attempt).toMatchObject({
                isPasscodeValid: true,
                pendingSignup: { numberOfAttempts: 1 },
            });
        });

        test('stops checking passcodes once the attempts run out', async () => {
            const created = await pendingSignups.createWithinLimit(
                { email: uniqueEmail(), passcode: '123456' },
                limits,
            );
            const guess = (passcode: string) =>
                pendingSignups.attemptPasscode(
                    created!.pendingSignupUuid,
                    passcode,
                    attempts,
                );

            // Parallel guesses must not get more than maxAttempts checks
            const guesses = await Promise.all(
                ['000001', '000002', '000003', '000004', '000005'].map(guess),
            );
            expect(guesses.filter((g) => g !== undefined)).toHaveLength(3);
            expect(await guess('123456')).toBeUndefined();
            expect(
                (await pendingSignups.find(created!.pendingSignupUuid))
                    ?.numberOfAttempts,
            ).toBe(3);
        });

        test('rejects the right passcode after it expired', async () => {
            const created = await pendingSignups.createWithinLimit(
                { email: uniqueEmail(), passcode: '123456' },
                limits,
            );
            await age(created!.pendingSignupUuid, attempts.expirySeconds + 1);

            expect(
                await pendingSignups.attemptPasscode(
                    created!.pendingSignupUuid,
                    '123456',
                    attempts,
                ),
            ).toBeUndefined();
        });

        test('limits sign-ups per email inside the window only', async () => {
            const email = uniqueEmail();
            const create = () =>
                pendingSignups.createWithinLimit(
                    { email, passcode: '123456' },
                    limits,
                );

            // Concurrent requests must be counted one at a time
            const created = await Promise.all([
                create(),
                create(),
                create(),
                create(),
                create(),
            ]);
            const accepted = created.filter((c) => c !== undefined);
            expect(accepted).toHaveLength(3);
            expect(await create()).toBeUndefined();

            // Another email has its own limit
            expect(
                await pendingSignups.createWithinLimit(
                    { email: uniqueEmail(), passcode: '123456' },
                    limits,
                ),
            ).toBeDefined();

            await age(accepted[0]!.pendingSignupUuid, limits.windowSeconds + 1);
            expect(await create()).toBeDefined();
            expect(
                await pendingSignups.find(accepted[0]!.pendingSignupUuid),
            ).toBeUndefined();
        });

        test('deletes every sign-up of an email', async () => {
            const email = uniqueEmail();
            const other = await pendingSignups.createWithinLimit(
                { email: uniqueEmail(), passcode: '123456' },
                limits,
            );
            const first = await pendingSignups.createWithinLimit(
                { email, passcode: '123456' },
                limits,
            );
            const second = await pendingSignups.createWithinLimit(
                { email, passcode: '654321' },
                limits,
            );

            await pendingSignups.deleteAllByEmail(email.toUpperCase());

            expect(
                await pendingSignups.find(first!.pendingSignupUuid),
            ).toBeUndefined();
            expect(
                await pendingSignups.find(second!.pendingSignupUuid),
            ).toBeUndefined();
            expect(
                await pendingSignups.find(other!.pendingSignupUuid),
            ).toBeDefined();
        });
    });

    describe('EmailModel.reservePrimaryEmailOtpAttempt', () => {
        test('parallel attempts cannot exceed the limit', async () => {
            const emails = new EmailModel({ database });
            const user = await users.createUser(
                {
                    firstName: 'Code',
                    lastName: 'Login',
                    email: uniqueEmail(),
                    password: 'password1!',
                },
                true,
                false,
                true,
            );
            await emails.createPrimaryEmailOtp({
                passcode: '123456',
                userUuid: user.userUuid,
                resetAttemptsIfOtpCreatedBefore: new Date(0),
            });

            const reserved = await Promise.all(
                Array.from({ length: 20 }, () =>
                    emails.reservePrimaryEmailOtpAttempt(user.userUuid, 5),
                ),
            );

            expect(reserved.filter(Boolean)).toHaveLength(5);
            expect(
                (await emails.getPrimaryEmailStatus(user.userUuid)).otp
                    ?.numberOfAttempts,
            ).toBe(5);

            await emails.releasePrimaryEmailOtpAttempt(user.userUuid);
            expect(
                await emails.reservePrimaryEmailOtpAttempt(user.userUuid, 5),
            ).toBe(true);
        });
    });

    describe('UserModel.createUser', () => {
        test('creates the user with a verified email when asked to', async () => {
            const email = uniqueEmail();
            const user = await users.createUser(
                { firstName: '', lastName: '', email },
                true,
                false,
                true,
            );

            const session = await users.findSessionUserByUUID(user.userUuid);
            expect(session.isEmailVerified).toBe(true);
        });

        test('leaves the email unverified by default', async () => {
            const user = await users.createUser(
                { firstName: '', lastName: '', email: uniqueEmail() },
                true,
                false,
            );

            const session = await users.findSessionUserByUUID(user.userUuid);
            expect(session.isEmailVerified).toBe(false);
        });
    });

    describe('UserModel.joinOrg', () => {
        const createOrganization = async () => {
            const [organization] = await database('organizations')
                .insert({ organization_name: 'Join test' })
                .returning('organization_uuid');
            return organization.organization_uuid as string;
        };

        test('reads an account with no organization back as null', async () => {
            const user = await users.createUser(
                { firstName: '', lastName: '', email: uniqueEmail() },
                true,
                false,
                true,
            );

            const found = await users.findUserByEmail(user.email!);
            expect(found?.organizationUuid).toBeNull();
        });

        test('lets only one of several joins at once succeed', async () => {
            const user = await users.createUser(
                { firstName: '', lastName: '', email: uniqueEmail() },
                true,
                false,
                true,
            );
            const organizationUuids = await Promise.all(
                Array.from({ length: 6 }, createOrganization),
            );

            const joins = await Promise.allSettled(
                organizationUuids.map((organizationUuid) =>
                    users.joinOrg(
                        user.userUuid,
                        organizationUuid,
                        OrganizationMemberRole.ADMIN,
                        undefined,
                    ),
                ),
            );

            expect(
                joins.filter(({ status }) => status === 'fulfilled'),
            ).toHaveLength(1);
            joins
                .filter(({ status }) => status === 'rejected')
                .forEach((join) =>
                    expect(join).toMatchObject({
                        reason: { name: 'ForbiddenError' },
                    }),
                );
            const memberships = await database('organization_memberships')
                .join(
                    'users',
                    'users.user_id',
                    'organization_memberships.user_id',
                )
                .where('users.user_uuid', user.userUuid);
            expect(memberships).toHaveLength(1);
        });
    });

    describe('UserModel.deleteUnclaimedUser', () => {
        const createUser = (isEmailVerified: boolean) =>
            users.createUser(
                {
                    firstName: 'Pre',
                    lastName: 'Registered',
                    email: uniqueEmail(),
                    password: 'password1!',
                },
                true,
                false,
                isEmailVerified,
            );

        test('deletes an account with no organization and an unverified email, and its sessions', async () => {
            const user = await createUser(false);
            const bystander = await createUser(false);
            const sid = await createSession(user.userUuid);
            const bystanderSid = await createSession(bystander.userUuid);

            expect(await users.deleteUnclaimedUser(user.userUuid)).toBe(true);

            expect(await users.findUserByEmail(user.email!)).toBeUndefined();
            expect(await hasSession(sid)).toBe(false);
            expect(await users.findUserByEmail(bystander.email!)).toBeDefined();
            expect(await hasSession(bystanderSid)).toBe(true);
        });

        test('keeps an account whose email is verified', async () => {
            const user = await createUser(true);
            const sid = await createSession(user.userUuid);

            expect(await users.deleteUnclaimedUser(user.userUuid)).toBe(false);

            expect(await users.findUserByEmail(user.email!)).toBeDefined();
            expect(await hasSession(sid)).toBe(true);
        });

        test('keeps an account that is in an organization', async () => {
            const user = await createUser(false);
            const [organization] = await database('organizations')
                .insert({ organization_name: 'Sign-up test' })
                .returning('organization_uuid');
            await users.joinOrg(
                user.userUuid,
                organization.organization_uuid,
                OrganizationMemberRole.MEMBER,
                undefined,
            );

            expect(await users.deleteUnclaimedUser(user.userUuid)).toBe(false);

            expect(await users.findUserByEmail(user.email!)).toBeDefined();
        });

        test('returns false for an unknown user', async () => {
            expect(await users.deleteUnclaimedUser(randomUUID())).toBe(false);
        });
    });
});
