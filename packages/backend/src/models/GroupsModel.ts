import {
    AlreadyExistsError,
    CreateGroup,
    getErrorMessage,
    Group,
    GroupMember,
    GroupMembership,
    GroupSort,
    GroupWithMembers,
    isSystemRole,
    NotFoundError,
    ParameterError,
    ProjectGroupAccess,
    ProjectMemberRole,
    PromotionAction,
    UnexpectedDatabaseError,
    UpdateGroupWithMembers,
    type KnexPaginateArgs,
    type KnexPaginatedData,
} from '@lightdash/common';
import { difference, uniq } from 'es-toolkit/compat';
import { Knex } from 'knex';
import { DatabaseError } from 'pg';
import { DbEmail, EmailTableName } from '../database/entities/emails';
import {
    DbGroupMembership,
    GroupMembershipTableName,
} from '../database/entities/groupMemberships';
import { DbGroup, GroupTableName } from '../database/entities/groups';
import { OrganizationMembershipsTableName } from '../database/entities/organizationMemberships';
import {
    OrganizationTableName,
    type DbOrganization,
} from '../database/entities/organizations';
import {
    DBProjectGroupAccess,
    ProjectGroupAccessTableName,
    UpdateDBProjectGroupAccess,
} from '../database/entities/projectGroupAccess';
import { DbUser, UserTableName } from '../database/entities/users';
import KnexPaginate from '../database/pagination';
import { clearGroupExtraRoles } from './roleSetUtils';
import { getColumnMatchRegexQuery } from './SearchModel/utils/search';

export class GroupsModel {
    database: Knex;

    constructor(args: { database: Knex }) {
        this.database = args.database;
    }

    static async addGroupMembers(
        trx: Knex,
        groupUuid: string,
        memberUuids: string[],
    ): Promise<GroupMembership[]> {
        // Check if the group exists
        const group = await trx('groups')
            .where('group_uuid', groupUuid)
            .first('group_uuid', 'organization_id');
        if (group === undefined) {
            throw new NotFoundError(`No group found`);
        }

        // Check what members exist and are part of the organization.
        // Internal user records (service accounts etc.) are not eligible
        // for human group membership.
        const users = await trx('users')
            .innerJoin(
                'organization_memberships',
                'users.user_id',
                'organization_memberships.user_id',
            )
            .where(
                'organization_memberships.organization_id',
                group.organization_id,
            )
            .where('users.is_internal', false)
            .whereIn('user_uuid', memberUuids)
            .select('users.user_id', 'user_uuid');

        if (users.length === 0) {
            return [];
        }

        const membershipsToAdd = users.map((user) => ({
            group_uuid: groupUuid,
            user_id: user.user_id,
            organization_id: group.organization_id,
        }));

        // Add members to the group
        const membershipsAdded = await trx('group_memberships')
            .insert(membershipsToAdd)
            .onConflict()
            .ignore()
            .returning('*');

        // Return the added memberships
        return membershipsAdded.reduce<GroupMembership[]>((acc, membership) => {
            const user = users.find((u) => u.user_id === membership.user_id);
            if (user) {
                acc.push({
                    groupUuid: membership.group_uuid,
                    userUuid: user.user_uuid,
                });
            }
            return acc;
        }, []);
    }

