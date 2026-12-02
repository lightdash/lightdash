import {
    createPolymorphicComponent,
    NavLink,
    Tooltip,
    type NavLinkProps,
} from '@mantine/core';
import { forwardRef } from 'react';
import classes from './AppSidebar.module.css';
import { SidebarShortcutHint } from './SidebarShortcutHint';
import { type SidebarShortcut } from './sidebarShortcuts';

type SidebarNavLinkProps = NavLinkProps & {
    /** Names the row while its label is out of sight or cut short. */
    tooltip: string;
    isTooltipShown: boolean;
    isActive: boolean;
    shortcut: SidebarShortcut | null;
};

/** One row of the sidebar: a destination, or a control that opens a menu. */
export const SidebarNavLink = createPolymorphicComponent<
    'a',
    SidebarNavLinkProps
>(
    forwardRef<HTMLAnchorElement, SidebarNavLinkProps>(
        (
            {
                tooltip,
                isTooltipShown,
                isActive,
                shortcut,
                leftSection,
                ...navLinkProps
            },
            ref,
        ) => (
            <Tooltip
                label={tooltip}
                position="right"
                disabled={!isTooltipShown}
            >
                <NavLink
                    ref={ref}
                    {...navLinkProps}
                    active={isActive}
                    leftSection={
                        <>
                            {leftSection}
                            {shortcut && (
                                <SidebarShortcutHint
                                    shortcut={shortcut}
                                    placement="row"
                                />
                            )}
                        </>
                    }
                    aria-current={isActive ? 'page' : undefined}
                    classNames={{
                        root: classes.item,
                        label: classes.itemLabel,
                        section: classes.itemSection,
                    }}
                />
            </Tooltip>
        ),
    ),
);
