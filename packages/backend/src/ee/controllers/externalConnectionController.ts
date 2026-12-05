import {
    assertRegisteredAccount,
    ForbiddenError,
    type ApiConnectorType,
    type ApiEnabledLiveIntegrationsResponse,
    type ApiErrorPayload,
    type ApiExplorePrefixCheckResponse,
    type ApiExternalConnectionApiUsageResponse,
    type ApiExternalConnectionRateLimitUsageResponse,
    type ApiExternalConnectionSchemaResponse,
    type ApiListExternalConnectionLinkedAppsResponse,
    type ApiListExternalConnectionSamplesResponse,
    type ApiLiveSourceAccessResponse,
    type ApiLiveSourceContentUsageResponse,
    type ApiLiveSourceFieldsResponse,
    type ApiLiveSourceModelHistoryResponse,
    type ApiLiveSourceModelResponse,
    type ApiLiveSourceModelsResponse,
    type ApiLiveSourceRefreshesResponse,
    type ApiLiveSourceRefreshResponse,
    type ApiLiveStorageBrowseResponse,
    type ApiProposeExternalConnectionConfigRequest,
    type ApiProposeExternalConnectionConfigResponse,
    type ApiReattachableLiveSourcesResponse,
    type ApiReattachLiveSourceRequest,
    type ApiSaveExternalConnectionSampleRequest,
    type ApiSaveExternalConnectionSampleResponse,
    type ApiSaveLiveSourceModelRequest,
    type ApiTestExternalConnectionConfigRequest,
    type ApiTestExternalConnectionRequest,
    type ApiTestExternalConnectionResponse,
    type ApiUpdateLiveSourceCacheRequest,
    type ApiUpdateLiveSourceFieldsRequest,
    type ApiUpdateLiveSourceRateLimitsRequest,
    type CreateExternalConnection,
    type ExternalConnection,
    type ExternalConnectionListItem,
    type ExternalFetchRequest,
    type ExternalFetchResponse,
    type LiveSourceAccessRule,
    type UpdateExternalConnection,
} from '@lightdash/common';
import {
    Body,
    Delete,
    Get,
    Hidden,
    Middlewares,
    OperationId,
    Patch,
    Path,
    Post,
    Put,
    Query,
    Request,
    Response,
    Route,
    SuccessResponse,
} from '@tsoa/runtime';
import express from 'express';
import { requireOAuthScopeOperation } from '../../auth/oauthScopes/unchecked';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
} from '../../controllers/authentication';
import { BaseController } from '../../controllers/baseController';
import { ExternalConnectionService } from '../services/ExternalConnectionService/ExternalConnectionService';

type ApiExternalConnectionResponse = {
    status: 'ok';
    results: ExternalConnection;
};

type ApiExternalConnectionListResponse = {
    status: 'ok';
    results: ExternalConnectionListItem[];
};

type ApiAppExternalConnectionListResponse = {
    status: 'ok';
    results: Array<{ alias: string; connection: ExternalConnection }>;
};

type ApiExternalFetchResponse = {
    status: 'ok';
    results: ExternalFetchResponse;
};

