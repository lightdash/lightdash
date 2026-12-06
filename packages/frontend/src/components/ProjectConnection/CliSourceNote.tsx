import { Anchor, Stack, Text } from '@mantine/core';
import { IconTerminal2 } from '@tabler/icons-react';
import { type FC } from 'react';
import CodeBlock from '../common/CodeBlock/CodeBlock';
import MantineIcon from '../common/MantineIcon';
import { cliDeployCommand, cliDeployedExploresCount } from './cliSource';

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

export const CliDeployedExploresNote: FC<{ exploreCount: number }> = ({
    exploreCount,
}) => (
    <Stack gap="xs">
        <Text size="sm">
            {exploreCount === 1
                ? '1 explore of this project comes from the Lightdash CLI. It changes'
                : `${cliDeployedExploresCount(exploreCount)} of this project come from the Lightdash CLI. They change`}{' '}
            each time someone runs{' '}
            <Anchor
                href="https://docs.lightdash.com/guides/cli/how-to-use-lightdash-deploy"
                target="_blank"
                rel="noreferrer"
                inherit
            >
                lightdash deploy
            </Anchor>
            .
        </Text>
        <Text size="sm" c="dimmed">
            Lightdash does not read these models from a source, so you cannot
            edit or remove them here.
        </Text>
    </Stack>
);
