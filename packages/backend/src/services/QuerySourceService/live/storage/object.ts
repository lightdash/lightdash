import { createHash } from 'crypto';
import { mkdir, rm, stat, writeFile } from 'fs/promises';
import { join } from 'path';
import { refuseLiveQuery } from '../query/refuse';
import { findStorageFormat, type StorageFormat } from './formats/format';
import { writeStorageParquet, type StorageObjectColumn } from './parquet';
import { type StorageClient, type StorageFile } from './system';

/** The prefix every storage object is written under, in the results bucket. */
export const STORAGE_OBJECT_PREFIX = 'live-sources/';

/** How much a storage source may store. */
export type StorageObjectLimits = {
    /** Largest file read, in bytes. */
    maxFileBytes: number;
    /** Most rows one table may have. */
    maxRows: number;
    /** Most bytes of objects one organization may keep. */
    maxOrganizationBytes: number;
};

export const DEFAULT_STORAGE_COPY_LIMITS: StorageObjectLimits = {
    maxFileBytes: 100 * 1024 * 1024,
    maxRows: 1_000_000,
    maxOrganizationBytes: 5 * 1024 * 1024 * 1024,
};

/** The source an object belongs to. */
export type StorageObjectSource = {
    organizationUuid: string;
    projectUuid: string;
    sourceUuid: string;
    /** How long a file's version check is trusted; 0 checks on every query. */
    versionTtlSeconds: number;
};

/** One table of a file to read: its file, its sheet and its columns as the catalog fixed them. */
export type StorageObjectTable = {
    fileId: string;
    sheetId: string;
    columns: StorageObjectColumn[];
};

/** Every object of a source sits under this prefix. */
export const toStorageSourcePrefix = ({
    projectUuid,
    sourceUuid,
}: {
    projectUuid: string;
    sourceUuid: string;
}) => `${STORAGE_OBJECT_PREFIX}${projectUuid}/${sourceUuid}/`;

/**
 * Where an object is stored: one Parquet file per table, under its file's
 * version. Ids and versions are hashed, since an S3 key or a Drive
 * revision can hold any character.
 */
export const toStorageObjectKey = ({
    projectUuid,
    sourceUuid,
    fileId,
    version,
    sheetId,
}: {
    projectUuid: string;
    sourceUuid: string;
    fileId: string;
    version: string;
    sheetId: string;
}): string => {
    const hash = (value: string) =>
        createHash('sha256').update(value).digest('hex').slice(0, 32);
    return `${toStorageSourcePrefix({ projectUuid, sourceUuid })}${hash(fileId)}/${hash(version)}/${hash(sheetId)}.parquet`;
};

/**
 * Objects a table of a file has had. An object is `writing` until its Parquet
 * is in the bucket, then `active`; a newer version makes it
 * `pending_delete`, and the cleanup job deletes it.
 */
export type StorageObjectStatus =
    | 'writing'
    | 'active'
    | 'pending_delete'
    | 'deleted';

export type StorageObjectRecord = {
    key: string;
    sourceUuid: string;
    fileId: string;
    sheetId: string;
    version: string;
    rows: number;
    bytes: number;
};

/** Where objects are recorded. */
export type StorageObjectStore = {
    /** The active object of a table at a version, if there is one. */
    findActive: (args: {
        sourceUuid: string;
        fileId: string;
        sheetId: string;
        version: string;
    }) => Promise<StorageObjectRecord | null>;
    /** Records objects about to be written. */
    startWriting: (
        args: {
            organizationUuid: string;
            projectUuid: string;
            sourceUuid: string;
            fileId: string;
            sheetId: string;
            version: string;
            key: string;
        }[],
    ) => Promise<void>;
    /** Marks written objects active, and the file's objects at other versions pending delete. */
    activate: (
        objects: { key: string; rows: number; bytes: number }[],
        superseded: { sourceUuid: string; fileId: string; version: string },
    ) => Promise<void>;
    /** Forgets an object the bucket no longer has, so the next query writes it again. */
    forget: (key: string) => Promise<void>;
    /** Bytes of active objects an organization keeps. */
    getOrganizationBytes: (organizationUuid: string) => Promise<number>;
    /** Objects waiting to be deleted, oldest first. */
    listPendingDelete: (limit: number) => Promise<string[]>;
    markDeleted: (keys: string[]) => Promise<void>;
    /** Marks every object of a source pending delete. */
    deleteSource: (sourceUuid: string) => Promise<void>;
};

