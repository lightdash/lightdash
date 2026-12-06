import { FeatureFlags } from '@lightdash/common';
import { randomUUID } from 'node:crypto';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import {
    FeatureFlagOverridesTableName,
    FeatureFlagsTableName,
} from '../../database/entities/featureFlags';
import { OrganizationTableName } from '../../database/entities/organizations';
import { UserTableName } from '../../database/entities/users';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../testing/migratedDatabase';
import { FeatureFlagModel } from './FeatureFlagModel';

vi.mock('../../config/lightdashConfig', async () => ({
    lightdashConfig: (await import('../../config/lightdashConfig.mock'))
        .lightdashConfigMock,
}));

describe('FeatureFlagModel database resolution (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let model: FeatureFlagModel;
    let organizationUuid: string;
    let otherOrganizationUuid: string;
    let userUuid: string;
    let otherUserUuid: string;

    const createFlag = async (defaultEnabled: boolean | null) => {
        const flagId = `test-flag-${randomUUID()}`;
        await migrated
            .database(FeatureFlagsTableName)
            .insert({ flag_id: flagId, default_enabled: defaultEnabled });
        return flagId;
    };

    const overrideForUser = (flagId: string, uuid: string, enabled: boolean) =>
        migrated
            .database(FeatureFlagOverridesTableName)
            .insert({ flag_id: flagId, user_uuid: uuid, enabled });

    const overrideForOrganization = (
        flagId: string,
        uuid: string,
        enabled: boolean,
    ) =>
        migrated
            .database(FeatureFlagOverridesTableName)
            .insert({ flag_id: flagId, organization_uuid: uuid, enabled });

    const isEnabled = async (
        featureFlagId: string,
        user?: { userUuid?: string; organizationUuid: string },
    ) => (await model.get({ featureFlagId, user })).enabled;

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 2 });
        model = new FeatureFlagModel({
            database: migrated.database,
            lightdashConfig: lightdashConfigMock,
        });
        const organizations = await migrated
            .database(OrganizationTableName)
            .insert([
                { organization_name: 'Flag org' },
                { organization_name: 'Other flag org' },
            ])
            .returning('organization_uuid');
        [organizationUuid, otherOrganizationUuid] = organizations.map(
            (organization) => organization.organization_uuid,
        );
        const users = await migrated
            .database(UserTableName)
            .insert(
                ['One', 'Two'].map((lastName) => ({
                    first_name: 'Flag',
                    last_name: lastName,
                    is_marketing_opted_in: false,
                    is_tracking_anonymized: false,
                    is_setup_complete: true,
                    is_active: true,
                })),
            )
            .returning('user_uuid');
        [userUuid, otherUserUuid] = users.map((user) => user.user_uuid);
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test('a flag with no row is off', async () => {
        await expect(
            isEnabled(`missing-${randomUUID()}`, {
                userUuid,
                organizationUuid,
            }),
        ).resolves.toBe(false);
    });

    test('a flag with no overrides follows its default', async () => {
        const on = await createFlag(true);
        const off = await createFlag(false);
        const noOpinion = await createFlag(null);
        const user = { userUuid, organizationUuid };

        await expect(isEnabled(on, user)).resolves.toBe(true);
        await expect(isEnabled(off, user)).resolves.toBe(false);
        await expect(isEnabled(noOpinion, user)).resolves.toBe(false);
        await expect(isEnabled(on)).resolves.toBe(true);
    });

    test('an organization override beats the default, for that organization only', async () => {
        const flagId = await createFlag(false);
        await overrideForOrganization(flagId, organizationUuid, true);

        await expect(
            isEnabled(flagId, { userUuid, organizationUuid }),
        ).resolves.toBe(true);
        await expect(isEnabled(flagId, { organizationUuid })).resolves.toBe(
            true,
        );
        await expect(
            isEnabled(flagId, {
                userUuid,
                organizationUuid: otherOrganizationUuid,
            }),
        ).resolves.toBe(false);
    });

    test('a user override beats the organization override, for that user only', async () => {
        const flagId = await createFlag(true);
        await overrideForOrganization(flagId, organizationUuid, true);
        await overrideForUser(flagId, userUuid, false);

        await expect(
            isEnabled(flagId, { userUuid, organizationUuid }),
        ).resolves.toBe(false);
        await expect(
            isEnabled(flagId, { userUuid: otherUserUuid, organizationUuid }),
        ).resolves.toBe(true);
    });

    test('an override that turns a flag off beats a default of on', async () => {
        const flagId = await createFlag(true);
        await overrideForOrganization(flagId, organizationUuid, false);

        await expect(
            isEnabled(flagId, { userUuid, organizationUuid }),
        ).resolves.toBe(false);
    });

    test('a user override does not count as the organization override', async () => {
        const flagId = await createFlag(false);
        await migrated.database(FeatureFlagOverridesTableName).insert({
            flag_id: flagId,
            user_uuid: userUuid,
            organization_uuid: organizationUuid,
            enabled: true,
        });

        await expect(
            isEnabled(flagId, { userUuid: otherUserUuid, organizationUuid }),
        ).resolves.toBe(false);
        await expect(isEnabled(flagId, { organizationUuid })).resolves.toBe(
            false,
        );
    });

    test('an embed account with a non-uuid user id still gets the organization override', async () => {
        const flagId = await createFlag(false);
        await overrideForOrganization(flagId, organizationUuid, true);

        await expect(
            isEnabled(flagId, {
                userUuid: 'external-id-that-is-not-a-uuid',
                organizationUuid,
            }),
        ).resolves.toBe(true);
    });

    test('an organization-only flag ignores a user override', async () => {
        await migrated
            .database(FeatureFlagsTableName)
            .insert({
                flag_id: FeatureFlags.MobileAppAccess,
                default_enabled: null,
            })
            .onConflict('flag_id')
            .ignore();
        await overrideForOrganization(
            FeatureFlags.MobileAppAccess,
            organizationUuid,
            false,
        );
        await overrideForUser(FeatureFlags.MobileAppAccess, userUuid, true);

        await expect(
            isEnabled(FeatureFlags.MobileAppAccess, {
                userUuid,
                organizationUuid,
            }),
        ).resolves.toBe(false);
        // Mobile app access is on until an organization turns it off.
        await expect(
            isEnabled(FeatureFlags.MobileAppAccess, {
                userUuid,
                organizationUuid: otherOrganizationUuid,
            }),
        ).resolves.toBe(true);
    });
});
