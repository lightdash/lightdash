import {
    assertRegisteredAccount,
    type ApiErrorPayload,
    type ApiPrivateReleasesResponse,
} from '@lightdash/common';
import {
    Get,
    Hidden,
    Middlewares,
    OperationId,
    Request,
    Response,
    Route,
    SuccessResponse,
} from '@tsoa/runtime';
import express from 'express';
import { isAuthenticated } from '../../controllers/authentication';
import { BaseController } from '../../controllers/baseController';
import type { ReleasesService } from '../services/ReleasesService/ReleasesService';

@Route('/api/v1/org/releases')
@Hidden()
@Response<ApiErrorPayload>('default', 'Error')
export class OrgReleasesController extends BaseController {
    @Middlewares([isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('/')
    @OperationId('getOrgReleases')
    async getReleases(
        @Request() req: express.Request,
    ): Promise<ApiPrivateReleasesResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        this.setHeader('Cache-Control', 'no-store');
        return {
            status: 'ok',
            results: await this.services
                .getReleasesService<ReleasesService>()
                .getReleases(req.account),
        };
    }
}
