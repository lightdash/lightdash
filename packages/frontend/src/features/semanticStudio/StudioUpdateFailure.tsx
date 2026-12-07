import { type CompileJobSkippedSource } from '@lightdash/common';
import { Anchor, List, Stack, Text } from '@mantine/core';
import { type FC } from 'react';
import { Link } from 'react-router';
import classes from './StudioUpdateFailure.module.css';

export const StudioUpdateFailure: FC<{
    projectUuid: string;
    skippedSources: CompileJobSkippedSource[];
}> = ({ projectUuid, skippedSources }) => (
    <Stack gap="xs">
        <List fz="sm" c="dimmed" spacing="xs" className={classes.reasons}>
            {skippedSources.map(({ kind, name, message }) => {
                const [heading, ...rest] = message.trim().split(/\r?\n/);
                const subject = kind === 'source' ? 'Source' : 'Connection';
                const namedHeading = heading.startsWith(`${subject} "${name}"`);
                const detail = rest.join('\n').trim();
                return (
                    <List.Item key={`${kind}:${name}`}>
                        <Text inherit>
                            {namedHeading ? heading : `${name}: ${heading}`}
                        </Text>
                        {detail ? (
                            <Text inherit className={classes.detail}>
                                {detail}
                            </Text>
                        ) : null}
                    </List.Item>
                );
            })}
        </List>
        <Anchor
            component={Link}
            size="sm"
            to={`/generalSettings/projectManagement/${projectUuid}/dataConnections/compilationHistory`}
        >
            View compilation history
        </Anchor>
    </Stack>
);
