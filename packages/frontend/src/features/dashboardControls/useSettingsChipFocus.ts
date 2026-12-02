import { useCallback, useRef } from 'react';

// The value view takes focus on open; back from Settings, the header's cog
// that opened it does instead (it remounts, so a ref callback hands it focus)
export const useSettingsChipFocus = (
    focusOnOpen: (node: HTMLElement | null) => void,
) => {
    const isBackFromSettings = useRef(false);
    const focusValueView = useCallback(
        (node: HTMLElement | null) => {
            if (node !== null && !isBackFromSettings.current) focusOnOpen(node);
        },
        [focusOnOpen],
    );
    // Cleared after the commit: StrictMode attaches refs twice on mount
    const focusSettingsChip = useCallback((node: HTMLElement | null) => {
        if (node === null || !isBackFromSettings.current) return;
        node.focus({ preventScroll: true });
        queueMicrotask(() => {
            isBackFromSettings.current = false;
        });
    }, []);
    const markBackFromSettings = useCallback(() => {
        isBackFromSettings.current = true;
    }, []);
    return { focusValueView, focusSettingsChip, markBackFromSettings };
};
