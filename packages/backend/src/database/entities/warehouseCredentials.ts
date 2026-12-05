import { Knex } from 'knex';

export const WarehouseCredentialTableName = 'warehouse_credentials';

export const warehouseTypes = [
    'bigquery',
    'redshift',
    'snowflake',
    'postgres',
    'databricks',
    'trino',
    'clickhouse',
    'athena',
    'duckdb',
    'fabric',
] as const;
export type WarehouseType = (typeof warehouseTypes)[number];
type DbWarehouseCredentials = {
    warehouse_credentials_id: number;
    project_id: number;
    created_at: Date;
    warehouse_credential_generation: number;
    warehouse_type: WarehouseType;
    encrypted_credentials: Buffer;
    preview_owns_credentials: boolean | null;
    credential_subject_user_uuid: string | null;
};
type DbWarehouseCredentialsIn = Omit<
    DbWarehouseCredentials,
    | 'warehouse_credentials_id'
    | 'created_at'
    | 'warehouse_credential_generation'
    | 'preview_owns_credentials'
    | 'credential_subject_user_uuid'
> &
    Partial<
        Pick<
            DbWarehouseCredentials,
            'credential_subject_user_uuid' | 'warehouse_credential_generation'
        >
    >;
type DbWarehouseCredentialsUpdate = Partial<
    Pick<
        DbWarehouseCredentials,
        | 'warehouse_type'
        | 'encrypted_credentials'
        | 'preview_owns_credentials'
        | 'credential_subject_user_uuid'
    >
> & { warehouse_credential_generation?: number | Knex.Raw };

export type WarehouseCredentialTable = Knex.CompositeTableType<
    DbWarehouseCredentials,
    DbWarehouseCredentialsIn,
    DbWarehouseCredentialsUpdate
>;
