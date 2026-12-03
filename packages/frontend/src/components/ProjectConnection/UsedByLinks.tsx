import { type ProjectDbtSourceSummary } from '@lightdash/common';
import {
    Group,
    Popover,
    ScrollArea,
    Stack,
    Text,
    TextInput,
    UnstyledButton,
} from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import LightdashLogo from '../../svgs/logo-icon.svg';
import MantineIcon from '../common/MantineIcon';
import { getModelSourcePath } from '../Settings/warehouseSettingsPath';
import { isCliSource } from './cliSource';
import { CliSourceIcon } from './CliSourceNote';
import { LinkChip } from './ConnectionChip';
import classes from './ConnectionChip.module.css';
import { isLightdashYamlSource } from './isLightdashYamlSource';
import DbtLogo from './ProjectConnectFlow/Assets/dbt.svg';

const VISIBLE_CHIPS = 12;

const SourceChip: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary;
    primaryIsLightdashYaml: boolean;
}> = ({ projectUuid, source, primaryIsLightdashYaml }) => (
    <LinkChip
        name={source.name}
        to={getModelSourcePath(projectUuid, source.projectDbtSourceUuid)}
        label={`Open ${source.name} on Model sources`}
        logo={
            isCliSource(source) ? (
                <CliSourceIcon size={14} />
            ) : (
                <img
                    src={
                        isLightdashYamlSource(source, primaryIsLightdashYaml)
                            ? LightdashLogo
                            : DbtLogo
                    }
                    alt=""
                />
            )
        }
    />
);

const MoreSources: FC<{
    projectUuid: string;
    sources: ProjectDbtSourceSummary[];
    hiddenCount: number;
    primaryIsLightdashYaml: boolean;
}> = ({ projectUuid, sources, hiddenCount, primaryIsLightdashYaml }) => {
    const [filter, setFilter] = useState('');
    const query = filter.trim().toLowerCase();
    const matches = query
        ? sources.filter((source) => source.name.toLowerCase().includes(query))
        : sources;

    return (
        <Popover
            position="bottom-start"
            width={260}
            shadow="md"
            withinPortal
            onClose={() => setFilter('')}
        >
            <Popover.Target>
                <UnstyledButton
                    className={`${classes.chip} ${classes.more}`}
                    aria-label={`Show all ${sources.length} sources`}
                >
                    <Text size="xs" fw={500}>
                        +{hiddenCount} more
                    </Text>
                </UnstyledButton>
            </Popover.Target>
            <Popover.Dropdown p="xs">
                <Stack gap="xs">
                    <TextInput
                        size="xs"
                        placeholder="Filter sources"
                        aria-label="Filter sources"
                        leftSection={<MantineIcon icon={IconSearch} />}
                        value={filter}
                        onChange={(event) =>
                            setFilter(event.currentTarget.value)
                        }
                        data-autofocus
                    />
                    <ScrollArea.Autosize mah={240}>
                        <Stack gap={4} align="flex-start">
                            {matches.map((source) => (
                                <SourceChip
                                    key={source.projectDbtSourceUuid}
                                    projectUuid={projectUuid}
                                    source={source}
                                    primaryIsLightdashYaml={
                                        primaryIsLightdashYaml
                                    }
                                />
                            ))}
                            {matches.length === 0 ? (
                                <Text size="xs" c="dimmed">
                                    No sources match.
                                </Text>
                            ) : null}
                        </Stack>
                    </ScrollArea.Autosize>
                </Stack>
            </Popover.Dropdown>
        </Popover>
    );
};

export const UsedByLinks: FC<{
    projectUuid: string;
    sources: ProjectDbtSourceSummary[];
    emptyLabel: string;
    primaryIsLightdashYaml?: boolean;
}> = ({ projectUuid, sources, emptyLabel, primaryIsLightdashYaml = false }) => {
    if (sources.length === 0) {
        return (
            <Text size="sm" c="dimmed" truncate>
                {emptyLabel}
            </Text>
        );
    }
    const visible = sources.slice(0, VISIBLE_CHIPS);
    const hiddenCount = sources.length - visible.length;
    return (
        <Group gap={4} wrap="wrap">
            {visible.map((source) => (
                <SourceChip
                    key={source.projectDbtSourceUuid}
                    projectUuid={projectUuid}
                    source={source}
                    primaryIsLightdashYaml={primaryIsLightdashYaml}
                />
            ))}
            {hiddenCount > 0 ? (
                <MoreSources
                    projectUuid={projectUuid}
                    sources={sources}
                    hiddenCount={hiddenCount}
                    primaryIsLightdashYaml={primaryIsLightdashYaml}
                />
            ) : null}
        </Group>
    );
};
