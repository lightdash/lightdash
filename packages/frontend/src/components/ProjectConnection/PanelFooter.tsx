import { Group } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import classes from './PanelFooter.module.css';

export const PanelFooter: FC<{
    justify: 'flex-end' | 'space-between';
    note?: ReactNode;
    children: ReactNode;
}> = ({ justify, note, children }) => (
    <div className={classes.footer}>
        {note ? <div className={classes.note}>{note}</div> : null}
        <Group justify={justify} gap="sm">
            {children}
        </Group>
    </div>
);
