import {
    Text,
    ThemeIcon,
    Tooltip,
    VisuallyHidden,
    type MantineColor,
} from '@mantine/core';
import { type Icon } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { type FC } from 'react';
import classes from './NotificationRowContent.module.css';

type Props = {
    icon: Icon;
    iconLabel?: string;
    color: MantineColor;
    title: string;
    description?: string;
    viewed: boolean;
    createdAt: Date;
};

const formatAge = (createdAt: Date) => {
    const minutes = dayjs().diff(createdAt, 'minute');
    if (minutes < 1) return 'now';
    if (minutes < 60) return `${minutes}m`;
    if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
    return `${Math.floor(minutes / (24 * 60))}d`;
};

export const NotificationRowContent: FC<Props> = ({
    icon: NoticeIcon,
    iconLabel,
    color,
    title,
    description,
    viewed,
    createdAt,
}) => (
    <span className={classes.row}>
        <ThemeIcon
            aria-hidden={iconLabel ? undefined : true}
            aria-label={iconLabel}
            role={iconLabel ? 'img' : undefined}
            color={color}
            variant="light"
            radius="md"
            size={30}
        >
            <NoticeIcon size={16} />
        </ThemeIcon>
        <span className={classes.copy}>
            <Text component="span" size="sm" fw={viewed ? 400 : 600}>
                {title}
            </Text>
            {description && (
                <Text component="span" size="xs" c="dimmed">
                    {description}
                </Text>
            )}
        </span>
        <span className={classes.meta}>
            <Tooltip label={dayjs(createdAt).format('YYYY-MM-DD HH:mm:ss')}>
                <Text
                    component="time"
                    dateTime={dayjs(createdAt).toISOString()}
                    size="xs"
                    c="dimmed"
                >
                    {formatAge(createdAt)}
                </Text>
            </Tooltip>
            {!viewed && (
                <>
                    <span aria-hidden className={classes.dot} />
                    <VisuallyHidden>Unread</VisuallyHidden>
                </>
            )}
        </span>
    </span>
);
