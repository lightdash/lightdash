import { type FC, type ReactNode } from 'react';
import classes from './DisabledFieldset.module.css';

/**
 * Disables every form control inside it when `disabled` is set. It takes no
 * space, so wrapping controls in it leaves the layout unchanged.
 */
export const DisabledFieldset: FC<{
    disabled: boolean;
    children: ReactNode;
}> = ({ disabled, children }) => (
    <fieldset disabled={disabled} className={classes.root}>
        {children}
    </fieldset>
);
