import { DuckDBInstance, version } from '@duckdb/node-api';
import {
    ALLOWED_FUNCTIONS,
    DENIED_FUNCTIONS,
    DENIED_TABLE_FUNCTIONS,
    DUCKDB_FUNCTIONS_VERSION,
    DUCKDB_SESSION_EXTENSIONS,
    DUCKLAKE_TABLE_FUNCTIONS,
    STORAGE_TABLE_FUNCTIONS,
    USER_TABLE_FUNCTIONS,
} from './duckdbFunctions';

const allowedTableFunctions = [
    ...USER_TABLE_FUNCTIONS,
    ...STORAGE_TABLE_FUNCTIONS,
    ...DUCKLAKE_TABLE_FUNCTIONS,
];
const tableFunctions = [
    ...allowedTableFunctions,
    ...Object.keys(DENIED_TABLE_FUNCTIONS),
];
const functions = [...ALLOWED_FUNCTIONS, ...Object.keys(DENIED_FUNCTIONS)];
const deniedNames = [
    ...Object.keys(DENIED_TABLE_FUNCTIONS),
    ...Object.keys(DENIED_FUNCTIONS),
];

// Set when bumping DuckDB, to sort the functions of every session extension.
// It downloads them, so the unit tests run without it and check DuckDB's own.
const withExtensions = process.env.DUCKDB_TABLE_FUNCTIONS_EXTENSIONS === 'true';

type ReportedFunction = { name: string; type: string; definition: string };

const getReportedFunctions = async (): Promise<ReportedFunction[]> => {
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
            "SELECT DISTINCT lower(function_name) AS name, function_type AS type, coalesce(macro_definition, '') AS definition FROM duckdb_functions()",
        );
        const rows = await result.getRowObjectsJS();
        return rows.map((row) => ({
            name: String(row.name),
            type: String(row.type),
            definition: String(row.definition),
        }));
    } finally {
        connection.disconnectSync();
        instance.closeSync();
    }
};

const isTableFunction = ({ type }: ReportedFunction) =>
    type === 'table' || type === 'table_macro';
const isOtherFunction = ({ type }: ReportedFunction) =>
    type === 'scalar' || type === 'aggregate' || type === 'macro';
const namesOf = (reported: ReportedFunction[]) =>
    reported.map(({ name }) => name);

describe('DuckDB function lists', () => {
    let reported: ReportedFunction[];

    beforeAll(async () => {
        reported = await getReportedFunctions();
    });

    it('were sorted for the DuckDB version in use', () => {
        expect(
            version(),
            'DuckDB changed: run this test with DUCKDB_TABLE_FUNCTIONS_EXTENSIONS=true, sort any new function in duckdbFunctions.ts, then update DUCKDB_FUNCTIONS_VERSION',
        ).toBe(DUCKDB_FUNCTIONS_VERSION);
    });

    it('name each function once, in lower case', () => {
        expect(tableFunctions.length).toBe(new Set(tableFunctions).size);
        expect(functions.length).toBe(new Set(functions).size);
        tableFunctions.forEach((name) => expect(name).toMatch(/^[a-z0-9_]+$/));
        functions.forEach((name) => expect(name).toBe(name.toLowerCase()));
    });

    it('never allow a name that the other kind denies', () => {
        // The parse tree check refuses a denied name of either kind
        expect(
            allowedTableFunctions.filter((name) => name in DENIED_FUNCTIONS),
        ).toEqual([]);
        expect(
            ALLOWED_FUNCTIONS.filter((name) => name in DENIED_TABLE_FUNCTIONS),
        ).toEqual([]);
    });

    it('sort every table function DuckDB has', () => {
        const known = new Set(tableFunctions);
        expect(
            namesOf(reported.filter(isTableFunction)).filter(
                (name) => !known.has(name),
            ),
            'Sort these table functions into a list in duckdbFunctions.ts',
        ).toEqual([]);
    });

    it('sort every scalar, aggregate and macro function DuckDB has', () => {
        const known = new Set(functions);
        expect(
            namesOf(reported.filter(isOtherFunction)).filter(
                (name) => !known.has(name),
            ),
            'Sort these functions into ALLOWED_FUNCTIONS or DENIED_FUNCTIONS in duckdbFunctions.ts',
        ).toEqual([]);
    });

    it('allow no macro that calls a denied function', () => {
        // The parse tree names the macro, not the functions inside it
        const allowed = new Set<string>([
            ...allowedTableFunctions,
            ...ALLOWED_FUNCTIONS,
        ]);
        // The parse tree check vets the table histogram_values reads
        const checkedCalls = new Set(['histogram_values:query_table']);
        expect(
            namesOf(
                reported.filter(
                    ({ name, type, definition }) =>
                        (type === 'macro' || type === 'table_macro') &&
                        allowed.has(name) &&
                        deniedNames.some(
                            (denied) =>
                                !checkedCalls.has(`${name}:${denied}`) &&
                                new RegExp(
                                    `\\b${denied}\\s*"?\\s*\\(`,
                                    'i',
                                ).test(definition),
                        ),
                ),
            ),
        ).toEqual([]);
    });

    it.runIf(withExtensions)('name only functions that exist', () => {
        const existingTables = new Set(
            namesOf(reported.filter(isTableFunction)),
        );
        const existing = new Set(namesOf(reported.filter(isOtherFunction)));
        expect(
            tableFunctions.filter((name) => !existingTables.has(name)),
        ).toEqual([]);
        expect(functions.filter((name) => !existing.has(name))).toEqual([]);
    });
});
