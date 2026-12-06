import { DimensionType } from '@lightdash/common';
import { copyFile, mkdir, rm, stat } from 'fs/promises';
import { dirname, join } from 'path';
import {
    type StorageCopyBucket,
    type StorageCopyRecord,
    type StorageCopyStatus,
    type StorageCopyStore,
} from './copy';
import { type StorageFormat } from './formats/format';
import {
    type StorageClient,
    type StorageFile,
    type StorageItem,
} from './system';

/** A file in the fake storage system: its sheets, each with an id, a name and a header row. */
export type FakeStorageFile = {
    id: string;
    name: string;
    parentId: string | null;
    version: string;
    sheets: {
        id: string;
        name: string | null;
        columns: string[];
        rows?: unknown[][];
        /** Each column's type; strings when absent. */
        types?: DimensionType[];
    }[];
};

export type FakeStorage = {
    folders: { id: string; name: string; parentId: string | null }[];
    files: FakeStorageFile[];
};

/**
 * A storage client over an in-memory tree, paging two items at a time so
 * callers have to follow cursors. Downloads return the file as JSON.
 */
export const createFakeStorageClient = (
    storage: FakeStorage,
): StorageClient & { downloads: string[] } => {
    const downloads: string[] = [];
    const toItem = (file: FakeStorageFile): StorageItem => ({
        id: file.id,
        name: file.name,
        kind: 'file',
        parentId: file.parentId,
        mimeType: file.name.endsWith('.fake') ? 'application/x-fake' : 'other',
        size: 10,
    });
    return {
        downloads,
        browse: async ({ parentId, cursor }) => {
            const items: StorageItem[] = [
                ...storage.folders
                    .filter((folder) => folder.parentId === parentId)
                    .map((folder): StorageItem => ({
                        ...folder,
                        kind: 'folder',
                    })),
                ...storage.files
                    .filter((file) => file.parentId === parentId)
                    .map(toItem),
            ];
            const start = cursor ? Number(cursor) : 0;
            const end = start + 2;
            return {
                items: items.slice(start, end),
                cursor: end < items.length ? String(end) : null,
            };
        },
        version: async (objectId) => {
            const file = storage.files.find(({ id }) => id === objectId);
            return file
                ? { ...toItem(file), kind: 'file', version: file.version }
                : null;
        },
        download: async (file: StorageFile) => {
            downloads.push(`${file.id}@${file.version}`);
            const stored = storage.files.find(({ id }) => id === file.id);
            return Buffer.from(JSON.stringify(stored?.sheets ?? []));
        },
    };
};

/** Reads the fake client's `.fake` files: every column a string, an empty sheet skipped. */
export const FAKE_FORMAT: StorageFormat = {
    label: 'Fake',
    accepts: ({ name }) => name.endsWith('.fake'),
    read: async (_file, bytes) => {
        const sheets = JSON.parse(
            bytes.toString(),
        ) as FakeStorageFile['sheets'];
        return {
            tables: sheets
                .filter(({ columns }) => columns.length > 0)
                .map(({ id, name, columns, rows, types }) => ({
                    sheetId: id,
                    sheetName: name,
                    columns: columns.map((column, index) => ({
                        name: column,
                        type: types?.[index] ?? DimensionType.STRING,
                    })),
                    rows: rows ?? [],
                })),
            skipped: sheets
                .filter(({ columns }) => columns.length === 0)
                .map(({ name }) => ({ sheetName: name, reason: 'Empty' })),
        };
    },
};

/** A copy store in memory, with every copy it has recorded and its status. */
export const createMemoryCopyStore = (): StorageCopyStore & {
    copies: (StorageCopyRecord & {
        organizationUuid: string;
        status: StorageCopyStatus;
    })[];
} => {
    const copies: (StorageCopyRecord & {
        organizationUuid: string;
        status: StorageCopyStatus;
    })[] = [];
    return {
        copies,
        findActive: async ({ sourceUuid, objectId, sheetId, version }) =>
            copies.find(
                (copy) =>
                    copy.status === 'active' &&
                    copy.sourceUuid === sourceUuid &&
                    copy.objectId === objectId &&
                    copy.sheetId === sheetId &&
                    copy.version === version,
            ) ?? null,
        startWriting: async (records) => {
            copies.push(
                ...records.map((record) => ({
                    key: record.key,
                    organizationUuid: record.organizationUuid,
                    sourceUuid: record.sourceUuid,
                    objectId: record.objectId,
                    sheetId: record.sheetId,
                    version: record.version,
                    rows: 0,
                    bytes: 0,
                    status: 'writing' as const,
                })),
            );
        },
        activate: async (written, superseded) => {
            written.forEach(({ key, rows, bytes }) => {
                const copy = copies.find(
                    (candidate) =>
                        candidate.key === key && candidate.status === 'writing',
                );
                if (copy)
                    Object.assign(copy, { status: 'active', rows, bytes });
            });
            copies
                .filter(
                    (copy) =>
                        copy.status === 'active' &&
                        copy.sourceUuid === superseded.sourceUuid &&
                        copy.objectId === superseded.objectId &&
                        copy.version !== superseded.version,
                )
                .forEach((copy) =>
                    Object.assign(copy, { status: 'pending_delete' }),
                );
        },
        forget: async (key) => {
            copies
                .filter((copy) => copy.key === key)
                .forEach((copy) => Object.assign(copy, { status: 'deleted' }));
        },
        getOrganizationBytes: async (organizationUuid) =>
            copies
                .filter(
                    (copy) =>
                        copy.organizationUuid === organizationUuid &&
                        copy.status === 'active',
                )
                .reduce((sum, copy) => sum + copy.bytes, 0),
        listPendingDelete: async (limit) =>
            copies
                .filter((copy) => copy.status === 'pending_delete')
                .slice(0, limit)
                .map(({ key }) => key),
        markDeleted: async (keys) => {
            copies
                .filter((copy) => keys.includes(copy.key))
                .forEach((copy) => Object.assign(copy, { status: 'deleted' }));
        },
        deleteSource: async (sourceUuid) => {
            copies
                .filter(
                    (copy) =>
                        copy.sourceUuid === sourceUuid &&
                        copy.status !== 'deleted',
                )
                .forEach((copy) =>
                    Object.assign(copy, { status: 'pending_delete' }),
                );
        },
    };
};

/** A bucket over a local directory, counting what is uploaded. */
export const createDirectoryBucket = (
    directory: string,
): StorageCopyBucket & { uploads: string[] } => {
    const uploads: string[] = [];
    const exists = (path: string) =>
        stat(path).then(
            () => true,
            () => false,
        );
    return {
        uploads,
        upload: async (key, path) => {
            uploads.push(key);
            await mkdir(dirname(join(directory, key)), { recursive: true });
            await copyFile(path, join(directory, key));
        },
        download: async (key, path) => {
            if (!(await exists(join(directory, key)))) return false;
            await mkdir(dirname(path), { recursive: true });
            await copyFile(join(directory, key), path);
            return true;
        },
        remove: async (keys) => {
            await Promise.all(
                keys.map((key) => rm(join(directory, key), { force: true })),
            );
        },
        removePrefix: async (prefix) => {
            await rm(join(directory, prefix), { recursive: true, force: true });
        },
    };
};
