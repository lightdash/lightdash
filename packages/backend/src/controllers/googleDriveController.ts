import {
    ApiCreateSyncSpreadsheet,
    ApiErrorPayload,
    ApiGdriveAccessTokenResponse,
    ApiJobScheduledResponse,
    assertRegisteredAccount,
    CreateSyncSpreadsheet,
    UploadGsheetFromRows,
    UploadMetricGsheet,
} from '@lightdash/common';
import {
    Body,
    Get,
    Middlewares,
    OperationId,
    Post,
    Request,
    Response,
    Route,
    SuccessResponse,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { toSessionUser } from '../auth/account';
import { requireOperationAccess } from '../auth/operationAccess/guardedOperations';
import { GdriveService } from '../services/GdriveService/GdriveService';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
} from './authentication';
import { BaseController } from './baseController';

@Route('/api/v1/gdrive')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Integrations')
export class GoogleDriveController extends BaseController {
    /**
     * Get access token for google drive
     * @summary Get Google Drive access token
     * @param req express request
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess('GoogleDriveController.get'),
    ])
    @SuccessResponse('200', 'Success')
    @Get('/get-access-token')
    @OperationId('getAccessToken')
    async get(
        @Request() req: express.Request,
    ): Promise<ApiGdriveAccessTokenResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getUserService()
                .getAccessToken(toSessionUser(req.account)),
        };
    }

    /** @summary Create a blank Google spreadsheet for a sync */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('201', 'Created')
    @Post('/spreadsheets')
    @OperationId('createSyncSpreadsheet')
    async createSyncSpreadsheet(
        @Body() body: CreateSyncSpreadsheet,
        @Request() req: express.Request,
    ): Promise<ApiCreateSyncSpreadsheet> {
        assertRegisteredAccount(req.account);
        this.setStatus(201);
        return {
            status: 'ok',
            results: await this.services
                .getGdriveService()
                .createSyncSpreadsheet(req.account, body),
        };
    }

    /**
     * Upload results from query to Google Sheet
     * @summary Upload to Google Sheet
     * @param req express request
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Post('/upload-gsheet')
    @OperationId('uploadGsheet')
    async post(
        @Body() body: UploadMetricGsheet,
        @Request() req: express.Request,
    ): Promise<ApiJobScheduledResponse> {
        this.setStatus(200);
        return {
            status: 'ok',
            results: await req.services
                .getGdriveService()
                .scheduleUploadGsheet(req.account!, body),
        };
    }

    /**
     * Upload client-supplied rows to a new Google Sheet (data apps).
     * @summary Upload rows to Google Sheet
     * @param req express request
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Post('/upload-gsheet-from-rows')
    @OperationId('uploadGsheetFromRows')
    async postFromRows(
        @Body() body: UploadGsheetFromRows,
        @Request() req: express.Request,
    ): Promise<ApiJobScheduledResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await req.services
                .getGdriveService()
                .scheduleUploadGsheetFromRows(req.account, body),
        };
    }
}
