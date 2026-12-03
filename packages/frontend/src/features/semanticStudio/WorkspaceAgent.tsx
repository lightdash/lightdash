import { assertUnreachable, type AgentExposure } from '@lightdash/common';
import { Anchor, Box, Text, Title } from '@mantine/core';
import { upperFirst } from 'es-toolkit/compat';
import { type FC } from 'react';
import { Link } from 'react-router';
import {
    agentBlockedReason,
    agentScopeText,
    getAgentSettingsPath,
} from './exposure';
import { type Explore, type StudioAgent } from './model';
import { NodeIcon } from './shared';
import { type ViewModel } from './useSemanticStudio';
import classes from './Workspace.module.css';

const reachLabel = (exposure: AgentExposure) => {
    switch (exposure.access) {
        case 'full':
            return 'Every field';
        case 'explore':
            return `Model tagged ${exposure.tags.join(', ')}`;
        case 'fields':
            return `Only fields tagged ${exposure.tags.join(', ')}`;
        case 'partial':
            return `${exposure.visibleFields} of ${exposure.totalFields} fields`;
        case 'none':
            return upperFirst(agentBlockedReason(exposure));
        default:
            return assertUnreachable(exposure, 'Unknown agent exposure');
    }
};

/** One agent's world: the models it reaches, and the ones it can't with why. */
export const WorkspaceAgent: FC<{ view: ViewModel; agent: StudioAgent }> = ({
    view,
    agent,
}) => {
    const rows = view.project.explores
        .map((explore) => ({
            explore,
            exposure: explore.exposure.agents.find(
                (entry) => entry.agent.uuid === agent.uuid,
            ),
        }))
        .filter(
            (row): row is { explore: Explore; exposure: AgentExposure } =>
                row.exposure !== undefined,
        )
        .sort((a, b) => a.explore.label.localeCompare(b.explore.label));
    const groups = [
        {
            title: 'Can use',
            rows: rows.filter(({ exposure }) => exposure.access !== 'none'),
        },
        {
            title: "Can't use",
            rows: rows.filter(({ exposure }) => exposure.access === 'none'),
        },
    ].filter((group) => group.rows.length > 0);
    return (
        <Box className={classes.object}>
            <Box className={classes.pane}>
                <Box className={classes.header}>
                    <Title order={3}>{agent.name}</Title>
                    <Text fz="sm" c="dimmed">
                        {agentScopeText(agent)}{' '}
                        <Anchor
                            component={Link}
                            to={getAgentSettingsPath(
                                view.project.id,
                                agent.uuid,
                            )}
                            inherit
                        >
                            Agent settings
                        </Anchor>
                    </Text>
                </Box>
                {groups.map((group) => (
                    <Box key={group.title} mb="md">
                        <Text fz="sm" fw={500} px={24} py={8}>
                            {group.title}
                            <Text span c="dimmed" inherit fw={400}>
                                {' '}
                                {group.rows.length}
                            </Text>
                        </Text>
                        {group.rows.map(({ explore, exposure }) => (
                            <button
                                key={explore.id}
                                type="button"
                                className={classes.line}
                                onClick={() =>
                                    view.select({
                                        type: 'explore',
                                        exploreId: explore.id,
                                    })
                                }
                            >
                                <Box className={classes.name}>
                                    <NodeIcon
                                        project={view.project}
                                        nodeRef={{
                                            type: 'explore',
                                            exploreId: explore.id,
                                        }}
                                        size={14}
                                    />
                                    <Text truncate inherit>
                                        {explore.label}
                                    </Text>
                                </Box>
                                <span />
                                <Text truncate inherit c="dimmed">
                                    {reachLabel(exposure)}
                                </Text>
                            </button>
                        ))}
                    </Box>
                ))}
            </Box>
        </Box>
    );
};
