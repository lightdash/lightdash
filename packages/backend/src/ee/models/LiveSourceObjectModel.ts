import { Knex } from 'knex';
import {
    type StorageObjectLock,
    type StorageObjectStore,
} from '../../services/QuerySourceService/live/storage/object';
import { LiveSourceObjectsTableName } from '../database/entities/liveSourceObjects';

/**
 * Where storage sources' objects are recorded, and the lock that makes one
 * caller write a file version's objects while the others wait.
 */
export class LiveSourceObjectModel implements StorageObjectStore {
    private readonly database: Knex;

    constructor({ database }: { database: Knex }) {
        this.database = database;
    }

    findActive: StorageObjectStore['findActive'] = async ({
        sourceUuid,
        fileId,
        sheetId,
        version,
    }) => {
        const row = await this.database(LiveSourceObjectsTableName)
            .where({
                external_connection_uuid: sourceUuid,
                source_file_id: fileId,
                source_sheet_id: sheetId,
                source_version: version,
                status: 'active',
            })
            .first();
        return row
            ? {
                  key: row.key,
                  sourceUuid: row.external_connection_uuid,
                  fileId: row.source_file_id,
                  sheetId: row.source_sheet_id,
                  version: row.source_version,
                  rows: Number(row.rows),
                  bytes: Number(row.bytes),
              }
            : null;
    };

    startWriting: StorageObjectStore['startWriting'] = async (objects) => {
        if (objects.length === 0) return;
        await this.database(LiveSourceObjectsTableName)
            .insert(
                objects.map((object) => ({
                    key: object.key,
                    organization_uuid: object.organizationUuid,
                    project_uuid: object.projectUuid,
                    external_connection_uuid: object.sourceUuid,
                    source_file_id: object.fileId,
                    source_sheet_id: object.sheetId,
                    source_version: object.version,
                    status: 'writing' as const,
                    rows: 0,
                    bytes: 0,
                })),
            )
            // An object forgotten or left writing by a failed attempt is written again
            .onConflict('key')
            .merge({ status: 'writing', updated_at: new Date() });
    };

    activate: StorageObjectStore['activate'] = async (objects, superseded) => {
        await this.database.transaction(async (trx) => {
            await Promise.all(
                objects.map(({ key, rows, bytes }) =>
                    trx(LiveSourceObjectsTableName).where({ key }).update({
                        status: 'active',
                        rows,
                        bytes,
                        updated_at: new Date(),
                    }),
                ),
            );
            await trx(LiveSourceObjectsTableName)
                .where({
                    external_connection_uuid: superseded.sourceUuid,
                    source_file_id: superseded.fileId,
                })
                .whereNot({ source_version: superseded.version })
                // Only versions first written before this one: an instance
                // still trusting an older version must not retire a newer one
                .where(
                    'created_at',
                    '<',
                    trx(LiveSourceObjectsTableName)
                        .where({
                            external_connection_uuid: superseded.sourceUuid,
                            source_file_id: superseded.fileId,
                            source_version: superseded.version,
                        })
                        .min('created_at'),
                )
                .whereIn('status', ['active', 'writing'])
                .update({ status: 'pending_delete', updated_at: new Date() });
        });
    };

    forget: StorageObjectStore['forget'] = async (key) => {
        await this.database(LiveSourceObjectsTableName)
            .where({ key })
            .update({ status: 'deleted', updated_at: new Date() });
    };

    getOrganizationBytes: StorageObjectStore['getOrganizationBytes'] = async (
        organizationUuid,
    ) => {
        const row = await this.database(LiveSourceObjectsTableName)
            .where({ organization_uuid: organizationUuid, status: 'active' })
            .sum({ total: 'bytes' })
            .first();
        return Number(row?.total ?? 0);
    };

    listPendingDelete: StorageObjectStore['listPendingDelete'] = async (
        limit,
    ) => {
        const rows = await this.database(LiveSourceObjectsTableName)
            .where({ status: 'pending_delete' })
            .orderBy('updated_at', 'asc')
            .limit(limit)
            .select('key');
        return rows.map(({ key }) => key);
    };

    markDeleted: StorageObjectStore['markDeleted'] = async (keys) => {
        if (keys.length === 0) return;
        await this.database(LiveSourceObjectsTableName)
            .whereIn('key', keys)
            .update({ status: 'deleted', updated_at: new Date() });
    };

    deleteSource: StorageObjectStore['deleteSource'] = async (sourceUuid) => {
        await this.database(LiveSourceObjectsTableName)
            .where({ external_connection_uuid: sourceUuid })
            .whereNot({ status: 'deleted' })
            .update({ status: 'pending_delete', updated_at: new Date() });
    };

    /**
     * Holds a Postgres advisory lock on `key` while `use` runs, so callers on
     * every instance take turns.
     */
    lock: StorageObjectLock = async (key, use) =>
        this.database.transaction(async (trx) => {
            await trx.raw(
                'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
                [key],
            );
            return use();
        });
}