    async find(
        filters: {
            organizationUuid: string;
            searchQuery?: string; // will fuzzy search on name
            name?: string; // will exact match on name
            sort?: GroupSort;
        },
        paginateArgs?: KnexPaginateArgs,
        { trx = this.database }: { trx?: Knex } = {},
    ): Promise<KnexPaginatedData<Group[]>> {
        let query = trx('groups')
            .innerJoin(
                'organizations',
                'groups.organization_id',
                'organizations.organization_id',
            )
            .select<(DbGroup & Pick<DbOrganization, 'organization_uuid'>)[]>(
                'groups.*',
                'organizations.organization_uuid',
            );

        // Exact match for organization UUID
        if (filters.organizationUuid) {
            query = query.where(
                'organizations.organization_uuid',
                filters.organizationUuid,
            );
        }

        // Exact match for name
        if (filters.name) {
            query = query.where('groups.name', filters.name);
        }

        // Fuzzy search using regex if searchQuery is provided
        if (filters.searchQuery) {
            query = getColumnMatchRegexQuery(query, filters.searchQuery, [
                'name',
            ]);
        }

        if (filters.sort) {
            const direction =
                filters.sort.sortDirection === 'desc' ? 'desc' : 'asc';
            query = query.orderByRaw(
                `lower(??) ${direction}, ?? ${direction}`,
                ['groups.name', 'groups.group_uuid'],
            );
        }

        const { pagination, data } = await KnexPaginate.paginate(
            query,
            paginateArgs,
        );

        return {
            pagination,
            data: data.map((group) => ({
                uuid: group.group_uuid,
                name: group.name,
                createdAt: group.created_at,
                createdByUserUuid: group.created_by_user_uuid,
                updatedAt: group.updated_at,
                updatedByUserUuid: group.updated_by_user_uuid,
                organizationUuid: group.organization_uuid,
            })),
        };
    }

