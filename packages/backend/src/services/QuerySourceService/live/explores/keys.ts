import { z } from 'zod';
import {
    toLiveColumnKey,
    type LiveCatalogColumn,
    type LiveCatalogTable,
} from '../catalog/catalog';
import { isLiveModelName } from '../integration';
import { type LiveExtraFields } from '../types';
import {
    type LiveDimensionDefinition,
    type LiveExploreDefinition,
    type LiveMetricDefinition,
} from './definition';

/**
 * The names a source's Refreshes fixed for what its scans added, by the
 * vendor's stable id, so a vendor rename keeps every chart: a scanned
 * table's name and model name, and a scanned column's key and the names of
 * the fields reading it. A name is fixed the first time a Refresh sees its
 * id; a later Refresh changes only what the vendor reports about it.
 */
export type LiveSourceKeys = {
    /** By the table's vendor id: its `apiName`, else its name. */
    tables: Record<string, { table: string; model: string }>;
    /** By table name, then by the column's vendor id (`vendorId`, else `vendorKey`). */
    columns: Record<
        string,
        Record<string, { key: string; fields: Record<string, string> }>
    >;
};

export const liveSourceKeysSchema: z.ZodType<LiveSourceKeys> = z.object({
    tables: z.record(
        z.string(),
        z.object({ table: z.string().min(1), model: z.string().min(1) }),
    ),
    columns: z.record(
        z.string(),
        z.record(
            z.string(),
            z.object({
                key: z.string().min(1),
                fields: z.record(z.string(), z.string().min(1)),
            }),
        ),
    ),
});

/** What a scan adds, in the shape the core keeps it. */
export type LiveScannedExtension = {
    /** More fields for declared explores, by explore name. */
    fields: Record<string, LiveExtraFields>;
    explores: LiveExploreDefinition[];
    catalog: {
        tables: LiveCatalogTable[];
        /** More columns for declared tables, by table name. */
        columns: Record<string, LiveCatalogColumn[]>;
    };
};

type LiveField = LiveDimensionDefinition | LiveMetricDefinition;

const getTableId = (table: Pick<LiveCatalogTable, 'name' | 'apiName'>) =>
    table.apiName ?? table.name;

const getColumnId = (col: LiveCatalogColumn) => col.vendorId ?? col.vendorKey;

/** Which field of a column it is, as two fields reading one column differ. */
const getFieldRole = (field: LiveField, kind: 'dimension' | 'metric') =>
    kind === 'dimension' ? kind : `metric:${field.type}`;

/**
 * Hands out names: a fixed one when it is free, then each other its
 * proposed one, or that with the first free numeric suffix.
 */
const createNamer = (
    taken: Iterable<string>,
    fits: (name: string) => boolean = () => true,
) => {
    const used = new Set(taken);
    const claim = (name: string) => {
        used.add(name);
        return name;
    };
    return {
        fixed: (name: string | undefined) =>
            name !== undefined && !used.has(name) && fits(name)
                ? claim(name)
                : undefined,
        next: (proposed: string) => {
            if (!used.has(proposed) && fits(proposed)) {
                return claim(proposed);
            }
            for (let suffix = 2; suffix < 10_000; suffix += 1) {
                const tail = `_${suffix}`;
                const long = `${proposed}${tail}`;
                const name = fits(long)
                    ? long
                    : `${proposed.slice(0, -tail.length)}${tail}`;
                if (!used.has(name) && fits(name)) {
                    return claim(name);
                }
            }
            throw new Error(`No free name for "${proposed}"`);
        },
    };
};

/**
 * Names for items in two passes, so an item with a fixed name keeps it even
 * when one listed before it proposes the same.
 */
const assignNames = <T>(
    items: readonly T[],
    namer: ReturnType<typeof createNamer>,
    getFixed: (item: T) => string | undefined,
    getProposed: (item: T) => { name: string; base: string },
): string[] => {
    const fixed = items.map((item) => namer.fixed(getFixed(item)));
    return items.map((item, index) => {
        if (fixed[index] !== undefined) {
            return fixed[index];
        }
        const { name, base } = getProposed(item);
        return namer.fixed(name) ?? namer.next(base);
    });
};

const asIs = (name: string) => ({ name, base: name });

const rename = (names: ReadonlyMap<string, string>, name: string) =>
    names.get(name) ?? name;

/**
 * A table's columns and the fields reading them under fixed names. Columns
 * keyed like `taken` ones, and fields named like `takenFields`, belong to
 * the integration's code and never move.
 */
