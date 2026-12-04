import {
    ApiErrorPayload,
    ApiNotificationPreferencesResponse,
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
import {
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
} from './authentication';
import { BaseController } from './baseController';
import { rejectNullBoolean } from './rejectNullBoolean';

@Route('/api/v1/org/notification-preferences')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Organizations')
export class OrganizationNotificationPreferencesController extends BaseController {
    /**
     * Returns whether members receive notifications for each category on each
     * channel. Email is off until an admin turns it on.
     * @summary Get notification preferences
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @Get()
    @OperationId('GetOrganizationNotificationPreferences')
    async getPreferences(
        @Request() req: express.Request,
    ): Promise<ApiNotificationPreferencesResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.services
            .getNotificationService()
            .getOrganizationPreferences(req.account);
        this.setStatus(200);
        return { status: 'ok', results };
    }

    /**
     * Turns one notification category on or off on one channel for the whole
     * organization. Returns every preference.
     * @summary Update notification preference
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
        rejectNullBoolean('enabled'),
    ])
    @Patch()
    @OperationId('UpdateOrganizationNotificationPreference')
    async updatePreference(
        @Request() req: express.Request,
        @Body() body: NotificationPreference,
    ): Promise<ApiNotificationPreferencesResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.services
            .getNotificationService()
            .updateOrganizationPreference(req.account, body);
        this.setStatus(200);
        return { status: 'ok', results };
    }
}
