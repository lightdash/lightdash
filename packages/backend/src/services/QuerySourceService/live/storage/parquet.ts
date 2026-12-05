import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { DimensionType } from '@lightdash/common';
import { dirname } from 'path';
import { type LiveColumn } from '../types';
import { type StorageColumn, type StorageFileTable } from './formats/format';

/** A column of an object: its key in the catalog, the header it reads and its fixed type. */
export type StorageObjectColumn = {
    key: string;
    header: string;
    type: DimensionType;
};

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
const quoteText = (text: string) => `'${text.replaceAll("'", "''")}'`;

const toDuckDbType = (type: DimensionType): string => {
    switch (type) {
        case DimensionType.NUMBER:
            return 'DOUBLE';
        case DimensionType.BOOLEAN:
            return 'BOOLEAN';
        case DimensionType.DATE:
            return 'DATE';
        case DimensionType.TIMESTAMP:
            return 'TIMESTAMP';
        default:
            return 'VARCHAR';
    }
};

/** A DuckDB type name as a column type: numbers, booleans, dates and timestamps, the rest text. */
export const toStorageColumnType = (duckDbType: string): DimensionType => {
    const type = duckDbType.toUpperCase();
    if (
        /^(DECIMAL|DOUBLE|FLOAT|REAL|HUGEINT|U?BIGINT|U?INTEGER|U?SMALLINT|U?TINYINT|UHUGEINT)/.test(
            type,
        )
    ) {
        return DimensionType.NUMBER;
    }
    if (type === 'BOOLEAN') return DimensionType.BOOLEAN;
    if (type === 'DATE') return DimensionType.DATE;
    if (type.startsWith('TIMESTAMP')) return DimensionType.TIMESTAMP;
    return DimensionType.STRING;
};

/** A reader's value as text DuckDB casts: dates as ISO, everything else as written. */
const toText = (value: unknown): string | null => {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
};

/**
 * Each database is small and reads only what it is given: one thread, a
 * memory cap, no extensions, and files only in the directories named.
 */
const openDuckDb = async (directories: string[]) => {
    const instance = await DuckDBInstance.create(':memory:', {
        threads: '1',
        memory_limit: '512MB',
        autoinstall_known_extensions: 'false',
        autoload_known_extensions: 'false',
        allow_community_extensions: 'false',
    });
    const connection = await instance.connect();
    await connection.run(
        `SET allowed_directories = [${directories.map(quoteText).join(', ')}]`,
    );
    await connection.run(`SET enable_external_access = false`);
    await connection.run('SET lock_configuration = true');
    return {
        connection,
        close: () => {
            try {
                connection.closeSync();
            } finally {
                instance.closeSync();
            }
        },
    };
};

export const withDuckDb = async <T>(
    directories: string[],
    use: (connection: DuckDBConnection) => Promise<T>,
): Promise<T> => {
    const { connection, close } = await openDuckDb(directories);
    try {
        return await use(connection);
    } finally {
        close();
    }
};

/**
 * Writes one table of a file to Parquet at `path`, its columns keyed and
 * typed as the catalog fixed them. Each column reads the header of its
 * name; a value that doesn't read as the column's type, or a header the
 * file no longer has, is null. Returns the rows written.
 */
