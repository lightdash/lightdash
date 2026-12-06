import { type QueryClient } from '@tanstack/react-query';

/** Refreshes the connection list after a data app connection is saved. */
export const invalidateSavedConnection = (
    queryClient: QueryClient,
    projectUuid: string,
) =>
    queryClient.invalidateQueries({
        queryKey: ['external-connections', projectUuid],
    });
