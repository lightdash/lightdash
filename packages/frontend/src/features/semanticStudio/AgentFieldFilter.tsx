import { type AgentExposure } from '@lightdash/common';
import { Anchor, Group, Select, Text } from '@mantine/core';
import { IconEyeOff } from '@tabler/icons-react';
import { type FC } from 'react';
import { Link } from 'react-router';
import MantineIcon from '../../components/common/MantineIcon';
import { agentExposureText, getAgentSettingsPath } from './exposure';
import classes from './Workspace.module.css';

/** An agent and the fields it can't see on this page; null until the compiled model says. */
export type AgentHiddenFields = {
    exposure: AgentExposure;
    hiddenCount: number | null;
};

const countLabel = ({ exposure, hiddenCount }: AgentHiddenFields) => {
    if (exposure.access === 'none') return "can't use it";
    if (hiddenCount === null) return '';
    return hiddenCount === 0 ? 'sees all' : `${hiddenCount} hidden`;
};

/** Filters the field list to the fields one agent can't see; agents missing the most come first. */
export const AgentFieldFilter: FC<{
    agents: AgentHiddenFields[];
    value: string | null;
    onChange: (agentUuid: string | null) => void;
}> = ({ agents, value, onChange }) => {
    const byUuid = new Map(agents.map((a) => [a.exposure.agent.uuid, a]));
    const sorted = [...agents].sort(
        (a, b) =>
            Number(b.exposure.access === 'none') -
                Number(a.exposure.access === 'none') ||
            (b.hiddenCount ?? 0) - (a.hiddenCount ?? 0) ||
            a.exposure.agent.name.localeCompare(b.exposure.agent.name),
    );
    return (
        <Select
            size="xs"
            variant="unstyled"
            className={classes.agentFilter}
            aria-label="Show the fields an AI agent can't see"
            placeholder="Hidden from…"
            leftSection={<MantineIcon icon={IconEyeOff} size={13} />}
            data={sorted.map(({ exposure }) => ({
                value: exposure.agent.uuid,
                label: exposure.agent.name,
            }))}
            value={value}
            onChange={onChange}
            searchable={agents.length > 6}
            clearable
            comboboxProps={{ width: 240, position: 'bottom-end' }}
            renderOption={({ option }) => {
                const agent = byUuid.get(option.value);
                return (
                    <Group justify="space-between" wrap="nowrap" w="100%">
                        <Text fz="xs" truncate>
                            {option.label}
                        </Text>
                        <Text fz="xs" c="dimmed" flex="none">
                            {agent ? countLabel(agent) : null}
                        </Text>
                    </Group>
                );
            }}
        />
    );
};

/** Under the list heading while an agent is picked: what it sees, and where to change that. */
export const AgentFilterNote: FC<{
    projectUuid: string;
    agent: AgentHiddenFields;
}> = ({ projectUuid, agent: { exposure, hiddenCount } }) => {
    const { name } = exposure.agent;
    const text =
        exposure.access === 'partial' && hiddenCount !== null
            ? `${name} can't see ${hiddenCount === 1 ? 'this field' : `these ${hiddenCount} fields`}.`
            : `${name} ${agentExposureText(exposure)}.`;
    return (
        <Text fz="xs" c="dimmed" className={classes.agentFilterNote}>
            {text}{' '}
            <Anchor
                component={Link}
                to={getAgentSettingsPath(projectUuid, exposure.agent.uuid)}
                inherit
            >
                Agent settings
            </Anchor>
        </Text>
    );
};
