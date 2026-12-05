import { type LiveStorageSelectionItem } from '@lightdash/common';

/** Adds a file or folder to a selection, or removes it when it's there. */
export const toggleStorageSelection = (
    selection: readonly LiveStorageSelectionItem[],
    item: LiveStorageSelectionItem,
): LiveStorageSelectionItem[] =>
    selection.some(({ id }) => id === item.id)
        ? selection.filter(({ id }) => id !== item.id)
        : [...selection, item];

/** A file's size for the picker: `1.2 MB`, `850 KB`, `12 B`. */
export const formatStorageSize = (bytes: number | undefined): string => {
    if (bytes === undefined) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    const rounded =
        unit === 0 || value >= 10 ? Math.round(value) : value.toFixed(1);
    return `${rounded} ${units[unit]}`;
};
