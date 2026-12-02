import {
    AnyType,
    ApiErrorPayload,
    ApiJobStatusResponse,
    ApiReassignSchedulerOwnerResponse,
    ApiScheduledJobsResponse,
    ApiSchedulerAndTargetsResponse,
    ApiSchedulerLogsResponse,
    ApiSchedulerRunLogsResponse,
    ApiSchedulerRunsResponse,
    ApiSchedulersResponse,
    ApiTestSchedulerResponse,
    assertRegisteredAccount,
    KnexPaginateArgs,
    ReassignSchedulerOwnerRequest,
    SchedulerJobStatus,
    SchedulerRunStatus,
    UUID,
} from '@lightdash/common';
import {
    Body,
    Delete,
    Deprecated,
    Get,
    Middlewares,
    OperationId,
    Patch,
    Path,
    Post,
    Query,
    Request,
    Response,
    Route,
    SuccessResponse,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { toSessionUser } from '../auth/account';
import { requireOAuthScopeOperation } from '../auth/oauthScopes/unchecked';
import {
    parseEnumList,
    parseUuidList,
    parseWhitelistedList,
} from '../utils/inputValidation';
import {
    allowApiKeyAuthentication,
    getDeprecatedRouteMiddleware,
    isAuthenticated,
    unauthorisedInDemo,
} from './authentication';
import { BaseController } from './baseController';
import { VALID_SCHEDULER_RUN_DESTINATIONS } from './schedulerConstants';

@Route('/api/v1/schedulers')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Schedulers')
export class SchedulerController extends BaseController {
    /**
     * Get scheduled logs
     * @summary Get scheduler logs
     * @param req express request
     * @param projectUuid The uuid of the project
     * @param pageSize number of items per page
     * @param page page number
     * @param searchQuery search query to filter logs by scheduler name
     * @param statuses filter by log statuses (comma-separated)
     * @param createdByUserUuids filter by creator user UUIDs (comma-separated)
     * @param needsAttention show only deliveries automatically paused after a problem
     * @param destinations filter by destination types (comma-separated: email, slack, msteams, googlechat)
     *
     * @deprecated Use GET /api/v1/schedulers/{projectUuid}/runs instead
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        getDeprecatedRouteMiddleware(new Date('2026-06-10'), {
            suffixMessage:
                'Use GET /api/v1/schedulers/{projectUuid}/runs instead.',
        }),
    ])
    @SuccessResponse('200', 'Success')
    @Get('/{projectUuid}/logs')
    @OperationId('getSchedulerLogs')
    @Deprecated()
    async getLogs(
        @Path() projectUuid: string,
        @Request() req: express.Request,
        @Query() pageSize?: number,
        @Query() page?: number,
        @Query() searchQuery?: string,
        @Query() statuses?: string,
        @Query() createdByUserUuids?: string,
        @Query() destinations?: string,
    ): Promise<ApiSchedulerLogsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);

        let paginateArgs: KnexPaginateArgs | undefined;
        if (pageSize && page) {
            paginateArgs = {
                page,
                pageSize,
            };
        }

        const filters = {
            statuses: statuses
                ? (statuses.split(',') as SchedulerJobStatus[])
                : undefined,
            createdByUserUuids: createdByUserUuids
                ? createdByUserUuids.split(',')
                : undefined,
            destinations: destinations ? destinations.split(',') : undefined,
        };

        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .getSchedulerLogs(
                    toSessionUser(req.account),
                    projectUuid,
                    paginateArgs,
                    searchQuery,
                    filters,
                ),
        };
    }

    /**
     * Get paginated scheduler runs with aggregated child job counts
     * @summary List scheduler runs
     * @param req express request
     * @param projectUuid The uuid of the project
     * @param pageSize number of items per page
     * @param page page number
     * @param searchQuery search query to filter runs by scheduler name
     * @param sortBy column to sort by (scheduledTime, createdAt)
     * @param sortDirection sort direction (asc or desc)
     * @param schedulerUuids filter by specific scheduler UUIDs (comma-separated)
     * @param statuses filter by run statuses (comma-separated: completed, partial_failure, failed, running, scheduled)
     * @param createdByUserUuids filter by creator user UUIDs (comma-separated)
     * @param needsAttention show only deliveries automatically paused after a problem
     * @param destinations filter by destination types (comma-separated: email, slack, msteams, googlechat)
     * @param resourceType filter by resource type (chart or dashboard)
     * @param resourceUuids filter by resource UUIDs (comma-separated)
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('/{projectUuid}/runs')
    @OperationId('getSchedulerRuns')
    async getRuns(
        @Path() projectUuid: string,
        @Request() req: express.Request,
        @Query() pageSize?: number,
        @Query() page?: number,
        @Query() searchQuery?: string,
        @Query() sortBy?: 'scheduledTime' | 'createdAt',
        @Query() sortDirection?: 'asc' | 'desc',
        @Query() schedulerUuids?: string,
        @Query() statuses?: string,
        @Query() createdByUserUuids?: string,
        @Query() destinations?: string,
        @Query() resourceType?: 'chart' | 'dashboard',
        @Query() resourceUuids?: string,
    ): Promise<ApiSchedulerRunsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);

        let paginateArgs: KnexPaginateArgs | undefined;
        if (pageSize && page) {
            paginateArgs = {
                page,
                pageSize,
            };
        }

        const sort =
            sortBy && sortDirection
                ? { column: sortBy, direction: sortDirection }
                : undefined;

        const filters = {
            schedulerUuids: parseUuidList(schedulerUuids, 'schedulerUuids'),
            statuses: parseEnumList(statuses, SchedulerRunStatus, 'statuses'),
            createdByUserUuids: parseUuidList(
                createdByUserUuids,
                'createdByUserUuids',
            ),
            destinations: parseWhitelistedList(
                destinations,
                VALID_SCHEDULER_RUN_DESTINATIONS,
                'destinations',
            ),
            resourceType,
            resourceUuids: parseUuidList(resourceUuids, 'resourceUuids'),
        };

        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .getSchedulerRuns(
                    toSessionUser(req.account),
                    projectUuid,
                    paginateArgs,
                    searchQuery,
                    sort,
                    filters,
                ),
        };
    }

    /** @summary List runs for one scheduler */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @Get('/{schedulerUuid}/history')
    @OperationId('getSingleSchedulerRuns')
    async getSingleSchedulerRuns(
        @Path() schedulerUuid: UUID,
        @Request() req: express.Request,
        @Query() pageSize?: number,
        @Query() page?: number,
        @Query() searchQuery?: string,
        @Query() sortBy?: 'scheduledTime' | 'createdAt',
        @Query() sortDirection?: 'asc' | 'desc',
        @Query() statuses?: string,
        @Query() destinations?: string,
    ): Promise<ApiSchedulerRunsResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .getSingleSchedulerRuns(
                    toSessionUser(req.account),
                    schedulerUuid,
                    pageSize && page ? { page, pageSize } : undefined,
                    searchQuery,
                    sortBy && sortDirection
                        ? { column: sortBy, direction: sortDirection }
                        : undefined,
                    {
                        statuses: parseEnumList(
                            statuses,
                            SchedulerRunStatus,
                            'statuses',
                        ),
                        destinations: parseWhitelistedList(
                            destinations,
                            VALID_SCHEDULER_RUN_DESTINATIONS,
                            'destinations',
                        ),
                    },
                ),
        };
    }

    /**
     * Get detailed logs for a specific scheduler run
     * @summary Get run logs
     * @param req express request
     * @param runId The ID of the run (parent job ID)
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('/runs/{runId}/logs')
    @OperationId('getRunLogs')
    async getRunLogs(
        @Path() runId: string,
        @Request() req: express.Request,
    ): Promise<ApiSchedulerRunLogsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);

        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .getRunLogs(toSessionUser(req.account), runId),
        };
    }

    /**
     * List all schedulers for the current user across all projects with pagination, search, sorting, and filtering
     * @summary List user schedulers
     * @param req express request
     * @param pageSize number of items per page
     * @param page page number
     * @param searchQuery search query to filter schedulers by name
     * @param sortBy column to sort by
     * @param sortDirection sort direction (asc or desc)
     * @param formats filter by scheduler formats (comma-separated)
     * @param resourceType filter by resource type (chart or dashboard)
     * @param resourceUuids filter by resource UUIDs (comma-separated)
     * @param enabled filter by whether the delivery is enabled
     * @param destinations filter by destination types (comma-separated: email, slack, msteams, googlechat)
     * @param includeLatestRun include latest run information for each scheduler
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('user-schedulers')
    @OperationId('listUserSchedulers')
    async getUserSchedulers(
        @Request() req: express.Request,
        @Query() pageSize?: number,
        @Query() page?: number,
        @Query() searchQuery?: string,
        @Query() sortBy?: 'name' | 'createdAt',
        @Query() sortDirection?: 'asc' | 'desc',
        @Query() formats?: string,
        @Query() resourceType?: 'chart' | 'dashboard',
        @Query() resourceUuids?: string,
        @Query() destinations?: string,
        @Query() includeLatestRun?: boolean,
        @Query() needsAttention?: boolean,
        @Query() enabled?: boolean,
    ): Promise<ApiSchedulersResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        let paginateArgs: KnexPaginateArgs | undefined;

        if (pageSize && page) {
            paginateArgs = {
                page,
                pageSize,
            };
        }

        let sort: { column: string; direction: 'asc' | 'desc' } | undefined;
        if (sortBy && sortDirection) {
            sort = {
                column: sortBy,
                direction: sortDirection,
            };
        }

        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .getUserSchedulers(
                    toSessionUser(req.account),
                    paginateArgs,
                    searchQuery,
                    sort,
                    {
                        formats: formats ? formats.split(',') : undefined,
                        resourceType,
                        resourceUuids: resourceUuids
                            ? resourceUuids.split(',')
                            : undefined,
                        needsAttention,
                        enabled,
                        destinations: destinations
                            ? destinations.split(',')
                            : undefined,
                    },
                    includeLatestRun,
                ),
        };
    }

    /**
     * List all schedulers with pagination, search, sorting, and filtering
     * @summary List schedulers
     * @param req express request
     * @param projectUuid
     * @param pageSize number of items per page
     * @param page page number
     * @param searchQuery search query to filter schedulers by name
     * @param sortBy column to sort by
     * @param sortDirection sort direction (asc or desc)
     * @param createdByUserUuids filter by creator user UUIDs (comma-separated)
     * @param formats filter by scheduler formats (comma-separated)
     * @param resourceType filter by resource type (chart or dashboard)
     * @param resourceUuids filter by resource UUIDs (comma-separated)
     * @param enabled filter by whether the delivery is enabled
     * @param destinations filter by destination types (comma-separated: email, slack, msteams, googlechat)
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('/{projectUuid}/list')
    @OperationId('ListSchedulers')
    async getSchedulers(
        @Request() req: express.Request,
        @Path() projectUuid: string,
        @Query() pageSize?: number,
        @Query() page?: number,
        @Query() searchQuery?: string,
        @Query() sortBy?: 'name' | 'createdAt',
        @Query() sortDirection?: 'asc' | 'desc',
        @Query() createdByUserUuids?: string,
        @Query() formats?: string,
        @Query() resourceType?: 'chart' | 'dashboard',
        @Query() resourceUuids?: string,
        @Query() destinations?: string,
        @Query() includeLatestRun?: boolean,
        @Query() needsAttention?: boolean,
        @Query() enabled?: boolean,
    ): Promise<ApiSchedulersResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        let paginateArgs: KnexPaginateArgs | undefined;

        if (pageSize && page) {
            paginateArgs = {
                page,
                pageSize,
            };
        }

        let sort: { column: string; direction: 'asc' | 'desc' } | undefined;
        if (sortBy && sortDirection) {
            sort = {
                column: sortBy,
                direction: sortDirection,
            };
        }

        const filters = {
            createdByUserUuids: createdByUserUuids
                ? createdByUserUuids.split(',')
                : undefined,
            formats: formats ? formats.split(',') : undefined,
            resourceType,
            resourceUuids: resourceUuids ? resourceUuids.split(',') : undefined,
            destinations: destinations ? destinations.split(',') : undefined,
            needsAttention,
            enabled,
        };

        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .getSchedulers(
                    toSessionUser(req.account),
                    projectUuid,
                    paginateArgs,
                    searchQuery,
                    sort,
                    filters,
                    includeLatestRun,
                ),
        };
    }

    /**
     * Get a scheduler
     * @summary Get scheduler
     * @param schedulerUuid The uuid of the scheduler to update
     * @param req express request
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('{schedulerUuid}')
    @OperationId('getScheduler')
    async get(
        @Path() schedulerUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiSchedulerAndTargetsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .getScheduler(toSessionUser(req.account), schedulerUuid),
        };
    }

    /**
     * Update a scheduler
     * @summary Update scheduler
     * @param schedulerUuid The uuid of the scheduler to update
     * @param req express request
     * @param body the new scheduler data
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('201', 'Updated')
    @Patch('{schedulerUuid}')
    @OperationId('updateScheduler')
    async patch(
        @Path() schedulerUuid: string,
        @Request() req: express.Request,
        @Body() body: AnyType, // TODO: It should be UpdateSchedulerAndTargetsWithoutId but tsoa returns an error
    ): Promise<ApiSchedulerAndTargetsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .updateScheduler(
                    toSessionUser(req.account),
                    schedulerUuid,
                    body,
                ),
        };
    }

    /**
     * Set scheduler enabled
     * @summary Update scheduler enabled status
     * @param schedulerUuid The uuid of the scheduler to update
     * @param req express request
     * @param body the enabled flag
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
        requireOAuthScopeOperation('SchedulerController.patchEnabled'),
    ])
    @SuccessResponse('201', 'Updated')
    @Patch('{schedulerUuid}/enabled')
    @OperationId('updateSchedulerEnabled')
    async patchEnabled(
        @Path() schedulerUuid: string,
        @Request() req: express.Request,
        @Body() body: { enabled: boolean },
    ): Promise<ApiSchedulerAndTargetsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .setSchedulerEnabled(
                    toSessionUser(req.account),
                    schedulerUuid,
                    body.enabled,
                ),
        };
    }

    /**
     * Reassign ownership of multiple schedulers
     * @summary Reassign scheduler owner
     * @param projectUuid The uuid of the project
     * @param req express request
     * @param body the scheduler UUIDs and new owner UUID
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Patch('/{projectUuid}/reassign-owner')
    @OperationId('reassignSchedulerOwner')
    async reassignOwner(
        @Path() projectUuid: string,
        @Request() req: express.Request,
        @Body() body: ReassignSchedulerOwnerRequest,
    ): Promise<ApiReassignSchedulerOwnerResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .reassignSchedulerOwner(
                    toSessionUser(req.account),
                    projectUuid,
                    body.schedulerUuids,
                    body.newOwnerUserUuid,
                ),
        };
    }

    /**
     * Delete a scheduler
     * @summary Delete scheduler
     * @param schedulerUuid The uuid of the scheduler to delete
     * @param req express request
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
        requireOAuthScopeOperation('SchedulerController.delete'),
    ])
    @SuccessResponse('201', 'Deleted')
    @Delete('{schedulerUuid}')
    @OperationId('deleteScheduler')
    async delete(
        @Path() schedulerUuid: string,
        @Request() req: express.Request,
    ): Promise<{
        status: 'ok';
        results: undefined;
    }> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        await this.services
            .getSchedulerService()
            .deleteScheduler(toSessionUser(req.account), schedulerUuid);
        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Get scheduled jobs
     * @summary Get scheduled jobs
     * @param schedulerUuid The uuid of the scheduler to update
     * @param req express request
     *
     * @deprecated This endpoint will be removed; there is no replacement
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        getDeprecatedRouteMiddleware(new Date('2026-06-10'), {
            suffixMessage:
                'This endpoint will be removed; there is no replacement.',
        }),
        requireOAuthScopeOperation('SchedulerController.getJobs'),
    ])
    @SuccessResponse('200', 'Success')
    @Get('{schedulerUuid}/jobs')
    @OperationId('getScheduledJobs')
    @Deprecated()
    async getJobs(
        @Path() schedulerUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiScheduledJobsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .getScheduledJobs(toSessionUser(req.account), schedulerUuid),
        };
    }

    /**
     * Get a generic job status
     * This method can be used when polling from the frontend
     * @summary Get scheduler job status
     * @param jobId the jobId for the status to check
     * @param req express request
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('job/{jobId}/status')
    @OperationId('getSchedulerJobStatus')
    async getSchedulerStatus(
        @Path() jobId: string,
        @Request() req: express.Request,
    ): Promise<ApiJobStatusResponse> {
        this.setStatus(200);
        const { status, details } = await this.services
            .getSchedulerService()
            .getJobStatus(req.account!, jobId);
        return {
            status: 'ok',
            results: {
                status: status as SchedulerJobStatus,
                details,
            },
        };
    }

    /**
     * Send a scheduler now before saving it
     * @summary Send scheduler
     * @param req express request
     * @param body the create scheduler data
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Post('send')
    @OperationId('sendScheduler')
    async post(
        @Request() req: express.Request,
        @Body() body: AnyType, // TODO: It should be CreateSchedulerAndTargets but tsoa returns an error
    ): Promise<ApiTestSchedulerResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);

        return {
            status: 'ok',
            results: {
                jobId: (
                    await this.services
                        .getSchedulerService()
                        .sendScheduler(toSessionUser(req.account), body)
                ).jobId,
            },
        };
    }

    /**
     * Send an existing scheduler now by its uuid
     * @summary Send scheduler by uuid
     * @param schedulerUuid The uuid of the scheduler to send now
     * @param req express request
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
        requireOAuthScopeOperation('SchedulerController.postByUuid'),
    ])
    @SuccessResponse('200', 'Success')
    @Post('{schedulerUuid}/send')
    @OperationId('sendSchedulerByUuid')
    async postByUuid(
        @Path() schedulerUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiTestSchedulerResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: {
                jobId: (
                    await this.services
                        .getSchedulerService()
                        .sendSchedulerByUuid(
                            toSessionUser(req.account),
                            schedulerUuid,
                        )
                ).jobId,
            },
        };
    }
}
