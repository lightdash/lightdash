/** A file or folder a storage source picks: what its settings store. */
export type LiveStorageSelectionItem = {
    id: string;
    kind: 'folder' | 'file';
    /** Shown in the picker's footer; files are read by id. */
    name: string;
};

/**
 * What a storage source covers: files, and folders covering the files
 * directly in them. Stored on the source's settings.
 */
export type LiveStorageSelection = {
    items: LiveStorageSelectionItem[];
};

/** A file or folder the storage picker lists. */
export type LiveStorageBrowseItem = {
    id: string;
    name: string;
    kind: 'folder' | 'file';
    parentId: string | null;
    mimeType?: string;
    size?: number;
    /** Absent for a folder or a file Lightdash reads; otherwise why it can't be picked. */
    unsupportedReason?: string;
};

/** One page of a folder; `cursor` reads the next page, null at the end. */
export type LiveStorageBrowsePage = {
    items: LiveStorageBrowseItem[];
    cursor: string | null;
};

export type ApiLiveStorageBrowseResponse = {
    status: 'ok';
    results: LiveStorageBrowsePage;
};
