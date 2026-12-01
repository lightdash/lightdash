import { type ProjectDbtSourceSummary } from '@lightdash/common';
import { Anchor, Text } from '@mantine/core';
import { Fragment, type FC } from 'react';
import { Link } from 'react-router';
import { getModelSourcePath } from '../Settings/warehouseSettingsPath';

/** The sources that compile against a connection, each linking to its row. */
export const UsedByLinks: FC<{
    projectUuid: string;
    sources: ProjectDbtSourceSummary[];
    emptyLabel: string;
}> = ({ projectUuid, sources, emptyLabel }) =>
    sources.length === 0 ? (
        <Text size="sm" c="dimmed" truncate>
            {emptyLabel}
        </Text>
    ) : (
        <Text size="sm" truncate>
            {sources.map((source, index) => (
                <Fragment key={source.projectDbtSourceUuid}>
                    {index > 0 ? ', ' : null}
                    <Anchor
                        component={Link}
                        to={getModelSourcePath(
                            projectUuid,
                            source.projectDbtSourceUuid,
                        )}
                        inherit
                        aria-label={`Open ${source.name} on Model sources`}
                    >
                        {source.name}
                    </Anchor>
                </Fragment>
            ))}
        </Text>
    );
