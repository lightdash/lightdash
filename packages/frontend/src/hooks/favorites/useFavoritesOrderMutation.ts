import { type ApiError, type FavoriteItems } from '@lightdash/common';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type LightdashApi } from '../../api';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';
import useToaster from '../toaster/useToaster';

const reorderFavorites = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    contentUuids: string[],
) =>
    lightdashApi<undefined>({
        url: `/projects/${projectUuid}/favorites/order`,
        method: 'PUT',
        body: JSON.stringify({ contentUuids }),
    });

type Context = { previousFavorites: FavoriteItems | undefined };

/** Saves the order of the favorites list; the list shows it straight away. */
export const useFavoritesOrderMutation = (projectUuid: string) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastApiError } = useToaster();
    const queryKey = ['favorites', projectUuid];
    const mutationKey = ['favorites_reorder', projectUuid];

    return useMutation<undefined, ApiError, FavoriteItems, Context>({
        mutationKey,
        mutationFn: (favorites) =>
            reorderFavorites(
                lightdashApi,
                projectUuid,
                favorites.map((item) => item.data.uuid),
            ),
        onMutate: async (favorites) => {
            await queryClient.cancelQueries(queryKey);
            const previousFavorites =
                queryClient.getQueryData<FavoriteItems>(queryKey);
            queryClient.setQueryData<FavoriteItems>(queryKey, favorites);
            return { previousFavorites };
        },
        onError: ({ error }, _favorites, context) => {
            queryClient.setQueryData(queryKey, context?.previousFavorites);
            showToastApiError({
                title: 'Could not reorder favorites',
                apiError: error,
            });
        },
        onSettled: async () => {
            // A refetch between two quick moves would undo the second one.
            if (queryClient.isMutating({ mutationKey }) === 1) {
                await queryClient.invalidateQueries(queryKey);
            }
        },
    });
};
