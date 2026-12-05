import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { describeStorageParquet } from '../parquet';
import { type StorageFormat } from './format';

/**
 * Parquet files: one table each, typed from the file's own schema and
 * queried in place, with no object written. A Refresh reads only the schema.
 */
export const PARQUET_FORMAT: StorageFormat = {
    label: 'Parquet',
    inPlace: true,
    accepts: ({ name, mimeType }) =>
        /\.parquet$/i.test(name) ||
        mimeType === 'application/vnd.apache.parquet',
    read: async (_file, bytes) => {
        if (bytes.length === 0) {
            return {
                tables: [],
                skipped: [{ sheetName: null, reason: 'The file is empty' }],
            };
        }
        const directory = await mkdtemp(join(tmpdir(), 'storage-parquet-'));
        try {
            const path = join(directory, 'file.parquet');
            await writeFile(path, bytes);
            const columns = await describeStorageParquet(path);
            return {
                tables: [{ sheetId: '', sheetName: null, columns, rows: [] }],
                skipped: [],
            };
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    },
};
