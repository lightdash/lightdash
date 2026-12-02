import {
    ApiErrorPayload,
    ApiSuccess,
    assertRegisteredAccount,
    KnexPaginateArgs,
    ParameterError,
    type ApiGetParameterDataDefaultsResults,
    type ApiGetProjectParametersListResults,
    type ApiGetProjectParametersResults,
    type LightdashProjectConfig,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import {
    Body,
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
import { toSessionUser } from '../../auth/account';
import { requireOAuthScopeOperation } from '../../auth/oauthScopes/unchecked';
import {
    allowApiKeyAuthentication,
    isAuthenticated,
    unauthorisedInDemo,
} from '../authentication';
import { BaseController } from '../baseController';

const isParameterValue = (value: unknown): value is ParameterValue =>
    typeof value === 'string' ||
    typeof value === 'number' ||
    (Array.isArray(value) &&
        (value.every((item) => typeof item === 'string') ||
            value.every((item) => typeof item === 'number')));

const parseParameterValues = (raw: string | undefined): ParametersValuesMap => {
    if (raw === undefined) return {};
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new ParameterError('parameters must be a JSON object');
    }
    if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed) ||
        !Object.values(parsed).every(isParameterValue)
    ) {
        throw new ParameterError(
            'parameters must be a JSON object of parameter values',
        );
    }
    return parsed as ParametersValuesMap;
};

@Route('/api/v2/projects/{projectUuid}/parameters')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('v2', 'Parameters')
export class ParametersController extends BaseController {
    /**
     * Get a paginated list of project parameters with search and sorting capabilities.
     * @summary List project parameters
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('/list')
    @OperationId('getProjectParametersList')
    async getParametersList(
        @Path() projectUuid: string,
        @Request() req: express.Request,
        @Query() search?: string,
        @Query() sortBy?: 'name',
        @Query() sortOrder?: 'asc' | 'desc',
        @Query() page?: number,
        @Query() pageSize?: number,
    ): Promise<ApiSuccess<ApiGetProjectParametersListResults>> {
        assertRegisteredAccount(req.account);
        let paginateArgs: KnexPaginateArgs | undefined;

        if (pageSize && page) {
            paginateArgs = {
                page,
                pageSize: Math.min(pageSize, 100), // Limit to max 100 items per page
            };
        }

        const results = await this.services
            .getProjectParametersService()
            .findProjectParametersPaginated(
                req.account,
                projectUuid,
                paginateArgs,
                { search, sortBy, sortOrder },
            );

        return {
            status: 'ok',
            results,
        };
    }

    /**
     * Get project parameters by names
     * @summary Get project parameters
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get('/')
    @OperationId('getProjectParameters')
    async getParameters(
        @Path() projectUuid: string,
        @Request() req: express.Request,
        @Query() names?: string[],
    ): Promise<ApiSuccess<ApiGetProjectParametersResults>> {
        // Not assertRegisteredAccount: this endpoint also serves embed (JWT)
        // dashboards. Project-scoped authorization happens in the service.
        const parameters = await this.services
            .getProjectParametersService()
            .findProjectParameters(req.account!, projectUuid, names);

        const results: ApiGetProjectParametersResults =
            parameters.reduce<ApiGetProjectParametersResults>(
                (acc, parameter) => {
                    acc[parameter.name] = {
                        ...parameter.config,
                        type: parameter.config.type || 'string',
                    };
                    return acc;
                },
                {},
            );

        return {
            status: 'ok',
            results,
        };
    }

    /**
     * Resolve the defaults that parameters take from the data (`default_from_dimension`), as the viewer.
     * Pass explore names to include their model-level parameters, and `parameters` (a JSON object of current values) to look up as a query with those values would.
     * A value is null when the lookup was empty, failed or not allowed; no names returns {}.
     * @summary Get parameter data defaults
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOAuthScopeOperation(
            'ParametersController.getParameterDataDefaults',
        ),
    ])
    @SuccessResponse('200', 'Success')
    @Get('/data-defaults')
    @OperationId('getParameterDataDefaults')
    async getParameterDataDefaults(
        @Path() projectUuid: string,
        @Request() req: express.Request,
        @Query() names?: string[],
        @Query() exploreNames?: string[],
        @Query() parameters?: string,
    ): Promise<ApiSuccess<ApiGetParameterDataDefaultsResults>> {
        // Not assertRegisteredAccount: embed (JWT) controls use it too; the service checks scope
        const results = await this.services
            .getAsyncQueryService()
            .getParameterDataDefaults({
                account: req.account!,
                projectUuid,
                names: names ?? [],
                exploreNames: exploreNames ?? [],
                parameterValues: parseParameterValues(parameters),
            });
        return {
            status: 'ok',
            results,
        };
    }

    /**
     * Replace all project parameters
     * @summary Replace project parameters
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        unauthorisedInDemo,
    ])
    @SuccessResponse('200', 'Success')
    @Put('/')
    @OperationId('replaceProjectParameters')
    async replaceParameters(
        @Path() projectUuid: string,
        @Request() req: express.Request,
        @Body() parameters: LightdashProjectConfig['parameters'],
    ): Promise<ApiSuccess<undefined>> {
        assertRegisteredAccount(req.account);
        await this.services.getProjectService().replaceProjectParameters({
            user: toSessionUser(req.account),
            projectUuid,
            parameters,
        });

        return {
            status: 'ok',
            results: undefined,
        };
    }
}
