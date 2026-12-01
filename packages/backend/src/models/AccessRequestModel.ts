import {
    AccessRequest,
    AccessRequestResourceType,
    AccessRequestStatus,
    ManagedGroupMember,
    RequestableGroup,
} from '@lightdash/common';
import { Knex } from 'knex';

type AccessRequestModelArguments = {
    database: Knex;
};

export type AccessRequestSpace = {
    spaceUuid: string;
    name: string;
    projectUuid: string;
    organizationUuid: string;
    allowAccessRequests: boolean;
};

export type AccessRequestGroup = {
    groupUuid: string;
    name: string;
    organizationUuid: string;
    allowJoinRequests: boolean;
};

const REQUEST_SELECT = `
    SELECT
        ar.access_request_uuid,
        ar.resource_type,
        ar.resource_uuid,
        ar.status,
        ar.requested_by_user_uuid,
        ar.created_at,
        u.first_name,
        u.last_name,
        e.email,
        COALESCE(s.name, g.name) AS resource_name,
        p.project_uuid
    FROM access_requests ar
    INNER JOIN users u ON u.user_uuid = ar.requested_by_user_uuid
    LEFT JOIN emails e ON e.user_id = u.user_id AND e.is_primary
    LEFT JOIN spaces s ON ar.resource_type = 'space' AND s.space_uuid = ar.resource_uuid
    LEFT JOIN projects p ON p.project_id = s.project_id
    LEFT JOIN groups g ON ar.resource_type = 'group' AND g.group_uuid = ar.resource_uuid
`;

type DbAccessRequestRow = {
    access_request_uuid: string;
    resource_type: AccessRequestResourceType;
    resource_uuid: string;
    status: AccessRequestStatus;
    requested_by_user_uuid: string;
    created_at: Date;
    first_name: string;
    last_name: string;
    email: string | null;
    resource_name: string | null;
    project_uuid: string | null;
};

const toAccessRequest = (row: DbAccessRequestRow): AccessRequest => ({
    accessRequestUuid: row.access_request_uuid,
    resourceType: row.resource_type,
    resourceUuid: row.resource_uuid,
    resourceName: row.resource_name ?? '',
    projectUuid: row.project_uuid,
    status: row.status,
    requestedByUserUuid: row.requested_by_user_uuid,
    requestedByName: `${row.first_name} ${row.last_name}`.trim(),
    requestedByEmail: row.email,
    createdAt: row.created_at,
});

/**
 * Spike: request-and-approve access for spaces and groups.
 * Raw SQL on purpose, so the spike does not touch the existing space and group models.
 */
export class AccessRequestModel {
    private readonly database: Knex;

    constructor(args: AccessRequestModelArguments) {
        this.database = args.database;
    }

    async findSpace(
        spaceUuid: string,
    ): Promise<AccessRequestSpace | undefined> {
        const { rows } = await this.database.raw(
            `SELECT s.space_uuid, s.name, s.allow_access_requests, p.project_uuid, o.organization_uuid
             FROM spaces s
             INNER JOIN projects p ON p.project_id = s.project_id
             INNER JOIN organizations o ON o.organization_id = p.organization_id
             WHERE s.space_uuid = ? AND s.deleted_at IS NULL`,
            [spaceUuid],
        );
        if (rows.length === 0) return undefined;
        return {
            spaceUuid: rows[0].space_uuid,
            name: rows[0].name,
            projectUuid: rows[0].project_uuid,
            organizationUuid: rows[0].organization_uuid,
            allowAccessRequests: rows[0].allow_access_requests,
        };
    }

    /** Spaces in a project that have opted in to access requests */
    async listRequestableSpaces(
        organizationUuid: string,
        projectUuid: string,
    ): Promise<Array<{ spaceUuid: string; name: string }>> {
        const { rows } = await this.database.raw(
            `SELECT s.space_uuid, s.name
             FROM spaces s
             INNER JOIN projects p ON p.project_id = s.project_id
             INNER JOIN organizations o ON o.organization_id = p.organization_id
             WHERE p.project_uuid = ? AND o.organization_uuid = ?
               AND s.allow_access_requests AND s.deleted_at IS NULL
             ORDER BY s.name`,
            [projectUuid, organizationUuid],
        );
        return rows.map((row: { space_uuid: string; name: string }) => ({
            spaceUuid: row.space_uuid,
            name: row.name,
        }));
    }

    async setSpaceAllowAccessRequests(
        spaceUuid: string,
        allow: boolean,
    ): Promise<void> {
        await this.database.raw(
            'UPDATE spaces SET allow_access_requests = ? WHERE space_uuid = ?',
            [allow, spaceUuid],
        );
    }

