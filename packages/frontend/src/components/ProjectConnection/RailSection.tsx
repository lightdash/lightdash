import { Stack, Text } from '@mantine/core';
import { type FC, type ReactNode } from 'react';

export const RailSection: FC<{ title: string; children: ReactNode }> = ({
    title,
    children,
}) => (
    <Stack gap={6}>
        <Text size="xs" fw={600} c="dimmed">
            {title}
        </Text>
        {children}
    </Stack>
);
