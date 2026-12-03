import { Stack, Text } from '@mantine/core';
import { IconTerminal2 } from '@tabler/icons-react';
import { type FC } from 'react';
import CodeBlock from '../common/CodeBlock/CodeBlock';
import MantineIcon from '../common/MantineIcon';
import { cliDeployCommand } from './cliSource';

export const CliSourceIcon: FC<{ size: number }> = ({ size }) => (
    <MantineIcon icon={IconTerminal2} size={size} />
);

export const CliSourceNote: FC<{ name: string }> = ({ name }) => (
    <Stack gap="xs">
        <Text size="sm" c="dimmed">
            Lightdash does not read this source. Deploy its models with the
            Lightdash CLI.
        </Text>
        <CodeBlock
            code={cliDeployCommand(name)}
            language="bash"
            copyLabel="Copy command"
        />
    </Stack>
);