    async getSpaceAdminUserUuids(spaceUuid: string): Promise<string[]> {
        const { rows } = await this.database.raw(
            `SELECT user_uuid FROM space_user_access WHERE space_uuid = ? AND space_role = 'admin'`,
            [spaceUuid],
        );
        return rows.map((row: { user_uuid: string }) => row.user_uuid);
    }

    async getOrganizationAdminUserUuids(
        organizationUuid: string,
    ): Promise<string[]> {
        const { rows } = await this.database.raw(
            `SELECT u.user_uuid
             FROM organization_memberships om
             INNER JOIN organizations o ON o.organization_id = om.organization_id
             INNER JOIN users u ON u.user_id = om.user_id
             WHERE o.organization_uuid = ? AND om.role = 'admin'`,
            [organizationUuid],
        );
        return rows.map((row: { user_uuid: string }) => row.user_uuid);
    }

    async findGroup(
        groupUuid: string,
    ): Promise<AccessRequestGroup | undefined> {
        const { rows } = await this.database.raw(
            `SELECT g.group_uuid, g.name, g.allow_join_requests, o.organization_uuid
             FROM groups g
             INNER JOIN organizations o ON o.organization_id = g.organization_id
             WHERE g.group_uuid = ?`,
            [groupUuid],
        );
        if (rows.length === 0) return undefined;
        return {
            groupUuid: rows[0].group_uuid,
            name: rows[0].name,
            organizationUuid: rows[0].organization_uuid,
            allowJoinRequests: rows[0].allow_join_requests,
        };
    }

    async setGroupAllowJoinRequests(
        groupUuid: string,
        allow: boolean,
    ): Promise<void> {
        await this.database.raw(
            'UPDATE groups SET allow_join_requests = ? WHERE group_uuid = ?',
            [allow, groupUuid],
        );
    }

    async listGroupsForUser(
        organizationUuid: string,
        userUuid: string,
    ): Promise<Omit<RequestableGroup, 'canManage'>[]> {
        const { rows } = await this.database.raw(
            `SELECT
                g.group_uuid,
                g.name,
                g.allow_join_requests,
                (SELECT COUNT(*)::int FROM group_memberships c WHERE c.group_uuid = g.group_uuid) AS member_count,
                gm.user_id IS NOT NULL AS is_member,
                COALESCE(gm.is_manager, false) AS is_manager,
                ar.access_request_uuid IS NOT NULL AS has_pending_request
             FROM groups g
             INNER JOIN organizations o ON o.organization_id = g.organization_id
             INNER JOIN users u ON u.user_uuid = ?
             LEFT JOIN group_memberships gm ON gm.group_uuid = g.group_uuid AND gm.user_id = u.user_id
             LEFT JOIN access_requests ar ON ar.resource_type = 'group'
                AND ar.resource_uuid = g.group_uuid
                AND ar.requested_by_user_uuid = u.user_uuid
                AND ar.status = 'pending'
             WHERE o.organization_uuid = ?
             ORDER BY g.name`,
            [userUuid, organizationUuid],
        );
        return rows.map(
            (row: {
                group_uuid: string;
                name: string;
                allow_join_requests: boolean;
                member_count: number;
                is_member: boolean;
                is_manager: boolean;
                has_pending_request: boolean;
            }) => ({
                groupUuid: row.group_uuid,
                name: row.name,
                memberCount: row.member_count,
                allowJoinRequests: row.allow_join_requests,
                isMember: row.is_member,
                isManager: row.is_manager,
                hasPendingRequest: row.has_pending_request,
            }),
        );
    }

    async isGroupManager(
        groupUuid: string,
        userUuid: string,
    ): Promise<boolean> {
        const { rows } = await this.database.raw(
            `SELECT 1 FROM group_memberships gm
             INNER JOIN users u ON u.user_id = gm.user_id
             WHERE gm.group_uuid = ? AND u.user_uuid = ? AND gm.is_manager`,
            [groupUuid, userUuid],
        );
        return rows.length > 0;
    }

    async getGroupManagerUserUuids(groupUuid: string): Promise<string[]> {
        const { rows } = await this.database.raw(
            `SELECT u.user_uuid FROM group_memberships gm
             INNER JOIN users u ON u.user_id = gm.user_id
             WHERE gm.group_uuid = ? AND gm.is_manager`,
            [groupUuid],
        );
        return rows.map((row: { user_uuid: string }) => row.user_uuid);
    }