const freezeColumns = ({
    columns,
    fields,
    taken,
    takenFields,
    stored,
}: {
    columns: LiveCatalogColumn[];
    fields: { field: LiveField; kind: 'dimension' | 'metric' }[];
    taken: Iterable<string>;
    takenFields: Iterable<string>;
    stored: LiveSourceKeys['columns'][string] | undefined;
}) => {
    const keys = assignNames(
        columns,
        createNamer(taken),
        (col) => stored?.[getColumnId(col)]?.key,
        // A new key collides only with a fixed one: suffix the vendor key
        (col) => ({
            name: col.key,
            base: toLiveColumnKey(col.vendorKey) || 'column',
        }),
    );
    const keyByOld = new Map(columns.map((col, i) => [col.key, keys[i]]));
    const idByOld = new Map(columns.map((col) => [col.key, getColumnId(col)]));
    const fieldNames = assignNames(
        fields,
        createNamer(takenFields),
        ({ field, kind }) => {
            const id =
                field.column === undefined
                    ? undefined
                    : idByOld.get(field.column);
            return id === undefined
                ? undefined
                : stored?.[id]?.fields[getFieldRole(field, kind)];
        },
        ({ field }) => asIs(field.name),
    );
    return {
        columns: columns.map((col, i) => ({ ...col, key: keys[i] })),
        keyByOld,
        nameByOld: new Map(
            fields.map(({ field }, i) => [field.name, fieldNames[i]]),
        ),
        keys: Object.fromEntries(
            columns.map((col, i) => {
                const reading = fields
                    .map(({ field, kind }, j) => ({ field, kind, j }))
                    .filter(({ field }) => field.column === col.key);
                return [
                    getColumnId(col),
                    {
                        key: keys[i],
                        fields: Object.fromEntries(
                            reading.map(({ field, kind, j }) => [
                                getFieldRole(field, kind),
                                fieldNames[j],
                            ]),
                        ),
                    },
                ];
            }),
        ),
    };
};

const renameField = <F extends LiveField>(
    field: F,
    names: ReadonlyMap<string, string>,
    keys: ReadonlyMap<string, string>,
): F => {
    const next: LiveField = {
        ...field,
        name: rename(names, field.name),
        ...(field.column === undefined
            ? {}
            : { column: rename(keys, field.column) }),
    };
    if ('timeInterval' in next && next.timeInterval) {
        next.timeInterval = {
            ...next.timeInterval,
            base: rename(names, next.timeInterval.base),
        };
    }
    if ('aggregation' in next && next.aggregation?.aggregation === 'ratio') {
        next.aggregation = {
            ...next.aggregation,
            numerator: rename(names, next.aggregation.numerator),
            denominator: rename(names, next.aggregation.denominator),
        };
    }
    return next as F;
};

const renameTable = (
    table: LiveCatalogTable,
    name: string,
    columns: LiveCatalogColumn[],
    keys: ReadonlyMap<string, string>,
): LiveCatalogTable => ({
    ...table,
    name,
    columns: columns.map((col) => ({
        ...col,
        ...(col.grain
            ? {
                  grain: {
                      ...col.grain,
                      column: rename(keys, col.grain.column),
                  },
              }
            : {}),
        ...(col.regroup?.aggregation === 'ratio'
            ? {
                  regroup: {
                      ...col.regroup,
                      numerator: rename(keys, col.regroup.numerator),
                      denominator: rename(keys, col.regroup.denominator),
                  },
              }
            : {}),
    })),
    dateRange: table.dateRange && {
        ...table.dateRange,
        column: rename(keys, table.dateRange.column),
    },
    incompatible: table.incompatible.map((rule) => ({
        ...rule,
        columns: rule.columns.map((key) => rename(keys, key)),
        with: rule.with.map((key) => rename(keys, key)),
    })),
});

const renameExplore = (
    explore: LiveExploreDefinition,
    model: string,
    table: string | undefined,
    names: ReadonlyMap<string, string>,
    keys: ReadonlyMap<string, string>,
): LiveExploreDefinition => ({
    ...explore,
    name: model,
    ...(table === undefined ? {} : { table }),
    dateRange: explore.dateRange && {
        ...explore.dateRange,
        dimension: rename(names, explore.dateRange.dimension),
    },
    incompatible: explore.incompatible.map((rule) => ({
        ...rule,
        fields: rule.fields.map((name) => rename(names, name)),
        with: rule.with.map((name) => rename(names, name)),
    })),
    dimensions: explore.dimensions.map((field) =>
        renameField(field, names, keys),
    ),
    metrics: explore.metrics.map((field) => renameField(field, names, keys)),
});

const withKind = (fields: LiveExtraFields) => [
    ...fields.dimensions.map((field) => ({
        field,
        kind: 'dimension' as const,
    })),
    ...fields.metrics.map((field) => ({ field, kind: 'metric' as const })),
];

/**
 * What a scan adds, under the names `stored` fixed: a table, column or field
 * a Refresh named before keeps that name whatever the vendor calls it now,
 * and a new one takes the name its integration gives it, or that with a
 * numeric suffix when a fixed one has it. Returns the names it used, for
 * the Refresh to store.
 */
