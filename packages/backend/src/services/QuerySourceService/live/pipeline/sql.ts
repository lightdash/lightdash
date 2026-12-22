import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { DimensionType, type FieldId } from '@lightdash/common';
import type { LiveRows } from './pipeline';

/**
 * A column the local step adds to every row, computed by DuckDB from the
 * row's other columns. `sql` is a DuckDB expression whose column
 * references are written by `toLiveSqlColumnRef` or `toLiveSqlTypedRef`.
 */
export type LiveSqlColumn = {
    fieldId: FieldId;
    sql: string;
    /** What the user calls the field, for refusals. */
    label: string;
};

/** SQL past this long stops, instead of holding the query open. */
const TIMEOUT_MS = 30_000;
/**
 * Each query gets its own database: one thread and a small memory cap keep
 * custom SQL from taking the whole process. Live rows are capped at the
 * query's row limit, so this is far more than they need.
 */
const INSTANCE_OPTIONS = {
    threads: '1',
    memory_limit: '256MB',
    enable_external_access: 'false',
    autoinstall_known_extensions: 'false',
    autoload_known_extensions: 'false',
    allow_community_extensions: 'false',
};

/** The column every loaded table carries: the row's place in its fetch. */
export const LIVE_ROW_ORDINAL = '__row';

/** A column or table reference in the local step's SQL. */
export const toLiveSqlColumnRef = (fieldId: string) =>
    `"${fieldId.replaceAll('"', '""')}"`;

/**
 * A column as custom SQL reads it, typed as its field is: rows hold what
 * the vendor sent, such as numbers or dates as text.
 */
export const toLiveSqlTypedRef = (
    fieldId: string,
    type: DimensionType | undefined,
) => {
    const ref = toLiveSqlColumnRef(fieldId);
    switch (type) {
        case DimensionType.NUMBER:
            return `TRY_CAST(${ref} AS DOUBLE)`;
        case DimensionType.BOOLEAN:
            return `TRY_CAST(${ref} AS BOOLEAN)`;
        case DimensionType.DATE:
            return `TRY_CAST(${ref} AS DATE)`;
        case DimensionType.TIMESTAMP:
            return `TRY_CAST(${ref} AS TIMESTAMP)`;
        default:
            return ref;
    }
};

/** How a loaded column holds its values: as the values are, not the field. */
export type LiveStoredType =
    | DimensionType.NUMBER
    | DimensionType.BOOLEAN
    | DimensionType.STRING;

const isPresent = (value: unknown) => value !== null && value !== undefined;

/** Every field a table's rows hold, typed or not. */
const getFieldIds = ({ rows, columns }: LiveRows): FieldId[] => [
    ...new Set([
        ...Object.keys(columns),
        ...rows.flatMap((row) => Object.keys(row)),
    ]),
];

/**
 * How each column of `table` loads: numbers when every value is a number,
 * booleans when every value is one, text otherwise, so SQL compares the
 * values as the rows hold them.
 */
export const getLiveStoredTypes = (
    table: LiveRows,
): Record<FieldId, LiveStoredType> =>
    Object.fromEntries(
        getFieldIds(table).map((fieldId): [FieldId, LiveStoredType] => {
            const values = table.rows
                .map((row) => row[fieldId])
                .filter(isPresent);
            const all = (type: string) =>
                values.length > 0 &&
                values.every((value) => typeof value === type);
            if (all('number')) return [fieldId, DimensionType.NUMBER];
            if (all('boolean')) return [fieldId, DimensionType.BOOLEAN];
            return [fieldId, DimensionType.STRING];
        }),
    );

const toDuckDbType = (type: LiveStoredType) => {
    switch (type) {
        case DimensionType.NUMBER:
            return 'DOUBLE';
        case DimensionType.BOOLEAN:
            return 'BOOLEAN';
        default:
            return 'VARCHAR';
    }
};

export const toLiveResultType = (duckdbType: string): DimensionType => {
    if (duckdbType === 'BOOLEAN') return DimensionType.BOOLEAN;
    if (duckdbType === 'DATE') return DimensionType.DATE;
    if (duckdbType.startsWith('TIMESTAMP')) return DimensionType.TIMESTAMP;
    if (
        /INT|DOUBLE|FLOAT|DECIMAL|REAL|NUMERIC/.test(duckdbType) &&
        !duckdbType.includes('INTERVAL')
    ) {
        return DimensionType.NUMBER;
    }
    return DimensionType.STRING;
};

/** A DuckDB value as live rows hold values: numbers, text, dates as ISO text. */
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

