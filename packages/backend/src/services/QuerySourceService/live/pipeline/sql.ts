import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import {
    DimensionType,
    type FieldId,
    type ResultColumns,
} from '@lightdash/common';
import { refuseLiveQuery } from '../query/refuse';
import { toNumber } from './bins';
import type { LiveRows } from './pipeline';

/**
 * A column the composer step adds to every row, computed by DuckDB from the
 * row's other columns. `sql` is a DuckDB expression whose column
 * references are quoted field ids, as `toLiveSqlColumnRef` writes them.
 */
export type LiveSqlColumn = {
    fieldId: FieldId;
    sql: string;
    /** What the user calls the field, for refusals. */
    label: string;
};

const TABLE = 'live_rows';
const ORDINAL = '__live_row';
/** Custom SQL past this long stops, instead of holding the query open. */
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

/** A column reference in a `LiveSqlColumn`'s SQL. */
export const toLiveSqlColumnRef = (fieldId: FieldId) =>
    `"${fieldId.replaceAll('"', '""')}"`;

const toStoredType = (type: DimensionType | undefined) => {
    switch (type) {
        case DimensionType.NUMBER:
            return 'DOUBLE';
        case DimensionType.BOOLEAN:
            return 'BOOLEAN';
        default:
            return 'VARCHAR';
    }
};

/** How the rows read a column: dates and times are typed for date functions. */
const toReadColumn = (fieldId: FieldId, type: DimensionType | undefined) => {
    const ref = toLiveSqlColumnRef(fieldId);
    switch (type) {
        case DimensionType.DATE:
            return `TRY_CAST(${ref} AS DATE) AS ${ref}`;
        case DimensionType.TIMESTAMP:
            return `TRY_CAST(${ref} AS TIMESTAMP) AS ${ref}`;
        default:
            return ref;
    }
};

const toResultType = (duckdbType: string): DimensionType => {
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

const appendRows = async (
    connection: DuckDBConnection,
    { rows, columns }: LiveRows,
    fieldIds: FieldId[],
) => {
    const appender = await connection.createAppender(`${TABLE}_stored`);
    try {
        rows.forEach((row, index) => {
            appender.appendDouble(index);
            fieldIds.forEach((fieldId) => {
                const value = row[fieldId];
                const type = columns[fieldId]?.type;
                if (value === null || value === undefined) {
                    appender.appendNull();
                } else if (type === DimensionType.NUMBER) {
                    const number = toNumber(value);
                    if (number === null) appender.appendNull();
                    else appender.appendDouble(number);
                } else if (type === DimensionType.BOOLEAN) {
                    appender.appendBoolean(
                        value === true || value === 'true' || value === 1,
                    );
                } else {
                    appender.appendVarchar(
                        typeof value === 'string' ? value : String(value),
                    );
                }
            });
            appender.endRow();
        });
        appender.flushSync();
    } finally {
        appender.closeSync();
    }
};

/** Runs `sql`, stopping it once it runs past the timeout. */
const runWithTimeout = async (connection: DuckDBConnection, sql: string) => {
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        connection.interrupt();
    }, TIMEOUT_MS);
    try {
        return await connection.run(sql);
    } catch (error) {
        if (timedOut) {
            throw new Error(
                `it ran for over ${TIMEOUT_MS / 1000} seconds and was stopped`,
            );
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
};

const toErrorMessage = (error: unknown) =>
    (error instanceof Error ? error.message : String(error)).split('\n')[0];

/**
 * Adds `added` to every row: DuckDB runs each column's SQL over the row's
 * other columns, in an in-memory database that can read nothing else.
 * Rows keep their order and their own values; SQL DuckDB can't run
 * refuses, naming the field.
 */
export const addLiveSqlColumns = async (
    rows: LiveRows,
    added: LiveSqlColumn[],
): Promise<LiveRows> => {
    if (added.length === 0) return rows;
    const fieldIds = Object.keys(rows.columns);
    const instance = await DuckDBInstance.create(':memory:', INSTANCE_OPTIONS);
    try {
        const connection = await instance.connect();
        try {
            await connection.run('SET lock_configuration = true');
            await connection.run(
                `CREATE TABLE ${TABLE}_stored (${[
                    `${ORDINAL} DOUBLE`,
                    ...fieldIds.map(
                        (fieldId) =>
                            `${toLiveSqlColumnRef(fieldId)} ${toStoredType(
                                rows.columns[fieldId]?.type,
                            )}`,
                    ),
                ].join(', ')})`,
            );
            await appendRows(connection, rows, fieldIds);
            await connection.run(
                `CREATE VIEW ${TABLE} AS SELECT ${[
                    ORDINAL,
                    ...fieldIds.map((fieldId) =>
                        toReadColumn(fieldId, rows.columns[fieldId]?.type),
                    ),
                ].join(', ')} FROM ${TABLE}_stored`,
            );
            const toSelect = (columns: LiveSqlColumn[]) =>
                `SELECT ${columns
                    .map(
                        ({ fieldId, sql }) =>
                            `(${sql}) AS ${toLiveSqlColumnRef(fieldId)}`,
                    )
                    .join(', ')} FROM ${TABLE} ORDER BY ${ORDINAL}`;
            const run = async (columns: LiveSqlColumn[]) => {
                // One statement only: custom SQL is an expression
                const statements = await connection.extractStatements(
                    toSelect(columns),
                );
                if (statements.count !== 1) {
                    throw new Error('it must be one expression');
                }
                return runWithTimeout(connection, toSelect(columns));
            };
            const result = await run(added).catch(async (error) => {
                // Name the field whose SQL can't run
                const failed = await added.reduce<
                    Promise<{ column: LiveSqlColumn; error: unknown } | null>
                >(async (found, column) => {
                    const previous = await found;
                    if (previous) return previous;
                    return run([column]).then(
                        () => null,
                        (columnError: unknown) => ({
                            column,
                            error: columnError,
                        }),
                    );
                }, Promise.resolve(null));
                throw refuseLiveQuery(
                    'live_source.refused.custom_sql',
                    failed
                        ? `${failed.column.label} can't be computed from this live source's rows: ${toErrorMessage(failed.error)}.`
                        : `A custom field can't be computed from this live source's rows: ${toErrorMessage(error)}.`,
                );
            });
            const types = Object.fromEntries(
                result
                    .columnNames()
                    .map((name, index) => [
                        name,
                        toResultType(result.columnTypes()[index].toString()),
                    ]),
            );
            const values = await result.getRowObjectsJS();
            return {
                rows: rows.rows.map((row, index) => ({
                    ...row,
                    ...Object.fromEntries(
                        added.map(({ fieldId }) => [
                            fieldId,
                            toRowValue(
                                values[index]?.[fieldId],
                                types[fieldId],
                            ),
                        ]),
                    ),
                })),
                columns: {
                    ...rows.columns,
                    ...(Object.fromEntries(
                        added.map(({ fieldId }) => [
                            fieldId,
                            { reference: fieldId, type: types[fieldId] },
                        ]),
                    ) as ResultColumns),
                },
            };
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
