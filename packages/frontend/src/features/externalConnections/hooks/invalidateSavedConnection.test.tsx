import {
    type CreateExternalConnection,
    type ExternalConnection,
} from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type FC, type PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockedLightdashApi } from '../../../testing/mockedLightdashApi';
import { useCreateExternalConnection } from './useCreateExternalConnection';

vi.mock('../../../api');
vi.mock('../../../hooks/toaster/useToaster', () => ({
    default: () => ({
        showToastSuccess: vi.fn(),
        showToastApiError: vi.fn(),
    }),
}));

const projectUuid = 'project-1';
const connectionsKey = ['external-connections', projectUuid];
const exploreListKey = ['tables', projectUuid, 'filtered'];

const setup = <T,>(useHook: () => T) => {
    const queryClient = new QueryClient({
        defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
        },
    });
    [connectionsKey, exploreListKey].forEach((key) =>
        queryClient.setQueryData(key, []),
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

const mockSavedConnection = () =>
    mockedLightdashApi.mockResolvedValue({
        kind: 'data_app',
    } as ExternalConnection as never);

const createParams = {
    projectUuid,
    data: {} as CreateExternalConnection,
};
describe('invalidating explores after saving a connection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('leaves explores alone for a data app connection', async () => {
        mockSavedConnection();
        const { result, isInvalidated } = setup(useCreateExternalConnection);

        result.current.mutate(createParams);

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(isInvalidated(connectionsKey)).toBe(true);
        expect(isInvalidated(exploreListKey)).toBe(false);
    });
});
