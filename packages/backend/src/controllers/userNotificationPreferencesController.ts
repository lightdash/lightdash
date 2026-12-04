import {
    ApiErrorPayload,
    ApiUserNotificationPreferencesResponse,
    assertRegisteredAccount,
    NotificationPreference,
} from '@lightdash/common';
import {
    Body,
    Get,
    Middlewares,
    OperationId,
    Patch,
    Request,
    Response,
    Route,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { requireOAuthScopeOperation } from '../auth/oauthScopes/unchecked';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
} from './authentication';
import { BaseController } from './baseController';
import { rejectNullBoolean } from './rejectNullBoolean';

@Route('/api/v1/user/me/notification-preferences')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('My Account')
export class UserNotificationPreferencesController extends BaseController {
    /**
     * Returns whether you receive each notification category on each channel.
     * @summary Get my notification preferences
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOAuthScopeOperation(
            'UserNotificationPreferencesController.getPreferences',
        ),
    ])
    @Get()
    @OperationId('GetMyNotificationPreferences')
    async getPreferences(
        @Request() req: express.Request,
    ): Promise<ApiUserNotificationPreferencesResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.services
            .getNotificationService()
            .getUserPreferences(req.account);
        this.setStatus(200);
        return { status: 'ok', results };
    }

    /**
     * Turns one notification category on one channel off, or back on, for you in
     * every project. What the organization has off stays off.
     * @summary Update my notification preference
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
        requireOAuthScopeOperation(
            'UserNotificationPreferencesController.updatePreference',
        ),
        rejectNullBoolean('enabled'),
    ])
    @Patch()
    @OperationId('UpdateMyNotificationPreference')
    async updatePreference(
        @Request() req: express.Request,
        @Body() body: NotificationPreference,
    ): Promise<ApiUserNotificationPreferencesResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.services
            .getNotificationService()
            .updateUserPreference(req.account, body);
        this.setStatus(200);
        return { status: 'ok', results };
    }
}
