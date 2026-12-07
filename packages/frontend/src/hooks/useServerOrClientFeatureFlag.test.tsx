import { FeatureFlags } from '@lightdash/common';
import {
    focusManager,
    QueryClient,
    QueryClientProvider,
} from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { useIndividualDbtSourceCompileEnabled } from './useIndividualDbtSourceCompileEnabled';
import {
    refetchFeatureFlags,
    useServerFeatureFlag,
} from './useServerOrClientFeatureFlag';

vi.mock('../api');

import { sharedLightdashApi } from '../api';

const mockApi = sharedLightdashApi as unknown as Mock;

const createQueryClient = () =>
    new QueryClient({
        defaultOptions: {
            queries: { retry: false, staleTime: 30000 },
            mutations: { retry: false },
        },
    });

const createWrapper = (queryClient: QueryClient) =>
    function Wrapper({ children }: PropsWithChildren) {
        return (
            <QueryClientProvider client={queryClient}>
                {children}
            </QueryClientProvider>
        );
    };

describe('refetchFeatureFlags', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // Flags resolve per org on the server, so a value cached before the org (or
    // its first project) existed is wrong for the rest of the session. Because
    // the query sets refetchOnMount: false, invalidating is not enough — the
    // next page to mount would still read the stale value.
    it('refreshes flags cached by an unmounted consumer', async () => {
        const queryClient = createQueryClient();
        const wrapper = createWrapper(queryClient);

        mockApi.mockResolvedValueOnce({ id: 'a-flag', enabled: false });
        const first = renderHook(() => useServerFeatureFlag('a-flag'), {
            wrapper,
        });
        await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
        first.unmount();

        mockApi.mockResolvedValueOnce({ id: 'a-flag', enabled: true });
        await refetchFeatureFlags(queryClient);

        const second = renderHook(() => useServerFeatureFlag('a-flag'), {
            wrapper,
        });
        await waitFor(() =>
            expect(second.result.current.data?.enabled).toBe(true),
        );
        expect(mockApi).toHaveBeenCalledTimes(2);
    });
});

describe('useServerFeatureFlag', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('picks up a flag changed on the server when the window regains focus', async () => {
        const queryClient = new QueryClient({
            defaultOptions: {
                queries: { retry: false, staleTime: 0 },
            },
        });
        mockApi.mockResolvedValueOnce({ id: 'a-flag', enabled: false });
        const { result } = renderHook(() => useServerFeatureFlag('a-flag'), {
            wrapper: createWrapper(queryClient),
        });
        await waitFor(() => expect(result.current.data?.enabled).toBe(false));

        mockApi.mockResolvedValueOnce({ id: 'a-flag', enabled: true });
        act(() => {
            focusManager.setFocused(false);
            focusManager.setFocused(true);
        });

        await waitFor(() => expect(result.current.data?.enabled).toBe(true));
        focusManager.setFocused(undefined);
    });
});

describe('useIndividualDbtSourceCompileEnabled', () => {
    it.each([false, true])('uses the server value %s', async (enabled) => {
        const id = FeatureFlags.IndividualDbtSourceCompile;
        const queryClient = createQueryClient();
        mockApi.mockResolvedValueOnce({ id, enabled });

        const { result } = renderHook(useIndividualDbtSourceCompileEnabled, {
            wrapper: createWrapper(queryClient),
        });

        await waitFor(() =>
            expect(queryClient.getQueryData(['feature-flag', id])).toEqual({
                id,
                enabled,
            }),
        );
        await waitFor(() => expect(result.current).toBe(enabled));
        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                method: 'GET',
                url: `/feature-flag/${id}`,
                version: 'v2',
            }),
        );
    });
});