const loadTable = async (
    connection: DuckDBConnection,
    name: string,
    table: LiveRows,
) => {
    const types = getLiveStoredTypes(table);
    const fieldIds = Object.keys(types);
    await connection.run(
        `CREATE TABLE ${toLiveSqlColumnRef(name)} (${[
            `${LIVE_ROW_ORDINAL} BIGINT`,
            ...fieldIds.map(
                (fieldId) =>
                    `${toLiveSqlColumnRef(fieldId)} ${toDuckDbType(
                        types[fieldId],
                    )}`,
            ),
        ].join(', ')})`,
    );
    const appender = await connection.createAppender(name);
    try {
        table.rows.forEach((row, index) => {
            appender.appendBigInt(BigInt(index));
            fieldIds.forEach((fieldId) => {
                const value = row[fieldId];
                if (!isPresent(value)) {
                    appender.appendNull();
                } else if (types[fieldId] === DimensionType.NUMBER) {
                    appender.appendDouble(value as number);
                } else if (types[fieldId] === DimensionType.BOOLEAN) {
                    appender.appendBoolean(value as boolean);
                } else if (typeof value === 'object') {
                    appender.appendVarchar(JSON.stringify(value));
                } else {
                    appender.appendVarchar(String(value));
                }
            });
            appender.endRow();
        });
        appender.flushSync();
    } finally {
        appender.closeSync();
    }
};

const timeoutError = () =>
    new Error(`it ran for over ${TIMEOUT_MS / 1000} seconds and was stopped`);

/** Stops execution past the timeout and refuses rows converted past it. */
const runWithTimeout = async <T>(
    connection: DuckDBConnection,
    run: () => Promise<T>,
): Promise<T> => {
    const startedAt = Date.now();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        connection.interrupt();
    }, TIMEOUT_MS);
    try {
        const result = await run();
        if (timedOut || Date.now() - startedAt >= TIMEOUT_MS) {
            throw timeoutError();
        }
        return result;
    } catch (error) {
        if (timedOut) {
            throw timeoutError();
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
};

/** The first line of a DuckDB error, as a refusal can quote it. */
export const toLiveSqlErrorMessage = (error: unknown) =>
    (error instanceof Error ? error.message : String(error)).split('\n')[0];

/** Rows DuckDB returned, with each column's type. */
export type LiveSqlResult = {
    rows: Record<string, unknown>[];
    types: Record<string, DimensionType>;
};

/** A session over the loaded tables: queries run one at a time. */
export type LiveSqlSession = {
    run: (sql: string, rowLimit?: number) => Promise<LiveSqlResult>;
};

const withDisplayLimit = (sql: string, rowLimit: number): string => {
    if (!Number.isInteger(rowLimit) || rowLimit < 0) {
        throw new Error('its row limit must be a non-negative integer');
    }
    return `SELECT * FROM (${sql.trim().replace(/;+$/, '')}\n) AS lightdash_display_limit LIMIT ${rowLimit}`;
};

/**
 * Loads `tables` into an in-memory DuckDB that can read nothing else, each
 * row numbered by `LIVE_ROW_ORDINAL` and each column typed by
 * `getLiveStoredTypes`, and hands `use` a session that runs one statement
 * at a time over them.
 */
export const withLiveSql = async <T>(
    tables: Record<string, LiveRows>,
    use: (session: LiveSqlSession) => Promise<T>,
): Promise<T> => {
    const instance = await DuckDBInstance.create(':memory:', INSTANCE_OPTIONS);
    try {
        const connection = await instance.connect();
        try {
            await connection.run('SET lock_configuration = true');
            await Object.entries(tables).reduce(
                (loaded, [name, table]) =>
                    loaded.then(() => loadTable(connection, name, table)),
                Promise.resolve(),
            );
            return await use({
                run: async (sql, rowLimit) => {
                    // One statement only: custom SQL is an expression
                    const statements = await connection.extractStatements(sql);
                    if (statements.count !== 1) {
                        throw new Error('it must be one expression');
                    }
                    return runWithTimeout(connection, async () => {
                        const result =
                            rowLimit === undefined
                                ? await connection.run(sql)
                                : await connection.streamAndReadUntil(
                                      withDisplayLimit(sql, rowLimit),
                                      rowLimit,
                                  );
                        const columnTypes = result.columnTypes();
                        const types = Object.fromEntries(
                            result
                                .columnNames()
                                .map((name, index) => [
                                    name,
                                    toLiveResultType(
                                        columnTypes[index].toString(),
                                    ),
                                ]),
                        );
                        const rows = (await result.getRowObjectsJS()).map(
                            (row) =>
                                Object.fromEntries(
                                    Object.entries(row).map(([name, value]) => [
                                        name,
                                        toRowValue(value, types[name]),
                                    ]),
                                ),
                        );
                        return { rows, types };
                    });
                },
            });
        } finally {
            try {
                connection.closeSync();
            } catch {
                // best-effort cleanup
            }
        }
    } finally {
        try {
            instance.closeSync();
        } catch {
            // best-effort cleanup
        }
    }
};
