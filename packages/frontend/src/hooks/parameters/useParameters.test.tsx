import { type ParameterDefinitions } from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useContext, useState, type PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { sharedLightdashApi } from '../../api';
import EmbedProviderContext from '../../ee/providers/Embed/context';
import { ParameterInput } from '../../features/parameters/components/ParameterInput';
import { renderWithProviders } from '../../testing/testUtils';
import {
    isDataDefaultUnavailable,
    useExploreParameterDataDefaults,
    useParameters,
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

    const render = (defs: ParameterDefinitions) =>
        renderHook(
            () =>
                useExploreParameterDataDefaults(
                    'project-uuid',
                    'orders',
                    defs,
                    null,
                ),
            { wrapper },
        );

    it("requests the explore's data defaults and fills them in", async () => {
        mockApi.mockResolvedValue({
            'orders.as_of': '2026-09-01',
            'orders.both': null,
        });
        const { result } = render(definitions);

        // Nothing until the values arrive, so controls don't flash an error and tiles wait
        expect(result.current).toBeUndefined();
        await waitFor(() => expect(result.current).toBeDefined());
        const resolved = result.current!;
        expect(resolved['orders.as_of']?.default).toBe('2026-09-01');
        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/projects/project-uuid/parameters/data-defaults?names=orders.as_of&names=orders.both&exploreNames=orders',
            }),
        );
        // The data default wins over a static one, like on the server
        expect(isDataDefaultUnavailable(resolved['orders.both'])).toBe(true);
        expect(isDataDefaultUnavailable(resolved['orders.as_of'])).toBe(false);
        expect(resolved['orders.region']).toEqual(definitions['orders.region']);
    });

    it('shows the error in the control when the request fails', async () => {
        mockApi.mockRejectedValue(new Error('network'));
        const { result } = render({ 'orders.as_of': fromData });
        await waitFor(() => expect(result.current).toBeDefined());

        // A copy (e.g. label overrides) keeps the error
        const { getByText } = renderWithProviders(
            <ParameterInput
                paramKey="orders.as_of"
                parameter={{
                    ...result.current!['orders.as_of'],
                    label: 'Overridden',
                }}
                value={null}
                onParameterChange={vi.fn()}
            />,
        );
        expect(
            getByText("Couldn't load the default value"),
        ).toBeInTheDocument();
    });

    it('looks up only the data defaults the query references, none before it references any', async () => {
        mockApi.mockResolvedValue({ 'orders.as_of': '2026-09-01' });
        const { result, rerender } = renderHook(
            ({ references }: { references: string[] }) =>
                useExploreParameterDataDefaults(
                    'project-uuid',
                    'orders',
                    definitions,
                    references,
                ),
            { wrapper, initialProps: { references: [] as string[] } },
        );
        expect(result.current).toBe(definitions);
        expect(mockApi).not.toHaveBeenCalled();

        rerender({ references: ['orders.as_of'] });
        await waitFor(() => expect(result.current).toBeDefined());
        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/projects/project-uuid/parameters/data-defaults?names=orders.as_of&exploreNames=orders',
            }),
        );
    });

    it("sends the other parameters' current values, so the default matches the query", async () => {
        mockApi.mockResolvedValue({ 'orders.as_of': '2026-09-01' });
        const { result } = renderHook(
            () =>
                useExploreParameterDataDefaults(
                    'project-uuid',
                    'orders',
                    { 'orders.as_of': fromData },
                    null,
                    { 'orders.as_of': '2020-01-01', region: 'APAC' },
                ),
            { wrapper },
        );
        await waitFor(() => expect(result.current).toBeDefined());
        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: `/projects/project-uuid/parameters/data-defaults?names=orders.as_of&exploreNames=orders&parameters=${encodeURIComponent(
                    JSON.stringify({ region: 'APAC' }),
                )}`,
            }),
        );
    });

    it('makes no request when no parameter has a data default', () => {
        const { result } = render({
            'orders.region': { label: 'Region', default: 'EU' },
        });
        expect(result.current?.['orders.region']?.default).toBe('EU');
        expect(mockApi).not.toHaveBeenCalled();
    });
});

