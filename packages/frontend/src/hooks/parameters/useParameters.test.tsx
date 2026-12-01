import { type ParameterDefinitions } from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { sharedLightdashApi } from '../../api';
import {
    isDataDefaultUnavailable,
    useExploreParameterDataDefaults,
} from './useParameters';

vi.mock('../../api');

const mockApi = sharedLightdashApi as unknown as Mock;

const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider
        client={
            new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
    >
        {children}
    </QueryClientProvider>
);

const fromData = {
    label: 'As of',
    type: 'date' as const,
    default_from_dimension: {
        model: 'orders',
        dimension: 'order_date',
        aggregate: 'max' as const,
    },
};
const definitions: ParameterDefinitions = {
    'orders.as_of': fromData,
    'orders.both': { ...fromData, default: 'today' },
    'orders.region': { label: 'Region', default: 'EU' },
};

describe('useExploreParameterDataDefaults', () => {
    beforeEach(() => vi.clearAllMocks());

    it("requests the explore's data defaults and fills them in", async () => {
        mockApi.mockResolvedValue({
            'orders.as_of': '2026-09-01',
            'orders.both': null,
        });
        const { result } = renderHook(
            () =>
                useExploreParameterDataDefaults(
                    'project-uuid',
                    'orders',
                    definitions,
                ),
            { wrapper },
        );

        // Data-default parameters wait for their values instead of showing an error
        expect(Object.keys(result.current)).toEqual(['orders.region']);
        await waitFor(() =>
            expect(result.current['orders.as_of']?.default).toBe('2026-09-01'),
        );
        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/projects/project-uuid/parameters/data-defaults?names=orders.as_of&names=orders.both&exploreNames=orders',
            }),
        );
        // The data default wins over a static one, like on the server
        expect(isDataDefaultUnavailable(result.current['orders.both'])).toBe(
            true,
        );
        expect(isDataDefaultUnavailable(result.current['orders.as_of'])).toBe(
            false,
        );
        expect(result.current['orders.region']).toEqual(
            definitions['orders.region'],
        );
    });

    it('makes no request when no parameter has a data default', () => {
        const { result } = renderHook(
            () =>
                useExploreParameterDataDefaults('project-uuid', 'orders', {
                    'orders.region': { label: 'Region', default: 'EU' },
                }),
            { wrapper },
        );
        expect(result.current['orders.region']?.default).toBe('EU');
        expect(mockApi).not.toHaveBeenCalled();
    });
});
