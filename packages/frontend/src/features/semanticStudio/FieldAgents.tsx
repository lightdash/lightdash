import { type AgentExposure } from '@lightdash/common';
import { Anchor, Text } from '@mantine/core';
import { Fragment, type FC } from 'react';
import { agentExposureText } from './exposure';
import classes from './Workspace.module.css';

/** Under the field search: each agent that misses fields, turning on its filter, and each that can't use the model. */
export const FieldAgentsHint: FC<{
    missing: { exposure: AgentExposure; count: number }[];
    blocked: AgentExposure[];
    onFilter: (agentUuid: string) => void;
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
                        onClick={() => onFilter(exposure.agent.uuid)}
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
