import { Group } from '@mantine/core';
import { useContext, type FC, type ReactNode } from 'react';
import { PanelExtrasContext } from './panelExtras';
import classes from './PanelFooter.module.css';

export const PanelFooter: FC<{
    justify: 'flex-end' | 'space-between';
    status?: ReactNode;
    children: ReactNode;
}> = ({ justify, status, children }) => {
    const extras = useContext(PanelExtrasContext);
    return (
        <>
            {extras ? <div className={classes.extras}>{extras}</div> : null}
            <div className={classes.footer} data-panel-footer>
                {status}
                <Group justify={justify} gap="sm" className={classes.buttons}>
                    {children}
                </Group>
            </div>
        </>
    );
};
