import { useHotkeys } from '@mantine/hooks';
import { useState } from 'react';
import {
    usePinnedShortcutHints,
    useShortcutHints,
} from '../common/Dashboard/useShortcutHints';
import { SIDEBAR_SHORTCUTS, toSidebarHotkeyItem } from './sidebarShortcuts';

/** Hints show while a modifier is held, or stay until dismissed. */
export const useSidebarShortcutHints = () => {
    const [isPinned, setIsPinned] = useState(false);
    useShortcutHints(true);
    usePinnedShortcutHints(isPinned);
    useHotkeys([
        toSidebarHotkeyItem(SIDEBAR_SHORTCUTS.pinHints, () =>
            setIsPinned((pinned) => !pinned),
        ),
        // Escape keeps whatever else it does on the page.
        ['Escape', () => setIsPinned(false), { preventDefault: false }],
    ]);
};
