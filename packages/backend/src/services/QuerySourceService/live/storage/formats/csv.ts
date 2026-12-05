import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { toStorageColumnType, withDuckDb } from '../parquet';
import { type StorageFormat } from './format';

const quoteText = (text: string) => `'${text.replaceAll("'", "''")}'`;

const CSV_TYPES = new Set([
    'text/csv',
    'text/tab-separated-values',
    'application/csv',
]);

/**
 * CSV and TSV files: one table each, read with DuckDB's CSV reader, which
 * finds the delimiter and each column's type from every row. The first row
 * is the header.
 */
export const CSV_FORMAT: StorageFormat = {
    label: 'CSV',
    accepts: ({ name, mimeType }) =>
        /\.(csv|tsv)$/i.test(name) ||
        (mimeType !== undefined && CSV_TYPES.has(mimeType)),
    read: async (_file, bytes) => {
        if (bytes.toString('utf8').trim().length === 0) {
            return {
                tables: [],
                skipped: [{ sheetName: null, reason: 'The file is empty' }],
            };
        }
        const directory = await mkdtemp(join(tmpdir(), 'storage-csv-'));
        try {
            const path = join(directory, 'file.csv');
            await writeFile(path, bytes);
            return await withDuckDb([directory], async (connection) => {
                const relation = `read_csv(${quoteText(path)}, header = true, sample_size = -1, all_varchar = false)`;
                const described = await (
                    await connection.run(
                        `SELECT column_name, column_type FROM (DESCRIBE SELECT * FROM ${relation})`,
                    )
                ).getRowObjectsJS();
                const columns = described.map((row) => ({
                    name: String(row.column_name),
                    type: toStorageColumnType(String(row.column_type)),
                }));
                const rows = (
                    await (
                        await connection.run(`SELECT * FROM ${relation}`)
                    ).getRowsJS()
                ).map((row) =>
                    row.map((value) =>
                        typeof value === 'bigint' ? Number(value) : value,
                    ),
                );
                return {
                    tables: [{ sheetId: '', sheetName: null, columns, rows }],
                    skipped: [],
                };
            });
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    },
};
