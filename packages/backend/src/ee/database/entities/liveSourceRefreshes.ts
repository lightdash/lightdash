import { type LiveSourceCatalogChange } from '@lightdash/common';
import { Knex } from 'knex';

export const LiveSourceRefreshesTableName = 'live_source_refreshes';

/** One Refresh of a live source that found its catalog changed upstream; its uuid is the change set of the model files it rewrote. */
export type DbLiveSourceRefresh = {
    live_source_refresh_uuid: string;
    external_connection_uuid: string;
    /** The catalog tables and columns new, gone or different. */
    changes: LiveSourceCatalogChange[];
    created_by_user_uuid: string | null;
    created_at: Date;
};

export type LiveSourceRefreshesTable = Knex.CompositeTableType<
    DbLiveSourceRefresh,
    Omit<
        DbLiveSourceRefresh,
        'live_source_refresh_uuid' | 'created_at' | 'changes'
    > & { changes: string }
>;