export const writeStorageParquet = async ({
    table,
    columns,
    path,
}: {
    table: Pick<StorageFileTable, 'columns' | 'rows'>;
    columns: StorageObjectColumn[];
    path: string;
}): Promise<number> =>
    withDuckDb([dirname(path)], async (connection) => {
        const headers = table.columns.map(({ name }) => name);
        const staged = headers.map((_, index) => `c${index}`);
        await connection.run(
            `CREATE TABLE staged (${[
                ...staged.map((name) => `${name} VARCHAR`),
                // A table with no columns still needs one
                '__row BIGINT',
            ].join(', ')})`,
        );
        const appender = await connection.createAppender('staged');
        try {
            table.rows.forEach((row, rowIndex) => {
                staged.forEach((_, index) => {
                    const text = toText(row[index]);
                    if (text === null) appender.appendNull();
                    else appender.appendVarchar(text);
                });
                appender.appendBigInt(BigInt(rowIndex));
                appender.endRow();
            });
            appender.flushSync();
        } finally {
            appender.closeSync();
        }
        // A header can repeat: the nth column with a header reads the nth
        // header like it, so each keeps its own values
        const seen = new Map<string, number>();
        const select = columns.map(({ key, header, type }) => {
            const nth = seen.get(header) ?? 0;
            seen.set(header, nth + 1);
            const index = headers.findIndex(
                (name, at) =>
                    name === header &&
                    headers.slice(0, at).filter((h) => h === header).length ===
                        nth,
            );
            const value = index === -1 ? 'NULL' : staged[index];
            return `TRY_CAST(${value} AS ${toDuckDbType(type)}) AS ${quote(key)}`;
        });
        await connection.run(
            `COPY (SELECT ${
                select.length > 0 ? select.join(', ') : 'NULL AS __empty'
            } FROM staged ORDER BY __row) TO ${quoteText(path)} (FORMAT PARQUET, COMPRESSION zstd)`,
        );
        return table.rows.length;
    });

/** The columns of a Parquet file, typed, for one read in place. */
export const describeStorageParquet = async (
    path: string,
): Promise<StorageColumn[]> =>
    withDuckDb([dirname(path)], async (connection) => {
        const result = await connection.run(
            `SELECT column_name, column_type FROM (DESCRIBE SELECT * FROM read_parquet(${quoteText(path)}))`,
        );
        const rows = await result.getRowObjectsJS();
        return rows.map((row) => ({
            name: String(row.column_name),
            type: toStorageColumnType(String(row.column_type)),
        }));
    });

const toRowValue = (value: unknown, type: DimensionType): unknown => {
    if (value === null || value === undefined) return null;
    if (typeof value === 'bigint') return Number(value);
    if (value instanceof Date) {
        return type === DimensionType.DATE
            ? value.toISOString().slice(0, 10)
            : value.toISOString();
    }
    if (typeof value === 'object') return JSON.stringify(value);
    return value;
};

/**
 * Runs one SQL query over Parquet files, each a view by its table name,
 * reading no file but those. At most `limit` rows come back, and
 * `hasMoreRows` says whether there were more.
 */
export const queryStorageParquet = async ({
    sql,
    tables,
    limit,
}: {
    sql: string;
    /**
     * Each table's name and the local Parquet file it reads. With
     * `columns`, the file is read in place: each column reads its header,
     * cast to its type, as its key.
     */
    tables: { name: string; path: string; columns?: StorageObjectColumn[] }[];
    limit: number;
}): Promise<{
    columns: LiveColumn[];
    rows: Record<string, unknown>[];
    hasMoreRows: boolean;
}> =>
    withDuckDb(
        [...new Set(tables.map(({ path }) => dirname(path)))],
        async (connection) => {
            await tables.reduce(
                (done, { name, path, columns }) =>
                    done.then(async () => {
                        const select = columns
                            ? columns
                                  .map(
                                      ({ key, header, type }) =>
                                          `TRY_CAST(${quote(header)} AS ${toDuckDbType(type)}) AS ${quote(key)}`,
                                  )
                                  .join(', ')
                            : '*';
                        await connection.run(
                            `CREATE VIEW ${quote(name)} AS SELECT ${select} FROM read_parquet(${quoteText(path)})`,
                        );
                    }),
                Promise.resolve(),
            );
            const statements = await connection.extractStatements(sql);
            if (statements.count !== 1) {
                throw new Error('A storage query is one SELECT statement');
            }
            const result = await connection.run(
                `SELECT * FROM (${sql}) AS storage_query LIMIT ${limit + 1}`,
            );
            const names = result.columnNames();
            const types = result
                .columnTypes()
                .map((type) => toStorageColumnType(type.toString()));
            const rows = (await result.getRowObjectsJS()).map((row) =>
                Object.fromEntries(
                    names.map((name, index) => [
                        name,
                        toRowValue(row[name], types[index]),
                    ]),
                ),
            );
            return {
                columns: names.map((name, index) => ({
                    name,
                    type: types[index],
                })),
                rows: rows.slice(0, limit),
                hasMoreRows: rows.length > limit,
            };
        },
    );
