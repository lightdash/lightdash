import {
    type ExternalConnectionApiSource,
    type LiveStorageSelection,
    type LiveStorageSelectionItem,
} from '@lightdash/common';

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

/** A storage source's selection, or null for a source that doesn't read files. */
export const getStorageSelection = (
    apiSource: ExternalConnectionApiSource,
): LiveStorageSelection | null =>
    'selection' in apiSource ? apiSource.selection : null;

type GooglePickerDoc = { id: string; name: string; mimeType?: string };

/**
 * The selection after a Google Picker pick: the files already covered plus
 * the ones picked, each once; null when the Picker was cancelled. The Picker
 * only adds: files are removed from the Files card.
 */
export const toGooglePickerSelection = (
    data: { action: string; docs?: GooglePickerDoc[] },
    current: LiveStorageSelection,
): LiveStorageSelection | null => {
    if (data.action !== 'picked' || !data.docs || data.docs.length === 0) {
        return null;
    }
    const known = new Set(current.items.map(({ id }) => id));
    return {
        items: [
            ...current.items,
            ...data.docs
                .filter(({ id }) => !known.has(id))
                .map(({ id, name }) => ({ id, kind: 'file' as const, name })),
        ],
    };
};

/** A storage source's settings with another selection; others are kept as they are. */
export const withStorageSelection = (
    apiSource: ExternalConnectionApiSource,
    selection: LiveStorageSelection,
): ExternalConnectionApiSource =>
    'selection' in apiSource ? { ...apiSource, selection } : apiSource;
