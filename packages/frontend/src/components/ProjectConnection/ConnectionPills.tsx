import { type WarehouseTypes } from '@lightdash/common';
import { Group, Text, UnstyledButton } from '@mantine/core';
import { type FC } from 'react';
import classes from './ConnectionChip.module.css';
import { getWarehouseIcon } from './ProjectConnectFlow/utils';

type PillConnection = {
    warehouseConnectionUuid: string;
    name: string;
    warehouseType?: WarehouseTypes;
};

export const ConnectionPills: FC<{
    label: string;
    connections: PillConnection[];
    value: string | null;
    onChange: (warehouseConnectionUuid: string) => void;
    disabled?: boolean;
}> = ({ label, connections, value, onChange, disabled = false }) => (
    <Group gap={6} wrap="wrap" role="radiogroup" aria-label={label}>
        {connections.map((connection) => {
            const isSelected = connection.warehouseConnectionUuid === value;
            return (
                <UnstyledButton
                    key={connection.warehouseConnectionUuid}
                    role="radio"
                    aria-checked={isSelected}
                    data-selected={isSelected || undefined}
                    className={`${classes.chip} ${classes.pill}`}
                    disabled={disabled}
                    onClick={() => onChange(connection.warehouseConnectionUuid)}
                >
                    {connection.warehouseType ? (
                        <span className={classes.logo}>
                            {getWarehouseIcon(connection.warehouseType, 16)}
                        </span>
                    ) : null}
                    <Text size="xs" fw={500} truncate>
                        {connection.name}
                    </Text>
                </UnstyledButton>
            );
        })}
    </Group>
);
