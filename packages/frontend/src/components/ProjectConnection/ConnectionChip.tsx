import { type WarehouseTypes } from '@lightdash/common';
import { Text, UnstyledButton } from '@mantine/core';
import { type FC } from 'react';
import { Link } from 'react-router';
import classes from './ConnectionChip.module.css';
import { getWarehouseIcon } from './ProjectConnectFlow/utils';

/** A warehouse connection named with its vendor logo, linking to its settings. */
export const ConnectionChip: FC<{
    name: string;
    warehouseType?: WarehouseTypes;
    to: string;
}> = ({ name, warehouseType, to }) => (
    <UnstyledButton
        component={Link}
        to={to}
        className={classes.chip}
        aria-label={`Open ${name} on Warehouse connections`}
    >
        {warehouseType ? (
            <span className={classes.logo}>
                {getWarehouseIcon(warehouseType, 16)}
            </span>
        ) : null}
        <Text size="xs" fw={500} truncate>
            {name}
        </Text>
    </UnstyledButton>
);
