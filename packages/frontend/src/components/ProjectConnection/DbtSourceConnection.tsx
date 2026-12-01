import {
    JobStatusType,
    type DbtSourceBindings,
    type ProjectDbtSourceSummary,
    type WarehouseTypes,
} from '@lightdash/common';
import { Alert, Button, Group, Stack, Text } from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';
import { useState, type FC, type ReactNode } from 'react';
import { useBindDbtSource } from '../../hooks/useDbtSourceBindings';
import { useJob, useRefreshServer } from '../../hooks/useRefreshServer';
import MantineIcon from '../common/MantineIcon';
import { ConnectionPills } from './ConnectionPills';

export type ReboundDbtSource = {
    sourceName: string;
    connectionName: string;
};

const originalConnectionOf = (bindings: DbtSourceBindings) =>
    bindings.connections.find((connection) => connection.isOriginal);

export const DbtSourceConnectionSelect: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary;
    bindings: DbtSourceBindings;
    onRebound: (rebound: ReboundDbtSource) => void;
    warehouseTypeOf?: (
        warehouseConnectionUuid: string,
    ) => WarehouseTypes | undefined;
    addConnectionTo?: string;
}> = ({
    projectUuid,
    source,
    bindings,
    onRebound,
    warehouseTypeOf,
    addConnectionTo,
}) => {
    const bindMutation = useBindDbtSource(projectUuid);
    const boundConnectionUuid =
        bindings.sources.find(
            (binding) =>
                binding.projectDbtSourceUuid === source.projectDbtSourceUuid,
        )?.warehouseConnectionUuid ?? null;
    const selectedConnectionUuid =
        boundConnectionUuid ??
        originalConnectionOf(bindings)?.warehouseConnectionUuid ??
        null;

    const handleChange = (warehouseConnectionUuid: string | null) => {
        const connection = bindings.connections.find(
            (candidate) =>
                candidate.warehouseConnectionUuid === warehouseConnectionUuid,
        );
        if (
            !connection ||
            connection.warehouseConnectionUuid === selectedConnectionUuid
        ) {
            return;
        }
        bindMutation.mutate(
            {
                projectDbtSourceUuid: source.projectDbtSourceUuid,
                warehouseConnectionUuid: connection.isOriginal
                    ? null
                    : connection.warehouseConnectionUuid,
            },
            {
                onSuccess: () =>
                    onRebound({
                        sourceName: source.name,
                        connectionName: connection.name,
                    }),
            },
        );
    };

    return (
        <Stack gap={2}>
            <ConnectionPills
                label={`Connection for ${source.name}`}
                connections={bindings.connections.map((connection) => ({
                    ...connection,
                    warehouseType: warehouseTypeOf?.(
                        connection.warehouseConnectionUuid,
                    ),
                }))}
                value={selectedConnectionUuid}
                onChange={handleChange}
                disabled={bindMutation.isLoading}
                addTo={addConnectionTo}
            />
            {bindMutation.error && (
                <Text size="xs" c="red">
                    {bindMutation.error.error.message}
                </Text>
            )}
        </Stack>
    );
};

export const CompileNowNote: FC<{
    children: ReactNode;
    onDismiss: () => void;
}> = ({ children, onDismiss }) => {
    const { mutate: compile, isLoading } = useRefreshServer();
    const [compileJobUuid, setCompileJobUuid] = useState<string>();
    useJob(
        compileJobUuid,
        (job) => {
            if (job.jobStatus === JobStatusType.DONE) onDismiss();
        },
        () => undefined,
    );
    return (
        <Alert
            color="blue"
            icon={<MantineIcon icon={IconInfoCircle} />}
            withCloseButton
            onClose={onDismiss}
        >
            <Stack gap="xs">
                <Text size="sm">{children}</Text>
                <Group>
                    <Button
                        size="xs"
                        variant="default"
                        loading={isLoading}
                        onClick={() =>
                            compile(
                                { syncContent: false },
                                {
                                    onSuccess: (result) =>
                                        setCompileJobUuid(result.jobUuid),
                                },
                            )
                        }
                    >
                        Compile now
                    </Button>
                </Group>
            </Stack>
        </Alert>
    );
};

export const DbtSourceReboundNote: FC<{
    rebound: ReboundDbtSource;
    onDismiss: () => void;
}> = ({ rebound, onDismiss }) => (
    <CompileNowNote onDismiss={onDismiss}>
        {rebound.sourceName} now compiles against {rebound.connectionName}. Its
        tables move to {rebound.connectionName} on the next compile. Until then
        they keep running on the old connection.
    </CompileNowNote>
);
