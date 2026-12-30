import { HoverCard, Stack, Text } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import classes from './ServiceAccountHoverCard.module.css';

type Props = {
    title: string;
    withTable?: boolean;
    target: ReactNode;
    children: ReactNode;
};

export const ServiceAccountHoverCard: FC<Props> = ({
    title,
    withTable = false,
    target,
    children,
}) => (
    <HoverCard
        position="bottom-start"
        withArrow
        openDelay={150}
        middlewares={
            withTable
                ? {
                      flip: { fallbackStrategy: 'bestFit' },
                      size: { padding: 16 },
                  }
                : undefined
        }
    >
        <HoverCard.Target>{target}</HoverCard.Target>
        <HoverCard.Dropdown
            w={withTable ? 456 : 280}
            className={withTable ? classes.tableDropdown : undefined}
        >
            <Stack gap="xs" w="100%">
                <Text size="xs" fw={600} c="dimmed">
                    {title}
                </Text>
                {children}
            </Stack>
        </HoverCard.Dropdown>
    </HoverCard>
);
