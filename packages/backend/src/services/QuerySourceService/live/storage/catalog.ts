import {
    DimensionType,
    FilterOperator,
    type ApiConnectorType,
    type ApiSourceOf,
} from '@lightdash/common';
import { createHash } from 'crypto';
import { z } from 'zod';
import {
    column,
    toUniqueLiveColumnKeys,
    type LiveCatalogTable,
} from '../catalog/catalog';
import { defineLiveCatalog } from '../integration';
import { type LiveCatalogSource } from '../types';
import { findStorageFormat, type StorageFormat } from './formats/format';
import {
    STORAGE_ROW_COUNT_METRIC,
    STORAGE_ROWS_COLUMN,
    STORAGE_ROWS_KEY,
} from './model';
import {
    browseAll,
    type StorageClient,
    type StorageSelection,
    type StorageSystem,
} from './system';

const NULL_FILTERS = [FilterOperator.NULL, FilterOperator.NOT_NULL];

const DATE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.IN_THE_PAST,
    FilterOperator.NOT_IN_THE_PAST,
    FilterOperator.IN_THE_NEXT,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.NOT_IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.NOT_IN_BETWEEN,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    ...NULL_FILTERS,
];

/**
 * Storage tables are queried with SQL over a copy of the file, so every
 * filter the SQL builder writes applies.
 */
export const STORAGE_FILTERS_BY_TYPE: Record<DimensionType, FilterOperator[]> =
    {
        [DimensionType.STRING]: [
            FilterOperator.EQUALS,
            FilterOperator.NOT_EQUALS,
            FilterOperator.INCLUDE,
            FilterOperator.NOT_INCLUDE,
            FilterOperator.STARTS_WITH,
            FilterOperator.ENDS_WITH,
            ...NULL_FILTERS,
        ],
        [DimensionType.NUMBER]: [
            FilterOperator.EQUALS,
            FilterOperator.NOT_EQUALS,
            FilterOperator.LESS_THAN,
            FilterOperator.LESS_THAN_OR_EQUAL,
            FilterOperator.GREATER_THAN,
            FilterOperator.GREATER_THAN_OR_EQUAL,
            FilterOperator.IN_BETWEEN,
            FilterOperator.NOT_IN_BETWEEN,
            ...NULL_FILTERS,
        ],
        [DimensionType.DATE]: DATE_FILTERS,
        [DimensionType.TIMESTAMP]: DATE_FILTERS,
        [DimensionType.BOOLEAN]: [FilterOperator.EQUALS, ...NULL_FILTERS],
    };

/** A table of a file: the file's id and the sheet's id inside it. */
export type StorageTableRef = { objectId: string; sheetId: string };

/**
 * A storage table's key, from the file's id and the sheet's id, never their
 * names: renaming either keeps the key, and so the explore name and every
 * field id.
 */
export const toStorageTableKey = ({
    objectId,
    sheetId,
}: StorageTableRef): string =>
    `file_${createHash('sha256')
        .update(`${objectId}\0${sheetId}`)
        .digest('hex')
        .slice(0, 16)}`;

/**
 * A table's file and sheet as one path-safe string, kept as the table's
 * `apiName` so a compiled query knows which copy to read.
 */
export const toStorageTableApiName = ({
    objectId,
    sheetId,
}: StorageTableRef): string =>
    Buffer.from(JSON.stringify([objectId, sheetId])).toString('base64url');

/** Reads `toStorageTableApiName` back; null when it isn't one. */
export const readStorageTableApiName = (
    apiName: string,
): StorageTableRef | null => {
    try {
        const parsed: unknown = JSON.parse(
            Buffer.from(apiName, 'base64url').toString(),
        );
        return Array.isArray(parsed) &&
            parsed.length === 2 &&
            typeof parsed[0] === 'string' &&
            typeof parsed[1] === 'string'
            ? { objectId: parsed[0], sheetId: parsed[1] }
            : null;
    } catch {
        return null;
    }
};

const storageColumnSchema = z.object({
    name: z.string(),
    type: z.nativeEnum(DimensionType),
});

const storageFileSchema = z.object({
    id: z.string(),
    name: z.string(),
    parentId: z.string().nullable(),
    version: z.string(),
    mimeType: z.string().optional(),
    size: z.number().optional(),
    tables: z.array(
        z.object({
            sheetId: z.string(),
            sheetName: z.string().nullable(),
            columns: z.array(storageColumnSchema),
        }),
    ),
});

