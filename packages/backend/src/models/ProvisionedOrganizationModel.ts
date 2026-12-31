import {
    AlreadyProcessingError,
    UnexpectedServerError,
} from '@lightdash/common';
import { Knex } from 'knex';
import type { LightdashConfig } from '../config/parseConfig';
import { EmailTableName } from '../database/entities/emails';
import { OrganizationMembershipsTableName } from '../database/entities/organizationMemberships';
import { OrganizationTableName } from '../database/entities/organizations';
import { ProjectTableName } from '../database/entities/projects';
import { ProvisionedOrganizationsTableName } from '../database/entities/provisionedOrganizations';
import { UserTableName } from '../database/entities/users';
import Logger from '../logging/logger';
import type { FeatureFlagModel } from './FeatureFlagModel/FeatureFlagModel';
import { InviteLinkModel } from './InviteLinkModel';
import { OrganizationModel } from './OrganizationModel';
import { UserModel } from './UserModel';

export const UNCLAIMED_ORGANIZATION_MAX_AGE_DAYS = 30;

const FIRST_ORGANIZATION_LOCK_KEY = 'first_organization';

export type FirstOrganizationState =
    | { kind: 'none' }
    | { kind: 'claimed' }
    | { kind: 'unclaimed'; organizationUuid: string; createdAt: Date };

export type UnclaimedRemoval = 'removed' | 'not_unclaimed' | 'not_found';

type CandidateOrganization = {
    organization_id: number;
    organization_uuid: string;
    created_at: Date;
    is_recent: boolean;
};

export type ProvisioningModels = {
    userModel: UserModel;
    inviteLinkModel: InviteLinkModel;
    organizationModel: OrganizationModel;
    provisionedOrganizationModel: ProvisionedOrganizationModel;
};

type ProvisionedOrganizationModelArguments = {
    database: Knex;
    lightdashConfig: LightdashConfig;
    featureFlagModel: FeatureFlagModel;
};

export class ProvisionedOrganizationModel {
    private readonly database: Knex;

    private readonly lightdashConfig: LightdashConfig;

    private readonly featureFlagModel: FeatureFlagModel;

    constructor({
        database,
        lightdashConfig,
        featureFlagModel,
    }: ProvisionedOrganizationModelArguments) {
        this.database = database;
        this.lightdashConfig = lightdashConfig;
        this.featureFlagModel = featureFlagModel;
    }

    /** Runs fn in one transaction, with models that read and write through it. */
    async inTransaction<T>(
        fn: (models: ProvisioningModels) => Promise<T>,
    ): Promise<T> {
        const { lightdashConfig, featureFlagModel } = this;
        return this.database.transaction(
            async (trx) =>
                fn({
                    userModel: new UserModel({
                        database: trx,
                        lightdashConfig,
                        featureFlagModel,
                    }),
                    inviteLinkModel: new InviteLinkModel({
                        database: trx,
                        lightdashConfig,
                    }),
                    organizationModel: new OrganizationModel(
                        trx,
                        lightdashConfig,
                    ),
                    provisionedOrganizationModel:
                        new ProvisionedOrganizationModel({
                            database: trx,
                            lightdashConfig,
                            featureFlagModel,
                        }),
                }),
            // removeUnclaimed's checks must see what committed while it waited.
            { isolationLevel: 'read committed' },
        );
    }

    async record(
        organizationUuid: string,
        provisionerSubject: string,
    ): Promise<void> {
        await this.database(ProvisionedOrganizationsTableName).insert({
            organization_uuid: organizationUuid,
            provisioner_subject: provisionerSubject,
        });
    }

    async recordMember(
        organizationUuid: string,
        userUuid: string,
    ): Promise<void> {
        const updated = await this.database(ProvisionedOrganizationsTableName)
            .where('organization_uuid', organizationUuid)
            .update({
                member_user_uuids: this.database.raw(
                    'array_append(member_user_uuids, ?::uuid)',
                    [userUuid],
                ),
            });
        if (updated !== 1) {
            throw new UnexpectedServerError('The member could not be recorded');
        }
    }

    private static selectOrganizations(db: Knex) {
        return db(OrganizationTableName).select<CandidateOrganization[]>(
            'organization_id',
            'organization_uuid',
            db.raw('created_at::timestamptz AS created_at'),
            db.raw(
                'created_at > now() - make_interval(days => ?) AS is_recent',
                [UNCLAIMED_ORGANIZATION_MAX_AGE_DAYS],
            ),
        );
    }

