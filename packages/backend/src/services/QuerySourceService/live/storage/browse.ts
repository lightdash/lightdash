import { type LiveStorageBrowsePage } from '@lightdash/common';
import { findStorageFormat, type StorageFormat } from './formats/format';
import { type StorageClient } from './system';

/** Why the picker greys out a file no format reads. */
export const STORAGE_UNSUPPORTED_FILE =
    'Lightdash reads CSV, Excel and Parquet files';

/**
 * One page of a folder for the storage picker: its folders and files, each
 * file marked when no format reads it, so it can't be picked.
 */
export const browseStorage = async ({
    client,
    formats,
    parentId,
    cursor,
}: {
    client: StorageClient;
    formats: readonly StorageFormat[];
    parentId: string | null;
    cursor: string | null;
}): Promise<LiveStorageBrowsePage> => {
    const page = await client.browse({ parentId, cursor });
    return {
        cursor: page.cursor,
        items: page.items.map((item) =>
            item.kind === 'file' && !findStorageFormat(formats, item)
                ? { ...item, unsupportedReason: STORAGE_UNSUPPORTED_FILE }
                : item,
        ),
    };
};
