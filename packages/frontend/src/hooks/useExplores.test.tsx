import { waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderHookWithProviders } from '../testing/testUtils';
import { useExplores } from './useExplores';

const { api, enabled } = vi.hoisted(() => ({
    api: vi.fn(),
    enabled: { current: true },
}));

vi.mock('../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => api,
}));

vi.mock('./useIndividualDbtSourceCompileEnabled', () => ({
    useIndividualDbtSourceCompileEnabled: () => enabled.current,
}));

const explores = [
    { name: 'customers', label: 'Customers', dbtSourceUuid: 'shop-uuid' },
    { name: 'crm__customers', label: 'Customers', dbtSourceUuid: 'crm-uuid' },
    { name: 'orders', label: 'Orders', dbtSourceUuid: 'shop-uuid' },
    { name: 'payments', label: 'Payments' },
];
const sources = [
    { name: 'shop', projectDbtSourceUuid: 'shop-uuid' },
    { name: 'new_crm', projectDbtSourceUuid: 'crm-uuid' },
];

beforeEach(() => {
    enabled.current = true;
    api.mockReset();
    api.mockImplementation(({ url }: { url: string }) => {
        if (url.startsWith('/projects/project/explores?'))
            return Promise.resolve(explores);
        if (url === '/projects/project/dbt-sources')
            return Promise.resolve(sources);
        throw new Error(`Unexpected request: ${url}`);
    });
});

it('gives duplicate table labels their current source names without changing table names or labels', async () => {
    const { result } = renderHookWithProviders(() => useExplores('project'));

    await waitFor(() => {
        expect(result.current.data).toEqual([
            {
                ...explores[0],
                sourceName: 'shop',
                listLabel: 'Customers · shop',
            },
            {
                ...explores[1],
                sourceName: 'new_crm',
                listLabel: 'Customers · new_crm',
            },
            { ...explores[2], sourceName: 'shop', listLabel: 'Orders' },
            explores[3],
        ]);
    });
});

it('keeps the original labels and skips the sources request with the flag off', async () => {
    enabled.current = false;
    const { result } = renderHookWithProviders(() => useExplores('project'));

    await waitFor(() => expect(result.current.data).toEqual(explores));
    expect(api).toHaveBeenCalledTimes(1);
});

it('keeps the original labels when the project has only one source', async () => {
    api.mockImplementation(({ url }: { url: string }) =>
        Promise.resolve(url.endsWith('/dbt-sources') ? [sources[0]] : explores),
    );
    const { result } = renderHookWithProviders(() => useExplores('project'));

    await waitFor(() => {
        expect(api).toHaveBeenCalledTimes(2);
        expect(result.current.data).toEqual(explores);
    });
});
