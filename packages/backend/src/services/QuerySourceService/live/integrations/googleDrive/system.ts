import { type ApiConnectorType } from '@lightdash/common';
import { z } from 'zod';
import {
    type LiveRuntime,
    type StorageClient,
    type StorageFile,
    type StorageItem,
    type StorageSystem,
} from '../../sdk';

export const GOOGLE_DRIVE_FILES_PATH = '/drive/v3/files';
export const GOOGLE_DRIVE_FOLDER_TYPE = 'application/vnd.google-apps.folder';
export const GOOGLE_SHEETS_TYPE = 'application/vnd.google-apps.spreadsheet';
export const XLSX_TYPE =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const PAGE_SIZE = '200';
// Shared drives as well as My Drive
const ALL_DRIVES = {
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
};
const FILE_FIELDS =
    'id,name,mimeType,size,parents,headRevisionId,modifiedTime,trashed';

const driveFileSchema = z.object({
    id: z.string(),
    name: z.string(),
    mimeType: z.string(),
    size: z.string().optional(),
    parents: z.array(z.string()).optional(),
    headRevisionId: z.string().optional(),
    modifiedTime: z.string().optional(),
    trashed: z.boolean().optional(),
});

type DriveFile = z.infer<typeof driveFileSchema>;

const filesPageSchema = z.object({
    files: z.array(driveFileSchema),
    nextPageToken: z.string().optional(),
});

const toItem = (file: DriveFile): StorageItem => ({
    id: file.id,
    name: file.name,
    kind: file.mimeType === GOOGLE_DRIVE_FOLDER_TYPE ? 'folder' : 'file',
    parentId: file.parents?.[0] ?? null,
    // A Sheet is read as the workbook Drive exports it as
    mimeType: file.mimeType === GOOGLE_SHEETS_TYPE ? XLSX_TYPE : file.mimeType,
    ...(file.size !== undefined && { size: Number(file.size) }),
});

/** The version prefix of a Google Sheet, which `download` exports. */
const SHEET_VERSION = 'sheet:';

/**
 * A file's version: its head revision, or for a Google Sheet, which has
 * none, the time it last changed.
 */
export const toGoogleDriveVersion = (file: DriveFile): string | null => {
    if (file.mimeType === GOOGLE_SHEETS_TYPE) {
        return file.modifiedTime
            ? `${SHEET_VERSION}${file.modifiedTime}`
            : null;
    }
    return file.headRevisionId ?? file.modifiedTime ?? null;
};

/** A Drive file id: letters, digits, `-` and `_`. */
const isDriveId = (id: string) => /^[A-Za-z0-9_-]+$/.test(id);

const isNotFound = (error: unknown) =>
    error instanceof Error && error.name === 'NotFoundError';

const createGoogleDriveClient = (runtime: LiveRuntime): StorageClient => ({
    browse: async ({ parentId, cursor }) => {
        const parent = parentId ?? 'root';
        if (!isDriveId(parent)) return { items: [], cursor: null };
        const page = await runtime.fetch(
            {
                method: 'GET',
                path: GOOGLE_DRIVE_FILES_PATH,
                query: {
                    q: `'${parent}' in parents and trashed = false`,
                    fields: `nextPageToken,files(${FILE_FIELDS})`,
                    orderBy: 'folder,name',
                    pageSize: PAGE_SIZE,
                    ...ALL_DRIVES,
                    ...(cursor && { pageToken: cursor }),
                },
                body: undefined,
            },
            filesPageSchema,
        );
        return {
            items: page.files.map(toItem),
            cursor: page.nextPageToken ?? null,
        };
    },
    version: async (objectId) => {
        if (!isDriveId(objectId)) return null;
        let file: DriveFile;
        try {
            file = await runtime.fetch(
                {
                    method: 'GET',
                    path: `${GOOGLE_DRIVE_FILES_PATH}/${objectId}`,
                    query: {
                        fields: FILE_FIELDS,
                        supportsAllDrives: 'true',
                    },
                    body: undefined,
                },
                driveFileSchema,
            );
        } catch (error) {
            if (isNotFound(error)) return null;
            throw error;
        }
        const version = toGoogleDriveVersion(file);
        const item = toItem(file);
        if (file.trashed || item.kind !== 'file' || !version) return null;
        return { ...item, kind: 'file', version } satisfies StorageFile;
    },
    download: async (file) => {
        const isSheet = file.version.startsWith(SHEET_VERSION);
        const response = await runtime.send({
            method: 'GET',
            path: isSheet
                ? `${GOOGLE_DRIVE_FILES_PATH}/${file.id}/export`
                : `${GOOGLE_DRIVE_FILES_PATH}/${file.id}`,
            query: isSheet
                ? { mimeType: XLSX_TYPE }
                : { alt: 'media', supportsAllDrives: 'true' },
            body: undefined,
            binary: true,
        });
        if (!Buffer.isBuffer(response.body)) {
            throw new Error('Google Drive returned no file');
        }
        return response.body;
    },
});

/**
 * Google Drive through the Drive API, signed in with the `drive.file`
 * scope: the files the admin picked with the Google Picker. A Google Sheet
 * is read as the xlsx Drive exports, one table per tab.
 */
export const googleDriveSystem: StorageSystem<ApiConnectorType.GOOGLE_DRIVE> = {
    connect: ({ runtime }) => createGoogleDriveClient(runtime),
};