@Route('/api/v1/ee/projects/{projectUuid}')
@Hidden()
@Response<ApiErrorPayload>('default', 'Error')
export class ExternalConnectionController extends BaseController {
    /**
     * Create an external connection for a project
     * @summary Create external connection
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('201', 'Created')
    @Post('external-connections')
    @OperationId('createExternalConnection')
    async createExternalConnection(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Body() body: CreateExternalConnection,
    ): Promise<ApiExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(201);
        return {
            status: 'ok',
            results: await this.getService().create(
                req.account,
                projectUuid,
                body,
            ),
        };
    }

    /**
     * List external connections for a project
     * @summary List external connections
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections')
    @OperationId('listExternalConnections')
    async listExternalConnections(
        @Request() req: express.Request,
        @Path() projectUuid: string,
    ): Promise<ApiExternalConnectionListResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().list(req.account, projectUuid),
        };
    }

    /**
     * API calls and response bytes each live source has used over the query history retention window (`windowDays` on each row)
     * @summary Get live source usage
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/api-usage')
    @OperationId('getExternalConnectionApiUsage')
    async getExternalConnectionApiUsage(
        @Request() req: express.Request,
        @Path() projectUuid: string,
    ): Promise<ApiExternalConnectionApiUsageResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().getApiSourceUsage(
                req.account,
                projectUuid,
            ),
        };
    }

    /**
     * What the live source's last schema scan found, such as PostHog event names; null when it was never scanned
     * @summary Get live source schema
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/schema')
    @OperationId('getExternalConnectionSchema')
    async getExternalConnectionSchema(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiExternalConnectionSchemaResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().getApiSourceSchema(
                req.account,
                projectUuid,
                connectionUuid,
            ),
        };
    }

    /**
     * Lightdash's calls against the live source's rate limits: each limit in force, its usage and when it resets, the integration's own limit and any an admin set, and whether the vendor has paused the integration. Other apps on the same vendor account aren't counted.
     * @summary Get live source rate-limit usage
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/rate-limits')
    @OperationId('getExternalConnectionRateLimitUsage')
    async getExternalConnectionRateLimitUsage(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiExternalConnectionRateLimitUsageResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().getApiSourceRateLimitUsage(
                req.account,
                projectUuid,
                connectionUuid,
            ),
        };
    }

    /**
     * Get a single external connection by UUID
     * @summary Get external connection
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}')
    @OperationId('getExternalConnection')
    async getExternalConnection(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().get(
                req.account,
                projectUuid,
                connectionUuid,
            ),
        };
    }

    /**
     * List the data apps and chart types linked to an external connection
     * @summary List apps linked to an external connection
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/linked-apps')
    @OperationId('listExternalConnectionLinkedApps')
    async listExternalConnectionLinkedApps(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiListExternalConnectionLinkedAppsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().listLinkedApps(
                req.account,
                projectUuid,
                connectionUuid,
            ),
        };
    }

    /**
     * Update an external connection
     * @summary Update external connection
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Patch('external-connections/{connectionUuid}')
    @OperationId('updateExternalConnection')
    async updateExternalConnection(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Body() body: UpdateExternalConnection,
    ): Promise<ApiExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().update(
                req.account,
                projectUuid,
                connectionUuid,
                body,
            ),
        };
    }

    /**
     * Delete an external connection
     * @summary Delete external connection
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Delete('external-connections/{connectionUuid}')
    @OperationId('deleteExternalConnection')
    async deleteExternalConnection(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<{ status: 'ok'; results: undefined }> {
        assertRegisteredAccount(req.account);
        await this.getService().delete(
            req.account,
            projectUuid,
            connectionUuid,
        );
        this.setStatus(200);
        return { status: 'ok', results: undefined };
    }

    /**
     * Read what a live source's integration offers now, such as GA4
     * custom dimensions, PostHog properties or a CRM's own objects, and
     * rebuild its explores. Returns the explores and fields that appeared or
     * went away
     * @summary Refresh live source explores
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('external-connections/{connectionUuid}/refresh-explores')
    @OperationId('refreshExternalConnectionExplores')
    async refreshExternalConnectionExplores(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiLiveSourceRefreshResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.getService().refreshApiSourceExplores(
            req.account,
            projectUuid,
            connectionUuid,
        );
        this.setStatus(200);
        return { status: 'ok', results };
    }

    /**
     * Set how long a live source's results answer the same query for
     * everyone, in seconds. Null uses its integration's default.
     * @summary Update live source freshness
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Patch('external-connections/{connectionUuid}/cache')
    @OperationId('updateLiveSourceCache')
    async updateLiveSourceCache(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Body() body: ApiUpdateLiveSourceCacheRequest,
    ): Promise<ApiExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().updateLiveSourceCache(
                req.account,
                projectUuid,
                connectionUuid,
                body,
            ),
        };
    }

    /**
     * One page of a folder of a storage live source, for picking the files
     * and folders it covers. Omit `parentId` for the root; pass the last
     * page's `cursor` for the next one.
     * @summary Browse a storage live source
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/storage/browse')
    @OperationId('browseLiveSourceStorage')
    async browseLiveSourceStorage(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Query() parentId?: string,
        @Query() cursor?: string,
    ): Promise<ApiLiveStorageBrowseResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().browseLiveStorage(
                req.account,
                projectUuid,
                connectionUuid,
                { parentId: parentId ?? null, cursor: cursor ?? null },
            ),
        };
    }

    /**
     * Who can query a live source, as user attribute conditions. Empty
     * conditions mean everyone who can query the project can query it.
     * @summary Get live source access rule
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/access')
    @OperationId('getLiveSourceAccess')
    async getLiveSourceAccess(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiLiveSourceAccessResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().getLiveSourceAccess(
                req.account,
                projectUuid,
                connectionUuid,
            ),
        };
    }

    /**
     * Replace who can query a live source and rebuild its explores.
     * Attribute names must exist in the organization; sending empty
     * conditions lets everyone in the project query it again.
     * @summary Update live source access rule
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Put('external-connections/{connectionUuid}/access')
    @OperationId('updateLiveSourceAccess')
    async updateLiveSourceAccess(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Body() body: LiveSourceAccessRule,
    ): Promise<ApiLiveSourceAccessResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().updateLiveSourceAccess(
                req.account,
                projectUuid,
                connectionUuid,
                body,
            ),
        };
    }

    /**
     * Lower a live source's rate limits below the integration's own. The
     * body replaces every limit set before: a window left out of `buckets`, or
     * a null value, goes back to the integration's.
     * @summary Update live source rate limits
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Patch('external-connections/{connectionUuid}/rate-limits')
    @OperationId('updateLiveSourceRateLimits')
    async updateLiveSourceRateLimits(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Body() body: ApiUpdateLiveSourceRateLimitsRequest,
    ): Promise<ApiExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().updateLiveSourceRateLimits(
                req.account,
                projectUuid,
                connectionUuid,
                body,
            ),
        };
    }

    /**
     * Stop reusing a live source's stored results, so the next query
     * from anyone calls the integration
     * @summary Purge live source cache
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('external-connections/{connectionUuid}/cache/purge')
    @OperationId('purgeLiveSourceCache')
    async purgeLiveSourceCache(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().purgeLiveSourceCache(
                req.account,
                projectUuid,
                connectionUuid,
            ),
        };
    }

    /**
     * List every field of a live source, in use or available, with how
     * many charts use each. Needs the same access as editing the source.
     * @summary List live source fields
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/fields')
    @OperationId('getLiveSourceFields')
    async getLiveSourceFields(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiLiveSourceFieldsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().getLiveSourceFields(
                req.account,
                projectUuid,
                connectionUuid,
            ),
        };
    }

    /**
     * The live source's explores in use as Lightdash model YAML, one file
     * per explore. Read only: the YAML is rendered from the source's
     * settings. Needs the same access as editing the source.
     * @summary Get a live source's model YAML
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/models')
    @OperationId('getLiveSourceModels')
    async getLiveSourceModels(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiLiveSourceModelsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().getLiveSourceModelFiles(
                req.account,
                projectUuid,
                connectionUuid,
            ),
        };
    }

    /**
     * The changes to one explore's model YAML of a live source, newest
     * first: each Refresh that changed it, and each edit, reset and
     * upload. Needs the same access as editing the source.
     * @summary Get the history of a live source explore's model YAML
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/models/{model}/history')
    @OperationId('getLiveSourceModelHistory')
    async getLiveSourceModelHistory(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Path() model: string,
    ): Promise<ApiLiveSourceModelHistoryResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().getLiveSourceModelHistory(
                req.account,
                projectUuid,
                connectionUuid,
                model,
            ),
        };
    }

    /**
     * The Refreshes that found the live source's catalog changed upstream,
     * newest first, with the tables and columns each found new, gone or
     * different. Needs the same access as editing the source.
     * @summary List a live source's Refreshes that changed its catalog
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/refreshes')
    @OperationId('getLiveSourceRefreshes')
    async getLiveSourceRefreshes(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiLiveSourceRefreshesResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().getLiveSourceRefreshes(
                req.account,
                projectUuid,
                connectionUuid,
            ),
        };
    }

    /**
     * Save the model YAML of one explore of a live source. It is checked
     * against the live source's catalog: the explore and field names stay,
     * every field reads a column of its table, and on a Reports table each
     * metric agrees with how its column regroups. Refresh never changes it.
     * Needs the same access as editing the source.
     * @summary Save a live source explore's model YAML
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Put('external-connections/{connectionUuid}/models/{model}')
    @OperationId('saveLiveSourceModel')
    async saveLiveSourceModel(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Path() model: string,
        @Body() body: ApiSaveLiveSourceModelRequest,
    ): Promise<ApiLiveSourceModelResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.getService().saveLiveSourceModelFile(
            req.account,
            projectUuid,
            connectionUuid,
            model,
            body.yaml,
        );
        this.setStatus(200);
        return { status: 'ok', results };
    }

    /**
     * Remove the saved model YAML of one explore of a live source, so it
     * uses the YAML made from the source's settings again. Needs the same
     * access as editing the source.
     * @summary Reset a live source explore's model YAML
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Delete('external-connections/{connectionUuid}/models/{model}')
    @OperationId('resetLiveSourceModel')
    async resetLiveSourceModel(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Path() model: string,
    ): Promise<{ status: 'ok'; results: undefined }> {
        assertRegisteredAccount(req.account);
        await this.getService().resetLiveSourceModelFile(
            req.account,
            projectUuid,
            connectionUuid,
            model,
        );
        this.setStatus(200);
        return { status: 'ok', results: undefined };
    }

    /**
     * List the saved charts on one explore of a live source, or on one
     * of its fields, and the dashboards showing them: what switching it off
     * stops. Needs the same access as editing the source.
     * @summary List content using a live source explore or field
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/content-usage')
    @OperationId('getLiveSourceContentUsage')
    async getLiveSourceContentUsage(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Query() exploreName: string,
        @Query() fieldName?: string,
    ): Promise<ApiLiveSourceContentUsageResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().getLiveSourceContentUsage(
                req.account,
                projectUuid,
                connectionUuid,
                exploreName,
                fieldName ?? null,
            ),
        };
    }

    /**
     * Put fields of a live source in or out of use, or change their
     * label, group, description or AI hint. `exploreChanges` switches whole
     * explores on or off, or changes their label, description or AI hint
     * @summary Update live source fields
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Patch('external-connections/{connectionUuid}/fields')
    @OperationId('updateLiveSourceFields')
    async updateLiveSourceFields(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Body() body: ApiUpdateLiveSourceFieldsRequest,
    ): Promise<ApiLiveSourceFieldsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().updateLiveSourceFields(
                req.account,
                projectUuid,
                connectionUuid,
                body.changes,
                body.exploreChanges,
            ),
        };
    }

    /**
     * Rotate the secret of an external connection
     * @summary Rotate external connection secret
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('external-connections/{connectionUuid}/rotate-secret')
    @OperationId('rotateExternalConnectionSecret')
    async rotateExternalConnectionSecret(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Body() body: { secret: string },
    ): Promise<ApiExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().rotateSecret(
                req.account,
                projectUuid,
                connectionUuid,
                body.secret,
            ),
        };
    }

    /**
     * List external connections linked to a data app
     * @summary List app external connections
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('apps/{appUuid}/external-connections')
    @OperationId('listAppExternalConnections')
    async listAppExternalConnections(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() appUuid: string,
    ): Promise<ApiAppExternalConnectionListResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().listAppLinks(
                req.account,
                projectUuid,
                appUuid,
            ),
        };
    }

    /**
     * Link an external connection to a data app
     * @summary Link external connection to app
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('apps/{appUuid}/external-connections')
    @OperationId('linkAppExternalConnection')
    async linkAppExternalConnection(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() appUuid: string,
        @Body() body: { externalConnectionUuid: string; alias: string },
    ): Promise<{ status: 'ok'; results: undefined }> {
        assertRegisteredAccount(req.account);
        await this.getService().linkToApp(
            req.account,
            projectUuid,
            appUuid,
            body.externalConnectionUuid,
            body.alias,
        );
        this.setStatus(200);
        return { status: 'ok', results: undefined };
    }

    /**
     * Unlink an external connection from a data app by alias
     * @summary Unlink external connection from app
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Delete('apps/{appUuid}/external-connections/{alias}')
    @OperationId('unlinkAppExternalConnection')
    async unlinkAppExternalConnection(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() appUuid: string,
        @Path() alias: string,
    ): Promise<{ status: 'ok'; results: undefined }> {
        assertRegisteredAccount(req.account);
        await this.getService().unlinkFromApp(
            req.account,
            projectUuid,
            appUuid,
            alias,
        );
        this.setStatus(200);
        return { status: 'ok', results: undefined };
    }

    /**
     * Proxy an outbound HTTP request from a data app through a configured,
     * authorized connection alias. The app never sees the connection's secret
     * or origin — only the alias + a relative path.
     * @summary External fetch proxy for data apps
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOAuthScopeOperation(
            'ExternalConnectionController.externalFetch',
        ),
    ])
    @SuccessResponse('200', 'Success')
    @Post('apps/{appUuid}/external-fetch')
    @OperationId('externalFetch')
    async externalFetch(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() appUuid: string,
        @Body() body: ExternalFetchRequest,
    ): Promise<ApiExternalFetchResponse> {
        if (!req.account) {
            throw new ForbiddenError('Account is required');
        }
        this.setStatus(200);
        const results = await this.getService().proxyFetch(
            req.account,
            projectUuid,
            appUuid,
            body,
        );
        return {
            status: 'ok',
            results,
        };
    }

    /**
     * Run a single test request through the same validation + fetch core as
     * the runtime proxy. Admin-only. Returns the bounded response.
     * @summary Test an external connection
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('external-connections/{connectionUuid}/test')
    @OperationId('testExternalConnection')
    async testExternalConnection(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Body() body: ApiTestExternalConnectionRequest,
    ): Promise<ApiTestExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        const results = await this.getService().testConnection(
            req.account,
            projectUuid,
            connectionUuid,
            {
                method: body.method,
                path: body.path,
                query: body.query,
                body: body.body,
                config: body.config,
            },
        );
        return { status: 'ok', results };
    }

    /**
     * Test an unsaved connection config (incl. plaintext secret) before
     * creating it. Runs through the same proxy core, persisting nothing.
     * Admin-only.
     * @summary Test an external connection config
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('external-connections/test-config')
    @OperationId('testExternalConnectionConfig')
    async testExternalConnectionConfig(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Body() body: ApiTestExternalConnectionConfigRequest,
    ): Promise<ApiTestExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        const results = await this.getService().testConfig(
            req.account,
            projectUuid,
            body.config,
            {
                method: body.method,
                path: body.path,
                query: body.query,
                body: body.body,
            },
        );
        return { status: 'ok', results };
    }

    /**
     * Ask AI to propose a connection config from a prose description. Returns
     * a proposal to prefill the create wizard — persists nothing and never
     * includes a secret. Admin-only.
     * @summary Propose an external connection config
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('external-connections/propose-config')
    @OperationId('proposeExternalConnectionConfig')
    async proposeExternalConnectionConfig(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Body() body: ApiProposeExternalConnectionConfigRequest,
    ): Promise<ApiProposeExternalConnectionConfigResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().proposeConfig(
                req.account,
                projectUuid,
                body.description,
            ),
        };
    }

    /**
     * Save a named sample (request + sanitized response) for a connection.
     * Admin-only. Stores no secrets.
     * @summary Save an external connection sample
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('201', 'Created')
    @Post('external-connections/{connectionUuid}/samples')
    @OperationId('saveExternalConnectionSample')
    async saveExternalConnectionSample(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Body() body: ApiSaveExternalConnectionSampleRequest,
    ): Promise<ApiSaveExternalConnectionSampleResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(201);
        const results = await this.getService().saveSample(
            req.account,
            projectUuid,
            connectionUuid,
            body,
        );
        return { status: 'ok', results };
    }

    /**
     * List all samples for a connection, most recent first.
     * Admin-only.
     * @summary List external connection samples
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/samples')
    @OperationId('listExternalConnectionSamples')
    async listExternalConnectionSamples(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
    ): Promise<ApiListExternalConnectionSamplesResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        const results = await this.getService().listSamples(
            req.account,
            projectUuid,
            connectionUuid,
        );
        return { status: 'ok', results };
    }

    /**
     * Delete a single sample by UUID.
     * Admin-only.
     * @summary Delete an external connection sample
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Delete('external-connections/{connectionUuid}/samples/{sampleUuid}')
    @OperationId('deleteExternalConnectionSample')
    async deleteExternalConnectionSample(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Path() sampleUuid: string,
    ): Promise<{ status: 'ok'; results: undefined }> {
        assertRegisteredAccount(req.account);
        await this.getService().deleteSample(
            req.account,
            projectUuid,
            connectionUuid,
            sampleUuid,
        );
        this.setStatus(200);
        return { status: 'ok', results: undefined };
    }

    /**
     * Whether a new live source can use an explore prefix.
     * @summary Check live source explore prefix
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('live-sources/explore-prefix')
    @OperationId('checkLiveSourceExplorePrefix')
    async checkLiveSourceExplorePrefix(
        @Path() projectUuid: string,
        @Request() req: express.Request,
        @Query() connector: ApiConnectorType,
        @Query() prefix: string,
    ): Promise<ApiExplorePrefixCheckResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().checkExplorePrefix(
                req.account,
                projectUuid,
                connector,
                prefix,
            ),
        };
    }

    /**
     * Deleted live sources this one can take the explore prefix of.
     * @summary List deleted live sources to reattach
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('external-connections/{connectionUuid}/reattach-candidates')
    @OperationId('listLiveSourceReattachCandidates')
    async listLiveSourceReattachCandidates(
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiReattachableLiveSourcesResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().listReattachableLiveSources(
                req.account,
                projectUuid,
                connectionUuid,
            ),
        };
    }

    /**
     * Gives this source a deleted source's explore prefix and field edits.
     * @summary Reattach a deleted live source
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('external-connections/{connectionUuid}/reattach')
    @OperationId('reattachLiveSource')
    async reattachLiveSource(
        @Path() projectUuid: string,
        @Path() connectionUuid: string,
        @Request() req: express.Request,
        @Body() body: ApiReattachLiveSourceRequest,
    ): Promise<ApiExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getService().reattachLiveSource(
                req.account,
                projectUuid,
                connectionUuid,
                body.deletedConnectionUuid,
            ),
        };
    }

    private getService(): ExternalConnectionService {
        return this.services.getExternalConnectionService<ExternalConnectionService>();
    }
}

@Route('/api/v1/ee/org/live-integrations')
@Hidden()
@Response<ApiErrorPayload>('default', 'Error')
export class OrgLiveIntegrationsController extends BaseController {
    /**
     * The live source integrations the caller's organization has turned on, each by its `live-source-<integration>` feature flag when it declares one
     * @summary List enabled live integrations
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOAuthScopeOperation(
            'OrgLiveIntegrationsController.getEnabledLiveIntegrations',
        ),
    ])
    @SuccessResponse('200', 'Success')
    @Get('/')
    @OperationId('getEnabledLiveIntegrations')
    async getEnabledLiveIntegrations(
        @Request() req: express.Request,
    ): Promise<ApiEnabledLiveIntegrationsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getExternalConnectionService<ExternalConnectionService>()
                .getEnabledLiveIntegrations(req.account),
        };
    }
}
