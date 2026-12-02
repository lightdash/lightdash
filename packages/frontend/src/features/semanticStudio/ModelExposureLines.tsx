import { type AgentExposure, type ModelExposure } from '@lightdash/common';
import { Anchor, Box, Text } from '@mantine/core';
import { Fragment, type FC } from 'react';
import { Link } from 'react-router';
import {
    agentExposureText,
    exploreExposureText,
    getAgentSettingsPath,
    getTablesSettingsPath,
} from './exposure';

const AgentSentence: FC<{ projectUuid: string; exposure: AgentExposure }> = ({
    projectUuid,
    exposure,
}) => (
    <>
        <Anchor
            component={Link}
            to={getAgentSettingsPath(projectUuid, exposure.agent.uuid)}
            inherit
        >
            {exposure.agent.name}
        </Anchor>{' '}
        {agentExposureText(exposure)}.
    </>
);

/** Under a model's title: why it is not in Explore, when it is not, and what the agents see of it. */
export const ModelExposureLines: FC<{
    projectUuid: string;
    exposure: ModelExposure;
    /** The agent Studio is viewed as; only its line shows. */
    lens: AgentExposure | null;
    canOpenSettings: boolean;
}> = ({ projectUuid, exposure, lens, canOpenSettings }) => {
    const exploreText = exploreExposureText(exposure.explore);
    const agents = lens ? [lens] : exposure.agents;
    // Quiet when every agent sees everything: one sentence says so
    const isAllOpen =
        !lens &&
        agents.length > 1 &&
        agents.every(({ access }) => access === 'full');
    if (exploreText === null && agents.length === 0) return null;
    return (
        <Box mt={6}>
            {exploreText ? (
                <Text fz="xs" c="dimmed">
                    {exploreText}
                    {canOpenSettings ? (
                        <>
                            {' '}
                            <Anchor
                                component={Link}
                                to={getTablesSettingsPath(projectUuid)}
                                inherit
                            >
                                Table selection
                            </Anchor>
                        </>
                    ) : null}
                </Text>
            ) : null}
            {agents.length > 0 ? (
                <Text fz="xs" c="dimmed">
                    {lens ? null : 'AI agents: '}
                    {isAllOpen
                        ? `all ${agents.length} see all of it.`
                        : agents.map((agent, index) => (
                              <Fragment key={agent.agent.uuid}>
                                  {index > 0 ? ' ' : null}
                                  <AgentSentence
                                      projectUuid={projectUuid}
                                      exposure={agent}
                                  />
                              </Fragment>
                          ))}
                </Text>
            ) : null}
        </Box>
    );
};
