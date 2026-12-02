import { QueryClient } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { type Mock } from 'vitest';
import { sharedLightdashApi } from '../api';
import { renderHookWithProviders } from '../testing/testUtils';
import { useUpdateProjectDbtSourceMutation } from './useProjectDbtSources';

vi.mock('../api');

const mockApi = sharedLightdashApi as unknown as Mock;

describe('useUpdateProjectDbtSourceMutation', () => {
    it('refreshes the saved source before the form resets', async () => {
        const order: string[] = [];
        mockApi.mockResolvedValue({ projectDbtSourceUuid: 'source-uuid' });
        const invalidate = vi
            .spyOn(QueryClient.prototype, 'invalidateQueries')
            .mockImplementation(async () => {
                order.push('invalidate');
            });
        const { result } = renderHookWithProviders(() =>
            useUpdateProjectDbtSourceMutation('project-uuid', {
                onSuccess: () => order.push('reset'),
            }),
        );

        act(() => {
            result.current.mutate({
                projectDbtSourceUuid: 'source-uuid',
                data: { name: 'renamed' },
            });
        });

        await waitFor(() => expect(order).toContain('reset'));
        expect(order.indexOf('invalidate')).toBeLessThan(
            order.indexOf('reset'),
        );
        invalidate.mockRestore();
    });
});
