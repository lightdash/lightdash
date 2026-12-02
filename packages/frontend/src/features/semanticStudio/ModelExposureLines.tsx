import { getModelExposure, type ModelExposure } from '@lightdash/common';
import { Anchor, Box, Text } from '@mantine/core';
import { useMemo, type FC } from 'react';
import { Link } from 'react-router';
import { useExploreByProjectUuid } from '../../hooks/useExplore';
import {
    agentExposureText,
    exploreExposureText,
    getAgentSettingsPath,
    getTablesSettingsPath,
} from './exposure';
import { type Explore, type Project } from './model';

/** The exact reach, from the compiled explore once it loads; the summary's until then. */
const useExactExposure = (
    project: Project,
    explore: Explore,
): ModelExposure => {
    const { data: compiled } = useExploreByProjectUuid(
        explore.name,
        project.id,
    );
    return useMemo(
        () =>
            compiled
                ? getModelExposure(
                      compiled,
                      project.tablesConfiguration,
                      project.agents,
                  )
                : explore.exposure,
        [compiled, project.tablesConfiguration, project.agents, explore],
    );
};

/** A model's page says where it reaches: Explore, then each agent. */
export const ModelExposureLines: FC<{
    project: Project;
    explore: Explore;
    canOpenSettings: boolean;
}> = ({ project, explore, canOpenSettings }) => {
    const exposure = useExactExposure(project, explore);
    const exploreText = exploreExposureText(exposure.explore);
    if (exploreText === null && exposure.agents.length === 0) return null;
    return (
        <Box mt={6}>
            {exploreText ? (
                <Text fz="xs" c="dimmed">
                    {exploreText}
                    {canOpenSettings ? (
                        <>
                            {' · '}
                            <Anchor
                                component={Link}
                                to={getTablesSettingsPath(project.id)}
                                inherit
                            >
                                Table selection
                            </Anchor>
                        </>
                    ) : null}
                </Text>
            ) : null}
            {exposure.agents.map((agent) => (
                <Text key={agent.agent.uuid} fz="xs" c="dimmed">
                    <Anchor
                        component={Link}
                        to={getAgentSettingsPath(project.id, agent.agent.uuid)}
                        inherit
                    >
                        {agent.agent.name}
                    </Anchor>{' '}
                    {agentExposureText(agent)}
                </Text>
            ))}
        </Box>
    );
};
