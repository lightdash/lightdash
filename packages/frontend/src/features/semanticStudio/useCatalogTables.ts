import { relationIdentifierOf } from '@lightdash/common';
import { groupBy } from 'es-toolkit/compat';
import { useMemo } from 'react';
import { useExplores } from '../../hooks/useExplores';
import { useTables } from '../sqlRunner/hooks/useTables';
import { type SchemaTables, type TableRef } from '../sqlRunner/utils/tableRows';

// The parts of a relation identifier; a quoted name keeps its dots, and one quoted whole (`project.dataset.table`) is read inside. A subquery gives none
const partsOf = (sqlTable: string | undefined): string[] => {
    const relation = relationIdentifierOf(sqlTable);
    if (relation === undefined) return [];
    const parts = (
        relation.match(/"[^"]*"|`[^`]*`|\[[^\]]*\]|[^.]+/g) ?? []
    ).map((part) => part.replace(/^["`[]|["`\]]$/g, ''));
    return parts.length === 1 ? parts[0].split('.') : parts;
};

/** A table's place as one string for the address; each part is encoded, so a dot or a slash in a name stays in its part. */
export const tableReference = ({ database, schema, table }: TableRef) =>
    [database, schema, table].map(encodeURIComponent).join('/');

const parseTableReference = (reference: string): TableRef | null => {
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
        const all: SchemaTables[] = Object.entries(catalog ?? {}).flatMap(
            ([database, schemas]) =>
                Object.entries(schemas).map(([schema, schemaTables]) => ({
                    database,
                    schema,
                    tables: schemaTables,
                })),
        );
        const places: TableRef[] = all.flatMap(({ database, schema, tables }) =>
            Object.keys(tables).map((table) => ({
                database,
                schema: String(schema),
                table,
            })),
        );
        const keyOf = (...parts: string[]) => parts.join('\u0000');
        const placeKey = ({ database, schema, table }: TableRef) =>
            keyOf(database, schema, table);
        // Tables by where they are, as written and with case let go, with and without their database
        const byPlace = groupBy(places, placeKey);
        const byPlaceLoose = groupBy(places, (place) =>
            placeKey(place).toLowerCase(),
        );
        const byName = groupBy(places, ({ schema, table }) =>
            keyOf(schema, table),
        );
        const byNameLoose = groupBy(places, ({ schema, table }) =>
            keyOf(schema, table).toLowerCase(),
        );
        const databases = new Set(Object.keys(catalog ?? {}));
        const readers = new Map<string, string[]>();
        const tables = new Map<string, TableRef>();
        (explores ?? []).forEach((explore) => {
            const parts = partsOf(explore.sqlTable);
            const table = parts.at(-1);
            // The identifier says where the table is; the model's own schema and database fill in what it leaves out
            const schema = parts.at(-2) ?? explore.schemaName;
            if (table === undefined || schema === undefined) return;
            const database =
                parts.at(-3) ??
                (explore.databaseName && databases.has(explore.databaseName)
                    ? explore.databaseName
                    : undefined);
            const full =
                database === undefined ? null : keyOf(database, schema, table);
            const name = keyOf(schema, table);
            // As written first; case is let go only when nothing is written that way
            const fits =
                full === null
                    ? (byName[name] ?? byNameLoose[name.toLowerCase()])
                    : (byPlace[full] ?? byPlaceLoose[full.toLowerCase()]);
            // Two tables that fit equally are not told apart, so neither is claimed
            if (fits?.length !== 1) return;
            const [place] = fits;
            tables.set(explore.name, place);
            readers.set(placeKey(place), [
                ...(readers.get(placeKey(place)) ?? []),
                explore.name,
            ]);
        });
        const modelsOf = (database: string, schema: string, table: string) =>
            readers.get(keyOf(database, schema, table)) ?? [];
        const isModelled = (
            database: string,
            schema: string | number,
            name: string,
        ) => modelsOf(database, String(schema), name).length > 0;
        return {
            isModelled,
            modelsOf,
            /** The catalog table a model reads as its base table, when it names one the connection sees. */
            tableOf: (exploreName: string): TableRef | null =>
                tables.get(exploreName) ?? null,
            /** A table from the address: the current form, or an older `schema.table` one when only one table fits. */
            resolve: (reference: string): TableRef | null => {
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
