import {
    ApiColorPaletteResponse,
    ApiColorPalettesResponse,
    ApiCreatedColorPaletteResponse,
    ApiCreateGroupResponse,
    ApiCreateOrganizationRequest,
    ApiEnableLearnResponse,
    ApiEnsurePlaygroundProjectResponse,
    ApiErrorPayload,
    ApiGroupListResponse,
    ApiImpersonationOrganizationSettingsResponse,
    ApiLearnAccessResponse,
    ApiOrganization,
    ApiOrganizationAllowedEmailDomains,
    ApiOrganizationMemberProfile,
    ApiOrganizationMemberProfiles,
    ApiOrganizationProjects,
    ApiReassignUserDashboardsResponse,
    ApiReassignUserSchedulersResponse,
    ApiSuccessEmpty,
    ApiUserDashboardsSummaryResponse,
    ApiUserSchedulersSummaryResponse,
    assertRegisteredAccount,
    CreateColorPalette,
    CreateGroup,
    EnsurePlaygroundProjectRequest,
    getRequestMethod,
    KnexPaginateArgs,
    LightdashRequestMethodHeader,
    OrganizationMemberProfileUpdate,
    ReassignUserDashboardsRequest,
    ReassignUserSchedulersRequest,
    UpdateAllowedEmailDomains,
    UpdateColorPalette,
    UpdateImpersonationOrganizationSettings,
    UpdateOrganization,
    UUID,
    type ApiCreateProjectResults,
    type ApiSuccess,
    type CreateProjectOptionalCredentials,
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
    Put,
    Query,
    Request,
    Response,
    Route,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { toSessionUser } from '../auth/account';
import { requireOperationAccess } from '../auth/operationAccess/guardedOperations';
import { getRequestClientAddress } from '../utils/requestClientAddress';
import {
    allowApiKeyAuthentication,
    getDeprecatedRouteMiddleware,
    interactiveBrowserSessionOnly,
    isAuthenticated,
    unauthorisedInDemo,
    unauthorisedWhileImpersonating,
} from './authentication';
import { BaseController } from './baseController';

@Route('/api/v1/org')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Organizations')
export class OrganizationController extends BaseController {
    /**
     * Get the current user's organization
     * @summary Get current organization
     * @param req express request
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess('OrganizationController.getOrganization'),
    ])
    @Get()
    @OperationId('GetMyOrganization')
    async getOrganization(
        @Request() req: express.Request,
    ): Promise<ApiOrganization> {
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .get(req.account!),
        };
    }

    /**
     * Creates a new organization, the current user becomes the Admin of the new organization.
     * This is only available to users that are not already in an organization.
     * @summary Create organization
     * @param req express request
     * @param body the new organization settings
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess('OrganizationController.createOrganization'),
    ])
    @Put()
    @OperationId('CreateOrganization')
    async createOrganization(
        @Request() req: express.Request,
        @Body() body: ApiCreateOrganizationRequest,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getOrganizationService()
            .createAndJoinOrgForAccount(req.account, body, {
                ip: getRequestClientAddress(req),
                userAgent: req.get('user-agent'),
            });
        const sessionUser = await req.services
            .getUserService()
            .getSessionByUserUuid(req.account.user.userUuid);
        await new Promise<void>((resolve, reject) => {
            req.login(sessionUser, (err) => {
                if (err) {
                    reject(err);
                }
                resolve();
            });
        });
        this.setStatus(200);
        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Update the current user's organization
     * @summary Update current organization
     * @param req express request
     * @param body the new organization settings
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Patch()
    @OperationId('UpdateMyOrganization')
    async updateOrganization(
        @Request() req: express.Request,
        @Body() body: UpdateOrganization,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getOrganizationService()
            .updateOrg(toSessionUser(req.account), body);
        this.setStatus(200);
        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Deletes an organization and all users inside that organization
     * @summary Delete organization
     * @param req express request
     * @param organizationUuid the uuid of the organization to delete
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Delete('{organizationUuid}')
    @OperationId('DeleteMyOrganization')
    async deleteOrganization(
        @Request() req: express.Request,
        @Path() organizationUuid: string,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getOrganizationService()
            .delete(organizationUuid, toSessionUser(req.account));
        await new Promise<void>((resolve, reject) => {
            req.session.destroy((err) => {
                if (err) {
                    reject(err);
                }
                resolve();
            });
        });
        this.setStatus(200);
        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Gets all projects of the current user's organization
     * @summary List organization projects
     * @param req express request
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess('OrganizationController.getProjects'),
    ])
    @Get('/projects')
    @OperationId('ListOrganizationProjects')
    async getProjects(
        @Request() req: express.Request,
    ): Promise<ApiOrganizationProjects> {
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .getProjects(req.account!),
        };
    }

    /**
     * Gets all the members of the current user's organization
     * @summary List organization members
     * @param req express request
     * @param projectUuid filter users who can view this project
     * @param sortBy column to sort by (name sorts by full name, falling back to email)
     * @param sortDirection sort direction (asc or desc)
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @Get('/users')
    @OperationId('ListOrganizationMembers')
    async getOrganizationMembers(
        @Request() req: express.Request,
        @Query() includeGroups?: number,
        @Query() pageSize?: number,
        @Query() page?: number,
        @Query() searchQuery?: string,
        @Query() projectUuid?: string,
        @Query() googleOidcOnly?: boolean,
        @Query() sortBy?: 'name',
        @Query() sortDirection?: 'asc' | 'desc',
    ): Promise<ApiOrganizationMemberProfiles> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        let paginateArgs: KnexPaginateArgs | undefined;

        if (pageSize && page) {
            paginateArgs = {
                page,
                pageSize,
            };
        }

        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .getUsers(
                    toSessionUser(req.account),
                    includeGroups,
                    paginateArgs,
                    searchQuery,
                    projectUuid,
                    googleOidcOnly,
                    sortBy && sortDirection
                        ? { sortBy, sortDirection }
                        : undefined,
                ),
        };
    }

    /**
     * Get the member profile for a user in the current user's organization by uuid
     * @summary Get organization member by UUID
     * @param req express request
     * @param userUuid the uuid of the user
     *
     * @deprecated Use the GET /api/v1/org/users list endpoint instead
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        getDeprecatedRouteMiddleware(new Date('2026-06-10'), {
            removeOn: new Date('2027-01-15'),
            suffixMessage:
                'Use the GET /api/v1/org/users list endpoint instead.',
        }),
    ])
    @Get('/users/{userUuid}')
    @OperationId('GetOrganizationMemberByUuid')
    @Deprecated()
    async getOrganizationMemberByUuid(
        @Request() req: express.Request,
        @Path() userUuid: UUID,
    ): Promise<ApiOrganizationMemberProfile> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .getMemberByUuid(toSessionUser(req.account), userUuid),
        };
    }

    /**
     * Get the member profile for a user in the current user's organization by email
     * @summary Get organization member by email
     * @param req express request
     * @param email the email of the user
     *
     * @deprecated Use the GET /api/v1/org/users list endpoint instead
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        getDeprecatedRouteMiddleware(new Date('2026-06-10'), {
            removeOn: new Date('2027-01-15'),
            suffixMessage:
                'Use the GET /api/v1/org/users list endpoint instead.',
        }),
    ])
    @Get('/users/email/{email}')
    @OperationId('GetOrganizationMemberByEmail')
    @Deprecated()
    async getOrganizationMemberByEmail(
        @Request() req: express.Request,
        @Path() email: string,
    ): Promise<ApiOrganizationMemberProfile> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .getMemberByEmail(toSessionUser(req.account), email),
        };
    }

    /**
     * Updates the membership profile for a user in the current user's organization
     * @summary Update organization member
     * @param req express request
     * @param userUuid the uuid of the user to update
     * @param body the new membership profile
     *
     * @deprecated Use the /api/v2/org/assignments/user/{userId} endpoint instead
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
        getDeprecatedRouteMiddleware(new Date('2025-08-27'), {
            removeOn: new Date('2027-01-15'),
            suffixMessage:
                'Use the /api/v2/org/assignments/user/{userId} endpoint instead.',
        }),
    ])
    @Deprecated()
    @Patch('/users/{userUuid}')
    @OperationId('UpdateOrganizationMember')
    @Tags('Roles & Permissions')
    async updateOrganizationMember(
        @Request() req: express.Request,
        @Path() userUuid: string,
        @Body() body: OrganizationMemberProfileUpdate,
    ): Promise<ApiOrganizationMemberProfile> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .updateMember(toSessionUser(req.account), userUuid, body),
        };
    }

    /**
     * Deletes a user from the current user's organization
     * @summary Delete organization member
     * @param req express request
     * @param userUuid the uuid of the user to delete
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @Delete('/user/{userUuid}')
    @OperationId('DeleteOrganizationMember')
    async deleteUser(
        @Request() req: express.Request,
        @Path() userUuid: string,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getUserService()
            .delete(toSessionUser(req.account), userUuid);
        this.setStatus(200);
        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Signs a member of the current user's organization out of all browser
     * sessions. Their personal access tokens keep working.
     * @summary Sign out organization member
     * @param req express request
     * @param userUuid the uuid of the member to sign out
     */
    @Middlewares([
        isAuthenticated,
        unauthorisedInDemo,
        unauthorisedWhileImpersonating,
        interactiveBrowserSessionOnly,
    ])
    @Post('/users/{userUuid}/sign-out')
    @OperationId('SignOutOrganizationMember')
    async signOutOrganizationMember(
        @Request() req: express.Request,
        @Path() userUuid: string,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getUserService()
            .signOutOrganizationMember(toSessionUser(req.account), userUuid, {
                ip: getRequestClientAddress(req),
                userAgent: req.get('user-agent'),
            });
        this.setStatus(200);
        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Signs every member of the current user's organization out of all
     * browser sessions, including the current user. Personal access tokens
     * keep working.
     * @summary Sign out all organization members
     * @param req express request
     */
    @Middlewares([
        isAuthenticated,
        unauthorisedInDemo,
        unauthorisedWhileImpersonating,
        interactiveBrowserSessionOnly,
    ])
    @Post('/users/sign-out')
    @OperationId('SignOutAllOrganizationMembers')
    async signOutAllOrganizationMembers(
        @Request() req: express.Request,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getUserService()
            .signOutAllOrganizationMembers(toSessionUser(req.account), {
                ip: getRequestClientAddress(req),
                userAgent: req.get('user-agent'),
            });
        this.setStatus(200);
        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Gets a summary of scheduled deliveries owned by a user across all projects
     * @summary Get user schedulers
     * @param req express request
     * @param userUuid the uuid of the user
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess(
            'OrganizationController.getUserSchedulersSummary',
        ),
    ])
    @Get('/user/{userUuid}/schedulers-summary')
    @OperationId('GetUserSchedulersSummary')
    async getUserSchedulersSummary(
        @Request() req: express.Request,
        @Path() userUuid: string,
    ): Promise<ApiUserSchedulersSummaryResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .getUserSchedulersSummary(toSessionUser(req.account), userUuid),
        };
    }

    /**
     * Reassigns all scheduled deliveries from one user to another
     * @summary Reassign schedulers
     * @param req express request
     * @param userUuid the uuid of the user whose schedulers will be reassigned
     * @param body the new owner details
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @Patch('/user/{userUuid}/reassign-schedulers')
    @OperationId('ReassignUserSchedulers')
    async reassignUserSchedulers(
        @Request() req: express.Request,
        @Path() userUuid: string,
        @Body() body: ReassignUserSchedulersRequest,
    ): Promise<ApiReassignUserSchedulersResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getSchedulerService()
                .reassignUserSchedulers(
                    toSessionUser(req.account),
                    userUuid,
                    body.newOwnerUserUuid,
                ),
        };
    }

    /**
     * Gets a summary of dashboards owned by a user across all projects
     * @summary Get user dashboards
     * @param req express request
     * @param userUuid the uuid of the user
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess(
            'OrganizationController.getUserDashboardsSummary',
        ),
    ])
    @Get('/user/{userUuid}/dashboards-summary')
    @OperationId('GetUserDashboardsSummary')
    async getUserDashboardsSummary(
        @Request() req: express.Request,
        @Path() userUuid: UUID,
    ): Promise<ApiUserDashboardsSummaryResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getDashboardService()
                .getUserDashboardsSummary(toSessionUser(req.account), userUuid),
        };
    }

    /**
     * Transfers ownership of all dashboards from one user to another
     * @summary Reassign dashboards
     * @param req express request
     * @param userUuid the uuid of the user whose dashboards will be reassigned
     * @param body the new owner details
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
        requireOperationAccess('OrganizationController.reassignUserDashboards'),
    ])
    @Patch('/user/{userUuid}/reassign-dashboards')
    @OperationId('ReassignUserDashboards')
    async reassignUserDashboards(
        @Request() req: express.Request,
        @Path() userUuid: UUID,
        @Body() body: ReassignUserDashboardsRequest,
    ): Promise<ApiReassignUserDashboardsResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getDashboardService()
                .reassignUserDashboards(
                    toSessionUser(req.account),
                    userUuid,
                    body.newOwnerUserUuid,
                ),
        };
    }

    /**
     * Gets the allowed email domains for the current user's organization
     * @summary List allowed email domains
     * @param req express request
     */
    @Middlewares([isAuthenticated])
    @Get('/allowedEmailDomains')
    @OperationId('ListOrganizationEmailDomains')
    async getOrganizationAllowedEmailDomains(
        @Request() req: express.Request,
    ): Promise<ApiOrganizationAllowedEmailDomains> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .getAllowedEmailDomains(toSessionUser(req.account)),
        };
    }

    /**
     * Updates the allowed email domains for the current user's organization
     * @summary Update allowed email domains
     * @param req express request
     * @param body the new allowed email domains
     */
    @Middlewares([isAuthenticated, unauthorisedInDemo])
    @Patch('/allowedEmailDomains')
    @OperationId('UpdateOrganizationEmailDomains')
    async updateOrganizationAllowedEmailDomains(
        @Request() req: express.Request,
        @Body() body: UpdateAllowedEmailDomains,
    ): Promise<ApiOrganizationAllowedEmailDomains> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .updateAllowedEmailDomains(toSessionUser(req.account), body),
        };
    }

    /**
     * Creates a new group in the current user's organization
     * @summary Create group
     * @param req express request
     * @param body the new group details
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @Post('/groups')
    @OperationId('CreateGroupInOrganization')
    async createGroup(
        @Request() req: express.Request,
        @Body() body: CreateGroup,
    ): Promise<ApiCreateGroupResponse> {
        assertRegisteredAccount(req.account);
        const group = await this.services
            .getOrganizationService()
            .addGroupToOrganization(toSessionUser(req.account), body);
        this.setStatus(201);
        return {
            status: 'ok',
            results: group,
        };
    }

    /**
     * Gets all the groups in the current user's organization
     * @summary List organization groups
     * @param req
     * @param includeMembers number of members to include
     * @param sortBy column to sort by
     * @param sortDirection sort direction (asc or desc)
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess(
            'OrganizationController.listGroupsInOrganization',
        ),
    ])
    @Get('/groups')
    @OperationId('ListGroupsInOrganization')
    async listGroupsInOrganization(
        @Request() req: express.Request,
        @Query() page?: number,
        @Query() pageSize?: number,
        @Query() includeMembers?: number,
        @Query() searchQuery?: string,
        @Query() sortBy?: 'name',
        @Query() sortDirection?: 'asc' | 'desc',
    ): Promise<ApiGroupListResponse> {
        assertRegisteredAccount(req.account);
        let paginateArgs: KnexPaginateArgs | undefined;

        if (pageSize && page) {
            paginateArgs = {
                page,
                pageSize,
            };
        }

        const groups = await this.services
            .getOrganizationService()
            .listGroupsInOrganization(
                toSessionUser(req.account),
                includeMembers,
                paginateArgs,
                searchQuery,
                sortBy && sortDirection ? { sortBy, sortDirection } : undefined,
            );

        this.setStatus(200);

        return {
            status: 'ok',
            results: groups,
        };
    }

    /**
     * Create a new color palette
     * @summary Create color palette
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @Post('/color-palettes')
    @OperationId('CreateColorPalette')
    async createColorPalette(
        @Request() req: express.Request,
        @Body() body: CreateColorPalette,
    ): Promise<ApiCreatedColorPaletteResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(201);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .createColorPalette(toSessionUser(req.account), body),
        };
    }

    /**
     * List all color palettes in the organization
     * @summary List color palettes
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess('OrganizationController.getColorPalettes'),
    ])
    @Get('/color-palettes')
    @OperationId('ListColorPalettes')
    async getColorPalettes(
        @Request() req: express.Request,
    ): Promise<ApiColorPalettesResponse> {
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .getColorPalettes(req.account!),
        };
    }

    /**
     * Update a color palette
     * @summary Update color palette
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @Patch('/color-palettes/{colorPaletteUuid}')
    @OperationId('UpdateColorPalette')
    async updateColorPalette(
        @Request() req: express.Request,
        @Path() colorPaletteUuid: string,
        @Body() body: UpdateColorPalette,
    ): Promise<ApiColorPaletteResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .updateColorPalette(
                    toSessionUser(req.account),
                    colorPaletteUuid,
                    body,
                ),
        };
    }

    /**
     * Delete a color palette
     * @summary Delete color palette
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @Delete('/color-palettes/{colorPaletteUuid}')
    @OperationId('DeleteColorPalette')
    async deleteColorPalette(
        @Request() req: express.Request,
        @Path() colorPaletteUuid: string,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getOrganizationService()
            .deleteColorPalette(toSessionUser(req.account), colorPaletteUuid);
        this.setStatus(200);
        return {
            status: 'ok',
            results: undefined,
        };
    }

    /**
     * Set a color palette as the active palette
     * @summary Set active color palette
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @Post('/color-palettes/{colorPaletteUuid}/active')
    @OperationId('SetActiveColorPalette')
    async setActiveColorPalette(
        @Request() req: express.Request,
        @Path() colorPaletteUuid: string,
    ): Promise<ApiColorPaletteResponse> {
        assertRegisteredAccount(req.account);
        this.setStatus(200);
        return {
            status: 'ok',
            results: await this.services
                .getOrganizationService()
                .setActiveColorPalette(
                    toSessionUser(req.account),
                    colorPaletteUuid,
                ),
        };
    }

    /**
     * Create a new project in the organization
     * @summary Create project
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
        requireOperationAccess('OrganizationController.createProject'),
    ])
    @Post('/projects')
    @OperationId('CreateProject')
    async createProject(
        @Request() req: express.Request,
        @Body() body: CreateProjectOptionalCredentials,
    ): Promise<ApiSuccess<ApiCreateProjectResults>> {
        assertRegisteredAccount(req.account);
        const results = await this.services
            .getProjectService()
            .createWithoutCompile(
                toSessionUser(req.account),
                body,
                getRequestMethod(req.header(LightdashRequestMethodHeader)),
                undefined,
                body.asyncCopyContent
                    ? { mode: 'async', compile: null }
                    : { mode: 'sync' },
            );

        return {
            status: 'ok',
            results,
        };
    }

    /**
     * Return the organization's existing project or provision its sample-data
     * playground on a licensed instance.
     * @summary Ensure playground project
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @Post('/playground-projects/ensure')
    @OperationId('EnsurePlaygroundProject')
    async ensurePlaygroundProject(
        @Request() req: express.Request,
        @Body() body?: EnsurePlaygroundProjectRequest,
    ): Promise<ApiEnsurePlaygroundProjectResponse> {
        assertRegisteredAccount(req.account);
        const user = toSessionUser(req.account);
        return {
            status: 'ok',
            results: await this.services
                .getProjectService()
                .ensurePlaygroundProject(user, body?.trigger),
        };
    }

    /**
     * Enable Learn for the current organization: create the training project
     * with the caller as its admin. Org admins only. Idempotent.
     * @summary Enable Learn
     * @param req express request
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @Post('/training-project')
    @OperationId('EnableLearn')
    async enableLearn(
        @Request() req: express.Request,
    ): Promise<ApiEnableLearnResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.services
                .getProjectService()
                .enableLearn(toSessionUser(req.account)),
        };
    }

    /**
     * Everything the caller can do, anywhere: the scopes they hold through
     * their organization role, any organization-level custom roles, and
     * every project role they hold directly or through a group. The Learn
     * library shows those features and keeps the rest behind a toggle.
     * @summary Get Learn access
     * @param req express request
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess('OrganizationController.getLearnAccess'),
    ])
    @Get('/training-project/access')
    @OperationId('GetLearnAccess')
    async getLearnAccess(
        @Request() req: express.Request,
    ): Promise<ApiLearnAccessResponse> {
        assertRegisteredAccount(req.account);
        return {
            status: 'ok',
            results: await this.services
                .getRolesService()
                .getLearnAccess(toSessionUser(req.account)),
        };
    }

    /**
     * Get the impersonation setting for the current organization
     * @summary Get impersonation settings
     * @param req express request
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOperationAccess(
            'OrganizationController.getImpersonationSettings',
        ),
    ])
    @Get('/impersonation')
    @OperationId('GetImpersonationSettings')
    async getImpersonationSettings(
        @Request() req: express.Request,
    ): Promise<ApiImpersonationOrganizationSettingsResponse> {
        assertRegisteredAccount(req.account);
        const enabled = await this.services
            .getOrganizationService()
            .getImpersonationEnabled(toSessionUser(req.account));

        return {
            status: 'ok',
            results: {
                organizationUuid: req.account.organization.organizationUuid!,
                impersonationEnabled: enabled,
            },
        };
    }

    /**
     * Update the impersonation setting for the current organization
     * @summary Update impersonation settings
     * @param req express request
     * @param body the new impersonation settings
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @Patch('/impersonation')
    @OperationId('UpdateImpersonationSettings')
    async updateImpersonationSettings(
        @Request() req: express.Request,
        @Body() body: UpdateImpersonationOrganizationSettings,
    ): Promise<ApiImpersonationOrganizationSettingsResponse> {
        assertRegisteredAccount(req.account);
        await this.services
            .getOrganizationService()
            .updateImpersonationEnabled(
                toSessionUser(req.account),
                body.impersonationEnabled,
            );

        return {
            status: 'ok',
            results: {
                organizationUuid: req.account.organization.organizationUuid!,
                impersonationEnabled: body.impersonationEnabled,
            },
        };
    }
}
