import { uniq } from 'es-toolkit/compat';
import { useMemo } from 'react';
import { useExplores } from '../../hooks/useExplores';
import { useTables } from '../sqlRunner/hooks/useTables';
import { type SchemaTables } from '../sqlRunner/utils/tableRows';

// The parts of a relation identifier; a quoted name keeps its dots, and one quoted whole (`project.dataset.table`) is read inside. A subquery gives none
const partsOf = (sqlTable: string | undefined): string[] => {
    if (!sqlTable || /[\s()]/.test(sqlTable)) return [];
    const parts = (
        sqlTable.match(/"[^"]*"|`[^`]*`|\[[^\]]*\]|[^.]+/g) ?? []
    ).map((part) => part.replace(/^["`[]|["`\]]$/g, ''));
    return parts.length === 1 ? parts[0].split('.') : parts;
};

export type TablePlace = { database: string; schema: string; table: string };

/** A table's place as one string for the address; each part is encoded, so a dot or a slash in a name stays in its part. */
export const tableReference = ({ database, schema, table }: TablePlace) =>
    [database, schema, table].map(encodeURIComponent).join('/');

const parseTableReference = (reference: string): TablePlace | null => {
    const parts = reference.split('/');
    if (parts.length !== 3) return null;
    try {
        const [database, schema, table] = parts.map(decodeURIComponent);
        return { database, schema, table };
    } catch {
        return null;
    }
};

/** The warehouse's tables and the models that read each one as their base table. A model over a query or a join names no table, so it matches none. */
export const useCatalogTables = (projectUuid: string) => {
    const { data: catalog, isLoading } = useTables({ projectUuid });
    const { data: explores } = useExplores(projectUuid, true);
    const split = useMemo(() => {
        const hasSeveralDatabases = Object.keys(catalog ?? {}).length > 1;
        const keyOf = (database: string, schema: string, table: string) =>
            [...(hasSeveralDatabases ? [database] : []), schema, table].join(
                '\u0000',
            );
        const all: SchemaTables[] = Object.entries(catalog ?? {}).flatMap(
            ([database, schemas]) =>
                Object.entries(schemas).map(([schema, schemaTables]) => ({
                    database,
                    schema,
                    tables: schemaTables,
                })),
        );
        const places: TablePlace[] = all.flatMap(
            ({ database, schema, tables }) =>
                Object.keys(tables).map((table) => ({
                    database,
                    schema: String(schema),
                    table,
                })),
        );
        const inCatalog = new Set(
            places.map(({ database, schema, table }) =>
                keyOf(database, schema, table),
            ),
        );
        // A model's table is matched as written; only when no table is written that way is case let go
        const readers = new Map<string, string[]>();
        const keys = new Map<string, string>();
        (explores ?? []).forEach((explore) => {
            const parts = partsOf(explore.sqlTable);
            const table = parts.at(-1);
            // The identifier says where the table is; the model's own schema and database fill in what it leaves out
            const schema = parts.at(-2) ?? explore.schemaName;
            if (table === undefined || schema === undefined) return;
            const written = keyOf(
                parts.at(-3) ?? explore.databaseName ?? '',
                schema,
                table,
            );
            const key = inCatalog.has(written)
                ? written
                : written.toLowerCase();
            keys.set(explore.name, key);
            readers.set(key, [...(readers.get(key) ?? []), explore.name]);
        });
        const keysOf = (place: TablePlace) => {
            const written = keyOf(place.database, place.schema, place.table);
            return [written, written.toLowerCase()];
        };
        const modelsOf = (database: string, schema: string, table: string) =>
            uniq(
                keysOf({ database, schema, table }).flatMap(
                    (key) => readers.get(key) ?? [],
                ),
            );
        const isModelled = (
            database: string,
            schema: string | number,
            name: string,
        ) => modelsOf(database, String(schema), name).length > 0;
        return {
            isModelled,
            modelsOf,
            /** The catalog table a model reads as its base table, when it names one the connection sees. */
            tableOf: (exploreName: string): TablePlace | null => {
                const key = keys.get(exploreName);
                if (key === undefined) return null;
                return (
                    places.find((place) => keysOf(place)[0] === key) ??
                    places.find((place) => keysOf(place)[1] === key) ??
                    null
                );
            },
            /** A table from the address: the current form, or an older `schema.table` one when only one table fits. */
            resolve: (reference: string): TablePlace | null => {
                const place = parseTableReference(reference);
                if (place) return place;
                const fits = places.filter(
                    ({ schema, table }) => `${schema}.${table}` === reference,
                );
                return fits.length === 1 ? fits[0] : null;
            },
            schemas: all,
            unmodelled: all
                .map((entry) => ({
                    ...entry,
                    tables: Object.fromEntries(
                        Object.entries(entry.tables).filter(
                            ([name]) =>
                                !isModelled(entry.database, entry.schema, name),
                        ),
                    ),
                }))
                .filter((entry) => Object.keys(entry.tables).length > 0),
            // The schemas the models already read from open first: the next table to model is likeliest there
            modelledSchemas: new Set(
                all
                    .filter(({ database, schema, tables }) =>
                        Object.keys(tables).some((name) =>
                            isModelled(database, schema, name),
                        ),
                    )
                    .map(({ schema }) => schema),
            ),
            modelledNames: all.flatMap(({ database, schema, tables }) =>
                Object.keys(tables).filter((name) =>
                    isModelled(database, schema, name),
                ),
            ),
            hasSeveralDatabases,
        };
    }, [catalog, explores]);
    return { catalog, isLoading, ...split };
};
