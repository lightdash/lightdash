import { type FC, type PropsWithChildren } from 'react';
import classes from './DemoReadOnly.module.css';
import { useIsDemoMode } from './useIsDemoMode';

/**
 * Shows settings without letting a public demo visitor change them. In demo
 * mode the browser disables every input, select, checkbox, switch and button
 * inside; links still work. Outside demo mode the children render unchanged.
 *
 * Wrap a page's forms, lists and their action buttons. Keep tabs, search boxes
 * and pagination outside so the visitor can still look around.
 */
export const DemoReadOnly: FC<PropsWithChildren> = ({ children }) => {
    const isDemoMode = useIsDemoMode();
    if (!isDemoMode) return <>{children}</>;
    return (
        <fieldset disabled className={classes.fieldset}>
            {children}
        </fieldset>
    );
};
