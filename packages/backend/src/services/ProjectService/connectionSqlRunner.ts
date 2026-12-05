import {
    assertUnreachable,
    DuckdbConnectionType,
    getErrorMessage,
    NotFoundError,
    ParameterError,
    supportsConnectionDatabaseListing,
    WAREHOUSE_LISTED_DATABASES_LIMIT,
    WarehouseTypes,
    type CreateWarehouseCredentials,
    type WarehouseConnection,
    type WarehouseDatabaseListing,
    type WarehouseListedDatabase,
} from '@lightdash/common';
import {
    canConnectToPostgresDatabaseName,
    unopenablePostgresDatabaseMessage,
} from '@lightdash/warehouses';

export const getDatabaseListFailureReason = (
    error: unknown,
    warehouseType: WarehouseTypes,
): 'athena_glue_list_databases_denied' | 'other' => {
    if (warehouseType !== WarehouseTypes.ATHENA) return 'other';
    const message = getErrorMessage(error);
    return /(?:AccessDenied|not authorized|permission denied)/i.test(message) &&
        /glue:(?:GetDatabases|ListDatabases)\b/i.test(message)
        ? 'athena_glue_list_databases_denied'
        : 'other';
};

const getCredentialsDatabase = (
    credentials: CreateWarehouseCredentials,
): string | undefined => {
    switch (credentials.type) {
        case WarehouseTypes.BIGQUERY:
            return credentials.project;
        case WarehouseTypes.REDSHIFT:
        case WarehouseTypes.POSTGRES:
        case WarehouseTypes.TRINO:
            return credentials.dbname;
        case WarehouseTypes.CLICKHOUSE:
            return '';
        case WarehouseTypes.SNOWFLAKE:
            return credentials.database.toLowerCase();
        case WarehouseTypes.DATABRICKS:
            return credentials.catalog || 'DEFAULT';
        case WarehouseTypes.ATHENA:
        case WarehouseTypes.FABRIC:
            return credentials.database;
        case WarehouseTypes.DUCKDB:
            if (credentials.connectionType === DuckdbConnectionType.ANALYTICS) {
                return 'memory';
            }
            if (credentials.connectionType === DuckdbConnectionType.DUCKLAKE) {
                return credentials.catalogAlias ?? 'ducklake';
            }
            if (credentials.connectionType === DuckdbConnectionType.EMBEDDED) {
                return credentials.dataset;
            }
            return credentials.database;
        default:
            return assertUnreachable(credentials, 'Unknown warehouse type');
    }
};

export const getDefaultListedDatabase = (
    credentials: CreateWarehouseCredentials,
): WarehouseListedDatabase => {
    const database = getCredentialsDatabase(credentials);
    if (database === undefined) {
        throw new NotFoundError('Database not found in warehouse credentials');
    }
    switch (credentials.type) {
        case WarehouseTypes.ATHENA:
        case WarehouseTypes.CLICKHOUSE:
            return {
                name: credentials.schema,
                database,
                schema: credentials.schema,
                isDefault: true,
            };
        case WarehouseTypes.BIGQUERY:
        case WarehouseTypes.POSTGRES:
        case WarehouseTypes.REDSHIFT:
        case WarehouseTypes.SNOWFLAKE:
        case WarehouseTypes.DATABRICKS:
        case WarehouseTypes.TRINO:
        case WarehouseTypes.DUCKDB:
        case WarehouseTypes.FABRIC:
            return { name: database, database, schema: null, isDefault: true };
        default:
            return assertUnreachable(credentials, 'Unknown warehouse type');
    }
};

const toAdditionalListedDatabase = (
    credentials: CreateWarehouseCredentials,
    name: string,
): WarehouseListedDatabase => {
    if (credentials.type === WarehouseTypes.ATHENA) {
        return {
            name,
            database: credentials.database,
            schema: name,
            isDefault: false,
        };
    }
    return { name, database: name, schema: null, isDefault: false };
};

export const listConnectionDatabases = async ({
    connection,
    credentials,
    listAllDatabases,
}: {
    connection: Pick<
        WarehouseConnection,
        'listAllDatabases' | 'additionalDatabases'
    >;
    credentials: CreateWarehouseCredentials;
    listAllDatabases: () => Promise<WarehouseDatabaseListing>;
}): Promise<WarehouseDatabaseListing> => {
    const defaultDatabase = getDefaultListedDatabase(credentials);
    if (!supportsConnectionDatabaseListing(credentials.type)) {
        return {
            databases: [defaultDatabase],
            truncated: false,
            limit: WAREHOUSE_LISTED_DATABASES_LIMIT,
        };
    }
    if (connection.listAllDatabases) return listAllDatabases();

    const names = new Set([defaultDatabase.name]);
    connection.additionalDatabases.forEach((name) => {
        const trimmed = name.trim();
        if (trimmed !== '') names.add(trimmed);
    });
    const databases = [...names].map((name) =>
        name === defaultDatabase.name
            ? defaultDatabase
            : toAdditionalListedDatabase(credentials, name),
    );
    return {
        databases: databases.slice(0, WAREHOUSE_LISTED_DATABASES_LIMIT),
        truncated: databases.length > WAREHOUSE_LISTED_DATABASES_LIMIT,
        limit: WAREHOUSE_LISTED_DATABASES_LIMIT,
    };
};

export const findListedDatabase = (
    listing: WarehouseDatabaseListing,
    listedDatabaseName: string,
): WarehouseListedDatabase => {
    const listedDatabase = listing.databases.find(
        ({ name }) => name === listedDatabaseName,
    );
    if (!listedDatabase) {
        throw new NotFoundError(
            `Warehouse database "${listedDatabaseName}" not found`,
        );
    }
    return listedDatabase;
};

export const findListedCatalogDatabase = (
    listing: WarehouseDatabaseListing,
    databaseName: string,
    warehouseType: WarehouseTypes,
): WarehouseListedDatabase => {
    const listedDatabase =
        listing.databases.find(({ database }) => database === databaseName) ??
        (warehouseType === WarehouseTypes.SNOWFLAKE
            ? listing.databases.find(
                  ({ database }) =>
                      database.toLowerCase() === databaseName.toLowerCase(),
              )
            : undefined);
    if (!listedDatabase && !supportsConnectionDatabaseListing(warehouseType)) {
        return {
            name: databaseName,
            database: databaseName,
            schema: null,
            isDefault: false,
        };
    }
    if (!listedDatabase) {
        throw new NotFoundError(
            `Warehouse database "${databaseName}" not found`,
        );
    }
    return listedDatabase;
};

export const credentialsForListedDatabase = (
    credentials: CreateWarehouseCredentials,
    listedDatabase: WarehouseListedDatabase,
): CreateWarehouseCredentials => {
    if (
        credentials.type !== WarehouseTypes.POSTGRES ||
        listedDatabase.database === credentials.dbname
    ) {
        return credentials;
    }
    if (!canConnectToPostgresDatabaseName(listedDatabase.database)) {
        throw new ParameterError(
            unopenablePostgresDatabaseMessage(listedDatabase.database),
        );
    }
    return { ...credentials, dbname: listedDatabase.database };
};
