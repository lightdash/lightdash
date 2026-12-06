import {
    ApiNotificationResourceType,
    type NotificationInApp,
} from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { expect, it, vi } from 'vitest';
import { useMarkAllNotificationsRead } from './useNotifications';

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('../../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => api,
}));
vi.mock('../../../providers/App/useApp', () => ({
    default: () => ({
        user: { data: { userUuid: 'recipient', organizationUuid: 'org' } },
    }),
}));

it('tries all unread items with bounded concurrency, then refreshes the affected inbox once on partial failure', async () => {
    const type = ApiNotificationResourceType.InApp;
    const client = new QueryClient();
    const current = ['notifications', type, 'recipient', 'org'];
    const otherOrg = ['notifications', type, 'recipient', 'other-org'];
    const otherUser = ['notifications', type, 'other-user', 'org'];
    const otherType = [
        'notifications',
        ApiNotificationResourceType.AiReview,
        'recipient',
        'org',
    ];
    for (const key of [current, otherOrg, otherUser, otherType])
        client.setQueryData(key, []);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(useMarkAllNotificationsRead, { wrapper });
    const notices: NotificationInApp[] = Array.from(
        { length: 9 },
        (_, index) => ({
            notificationId: String(index),
            viewed: index === 0,
            createdAt: new Date(),
            resourceUuid: undefined,
            resourceType: type,
            url: undefined,
            message: 'A message',
            metadata: { title: 'A notice', subject: null },
        }),
    );
    let active = 0;
    let maxActive = 0;
    api.mockImplementation(async ({ url }: { url: string }) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await Promise.resolve();
        active -= 1;
        if (url === '/notifications/1') throw new Error('Unavailable');
    });
    await act(async () => {
        await expect(result.current.mutateAsync(notices)).rejects.toThrow(
            'Some notifications could not be marked as read',
        );
    });

    expect(api).toHaveBeenCalledTimes(8);
    expect(maxActive).toBeLessThan(8);
    expect(api).toHaveBeenCalledWith({
        url: '/notifications/8',
        method: 'PATCH',
        body: '{"viewed":true}',
    });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(current)?.isInvalidated).toBe(true);
    for (const key of [otherOrg, otherUser, otherType]) {
        expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    }
});
