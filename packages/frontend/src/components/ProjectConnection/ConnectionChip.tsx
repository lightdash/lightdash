import { type WarehouseTypes } from '@lightdash/common';
import { Text, UnstyledButton } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import { Link } from 'react-router';
import classes from './ConnectionChip.module.css';
import { getWarehouseIcon } from './ProjectConnectFlow/utils';

/** A named item with its vendor logo, linking to where it is managed. */
export const LinkChip: FC<{
    name: string;
    logo: ReactNode;
    to: string;
    label: string;
}> = ({ name, logo, to, label }) => (
    <UnstyledButton
        component={Link}
        to={to}
        className={classes.chip}
        aria-label={label}
    >
        {logo ? <span className={classes.logo}>{logo}</span> : null}
        <Text size="xs" fw={500} truncate>
            {name}
        </Text>
    </UnstyledButton>
);

export const ConnectionChip: FC<{
    name: string;
    warehouseType?: WarehouseTypes;
    to: string;
}> = ({ name, warehouseType, to }) => (
    <LinkChip
        name={name}
        to={to}
        label={`Open ${name} on Warehouse connections`}
        logo={warehouseType ? getWarehouseIcon(warehouseType, 16) : null}
    />
);
