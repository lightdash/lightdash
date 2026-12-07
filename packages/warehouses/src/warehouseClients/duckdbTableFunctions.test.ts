import { DuckDBInstance, version } from '@duckdb/node-api';
import {
    DENIED_TABLE_FUNCTIONS,
    DUCKDB_SESSION_EXTENSIONS,
    DUCKDB_TABLE_FUNCTIONS_VERSION,
    DUCKLAKE_TABLE_FUNCTIONS,
    STORAGE_TABLE_FUNCTIONS,
    USER_TABLE_FUNCTIONS,
} from './duckdbTableFunctions';

const sorted = [
    ...USER_TABLE_FUNCTIONS,
    ...STORAGE_TABLE_FUNCTIONS,
    ...DUCKLAKE_TABLE_FUNCTIONS,
    ...Object.keys(DENIED_TABLE_FUNCTIONS),
];

// Set when bumping DuckDB, to sort the functions of every session extension.
// It downloads them, so CI runs without it and checks DuckDB's own functions.
const withExtensions = process.env.DUCKDB_TABLE_FUNCTIONS_EXTENSIONS === 'true';

const getTableFunctions = async (): Promise<string[]> => {
    const instance = await DuckDBInstance.create(':memory:');
    const connection = await instance.connect();
    try {
        if (withExtensions) {
            await connection.run(
                DUCKDB_SESSION_EXTENSIONS.map(
                    (extension) => `INSTALL ${extension}; LOAD ${extension};`,
                ).join(' '),
            );
        }
        const result = await connection.run(
            "SELECT DISTINCT lower(function_name) AS name FROM duckdb_functions() WHERE function_type IN ('table', 'table_macro')",
        );
        const rows = await result.getRowObjectsJS();
        return rows.map(({ name }) => String(name));
    } finally {
        connection.disconnectSync();
        instance.closeSync();
    }
};

describe('DuckDB table function lists', () => {
    it('were sorted for the DuckDB version in use', () => {
        expect(
            version(),
            'DuckDB changed: run this test with DUCKDB_TABLE_FUNCTIONS_EXTENSIONS=true, sort any new function in duckdbTableFunctions.ts, then update DUCKDB_TABLE_FUNCTIONS_VERSION',
        ).toBe(DUCKDB_TABLE_FUNCTIONS_VERSION);
    });

    it('name each function once, in lower case', () => {
        expect(sorted.length).toBe(new Set(sorted).size);
        sorted.forEach((name) => expect(name).toMatch(/^[a-z0-9_]+$/));
    });

    it('sort every table function DuckDB has', async () => {
        const known = new Set(sorted);
        const unsorted = (await getTableFunctions()).filter(
            (name) => !known.has(name),
        );
        expect(
            unsorted,
            'Sort these table functions into a list in duckdbTableFunctions.ts',
        ).toEqual([]);
    });

    it.runIf(withExtensions)('name only functions that exist', async () => {
        const existing = new Set(await getTableFunctions());
        expect(sorted.filter((name) => !existing.has(name))).toEqual([]);
    });
});
