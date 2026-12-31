import {
    InviteLinkPurpose,
    OpenIdIdentityIssuerType,
    OrganizationMemberRole,
} from '@lightdash/common';
import { randomUUID } from 'crypto';
import { Knex } from 'knex';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import { EmailTableName } from '../database/entities/emails';
import { InviteLinkTableName } from '../database/entities/inviteLinks';
import { OrganizationTableName } from '../database/entities/organizations';
import { ProvisionedOrganizationsTableName } from '../database/entities/provisionedOrganizations';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { FeatureFlagModel } from './FeatureFlagModel/FeatureFlagModel';
import { InviteLinkModel } from './InviteLinkModel';
import {
    ProvisionedOrganizationModel,
    type ProvisioningModels,
} from './ProvisionedOrganizationModel';
import { UserModel } from './UserModel';

const SUBJECT = '112233445566778899000';

const sleep = (milliseconds: number) =>
    new Promise((resolve) => {
        setTimeout(resolve, milliseconds);
    });

type Member = { userUuid: string; userId: number; email: string };

describe('ProvisionedOrganizationModel (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let database: Knex;
    let model: ProvisionedOrganizationModel;
    let users: UserModel;
    let inviteLinks: InviteLinkModel;

    const createOrganization = async (withMarker: boolean = true) => {
        const [organization] = await database(OrganizationTableName)
            .insert({ organization_name: 'Acme' })
            .returning(['organization_id', 'organization_uuid']);
        if (withMarker) {
            await model.record(organization.organization_uuid, SUBJECT);
        }
        return {
            organizationId: organization.organization_id,
            organizationUuid: organization.organization_uuid,
        };
    };

    const createMember = async (
        organizationUuid: string,
        recorded: boolean = true,
    ): Promise<Member> => {
        const email = `admin-${randomUUID()}@acme.example`;
        const user = await users.createPendingUser(
            organizationUuid,
            {
                email,
                firstName: '',
                lastName: '',
                role: OrganizationMemberRole.ADMIN,
            },
            true,
            false,
        );
        if (recorded) {
            await model.recordMember(organizationUuid, user.userUuid);
        }
        await inviteLinks.upsert(
            randomUUID(),
            new Date(Date.now() + 60_000),
            organizationUuid,
            user.userUuid,
            InviteLinkPurpose.Member,
            null,
        );
        const row = await database('users')
            .where('user_uuid', user.userUuid)
            .first('user_id');
        return { userUuid: user.userUuid, userId: row!.user_id, email };
    };

    const setUp = async () => {
        const organization = await createOrganization();
        const member = await createMember(organization.organizationUuid);
        return { ...organization, member };
    };

    const count = async (table: string, column: string, value: unknown) =>
        (await database(table).where(column, value as string)).length;

    const expectKept = async (organizationUuid: string, member: Member) => {
        expect(
            await count(
                OrganizationTableName,
                'organization_uuid',
                organizationUuid,
            ),
        ).toBe(1);
        expect(await count('users', 'user_uuid', member.userUuid)).toBe(1);
        expect(
            await count('organization_memberships', 'user_id', member.userId),
        ).toBe(1);
    };

    const expectRefused = async (organizationUuid: string, member: Member) => {
        expect(await model.getFirstOrganizationState()).toEqual({
            kind: 'claimed',
        });
        expect(await model.removeUnclaimed(organizationUuid)).toBe(
            'not_unclaimed',
        );
        await expectKept(organizationUuid, member);
    };

    const acceptInvite = (member: Member, password: string | null) =>
        password === null
            ? users.activateUserWithoutPassword(member.userUuid)
            : users.activateUser(member.userUuid, {
                  firstName: 'Ada',
                  lastName: 'Admin',
                  password,
              });

    /**
     * Logs committed user updates, which survives the user being deleted, and
     * holds the row long enough for a removal to arrive.
     */
    const watchUserUpdates = () =>
        database.raw(`
            CREATE TABLE committed_user_updates (user_id integer NOT NULL);
            CREATE FUNCTION log_user_update() RETURNS trigger AS $$
            BEGIN
                INSERT INTO committed_user_updates VALUES (NEW.user_id);
                PERFORM pg_sleep(0.1);
                RETURN NEW;
            END $$ LANGUAGE plpgsql;
            CREATE TRIGGER log_user_update AFTER UPDATE ON users
                FOR EACH ROW EXECUTE FUNCTION log_user_update();
        `);

    beforeAll(async () => {
        migrated = await createMigratedDatabase();
        database = migrated.database;
        const featureFlagModel = new FeatureFlagModel({
            database,
            lightdashConfig: lightdashConfigMock,
        });
        model = new ProvisionedOrganizationModel({
            database,
            lightdashConfig: lightdashConfigMock,
            featureFlagModel,
        });
        users = new UserModel({
            database,
            lightdashConfig: lightdashConfigMock,
            featureFlagModel,
        });
        inviteLinks = new InviteLinkModel({
            database,
            lightdashConfig: lightdashConfigMock,
        });
    });

    beforeEach(async () => {
        await database(OrganizationTableName).delete();
        await database('users').delete();
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test('reads none, then unclaimed with a pending member', async () => {
        expect(await model.getFirstOrganizationState()).toEqual({
            kind: 'none',
        });

        const { organizationUuid } = await setUp();

        const state = await model.getFirstOrganizationState();
        expect(state).toEqual({
            kind: 'unclaimed',
            organizationUuid,
            createdAt: expect.any(Date),
        });
        if (state.kind !== 'unclaimed') throw new Error('Expected unclaimed');
        expect(Math.abs(Date.now() - state.createdAt.getTime())).toBeLessThan(
            60_000,
        );
    });

    test('counts a marked organization with no members as unclaimed', async () => {
        const { organizationUuid } = await createOrganization();

        expect(await model.getFirstOrganizationState()).toMatchObject({
            kind: 'unclaimed',
        });
        expect(await model.removeUnclaimed(organizationUuid)).toBe('removed');
    });

    test('stays claimed once the admin who accepted is deleted', async () => {
        const { organizationUuid, member } = await setUp();
        await users.activateUserWithoutPassword(member.userUuid);
        const pending = await createMember(organizationUuid);

        await users.delete(member.userUuid);

        await expectRefused(organizationUuid, pending);
    });

    test('is claimed with a member this route did not create', async () => {
        const { organizationUuid } = await setUp();

        const added = await createMember(organizationUuid, false);

        await expectRefused(organizationUuid, added);
    });

    test('is claimed when a created user is no longer a member', async () => {
        const { organizationUuid, member } = await setUp();
        const second = await createMember(organizationUuid);

        await database('organization_memberships')
            .where('user_id', second.userId)
            .delete();

        await expectRefused(organizationUuid, member);
        expect(await count('users', 'user_uuid', second.userUuid)).toBe(1);
    });

    test('is unclaimed while the members are the recorded users', async () => {
        const { organizationUuid, member } = await setUp();
        const second = await createMember(organizationUuid);

        const [marker] = await database(ProvisionedOrganizationsTableName);
        expect(marker.member_user_uuids).toEqual([
            member.userUuid,
            second.userUuid,
        ]);
        expect(await model.getFirstOrganizationState()).toMatchObject({
            kind: 'unclaimed',
            organizationUuid,
        });
    });

    test('cannot record a user on an organization with no record', async () => {
        await expect(
            model.recordMember(randomUUID(), randomUUID()),
        ).rejects.toThrow('could not be recorded');
    });

    test.each<[string, (member: Member, organizationId: number) => unknown]>([
        [
            'a member with a password',
            (member) =>
                database('password_logins').insert({
                    user_id: member.userId,
                    password_hash: 'hash',
                }),
        ],
        [
            'a member with an OpenID identity',
            (member) =>
                database('openid_identities').insert({
                    issuer: 'https://accounts.example.com',
                    issuer_type: OpenIdIdentityIssuerType.GOOGLE,
                    subject: randomUUID(),
                    user_id: member.userId,
                    email: member.email,
                }),
        ],
        [
            'a member with a verified primary email',
            (member) =>
                database(EmailTableName)
                    .where('user_id', member.userId)
                    .update({ is_verified: true }),
        ],
        [
            'a member who accepted with one click',
            (member) => users.activateUserWithoutPassword(member.userUuid),
        ],
        [
            'a project',
            (_member, organizationId) =>
                database.raw(
                    'INSERT INTO projects (name, organization_id) VALUES (?, ?)',
                    ['Jaffle', organizationId],
                ),
        ],
        [
            'an organization 31 days old',
            (_member, organizationId) =>
                database(OrganizationTableName)
                    .where('organization_id', organizationId)
                    .update({
                        created_at: database.raw("now() - interval '31 days'"),
                    } as never),
        ],
        [
            'no marker',
            () => database(ProvisionedOrganizationsTableName).delete(),
        ],
    ])('is claimed with %s and removes nothing', async (_name, claim) => {
        const { organizationUuid, organizationId, member } = await setUp();

        await claim(member, organizationId);

        await expectRefused(organizationUuid, member);
    });

    test('removes the organization, its pending members and their invites only', async () => {
        const { organizationUuid, organizationId, member } = await setUp();
        const second = await createMember(organizationUuid);
        const bystander = await users.createUser(
            {
                firstName: '',
                lastName: '',
                email: `bystander-${randomUUID()}@example.com`,
            },
            true,
            false,
        );

        expect(await model.removeUnclaimed(organizationUuid)).toBe('removed');

        expect(await model.getFirstOrganizationState()).toEqual({
            kind: 'none',
        });
        for (const userUuid of [member.userUuid, second.userUuid]) {
            // eslint-disable-next-line no-await-in-loop
            expect(await count('users', 'user_uuid', userUuid)).toBe(0);
        }
        expect(
            await count(InviteLinkTableName, 'organization_id', organizationId),
        ).toBe(0);
        expect(await database(ProvisionedOrganizationsTableName)).toHaveLength(
            0,
        );
        expect(await count('users', 'user_uuid', bystander.userUuid)).toBe(1);
        expect(await model.removeUnclaimed(organizationUuid)).toBe('not_found');
    });

    test.each<[string, (member: Member, trx: Knex.Transaction) => unknown]>([
        [
            'a password',
            (member, trx) =>
                UserModel.createPasswordLogin(trx, {
                    user_id: member.userId,
                    password_hash: 'hash',
                }),
        ],
        [
            'a verified email',
            (member, trx) =>
                trx(EmailTableName)
                    .where('user_id', member.userId)
                    .update({ is_verified: true }),
        ],
    ])(
        'waits for %s still being written, then removes nothing',
        async (_name, write) => {
            const { organizationUuid, member } = await setUp();
            let removal: Promise<string> | undefined;

            await database.transaction(async (trx) => {
                await write(member, trx);
                removal = model.removeUnclaimed(organizationUuid);
                await sleep(300);
            });

            expect(await removal).toBe('not_unclaimed');
            await expectKept(organizationUuid, member);
        },
    );

    describe('accepting an invite during a removal', () => {
        beforeAll(async () => {
            await watchUserUpdates();
        });

        afterAll(async () => {
            await database.raw(`
                DROP TRIGGER log_user_update ON users;
                DROP FUNCTION log_user_update();
                DROP TABLE committed_user_updates;
            `);
        });

        /** One accept and one removal, started in a different order each run. */
        const race = async (run: number, password: string | null) => {
            await database(OrganizationTableName).delete();
            const { organizationUuid, member } = await setUp();
            const acceptFirst = run % 2 === 0;
            const accept = async () => {
                if (!acceptFirst) await sleep(run);
                await acceptInvite(member, password);
            };
            const remove = async () => {
                if (acceptFirst) await sleep(run * 5);
                return model.removeUnclaimed(organizationUuid);
            };

            const [accepted, removed] = await Promise.allSettled([
                accept(),
                remove(),
            ]);

            if (removed.status === 'rejected') throw removed.reason;
            const committed = await count(
                'committed_user_updates',
                'user_id',
                member.userId,
            );
            if (removed.value === 'removed') {
                expect(committed).toBe(0);
                expect(accepted.status).toBe('rejected');
                expect(await count('users', 'user_uuid', member.userUuid)).toBe(
                    0,
                );
            } else {
                expect(removed.value).toBe('not_unclaimed');
                expect(committed).toBe(1);
                expect(accepted.status).toBe('fulfilled');
                await expectKept(organizationUuid, member);
                expect(
                    await count('password_logins', 'user_id', member.userId),
                ).toBe(password === null ? 0 : 1);
            }
        };

        test.each<[string, string | null]>([
            ['a password', 'password1!'],
            ['one click', null],
        ])(
            'never removes a member who accepts with %s',
            async (_name, password) => {
                for (const run of Array.from({ length: 10 }, (_, i) => i)) {
                    // eslint-disable-next-line no-await-in-loop
                    await race(run, password);
                }
            },
        );
    });

    test('keeps a joined admin on record after they leave', async () => {
        const organization = await createOrganization();
        const bob = await users.createUser(
            {
                firstName: 'Bob',
                lastName: 'Joined',
                email: `bob-${randomUUID()}@acme.example`,
            },
            true,
            false,
            true,
        );
        await model.recordMember(organization.organizationUuid, bob.userUuid);
        await users.joinOrg(
            bob.userUuid,
            organization.organizationUuid,
            OrganizationMemberRole.ADMIN,
            undefined,
        );
        const ada = await createMember(organization.organizationUuid);

        await users.delete(bob.userUuid);

        await expectRefused(organization.organizationUuid, ada);
    });

    test('judges the named organization beside another one', async () => {
        const first = await setUp();
        const second = await setUp();
        const third = await setUp();
        await acceptInvite(third.member, null);

        expect(await model.getFirstOrganizationState()).toEqual({
            kind: 'claimed',
        });
        expect(await model.removeUnclaimed(third.organizationUuid)).toBe(
            'not_unclaimed',
        );
        expect(await model.removeUnclaimed(first.organizationUuid)).toBe(
            'removed',
        );

        expect(await count('users', 'user_uuid', first.member.userUuid)).toBe(
            0,
        );
        await expectKept(second.organizationUuid, second.member);
        await expectKept(third.organizationUuid, third.member);
    });

    describe('inTransaction', () => {
        const inviteLinksFor = (member: Member) =>
            count(InviteLinkTableName, 'user_uuid', member.userUuid);

        /** Removes the old organization and creates one for the same address. */
        const replace = async (
            models: ProvisioningModels,
            organizationUuid: string,
            email: string,
        ) => {
            expect(
                await models.provisionedOrganizationModel.removeUnclaimed(
                    organizationUuid,
                ),
            ).toBe('removed');
            expect(
                await models.userModel.findUserByEmail(email),
            ).toBeUndefined();
            const created = await models.organizationModel.create({
                name: 'Replacement',
            });
            await models.provisionedOrganizationModel.record(
                created.organizationUuid,
                SUBJECT,
            );
            const user = await models.userModel.createPendingUser(
                created.organizationUuid,
                {
                    email,
                    firstName: '',
                    lastName: '',
                    role: OrganizationMemberRole.ADMIN,
                },
                true,
                false,
            );
            await models.provisionedOrganizationModel.recordMember(
                created.organizationUuid,
                user.userUuid,
            );
            await models.inviteLinkModel.upsert(
                randomUUID(),
                new Date(Date.now() + 60_000),
                created.organizationUuid,
                user.userUuid,
                InviteLinkPurpose.Member,
                null,
            );
            return {
                organizationUuid: created.organizationUuid,
                userUuid: user.userUuid,
            };
        };

        test('leaves everything as it was when the work fails', async () => {
            const { organizationUuid, member } = await setUp();
            let createdUuid: string | undefined;

            await expect(
                model.inTransaction(async (models) => {
                    const created = await replace(
                        models,
                        organizationUuid,
                        member.email,
                    );
                    createdUuid = created.organizationUuid;
                    throw new Error('failed');
                }),
            ).rejects.toThrow('failed');

            await expectKept(organizationUuid, member);
            expect(await inviteLinksFor(member)).toBe(1);
            expect(
                await count(
                    ProvisionedOrganizationsTableName,
                    'organization_uuid',
                    organizationUuid,
                ),
            ).toBe(1);
            expect(createdUuid).toBeDefined();
            expect(
                await count(
                    OrganizationTableName,
                    'organization_uuid',
                    createdUuid,
                ),
            ).toBe(0);
            expect(await database('users')).toHaveLength(1);
        });

        test('commits the removal and the new organization together', async () => {
            const { organizationUuid, member } = await setUp();

            const created = await model.inTransaction((models) =>
                replace(models, organizationUuid, member.email),
            );

            expect(
                await count(
                    OrganizationTableName,
                    'organization_uuid',
                    organizationUuid,
                ),
            ).toBe(0);
            expect(await count('users', 'user_uuid', member.userUuid)).toBe(0);
            expect(await inviteLinksFor(member)).toBe(0);
            expect(await model.getFirstOrganizationState()).toMatchObject({
                kind: 'unclaimed',
                organizationUuid: created.organizationUuid,
            });
            expect(await count('users', 'user_uuid', created.userUuid)).toBe(1);
        });

        test('sets read committed on the outer transaction and nests the removal', async () => {
            const { organizationUuid } = await setUp();
            const statements: string[] = [];
            const log = ({ sql }: { sql: string }) => statements.push(sql);
            database.on('query', log);

            await model.inTransaction((models) =>
                models.provisionedOrganizationModel.removeUnclaimed(
                    organizationUuid,
                ),
            );
            database.removeListener('query', log);

            const control = statements.filter((sql) =>
                /^(BEGIN|SAVEPOINT|RELEASE|COMMIT|ROLLBACK|SET)/.test(sql),
            );
            expect(control).toEqual([
                'BEGIN TRANSACTION ISOLATION LEVEL read committed;',
                expect.stringMatching(/^SAVEPOINT /),
                expect.stringMatching(/^RELEASE SAVEPOINT /),
                'COMMIT;',
            ]);
        });

        test.each<[string, (member: Member) => Promise<unknown>]>([
            [
                'a password',
                (member) =>
                    database.transaction((trx) =>
                        UserModel.createPasswordLogin(trx, {
                            user_id: member.userId,
                            password_hash: 'hash',
                        }),
                    ),
            ],
            ['an accepted invite', (member) => acceptInvite(member, null)],
        ])(
            'holds off %s until the whole transaction ends',
            async (_name, write) => {
                const { organizationUuid, member } = await setUp();
                let settled = false;
                let attempt: Promise<'written' | 'refused'> | undefined;

                await model.inTransaction(async (models) => {
                    expect(
                        await models.provisionedOrganizationModel.removeUnclaimed(
                            organizationUuid,
                        ),
                    ).toBe('removed');
                    attempt = write(member)
                        .then(
                            () => 'written' as const,
                            () => 'refused' as const,
                        )
                        .finally(() => {
                            settled = true;
                        });
                    await sleep(300);
                    expect(settled).toBe(false);
                });

                expect(await attempt).toBe('refused');
                expect(await count('users', 'user_uuid', member.userUuid)).toBe(
                    0,
                );
            },
        );
    });

    test('refuses a second lock holder instead of waiting', async () => {
        await model.withFirstOrganizationLock(async () => {
            await expect(
                model.withFirstOrganizationLock(async () => 'second'),
            ).rejects.toMatchObject({
                name: 'AlreadyProcessingError',
                statusCode: 409,
            });
        });

        await expect(
            model.withFirstOrganizationLock(async () => 'again'),
        ).resolves.toBe('again');
    });

    test('releases the lock when the work fails', async () => {
        await expect(
            model.withFirstOrganizationLock(async () => {
                throw new Error('failed');
            }),
        ).rejects.toThrow('failed');

        await expect(
            model.withFirstOrganizationLock(async () => 'again'),
        ).resolves.toBe('again');
    });

    test('keeps the result when the lock cannot be released', async () => {
        const releaseConnection = vi.fn(async () => {});
        const end = vi.fn(async () => {});
        const broken = new ProvisionedOrganizationModel({
            lightdashConfig: lightdashConfigMock,
            featureFlagModel: {} as FeatureFlagModel,
            database: {
                client: {
                    acquireConnection: async () => ({
                        end,
                        query: async (sql: string) => {
                            if (sql.includes('unlock')) {
                                throw new Error('connection lost');
                            }
                            return { rows: [{ locked: true }] };
                        },
                    }),
                    releaseConnection,
                },
            } as unknown as Knex,
        });

        await expect(
            broken.withFirstOrganizationLock(async () => 'created'),
        ).resolves.toBe('created');
        await expect(
            broken.withFirstOrganizationLock(async () => {
                throw new Error('failed');
            }),
        ).rejects.toThrow('failed');
        expect(releaseConnection).toHaveBeenCalledTimes(2);
        // The session is ended so a lock it still holds cannot outlive the call.
        expect(end).toHaveBeenCalledTimes(2);
    });
});
