import {
    ApiNotificationResourceType,
    type NotificationInApp,
} from '@lightdash/common';
import { Menu } from '@mantine/core';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { InAppNotificationItem } from './InAppNotificationItem';

const { markViewed } = vi.hoisted(() => ({ markViewed: vi.fn() }));
vi.mock('../hooks/useNotifications', () => ({
    useUpdateNotification: () => ({ mutateAsync: markViewed }),
}));

function renderNotice({
    title,
    message,
    url,
    severity,
}: {
    title: string;
    message: string;
    url?: string;
    severity?: NotificationInApp['metadata']['severity'];
}) {
    renderWithProviders(
        <MemoryRouter initialEntries={['/projects/one/saved/chart/view']}>
            <Menu opened>
                <Menu.Dropdown>
                    <InAppNotificationItem
                        notification={{
                            notificationId: 'notice',
                            resourceType: ApiNotificationResourceType.InApp,
                            resourceUuid: undefined,
                            createdAt: new Date(),
                            viewed: false,
                            message,
                            url,
                            metadata: { title, severity, subject: null },
                        }}
                    />
                </Menu.Dropdown>
            </Menu>
        </MemoryRouter>,
    );
}

it('shows the message and follows a deep link on the current page', async () => {
    const assign = vi.fn();
    const url = '/projects/one/saved/chart/view?tab=details';
    vi.stubGlobal('location', { href: window.location.href, assign });
    try {
        markViewed.mockResolvedValue(undefined);
        renderNotice({
            title: 'Analysis ready: Revenue',
            message: 'Your results are available.',
            url,
        });
        const entry = screen.getByRole('menuitem', {
            name: /Analysis ready: Revenue/,
        });
        expect(entry).toHaveTextContent('Your results are available.');
        expect(entry).toHaveAttribute('href', url);
        fireEvent.click(entry);
        expect(markViewed).toHaveBeenCalledWith({
            notificationId: 'notice',
            resourceType: ApiNotificationResourceType.InApp,
            toUpdate: { viewed: true },
        });
        await waitFor(() => expect(assign).toHaveBeenCalledWith(url));
    } finally {
        vi.unstubAllGlobals();
    }
});

it('shows a warning on a sync that links to its editor', () => {
    const message =
        'Not found: Table project:dataset.orders was not found in location EU';
    renderNotice({
        title: 'Daily orders sync failed',
        message,
        severity: 'warning',
        url: '/projects/one/saved/chart/view?scheduler_uuid=sync&isSync=true',
    });
    expect(screen.getByRole('img', { name: 'Warning' })).toBeVisible();
    expect(screen.getByRole('menuitem')).toHaveTextContent(message);
});

it.each([undefined, 'https://example.org/result', '//example.org/result'])(
    'marks an informational notice read without navigating for %s',
    (url) => {
        markViewed.mockResolvedValue(undefined);
        renderNotice({
            title: 'Analysis ready',
            message: 'Your analysis is complete.',
            url,
        });
        const entry = screen.getByRole('menuitem', { name: /Analysis ready/ });
        expect(entry.tagName).toBe('BUTTON');
        expect(entry).not.toHaveAttribute('href');
        fireEvent.click(entry);
        expect(markViewed).toHaveBeenCalledWith({
            notificationId: 'notice',
            resourceType: ApiNotificationResourceType.InApp,
            toUpdate: { viewed: true },
        });
    },
);
