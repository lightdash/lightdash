import { useMemo } from 'react';
import { useExplores } from '../../hooks/useExplores';
import { useTables } from '../sqlRunner/hooks/useTables';
import { type SchemaTables } from '../sqlRunner/utils/tableRows';

// The parts of a relation identifier, lowercased; a quoted part keeps its dots. A subquery gives none
const partsOf = (sqlTable: string | undefined): string[] =>
    !sqlTable || /[\s()]/.test(sqlTable)
        ? []
        : (sqlTable.match(/"[^"]*"|`[^`]*`|\[[^\]]*\]|[^.]+/g) ?? []).map(
              (part) => part.replace(/^["`[]|["`\]]$/g, '').toLowerCase(),
          );

export type TablePlace = { database: string; schema: string; table: string };

/** A table's place as one string for the address; each part is encoded, so a dot or a slash in a name stays in its part. */
export const tableReference = ({ database, schema, table }: TablePlace) =>
    [database, schema, table].map(encodeURIComponent).join('/');

export const parseTableReference = (reference: string): TablePlace | null => {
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
            [...(hasSeveralDatabases ? [database] : []), schema, table]
                .join('\u0000')
                .toLowerCase();
        const readers = new Map<string, string[]>();
        const keys = new Map<string, string>();
        (explores ?? []).forEach((explore) => {
            const parts = partsOf(explore.sqlTable);
            // The database is compared only when the identifier names one and there are several to tell apart
            const named = parts.slice(hasSeveralDatabases ? -3 : -2);
            if (named.length < (hasSeveralDatabases ? 3 : 2)) return;
            const key = named.join('\u0000');
            keys.set(explore.name, key);
            readers.set(key, [...(readers.get(key) ?? []), explore.name]);
        });
        const modelsOf = (database: string, schema: string, table: string) =>
            readers.get(keyOf(database, schema, table)) ?? [];
        const isModelled = (
            database: string,
            schema: string | number,
            name: string,
        ) => modelsOf(database, String(schema), name).length > 0;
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
        return {
            isModelled,
            modelsOf,
            /** The catalog table a model reads as its base table, when it names one the connection sees. */
            tableOf: (exploreName: string): TablePlace | null =>
                places.find(
                    ({ database, schema, table }) =>
                        keyOf(database, schema, table) ===
                        keys.get(exploreName),
                ) ?? null,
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
