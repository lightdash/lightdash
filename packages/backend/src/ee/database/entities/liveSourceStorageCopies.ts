import { Knex } from 'knex';

export const LiveSourceStorageCopiesTableName = 'live_source_storage_copies';

/** A Parquet copy of one table of a storage source's file, at one version of the file. */
export type DbLiveSourceStorageCopy = {
    /** Its key in the results bucket. */
    key: string;
    organization_uuid: string;
    project_uuid: string;
    external_connection_uuid: string;
    object_id: string;
    sheet_id: string;
    version: string;
    status: 'writing' | 'active' | 'pending_delete' | 'deleted';
    rows: number;
    bytes: number;
    created_at: Date;
    updated_at: Date;
};

export type LiveSourceStorageCopiesTable = Knex.CompositeTableType<
    DbLiveSourceStorageCopy,
    Omit<DbLiveSourceStorageCopy, 'created_at' | 'updated_at'>,
    Partial<Pick<DbLiveSourceStorageCopy, 'status' | 'rows' | 'bytes'>> & {
        updated_at?: Date;
    }
>;
