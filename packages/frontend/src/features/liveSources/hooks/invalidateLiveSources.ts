import { type QueryClient } from '@tanstack/react-query';

/**
 * Refreshes what saving a live source changes: the source list and its
 * explores, which are rebuilt by the time the save returns. The external
 * connection list still includes live sources, so it is refreshed too.
 */
export const invalidateLiveSources = (
    queryClient: QueryClient,
    projectUuid: string,
) =>
    Promise.all([
        queryClient.invalidateQueries({
            queryKey: ['live-sources', projectUuid],
        }),
        queryClient.invalidateQueries({
            queryKey: ['external-connections', projectUuid],
        }),
        queryClient.invalidateQueries({ queryKey: ['tables'] }),
    ]);
