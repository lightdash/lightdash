import { type ProjectDbtSourceSummary } from '@lightdash/common';
import { Group, Text } from '@mantine/core';
import { type FC } from 'react';
import LightdashLogo from '../../svgs/logo-icon.svg';
import { getModelSourcePath } from '../Settings/warehouseSettingsPath';
import { LinkChip } from './ConnectionChip';
import DbtLogo from './ProjectConnectFlow/Assets/dbt.svg';

/** The sources that compile against a connection, each linking to its row. */
export const UsedByLinks: FC<{
    projectUuid: string;
    sources: ProjectDbtSourceSummary[];
    emptyLabel: string;
    primaryIsLightdashYaml?: boolean;
}> = ({ projectUuid, sources, emptyLabel, primaryIsLightdashYaml = false }) =>
    sources.length === 0 ? (
        <Text size="sm" c="dimmed" truncate>
            {emptyLabel}
        </Text>
    ) : (
        <Group gap={4} wrap="wrap">
            {sources.map((source) => {
                const isLightdashYaml =
                    source.isPrimary && primaryIsLightdashYaml;
                return (
                    <LinkChip
                        key={source.projectDbtSourceUuid}
                        name={source.name}
                        to={getModelSourcePath(
                            projectUuid,
                            source.projectDbtSourceUuid,
                        )}
                        label={`Open ${source.name} on Model sources`}
                        logo={
                            <img
                                src={isLightdashYaml ? LightdashLogo : DbtLogo}
                                alt=""
                            />
                        }
                    />
                );
            })}
        </Group>
    );
