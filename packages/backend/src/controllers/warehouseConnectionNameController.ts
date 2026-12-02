import {
    assertRegisteredAccount,
    type ApiErrorPayload,
    type ApiProjectWarehouseConnectionNameResponse,
    type ApiRenameWarehouseConnectionRequest,
    type UUID,
} from '@lightdash/common';
import {
    Body,
    Hidden,
    Middlewares,
    OperationId,
    Patch,
    Path,
    Request,
    Response,
    Route,
    SuccessResponse,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
} from './authentication';
import { BaseController } from './baseController';

@Route('/api/v1/projects/{projectUuid}/warehouse-connection-name')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Projects')
@Hidden()
export class WarehouseConnectionNameController extends BaseController {
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Patch('/')
    @OperationId('renameProjectWarehouseConnection')
    async renameProjectWarehouseConnection(
        @Path() projectUuid: UUID,
        @Body() body: ApiRenameWarehouseConnectionRequest,
        @Request() req: express.Request,
    ): Promise<ApiProjectWarehouseConnectionNameResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getWarehouseConnectionService()
                .renameSingleConnection(req.account, projectUuid, body.name),
        };
    }
}
