import {
    ApiDeprecatedApiUsageCredentialCallsResponse,
    ApiDeprecatedApiUsageCredentialFixesResponse,
    ApiDeprecatedApiUsageCredentialsResponse,
    ApiDeprecatedApiUsageFilterOptionsResponse,
    ApiErrorPayload,
    assertRegisteredAccount,
    AuthType,
    DeprecatedApiUsageFilters,
    DeprecatedApiUsagePeriod,
    DeprecatedApiUsageRemovalStatus,
    DeprecatedApiUsageSortField,
    RequestMethod,
} from '@lightdash/common';
import {
    Get,
    Middlewares,
    OperationId,
    Path,
    Query,
    Request,
    Response,
    Route,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { allowApiKeyAuthentication, isAuthenticated } from './authentication';
import { BaseController } from './baseController';

const DEFAULT_PERIOD: DeprecatedApiUsagePeriod = 30;
const DEFAULT_PAGE_SIZE = 10;

const toFilters = (
    search: string | undefined,
    removalStatuses: DeprecatedApiUsageRemovalStatus[] | undefined,
    authTypes: AuthType[] | undefined,
    projects: string[] | undefined,
    requestMethods: RequestMethod[] | undefined,
): DeprecatedApiUsageFilters => ({
    search: search ?? '',
    removalStatuses: removalStatuses ?? [],
    authTypes: authTypes ?? [],
    projects: projects ?? [],
    requestMethods: requestMethods ?? [],
});

@Route('/api/v1/org/deprecated-api-usage')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Organizations')
export class DeprecatedApiUsageController extends BaseController {
    /**
     * Lists the credentials that called a deprecated API endpoint in the
     * period, one page at a time. Organization admins only.
     * @summary List credentials calling deprecated endpoints
     * @param periodDays days of usage to cover, ending today
     * @param search matches the credential, its owner, the project, the client or the endpoint
     * @param removalStatuses keep calls to endpoints with one of these removal statuses
     * @param authTypes keep calls made with one of these credential types
     * @param projects keep calls to one of these project uuids; `none` stands for calls outside any project
     * @param requestMethods keep calls made by one of these clients
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @Get('/credentials')
    @OperationId('ListDeprecatedApiUsageCredentials')
    async listCredentials(
        @Request() req: express.Request,
        @Query() periodDays?: DeprecatedApiUsagePeriod,
        @Query() page?: number,
        @Query() pageSize?: number,
        @Query() sortBy?: DeprecatedApiUsageSortField,
        @Query() sortDirection?: 'asc' | 'desc',
        @Query() search?: string,
        @Query() removalStatuses?: DeprecatedApiUsageRemovalStatus[],
        @Query() authTypes?: AuthType[],
        @Query() projects?: string[],
        @Query() requestMethods?: RequestMethod[],
    ): Promise<ApiDeprecatedApiUsageCredentialsResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.services
            .getDeprecatedApiUsageService()
            .listCredentials(
                req.account,
                periodDays ?? DEFAULT_PERIOD,
                toFilters(
                    search,
                    removalStatuses,
                    authTypes,
                    projects,
                    requestMethods,
                ),
                {
                    field: sortBy ?? 'calls',
                    desc: sortDirection !== 'asc',
                },
                {
                    page: page ?? 1,
                    pageSize: pageSize ?? DEFAULT_PAGE_SIZE,
                },
            );
        this.setStatus(200);
        return { status: 'ok', results };
    }

    /**
     * Lists the deprecated endpoints one credential called in the period,
     * one page at a time, busiest first. Organization admins only.
     * @summary List deprecated endpoints a credential calls
     * @param credentialId the `credentialId` of a listed credential
     * @param periodDays days of usage to cover, ending today
     * @param search matches the credential, its owner, the project, the client or the endpoint
     * @param removalStatuses keep calls to endpoints with one of these removal statuses
     * @param authTypes keep calls made with one of these credential types
     * @param projects keep calls to one of these project uuids; `none` stands for calls outside any project
     * @param requestMethods keep calls made by one of these clients
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @Get('/credentials/{credentialId}/calls')
    @OperationId('ListDeprecatedApiUsageCredentialCalls')
    async listCredentialCalls(
        @Request() req: express.Request,
        @Path() credentialId: string,
        @Query() periodDays?: DeprecatedApiUsagePeriod,
        @Query() page?: number,
        @Query() pageSize?: number,
        @Query() search?: string,
        @Query() removalStatuses?: DeprecatedApiUsageRemovalStatus[],
        @Query() authTypes?: AuthType[],
        @Query() projects?: string[],
        @Query() requestMethods?: RequestMethod[],
    ): Promise<ApiDeprecatedApiUsageCredentialCallsResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.services
            .getDeprecatedApiUsageService()
            .listCredentialCalls(
                req.account,
                credentialId,
                periodDays ?? DEFAULT_PERIOD,
                toFilters(
                    search,
                    removalStatuses,
                    authTypes,
                    projects,
                    requestMethods,
                ),
                {
                    page: page ?? 1,
                    pageSize: pageSize ?? DEFAULT_PAGE_SIZE,
                },
            );
        this.setStatus(200);
        return { status: 'ok', results };
    }

    /**
     * Groups everything one credential called in the period by the kind of
     * client that made the calls, since each kind is fixed differently.
     * Organization admins only.
     * @summary Get how to fix a credential's deprecated calls
     * @param credentialId the `credentialId` of a listed credential
     * @param periodDays days of usage to cover, ending today
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @Get('/credentials/{credentialId}/fixes')
    @OperationId('GetDeprecatedApiUsageCredentialFixes')
    async getCredentialFixes(
        @Request() req: express.Request,
        @Path() credentialId: string,
        @Query() periodDays?: DeprecatedApiUsagePeriod,
    ): Promise<ApiDeprecatedApiUsageCredentialFixesResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.services
            .getDeprecatedApiUsageService()
            .getCredentialFixes(
                req.account,
                credentialId,
                periodDays ?? DEFAULT_PERIOD,
            );
        this.setStatus(200);
        return { status: 'ok', results };
    }

    /**
     * Returns the values the usage lists can be filtered by, with how many
     * credentials match each one. Organization admins only.
     * @summary Get deprecated API usage filter options
     * @param periodDays days of usage to cover, ending today
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @Get('/filter-options')
    @OperationId('GetDeprecatedApiUsageFilterOptions')
    async getFilterOptions(
        @Request() req: express.Request,
        @Query() periodDays?: DeprecatedApiUsagePeriod,
    ): Promise<ApiDeprecatedApiUsageFilterOptionsResponse> {
        assertRegisteredAccount(req.account);
        const results = await this.services
            .getDeprecatedApiUsageService()
            .getFilterOptions(req.account, periodDays ?? DEFAULT_PERIOD);
        this.setStatus(200);
        return { status: 'ok', results };
    }
}