describe('data default lookups', () => {
    beforeEach(() => vi.clearAllMocks());

    it('never reports a definition nothing looked up as unavailable', () => {
        expect(isDataDefaultUnavailable(fromData)).toBe(false);
    });

    it('runs no lookup when listing every parameter (SQL editor autocomplete)', async () => {
        mockApi.mockResolvedValue({ as_of: fromData });
        const { result } = renderHook(
            () => useParameters('project-uuid', undefined),
            { wrapper },
        );

        await waitFor(() => expect(result.current.data).toBeDefined());
        expect(result.current.data?.as_of).toEqual(fromData);
        expect(mockApi).toHaveBeenCalledTimes(1);
        expect(mockApi).not.toHaveBeenCalledWith(
            expect.objectContaining({
                url: expect.stringContaining('/parameters/data-defaults'),
            }),
        );
    });

    it('looks the data defaults up again for a rotated embed token', async () => {
        mockApi.mockResolvedValue({ 'orders.as_of': '2026-09-01' });
        const queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false } },
        });
        let rotateToken: (token: string) => void = () => {};
        const EmbedWrapper = ({ children }: PropsWithChildren) => {
            const defaults = useContext(EmbedProviderContext);
            const [embedToken, setEmbedToken] = useState('token-a');
            rotateToken = setEmbedToken;
            return (
                <QueryClientProvider client={queryClient}>
                    <EmbedProviderContext.Provider
                        value={{ ...defaults, embedToken }}
                    >
                        {children}
                    </EmbedProviderContext.Provider>
                </QueryClientProvider>
            );
        };
        const { result } = renderHook(
            () =>
                useExploreParameterDataDefaults(
                    'project-uuid',
                    'orders',
                    { 'orders.as_of': fromData },
                    null,
                ),
            { wrapper: EmbedWrapper },
        );
        await waitFor(() => expect(result.current).toBeDefined());
        expect(mockApi).toHaveBeenCalledTimes(1);

        await act(async () => rotateToken('token-b'));
        await waitFor(() => expect(mockApi).toHaveBeenCalledTimes(2));
    });

    it("shows no other viewer's values while a rotated token's parameters load", async () => {
        const queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false } },
        });
        let rotateToken: (token: string) => void = () => {};
        const EmbedWrapper = ({ children }: PropsWithChildren) => {
            const defaults = useContext(EmbedProviderContext);
            const [embedToken, setEmbedToken] = useState('token-a');
            rotateToken = setEmbedToken;
            return (
                <QueryClientProvider client={queryClient}>
                    <EmbedProviderContext.Provider
                        value={{ ...defaults, embedToken }}
                    >
                        {children}
                    </EmbedProviderContext.Provider>
                </QueryClientProvider>
            );
        };
        mockApi.mockImplementation(async ({ url }: { url: string }) =>
            url.includes('data-defaults')
                ? { as_of: '2026-09-01' }
                : { as_of: fromData },
        );
        const { result } = renderHook(
            ({ references }: { references: string[] }) =>
                useParameters('project-uuid', references),
            {
                wrapper: EmbedWrapper,
                initialProps: { references: ['as_of'] },
            },
        );
        await waitFor(() =>
            expect(result.current.data?.as_of?.default).toBe('2026-09-01'),
        );

        mockApi.mockReturnValue(new Promise(() => {}));
        await act(async () => rotateToken('token-b'));
        expect(result.current.data).toBeUndefined();
    });

    it('keeps the previous values for the same viewer while new ones load', async () => {
        mockApi.mockImplementation(async ({ url }: { url: string }) =>
            url.includes('data-defaults')
                ? { as_of: '2026-09-01' }
                : { as_of: fromData },
        );
        const { result, rerender } = renderHook(
            ({ references }: { references: string[] }) =>
                useParameters('project-uuid', references),
            { wrapper, initialProps: { references: ['as_of'] } },
        );
        await waitFor(() =>
            expect(result.current.data?.as_of?.default).toBe('2026-09-01'),
        );

        mockApi.mockReturnValue(new Promise(() => {}));
        rerender({ references: ['as_of', 'region'] });
        expect(result.current.data?.as_of?.default).toBe('2026-09-01');
    });
});
