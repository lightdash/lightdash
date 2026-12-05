import { type LiveCatalogTable } from '../catalog/catalog';
import { type LiveStorage, type LiveStorageRuntime } from '../types';
import { readStorageTableApiName } from './catalog';
import {
    type StorageObjects,
    type StorageObjectSource,
    type StorageObjectTable,
} from './object';
import { queryStorageParquet, type StorageObjectColumn } from './parquet';
import { type StorageClient } from './system';

const toObjectColumns = (table: LiveCatalogTable): StorageObjectColumn[] =>
    table.columns.map(({ key, vendorKey, type }) => ({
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
 * A storage source's runtime: SQL over its tables, each read from an object
 * of its file at the file's current version, or from the file itself when
 * it is Parquet already.
 */
export const createStorageRuntime = ({
    storage,
    client,
    objects,
    source,
    loadTables,
}: {
    storage: LiveStorage;
    client: StorageClient;
    objects: StorageObjects;
    source: StorageObjectSource;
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
                              object: {
                                  fileId: ref.fileId,
                                  sheetId: ref.sheetId,
                                  columns: toObjectColumns(table),
                              } satisfies StorageObjectTable,
                          },
                      ]
                    : [];
            },
        );
        const read = await objects.read({
            source,
            client,
            formats: storage.formats,
            tables: tables.map(({ object }) => object),
        });
        return queryStorageParquet({
            sql,
            limit,
            tables: tables.map(({ table, object }, index) => ({
                name: table.name,
                path: read[index].path,
                ...(read[index].inPlace && { columns: object.columns }),
            })),
        });
    },
});
