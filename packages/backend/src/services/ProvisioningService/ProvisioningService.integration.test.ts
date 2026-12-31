import { InviteEmailsNotSentError } from '@lightdash/common';
import { randomUUID } from 'crypto';
import { Knex } from 'knex';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import type EmailClient from '../../clients/EmailClient/EmailClient';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { EmailModel } from '../../models/EmailModel';
import { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { ManagedSignInModel } from '../../models/ManagedSignInModel';
import { OrganizationAllowedEmailDomainsModel } from '../../models/OrganizationAllowedEmailDomainsModel';
import { ProvisionedOrganizationModel } from '../../models/ProvisionedOrganizationModel';
import { UserModel } from '../../models/UserModel';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../testing/migratedDatabase';
import type { OrganizationService } from '../OrganizationService/OrganizationService';
import type { OidcTokenVerifier } from './oidcTokenVerifier';
import { ProvisioningService } from './ProvisioningService';

const SUBJECT = '112233445566778899000';

describe('ProvisioningService invited organizations (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let database: Knex;
    let users: UserModel;
    let service: ProvisioningService;
    let mailFails = false;

    beforeAll(async () => {
        migrated = await createMigratedDatabase();
        database = migrated.database;
        const lightdashConfig = {
            ...lightdashConfigMock,
            allowMultiOrgs: false,
            auth: {
                ...lightdashConfigMock.auth,
                trustedProvisioner: {
                    issuer: 'https://issuer.example.com',
                    audience: 'https://app.example.com',
                    subjects: [SUBJECT],
                    ownerEmailDomain: null,
                    adminEmailDomains: { type: 'any' as const },
                },
            },
        };
        const featureFlagModel = new FeatureFlagModel({
            database,
            lightdashConfig,
        });
        users = new UserModel({ database, lightdashConfig, featureFlagModel });
        service = new ProvisioningService({
            lightdashConfig,
            userModel: users,
            emailModel: new EmailModel({ database }),
            managedSignInModel: new ManagedSignInModel({ database }),
            organizationAllowedEmailDomainsModel:
                new OrganizationAllowedEmailDomainsModel({ database }),
            provisionedOrganizationModel: new ProvisionedOrganizationModel({
                database,
                lightdashConfig,
                featureFlagModel,
            }),
            getOrganizationService: () => ({}) as OrganizationService,
            verifier: {
                verify: async () => ({
                    subject: SUBJECT,
                    expiresAt: new Date(Date.now() + 60_000),
                }),
            } as unknown as OidcTokenVerifier,
            emailClient: {
                canSendEmail: () => true,
                sendInviteEmail: async () => {
                    if (mailFails) throw new Error('rejected');
                },
            } as unknown as EmailClient,
            analytics: analyticsMock,
        });
    });

    beforeEach(async () => {
        mailFails = false;
        await database('organizations').delete();
        await database('users').delete();
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    const provision = (adminEmails: string[], replace?: string) =>
        service.provisionInvitedOrganization(randomUUID(), {
            organizationName: 'Acme',
            adminEmails,
            replaceUnclaimedOrganizationUuid: replace,
        });

    const createAccount = (email: string, isVerified: boolean) =>
        users.createUser(
            { firstName: 'Some', lastName: 'One', email },
            true,
            false,
            isVerified,
        );

    const snapshot = async () => ({
        organizations:
            await database('organizations').select('organization_uuid'),
        users: await database('users')
            .select('user_uuid', 'updated_at')
            .orderBy('user_id'),
        emails: await database('emails')
            .select('email', 'is_verified')
            .orderBy('email'),
        memberships: await database('organization_memberships')
            .select('user_id')
            .orderBy('user_id'),
        markers: await database('provisioned_organizations').select(
            'organization_uuid',
            'member_user_uuids',
        ),
        inviteLinks: await database('invite_links')
            .select('user_uuid', 'invite_code_hash')
            .orderBy('user_uuid'),
    });

    /** Makes the database refuse invite links, the last rows a call writes. */
    const whileInviteLinksFail = async (run: () => Promise<void>) => {
        await database.raw(
            'ALTER TABLE invite_links ADD CONSTRAINT refuse_new CHECK (false) NOT VALID',
        );
        try {
            await run();
        } finally {
            await database.raw(
                'ALTER TABLE invite_links DROP CONSTRAINT refuse_new',
            );
        }
    };

    test('keeps the earlier organization when a replace fails after the removal', async () => {
        const first = await provision(['ada@acme.com']);
        const before = await snapshot();

        await whileInviteLinksFail(async () => {
            await expect(
                provision(['grace@acme.com'], first.organizationUuid),
            ).rejects.toThrow('refuse_new');
        });

        expect(before.inviteLinks).toHaveLength(1);
        expect(before.markers).toHaveLength(1);
        expect(await snapshot()).toEqual(before);
    });

    test('replaces an organization whose pending admin has the same address', async () => {
        const first = await provision(['ada@acme.com']);

        const second = await provision(
            ['ada@acme.com'],
            first.organizationUuid,
        );

        expect(second.replacedOrganizationUuid).toBe(first.organizationUuid);
        const after = await snapshot();
        expect(after.organizations).toEqual([
            { organization_uuid: second.organizationUuid },
        ]);
        expect(after.users.map((user) => user.user_uuid)).toEqual([
            second.admins[0].userUuid,
        ]);
    });

    test('leaves existing accounts as they were when a later write fails', async () => {
        await createAccount('a-verified@acme.com', true);
        await createAccount('b-unverified@acme.com', false);
        const before = await snapshot();

        await whileInviteLinksFail(async () => {
            await expect(
                provision(['a-verified@acme.com', 'b-unverified@acme.com']),
            ).rejects.toThrow('refuse_new');
        });

        expect(await snapshot()).toEqual(before);
    });

    test('keeps the replacement when every invite email fails', async () => {
        const first = await provision(['ada@acme.com']);
        mailFails = true;

        const second = await provision(
            ['grace@acme.com'],
            first.organizationUuid,
        );

        expect(second.replacedOrganizationUuid).toBe(first.organizationUuid);
        expect(second.admins[0].inviteEmailSent).toBe(false);
        expect((await snapshot()).organizations).toEqual([
            { organization_uuid: second.organizationUuid },
        ]);
    });

    test('keeps no organization when every invite email fails on an empty instance', async () => {
        mailFails = true;

        await expect(provision(['ada@acme.com'])).rejects.toThrow(
            InviteEmailsNotSentError,
        );

        expect((await snapshot()).organizations).toEqual([]);
    });
});
