import { DimensionType } from '@lightdash/common';
import { copyFile, mkdir, rm, stat } from 'fs/promises';
import { dirname, join } from 'path';
import { type StorageFormat } from './formats/format';
import {
    type StorageObjectBucket,
    type StorageObjectRecord,
    type StorageObjectStatus,
    type StorageObjectStore,
} from './object';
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
        version: async (fileId) => {
            const file = storage.files.find(({ id }) => id === fileId);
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

/** An object store in memory, with every object it has recorded and its status. */
export const createMemoryObjectStore = (): StorageObjectStore & {
    objects: (StorageObjectRecord & {
        organizationUuid: string;
        status: StorageObjectStatus;
    })[];
} => {
    const objects: (StorageObjectRecord & {
        organizationUuid: string;
        status: StorageObjectStatus;
    })[] = [];
    return {
        objects,
        findActive: async ({ sourceUuid, fileId, sheetId, version }) =>
            objects.find(
                (object) =>
                    object.status === 'active' &&
                    object.sourceUuid === sourceUuid &&
                    object.fileId === fileId &&
                    object.sheetId === sheetId &&
                    object.version === version,
            ) ?? null,
        startWriting: async (records) => {
            objects.push(
                ...records.map((record) => ({
                    key: record.key,
                    organizationUuid: record.organizationUuid,
                    sourceUuid: record.sourceUuid,
                    fileId: record.fileId,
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
                const object = objects.find(
                    (candidate) =>
                        candidate.key === key && candidate.status === 'writing',
                );
                if (object)
                    Object.assign(object, { status: 'active', rows, bytes });
            });
            objects
                .filter(
                    (object) =>
                        object.status === 'active' &&
                        object.sourceUuid === superseded.sourceUuid &&
                        object.fileId === superseded.fileId &&
                        object.version !== superseded.version,
                )
                .forEach((object) =>
                    Object.assign(object, { status: 'pending_delete' }),
                );
        },
        forget: async (key) => {
            objects
                .filter((object) => object.key === key)
                .forEach((object) =>
                    Object.assign(object, { status: 'deleted' }),
                );
        },
        getOrganizationBytes: async (organizationUuid) =>
            objects
                .filter(
                    (object) =>
                        object.organizationUuid === organizationUuid &&
                        object.status === 'active',
                )
                .reduce((sum, object) => sum + object.bytes, 0),
        listPendingDelete: async (limit) =>
            objects
                .filter((object) => object.status === 'pending_delete')
                .slice(0, limit)
                .map(({ key }) => key),
        markDeleted: async (keys) => {
            objects
                .filter((object) => keys.includes(object.key))
                .forEach((object) =>
                    Object.assign(object, { status: 'deleted' }),
                );
        },
        deleteSource: async (sourceUuid) => {
            objects
                .filter(
                    (object) =>
                        object.sourceUuid === sourceUuid &&
                        object.status !== 'deleted',
                )
                .forEach((object) =>
                    Object.assign(object, { status: 'pending_delete' }),
                );
        },
    };
};

/** A bucket over a local directory, counting what is uploaded. */
export const createDirectoryBucket = (
    directory: string,
): StorageObjectBucket & { uploads: string[] } => {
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
