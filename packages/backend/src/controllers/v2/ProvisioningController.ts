import {
    ApiErrorPayload,
    type ApiProvisionInvitedOrganizationResponse,
    type ProvisionInvitedOrganizationRequest,
} from '@lightdash/common';
import {
    Body,
    Hidden,
    OperationId,
    Post,
    Request,
    Response,
    Route,
    SuccessResponse,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { BaseController } from '../baseController';
import { readBearerToken } from '../readBearerToken';

@Route('/api/v2/provisioning')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Provisioning')
@Hidden()
export class ProvisioningControllerV2 extends BaseController {
    /**
     * Creates an organization and invites its admins for a trusted workload
     * identity. The caller authenticates with an identity token, not a session
     * or API key.
     * @summary Provision organization with invited admins
     */
    @SuccessResponse('201', 'Created')
    @Post('/organizations')
    @OperationId('ProvisionInvitedOrganization')
    async provisionInvitedOrganization(
        @Request() req: express.Request,
        @Body() body: ProvisionInvitedOrganizationRequest,
    ): Promise<ApiProvisionInvitedOrganizationResponse> {
        const results = await this.services
            .getProvisioningService()
            .provisionInvitedOrganization(readBearerToken(req), body);
        this.setStatus(201);
        return { status: 'ok', results };
    }
}
