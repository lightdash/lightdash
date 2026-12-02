import {
    assertRegisteredAccount,
    type ApiErrorPayload,
    type ApiFavoriteItems,
    type ApiSuccessEmpty,
    type ApiToggleFavorite,
    type ReorderFavoritesRequest,
    type ToggleFavoriteRequest,
} from '@lightdash/common';
import {
    Body,
    Get,
    Middlewares,
    OperationId,
    Patch,
    Path,
    Put,
    Request,
    Response,
    Route,
    SuccessResponse,
    Tags,
} from '@tsoa/runtime';
import express from 'express';
import { requireOAuthScopeOperation } from '../auth/oauthScopes/unchecked';
import { allowApiKeyAuthentication, isAuthenticated } from './authentication';
import { BaseController } from './baseController';

@Route('/api/v1/projects/{projectUuid}/favorites')
@Response<ApiErrorPayload>('default', 'Error')
@Tags('Content')
export class FavoritesController extends BaseController {
    /**
     * Get the current user's favorite items in a project
     * @summary Get favorites
     * @param projectUuid project uuid
     * @param req express request
     */
    @Middlewares([allowApiKeyAuthentication, isAuthenticated])
    @SuccessResponse('200', 'Success')
    @Get()
    @OperationId('getFavorites')
    async getFavorites(
        @Path() projectUuid: string,
        @Request() req: express.Request,
    ): Promise<ApiFavoriteItems> {
        assertRegisteredAccount(req.account);
        const items = await this.services
            .getFavoritesService()
            .getFavorites(req.account, projectUuid);
        this.setStatus(200);
        return {
            status: 'ok',
            results: items,
        };
    }

    /**
     * Toggle a favorite item for the current user
     * @summary Toggle favorite
     * @param projectUuid project uuid
     * @param req express request
     * @param body the content type and uuid to toggle
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOAuthScopeOperation('FavoritesController.toggleFavorite'),
    ])
    @SuccessResponse('200', 'Success')
    @Patch()
    @OperationId('toggleFavorite')
    async toggleFavorite(
        @Path() projectUuid: string,
        @Request() req: express.Request,
        @Body() body: ToggleFavoriteRequest,
    ): Promise<ApiToggleFavorite> {
        assertRegisteredAccount(req.account);
        const result = await this.services
            .getFavoritesService()
            .toggleFavorite(
                req.account,
                projectUuid,
                body.contentType,
                body.contentUuid,
            );
        this.setStatus(200);
        return {
            status: 'ok',
            results: result,
        };
    }

    /**
     * Set the order of the current user's favorite items in a project
     * @summary Reorder favorites
     * @param projectUuid project uuid
     * @param req express request
     * @param body every favorite in the project, in the order to show them
     */
    @Middlewares([
        allowApiKeyAuthentication,
        isAuthenticated,
        requireOAuthScopeOperation('FavoritesController.reorderFavorites'),
    ])
    @SuccessResponse('200', 'Success')
    @Put('/order')
    @OperationId('reorderFavorites')
    async reorderFavorites(
        @Path() projectUuid: string,
        @Request() req: express.Request,
        @Body() body: ReorderFavoritesRequest,
    ): Promise<ApiSuccessEmpty> {
        assertRegisteredAccount(req.account);
        await this.services
            .getFavoritesService()
            .reorderFavorites(req.account, projectUuid, body.contentUuids);
        this.setStatus(200);
        return {
            status: 'ok',
            results: undefined,
        };
    }
}
