import { type Project } from '@lightdash/common';
import { Anchor, Group, Stack, Text, Title } from '@mantine/core';
import { type FC } from 'react';
import { Link } from 'react-router';
import { useWarehouseConnections } from '../../hooks/useWarehouseConnections';
import { SettingsGridCard } from '../common/Settings/SettingsCard';
import { getWarehouseSettingsPath } from '../Settings/warehouseSettingsPath';
import {
    getWarehouseIcon,
    getWarehouseLabel,
} from './ProjectConnectFlow/utils';

/** Names the warehouse connection this project's semantic layer runs on. */
export const SemanticLayerRunsOn: FC<{ project: Project }> = ({ project }) => {
    const { data } = useWarehouseConnections(project.projectUuid);
    const warehouseType = project.warehouseConnection?.type;
    const original =
        data?.mode === 'multiple'
            ? data.connections.find(({ isOriginal }) => isOriginal)
            : undefined;
    const typeLabel = warehouseType ? getWarehouseLabel(warehouseType) : null;

    return (
        <SettingsGridCard data-connection-card="runs-on">
            <div>
                <Title order={5}>Runs on</Title>
            </div>
            <Stack gap={4}>
                {warehouseType ? (
                    <Group gap="xs" wrap="nowrap">
                        {getWarehouseIcon(warehouseType, 24)}
                        <Text fw={600}>{original?.name ?? typeLabel}</Text>
                        {original && typeLabel && (
                            <Text c="dimmed" fz="sm">
                                {typeLabel}
                            </Text>
                        )}
                    </Group>
                ) : (
                    <Text fw={600}>No warehouse connection yet</Text>
                )}
                <Text c="dimmed" fz="sm">
                    Models compile against this warehouse connection and queries
                    run on it. Change its credentials in{' '}
                    <Anchor
                        component={Link}
                        to={getWarehouseSettingsPath(project.projectUuid)}
                        inherit
                    >
                        Warehouse connections
                    </Anchor>
                    .
                </Text>
            </Stack>
        </SettingsGridCard>
    );
};
