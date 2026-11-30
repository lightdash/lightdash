import { fireEvent, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { NotificationInbox } from './NotificationInbox';

it('keeps a newer read item first in All and pages Unread across the whole inbox', () => {
    const items = Array.from({ length: 43 }, (_, index) => ({
        notificationId: String(index),
        viewed: index % 2 === 0,
    }));
    const markAll = vi.fn();
    renderWithProviders(
        <NotificationInbox
            items={items}
            renderItem={(item) => <span>Notice {item.notificationId}</span>}
            onMarkAllRead={markAll}
        />,
    );
    const panel = () => within(screen.getByRole('tabpanel'));
    expect(panel().getAllByText(/^Notice /)[0]).toHaveTextContent('Notice 0');
    expect(screen.getByText('1–20 of 43')).toBeVisible();
    fireEvent.click(
        screen.getByRole('button', { name: 'Older notifications' }),
    );
    expect(screen.getByText('21–40 of 43')).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: /Unread/ }));
    expect(screen.getByText('1–20 of 21')).toBeVisible();
    expect(panel().queryByText('Notice 0')).toBeNull();
    fireEvent.click(
        screen.getByRole('button', { name: 'Older notifications' }),
    );
    expect(panel().getAllByText(/^Notice /)).toHaveLength(1);
    expect(screen.getByText('21–21 of 21')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(markAll).toHaveBeenCalledOnce();
});
