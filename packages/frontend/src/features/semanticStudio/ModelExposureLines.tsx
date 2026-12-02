import { type AgentExposure, type ModelExposure } from '@lightdash/common';
import { Anchor, Box, Button, Group, Text, Tooltip } from '@mantine/core';
import { type FC } from 'react';
import { Link } from 'react-router';
import {
    agentAccessLabel,
    agentExposureText,
    exploreExposureText,
    getAgentSettingsPath,
    getTablesSettingsPath,
} from './exposure';
import classes from './Workspace.module.css';

const AgentChip: FC<{
    exposure: AgentExposure;
    isActive: boolean;
    onToggle: () => void;
}> = ({ exposure, isActive, onToggle }) => {
    // Only an agent that sees some fields has hidden fields to list
    const canFilter = exposure.access === 'partial';
    return (
        <Tooltip
            label={`${exposure.agent.name} ${agentExposureText(exposure)}.${canFilter ? ' Click to list the fields it can’t see.' : ''}`}
            multiline
            maw={280}
            openDelay={300}
        >
            <Button
                size="compact-xs"
                radius="xl"
                variant={isActive ? 'light' : 'default'}
                fw={400}
                className={classes.agentChip}
                data-static={canFilter ? undefined : true}
                aria-pressed={canFilter ? isActive : undefined}
                onClick={canFilter ? onToggle : undefined}
            >
                {exposure.agent.name}
                <Text span fz="inherit" c="dimmed" ml={6}>
                    {agentAccessLabel(exposure)}
                </Text>
            </Button>
        </Tooltip>
    );
};

/** Under a model's title: why it is not in Explore, when it is not, and a chip per agent. */
export const ModelExposureLines: FC<{
    projectUuid: string;
    exposure: ModelExposure;
    canOpenSettings: boolean;
    /** The agent whose hidden fields the list shows; null shows every field. */
    agentFilter: { agent: AgentExposure; hiddenCount: number } | null;
    onAgentFilter: (agentUuid: string | null) => void;
}> = ({
    projectUuid,
    exposure,
    canOpenSettings,
    agentFilter,
    onAgentFilter,
}) => {
    const exploreText = exploreExposureText(exposure.explore);
    const { agents } = exposure;
    const activeUuid = agentFilter?.agent.agent.uuid ?? null;
    if (exploreText === null && agents.length === 0) return null;
    return (
        <Box mt={8}>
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
                <Group gap={6} mt={exploreText ? 6 : 0}>
                    <Text fz="xs" c="dimmed">
                        AI agents
                    </Text>
                    {agents.map((agent) => (
                        <AgentChip
                            key={agent.agent.uuid}
                            exposure={agent}
                            isActive={activeUuid === agent.agent.uuid}
                            onToggle={() =>
                                onAgentFilter(
                                    activeUuid === agent.agent.uuid
                                        ? null
                                        : agent.agent.uuid,
                                )
                            }
                        />
                    ))}
                </Group>
            ) : null}
            {agentFilter ? (
                <Text fz="xs" c="dimmed" mt={6}>
                    Showing{' '}
                    {agentFilter.hiddenCount === 1
                        ? 'the one field'
                        : `the ${agentFilter.hiddenCount} fields`}{' '}
                    {agentFilter.agent.agent.name} can’t see.{' '}
                    <Anchor
                        component={Link}
                        to={getAgentSettingsPath(
                            projectUuid,
                            agentFilter.agent.agent.uuid,
                        )}
                        inherit
                    >
                        Agent settings
                    </Anchor>
                    {' · '}
                    <Anchor
                        component="button"
                        inherit
                        onClick={() => onAgentFilter(null)}
                    >
                        Show all fields
                    </Anchor>
                </Text>
            ) : null}
        </Box>
    );
};
