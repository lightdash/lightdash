import { type LiveCatalogTable } from '../catalog/catalog';
import { type LiveStorage, type LiveStorageRuntime } from '../types';
import { readStorageTableApiName } from './catalog';
import {
    type StorageCopies,
    type StorageCopySource,
    type StorageCopyTable,
} from './copy';
import { isStorageFileColumn } from './model';
import { queryStorageParquet, type StorageCopyColumn } from './parquet';
import { type StorageClient } from './system';

const toCopyColumns = (table: LiveCatalogTable): StorageCopyColumn[] =>
    table.columns
        .filter(isStorageFileColumn)
        .map(({ key, vendorKey, type }) => ({
            key,
            header: vendorKey,
            type,
        }));

/**
 * The tables a query reads, by their keys in its SQL. Keys are long and
 * random enough (`file_` and 16 hex digits) that one appearing anywhere
 * in the SQL means the query reads that table.
 */
const findReadTables = (sql: string, tables: readonly LiveCatalogTable[]) =>
    tables.filter(({ name }) => sql.includes(name));

/**
 * A storage source's runtime: SQL over its tables, each read from a copy
 * of its file at the file's current version, or from the file itself when
 * it is Parquet already.
 */
export const createStorageRuntime = ({
    storage,
    client,
    copies,
    source,
    loadTables,
}: {
    storage: LiveStorage;
    client: StorageClient;
    copies: StorageCopies;
    source: StorageCopySource;
    /** The source's catalog tables, as its last Refresh stored them. */
    loadTables: () => Promise<LiveCatalogTable[]>;
}): LiveStorageRuntime => ({
    query: async ({ sql, limit }) => {
        const tables = findReadTables(sql, await loadTables()).flatMap(
            (table) => {
                const ref = table.apiName
                    ? readStorageTableApiName(table.apiName)
                    : null;
                return ref
                    ? [
                          {
                              table,
                              copy: {
                                  objectId: ref.objectId,
                                  sheetId: ref.sheetId,
                                  columns: toCopyColumns(table),
                              } satisfies StorageCopyTable,
                          },
                      ]
                    : [];
            },
        );
        const read = await copies.read({
            source,
            client,
            formats: storage.formats,
            tables: tables.map(({ copy }) => copy),
        });
        return queryStorageParquet({
            sql,
            limit,
            tables: tables.map(({ table, copy }, index) => ({
                name: table.name,
                path: read[index].path,
                ...(read[index].inPlace && { columns: copy.columns }),
            })),
        });
    },
});
