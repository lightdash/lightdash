import { type AnyType } from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('../api');

vi.mock('./toaster/useToaster', () => ({
    default: () => ({
        showToastSuccess: vi.fn(),
        showToastApiError: vi.fn(),
        showToastError: vi.fn(),
    }),
}));

vi.mock('./useQueryError', () => ({
    default: () => vi.fn(),
}));

vi.mock('../providers/ActiveJob/useActiveJob', () => ({
    default: () => ({ activeJob: undefined }),
}));

vi.mock('../providers/Tracking/useTracking', () => ({
    default: () => ({ track: vi.fn() }),
}));

vi.mock('../utils/recaptcha', () => ({
    getRecaptchaToken: vi.fn(),
}));

import { sharedLightdashApi } from '../api';
import { useServiceAccounts } from '../ee/features/serviceAccounts/useServiceAccounts';
import { useTestConnection } from '../features/externalConnections/hooks/useTestConnection';
import { useTestConnectionConfig } from '../features/externalConnections/hooks/useTestConnectionConfig';
import { useTestLiveSource } from '../features/liveSources/hooks/useTestLiveSource';
import { useTestLiveSourceConfig } from '../features/liveSources/hooks/useTestLiveSourceConfig';
import { useLoginWithEmailMutation } from '../features/users/hooks/useLogin';
import { getRecaptchaToken } from '../utils/recaptcha';
import { getGdriveAccessToken } from './gdrive/useGdrive';
import { useRotateAccessToken } from './useAccessToken';
import { usePasswordResetMutation } from './usePasswordReset';
import { useUpdateWarehouseCredentialsMutation } from './useProject';
import { useUserUpdatePasswordMutation } from './user/usePassword';
import {
    useUserWarehouseCredentialsCreateMutation,
    useUserWarehouseCredentialsDeleteMutation,
    useUserWarehouseCredentialsUpdateMutation,
} from './userWarehouseCredentials/useUserWarehouseCredentials';

const mockApi = sharedLightdashApi as unknown as Mock;

function createWrapper(
    queryClient = new QueryClient({
        defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
        },
    }),
) {
    return ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={queryClient}>
            {children}
        </QueryClientProvider>
    );
}

