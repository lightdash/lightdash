import { type Knex } from 'knex';
import { ProjectTableName } from './entities/projects';

const CATALOG_INDEX_LOCK_NAMESPACE = 7;

export const lockCatalogIndex = async (
    trx: Knex.Transaction,
    projectUuid: string,
    mode: 'shared' | 'exclusive',
): Promise<void> => {
    const lockFunction =
        mode === 'shared'
            ? 'pg_advisory_xact_lock_shared'
            : 'pg_advisory_xact_lock';
    await trx.raw(
        `SELECT ${lockFunction}(?, project_id) FROM ?? WHERE project_uuid = ?`,
        [CATALOG_INDEX_LOCK_NAMESPACE, ProjectTableName, projectUuid],
    );
};
