import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type FC, type PropsWithChildren } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../../../providers/ReactQuery/createQueryClient';
import { mockedLightdashApi } from '../../../testing/mockedLightdashApi';
import { useGetComments } from './useComments';

vi.mock('../../../api');

describe('useGetComments', () => {
    it('asks once for the comments of a dashboard that no longer exists', async () => {
        mockedLightdashApi.mockRejectedValue({
            status: 'error',
            error: { name: 'NotFoundError', statusCode: 404, message: '' },
        });
        const client = createQueryClient();
        const wrapper: FC<PropsWithChildren> = ({ children }) => (
            <QueryClientProvider client={client}>
                {children}
            </QueryClientProvider>
        );
        const { result } = renderHook(
            () => useGetComments('dashboard', 'project', true),
            { wrapper },
        );
        await waitFor(() => expect(result.current.isError).toBe(true));
        await new Promise((resolve) => {
            setTimeout(resolve, 1500);
        });
        expect(mockedLightdashApi).toHaveBeenCalledTimes(1);
    });
});
