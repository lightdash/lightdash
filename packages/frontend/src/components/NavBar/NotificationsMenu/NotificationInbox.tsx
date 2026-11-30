import { ActionIcon, Button, Group, Tabs, Text } from '@mantine/core';
import {
    IconBell,
    IconChecks,
    IconChevronLeft,
    IconChevronRight,
} from '@tabler/icons-react';
import { Fragment, useRef, useState, type ReactNode } from 'react';
import classes from './NotificationsMenu.module.css';

const pageSize = 20;

type Props<T> = {
    items: T[];
    renderItem: (item: T) => ReactNode;
    onMarkAllRead: () => void;
    markingRead?: boolean;
    markReadFailed?: boolean;
};

export function NotificationInbox<
    T extends { notificationId: string; viewed: boolean },
>({ items, renderItem, onMarkAllRead, markingRead, markReadFailed }: Props<T>) {
    const [tab, setTab] = useState('all');
    const [page, setPage] = useState(0);
    const list = useRef<HTMLDivElement>(null);
    const unread = items.filter((item) => !item.viewed);
    const unreadCount = unread.length;
    const filtered = tab === 'all' ? items : unread;
    const lastPage = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
    const currentPage = Math.min(page, lastPage);
    const start = currentPage * pageSize;
    const visible = filtered.slice(start, start + pageSize);
    const goToPage = (next: number) => {
        setPage(next);
        if (list.current) list.current.scrollTop = 0;
    };

    return (
        <>
            <Group className={classes.header} justify="space-between">
                <Group gap="xs">
                    <IconBell size={18} aria-hidden />
                    <Text fw={600}>Notifications</Text>
                </Group>
                <Button
                    variant="subtle"
                    size="compact-xs"
                    color="gray"
                    disabled={!unreadCount}
                    loading={markingRead}
                    leftSection={<IconChecks size={15} />}
                    onClick={() => {
                        onMarkAllRead();
                        goToPage(0);
                    }}
                >
                    Mark all as read
                </Button>
            </Group>
            <Tabs
                value={tab}
                onChange={(value) => {
                    if (value) {
                        setTab(value);
                        goToPage(0);
                    }
                }}
            >
                <Tabs.List px="sm" aria-label="Filter notifications">
                    <Tabs.Tab value="all">All</Tabs.Tab>
                    <Tabs.Tab
                        value="unread"
                        rightSection={
                            <Text className={classes.count} component="span">
                                {unreadCount}
                            </Text>
                        }
                    >
                        Unread
                    </Tabs.Tab>
                </Tabs.List>
                <Tabs.Panel value={tab} ref={list} className={classes.list}>
                    {visible.length === 0 ? (
                        <Text c="dimmed" size="sm" ta="center" py="xl">
                            {tab === 'unread'
                                ? 'No unread notifications'
                                : 'No notifications'}
                        </Text>
                    ) : (
                        visible.map((item) => (
                            <Fragment key={item.notificationId}>
                                {renderItem(item)}
                            </Fragment>
                        ))
                    )}
                </Tabs.Panel>
            </Tabs>
            {markReadFailed && (
                <Text role="alert" size="xs" c="red" px="md" py="xs">
                    Some notifications could not be marked as read. Please try
                    again.
                </Text>
            )}
            {filtered.length > 0 && (
                <Group className={classes.footer} justify="space-between">
                    <Text size="xs" c="dimmed" aria-live="polite">
                        {start + 1}–{start + visible.length} of{' '}
                        {filtered.length}
                    </Text>
                    <Group gap={4}>
                        <ActionIcon
                            aria-label="Newer notifications"
                            title="Newer notifications"
                            variant="subtle"
                            color="gray"
                            disabled={currentPage === 0}
                            onClick={() => goToPage(currentPage - 1)}
                        >
                            <IconChevronLeft size={16} />
                        </ActionIcon>
                        <ActionIcon
                            aria-label="Older notifications"
                            title="Older notifications"
                            variant="subtle"
                            color="gray"
                            disabled={currentPage === lastPage}
                            onClick={() => goToPage(currentPage + 1)}
                        >
                            <IconChevronRight size={16} />
                        </ActionIcon>
                    </Group>
                </Group>
            )}
        </>
    );
}