describe('credential-bearing requests are marked sensitive', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockApi.mockResolvedValue(undefined);
    });

    it('sends a CAPTCHA token on the first password login request', async () => {
        vi.mocked(getRecaptchaToken).mockResolvedValueOnce('test-token');
        const { result } = renderHook(
            () =>
                useLoginWithEmailMutation({
                    recaptchaSiteKey: 'site-key',
                    onSuccess: vi.fn(),
                    onError: vi.fn(),
                }),
            { wrapper: createWrapper() },
        );
        const credentials = { email: 'a@b.com', password: 'test-password' };

        await result.current.mutateAsync(credentials);

        expect(getRecaptchaToken).toHaveBeenCalledExactlyOnceWith(
            'site-key',
            'password_login',
        );
        expect(mockApi).toHaveBeenCalledExactlyOnceWith({
            url: '/login',
            method: 'POST',
            body: JSON.stringify({
                ...credentials,
                recaptchaToken: 'test-token',
            }),
            sensitive: true,
        });
    });

    it('login', async () => {
        const { result } = renderHook(
            () =>
                useLoginWithEmailMutation({
                    onSuccess: vi.fn(),
                    onError: vi.fn(),
                }),
            { wrapper: createWrapper() },
        );

        await result.current.mutateAsync({
            email: 'a@b.com',
            password: 'hunter2',
        });

        expect(getRecaptchaToken).not.toHaveBeenCalled();
        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/login',
                method: 'POST',
                sensitive: true,
            }),
        );
    });

    it('password update', async () => {
        const { result } = renderHook(() => useUserUpdatePasswordMutation(), {
            wrapper: createWrapper(),
        });

        await result.current.mutateAsync({
            password: 'old',
            newPassword: 'new',
        });

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/user/password',
                method: 'POST',
                sensitive: true,
            }),
        );
    });

    it('password reset', async () => {
        const { result } = renderHook(() => usePasswordResetMutation(), {
            wrapper: createWrapper(),
        });

        await result.current.mutateAsync({
            code: 'code',
            newPassword: 'new',
        });

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/user/password/reset',
                method: 'POST',
                sensitive: true,
            }),
        );
    });

    it('personal access token rotation', async () => {
        const { result } = renderHook(() => useRotateAccessToken(), {
            wrapper: createWrapper(),
        });

        await result.current.mutateAsync({
            tokenUuid: 'token-uuid',
            expiresAt: '2030-01-01',
        });

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/user/me/personal-access-tokens/token-uuid/rotate',
                method: 'PATCH',
                sensitive: true,
            }),
        );
    });

    it('project warehouse credentials update', async () => {
        const { result } = renderHook(
            () => useUpdateWarehouseCredentialsMutation('project-uuid'),
            { wrapper: createWrapper() },
        );

        await result.current.mutateAsync({} as AnyType);

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/projects/project-uuid/warehouse-credentials',
                method: 'PUT',
                sensitive: true,
            }),
        );
    });

    it('user warehouse credentials create and update', async () => {
        const created = renderHook(
            () => useUserWarehouseCredentialsCreateMutation(),
            { wrapper: createWrapper() },
        );
        await created.result.current.mutateAsync({} as AnyType);

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/user/warehouseCredentials',
                method: 'POST',
                sensitive: true,
            }),
        );

        const updated = renderHook(
            () => useUserWarehouseCredentialsUpdateMutation('cred-uuid'),
            { wrapper: createWrapper() },
        );
        await updated.result.current.mutateAsync({} as AnyType);

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/user/warehouseCredentials/cred-uuid',
                method: 'PATCH',
                sensitive: true,
            }),
        );
    });

    it('service account create and token rotation', async () => {
        const { result } = renderHook(() => useServiceAccounts(), {
            wrapper: createWrapper(),
        });

        await result.current.createAccount.mutateAsync({} as AnyType);

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/service-accounts',
                method: 'POST',
                sensitive: true,
            }),
        );

        await result.current.rotateAccount.mutateAsync({
            uuid: 'sa-uuid',
            expiresAt: '2030-01-01',
        });

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/service-accounts/sa-uuid/rotate',
                method: 'PATCH',
                sensitive: true,
            }),
        );
    });

    it('external connection config test', async () => {
        const { result } = renderHook(() => useTestConnectionConfig(), {
            wrapper: createWrapper(),
        });

        await result.current.mutateAsync({
            projectUuid: 'project-uuid',
            config: {},
            path: '/',
        } as AnyType);

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/ee/projects/project-uuid/external-connections/test-config',
                method: 'POST',
                sensitive: true,
            }),
        );
    });

    it('existing external connection test', async () => {
        const { result } = renderHook(() => useTestConnection(), {
            wrapper: createWrapper(),
        });

        await result.current.mutateAsync({
            projectUuid: 'project-uuid',
            connectionUuid: 'connection-uuid',
            config: { secret: 'replacement-secret' },
            path: '/',
        });

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/ee/projects/project-uuid/external-connections/connection-uuid/test',
                method: 'POST',
                sensitive: true,
            }),
        );
    });

    it('live source config test', async () => {
        const { result } = renderHook(() => useTestLiveSourceConfig(), {
            wrapper: createWrapper(),
        });

        await result.current.mutateAsync({
            projectUuid: 'project-uuid',
            config: {},
            path: '/',
        } as AnyType);

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/ee/projects/project-uuid/live-sources/test-config',
                method: 'POST',
                sensitive: true,
            }),
        );
    });

    it('existing live source test', async () => {
        const { result } = renderHook(() => useTestLiveSource(), {
            wrapper: createWrapper(),
        });

        await result.current.mutateAsync({
            projectUuid: 'project-uuid',
            connectionUuid: 'connection-uuid',
            config: { secret: 'replacement-secret' },
            path: '/',
        });

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/ee/projects/project-uuid/live-sources/connection-uuid/test',
                method: 'POST',
                sensitive: true,
            }),
        );
    });

    it('gdrive access token', async () => {
        await getGdriveAccessToken(sharedLightdashApi);

        expect(mockApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/gdrive/get-access-token',
                sensitive: true,
            }),
        );
    });
});

describe('user warehouse credentials cache invalidation', () => {
    it('invalidates AI access after deleting credentials', async () => {
        mockApi.mockResolvedValue(null);
        const queryClient = new QueryClient();
        const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
        const { result } = renderHook(
            () => useUserWarehouseCredentialsDeleteMutation('cred-uuid'),
            { wrapper: createWrapper(queryClient) },
        );

        await result.current.mutateAsync();

        expect(invalidateQueries).toHaveBeenCalledWith(['ai-access']);
    });
});
