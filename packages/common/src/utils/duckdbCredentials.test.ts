import { ParameterError } from '../types/errors';
import {
    DuckdbConnectionType,
    WarehouseTypes,
    type CreateDuckdbMotherduckCredentials,
    type CreatePostgresCredentials,
} from '../types/projects';
import {
    assertNoInMemoryDuckdbCredentials,
    isInMemoryDuckdbCredentials,
} from './duckdbCredentials';

describe('in-memory DuckDB credentials', () => {
    test.each([
        { name: 'exact', database: ':memory:' },
        { name: 'padded', database: '  :memory: ' },
        { name: 'mixed case', database: ':Memory:' },
    ])(
        'rejects a MotherDuck connection with database $name',
        ({ database }) => {
            const credentials: CreateDuckdbMotherduckCredentials = {
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.MOTHERDUCK,
                database,
                schema: 'main',
                token: '',
            };
            expect(isInMemoryDuckdbCredentials(credentials)).toBe(true);
            expect(() =>
                assertNoInMemoryDuckdbCredentials(credentials),
            ).toThrow(ParameterError);
        },
    );

    test('accepts a named MotherDuck database', () => {
        const credentials: CreateDuckdbMotherduckCredentials = {
            type: WarehouseTypes.DUCKDB,
            connectionType: DuckdbConnectionType.MOTHERDUCK,
            database: 'analytics',
            schema: 'main',
            token: 'token',
        };
        expect(isInMemoryDuckdbCredentials(credentials)).toBe(false);
        expect(() =>
            assertNoInMemoryDuckdbCredentials(credentials),
        ).not.toThrow();
    });

    test('ignores other warehouse types', () => {
        const credentials: CreatePostgresCredentials = {
            type: WarehouseTypes.POSTGRES,
            host: 'localhost',
            port: 5432,
            user: 'user',
            password: 'password',
            dbname: ':memory:',
            schema: 'public',
        };
        expect(isInMemoryDuckdbCredentials(credentials)).toBe(false);
    });
});