/** Where objects are kept. */
export type StorageObjectBucket = {
    upload: (key: string, path: string) => Promise<void>;
    /** Saves an object to `path`; false when the bucket doesn't have it. */
    download: (key: string, path: string) => Promise<boolean>;
    remove: (keys: string[]) => Promise<void>;
    removePrefix: (prefix: string) => Promise<void>;
};

/** Runs `use` while no other caller holds `key`, on any instance. */
export type StorageObjectLock = <T>(
    key: string,
    use: () => Promise<T>,
) => Promise<T>;

/**
 * One caller at a time per key in this process. The service adds a
 * database lock over it, so instances wait for each other too.
 */
export const createProcessLock = (): StorageObjectLock => {
    const held = new Map<string, Promise<unknown>>();
    return async (key, use) => {
        const previous = held.get(key) ?? Promise.resolve();
        const current = previous.catch(() => undefined).then(use);
        held.set(key, current);
        try {
            return await current;
        } finally {
            if (held.get(key) === current) held.delete(key);
        }
    };
};

const MB = 1024 * 1024;

const formatBytes = (bytes: number) =>
    bytes >= MB
        ? `${Math.round(bytes / MB).toLocaleString()} MB`
        : `${bytes.toLocaleString()} bytes`;

/**
 * Reads storage tables from objects, kept current by each file's version:
 * a query checks the version (trusted for the source's cache window),
 * writes objects of the file's tables when there are none at that version,
 * and reads them. One caller writes a version's objects; the others wait
 * and read them.
 */
