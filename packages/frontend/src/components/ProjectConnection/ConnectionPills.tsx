import { type WarehouseTypes } from '@lightdash/common';
import { Group, Text, UnstyledButton } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { type FC } from 'react';
import { Link } from 'react-router';
import MantineIcon from '../common/MantineIcon';
import classes from './ConnectionChip.module.css';
import { WarehouseLogo } from './WarehouseLogo';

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
    addTo?: string;
}> = ({ label, connections, value, onChange, disabled = false, addTo }) => (
    <Group gap={6} wrap="wrap">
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
                        onClick={() =>
                            onChange(connection.warehouseConnectionUuid)
                        }
                    >
                        {connection.warehouseType ? (
                            <span className={classes.logo}>
                                <WarehouseLogo
                                    type={connection.warehouseType}
                                    size={14}
                                />
                            </span>
                        ) : null}
                        <Text size="xs" fw={500} truncate>
                            {connection.name}
                        </Text>
                    </UnstyledButton>
                );
            })}
        </Group>
        {addTo ? (
            <UnstyledButton
                component={Link}
                to={addTo}
                className={`${classes.chip} ${classes.pill} ${classes.more}`}
            >
                <MantineIcon icon={IconPlus} size={14} />
                <Text size="xs" fw={500}>
                    New connection
                </Text>
            </UnstyledButton>
        ) : null}
    </Group>
);
