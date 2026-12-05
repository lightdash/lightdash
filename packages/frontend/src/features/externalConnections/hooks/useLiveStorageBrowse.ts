import { type ApiError, type LiveStorageBrowsePage } from '@lightdash/common';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';

type BrowseParams = {
    projectUuid: string;
    connectionUuid: string;
    /** The folder to list; null for the root. */
    parentId: string | null;
};

/** A folder of a storage source, a page at a time as the picker scrolls. */
export const useLiveStorageBrowse = ({
    projectUuid,
    connectionUuid,
    parentId,
}: BrowseParams) => {
    const lightdashApi = useLightdashApi();
    return useInfiniteQuery<LiveStorageBrowsePage, ApiError>({
        queryKey: [
            'live-storage-browse',
            projectUuid,
            connectionUuid,
            parentId,
        ],
        queryFn: ({ pageParam }) => {
            const query = new URLSearchParams();
            if (parentId) query.set('parentId', parentId);
            if (typeof pageParam === 'string') query.set('cursor', pageParam);
            const search = query.toString();
            return lightdashApi<LiveStorageBrowsePage>({
                url: `/ee/projects/${projectUuid}/external-connections/${connectionUuid}/storage/browse${search ? `?${search}` : ''}`,
                method: 'GET',
                body: undefined,
            });
        },
        getNextPageParam: (page) => page.cursor ?? undefined,
    });
};
