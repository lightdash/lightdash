import { DimensionType } from '@lightdash/common';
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
    sheets: { id: string; name: string | null; columns: string[] }[];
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
                .map(({ id, name, columns }) => ({
                    sheetId: id,
                    sheetName: name,
                    columns: columns.map((column) => ({
                        name: column,
                        type: DimensionType.STRING,
                    })),
                    rows: [],
                })),
            skipped: sheets
                .filter(({ columns }) => columns.length === 0)
                .map(({ name }) => ({ sheetName: name, reason: 'Empty' })),
        };
    },
};
