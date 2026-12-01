import { subject } from '@casl/ability';
import {
    AccessRequest,
    AccessRequestDecision,
    ForbiddenError,
    ManagedGroupMember,
    NotFoundError,
    ParameterError,
    RequestableGroup,
    SessionUser,
    SpaceAccessRequestStatus,
    SpaceMemberRole,
} from '@lightdash/common';
import {
    AccessRequestGroup,
    AccessRequestModel,
    AccessRequestSpace,
} from '../models/AccessRequestModel';
import { GroupsModel } from '../models/GroupsModel';
import { NotificationsModel } from '../models/NotificationsModel/NotificationsModel';
import { BaseService } from './BaseService';
import { SpacePermissionService } from './SpaceService/SpacePermissionService';
import { SpaceService } from './SpaceService/SpaceService';

type AccessRequestServiceArguments = {
    accessRequestModel: AccessRequestModel;
    groupsModel: GroupsModel;
    notificationsModel: NotificationsModel;
    spaceService: SpaceService;
    spacePermissionService: SpacePermissionService;
};

const REVIEW_PATH = '/generalSettings/accessRequests';

/**
 * Spike: request-and-approve access for spaces and groups.
 *
 * Spaces: a space admin switches on "allow access requests"; a user without
 * access asks from the no-access screen; anyone who can manage the space
 * approves, which grants viewer access through the existing share path.
 *
 * Groups: a group member can be flagged as manager. Managers approve join
 * requests and manage members of that one group only. Users who can manage
 * every group (org admins, custom roles with manage:Group) can do the same.
 */
export class AccessRequestService extends BaseService {
    private readonly accessRequestModel: AccessRequestModel;

    private readonly groupsModel: GroupsModel;

    private readonly notificationsModel: NotificationsModel;

    private readonly spaceService: SpaceService;

    private readonly spacePermissionService: SpacePermissionService;

    constructor(args: AccessRequestServiceArguments) {
        super();
        this.accessRequestModel = args.accessRequestModel;
        this.groupsModel = args.groupsModel;
        this.notificationsModel = args.notificationsModel;
        this.spaceService = args.spaceService;
        this.spacePermissionService = args.spacePermissionService;
    }

    private static getOrganizationUuid(user: SessionUser): string {
        if (!user.organizationUuid) {
            throw new ForbiddenError('User is not part of an organization');
        }
        return user.organizationUuid;
    }

    private async getSpace(
        user: SessionUser,
        spaceUuid: string,
    ): Promise<AccessRequestSpace> {
        const space = await this.accessRequestModel.findSpace(spaceUuid);
        if (
            !space ||
            space.organizationUuid !==
                AccessRequestService.getOrganizationUuid(user)
        ) {
            throw new NotFoundError('Space not found');
        }
        return space;
    }

    private async getGroup(
        user: SessionUser,
        groupUuid: string,
    ): Promise<AccessRequestGroup> {
        const group = await this.accessRequestModel.findGroup(groupUuid);
        if (
            !group ||
            group.organizationUuid !==
                AccessRequestService.getOrganizationUuid(user)
        ) {
            throw new NotFoundError('Group not found');
        }
        return group;
    }

    private canManageAllGroups(user: SessionUser): boolean {
        return this.createAuditedAbility(user).can(
            'manage',
            subject('Group', {
                organizationUuid:
                    AccessRequestService.getOrganizationUuid(user),
            }),
        );
    }

    private async canManageGroup(
        user: SessionUser,
        groupUuid: string,
    ): Promise<boolean> {
        if (this.canManageAllGroups(user)) return true;
        return this.accessRequestModel.isGroupManager(groupUuid, user.userUuid);
    }

    private async assertCanManageGroup(
        user: SessionUser,
        groupUuid: string,
    ): Promise<AccessRequestGroup> {
        const group = await this.getGroup(user, groupUuid);
        if (!(await this.canManageGroup(user, groupUuid))) {
            throw new ForbiddenError();
        }
        return group;
    }

    private async notify(
        userUuids: string[],
        notification: {
            organizationUuid: string;
            eventKey: string;
            title: string;
            message: string;
            path: string;
        },
    ): Promise<void> {
        await Promise.all(
            [...new Set(userUuids)].map((userUuid) =>
                this.notificationsModel.createInAppNotification({
                    userUuid,
                    ...notification,
                }),
            ),
        );
    }

    // Spaces

    async getSpaceStatus(
        user: SessionUser,
        spaceUuid: string,
    ): Promise<SpaceAccessRequestStatus> {
        const space = await this.getSpace(user, spaceUuid);
        const [hasAccess, hasPendingRequest] = await Promise.all([
            this.spacePermissionService.can('view', user, spaceUuid),
            this.accessRequestModel.hasPending(
                'space',
                spaceUuid,
                user.userUuid,
            ),
        ]);
        return {
            spaceUuid,
            // The name of a restricted space is only revealed once its admins opt in
            spaceName:
                hasAccess || space.allowAccessRequests ? space.name : null,
            allowAccessRequests: space.allowAccessRequests,
            hasAccess,
            hasPendingRequest,
        };
    }

