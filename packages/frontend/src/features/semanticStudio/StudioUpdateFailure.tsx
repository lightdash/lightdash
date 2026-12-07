import { type CompileJobSkippedSource } from '@lightdash/common';
import { Anchor, List, Stack } from '@mantine/core';
import { type FC } from 'react';
import { Link } from 'react-router';

export const StudioUpdateFailure: FC<{
    projectUuid: string;
    skippedSources: CompileJobSkippedSource[];
}> = ({ projectUuid, skippedSources }) => (
    <Stack gap="xs">
        <List fz="sm" c="dimmed" spacing="xs">
            {skippedSources.map(({ kind, name, message }) => {
                const [heading, detail] = message.trim().split(/\r?\n/, 2);
                const subject = kind === 'source' ? 'Source' : 'Connection';
                const namedHeading = heading.startsWith(`${subject} "${name}"`);
                const reason =
                    kind === 'source' && namedHeading ? detail?.trim() : null;
                return (
                    <List.Item key={`${kind}:${name}`}>
                        {reason || !namedHeading
                            ? `${name}: ${reason || heading}`
                            : heading}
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