export const createStorageObjects = ({
    store,
    bucket,
    lock,
    limits,
    directory,
    now = () => Date.now(),
    onWritten,
}: {
    store: StorageObjectStore;
    bucket: StorageObjectBucket;
    lock: StorageObjectLock;
    limits: StorageObjectLimits;
    /** Where objects are kept on this instance while queries read them. */
    directory: string;
    now?: () => number;
    /** Called after a new version's objects are written, as superseded ones wait for cleanup. */
    onWritten?: () => void;
}) => {
    const versions = new Map<string, { file: StorageFile; at: number }>();
    const localPath = (key: string) => join(directory, key);
    const exists = (path: string) =>
        stat(path).then(
            () => true,
            () => false,
        );

    /** The file as it is, its version trusted for the source's cache window. */
    const checkVersion = async (
        source: StorageObjectSource,
        client: StorageClient,
        fileId: string,
    ): Promise<StorageFile> => {
        const cacheKey = `${source.sourceUuid}\0${fileId}`;
        const cached = versions.get(cacheKey);
        if (
            cached &&
            source.versionTtlSeconds > 0 &&
            now() - cached.at < source.versionTtlSeconds * 1000
        ) {
            return cached.file;
        }
        const file = await client.version(fileId);
        if (!file) {
            throw refuseLiveQuery(
                'live_source.refused.storage_file',
                'A file this query reads no longer exists, or the source can no longer read it. Refresh the source.',
            );
        }
        versions.set(cacheKey, { file, at: now() });
        return file;
    };

    /** An object on this instance, fetched from the bucket when needed; false when the bucket lost it. */
    const fetchObject = async (key: string): Promise<boolean> => {
        const path = localPath(key);
        if (await exists(path)) return true;
        await mkdir(join(path, '..'), { recursive: true });
        return bucket.download(key, path);
    };

    /** Writes objects of every table of the file at its version. */
    const ingest = async ({
        source,
        client,
        formats,
        file,
        tables,
    }: {
        source: StorageObjectSource;
        client: StorageClient;
        formats: readonly StorageFormat[];
        file: StorageFile;
        tables: StorageObjectTable[];
    }) => {
        const format = findStorageFormat(formats, file);
        if (!format) {
            throw refuseLiveQuery(
                'live_source.refused.storage_file',
                `Lightdash does not read ${file.name}'s type of file.`,
            );
        }
        if (file.size !== undefined && file.size > limits.maxFileBytes) {
            throw refuseLiveQuery(
                'live_source.refused.storage_limit',
                `${file.name} is ${formatBytes(file.size)}, over the ${formatBytes(limits.maxFileBytes)} limit for one file.`,
            );
        }
        const bytes = await client.download(file);
        if (bytes.length > limits.maxFileBytes) {
            throw refuseLiveQuery(
                'live_source.refused.storage_limit',
                `${file.name} is ${formatBytes(bytes.length)}, over the ${formatBytes(limits.maxFileBytes)} limit for one file.`,
            );
        }
        const read = await format.read(file, bytes);
        const objects = tables.map((table) => {
            const sheet = read.tables.find(
                ({ sheetId }) => sheetId === table.sheetId,
            );
            if (sheet && sheet.rows.length > limits.maxRows) {
                throw refuseLiveQuery(
                    'live_source.refused.storage_limit',
                    `${file.name}${sheet.sheetName ? ` (${sheet.sheetName})` : ''} has ${sheet.rows.length.toLocaleString()} rows, over the ${limits.maxRows.toLocaleString()} row limit for one table.`,
                );
            }
            return {
                table,
                sheet,
                key: toStorageObjectKey({
                    ...source,
                    fileId: file.id,
                    version: file.version,
                    sheetId: table.sheetId,
                }),
            };
        });
        await store.startWriting(
            objects.map(({ table, key }) => ({
                organizationUuid: source.organizationUuid,
                projectUuid: source.projectUuid,
                sourceUuid: source.sourceUuid,
                fileId: file.id,
                sheetId: table.sheetId,
                version: file.version,
                key,
            })),
        );
        const written = await Promise.all(
            objects.map(async ({ table, sheet, key }) => {
                const path = localPath(key);
                await mkdir(join(path, '..'), { recursive: true });
                // A sheet that is gone reads as no rows until a Refresh drops it
                const rows = await writeStorageParquet({
                    table: sheet ?? { columns: [], rows: [] },
                    columns: table.columns,
                    path,
                });
                const { size } = await stat(path);
                return { key, rows, bytes: size, path };
            }),
        );
        const added = written.reduce((sum, { bytes: size }) => sum + size, 0);
        const used = await store.getOrganizationBytes(source.organizationUuid);
        if (used + added > limits.maxOrganizationBytes) {
            await Promise.all(
                written.map(({ path }) => rm(path, { force: true })),
            );
            throw refuseLiveQuery(
                'live_source.refused.storage_limit',
                `Objects of this organization's files would take over the ${formatBytes(limits.maxOrganizationBytes)} limit. Remove files from storage sources, or ask an admin to raise the limit.`,
            );
        }
        await Promise.all(
            written.map(({ key, path }) => bucket.upload(key, path)),
        );
        await store.activate(
            written.map(({ key, rows, bytes: size }) => ({
                key,
                rows,
                bytes: size,
            })),
            {
                sourceUuid: source.sourceUuid,
                fileId: file.id,
                version: file.version,
            },
        );
    };

    /**
     * A file that is Parquet already, on this instance at its version: no
     * object is written or recorded.
     */
    const readInPlace = async (
        source: StorageObjectSource,
        client: StorageClient,
        file: StorageFile,
    ): Promise<string> => {
        const key = `in-place/${toStorageObjectKey({
            ...source,
            fileId: file.id,
            version: file.version,
            sheetId: '',
        })}`;
        const path = localPath(key);
        if (await exists(path)) return path;
        return lock(key, async () => {
            if (await exists(path)) return path;
            if (file.size !== undefined && file.size > limits.maxFileBytes) {
                throw refuseLiveQuery(
                    'live_source.refused.storage_limit',
                    `${file.name} is ${formatBytes(file.size)}, over the ${formatBytes(limits.maxFileBytes)} limit for one file.`,
                );
            }
            const bytes = await client.download(file);
            if (bytes.length > limits.maxFileBytes) {
                throw refuseLiveQuery(
                    'live_source.refused.storage_limit',
                    `${file.name} is ${formatBytes(bytes.length)}, over the ${formatBytes(limits.maxFileBytes)} limit for one file.`,
                );
            }
            await mkdir(join(path, '..'), { recursive: true });
            await writeFile(path, bytes);
            return path;
        });
    };

    /**
     * Each table's local Parquet file and whether it is the file itself,
     * read in place. Other files are read from objects at their current
     * version, written first when there are none.
     */
    const read = async ({
        source,
        client,
        formats,
        tables,
    }: {
        source: StorageObjectSource;
        client: StorageClient;
        formats: readonly StorageFormat[];
        tables: StorageObjectTable[];
    }): Promise<{ path: string; inPlace: boolean }[]> => {
        const byObject = new Map<string, StorageObjectTable[]>();
        tables.forEach((table) => {
            byObject.set(table.fileId, [
                ...(byObject.get(table.fileId) ?? []),
                table,
            ]);
        });
        const paths = new Map<
            StorageObjectTable,
            { path: string; inPlace: boolean }
        >();
        await Promise.all(
            [...byObject].map(async ([fileId, objectTables]) => {
                const file = await checkVersion(source, client, fileId);
                if (findStorageFormat(formats, file)?.inPlace) {
                    const path = await readInPlace(source, client, file);
                    objectTables.forEach((table) =>
                        paths.set(table, { path, inPlace: true }),
                    );
                    return;
                }
                const findReady = async () => {
                    const ready = await Promise.all(
                        objectTables.map(async (table) => {
                            const object = await store.findActive({
                                sourceUuid: source.sourceUuid,
                                fileId,
                                sheetId: table.sheetId,
                                version: file.version,
                            });
                            if (!object) return false;
                            if (await fetchObject(object.key)) {
                                paths.set(table, {
                                    path: localPath(object.key),
                                    inPlace: false,
                                });
                                return true;
                            }
                            await store.forget(object.key);
                            return false;
                        }),
                    );
                    return ready.every(Boolean);
                };
                if (await findReady()) return;
                await lock(
                    `${source.sourceUuid}\0${fileId}\0${file.version}`,
                    async () => {
                        // Another caller may have written them while this one waited
                        if (await findReady()) return;
                        await ingest({
                            source,
                            client,
                            formats,
                            file,
                            tables: objectTables,
                        });
                        onWritten?.();
                        if (!(await findReady())) {
                            throw new Error(
                                `The object of ${file.name} could not be read after writing it`,
                            );
                        }
                    },
                );
            }),
        );
        return tables.map((table) => paths.get(table)!);
    };

    /** Deletes objects of superseded versions; returns how many. */
    const cleanUp = async (batchSize = 500): Promise<number> => {
        const keys = await store.listPendingDelete(batchSize);
        if (keys.length === 0) return 0;
        await bucket.remove(keys);
        await Promise.all(
            keys.map((key) => rm(localPath(key), { force: true })),
        );
        await store.markDeleted(keys);
        return keys.length;
    };

    /** Deletes every object of a source. */
    const deleteSource = async (source: {
        projectUuid: string;
        sourceUuid: string;
    }) => {
        await store.deleteSource(source.sourceUuid);
        const prefix = toStorageSourcePrefix(source);
        // Parquet files read in place sit under their own local prefix
        await Promise.all(
            [prefix, `in-place/${prefix}`].map((path) =>
                rm(localPath(path), { recursive: true, force: true }),
            ),
        );
        await bucket.removePrefix(prefix);
    };

    return { read, cleanUp, deleteSource };
};

export type StorageObjects = ReturnType<typeof createStorageObjects>;
