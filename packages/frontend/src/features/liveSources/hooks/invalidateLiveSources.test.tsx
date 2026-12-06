import {
    type CreateLiveSource,
    type LiveSource,
    type UpdateLiveSource,
} from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type FC, type PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockedLightdashApi } from '../../../testing/mockedLightdashApi';
import { useCreateLiveSource } from './useCreateLiveSource';
import { useFinishGoogleLiveSource } from './usePendingGoogleLiveSource';
import { useUpdateLiveSource } from './useUpdateLiveSource';

vi.mock('../../../api');
vi.mock('../../../hooks/toaster/useToaster', () => ({
    default: () => ({
        showToastSuccess: vi.fn(),
        showToastApiError: vi.fn(),
    }),
}));

const projectUuid = 'project-1';
const liveSourcesKey = ['live-sources', projectUuid];
const connectionsKey = ['external-connections', projectUuid];
const exploreListKey = ['tables', projectUuid, 'filtered'];
const exploreKey = ['tables', 'posthog_events', projectUuid];

const setup = <T,>(useHook: () => T) => {
    const queryClient = new QueryClient({
        defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
        },
    });
    [liveSourcesKey, connectionsKey, exploreListKey, exploreKey].forEach(
        (key) => queryClient.setQueryData(key, []),
    );
    const wrapper: FC<PropsWithChildren> = ({ children }) => (
        <QueryClientProvider client={queryClient}>
            {children}
        </QueryClientProvider>
    );
    const { result } = renderHook(useHook, { wrapper });
    const isInvalidated = (key: string[]) =>
        queryClient.getQueryState(key)?.isInvalidated;
    return { result, isInvalidated };
};

const mockSavedLiveSource = () =>
    mockedLightdashApi.mockResolvedValue({
        kind: 'live_source',
    } as LiveSource as never);

const createParams = {
    projectUuid,
    data: {} as CreateLiveSource,
};
const updateParams = {
    projectUuid,
    connectionUuid: 'connection-1',
    data: {} as UpdateLiveSource,
};

describe('invalidating after saving a live source', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('refreshes the explore list when a live source is added', async () => {
        mockSavedLiveSource();
        const { result, isInvalidated } = setup(useCreateLiveSource);

        result.current.mutate(createParams);

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(isInvalidated(exploreListKey)).toBe(true);
        expect(isInvalidated(liveSourcesKey)).toBe(true);
        expect(isInvalidated(connectionsKey)).toBe(true);
    });

    it('refreshes explores when a live source is edited', async () => {
        mockSavedLiveSource();
        const { result, isInvalidated } = setup(useUpdateLiveSource);

        result.current.mutate(updateParams);

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(isInvalidated(exploreListKey)).toBe(true);
        expect(isInvalidated(exploreKey)).toBe(true);
    });

    it('refreshes the explore list when a Google property is picked', async () => {
        mockSavedLiveSource();
        const { result, isInvalidated } = setup(() =>
            useFinishGoogleLiveSource(projectUuid),
        );

        result.current.mutate('property-1');

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(isInvalidated(exploreListKey)).toBe(true);
        expect(isInvalidated(liveSourcesKey)).toBe(true);
        expect(isInvalidated(connectionsKey)).toBe(true);
    });
});
