import { Group } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import classes from './PanelFooter.module.css';

export const PanelFooter: FC<{
    justify: 'flex-end' | 'space-between';
    children: ReactNode;
}> = ({ justify, children }) => (
    <Group justify={justify} gap="sm" className={classes.footer}>
        {children}
    </Group>
);