    async findGroupMembers(
        filters: {
            organizationUuid?: string;
            groupUuids?: string[];
        },
        options?: {
            paginateArgs?: KnexPaginateArgs;
        },
    ): Promise<KnexPaginatedData<Array<GroupMember & GroupMembership>>> {
        const membersQuery = this.database
            .from(GroupMembershipTableName)
            .innerJoin(
                UserTableName,
                `${GroupMembershipTableName}.user_id`,
                `${UserTableName}.user_id`,
            )
            .innerJoin(
                EmailTableName,
                `${UserTableName}.user_id`,
                `${EmailTableName}.user_id`,
            )
            .andWhere(`${EmailTableName}.is_primary`, true)
            .select<
                Array<
                    Pick<DbGroupMembership, 'group_uuid'> &
                        Pick<DbUser, 'user_uuid' | 'first_name' | 'last_name'> &
                        Pick<DbEmail, 'email'>
                >
            >(
                `${GroupMembershipTableName}.group_uuid`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${EmailTableName}.email`,
            );

        if (filters.organizationUuid) {
            void membersQuery
                .innerJoin(
                    OrganizationTableName,
                    `${GroupMembershipTableName}.organization_id`,
                    `${OrganizationTableName}.organization_id`,
                )
                .where(
                    `${OrganizationTableName}.organization_uuid`,
                    filters.organizationUuid,
                );
        }

        if (filters.groupUuids && filters.groupUuids.length > 0) {
            void membersQuery.whereIn(
                `${GroupMembershipTableName}.group_uuid`,
                filters.groupUuids,
            );
        }

        const { pagination, data } = await KnexPaginate.paginate(
            membersQuery,
            options?.paginateArgs,
        );
        return {
            pagination,
            data: data.map((row) => ({
                groupUuid: row.group_uuid,
                userUuid: row.user_uuid,
                email: row.email,
                firstName: row.first_name,
                lastName: row.last_name,
            })),
        };
    }

    async findUserInGroups(
        filters: {
            userUuid: string;
            organizationUuid: string;
            groupUuids?: string[];
        },
        { trx = this.database }: { trx?: Knex } = {},
    ): Promise<GroupMembership[]> {
        const query = trx(GroupMembershipTableName)
            .innerJoin(
                UserTableName,
                `${GroupMembershipTableName}.user_id`,
                `${UserTableName}.user_id`,
            )
            .where(`${UserTableName}.user_uuid`, filters.userUuid);

        if (filters.organizationUuid) {
            void query
                .innerJoin(
                    OrganizationTableName,
                    `${GroupMembershipTableName}.organization_id`,
                    `${OrganizationTableName}.organization_id`,
                )
                .where(
                    `${OrganizationTableName}.organization_uuid`,
                    filters.organizationUuid,
                );
        }

        if (filters.groupUuids && filters.groupUuids.length > 0) {
            void query.whereIn(
                `${GroupMembershipTableName}.group_uuid`,
                filters.groupUuids,
            );
        }

        const rows = await query.forShare();
        return rows.map((row) => ({
            groupUuid: row.group_uuid,
            userUuid: row.user_uuid,
        }));
    }

    async findUserGroups(filters: {
        userUuid: string;
        organizationUuid: string;
    }): Promise<Pick<Group, 'uuid' | 'name'>[]> {
        const rows = await this.database(GroupMembershipTableName)
            .innerJoin(
                UserTableName,
                `${GroupMembershipTableName}.user_id`,
                `${UserTableName}.user_id`,
            )
            .innerJoin(
                GroupTableName,
                `${GroupMembershipTableName}.group_uuid`,
                `${GroupTableName}.group_uuid`,
            )
            .innerJoin(
                OrganizationTableName,
                `${GroupTableName}.organization_id`,
                `${OrganizationTableName}.organization_id`,
            )
            .where(`${UserTableName}.user_uuid`, filters.userUuid)
            .where(
                `${OrganizationTableName}.organization_uuid`,
                filters.organizationUuid,
            )
            .select<Pick<DbGroup, 'group_uuid' | 'name'>[]>(
                `${GroupTableName}.group_uuid`,
                `${GroupTableName}.name`,
            )
            .orderBy(`${GroupTableName}.name`);

        return rows.map((row) => ({
            uuid: row.group_uuid,
            name: row.name,
        }));
    }

    async createGroup({
        organizationUuid,
        createdByUserUuid,
        createGroup,
    }: {
        organizationUuid: string;
        createdByUserUuid: string | null;
        createGroup: CreateGroup;
    }): Promise<GroupWithMembers> {
        const groupUuid = await this.database.transaction(async (trx) => {
            try {
                const results = await trx.raw<{
                    rows: { created_at: Date; group_uuid: string }[];
                }>(
                    `
                    INSERT INTO groups (name, created_by_user_uuid, organization_id)
                    SELECT ?, ?, organization_id
                    FROM organizations
                    WHERE organization_uuid = ? RETURNING group_uuid, groups.created_at
                `,
                    [
                        createGroup.name.trim(),
                        createdByUserUuid,
                        organizationUuid,
                    ],
                );

                const [row] = results.rows;
                if (row === undefined) {
                    throw new UnexpectedDatabaseError(`Failed to create group`);
                }

                if (createGroup.members && createGroup.members.length > 0) {
                    await GroupsModel.addGroupMembers(
                        trx,
                        row.group_uuid,
                        createGroup.members.map((m) => m.userUuid),
                    );
                }
                return row.group_uuid;
            } catch (error) {
                // Unique violation in PostgreSQL
                if (error instanceof DatabaseError && error.code === '23505') {
                    throw new AlreadyExistsError(`Group name already exists`);
                }
                throw error; // Re-throw other errors
            }
        });

        return this.getGroupWithMembers(groupUuid);
    }

    async getGroup(groupUuid: string): Promise<Group> {
        return GroupsModel.fetchGroup(this.database, groupUuid);
    }

    private static async fetchGroup(
        db: Knex,
        groupUuid: string,
    ): Promise<Group> {
        const [group] = await db('groups')
            .innerJoin(
                'organizations',
                'groups.organization_id',
                'organizations.organization_id',
            )
            .where('group_uuid', groupUuid)
            .select<(DbGroup & Pick<DbOrganization, 'organization_uuid'>)[]>(
                'groups.*',
                'organizations.organization_uuid',
            );
        if (group === undefined) {
            throw new NotFoundError(`No group found`);
        }
        return {
            uuid: group.group_uuid,
            name: group.name,
            createdAt: group.created_at,
            createdByUserUuid: group.created_by_user_uuid,
            updatedAt: group.updated_at,
            updatedByUserUuid: group.updated_by_user_uuid,
            organizationUuid: group.organization_uuid,
        };
    }

    async getGroupWithMembers(
        groupUuid: string,
        includeMembers?: number,
        offset?: number,
    ): Promise<GroupWithMembers> {
        return GroupsModel.fetchGroupWithMembers(
            this.database,
            groupUuid,
            includeMembers,
            offset,
        );
    }

    private static async fetchGroupWithMembers(
        db: Knex,
        groupUuid: string,
        includeMembers?: number,
        offset?: number,
    ): Promise<GroupWithMembers> {
        const group = await GroupsModel.fetchGroup(db, groupUuid);

        const membersQuery = db
            .from(GroupMembershipTableName)
            .innerJoin(
                UserTableName,
                `${GroupMembershipTableName}.user_id`,
                `${UserTableName}.user_id`,
            )
            .innerJoin(
                EmailTableName,
                `${UserTableName}.user_id`,
                `${EmailTableName}.user_id`,
            )
            .innerJoin(
                OrganizationTableName,
                `${GroupMembershipTableName}.organization_id`,
                `${OrganizationTableName}.organization_id`,
            )
            .where(`${GroupMembershipTableName}.group_uuid`, groupUuid)
            .andWhere(`${EmailTableName}.is_primary`, true);

        const memberProfilesQuery = membersQuery.clone();

        if (includeMembers !== undefined) {
            void memberProfilesQuery.limit(includeMembers);
        }

        if (offset !== undefined) {
            void memberProfilesQuery.offset(offset);
        }

        const memberProfiles = await memberProfilesQuery.select(
            `${UserTableName}.user_uuid`,
            `${UserTableName}.first_name`,
            `${UserTableName}.last_name`,
            `${EmailTableName}.email`,
        );

        const memberUuids = await membersQuery.select(
            db.raw(`ARRAY_AGG(${UserTableName}.user_uuid) as member_uuids`),
        );

        return {
            ...group,
            members: memberProfiles.map((row) => ({
                userUuid: row.user_uuid,
                email: row.email,
                firstName: row.first_name,
                lastName: row.last_name,
            })),
            memberUuids: memberUuids?.[0]?.member_uuids ?? [],
        };
    }

    async deleteGroup(groupUuid: string): Promise<void> {
        await this.database('groups').where('group_uuid', groupUuid).del();
    }

    async addGroupMembers(
        groupUuid: string,
        memberUuids: string[],
    ): Promise<GroupMembership[]> {
        return GroupsModel.addGroupMembers(
            this.database,
            groupUuid,
            memberUuids,
        );
    }

    async removeGroupMember(member: GroupMembership): Promise<boolean> {
        const deletedRows = await this.database(GroupMembershipTableName)
            .innerJoin(
                UserTableName,
                `${GroupMembershipTableName}.user_id`,
                `${UserTableName}.user_id`,
            )
            .where('group_uuid', member.groupUuid)
            .andWhere(`${UserTableName}.user_uuid`, member.userUuid)
            .del()
            .returning('*');
        return deletedRows.length > 0;
    }

    async removeUserFromAllGroups({
        userUuid,
        organizationUuid,
    }: {
        userUuid: string;
        organizationUuid: string;
    }): Promise<number> {
        // Delete all group memberships for a given user under a specific organization
        return this.database(GroupMembershipTableName)
            .innerJoin(
                UserTableName,
                `${GroupMembershipTableName}.user_id`,
                `${UserTableName}.user_id`,
            )
            .innerJoin(
                OrganizationTableName,
                `${GroupMembershipTableName}.organization_id`,
                `${OrganizationTableName}.organization_id`,
            )
            .where(`${UserTableName}.user_uuid`, userUuid)
            .andWhere(
                `${OrganizationTableName}.organization_uuid`,
                organizationUuid,
            )
            .del();
    }

    /**
     * Locks the group row, then builds the update from the group's current state,
     * so concurrent updates to the same group are applied one after another.
     */
    async updateGroup({
        updatedByUserUuid,
        groupUuid,
        buildUpdate,
    }: {
        updatedByUserUuid: string | null;
        groupUuid: string;
        buildUpdate: (current: GroupWithMembers) => UpdateGroupWithMembers;
    }): Promise<{ before: GroupWithMembers; after: GroupWithMembers }> {
        return this.database.transaction(async (trx) => {
            const lockedGroup = await trx(GroupTableName)
                .where('group_uuid', groupUuid)
                .first<Pick<DbGroup, 'group_uuid'> | undefined>('group_uuid')
                .forUpdate();
            if (lockedGroup === undefined) {
                throw new NotFoundError(`No group found`);
            }
            const current = await GroupsModel.fetchGroupWithMembers(
                trx,
                groupUuid,
            );
            const update = buildUpdate(current);

            if (update.name) {
                try {
                    await trx(GroupTableName)
                        .update({
                            name: update.name.trim(),
                            updated_at: new Date(),
                            updated_by_user_uuid: updatedByUserUuid,
                        })
                        .where('group_uuid', groupUuid);
                } catch (error) {
                    // Unique violation in PostgreSQL
                    if (
                        error instanceof DatabaseError &&
                        error.code === '23505'
                    ) {
                        throw new AlreadyExistsError(
                            `Group name already exists`,
                        );
                    }
                    throw new UnexpectedDatabaseError(getErrorMessage(error));
                }
            }

            if (update.members !== undefined) {
                const desiredMemberUuids = uniq(
                    update.members.map((member) => member.userUuid),
                );
                const memberUuidsToAdd = difference(
                    desiredMemberUuids,
                    current.memberUuids,
                );
                const memberUuidsToRemove = difference(
                    current.memberUuids,
                    desiredMemberUuids,
                );
                if (memberUuidsToAdd.length > 0) {
                    const newMembers = await trx
                        .select([
                            'groups.group_uuid',
                            'users.user_uuid',
                            'users.user_id',
                            'organization_memberships.organization_id',
                        ])
                        .from('groups')
                        .innerJoin(
                            'organization_memberships',
                            'groups.organization_id',
                            'organization_memberships.organization_id',
                        )
                        .innerJoin(
                            'users',
                            'organization_memberships.user_id',
                            'users.user_id',
                        )
                        .whereIn('users.user_uuid', memberUuidsToAdd)
                        .andWhere('groups.group_uuid', groupUuid);

                    if (newMembers.length !== memberUuidsToAdd.length) {
                        const invalidUserUuids = difference(
                            memberUuidsToAdd,
                            newMembers.map((member) => member.user_uuid),
                        ).join(', ');
                        throw new ParameterError(
                            `Some provided user UUIDs are invalid: ${invalidUserUuids}`,
                        );
                    }

                    await trx('group_memberships')
                        .insert(
                            newMembers.map(
                                ({ user_uuid: _userUuid, ...member }) => member,
                            ),
                        )
                        .onConflict()
                        .ignore();
                }
                if (memberUuidsToRemove.length > 0) {
                    await trx('group_memberships')
                        .innerJoin(
                            'users',
                            'group_memberships.user_id',
                            'users.user_id',
                        )
                        .where('group_uuid', groupUuid)
                        .whereIn('users.user_uuid', memberUuidsToRemove)
                        .del();
                }
            }
            const after = await GroupsModel.fetchGroupWithMembers(
                trx,
                groupUuid,
                10000,
            );
            return { before: current, after };
        });
    }

    async upsertGroupAsCode({
        organizationUuid,
        name,
        memberEmails,
        actorUserUuid,
    }: {
        organizationUuid: string;
        name: string;
        memberEmails: string[];
        actorUserUuid: string;
    }): Promise<{
        action:
            | PromotionAction.CREATE
            | PromotionAction.UPDATE
            | PromotionAction.NO_CHANGES;
        groupUuid: string;
    }> {
        return this.database.transaction(async (trx) => {
            const organization = await trx(OrganizationTableName)
                .where('organization_uuid', organizationUuid)
                .first('organization_id');
            if (!organization) {
                throw new NotFoundError('Cannot find organization');
            }

            const normalizedEmails = memberEmails.map((email) =>
                email.toLowerCase(),
            );
            const members =
                normalizedEmails.length === 0
                    ? []
                    : await trx(UserTableName)
                          .innerJoin(
                              OrganizationMembershipsTableName,
                              `${UserTableName}.user_id`,
                              `${OrganizationMembershipsTableName}.user_id`,
                          )
                          .innerJoin(
                              EmailTableName,
                              `${UserTableName}.user_id`,
                              `${EmailTableName}.user_id`,
                          )
                          .where(
                              `${OrganizationMembershipsTableName}.organization_id`,
                              organization.organization_id,
                          )
                          .where(`${UserTableName}.is_internal`, false)
                          .where(`${EmailTableName}.is_primary`, true)
                          .whereRaw(`LOWER(??) = ANY(?::text[])`, [
                              `${EmailTableName}.email`,
                              normalizedEmails,
                          ])
                          .select<
                              Array<
                                  Pick<DbUser, 'user_id'> &
                                      Pick<DbEmail, 'email'>
                              >
                          >(
                              `${UserTableName}.user_id`,
                              `${EmailTableName}.email`,
                          );

            const resolvedEmails = new Set(
                members.map((member) => member.email.toLowerCase()),
            );
            const unresolvedEmails = normalizedEmails.filter(
                (email) => !resolvedEmails.has(email),
            );
            if (unresolvedEmails.length > 0) {
                throw new ParameterError(
                    `Users are not members of this organization: ${unresolvedEmails.join(', ')}`,
                );
            }

            const existingGroup = await trx(GroupTableName)
                .where({
                    organization_id: organization.organization_id,
                    name,
                })
                .first<Pick<DbGroup, 'group_uuid'>>('group_uuid')
                .forUpdate();

            if (!existingGroup) {
                const [createdGroup] = await trx(GroupTableName)
                    .insert({
                        organization_id: organization.organization_id,
                        name,
                        created_by_user_uuid: actorUserUuid,
                        updated_by_user_uuid: actorUserUuid,
                    })
                    .returning<Pick<DbGroup, 'group_uuid'>[]>('group_uuid');
                if (!createdGroup) {
                    throw new UnexpectedDatabaseError('Failed to create group');
                }
                if (members.length > 0) {
                    await trx(GroupMembershipTableName).insert(
                        members.map((member) => ({
                            group_uuid: createdGroup.group_uuid,
                            user_id: member.user_id,
                            organization_id: organization.organization_id,
                        })),
                    );
                }
                return {
                    action: PromotionAction.CREATE,
                    groupUuid: createdGroup.group_uuid,
                };
            }

            const existingMemberships = await trx(GroupMembershipTableName)
                .where('group_uuid', existingGroup.group_uuid)
                .select<Pick<DbGroupMembership, 'user_id'>[]>('user_id');
            const existingUserIds = existingMemberships
                .map((membership) => membership.user_id)
                .sort((left, right) => left - right);
            const desiredUserIds = members
                .map((member) => member.user_id)
                .sort((left, right) => left - right);
            const membershipChanged =
                existingUserIds.length !== desiredUserIds.length ||
                existingUserIds.some(
                    (userId, index) => userId !== desiredUserIds[index],
                );

            if (!membershipChanged) {
                return {
                    action: PromotionAction.NO_CHANGES,
                    groupUuid: existingGroup.group_uuid,
                };
            }

            await trx(GroupMembershipTableName)
                .where('group_uuid', existingGroup.group_uuid)
                .delete();
            if (members.length > 0) {
                await trx(GroupMembershipTableName).insert(
                    members.map((member) => ({
                        group_uuid: existingGroup.group_uuid,
                        user_id: member.user_id,
                        organization_id: organization.organization_id,
                    })),
                );
            }
            await trx(GroupTableName)
                .where('group_uuid', existingGroup.group_uuid)
                .update({
                    updated_at: new Date(),
                    updated_by_user_uuid: actorUserUuid,
                });

            return {
                action: PromotionAction.UPDATE,
                groupUuid: existingGroup.group_uuid,
            };
        });
    }

    async addProjectAccess({
        groupUuid,
        projectUuid,
        role,
    }: ProjectGroupAccess): Promise<DBProjectGroupAccess> {
        const query = this.database(ProjectGroupAccessTableName)
            .insert({
                group_uuid: groupUuid,
                project_uuid: projectUuid,
                ...(isSystemRole(role)
                    ? { role }
                    : {
                          role: ProjectMemberRole.VIEWER,
                          role_uuid: role,
                      }),
            })
            .onConflict()
            .ignore()
            .returning('*');

        const rows = await query;

        if (rows.length === 0) {
            throw new UnexpectedDatabaseError(`Failed to add project access`);
        }

        const [row] = rows;
        return row;
    }

    async removeProjectAccess({
        projectUuid,
        groupUuid,
    }: Pick<
        ProjectGroupAccess,
        'groupUuid' | 'projectUuid'
    >): Promise<boolean> {
        const query = this.database(ProjectGroupAccessTableName)
            .delete()
            .where('project_uuid', projectUuid)
            .andWhere('group_uuid', groupUuid)
            .returning('*');

        const rows = await query;

        return rows.length > 0;
    }

    async updateProjectAccess(
        {
            projectUuid,
            groupUuid,
        }: Pick<ProjectGroupAccess, 'groupUuid' | 'projectUuid'>,
        updateAttributes: UpdateDBProjectGroupAccess,
    ): Promise<DBProjectGroupAccess> {
        const updateFields: UpdateDBProjectGroupAccess = {
            role: updateAttributes.role,
            ...(updateAttributes.role_uuid !== undefined
                ? { role_uuid: updateAttributes.role_uuid }
                : {}),
        };

        const rows = await this.database.transaction(async (trx) => {
            const updated = await trx(ProjectGroupAccessTableName)
                .update(updateFields)
                .where('project_uuid', projectUuid)
                .andWhere('group_uuid', groupUuid)
                .returning('*');
            // A singular write replaces the whole role set, so extras go too.
            await clearGroupExtraRoles(trx, projectUuid, groupUuid);
            return updated;
        });

        if (rows.length === 0) {
            throw new UnexpectedDatabaseError(
                `Failed to update project access`,
            );
        }

        const [row] = rows;
        return row;
    }

    async addUserToGroupsIfExist({
        userUuid,
        groups,
        organizationUuid,
    }: {
        userUuid: string;
        groups: string[];
        organizationUuid: string;
    }): Promise<string[]> {
        const organization = await this.database('organizations')
            .where('organization_uuid', organizationUuid)
            .first('organization_id');
        if (!organization) {
            throw new NotFoundError('Cannot find organization');
        }

        const existingGroups = await this.database('groups')
            .whereIn('name', groups)
            .andWhere('organization_id', organization.organization_id)
            .select('group_uuid', 'organization_id');

        if (existingGroups.length === 0) {
            return [];
        }

        const userIdToInsert = (
            await this.database('users')
                .where('user_uuid', userUuid)
                .where('is_internal', false)
                .first('user_id')
        )?.user_id;
        if (!userIdToInsert) {
            throw new NotFoundError('Cannot find user');
        }

        const insertData = existingGroups.map((group) => ({
            group_uuid: group.group_uuid,
            user_id: userIdToInsert,
            organization_id: organization.organization_id,
        }));

        const groupsUpdated = await this.database('group_memberships')
            .insert(insertData)
            .onConflict()
            .ignore()
            .returning('group_uuid');
        return uniq(groupsUpdated.map((row) => row.group_uuid));
    }
}
