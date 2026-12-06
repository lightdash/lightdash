import {
    assertRegisteredAccount,
    type ApiConnectorType,
    type ApiErrorPayload,
    type ApiExplorePrefixCheckResponse,
    type ApiExternalConnectionApiUsageResponse,
    type ApiExternalConnectionRateLimitUsageResponse,
    type ApiExternalConnectionSchemaResponse,
    type ApiLiveSourceAccessResponse,
    type ApiLiveSourceContentUsageResponse,
    type ApiLiveSourceFieldsResponse,
    type ApiLiveSourceListResponse,
    type ApiLiveSourceModelHistoryResponse,
    type ApiLiveSourceModelResponse,
    type ApiLiveSourceModelsResponse,
    type ApiLiveSourceRefreshesResponse,
    type ApiLiveSourceRefreshResponse,
    type ApiLiveSourceResponse,
    type ApiLiveStorageBrowseResponse,
    type ApiReattachableLiveSourcesResponse,
    type ApiReattachLiveSourceRequest,
    type ApiSaveLiveSourceModelRequest,
    type ApiTestExternalConnectionConfigRequest,
    type ApiTestExternalConnectionRequest,
    type ApiTestExternalConnectionResponse,
    type ApiUpdateLiveSourceCacheRequest,
    type ApiUpdateLiveSourceFieldsRequest,
    type ApiUpdateLiveSourceRateLimitsRequest,
    type CreateLiveSource,
    type LiveSourceAccessRule,
    type UpdateLiveSource,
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
import {
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
} from '../../controllers/authentication';
import { BaseController } from '../../controllers/baseController';
import { LiveSourceService } from '../services/LiveSourceService/LiveSourceService';

// Fixed paths come before `{liveSourceUuid}`: Express matches in order.
@Route('/api/v1/ee/projects/{projectUuid}/live-sources')
@Hidden()
@Response<ApiErrorPayload>('default', 'Error')
export class LiveSourceController extends BaseController {
    /**
     * List live sources for a project
     * @summary List live sources
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('/')
    @OperationId('listLiveSources')
    async listLiveSources(
        @Request() req: express.Request,
        @Path() projectUuid: string,
    ): Promise<ApiLiveSourceListResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().list(
                req.account,
                projectUuid,
            ),
        };
    }

    /**
     * Create a live source for a project
     * @summary Create live source
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('201', 'Created')
    @Post('/')
    @OperationId('createLiveSource')
    async createLiveSource(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Body() body: CreateLiveSource,
    ): Promise<ApiLiveSourceResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(201);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().create(
                req.account,
                projectUuid,
                body,
            ),
        };
    }

    /**
     * API calls and response bytes each live source has used over the query history retention window (`windowDays` on each row)
     * @summary Get live source usage
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('api-usage')
    @OperationId('getLiveSourceApiUsage')
    async getLiveSourceApiUsage(
        @Request() req: express.Request,
        @Path() projectUuid: string,
    ): Promise<ApiExternalConnectionApiUsageResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().getApiSourceUsage(
                req.account,
                projectUuid,
            ),
        };
    }

    /**
     * Whether a new live source can use an explore prefix.
     * @summary Check live source explore prefix
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('explore-prefix')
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
            results: await this.getLiveSourceService().checkExplorePrefix(
                req.account,
                projectUuid,
                connector,
                prefix,
            ),
        };
    }

    /**
     * Test an unsaved connection config (incl. plaintext secret) before
     * creating it. Runs through the same proxy core, persisting nothing.
     * Admin-only.
     * @summary Test a live source config
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('test-config')
    @OperationId('testLiveSourceConfig')
    async testLiveSourceConfig(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Body() body: ApiTestExternalConnectionConfigRequest,
    ): Promise<ApiTestExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        const results = await this.getLiveSourceService().testConfig(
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
     * Get a single live source by UUID
     * @summary Get live source
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('{liveSourceUuid}')
    @OperationId('getLiveSource')
    async getLiveSource(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
    ): Promise<ApiLiveSourceResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().get(
                req.account,
                projectUuid,
                liveSourceUuid,
            ),
        };
    }

    /**
     * Update a live source
     * @summary Update live source
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Patch('{liveSourceUuid}')
    @OperationId('updateLiveSource')
    async updateLiveSource(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Body() body: UpdateLiveSource,
    ): Promise<ApiLiveSourceResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().update(
                req.account,
                projectUuid,
                liveSourceUuid,
                body,
            ),
        };
    }

    /**
     * Delete a live source
     * @summary Delete live source
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Delete('{liveSourceUuid}')
    @OperationId('deleteLiveSource')
    async deleteLiveSource(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
    ): Promise<{ status: 'ok'; results: undefined }> {
        assertRegisteredAccount(req.account);
        await this.getLiveSourceService().delete(
            req.account,
            projectUuid,
            liveSourceUuid,
        );
        this.setStatus(200);
        return { status: 'ok', results: undefined };
    }

    /**
     * Rotate the secret of a live source
     * @summary Rotate live source secret
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('{liveSourceUuid}/rotate-secret')
    @OperationId('rotateLiveSourceSecret')
    async rotateLiveSourceSecret(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Body() body: { secret: string },
    ): Promise<ApiLiveSourceResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().rotateSecret(
                req.account,
                projectUuid,
                liveSourceUuid,
                body.secret,
            ),
        };
    }

    /**
     * Run a single test request through the same validation + fetch core as
     * the runtime proxy. Admin-only. Returns the bounded response.
     * @summary Test a live source
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('{liveSourceUuid}/test')
    @OperationId('testLiveSource')
    async testLiveSource(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Body() body: ApiTestExternalConnectionRequest,
    ): Promise<ApiTestExternalConnectionResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        const results = await this.getLiveSourceService().testConnection(
            req.account,
            projectUuid,
            liveSourceUuid,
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
     * What the live source's last schema scan found, such as PostHog event names; null when it was never scanned
     * @summary Get live source schema
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('{liveSourceUuid}/schema')
    @OperationId('getLiveSourceSchema')
    async getLiveSourceSchema(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
    ): Promise<ApiExternalConnectionSchemaResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().getApiSourceSchema(
                req.account,
                projectUuid,
                liveSourceUuid,
            ),
        };
    }

    /**
     * Lightdash's calls against the live source's rate limits: each limit in force, its usage and when it resets, the integration's own limit and any an admin set, and whether the vendor has paused the integration. Other apps on the same vendor account aren't counted.
     * @summary Get live source rate-limit usage
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('{liveSourceUuid}/rate-limits')
    @OperationId('getLiveSourceRateLimitUsage')
    async getLiveSourceRateLimitUsage(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
    ): Promise<ApiExternalConnectionRateLimitUsageResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results:
                await this.getLiveSourceService().getApiSourceRateLimitUsage(
                    req.account,
                    projectUuid,
                    liveSourceUuid,
                ),
        };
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
    @Post('{liveSourceUuid}/refresh-explores')
    @OperationId('refreshLiveSourceExplores')
    async refreshLiveSourceExplores(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
    ): Promise<ApiLiveSourceRefreshResponse> {
        assertRegisteredAccount(req.account);
        const results =
            await this.getLiveSourceService().refreshApiSourceExplores(
                req.account,
                projectUuid,
                liveSourceUuid,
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
    @Patch('{liveSourceUuid}/cache')
    @OperationId('updateLiveSourceCache')
    async updateLiveSourceCache(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Body() body: ApiUpdateLiveSourceCacheRequest,
    ): Promise<ApiLiveSourceResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().updateLiveSourceCache(
                req.account,
                projectUuid,
                liveSourceUuid,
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
    @Post('{liveSourceUuid}/cache/purge')
    @OperationId('purgeLiveSourceCache')
    async purgeLiveSourceCache(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
    ): Promise<ApiLiveSourceResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().purgeLiveSourceCache(
                req.account,
                projectUuid,
                liveSourceUuid,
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
    @Get('{liveSourceUuid}/access')
    @OperationId('getLiveSourceAccess')
    async getLiveSourceAccess(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
    ): Promise<ApiLiveSourceAccessResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().getLiveSourceAccess(
                req.account,
                projectUuid,
                liveSourceUuid,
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
    @Put('{liveSourceUuid}/access')
    @OperationId('updateLiveSourceAccess')
    async updateLiveSourceAccess(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Body() body: LiveSourceAccessRule,
    ): Promise<ApiLiveSourceAccessResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().updateLiveSourceAccess(
                req.account,
                projectUuid,
                liveSourceUuid,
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
    @Patch('{liveSourceUuid}/rate-limits')
    @OperationId('updateLiveSourceRateLimits')
    async updateLiveSourceRateLimits(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Body() body: ApiUpdateLiveSourceRateLimitsRequest,
    ): Promise<ApiLiveSourceResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results:
                await this.getLiveSourceService().updateLiveSourceRateLimits(
                    req.account,
                    projectUuid,
                    liveSourceUuid,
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
    @Get('{liveSourceUuid}/storage/browse')
    @OperationId('browseLiveSourceStorage')
    async browseLiveSourceStorage(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Query() parentId?: string,
        @Query() cursor?: string,
    ): Promise<ApiLiveStorageBrowseResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().browseLiveStorage(
                req.account,
                projectUuid,
                liveSourceUuid,
                { parentId: parentId ?? null, cursor: cursor ?? null },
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
    @Get('{liveSourceUuid}/fields')
    @OperationId('getLiveSourceFields')
    async getLiveSourceFields(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
    ): Promise<ApiLiveSourceFieldsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().getLiveSourceFields(
                req.account,
                projectUuid,
                liveSourceUuid,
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
    @Patch('{liveSourceUuid}/fields')
    @OperationId('updateLiveSourceFields')
    async updateLiveSourceFields(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Body() body: ApiUpdateLiveSourceFieldsRequest,
    ): Promise<ApiLiveSourceFieldsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().updateLiveSourceFields(
                req.account,
                projectUuid,
                liveSourceUuid,
                body.changes,
                body.exploreChanges,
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
    @Get('{liveSourceUuid}/models')
    @OperationId('getLiveSourceModels')
    async getLiveSourceModels(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
    ): Promise<ApiLiveSourceModelsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().getLiveSourceModelFiles(
                req.account,
                projectUuid,
                liveSourceUuid,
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
    @Get('{liveSourceUuid}/models/{model}/history')
    @OperationId('getLiveSourceModelHistory')
    async getLiveSourceModelHistory(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Path() model: string,
    ): Promise<ApiLiveSourceModelHistoryResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results:
                await this.getLiveSourceService().getLiveSourceModelHistory(
                    req.account,
                    projectUuid,
                    liveSourceUuid,
                    model,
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
    @Put('{liveSourceUuid}/models/{model}')
    @OperationId('saveLiveSourceModel')
    async saveLiveSourceModel(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Path() model: string,
        @Body() body: ApiSaveLiveSourceModelRequest,
    ): Promise<ApiLiveSourceModelResponse> {
        assertRegisteredAccount(req.account);
        const results =
            await this.getLiveSourceService().saveLiveSourceModelFile(
                req.account,
                projectUuid,
                liveSourceUuid,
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
    @Delete('{liveSourceUuid}/models/{model}')
    @OperationId('resetLiveSourceModel')
    async resetLiveSourceModel(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Path() model: string,
    ): Promise<{ status: 'ok'; results: undefined }> {
        assertRegisteredAccount(req.account);
        await this.getLiveSourceService().resetLiveSourceModelFile(
            req.account,
            projectUuid,
            liveSourceUuid,
            model,
        );
        this.setStatus(200);
        return { status: 'ok', results: undefined };
    }

    /**
     * The Refreshes that found the live source's catalog changed upstream,
     * newest first, with the tables and columns each found new, gone or
     * different. Needs the same access as editing the source.
     * @summary List a live source's Refreshes that changed its catalog
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('{liveSourceUuid}/refreshes')
    @OperationId('getLiveSourceRefreshes')
    async getLiveSourceRefreshes(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
    ): Promise<ApiLiveSourceRefreshesResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().getLiveSourceRefreshes(
                req.account,
                projectUuid,
                liveSourceUuid,
            ),
        };
    }

    /**
     * List the saved charts on one explore of a live source, or on one
     * of its fields, and the dashboards showing them: what switching it off
     * stops. Needs the same access as editing the source.
     * @summary List content using a live source explore or field
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('{liveSourceUuid}/content-usage')
    @OperationId('getLiveSourceContentUsage')
    async getLiveSourceContentUsage(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Query() exploreName: string,
        @Query() fieldName?: string,
    ): Promise<ApiLiveSourceContentUsageResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results:
                await this.getLiveSourceService().getLiveSourceContentUsage(
                    req.account,
                    projectUuid,
                    liveSourceUuid,
                    exploreName,
                    fieldName ?? null,
                ),
        };
    }

    /**
     * Deleted live sources this one can take the explore prefix of.
     * @summary List deleted live sources to reattach
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('{liveSourceUuid}/reattach-candidates')
    @OperationId('listLiveSourceReattachCandidates')
    async listLiveSourceReattachCandidates(
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiReattachableLiveSourcesResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results:
                await this.getLiveSourceService().listReattachableLiveSources(
                    req.account,
                    projectUuid,
                    liveSourceUuid,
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
    @Post('{liveSourceUuid}/reattach')
    @OperationId('reattachLiveSource')
    async reattachLiveSource(
        @Path() projectUuid: string,
        @Path() liveSourceUuid: string,
        @Request() req: express.Request,
        @Body() body: ApiReattachLiveSourceRequest,
    ): Promise<ApiLiveSourceResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.getLiveSourceService().reattachLiveSource(
                req.account,
                projectUuid,
                liveSourceUuid,
                body.deletedConnectionUuid,
            ),
        };
    }

    private getLiveSourceService(): LiveSourceService {
        return this.services.getLiveSourceService<LiveSourceService>();
    }
}
