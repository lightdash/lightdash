import { Knex } from 'knex';
import {
    type StorageCopyLock,
    type StorageCopyStore,
} from '../../services/QuerySourceService/live/storage/copy';
import { LiveSourceStorageCopiesTableName } from '../database/entities/liveSourceStorageCopies';

/**
 * Where storage sources' copies are recorded, and the lock that makes one
 * caller write a file version's copies while the others wait.
 */
export class LiveSourceStorageCopyModel implements StorageCopyStore {
    private readonly database: Knex;

    constructor({ database }: { database: Knex }) {
        this.database = database;
    }

    findActive: StorageCopyStore['findActive'] = async ({
        sourceUuid,
        objectId,
        sheetId,
        version,
    }) => {
        const row = await this.database(LiveSourceStorageCopiesTableName)
            .where({
                external_connection_uuid: sourceUuid,
                object_id: objectId,
                sheet_id: sheetId,
                version,
                status: 'active',
            })
            .first();
        return row
            ? {
                  key: row.key,
                  sourceUuid: row.external_connection_uuid,
                  objectId: row.object_id,
                  sheetId: row.sheet_id,
                  version: row.version,
                  rows: Number(row.rows),
                  bytes: Number(row.bytes),
              }
            : null;
    };

    startWriting: StorageCopyStore['startWriting'] = async (copies) => {
        if (copies.length === 0) return;
        await this.database(LiveSourceStorageCopiesTableName)
            .insert(
                copies.map((copy) => ({
                    key: copy.key,
                    organization_uuid: copy.organizationUuid,
                    project_uuid: copy.projectUuid,
                    external_connection_uuid: copy.sourceUuid,
                    object_id: copy.objectId,
                    sheet_id: copy.sheetId,
                    version: copy.version,
                    status: 'writing' as const,
                    rows: 0,
                    bytes: 0,
                })),
            )
            // A copy forgotten or left writing by a failed attempt is written again
            .onConflict('key')
            .merge({ status: 'writing', updated_at: new Date() });
    };

    activate: StorageCopyStore['activate'] = async (copies, superseded) => {
        await this.database.transaction(async (trx) => {
            await Promise.all(
                copies.map(({ key, rows, bytes }) =>
                    trx(LiveSourceStorageCopiesTableName)
                        .where({ key })
                        .update({
                            status: 'active',
                            rows,
                            bytes,
                            updated_at: new Date(),
                        }),
                ),
            );
            await trx(LiveSourceStorageCopiesTableName)
                .where({
                    external_connection_uuid: superseded.sourceUuid,
                    object_id: superseded.objectId,
                })
                .whereNot({ version: superseded.version })
                // Only versions first written before this one: an instance
                // still trusting an older version must not retire a newer one
                .where(
                    'created_at',
                    '<',
                    trx(LiveSourceStorageCopiesTableName)
                        .where({
                            external_connection_uuid: superseded.sourceUuid,
                            object_id: superseded.objectId,
                            version: superseded.version,
                        })
                        .min('created_at'),
                )
                .whereIn('status', ['active', 'writing'])
                .update({ status: 'pending_delete', updated_at: new Date() });
        });
    };

    forget: StorageCopyStore['forget'] = async (key) => {
        await this.database(LiveSourceStorageCopiesTableName)
            .where({ key })
            .update({ status: 'deleted', updated_at: new Date() });
    };

    getOrganizationBytes: StorageCopyStore['getOrganizationBytes'] = async (
        organizationUuid,
    ) => {
        const row = await this.database(LiveSourceStorageCopiesTableName)
            .where({ organization_uuid: organizationUuid, status: 'active' })
            .sum({ total: 'bytes' })
            .first();
        return Number(row?.total ?? 0);
    };

    listPendingDelete: StorageCopyStore['listPendingDelete'] = async (
        limit,
    ) => {
        const rows = await this.database(LiveSourceStorageCopiesTableName)
            .where({ status: 'pending_delete' })
            .orderBy('updated_at', 'asc')
            .limit(limit)
            .select('key');
        return rows.map(({ key }) => key);
    };

    markDeleted: StorageCopyStore['markDeleted'] = async (keys) => {
        if (keys.length === 0) return;
        await this.database(LiveSourceStorageCopiesTableName)
            .whereIn('key', keys)
            .update({ status: 'deleted', updated_at: new Date() });
    };

    deleteSource: StorageCopyStore['deleteSource'] = async (sourceUuid) => {
        await this.database(LiveSourceStorageCopiesTableName)
            .where({ external_connection_uuid: sourceUuid })
            .whereNot({ status: 'deleted' })
            .update({ status: 'pending_delete', updated_at: new Date() });
    };

    /**
     * Holds a Postgres advisory lock on `key` while `use` runs, so callers on
     * every instance take turns.
     */
    lock: StorageCopyLock = async (key, use) =>
        this.database.transaction(async (trx) => {
            await trx.raw(
                'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
                [key],
            );
            return use();
        });
}
