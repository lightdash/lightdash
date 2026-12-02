import { Kbd } from '@mantine/core';
import { type FC } from 'react';
import classes from './AppSidebar.module.css';
import {
    useSidebarShortcutLabel,
    type SidebarShortcut,
} from './sidebarShortcuts';

type Props = {
    shortcut: SidebarShortcut;
    /** Where the hint sits on the positioned element it is drawn inside. */
    placement: 'row' | 'control' | 'edge';
};

/** A shortcut's keys, drawn on its control while a modifier is held */
export const SidebarShortcutHint: FC<Props> = ({ shortcut, placement }) => {
    const { modifier, key, isModifierWord } = useSidebarShortcutLabel(shortcut);
    return (
        <Kbd
            size="xs"
            className={classes.shortcutHint}
            data-placement={placement}
            aria-hidden
        >
            <span
                className={classes.shortcutModifier}
                data-word={isModifierWord}
            >
                {modifier}
            </span>
            {key}
        </Kbd>
    );
};
