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

/** Names the warehouse connection the primary model source compiles against. */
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
                <Title order={5}>Compiles against</Title>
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
                    The primary model source compiles against this connection,
                    and its tables run their queries on it. Change the
                    connection in{' '}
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

/** One line naming the connection the primary source compiles against. */
export const PrimaryCompilesAgainstLine: FC<{ project: Project }> = ({
    project,
}) => {
    const { data } = useWarehouseConnections(project.projectUuid);
    const warehouseType = project.warehouseConnection?.type;
    const original =
        data?.mode === 'multiple'
            ? data.connections.find(({ isOriginal }) => isOriginal)
            : undefined;
    const name =
        original?.name ??
        (warehouseType ? getWarehouseLabel(warehouseType) : null);
    if (!name) return null;
    return (
        <Text size="xs" c="dimmed">
            Compiles against {name}
        </Text>
    );
};
