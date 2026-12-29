import { HoverCard, Stack, Text } from '@mantine/core';
import { type FC, type ReactNode } from 'react';

type Props = {
    title: string;
    target: ReactNode;
    children: ReactNode;
};

export const ServiceAccountHoverCard: FC<Props> = ({
    title,
    target,
    children,
}) => (
    <HoverCard position="bottom-start" withArrow openDelay={150}>
        <HoverCard.Target>{target}</HoverCard.Target>
        <HoverCard.Dropdown w={280}>
            <Stack gap={6}>
                <Text size="xs" fw={600} c="dimmed">
                    {title}
                </Text>
                {children}
            </Stack>
        </HoverCard.Dropdown>
    </HoverCard>
);