    /** Opted-in spaces in a project that the user cannot see yet */
    async listRequestableSpaces(
        user: SessionUser,
        projectUuid: string,
    ): Promise<SpaceAccessRequestStatus[]> {
        const organizationUuid = AccessRequestService.getOrganizationUuid(user);
        if (
            this.createAuditedAbility(user).cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        const spaces = await this.accessRequestModel.listRequestableSpaces(
            organizationUuid,
            projectUuid,
        );
        const statuses = await Promise.all(
            spaces.map(async (space) => {
                const [hasAccess, hasPendingRequest] = await Promise.all([
                    this.spacePermissionService.can(
                        'view',
                        user,
                        space.spaceUuid,
                    ),
                    this.accessRequestModel.hasPending(
                        'space',
                        space.spaceUuid,
                        user.userUuid,
                    ),
                ]);
                return {
                    spaceUuid: space.spaceUuid,
                    spaceName: space.name,
                    allowAccessRequests: true,
                    hasAccess,
                    hasPendingRequest,
                };
            }),
        );
        return statuses.filter((status) => !status.hasAccess);
    }

    async updateSpaceSettings(
        user: SessionUser,
        spaceUuid: string,
        allowAccessRequests: boolean,
    ): Promise<void> {
        await this.getSpace(user, spaceUuid);
        if (
            !(await this.spacePermissionService.can('manage', user, spaceUuid))
        ) {
            throw new ForbiddenError();
        }
        await this.accessRequestModel.setSpaceAllowAccessRequests(
            spaceUuid,
            allowAccessRequests,
        );
    }

    async requestSpaceAccess(
        user: SessionUser,
        spaceUuid: string,
    ): Promise<AccessRequest> {
        const space = await this.getSpace(user, spaceUuid);
        if (!space.allowAccessRequests) {
            throw new ForbiddenError(
                'This space does not accept access requests',
            );
        }
        if (await this.spacePermissionService.can('view', user, spaceUuid)) {
            throw new ParameterError('You already have access to this space');
        }
        const request = await this.accessRequestModel.create({
            organizationUuid: space.organizationUuid,
            resourceType: 'space',
            resourceUuid: spaceUuid,
            requestedByUserUuid: user.userUuid,
        });
        const spaceAdmins =
            await this.accessRequestModel.getSpaceAdminUserUuids(spaceUuid);
        const approvers =
            spaceAdmins.length > 0
                ? spaceAdmins
                : await this.accessRequestModel.getOrganizationAdminUserUuids(
                      space.organizationUuid,
                  );
        await this.notify(approvers, {
            organizationUuid: space.organizationUuid,
            eventKey: `access-request:${request.accessRequestUuid}`,
            title: 'Space access request',
            message: `${request.requestedByName} asked for access to the space "${space.name}"`,
            path: REVIEW_PATH,
        });
        return request;
    }

    // Groups

    async listGroups(user: SessionUser): Promise<RequestableGroup[]> {
        const organizationUuid = AccessRequestService.getOrganizationUuid(user);
        const canManageAll = this.canManageAllGroups(user);
        const groups = await this.accessRequestModel.listGroupsForUser(
            organizationUuid,
            user.userUuid,
        );
        return groups
            .filter(
                (group) =>
                    canManageAll || group.isMember || group.allowJoinRequests,
            )
            .map((group) => ({
                ...group,
                canManage: canManageAll || group.isManager,
            }));
    }

    async updateGroupSettings(
        user: SessionUser,
        groupUuid: string,
        allowJoinRequests: boolean,
    ): Promise<void> {
        await this.assertCanManageGroup(user, groupUuid);
        await this.accessRequestModel.setGroupAllowJoinRequests(
            groupUuid,
            allowJoinRequests,
        );
    }

    async requestGroupJoin(
        user: SessionUser,
        groupUuid: string,
    ): Promise<AccessRequest> {
        const group = await this.getGroup(user, groupUuid);
        if (!group.allowJoinRequests) {
            throw new ForbiddenError(
                'This group does not accept join requests',
            );
        }
        const members =
            await this.accessRequestModel.listGroupMembers(groupUuid);
        if (members.some((member) => member.userUuid === user.userUuid)) {
            throw new ParameterError('You are already in this group');
        }
        const request = await this.accessRequestModel.create({
            organizationUuid: group.organizationUuid,
            resourceType: 'group',
            resourceUuid: groupUuid,
            requestedByUserUuid: user.userUuid,
        });
        const managers = members
            .filter((member) => member.isManager)
            .map((member) => member.userUuid);
        const approvers =
            managers.length > 0
                ? managers
                : await this.accessRequestModel.getOrganizationAdminUserUuids(
                      group.organizationUuid,
                  );
        await this.notify(approvers, {
            organizationUuid: group.organizationUuid,
            eventKey: `access-request:${request.accessRequestUuid}`,
            title: 'Group join request',
            message: `${request.requestedByName} asked to join the group "${group.name}"`,
            path: REVIEW_PATH,
        });
        return request;
    }

    async getGroupMembers(
        user: SessionUser,
        groupUuid: string,
    ): Promise<ManagedGroupMember[]> {
        await this.assertCanManageGroup(user, groupUuid);
        return this.accessRequestModel.listGroupMembers(groupUuid);
    }

    async addGroupMember(
        user: SessionUser,
        groupUuid: string,
        email: string,
    ): Promise<void> {
        const group = await this.assertCanManageGroup(user, groupUuid);
        const userUuid =
            await this.accessRequestModel.findOrganizationUserUuidByEmail(
                group.organizationUuid,
                email.trim(),
            );
        if (!userUuid) {
            throw new NotFoundError(
                `No user with email ${email} in this organization`,
            );
        }
        await this.groupsModel.addGroupMembers(groupUuid, [userUuid]);
    }

    async updateGroupMember(
        user: SessionUser,
        groupUuid: string,
        memberUserUuid: string,
        isManager: boolean,
    ): Promise<void> {
        await this.assertCanManageGroup(user, groupUuid);
        await this.accessRequestModel.setGroupManager(
            groupUuid,
            memberUserUuid,
            isManager,
        );
    }

    async removeGroupMember(
        user: SessionUser,
        groupUuid: string,
        memberUserUuid: string,
    ): Promise<void> {
        await this.assertCanManageGroup(user, groupUuid);
        await this.groupsModel.removeGroupMember({
            groupUuid,
            userUuid: memberUserUuid,
        });
    }

    // Reviewing

    private async canResolve(
        user: SessionUser,
        request: AccessRequest,
    ): Promise<boolean> {
        if (request.resourceType === 'space') {
            return this.spacePermissionService.can(
                'manage',
                user,
                request.resourceUuid,
            );
        }
        return this.canManageGroup(user, request.resourceUuid);
    }

    async listPendingForReviewer(user: SessionUser): Promise<AccessRequest[]> {
        const pending = await this.accessRequestModel.listPending(
            AccessRequestService.getOrganizationUuid(user),
        );
        const allowed = await Promise.all(
            pending.map((request) => this.canResolve(user, request)),
        );
        return pending.filter((_, index) => allowed[index]);
    }

    async resolve(
        user: SessionUser,
        accessRequestUuid: string,
        decision: AccessRequestDecision,
    ): Promise<void> {
        const organizationUuid = AccessRequestService.getOrganizationUuid(user);
        const request = await this.accessRequestModel.find(accessRequestUuid);
        if (!request || request.status !== 'pending') {
            throw new NotFoundError('Access request not found');
        }
        if (request.resourceType === 'space') {
            await this.getSpace(user, request.resourceUuid);
        } else {
            await this.getGroup(user, request.resourceUuid);
        }
        if (!(await this.canResolve(user, request))) {
            throw new ForbiddenError();
        }

        if (decision === 'approve') {
            if (request.resourceType === 'space') {
                // Reuses the share path, including its own permission check
                await this.spaceService.addSpaceUserAccess(
                    user,
                    request.resourceUuid,
                    request.requestedByUserUuid,
                    SpaceMemberRole.VIEWER,
                );
            } else {
                await this.groupsModel.addGroupMembers(request.resourceUuid, [
                    request.requestedByUserUuid,
                ]);
            }
        }
        await this.accessRequestModel.resolve(
            accessRequestUuid,
            decision === 'approve' ? 'approved' : 'denied',
            user.userUuid,
        );

        const noun = request.resourceType === 'space' ? 'space' : 'group';
        const approvedPath =
            request.resourceType === 'space' && request.projectUuid
                ? `/projects/${request.projectUuid}/spaces/${request.resourceUuid}`
                : REVIEW_PATH;
        await this.notify([request.requestedByUserUuid], {
            organizationUuid,
            eventKey: `access-request-resolved:${accessRequestUuid}`,
            title:
                decision === 'approve'
                    ? 'Access request approved'
                    : 'Access request declined',
            message:
                decision === 'approve'
                    ? `You now have access to the ${noun} "${request.resourceName}"`
                    : `Your request for the ${noun} "${request.resourceName}" was declined`,
            path: decision === 'approve' ? approvedPath : REVIEW_PATH,
        });
    }
}
