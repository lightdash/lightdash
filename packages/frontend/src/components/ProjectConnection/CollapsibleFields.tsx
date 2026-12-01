import { Anchor, Group, Stack, Text } from '@mantine/core';
import { IconFolder, IconGitBranch } from '@tabler/icons-react';
import { useState, type FC, type ReactNode } from 'react';
import MantineIcon from '../common/MantineIcon';

export const GitLocationSummary: FC<{ branch: string; path: string }> = ({
    branch,
    path,
}) => (
    <Group gap="sm" wrap="nowrap" miw={0}>
        <Group
            gap={4}
            wrap="nowrap"
            miw={0}
            aria-label={`Git branch ${branch}`}
        >
            <MantineIcon icon={IconGitBranch} color="dimmed" />
            <Text size="sm" ff="monospace" c="dimmed" truncate>
                {branch}
            </Text>
        </Group>
        <Group
            gap={4}
            wrap="nowrap"
            miw={0}
            aria-label={`Project folder ${path}`}
        >
            <MantineIcon icon={IconFolder} color="dimmed" />
            <Text size="sm" ff="monospace" c="dimmed" truncate>
                {path}
            </Text>
        </Group>
    </Group>
);

export const CollapsibleFields: FC<{
    summary: ReactNode;
    label: string;
    children: ReactNode;
    forceOpen?: boolean;
}> = ({ summary, label, children, forceOpen = false }) => {
    const [isOpen, setIsOpen] = useState(false);
    if (isOpen || forceOpen) return <Stack gap="md">{children}</Stack>;
    return (
        <Group gap="sm" wrap="nowrap">
            {summary}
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
