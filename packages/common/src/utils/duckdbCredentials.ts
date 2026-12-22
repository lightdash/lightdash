import { ParameterError } from '../types/errors';
import {
    DuckdbConnectionType,
    WarehouseTypes,
    type CreateWarehouseCredentials,
} from '../types/projects';

/**
 * DuckDB opens a local, in-memory database for this name instead of connecting
 * to MotherDuck, so it is reserved for internal flows and never accepted from
 * users.
 */
export const DUCKDB_IN_MEMORY_DATABASE = ':memory:';

export const isInMemoryDuckdbCredentials = (
    credentials: CreateWarehouseCredentials,
): boolean =>
    credentials.type === WarehouseTypes.DUCKDB &&
    credentials.connectionType === DuckdbConnectionType.MOTHERDUCK &&
    credentials.database.trim().toLowerCase() === DUCKDB_IN_MEMORY_DATABASE;

/** User-supplied credentials never name an in-memory DuckDB database. */
export const assertNoInMemoryDuckdbCredentials = (
    credentials: CreateWarehouseCredentials,
): void => {
    if (isInMemoryDuckdbCredentials(credentials)) {
        throw new ParameterError(
            'An in-memory DuckDB database is not supported for warehouse connections. Connect to a MotherDuck database instead.',
        );
    }
};
