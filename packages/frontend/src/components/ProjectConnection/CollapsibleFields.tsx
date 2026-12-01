import { Anchor, Group, Stack, Text } from '@mantine/core';
import { useState, type FC, type ReactNode } from 'react';

export const CollapsibleFields: FC<{
    summary: string;
    label: string;
    children: ReactNode;
    forceOpen?: boolean;
}> = ({ summary, label, children, forceOpen = false }) => {
    const [isOpen, setIsOpen] = useState(false);
    if (isOpen || forceOpen) return <Stack gap="md">{children}</Stack>;
    return (
        <Group gap="xs" wrap="nowrap">
            <Text size="sm" ff="monospace" c="dimmed" truncate>
                {summary}
            </Text>
            <Anchor
                component="button"
                type="button"
                size="sm"
                aria-label={label}
                onClick={() => setIsOpen(true)}
            >
                Change
            </Anchor>
        </Group>
    );
};
