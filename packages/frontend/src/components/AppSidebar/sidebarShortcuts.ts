import { useOs, type HotkeyItem } from '@mantine/hooks';
import { isModalOpen } from '../common/Dashboard/editShortcuts';
import { isTypingTarget } from '../common/Dashboard/useShortcutHints';
import { type AppSidebarItemKey } from './appSidebarNavigation';

export type SidebarShortcut = {
    /** `mod` is ⌘ on Apple keyboards and Ctrl elsewhere */
    modifier: 'mod' | 'alt';
    /** The key as drawn in the hint */
    key: string;
    /** The key's position, since ⌥ and layouts change what a key types */
    code: string;
};

const alt = (key: string, code: string = key): SidebarShortcut => ({
    modifier: 'alt',
    key,
    code,
});

const mod = (key: string, code: string = key): SidebarShortcut => ({
    modifier: 'mod',
    key,
    code,
});

export const SIDEBAR_ITEM_SHORTCUTS: Record<
    AppSidebarItemKey,
    SidebarShortcut
> = {
    home: alt('H'),
    askAi: alt('A'),
    spaces: alt('S'),
    dashboards: alt('D'),
    charts: alt('C'),
    documents: alt('O'),
    dataApps: alt('P'),
    tables: alt('T'),
    sqlRunner: alt('Q'),
    metrics: alt('M'),
    semanticLayer: alt('L'),
    chartStudio: alt('U'),
    reviews: alt('R'),
    autopilot: alt('W'),
};

export const SIDEBAR_SHORTCUTS = {
    search: mod('K'),
    toggleSidebar: mod('B'),
    pinHints: mod('/', 'Slash'),
} satisfies Record<string, SidebarShortcut>;

const FAVORITE_SHORTCUT_COUNT = 9;

/** Favorites are reached by their place in the list, as far as the digits go. */
export const getFavoriteShortcut = (index: number): SidebarShortcut | null =>
    index < FAVORITE_SHORTCUT_COUNT
        ? alt(String(index + 1), `Digit${index + 1}`)
        : null;

/** The shortcut's entry for `useHotkeys`. */
export const toSidebarHotkeyItem = (
    shortcut: SidebarShortcut,
    run: () => void,
): HotkeyItem => [
    `${shortcut.modifier}+${shortcut.code}`,
    (event) => {
        // ⌥ with a letter types a character, which has to reach an editor.
        if (isTypingTarget(event.target) || isModalOpen()) return;
        event.preventDefault();
        run();
    },
    { usePhysicalKeys: true, preventDefault: false },
];

export type SidebarShortcutLabel = {
    modifier: string;
    key: string;
    /** A modifier spelled out needs a space before the key and more room. */
    isModifierWord: boolean;
};

export const useSidebarShortcutLabel = (
    shortcut: SidebarShortcut,
): SidebarShortcutLabel => {
    const os = useOs();
    const isApple = os === 'macos' || os === 'ios';
    const modifier =
        shortcut.modifier === 'mod'
            ? isApple
                ? '⌘'
                : 'Ctrl'
            : isApple
              ? '⌥'
              : 'Alt';
    return { modifier, key: shortcut.key, isModifierWord: !isApple };
};

export const formatSidebarShortcutLabel = ({
    modifier,
    key,
    isModifierWord,
}: SidebarShortcutLabel): string =>
    isModifierWord ? `${modifier} ${key}` : `${modifier}${key}`;
