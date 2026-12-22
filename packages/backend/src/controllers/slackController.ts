import {
    ApiErrorPayload,
    ApiSlackChannelResponse,
    ApiSlackChannelsResponse,
    ApiSlackCustomSettingsResponse,
    ApiSlackGetInstallationResponse,
    ApiSuccessEmpty,
    assertRegisteredAccount,
    NotFoundError,
    OpenIdIdentityIssuerType,
    SlackAppCustomSettings,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { ExpressReceiver } from '@slack/bolt';
import {
    Body,
    Delete,
    Get,
    Middlewares,
    OperationId,
    Path,
    Put,
    Query,
    Request,
    Response,
    Route,
    SuccessResponse,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { toSessionUser } from '../auth/account';
import { requireOperationAccess } from '../auth/operationAccess/guardedOperations';
import { pipeS3BodyToResponse } from '../clients/Aws/s3Streams';
import Logger from '../logging/logger';
import {
    logSlackPreviewFetch,
    type SlackPreviewFetchStatus,
} from '../logging/storageAudit';
import { SlackPreviewExpiredError } from '../services/UnfurlService/UnfurlService';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
} from './authentication';
import { BaseController } from './baseController';

const NANOID_REGEX = /^[\w-]{21}$/;

const STORED_IMAGES = {
    'slack-unfurl-preview': { label: 'Slack unfurl preview', audited: true },
    'slack-card-image': { label: 'Slack card image', audited: false },
} as const;

@Route('/api/v1/slack')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Integrations')
export class SlackController extends BaseController {
    /**
     * Get slack channels
     * @summary Get Slack channels
     * @param req express request
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess('SlackController.get'),
    ])
    @SuccessResponse('200', 'Success')
    @Get('/channels')
    @OperationId('getSlackChannels')
    async get(
        @Request() req: express.Request,
        @Query() search?: string,
        @Query() excludeArchived?: boolean,
        @Query() excludeDms?: boolean,
        @Query() excludeGroups?: boolean,
        @Query() forceRefresh?: boolean,
        @Query() includeChannelIds?: string,
    ): Promise<ApiSlackChannelsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getSlackIntegrationService()
                .getChannels(toSessionUser(req.account), {
                    search,
                    excludeArchived,
                    excludeDms,
                    excludeGroups,
                    forceRefresh,
                    includeChannelIds: includeChannelIds
                        ? includeChannelIds.split(',').filter(Boolean)
                        : undefined,
                }),
        };
    }

    /**
     * Look up a single Slack channel by ID. Used for on-demand fetching when
     * user pastes a channel ID not in the cache.
     * @summary Lookup channel
     * @param req express request
     * @param channelId Slack channel ID (e.g., C01234567)
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess('SlackController.getChannelById'),
    ])
    @SuccessResponse('200', 'Success')
    @Get('/channels/{channelId}')
    @OperationId('getSlackChannelById')
    async getChannelById(
        @Request() req: express.Request,
        @Path() channelId: string,
    ): Promise<ApiSlackChannelResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getSlackIntegrationService()
                .lookupChannelById(toSessionUser(req.account), channelId),
        };
    }

    /**
     * Update slack notification channel to send notifications to scheduled jobs fail
     * @summary Update Slack custom settings
     * @param req express request
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
        requireOperationAccess('SlackController.updateCustomSettings'),
    ])
    @SuccessResponse('200', 'Success')
    @Put('/custom-settings')
    @OperationId('UpdateCustomSettings')
    async updateCustomSettings(
        @Request() req: express.Request,
        @Body() body: SlackAppCustomSettings,
    ): Promise<ApiSlackCustomSettingsResponse> {
        assertRegisteredAccount(req.account);
        await this.services
            .getSlackIntegrationService()
            .updateAppCustomSettings(toSessionUser(req.account), body);

        this.setStatus(200);
        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Check if the user has an OpenID identity for Slack
     * @summary Check Slack OpenID link status
     * @param req express request
     */
    @Middlewares([isAuthenticated])
    @Get('/is-authenticated')
    @OperationId('IsSlackOpenIdLinked')
    async isSlackOpenIdLinked(
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);

        // This will throw a 404 if not found
        await req.services
            .getUserService()
            .isOpenIdLinked(
                toSessionUser(req.account).userUuid,
                OpenIdIdentityIssuerType.SLACK,
            );

        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Get Slack installation details for the organization
     * @summary Get Slack installation
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @SuccessResponse('200', 'Success')
    @Get('/')
    @OperationId('getSlackInstallation')
    async getInstallation(
        @Request() req: express.Request,
    ): Promise<ApiSlackGetInstallationResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.services
                .getSlackIntegrationService()
                .getInstallationFromOrganizationUuid(
                    toSessionUser(req.account),
                ),
        };
    }

    /**
     * Get a Slack unfurl preview image. The response body is the image, or a
     * placeholder image if the preview is not found.
     *
     * This endpoint requires no authentication because Slack's unfurl bot
     * fetches preview images without user credentials.
     * @summary Get Slack preview
     */
    @SuccessResponse('200', 'Success')
    @Get('/preview/{id}')
    @OperationId('getSlackPreview')
    async getPreview(
        @Path() id: string,
        @Request() req: express.Request,
    ): Promise<void> {
        await this.sendStoredImage(id, req, 'slack-unfurl-preview');
    }

    /**
     * Get a Slack AI agent card image.
     * Falls back to a placeholder image if the image is not found.
     *
     * Intentionally public (no auth): Slack's unfurl bot fetches preview images
     * without user credentials. Access is guarded by an unguessable 21-char
     * nanoid (only minted server-side and shared with Slack during the unfurl of
     * a resource the user already has access to), strict `{id}` validation, and
     * no-store / noindex response headers.
     * @summary Get Slack card image
     */
    @SuccessResponse('200', 'Success')
    @Get('/card-image/{id}')
    @OperationId('getSlackCardImage')
    // Return type kept for OpenAPI compatibility; the body is written to res.
    async getCardImage(
        @Path() id: string,
        @Request() req: express.Request,
    ): Promise<Readable | void> {
        await this.sendStoredImage(id, req, 'slack-card-image');
    }

    private async sendStoredImage(
        id: string,
        req: express.Request,
        feature: keyof typeof STORED_IMAGES,
    ): Promise<void> {
        const res = req.res!;
        const { label, audited } = STORED_IMAGES[feature];
        const audit = (
            previewId: string | null,
            status: SlackPreviewFetchStatus,
        ) => {
            if (audited) logSlackPreviewFetch(previewId, status, req);
        };

        if (!NANOID_REGEX.test(id)) {
            audit(null, 'not_found');
            await SlackController.sendPlaceholder(res);
            return;
        }

        let stream: Readable;
        try {
            stream = await this.services
                .getUnfurlService()
                .getPreviewImageStream(id);
        } catch (e) {
            if (e instanceof NotFoundError) {
                audit(
                    id,
                    e instanceof SlackPreviewExpiredError
                        ? 'expired'
                        : 'not_found',
                );
            } else {
                audit(id, 'failed');
                Logger.error(`${label} failed, serving placeholder`);
                Sentry.captureMessage(`${label} failed`, {
                    level: 'error',
                    tags: { feature },
                });
            }
            await SlackController.sendPlaceholder(res);
            return;
        }

        res.status(200);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Content-Disposition', `inline; filename="${id}.png"`);
        await pipeS3BodyToResponse(stream, res);
        audit(id, res.writableFinished ? 'streamed' : 'interrupted');
    }

    private static async sendPlaceholder(res: express.Response): Promise<void> {
        const placeholderPath = path.resolve(
            __dirname,
            '../services/UnfurlService/assets/slack-unfurl-placeholder.png',
        );
        res.status(200);
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        await pipeS3BodyToResponse(fs.createReadStream(placeholderPath), res);
    }

    /**
     * Delete the Slack installation for the organization
     * @summary Delete Slack installation
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @SuccessResponse('200', 'Success')
    @Delete('/')
    @OperationId('deleteSlackInstall')
    async deleteInstallation(
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        await this.services
            .getSlackIntegrationService()
            .deleteInstallationFromOrganizationUuid(req.account!);

        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Start the Slack installation flow
     * @summary Install Slack
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @SuccessResponse('200', 'Success')
    @Get('/install')
    @OperationId('installSlack')
    async installSlack(@Request() req: express.Request): Promise<void> {
        assertRegisteredAccount(req.account);
        try {
            const { slackOptions, metadata } = await this.services
                .getSlackIntegrationService()
                .getSlackInstallOptions(toSessionUser(req.account));

            const slackReceiver = new ExpressReceiver(slackOptions);
            await slackReceiver.installer?.handleInstallPath(
                req,
                req.res!,
                {},
                {
                    redirectUri: slackOptions.redirectUri,
                    scopes: slackOptions.scopes,
                    userScopes: slackOptions.installerOptions.userScopes,
                    metadata: JSON.stringify(metadata),
                },
            );
        } catch (error) {
            await this.services
                .getSlackIntegrationService()
                .trackInstallError(toSessionUser(req.account), error);
            throw error;
        }
    }
}