export const freezeLiveExtension = (
    declared: {
        tables: readonly LiveCatalogTable[];
        explores: readonly LiveExploreDefinition[];
    },
    extension: LiveScannedExtension,
    stored: LiveSourceKeys | null,
): { extension: LiveScannedExtension; keys: LiveSourceKeys } => {
    const keys: LiveSourceKeys = { tables: {}, columns: {} };

    const columns = Object.fromEntries(
        declared.tables.flatMap((table) => {
            const added = extension.catalog.columns[table.name];
            if (!added) {
                return [];
            }
            const explores = declared.explores.filter(
                (explore) => (explore.table ?? explore.name) === table.name,
            );
            const declaredFields = new Set(
                explores.flatMap((explore) =>
                    [...explore.dimensions, ...explore.metrics].map(
                        ({ name }) => name,
                    ),
                ),
            );
            const frozen = freezeColumns({
                columns: added,
                // A field named like a declared one is the code's, and the core leaves it out
                fields: explores
                    .flatMap(({ name }) =>
                        withKind(
                            extension.fields[name] ?? {
                                dimensions: [],
                                metrics: [],
                            },
                        ),
                    )
                    .filter(({ field }) => !declaredFields.has(field.name)),
                taken: table.columns.map(({ key }) => key),
                takenFields: declaredFields,
                stored: stored?.columns[table.name],
            });
            keys.columns[table.name] = frozen.keys;
            return [[table.name, frozen]];
        }),
    );
    const fields = Object.fromEntries(
        Object.entries(extension.fields).map(([name, added]) => {
            const explore = declared.explores.find(
                (candidate) => candidate.name === name,
            );
            const frozen = columns[explore?.table ?? name];
            return [
                name,
                frozen
                    ? {
                          dimensions: added.dimensions.map((field) =>
                              renameField(
                                  field,
                                  frozen.nameByOld,
                                  frozen.keyByOld,
                              ),
                          ),
                          metrics: added.metrics.map((field) =>
                              renameField(
                                  field,
                                  frozen.nameByOld,
                                  frozen.keyByOld,
                              ),
                          ),
                      }
                    : added,
            ];
        }),
    );

    const scanned = extension.explores.map((explore) => {
        const table = extension.catalog.tables.find(
            ({ name }) => name === explore.table,
        );
        return {
            explore,
            table,
            id: table ? getTableId(table) : (explore.apiName ?? explore.name),
        };
    });
    const tableNames = assignNames(
        scanned,
        createNamer(declared.tables.map(({ name }) => name)),
        ({ id }) => stored?.tables[id]?.table,
        ({ table, explore }) => asIs(table?.name ?? explore.name),
    );
    const modelNames = assignNames(
        scanned,
        createNamer(
            declared.explores.map(({ name }) => name),
            isLiveModelName,
        ),
        ({ id }) => stored?.tables[id]?.model,
        ({ explore }) => asIs(explore.name),
    );
    const frozenScanned = scanned.map(({ explore, table, id }, i) => {
        keys.tables[id] = { table: tableNames[i], model: modelNames[i] };
        if (!table) {
            return {
                explore: renameExplore(
                    explore,
                    modelNames[i],
                    undefined,
                    new Map(),
                    new Map(),
                ),
                table: undefined,
            };
        }
        const frozen = freezeColumns({
            columns: table.columns,
            fields: withKind(explore),
            taken: [],
            takenFields: [],
            stored: stored?.columns[tableNames[i]],
        });
        keys.columns[tableNames[i]] = frozen.keys;
        return {
            explore: renameExplore(
                explore,
                modelNames[i],
                tableNames[i],
                frozen.nameByOld,
                frozen.keyByOld,
            ),
            table: renameTable(
                table,
                tableNames[i],
                frozen.columns,
                frozen.keyByOld,
            ),
        };
    });

    return {
        extension: {
            fields,
            explores: frozenScanned.map(({ explore }) => explore),
            catalog: {
                tables: frozenScanned.flatMap(({ table }) => table ?? []),
                columns: Object.fromEntries(
                    Object.entries(columns).map(([name, frozen]) => [
                        name,
                        frozen.columns,
                    ]),
                ),
            },
        },
        keys,
    };
};

/**
 * The names to store at a Refresh: what `stored` fixed, with the names this
 * scan used for what it saw, so a table or column the vendor drops and adds
 * back keeps its name too.
 */
export const mergeLiveSourceKeys = (
    stored: LiveSourceKeys | null,
    next: LiveSourceKeys,
): LiveSourceKeys => ({
    tables: { ...stored?.tables, ...next.tables },
    columns: Object.fromEntries(
        [
            ...new Set([
                ...Object.keys(stored?.columns ?? {}),
                ...Object.keys(next.columns),
            ]),
        ].map((table) => [
            table,
            { ...stored?.columns[table], ...next.columns[table] },
        ]),
    ),
});
