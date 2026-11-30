import { Menu, Paper } from '@mantine/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { IconMessageCircle, IconPlayerPause } from '@tabler/icons-react';
import { useState } from 'react';
import { fn } from 'storybook/test';
import { NotificationInbox } from '../components/NavBar/NotificationsMenu/NotificationInbox';
import classes from '../components/NavBar/NotificationsMenu/NotificationsMenu.module.css';
import { NotificationRowContent } from '../features/notifications/components/NotificationRowContent';

const topics = [
    'Orders',
    'Revenue',
    'Returning customers',
    'Order value by month',
    'Payment methods',
    'Customer growth',
];
const now = Date.now();
const notices = Array.from({ length: 42 }, (_, index) => {
    const comment = index % 2 === 0;
    const topic = topics[Math.floor(index / 2) % topics.length];
    return {
        id: index + 1,
        comment,
        title: comment
            ? `Editor User mentioned you in ${topic}`
            : `${topic} sync paused`,
        description: comment
            ? 'Jaffle dashboard'
            : 'The destination spreadsheet could not be found.',
        createdAt: new Date(
            now -
                (index < 10 ? index + 1 : Math.floor(index / 5) * 60) * 60_000,
        ),
    };
});

function InboxStory({
    initialUnread,
    onOpen,
}: {
    initialUnread: number;
    onOpen: (id: number) => void;
}) {
    const [read, setRead] = useState(
        () => new Set(notices.slice(initialUnread).map((n) => n.id)),
    );
    return (
        <Menu opened closeOnItemClick={false}>
            <Paper
                withBorder
                radius="md"
                shadow="md"
                className={classes.dropdown}
            >
                <NotificationInbox
                    items={notices.map((n) => ({
                        ...n,
                        notificationId: String(n.id),
                        viewed: read.has(n.id),
                    }))}
                    onMarkAllRead={() =>
                        setRead(new Set(notices.map((n) => n.id)))
                    }
                    renderItem={(n) => (
                        <Menu.Item
                            p={0}
                            onClick={() => {
                                setRead((current) =>
                                    new Set(current).add(n.id),
                                );
                                onOpen(n.id);
                            }}
                        >
                            <NotificationRowContent
                                icon={
                                    n.comment
                                        ? IconMessageCircle
                                        : IconPlayerPause
                                }
                                color={n.comment ? 'blue' : 'orange'}
                                title={n.title}
                                description={n.description}
                                viewed={n.viewed}
                                createdAt={n.createdAt}
                            />
                        </Menu.Item>
                    )}
                />
            </Paper>
        </Menu>
    );
}

const meta = {
    title: 'Notifications/Inbox',
    component: InboxStory,
    parameters: { layout: 'centered' },
    args: { initialUnread: 28, onOpen: fn() },
    argTypes: { initialUnread: { control: false } },
} satisfies Meta<typeof InboxStory>;

export default meta;
type Story = StoryObj<typeof meta>;
export const BusyInbox: Story = {};
export const AllRead: Story = { args: { initialUnread: 0 } };