    /** The members of an unclaimed organization; null unless proven unclaimed. */
    private static async findUnclaimedMembers(
        db: Knex,
        organization: CandidateOrganization,
    ): Promise<string[] | null> {
        if (!organization.is_recent) return null;

        const marker = await db(ProvisionedOrganizationsTableName)
            .where('organization_uuid', organization.organization_uuid)
            .first('member_user_uuids');
        if (!marker) return null;

        const project = await db(ProjectTableName)
            .where('organization_id', organization.organization_id)
            .first('project_id');
        if (project) return null;

        // A one-click invite accept signs in with no sign-in method; it only touches updated_at.
        const members = await db(UserTableName)
            .innerJoin(
                OrganizationMembershipsTableName,
                `${OrganizationMembershipsTableName}.user_id`,
                `${UserTableName}.user_id`,
            )
            .where(
                `${OrganizationMembershipsTableName}.organization_id`,
                organization.organization_id,
            )
            .select<{ user_uuid: string; was_changed: boolean }[]>(
                `${UserTableName}.user_uuid`,
                db.raw('?? IS DISTINCT FROM ?? AS was_changed', [
                    `${UserTableName}.updated_at`,
                    `${UserTableName}.created_at`,
                ]),
            );
        const memberUserUuids = members.map((member) => member.user_uuid);
        // Anyone added, removed or deleted since creation means someone got in.
        const recordedUserUuids = new Set(marker.member_user_uuids);
        if (
            memberUserUuids.length !== recordedUserUuids.size ||
            !memberUserUuids.every((uuid) => recordedUserUuids.has(uuid))
        ) {
            return null;
        }
        const authentication = await UserModel.findIfUsersHaveAuthentication(
            db,
            { userUuids: memberUserUuids },
        );
        if (
            members.some((member) => member.was_changed) ||
            authentication.length !== members.length ||
            authentication.some((user) => user.has_authentication)
        ) {
            return null;
        }

        return memberUserUuids;
    }

    async getFirstOrganizationState(): Promise<FirstOrganizationState> {
        const organizations =
            await ProvisionedOrganizationModel.selectOrganizations(
                this.database,
            ).limit(2);
        if (organizations.length === 0) return { kind: 'none' };
        const [organization] = organizations;
        if (
            organizations.length > 1 ||
            (await ProvisionedOrganizationModel.findUnclaimedMembers(
                this.database,
                organization,
            )) === null
        ) {
            return { kind: 'claimed' };
        }
        return {
            kind: 'unclaimed',
            organizationUuid: organization.organization_uuid,
            createdAt: organization.created_at,
        };
    }

    /** Deletes the named organization only while it is unclaimed. */
    async removeUnclaimed(organizationUuid: string): Promise<UnclaimedRemoval> {
        return this.database.transaction(
            async (trx) => {
                // Blocks new members and projects, which reference this row.
                const [organization] =
                    await ProvisionedOrganizationModel.selectOrganizations(trx)
                        .where('organization_uuid', organizationUuid)
                        .forUpdate();
                if (!organization) return 'not_found';

                // Blocks accepting an invite and adding a sign-in method.
                const lockedUsers = await trx(UserTableName)
                    .whereIn(
                        'user_id',
                        trx(OrganizationMembershipsTableName)
                            .where(
                                'organization_id',
                                organization.organization_id,
                            )
                            .select('user_id'),
                    )
                    .orderBy('user_id')
                    .forUpdate()
                    .select('user_id', 'user_uuid');
                // Blocks verifying an email, which does not touch the user row.
                await trx(EmailTableName)
                    .whereIn(
                        'user_id',
                        lockedUsers.map((user) => user.user_id),
                    )
                    .forUpdate()
                    .select('email_id');

                const memberUserUuids =
                    await ProvisionedOrganizationModel.findUnclaimedMembers(
                        trx,
                        organization,
                    );
                const lockedUserUuids = new Set(
                    lockedUsers.map((user) => user.user_uuid),
                );
                if (
                    memberUserUuids === null ||
                    memberUserUuids.length !== lockedUserUuids.size ||
                    !memberUserUuids.every((uuid) => lockedUserUuids.has(uuid))
                ) {
                    return 'not_unclaimed';
                }

                await trx(UserTableName)
                    .whereIn('user_uuid', memberUserUuids)
                    .delete();
                await trx(OrganizationTableName)
                    .where('organization_uuid', organizationUuid)
                    .delete();
                return 'removed';
            },
            // Each check must see what committed while the locks were awaited.
            { isolationLevel: 'read committed' },
        );
    }

    /** Runs fn while holding one advisory lock; refuses when it is taken. */
    async withFirstOrganizationLock<T>(fn: () => Promise<T>): Promise<T> {
        const connection = await this.database.client.acquireConnection();
        try {
            // Never wait: a waiter would hold a connection the holder may need.
            const result = await connection.query(
                'SELECT pg_try_advisory_lock(hashtext($1)) AS locked',
                [FIRST_ORGANIZATION_LOCK_KEY],
            );
            if (result.rows[0]?.locked !== true) {
                throw new AlreadyProcessingError(
                    'Another organization is being created on this instance',
                );
            }
            try {
                return await fn();
            } finally {
                try {
                    await connection.query(
                        'SELECT pg_advisory_unlock(hashtext($1))',
                        [FIRST_ORGANIZATION_LOCK_KEY],
                    );
                } catch (cause) {
                    Logger.error(
                        'Organization provisioning could not release its lock',
                        { cause },
                    );
                    // The lock ends with its session, so end it; the pool drops the connection.
                    await connection.end().catch(() => undefined);
                }
            }
        } finally {
            await this.database.client.releaseConnection(connection);
        }
    }
}
