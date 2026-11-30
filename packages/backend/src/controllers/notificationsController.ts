import {
    ApiErrorPayload,
    ApiGetNotifications,
    ApiNotificationResourceType,
    ApiNotificationUpdateParams,
    ApiSuccessEmpty,
    assertRegisteredAccount,
} from '@lightdash/common';
import {
    Body,
    Get,
    Middlewares,
    OperationId,
    Patch,
    Path,
    Query,
    Request,
    Response,
    Route,
    SuccessResponse,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { toSessionUser } from '../auth/account';
import { requireOAuthScopeOperation } from '../auth/oauthScopes/unchecked';
import { allowApiKeyAuthentication, isAuthenticated } from './authentication';
import { BaseController } from './baseController';

@Route('/api/v1/notifications')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Notifications')
export class NotificationsController extends BaseController {
    /**
     * Gets notifications for a user based on the type
     * @summary Get notifications
     * @param req express request
     * @query type the type of notification to get
     * @returns the notifications for a user
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOAuthScopeOperation('NotificationsController.getNotifications'),
    ])
    @SuccessResponse('200', 'Success')
    @Get('/')
    @OperationId('getNotifications')
    async getNotifications(
        @Request() req: express.Request,
        @Query() type: ApiNotificationResourceType,
    ): Promise<ApiGetNotifications> {
        assertRegisteredAccount(req.account);
        const results = await this.services
            .getNotificationService()
            .getNotifications(toSessionUser(req.account), type);

        this.setStatus(200);
        return {
            status: 'ok',
            results,
        };
    }

    /**
     * Update notification
     * @summary Update notification
     * @param req express request
     * @param notificationId the id of the notification
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOAuthScopeOperation(
            'NotificationsController.updateNotification',
        ),
    ])
    @SuccessResponse('200', 'Success')
    @Patch('{notificationId}')
    @OperationId('updateNotification')
    async updateNotification(
        @Request() req: express.Request,
        @Path() notificationId: string,
        @Body() body: ApiNotificationUpdateParams,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getNotificationService()
            .updateNotification(
                toSessionUser(req.account).userUuid,
                notificationId,
                body,
            );

        this.setStatus(200);
        return {
            status: 'ok',
            results: undefined,
        };
    }
}
