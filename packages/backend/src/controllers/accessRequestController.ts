import {
    AddManagedGroupMember,
    ApiAccessRequestsResponse,
    ApiErrorPayload,
    ApiManagedGroupMembersResponse,
    ApiRequestableGroupsResponse,
    ApiRequestableSpacesResponse,
    ApiSpaceAccessRequestStatusResponse,
    ApiSuccessEmpty,
    assertRegisteredAccount,
    ResolveAccessRequest,
    UpdateGroupAccessRequestSettings,
    UpdateManagedGroupMember,
    UpdateSpaceAccessRequestSettings,
} from '@lightdash/common';
import {
    Body,
    Delete,
    Get,
    Middlewares,
    OperationId,
    Patch,
    Path,
    Post,
    Request,
    Response,
    Route,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { toSessionUser } from '../auth/account';
import { isAuthenticated, unauthorisedInDemo } from './authentication';
import { BaseController } from './baseController';

/**
 * Spike: request-and-approve access for spaces and groups
 */
@Route('/api/v1/access-requests')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Access requests')
export class AccessRequestController extends BaseController {
    /**
     * List the pending access requests the current user can approve or decline
     * @summary List access requests to review
     */
    @Middlewares([isAuthenticated])
    @Get('/')
    @OperationId('listAccessRequestsToReview')
    async listAccessRequestsToReview(
        @Request() req: express.Request,
    ): Promise<ApiAccessRequestsResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.services
                .getAccessRequestService()
                .listPendingForReviewer(toSessionUser(req.account)),
        };
    }

    /**
     * List the spaces in a project that accept access requests and that the current user cannot see yet
     * @summary List requestable spaces
     */
    @Middlewares([isAuthenticated])
    @Get('/projects/{projectUuid}/spaces')
    @OperationId('listRequestableSpaces')
    async listRequestableSpaces(
        @Path() projectUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiRequestableSpacesResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.services
                .getAccessRequestService()
                .listRequestableSpaces(toSessionUser(req.account), projectUuid),
        };
    }

    /**
     * Whether the current user can see a space, can ask for access, or has already asked
     * @summary Get space access request status
     */
    @Middlewares([isAuthenticated])
    @Get('/spaces/{spaceUuid}')
    @OperationId('getSpaceAccessRequestStatus')
    async getSpaceAccessRequestStatus(
        @Path() spaceUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiSpaceAccessRequestStatusResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.services
                .getAccessRequestService()
                .getSpaceStatus(toSessionUser(req.account), spaceUuid),
        };
    }

    /**
     * Switch access requests on or off for a space
     * @summary Update space access request settings
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Patch('/spaces/{spaceUuid}')
    @OperationId('updateSpaceAccessRequestSettings')
    async updateSpaceAccessRequestSettings(
        @Path() spaceUuid: string,
        @Body() body: UpdateSpaceAccessRequestSettings,
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getAccessRequestService()
            .updateSpaceSettings(
                toSessionUser(req.account),
                spaceUuid,
                body.allowAccessRequests,
            );
        return { status: 'ok', results: undefined };
    }

    /**
     * Ask for access to a space
     * @summary Request space access
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Post('/spaces/{spaceUuid}')
    @OperationId('requestSpaceAccess')
    async requestSpaceAccess(
        @Path() spaceUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getAccessRequestService()
            .requestSpaceAccess(toSessionUser(req.account), spaceUuid);
        return { status: 'ok', results: undefined };
    }

    /**
     * List the groups the current user is in, can ask to join, or can manage
     * @summary List groups for access requests
     */
    @Middlewares([isAuthenticated])
    @Get('/groups')
    @OperationId('listRequestableGroups')
    async listRequestableGroups(
        @Request() req: express.Request,
    ): Promise<ApiRequestableGroupsResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.services
                .getAccessRequestService()
                .listGroups(toSessionUser(req.account)),
        };
    }

    /**
     * Switch join requests on or off for a group
     * @summary Update group join request settings
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Patch('/groups/{groupUuid}')
    @OperationId('updateGroupAccessRequestSettings')
    async updateGroupAccessRequestSettings(
        @Path() groupUuid: string,
        @Body() body: UpdateGroupAccessRequestSettings,
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getAccessRequestService()
            .updateGroupSettings(
                toSessionUser(req.account),
                groupUuid,
                body.allowJoinRequests,
            );
        return { status: 'ok', results: undefined };
    }

    /**
     * Ask to join a group
     * @summary Request to join group
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Post('/groups/{groupUuid}')
    @OperationId('requestGroupJoin')
    async requestGroupJoin(
        @Path() groupUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getAccessRequestService()
            .requestGroupJoin(toSessionUser(req.account), groupUuid);
        return { status: 'ok', results: undefined };
    }

    /**
     * List members of a group the current user manages
     * @summary List managed group members
     */
    @Middlewares([isAuthenticated])
    @Get('/groups/{groupUuid}/members')
    @OperationId('listManagedGroupMembers')
    async listManagedGroupMembers(
        @Path() groupUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiManagedGroupMembersResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.services
                .getAccessRequestService()
                .getGroupMembers(toSessionUser(req.account), groupUuid),
        };
    }

    /**
     * Add a member, by email, to a group the current user manages
     * @summary Add managed group member
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Post('/groups/{groupUuid}/members')
    @OperationId('addManagedGroupMember')
    async addManagedGroupMember(
        @Path() groupUuid: string,
        @Body() body: AddManagedGroupMember,
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getAccessRequestService()
            .addGroupMember(toSessionUser(req.account), groupUuid, body.email);
        return { status: 'ok', results: undefined };
    }

    /**
     * Make a group member a manager, or remove their manager status
     * @summary Update managed group member
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Patch('/groups/{groupUuid}/members/{userUuid}')
    @OperationId('updateManagedGroupMember')
    async updateManagedGroupMember(
        @Path() groupUuid: string,
        @Path() userUuid: string,
        @Body() body: UpdateManagedGroupMember,
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getAccessRequestService()
            .updateGroupMember(
                toSessionUser(req.account),
                groupUuid,
                userUuid,
                body.isManager,
            );
        return { status: 'ok', results: undefined };
    }

    /**
     * Remove a member from a group the current user manages
     * @summary Remove managed group member
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Delete('/groups/{groupUuid}/members/{userUuid}')
    @OperationId('removeManagedGroupMember')
    async removeManagedGroupMember(
        @Path() groupUuid: string,
        @Path() userUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getAccessRequestService()
            .removeGroupMember(toSessionUser(req.account), groupUuid, userUuid);
        return { status: 'ok', results: undefined };
    }

    /**
     * Approve or decline a pending access request
     * @summary Resolve access request
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Post('/{accessRequestUuid}/resolve')
    @OperationId('resolveAccessRequest')
    async resolveAccessRequest(
        @Path() accessRequestUuid: string,
        @Body() body: ResolveAccessRequest,
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getAccessRequestService()
            .resolve(
                toSessionUser(req.account),
                accessRequestUuid,
                body.decision,
            );
        return { status: 'ok', results: undefined };
    }
}
