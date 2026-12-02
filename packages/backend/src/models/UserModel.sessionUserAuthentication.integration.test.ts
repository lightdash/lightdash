import {
    OpenIdIdentityIssuerType,
    OrganizationMemberRole,
} from '@lightdash/common';
import { randomUUID } from 'node:crypto';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import { EmailTableName } from '../database/entities/emails';
import { OpenIdIdentitiesTableName } from '../database/entities/openIdIdentities';
import { OrganizationMembershipsTableName } from '../database/entities/organizationMemberships';
import { OrganizationTableName } from '../database/entities/organizations';
import { PasswordLoginTableName } from '../database/entities/passwordLogins';
import { UserTableName } from '../database/entities/users';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { FeatureFlagModel } from './FeatureFlagModel/FeatureFlagModel';
import { UserModel } from './UserModel';

vi.mock('../config/lightdashConfig', async () => ({
    lightdashConfig: (await import('../config/lightdashConfig.mock'))
        .lightdashConfigMock,
}));

type Email = { isPrimary: boolean; isVerified: boolean };

type Fixture = {
    name: string;
    password?: true;
    openId?: true;
    emails?: Email[];
    /** Whether the user can sign in, so is not pending. */
    hasAuthentication: boolean;
};

const fixtures: Fixture[] = [
    { name: 'nothing', hasAuthentication: false },
    { name: 'password', password: true, hasAuthentication: true },
    { name: 'single sign-on', openId: true, hasAuthentication: true },
    {
        name: 'verified primary email',
        emails: [{ isPrimary: true, isVerified: true }],
        hasAuthentication: true,
    },
    {
        name: 'unverified primary email',
        emails: [{ isPrimary: true, isVerified: false }],
        hasAuthentication: false,
    },
    {
        name: 'verified secondary email',
        emails: [
            { isPrimary: true, isVerified: false },
            { isPrimary: false, isVerified: true },
        ],
        hasAuthentication: false,
    },
    {
        name: 'every method',
        password: true,
        openId: true,
        emails: [{ isPrimary: true, isVerified: true }],
        hasAuthentication: true,
    },
];

describe('UserModel session user authentication state (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let model: UserModel;
    let organizationUuid: string;
    const userUuids = new Map<string, string>();

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 8 });
        const { database } = migrated;
        model = new UserModel({
            database,
            lightdashConfig: lightdashConfigMock,
            featureFlagModel: new FeatureFlagModel({
                database,
                lightdashConfig: lightdashConfigMock,
            }),
        });
        const [organization] = await database(OrganizationTableName)
            .insert({ organization_name: 'Authentication state org' })
            .returning(['organization_id', 'organization_uuid']);
        organizationUuid = organization.organization_uuid;

        await fixtures.reduce(async (previous, fixture) => {
            await previous;
            const [user] = await database(UserTableName)
                .insert({
                    first_name: 'Authentication',
                    last_name: fixture.name,
                    is_marketing_opted_in: false,
                    is_tracking_anonymized: false,
                    is_setup_complete: true,
                    is_active: true,
                })
                .returning(['user_id', 'user_uuid']);
            userUuids.set(fixture.name, user.user_uuid);
            await database(OrganizationMembershipsTableName).insert({
                organization_id: organization.organization_id,
                user_id: user.user_id,
                role: OrganizationMemberRole.VIEWER,
            });
            if (fixture.password) {
                await database(PasswordLoginTableName).insert({
                    user_id: user.user_id,
                    password_hash: 'not-a-real-hash',
                });
            }
            if (fixture.openId) {
                await database(OpenIdIdentitiesTableName).insert({
                    issuer: 'https://issuer.example.com',
                    issuer_type: OpenIdIdentityIssuerType.OKTA,
                    subject: randomUUID(),
                    user_id: user.user_id,
                    email: `${randomUUID()}@example.com`,
                });
            }
            if (fixture.emails) {
                await database(EmailTableName).insert(
                    fixture.emails.map(({ isPrimary, isVerified }) => ({
                        user_id: user.user_id,
                        email: `${randomUUID()}@example.com`,
                        is_primary: isPrimary,
                        is_verified: isVerified,
                    })),
                );
            }
        }, Promise.resolve());
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test.each(fixtures)(
        'a user with $name can sign in: $hasAuthentication',
        async ({ name, hasAuthentication }) => {
            const userUuid = userUuids.get(name);
            if (userUuid === undefined) throw new Error(`No user for ${name}`);

            const sessionUser = await model.findSessionUserAndOrgByUuid(
                userUuid,
                organizationUuid,
            );

            expect(sessionUser.isPending).toBe(!hasAuthentication);
        },
    );

    test('the session user query agrees with the standalone authentication read', async () => {
        const standalone = await UserModel.findIfUsersHaveAuthentication(
            migrated.database,
            { userUuids: [...userUuids.values()] },
        );

        const sessionUsers = await Promise.all(
            standalone.map(({ user_uuid }) =>
                model.findSessionUserAndOrgByUuid(user_uuid, organizationUuid),
            ),
        );

        expect(standalone).toHaveLength(fixtures.length);
        expect(
            sessionUsers.map(({ userUuid, isPending }) => ({
                user_uuid: userUuid,
                has_authentication: !isPending,
            })),
        ).toEqual(standalone);
    });
});
