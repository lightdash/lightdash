import { useCallback, useRef } from 'react';

// The value view takes focus on open; back from Settings, the header's cog
// that opened it does instead (it remounts, so a ref callback hands it focus)
export const useSettingsChipFocus = (
    focusOnOpen: (node: HTMLElement | null) => void,
) => {
    const isBackFromSettings = useRef(false);
    // The cog sits inside the value view, so its ref runs first
    const focusValueView = useCallback(
        (node: HTMLElement | null) => {
            if (node === null) return;
            if (!isBackFromSettings.current) focusOnOpen(node);
            isBackFromSettings.current = false;
        },
        [focusOnOpen],
    );
    const focusSettingsChip = useCallback((node: HTMLElement | null) => {
        if (node !== null && isBackFromSettings.current)
            node.focus({ preventScroll: true });
    }, []);
    const markBackFromSettings = useCallback(() => {
        isBackFromSettings.current = true;
    }, []);
    return { focusValueView, focusSettingsChip, markBackFromSettings };
};