const storageSkippedSchema = z.object({
    id: z.string(),
    name: z.string(),
    sheetName: z.string().nullable(),
    reason: z.string(),
});

/** What a Refresh stores of a storage source: its files with their sheets' columns, and what it skipped. */
export const storageMetadataSchema = z.object({
    files: z.array(storageFileSchema),
    skipped: z.array(storageSkippedSchema),
});

export type StorageMetadata = z.infer<typeof storageMetadataSchema>;
export type StorageMetadataFile = StorageMetadata['files'][number];
export type StorageSkipped = StorageMetadata['skipped'][number];

/** Why a file or folder was left out, for the error it failed with. */
const toUnreadableReason = (error: unknown) =>
    `Lightdash could not read it: ${error instanceof Error ? error.message : String(error)}`;

/**
 * The files a selection covers: each selected file, and the files directly
 * in each selected folder. Subfolders are left out; they can be selected
 * on their own. Each file once, in the order found. A folder that can't be
 * listed is skipped rather than failing the Refresh.
 */
const listSelectedFiles = async (
    client: StorageClient,
    selection: StorageSelection,
): Promise<{
    files: { id: string; name: string }[];
    skipped: StorageSkipped[];
}> => {
    const skipped: StorageSkipped[] = [];
    const listed = await Promise.all(
        selection.items.map(async (item) => {
            if (item.kind !== 'folder') return [item];
            try {
                return (await browseAll(client, item.id)).filter(
                    ({ kind }) => kind === 'file',
                );
            } catch (error) {
                skipped.push({
                    id: item.id,
                    name: item.name,
                    sheetName: null,
                    reason: toUnreadableReason(error),
                });
                return [];
            }
        }),
    );
    const found = new Map<string, { id: string; name: string }>();
    listed.flat().forEach(({ id, name }) => {
        if (!found.has(id)) found.set(id, { id, name });
    });
    return { files: [...found.values()], skipped };
};

/** Largest file a Refresh downloads to read its columns, by default. */
export const STORAGE_MAX_SCAN_FILE_BYTES = 100 * 1024 * 1024;

/**
 * Reads a selection into what a Refresh stores: each file's version and,
 * for files a format reads, each sheet's columns. A file whose version the
 * last Refresh already read keeps its columns without a download. A file
 * no format reads, a file too large, a file that is gone or fails to read
 * and a sheet a reader can't make a table of are listed as skipped, with
 * why, so one bad file never fails the Refresh.
 */
export const scanStorage = async ({
    client,
    selection,
    formats,
    previous = null,
    maxFileBytes = STORAGE_MAX_SCAN_FILE_BYTES,
}: {
    client: StorageClient;
    selection: StorageSelection;
    formats: readonly StorageFormat[];
    /** What the last Refresh stored; null before the first. */
    previous?: StorageMetadata | null;
    maxFileBytes?: number;
}): Promise<StorageMetadata> => {
    const listed = await listSelectedFiles(client, selection);
    const files: StorageMetadataFile[] = [];
    const skipped: StorageSkipped[] = [...listed.skipped];
    const known = new Map(
        (previous?.files ?? []).map((file) => [
            `${file.id}\0${file.version}`,
            file,
        ]),
    );
    const skip = (
        file: { id: string; name: string },
        reason: string,
        sheetName: string | null = null,
    ) => skipped.push({ id: file.id, name: file.name, sheetName, reason });
    // One file at a time: each may download a whole file
    for (const candidate of listed.files) {
        try {
            // eslint-disable-next-line no-await-in-loop
            const file = await client.version(candidate.id);
            const format = file ? findStorageFormat(formats, file) : undefined;
            const unchanged = file && known.get(`${file.id}\0${file.version}`);
            if (!file) {
                skip(
                    candidate,
                    'The file no longer exists or the source can no longer read it',
                );
            } else if (!format) {
                skip(file, 'Lightdash does not read this type of file');
            } else if (unchanged) {
                // Same version as last time: same sheets and columns
                files.push({
                    ...unchanged,
                    name: file.name,
                    parentId: file.parentId,
                });
            } else if (file.size !== undefined && file.size > maxFileBytes) {
                skip(
                    file,
                    `The file is larger than ${Math.floor(maxFileBytes / (1024 * 1024))} MB`,
                );
            } else {
                // eslint-disable-next-line no-await-in-loop
                const bytes = await client.download(file);
                // eslint-disable-next-line no-await-in-loop
                const read = await format.read(file, bytes);
                files.push({
                    id: file.id,
                    name: file.name,
                    parentId: file.parentId,
                    version: file.version,
                    ...(file.mimeType !== undefined && {
                        mimeType: file.mimeType,
                    }),
                    ...(file.size !== undefined && { size: file.size }),
                    tables: read.tables.map(
                        ({ sheetId, sheetName, columns }) => ({
                            sheetId,
                            sheetName,
                            columns,
                        }),
                    ),
                });
                read.skipped.forEach(({ sheetName, reason }) =>
                    skip(file, reason, sheetName),
                );
            }
        } catch (error) {
            skip(candidate, toUnreadableReason(error));
        }
    }
    // Sheets a reader skipped last time stay skipped while their file is unchanged
    const kept = new Set(
        files
            .filter((file) => known.has(`${file.id}\0${file.version}`))
            .map(({ id }) => id),
    );
    skipped.push(
        ...(previous?.skipped ?? []).filter(
            (item) => item.sheetName !== null && kept.has(item.id),
        ),
    );
    return { files, skipped };
};

