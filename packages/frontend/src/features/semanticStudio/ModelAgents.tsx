import { type AgentExposure } from '@lightdash/common';
import {
    Anchor,
    Box,
    Group,
    SegmentedControl,
    Text,
    TextInput,
    UnstyledButton,
} from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import { Link } from 'react-router';
import MantineIcon from '../../components/common/MantineIcon';
import { agentExposureText, getAgentSettingsPath } from './exposure';
import { type Field } from './model';
import { FieldTypeIcon } from './shared';
import classes from './Workspace.module.css';

/** An agent and the ids of the listed fields it can't see; null until the compiled model says. */
export type AgentFields = {
    exposure: AgentExposure;
    hiddenIds: Set<string> | null;
};

type Show = 'hidden' | 'visible' | 'all';

const seesLabel = ({ exposure, hiddenIds }: AgentFields, total: number) => {
    if (exposure.access === 'none') return "can't use it";
    if (hiddenIds === null) return '';
    return hiddenIds.size === 0
        ? 'all fields'
        : `${total - hiddenIds.size} of ${total}`;
};

/** A model's agents beside the fields the picked one can't see, filtered in place. */
export const ModelAgents: FC<{
    projectUuid: string;
    agents: AgentFields[];
    fields: Field[];
    onOpenField: (fieldId: string) => void;
}> = ({ projectUuid, agents, fields, onOpenField }) => {
    // The agents missing the most come first, and the first is picked
    const sorted = [...agents].sort(
        (a, b) =>
            (b.hiddenIds?.size ?? 0) - (a.hiddenIds?.size ?? 0) ||
            a.exposure.agent.name.localeCompare(b.exposure.agent.name),
    );
    const [pickedUuid, setPickedUuid] = useState<string | null>(null);
    const [show, setShow] = useState<Show>('hidden');
    const [search, setSearch] = useState('');
    const picked =
        sorted.find(({ exposure }) => exposure.agent.uuid === pickedUuid) ??
        sorted[0];
    if (!picked) return null;
    const hidden = picked.hiddenIds ?? new Set<string>();
    const needle = search.trim().toLowerCase();
    const shown = fields.filter(
        (field) =>
            (show === 'all' || (show === 'hidden') === hidden.has(field.id)) &&
            `${field.label} ${field.name}`.toLowerCase().includes(needle),
    );
    return (
        <Box className={classes.agentsPane}>
            <Box
                className={classes.agentsList}
                role="listbox"
                aria-label="AI agents"
            >
                {sorted.map((agent) => {
                    const { uuid, name } = agent.exposure.agent;
                    const isPicked = uuid === picked.exposure.agent.uuid;
                    return (
                        <UnstyledButton
                            key={uuid}
                            role="option"
                            aria-selected={isPicked}
                            className={classes.agentRow}
                            onClick={() => setPickedUuid(uuid)}
                        >
                            <Text fz="sm" truncate>
                                {name}
                            </Text>
                            <Text fz="xs" c="dimmed" flex="none">
                                {seesLabel(agent, fields.length)}
                            </Text>
                        </UnstyledButton>
                    );
                })}
            </Box>
            <Box className={classes.agentFields}>
                <Text fz="xs" c="dimmed">
                    {picked.exposure.agent.name}{' '}
                    {agentExposureText(picked.exposure)}.{' '}
                    <Anchor
                        component={Link}
                        to={getAgentSettingsPath(
                            projectUuid,
                            picked.exposure.agent.uuid,
                        )}
                        inherit
                    >
                        Agent settings
                    </Anchor>
                </Text>
                <Group gap={12} wrap="wrap">
                    <SegmentedControl
                        size="xs"
                        value={show}
                        onChange={(value) => setShow(value as Show)}
                        data={[
                            { value: 'hidden', label: `Hidden ${hidden.size}` },
                            {
                                value: 'visible',
                                label: `Visible ${fields.length - hidden.size}`,
                            },
                            { value: 'all', label: `All ${fields.length}` },
                        ]}
                    />
                    <TextInput
                        size="xs"
                        variant="unstyled"
                        flex={1}
                        miw={140}
                        placeholder="Filter fields"
                        aria-label="Filter this agent's fields"
                        leftSection={
                            <MantineIcon icon={IconSearch} size={13} />
                        }
                        value={search}
                        onChange={(event) =>
                            setSearch(event.currentTarget.value)
                        }
                    />
                </Group>
                <Box>
                    {shown.map((field) => (
                        <UnstyledButton
                            key={field.id}
                            className={classes.agentFieldRow}
                            data-hidden={hidden.has(field.id) || undefined}
                            onClick={() => onOpenField(field.id)}
                        >
                            <FieldTypeIcon field={field} />
                            <Text fz="sm" truncate flex={1}>
                                {field.label}
                            </Text>
                            <Text fz="xs" c="dimmed" truncate maw="40%">
                                {field.tableLabel}
                            </Text>
                        </UnstyledButton>
                    ))}
                    {shown.length === 0 ? (
                        <Text fz="xs" c="dimmed" py={12}>
                            {show === 'hidden' && !needle
                                ? `${picked.exposure.agent.name} sees every field.`
                                : 'No fields match.'}
                        </Text>
                    ) : null}
                </Box>
            </Box>
        </Box>
    );
};
