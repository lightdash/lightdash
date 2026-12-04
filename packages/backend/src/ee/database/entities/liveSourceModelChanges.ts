import { type LiveSourceModelChangeSource } from '@lightdash/common';
import { Knex } from 'knex';

export const LiveSourceModelChangesTableName = 'live_source_model_changes';

/** One change to one model file of a live source; a change set groups the files one Refresh, edit or upload wrote. */
export type DbLiveSourceModelChange = {
    live_source_model_change_uuid: string;
    external_connection_uuid: string;
    change_set_uuid: string;
    model: string;
    source: LiveSourceModelChangeSource;
    /** Null when the change added the model. */
    content_before: string | null;
    /** Null when the change deleted the model. */
    content_after: string | null;
    created_by_user_uuid: string | null;
    created_at: Date;
};

export type LiveSourceModelChangesTable = Knex.CompositeTableType<
    DbLiveSourceModelChange,
    Omit<
        DbLiveSourceModelChange,
        'live_source_model_change_uuid' | 'created_at'
    >
>;
