// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const PROJECT_UUID = '6f9d77c3-06b1-4d93-a5ae-3eb68145fc93';

const lightdashApi = vi.fn();

vi.mock('../api');

vi.mock('../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => lightdashApi,
}));

vi.mock('../providers/ActiveJob/useActiveJob', () => ({
    default: () => ({ setActiveJobId: vi.fn() }),
}));

vi.mock('../providers/Tracking/useTracking', () => ({
    default: () => ({ track: vi.fn() }),
}));

vi.mock('./toaster/useToaster', () => ({
    default: () => ({
        showToastError: vi.fn(),
        showToastApiError: vi.fn(),
        showToastSuccess: vi.fn(),
        addToastError: vi.fn(),
    }),
}));

vi.mock('./user/useAccount', () => ({
    useAccount: () => ({ data: { user: { userUuid: 'user-1' } } }),
}));

vi.mock('./organization/useOrganization', () => ({
    useOrganization: () => ({
        data: {
            organizationUuid: 'org-1',
            defaultProjectUuid: PROJECT_UUID,
        },
        isInitialLoading: false,
    }),
}));

vi.mock('./useProjects', () => ({
    useProjects: () => ({ data: [], isInitialLoading: false }),
}));

vi.mock('react-router', () => ({
    useParams: () => ({}),
    useLocation: () => ({ pathname: '/', search: '' }),
}));

import {
    LAST_PROJECT_KEY,
    resetPersistingProjectUuidForTests,
    useActiveProjectUuid,
} from './useActiveProject';

const apiError = (statusCode: number) => ({
    status: 'error',
    error: { name: 'Error', statusCode, message: '', data: {} },
});

const renderInTabWithCachedProject = () => {
    localStorage.setItem(LAST_PROJECT_KEY, PROJECT_UUID);
    const queryClient = new QueryClient({
        defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
        },
    });
    // A tab opened while the session was valid still holds the project
    queryClient.setQueryData(['project', PROJECT_UUID], {
        projectUuid: PROJECT_UUID,
    });
    const wrapper = ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={queryClient}>
            {children}
        </QueryClientProvider>
    );
    return renderHook(() => useActiveProjectUuid(), { wrapper });
};

const rejectProjectRequestsWith = (statusCode: number) =>
    lightdashApi.mockImplementation(
        () =>
            new Promise((_resolve, reject) => {
                setTimeout(() => reject(apiError(statusCode)), 2);
            }),
    );

const settle = () =>
    new Promise((resolve) => {
        setTimeout(resolve, 500);
    });

describe('useActiveProjectUuid when the project request fails', () => {
    beforeEach(() => {
        localStorage.clear();
        resetPersistingProjectUuidForTests();
        lightdashApi.mockReset();
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    it.each([401, 500])(
        'keeps the stored project and stops requesting it on a %i',
        async (statusCode) => {
            rejectProjectRequestsWith(statusCode);

            renderInTabWithCachedProject();
            await settle();

            expect(lightdashApi.mock.calls.length).toBeLessThanOrEqual(2);
            expect(localStorage.getItem(LAST_PROJECT_KEY)).toBe(PROJECT_UUID);
        },
    );

    it.each([403, 404])(
        'clears the stored project once and stops requesting it on a %i',
        async (statusCode) => {
            rejectProjectRequestsWith(statusCode);

            renderInTabWithCachedProject();
            await settle();

            expect(lightdashApi.mock.calls.length).toBeLessThanOrEqual(3);
            expect(localStorage.getItem(LAST_PROJECT_KEY)).toBeNull();
        },
    );
});
