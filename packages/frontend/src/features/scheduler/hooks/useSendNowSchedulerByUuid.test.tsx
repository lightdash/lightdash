import { PartialFailureType, SchedulerJobStatus } from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useDashboardSchedulers } from './useDashboardSchedulers';
import { useSendNowSchedulerByUuid } from './useScheduler';

const { api, toaster } = vi.hoisted(() => ({
    api: vi.fn(),
    toaster: {
        showToastInfo: vi.fn(),
        showToastError: vi.fn(),
        showToastApiError: vi.fn(),
        showToastSuccess: vi.fn(),
        showToastWarning: vi.fn(),
    },
}));

vi.mock('../../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => api,
}));
vi.mock('../../../hooks/toaster/useToaster', () => ({
    default: () => toaster,
}));

beforeEach(() => vi.clearAllMocks());

const renderSendNow = () => {
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(
        () => ({
            send: useSendNowSchedulerByUuid('delivery'),
            list: useDashboardSchedulers({ dashboardUuid: 'dashboard' }),
        }),
        { wrapper },
    );
};

it('warns and refreshes the open dashboard delivery list when the worker finds no destinations', async () => {
    let enabled = true;
    api.mockImplementation(async ({ url }: { url: string }) => {
        if (url.startsWith('/dashboards/dashboard/schedulers?')) {
            return { data: [{ schedulerUuid: 'delivery', enabled }] };
        }
        if (url === '/schedulers/delivery/send') return { jobId: 'job' };
        if (url === '/schedulers/job/job/status') {
            enabled = false;
            return {
                status: SchedulerJobStatus.COMPLETED,
                details: {
                    partialFailures: [
                        { type: PartialFailureType.MISSING_TARGETS },
                    ],
                },
            };
        }
        throw new Error('Unexpected request: ' + url);
    });
    const { result } = renderSendNow();
    const isEnabled = () => result.current.list.data?.pages[0].data[0]?.enabled;
    await waitFor(() => expect(isEnabled()).toBe(true));
    await act(async () => {
        await result.current.send.mutateAsync();
    });
    await waitFor(() =>
        expect(toaster.showToastWarning).toHaveBeenCalledOnce(),
    );
    await waitFor(() => expect(isEnabled()).toBe(false));
    expect(toaster.showToastSuccess).not.toHaveBeenCalled();
});

it('keeps the success confirmation for a completed send with no failures', async () => {
    api.mockImplementation(async ({ url }: { url: string }) => {
        if (url.startsWith('/dashboards/dashboard/schedulers?'))
            return { data: [] };
        if (url === '/schedulers/delivery/send') return { jobId: 'job' };
        return { status: SchedulerJobStatus.COMPLETED, details: {} };
    });
    const { result } = renderSendNow();
    await act(async () => {
        await result.current.send.mutateAsync();
    });
    await waitFor(() =>
        expect(toaster.showToastSuccess).toHaveBeenCalledOnce(),
    );
    expect(toaster.showToastWarning).not.toHaveBeenCalled();
});
