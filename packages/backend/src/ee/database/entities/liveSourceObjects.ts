import { Knex } from 'knex';

export const LiveSourceObjectsTableName = 'live_source_objects';

/** A Parquet object of one table of a storage source's file, at one version of the file. */
export type DbLiveSourceObject = {
    /** Its key in the results bucket. */
    key: string;
    organization_uuid: string;
    project_uuid: string;
    external_connection_uuid: string;
    source_file_id: string;
    source_sheet_id: string;
    source_version: string;
    status: 'writing' | 'active' | 'pending_delete' | 'deleted';
    rows: number;
    bytes: number;
    created_at: Date;
    updated_at: Date;
};

export type LiveSourceObjectsTable = Knex.CompositeTableType<
    DbLiveSourceObject,
    Omit<DbLiveSourceObject, 'created_at' | 'updated_at'>,
    Partial<Pick<DbLiveSourceObject, 'status' | 'rows' | 'bytes'>> & {
        updated_at?: Date;
    }
>;