    async setGroupManager(
        groupUuid: string,
        userUuid: string,
        isManager: boolean,
    ): Promise<void> {
        await this.database.raw(
            `UPDATE group_memberships gm SET is_manager = ?
             FROM users u
             WHERE u.user_id = gm.user_id AND gm.group_uuid = ? AND u.user_uuid = ?`,
            [isManager, groupUuid, userUuid],
        );
    }

    async listGroupMembers(groupUuid: string): Promise<ManagedGroupMember[]> {
        const { rows } = await this.database.raw(
            `SELECT u.user_uuid, u.first_name, u.last_name, e.email, gm.is_manager
             FROM group_memberships gm
             INNER JOIN users u ON u.user_id = gm.user_id
             LEFT JOIN emails e ON e.user_id = u.user_id AND e.is_primary
             WHERE gm.group_uuid = ?
             ORDER BY gm.is_manager DESC, u.first_name, u.last_name`,
            [groupUuid],
        );
        return rows.map(
            (row: {
                user_uuid: string;
                first_name: string;
                last_name: string;
                email: string | null;
                is_manager: boolean;
            }) => ({
                userUuid: row.user_uuid,
                firstName: row.first_name,
                lastName: row.last_name,
                email: row.email,
                isManager: row.is_manager,
            }),
        );
    }

    async findOrganizationUserUuidByEmail(
        organizationUuid: string,
        email: string,
    ): Promise<string | undefined> {
        const { rows } = await this.database.raw(
            `SELECT u.user_uuid
             FROM emails e
             INNER JOIN users u ON u.user_id = e.user_id
             INNER JOIN organization_memberships om ON om.user_id = u.user_id
             INNER JOIN organizations o ON o.organization_id = om.organization_id
             WHERE LOWER(e.email) = LOWER(?) AND o.organization_uuid = ?
             LIMIT 1`,
            [email, organizationUuid],
        );
        return rows[0]?.user_uuid;
    }

    async create(args: {
        organizationUuid: string;
        resourceType: AccessRequestResourceType;
        resourceUuid: string;
        requestedByUserUuid: string;
    }): Promise<AccessRequest> {
        await this.database.raw(
            `INSERT INTO access_requests (organization_uuid, resource_type, resource_uuid, requested_by_user_uuid)
             VALUES (?, ?, ?, ?)
             ON CONFLICT DO NOTHING`,
            [
                args.organizationUuid,
                args.resourceType,
                args.resourceUuid,
                args.requestedByUserUuid,
            ],
        );
        const { rows } = await this.database.raw(
            `${REQUEST_SELECT}
             WHERE ar.resource_type = ? AND ar.resource_uuid = ? AND ar.requested_by_user_uuid = ? AND ar.status = 'pending'`,
            [args.resourceType, args.resourceUuid, args.requestedByUserUuid],
        );
        return toAccessRequest(rows[0]);
    }

    async hasPending(
        resourceType: AccessRequestResourceType,
        resourceUuid: string,
        userUuid: string,
    ): Promise<boolean> {
        const { rows } = await this.database.raw(
            `SELECT 1 FROM access_requests
             WHERE resource_type = ? AND resource_uuid = ? AND requested_by_user_uuid = ? AND status = 'pending'`,
            [resourceType, resourceUuid, userUuid],
        );
        return rows.length > 0;
    }

    async find(accessRequestUuid: string): Promise<AccessRequest | undefined> {
        const { rows } = await this.database.raw(
            `${REQUEST_SELECT} WHERE ar.access_request_uuid = ?`,
            [accessRequestUuid],
        );
        return rows[0] ? toAccessRequest(rows[0]) : undefined;
    }

    async listPending(organizationUuid: string): Promise<AccessRequest[]> {
        const { rows } = await this.database.raw(
            `${REQUEST_SELECT}
             WHERE ar.organization_uuid = ? AND ar.status = 'pending'
             ORDER BY ar.created_at`,
            [organizationUuid],
        );
        return rows
            .filter((row: DbAccessRequestRow) => row.resource_name !== null)
            .map(toAccessRequest);
    }

    async resolve(
        accessRequestUuid: string,
        status: Exclude<AccessRequestStatus, 'pending'>,
        resolvedByUserUuid: string,
    ): Promise<void> {
        await this.database.raw(
            `UPDATE access_requests
             SET status = ?, resolved_by_user_uuid = ?, resolved_at = NOW()
             WHERE access_request_uuid = ? AND status = 'pending'`,
            [status, resolvedByUserUuid, accessRequestUuid],
        );
    }
}
