import { Box, Group, Kbd, Text } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import { type EditShortcut } from './editShortcuts';
import classes from './ShortcutHint.module.css';
import { useModKeyLabel } from './useShortcutHints';

type HintPosition = 'top' | 'corner';

type KeysHintProps = {
    keys: string;
    position: HintPosition;
    children: ReactNode;
};

/** Draws the keys by their control while a modifier is held */
export const KeysHint: FC<KeysHintProps> = ({ keys, position, children }) => (
    <Box className={classes.anchor}>
        {children}
        <Kbd
            size="xs"
            className={classes.hint}
            data-position={position}
            aria-hidden
        >
            {keys}
        </Kbd>
    </Box>
);

type ShortcutHintProps = {
    shortcut: EditShortcut;
    position: HintPosition;
    children: ReactNode;
};

/** A hint for a shortcut pressed with ⌘ or Ctrl, which it leaves out */
export const ShortcutHint: FC<ShortcutHintProps> = ({
    shortcut,
    position,
    children,
}) => (
    <KeysHint keys={shortcut.keys.join('')} position={position}>
        {children}
    </KeysHint>
);

/** A tour target over its parent and the hints drawn above it */
export const TourFrame: FC<{ name: string }> = ({ name }) => (
    <Box className={classes.tourFrame} data-tour={name} aria-hidden />
);

type ShortcutTooltipLabelProps = {
    label: string;
    shortcut: EditShortcut;
};

export const ShortcutTooltipLabel: FC<ShortcutTooltipLabelProps> = ({
    label,
    shortcut,
}) => {
    const modKey = useModKeyLabel();
    return (
        <Group gap="xs" wrap="nowrap">
            <Text fz="xs" inherit>
                {label}
            </Text>
            <Group gap="xxs" wrap="nowrap">
                {[modKey, ...shortcut.keys].map((key) => (
                    <Kbd key={key} size="xs">
                        {key}
                    </Kbd>
                ))}
            </Group>
        </Group>
    );
};
