import { type ApiConnectorType, type ApiSourceOf } from '@lightdash/common';
import { type LiveRuntime } from '../types';

/**
 * A folder or a file in a storage system, as its vendor lists it. Ids are
 * the vendor's own and never change on a rename: a Drive file id, an S3
 * object key, a Graph item id.
 */
export type StorageItem = {
    id: string;
    name: string;
    kind: 'folder' | 'file';
    /** The folder it sits in; null at the root of what the source can see. */
    parentId: string | null;
    mimeType?: string;
    /** Bytes, for files. */
    size?: number;
};

/**
 * A file at one version: the vendor's own version of its bytes (a Drive
 * revision, an S3 ETag, a Graph cTag), which changes whenever they do.
 */
export type StorageFile = StorageItem & { kind: 'file'; version: string };

/** One page of a folder's items; `cursor` reads the next, null after the last. */
export type StoragePage = {
    items: StorageItem[];
    cursor: string | null;
};

/**
 * How Lightdash reaches one storage source. A storage integration builds
 * one from the source's settings over its runtime; the storage layer does
 * the rest: selection, sheets, catalog tables and copies.
 */
export type StorageClient = {
    /** The folders and files directly in a folder; the root when `parentId` is null. */
    browse: (args: {
        parentId: string | null;
        cursor?: string | null;
    }) => Promise<StoragePage>;
    /** The file as it is now, with its version; null when it is gone or the source can't read it. */
    version: (objectId: string) => Promise<StorageFile | null>;
    /** The file's bytes at a version. */
    download: (file: StorageFile) => Promise<Buffer>;
};

/** What a storage integration says about its vendor's files. */
export type StorageSystem<C extends ApiConnectorType = ApiConnectorType> = {
    connect: (args: {
        settings: ApiSourceOf<C>;
        runtime: LiveRuntime;
    }) => StorageClient;
};

/**
 * What a storage source covers, as the admin picked it: files, and folders
 * that cover the files directly in them, never their subfolders.
 */
export type StorageSelection = {
    items: { id: string; kind: 'folder' | 'file'; name: string }[];
};

/** Every page of a folder, in order. */
export const browseAll = async (
    client: StorageClient,
    parentId: string | null,
): Promise<StorageItem[]> => {
    const items: StorageItem[] = [];
    let cursor: string | null = null;
    do {
        // Pages come one after the other: each needs the previous cursor
        // eslint-disable-next-line no-await-in-loop
        const page: StoragePage = await client.browse({ parentId, cursor });
        items.push(...page.items);
        ({ cursor } = page);
    } while (cursor !== null);
    return items;
};
