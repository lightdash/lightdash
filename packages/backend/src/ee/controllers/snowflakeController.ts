import {
    ApiErrorPayload,
    ApiSuccessEmpty,
    assertRegisteredAccount,
    ForbiddenError,
} from '@lightdash/common';
import {
    Get,
    Middlewares,
    OperationId,
    Query,
    Request,
    Response,
    Route,
    SuccessResponse,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { toSessionUser } from '../../auth/account';
import { requireOperationAccess } from '../../auth/operationAccess/guardedOperations';
import { lightdashConfig } from '../../config/lightdashConfig';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
} from '../../controllers/authentication';
import { BaseController } from '../../controllers/baseController';

@Route('/api/v1/snowflake')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Projects')
export class SnowflakeController extends BaseController {
    /**
     * Check if the user is authenticated with Snowflake SSO
     * @summary Check Snowflake SSO authentication
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess('SnowflakeController.ssoIsAuthenticated'),
    ])
    @SuccessResponse('200', 'Success')
    @Get('/sso/is-authenticated')
    @OperationId('ssoIsAuthenticated')
    async ssoIsAuthenticated(
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);

        if (!lightdashConfig.license.licenseKey) {
            throw new ForbiddenError(
                `Enterprise license required for snowflake authentication`,
            );
        }

        // This will throw an error if the user is not authenticated with snowflake scopes
        const accessToken = await this.services
            .getUserService()
            .getAccessToken(toSessionUser(req.account), 'snowflake');
        return {
            status: 'ok',
            results: undefined,
        };
    }
}
