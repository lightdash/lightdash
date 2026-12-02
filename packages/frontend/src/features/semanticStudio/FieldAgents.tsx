import { type AgentExposure } from '@lightdash/common';
import { Anchor, Text } from '@mantine/core';
import { Fragment, type FC } from 'react';
import { Link } from 'react-router';
import {
    agentExposureText,
    agentSearchKey,
    getAgentSettingsPath,
} from './exposure';
import classes from './Workspace.module.css';

const quoted = (tags: string[] | null) =>
    (tags ?? []).map((tag) => `"${tag}"`).join(' or ');

const AgentLink: FC<{ projectUuid: string; exposure: AgentExposure }> = ({
    projectUuid,
    exposure: { agent },
}) => (
    <Anchor
        component={Link}
        to={getAgentSettingsPath(projectUuid, agent.uuid)}
        inherit
    >
        {agent.name}
    </Anchor>
);

/** In an open field: which agents can't see it and why, and which can. */
export const FieldAgentsFact: FC<{
    projectUuid: string;
    hiddenFrom: AgentExposure[];
    visibleTo: AgentExposure[];
}> = ({ projectUuid, hiddenFrom, visibleTo }) => (
    <>
        <span className={classes.term}>AI agents</span>
        <span className={classes.facts}>
            {hiddenFrom.map((exposure) => (
                <Fragment key={exposure.agent.uuid}>
                    Hidden from{' '}
                    <AgentLink projectUuid={projectUuid} exposure={exposure} />,
                    which needs the tag {quoted(exposure.agent.tags)}.{' '}
                </Fragment>
            ))}
            {visibleTo.length > 0 ? 'Visible to ' : null}
            {visibleTo.map((exposure, index) => (
                <Fragment key={exposure.agent.uuid}>
                    {index > 0 ? ', ' : null}
                    <AgentLink projectUuid={projectUuid} exposure={exposure} />
                </Fragment>
            ))}
            {visibleTo.length > 0 ? '.' : null}
        </span>
    </>
);

/** Under the field search: each agent that misses fields, as a filter, and each that can't use the model. */
export const FieldAgentsHint: FC<{
    missing: { exposure: AgentExposure; count: number }[];
    blocked: AgentExposure[];
    onFilter: (search: string) => void;
}> = ({ missing, blocked, onFilter }) => {
    if (missing.length === 0 && blocked.length === 0) return null;
    return (
        <Text fz="xs" c="dimmed" className={classes.fieldAgentsHint}>
            {missing.length > 0 ? 'Hidden from AI agents: ' : null}
            {missing.map(({ exposure, count }, index) => (
                <Fragment key={exposure.agent.uuid}>
                    {index > 0 ? ' · ' : null}
                    <Anchor
                        component="button"
                        inherit
                        onClick={() =>
                            onFilter(
                                `hidden:${agentSearchKey(exposure.agent.name)}`,
                            )
                        }
                    >
                        {count} from {exposure.agent.name}
                    </Anchor>
                </Fragment>
            ))}
            {missing.length > 0 && blocked.length > 0 ? '. ' : null}
            {blocked
                .map(
                    (exposure) =>
                        `${exposure.agent.name} ${agentExposureText(exposure)}.`,
                )
                .join(' ')}
        </Text>
    );
};
