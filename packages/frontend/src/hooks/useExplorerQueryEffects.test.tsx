import { type Explore } from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { type PropsWithChildren } from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import {
    createExplorerStore,
    explorerActions,
} from '../features/explorer/store';
import { useExplorerQueryEffects } from './useExplorerQueryEffects';

vi.mock('./useExplore', () => ({
    useExploreByProjectUuid: () => ({
        data: { name: 'orders', tables: {} } as unknown as Explore,
    }),
}));
vi.mock('../providers/Explorer/useQueryExecutor', () => ({
    useQueryExecutor: () => [
        { query: { isFetched: false, isFetching: false }, queryResults: {} },
    ],
}));
vi.mock('./health/useHealth', () => ({ default: () => ({ data: undefined }) }));
vi.mock('./useQueryCostEstimate', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useQueryCostEstimateSettings: () => null,
}));
vi.mock('../components/RunQuerySettings/useAutoFetch', () => ({
    useAutoFetch: () => ({ isEnabled: false }),
}));
vi.mock('./useProjectUuid', () => ({ useProjectUuid: () => 'p' }));

it('holds a requested run until the data default is looked up, then runs with it', () => {
    const store = createExplorerStore();
    const ranWith = () =>
        store.getState().explorer.queryExecution.validQueryArgs?.parameters;
    [
        explorerActions.setTableName('orders'),
        explorerActions.setDimensions(['orders_id']),
        explorerActions.setParameterDataDefaults({
            as_of: { status: 'loading' },
        }),
        explorerActions.requestQueryExecution(),
    ].forEach(store.dispatch);
    renderHook(() => useExplorerQueryEffects(), {
        wrapper: ({ children }: PropsWithChildren) => (
            <QueryClientProvider client={new QueryClient()}>
                <Provider store={store}>
                    <MemoryRouter>{children}</MemoryRouter>
                </Provider>
            </QueryClientProvider>
        ),
    });
    expect(ranWith()).toBeUndefined();

    act(() => {
        store.dispatch(
            explorerActions.setParameterDataDefaults({
                as_of: { status: 'ready', value: '2026-03-04' },
            }),
        );
    });
    expect(ranWith()).toEqual({ as_of: '2026-03-04' });
    expect(store.getState().explorer.queryExecution.pendingFetch).toBe(false);
});