/** What people see a table as: the file, then the sheet for a workbook. */
const toStorageTableLabel = (fileName: string, sheetName: string | null) =>
    sheetName === null ? fileName : `${fileName} · ${sheetName}`;

/**
 * The catalog tables of stored metadata, one per sheet, each keyed by its
 * file's id and the sheet's id and labelled with their names. Columns are
 * keyed from their headers, so a renamed column is a removed column and an
 * added one.
 */
export const toStorageTables = (
    metadata: StorageMetadata,
): LiveCatalogTable[] =>
    metadata.files.flatMap((file) =>
        file.tables.map((table): LiveCatalogTable => {
            const ref = { objectId: file.id, sheetId: table.sheetId };
            const keys = toUniqueLiveColumnKeys(
                table.columns.map(({ name }) => name),
                // Keep the row count's name for it: a column never takes it
                [STORAGE_ROWS_KEY, STORAGE_ROW_COUNT_METRIC],
            );
            return {
                name: toStorageTableKey(ref),
                apiName: toStorageTableApiName(ref),
                label: toStorageTableLabel(file.name, table.sheetName),
                object: {
                    id: file.id,
                    parentId: file.parentId,
                    sheetId: table.sheetId,
                    version: file.version,
                },
                columns: [
                    ...table.columns.map(({ name, type }, index) =>
                        column({
                            key: keys[index],
                            vendorKey: name,
                            label: name,
                            type,
                            filterOperators: STORAGE_FILTERS_BY_TYPE[type],
                            // Copies name columns by key: headers can repeat
                            sql: `\${TABLE}."${keys[index]}"`,
                        }),
                    ),
                    {
                        ...STORAGE_ROWS_COLUMN,
                        // The row count is filtered like any number
                        filterOperators:
                            STORAGE_FILTERS_BY_TYPE[DimensionType.NUMBER],
                    },
                ],
                maxDimensions: null,
                maxMetrics: null,
                dateRange: null,
                incompatible: [],
            };
        }),
    );

/**
 * A storage integration's catalog: no declared tables; a Refresh reads the
 * selected files through `system` and `formats`, and each sheet becomes a
 * table. Queried with SQL over a copy of each file.
 */
export const defineStorageCatalog = <C extends ApiConnectorType>({
    system,
    formats,
    selectionOf,
}: {
    system: StorageSystem<C>;
    formats: readonly StorageFormat[];
    /** What the source covers, from its settings. */
    selectionOf: (settings: ApiSourceOf<C>) => StorageSelection;
}): LiveCatalogSource<C> =>
    defineLiveCatalog<C, StorageMetadata>({
        kind: 'sql',
        tables: [],
        scan: ({ settings, runtime, previous }) =>
            scanStorage({
                client: system.connect({ settings, runtime }),
                selection: selectionOf(settings),
                formats,
                previous,
            }),
        metadata: storageMetadataSchema,
        extend: (metadata) => ({ tables: toStorageTables(metadata) }),
    });
