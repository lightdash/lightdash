import { Group, Modal, Paper, Stack, Text, useMatches } from '@mantine/core';
import {
    type ComponentProps,
    type FC,
    type PropsWithChildren,
    type ReactNode,
} from 'react';
import MantineIcon from '../../../../../components/common/MantineIcon';
import classes from './SchedulerDeliveryModal.module.css';
type Props = PropsWithChildren<{
    opened: boolean;
    onClose: () => void;
    icon: ComponentProps<typeof MantineIcon>['icon'];
    title: string;
    subtitle?: string;
    headerAction?: ReactNode;
    editing?: boolean;
}>;
export const SchedulerDialog: FC<Props> = ({
    opened,
    onClose,
    icon,
    title,
    subtitle,
    headerAction,
    editing = false,
    children,
}) => {
    const compact = useMatches({ base: true, sm: false });
    return (
        <Modal.Root
            opened={opened}
            onClose={onClose}
            size={editing ? 1080 : 880}
            fullScreen={compact}
            centered
            padding={0}
            closeOnClickOutside={!editing}
        >
            <Modal.Overlay />
            <Modal.Content>
                <div className={classes.content}>
                    <Group
                        className={classes.header}
                        px="xl"
                        py="md"
                        justify="space-between"
                        wrap="nowrap"
                    >
                        <Group gap="sm" wrap="nowrap">
                            <Paper p="6px" radius="md">
                                <MantineIcon icon={icon} size="md" />
                            </Paper>
                            <Stack gap={0}>
                                <Modal.Title className={classes.headerTitle}>
                                    {title}
                                </Modal.Title>
                                {subtitle && (
                                    <Text
                                        size="xs"
                                        className={classes.subtitle}
                                    >
                                        {subtitle}
                                    </Text>
                                )}
                            </Stack>
                        </Group>
                        <Group gap="xs" wrap="nowrap">
                            {headerAction}
                            <Modal.CloseButton
                                aria-label={`Close ${title.toLowerCase()}`}
                            />
                        </Group>
                    </Group>
                    {children}
                </div>
            </Modal.Content>
        </Modal.Root>
    );
};
