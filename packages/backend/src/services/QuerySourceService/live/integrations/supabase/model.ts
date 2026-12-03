import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    isSupabaseTableName,
    ParameterError,
    SUPABASE_REST_PATH,
} from '@lightdash/common';
import { z } from 'zod';
import {
    buildLiveExploreDefinition,
    column as catalogColumn,
    defineLiveCatalogModel,
    toLiveModelName,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveDimensionDefinition,
    type LiveExploreDefinition,
    type LiveModel,
    type LiveModelDimension,
    type LiveRuntime,
} from '../../sdk';

/** "is" and "is not" take several values: PostgREST's in.(…) and not.in.(…). */
export const SUPABASE_VALUE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

export const SUPABASE_SET_FILTERS = [
    FilterOperator.NULL,
    FilterOperator.NOT_NULL,
];

export const SUPABASE_RANGE_FILTERS = [
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

export const SUPABASE_TEXT_FILTERS = [
    ...SUPABASE_VALUE_FILTERS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
    FilterOperator.STARTS_WITH,
    FilterOperator.ENDS_WITH,
    ...SUPABASE_SET_FILTERS,
];

export const SUPABASE_NUMBER_FILTERS = [
    ...SUPABASE_VALUE_FILTERS,
    ...SUPABASE_RANGE_FILTERS,
    ...SUPABASE_SET_FILTERS,
];

export const SUPABASE_BOOLEAN_FILTERS = [
    FilterOperator.EQUALS,
    ...SUPABASE_SET_FILTERS,
];

/** Relative dates, in whole UTC days: "in the last" and "in the current". */
const SUPABASE_RELATIVE_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
];

export const SUPABASE_DATE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    ...SUPABASE_RANGE_FILTERS,
    FilterOperator.IN_BETWEEN,
    ...SUPABASE_RELATIVE_DATE_FILTERS,
    ...SUPABASE_SET_FILTERS,
];

/** A timestamp "is" a day only as a range, so timestamps take ranges. */
export const SUPABASE_TIMESTAMP_FILTERS = [
    ...SUPABASE_RANGE_FILTERS,
    FilterOperator.IN_BETWEEN,
    ...SUPABASE_RELATIVE_DATE_FILTERS,
    ...SUPABASE_SET_FILTERS,
];

/** JSON, arrays, geometry and XML read as text; they can only be checked for being empty. */
export const SUPABASE_STRUCTURED_FILTERS = SUPABASE_SET_FILTERS;

/** What the agent should know about any table explore. */
const TABLE_AI_HINT =
    'Read live from the Supabase Data API (PostgREST), one row per record of the table. There are no metrics: count, sum or average by aggregating rows. Filters, sorts and the row limit run in Supabase; one query reads at most 4,999 rows, so filter large tables.';

/** Most columns one table brings in; wider tables keep their first ones. */
export const SUPABASE_MAX_COLUMNS = 200;

const columnSchema = z.object({
    type: z.string().optional(),
    format: z.string().optional(),
    description: z.string().optional(),
});

/** One table's entry under `definitions` in PostgREST's OpenAPI description. */
const tableSchema = z.object({
    properties: z.record(z.string(), columnSchema),
});

export type SupabaseColumn = {
    name: string;
    type: string | null;
    format: string | null;
    description: string | null;
};

/** The table's columns, in the order the Data API lists them; empty when the shape is unknown. */
export const readSupabaseColumns = (table: unknown): SupabaseColumn[] => {
    const parsed = tableSchema.safeParse(table);
    if (!parsed.success) {
        return [];
    }
    return Object.entries(parsed.data.properties).map(([name, column]) => ({
        name,
        type: column.type ?? null,
        format: column.format ?? null,
        description: column.description ?? null,
    }));
};

/** Postgres number types, as the Data API names a column's format. */
const NUMBER_FORMATS = new Set([
    'smallint',
    'integer',
    'bigint',
    'numeric',
    'real',
    'double precision',
    'number',
]);

/** Postgres types with no equality or order: they read as text and can only be checked for being empty. */
const UNORDERED_FORMATS = new Set([
    'point',
    'line',
    'lseg',
    'box',
    'path',
    'polygon',
    'circle',
    'xml',
]);

const toFieldRules = ({
    type,
    format,
}: SupabaseColumn): Pick<LiveCatalogColumn, 'type' | 'filterOperators'> => {
    if (
        type === 'integer' ||
        type === 'number' ||
        NUMBER_FORMATS.has(format ?? '')
    ) {
        return {
            type: DimensionType.NUMBER,
            filterOperators: SUPABASE_NUMBER_FILTERS,
        };
    }
    if (type === 'boolean' || format === 'boolean') {
        return {
            type: DimensionType.BOOLEAN,
            filterOperators: SUPABASE_BOOLEAN_FILTERS,
        };
    }
    if (
        type === 'array' ||
        type === 'object' ||
        format?.startsWith('json') ||
        format?.endsWith('[]') ||
        UNORDERED_FORMATS.has(format ?? '')
    ) {
        return {
            type: DimensionType.STRING,
            filterOperators: SUPABASE_STRUCTURED_FILTERS,
        };
    }
    if (format === 'date') {
        return {
            type: DimensionType.DATE,
            filterOperators: SUPABASE_DATE_FILTERS,
        };
    }
    if (format?.startsWith('timestamp')) {
        return {
            type: DimensionType.TIMESTAMP,
            filterOperators: SUPABASE_TIMESTAMP_FILTERS,
        };
    }
    return {
        type: DimensionType.STRING,
        filterOperators: SUPABASE_TEXT_FILTERS,
    };
};

/** A column's field name: lowercase letters, digits and underscores. */
const toBaseFieldName = (column: string) =>
    column
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'column';

/** "created_at" reads as "Created at". */
const toLabel = (column: string) => {
    const words = column.replace(/_+/g, ' ').trim();
    return words ? `${words[0].toUpperCase()}${words.slice(1)}` : column;
};

/** PostgREST appends key notes such as "<pk/>" to column comments. */
const toDescription = ({ name, description, format }: SupabaseColumn) => {
    const comment = (description ?? '')
        .replace(/<(pk|fk)[^>]*\/>/g, '')
        .replace(/^Note:\s*/m, '')
        .trim();
    return comment || `${name}${format ? ` (${format})` : ''}`;
};

/** A column and a dimension per column of a table, in the Data API's order. */
const toSupabaseColumns = (
    columns: SupabaseColumn[],
): { columns: LiveCatalogColumn[]; dimensions: LiveModelDimension[] } => {
    const kept = columns.slice(0, SUPABASE_MAX_COLUMNS);
    const keys = toUniqueLiveColumnKeys(kept.map(({ name }) => name));
    const taken = new Set<string>();
    const scanned = kept.map((column, index) => {
        const base = toBaseFieldName(column.name);
        let name = base;
        for (let suffix = 2; taken.has(name); suffix += 1) {
            name = `${base}_${suffix}`;
        }
        taken.add(name);
        const key = keys[index];
        return {
            column: catalogColumn({
                key,
                vendorKey: column.name,
                ...toFieldRules(column),
            }),
            dimension: {
                ...(name !== key ? { name } : {}),
                column: key,
                label: toLabel(column.name),
                description: toDescription(column),
            },
        };
    });
    return {
        columns: scanned.map(({ column }) => column),
        dimensions: scanned.map(({ dimension }) => dimension),
    };
};

/** A table or view's catalog table and default model over its columns. */
const toTableAndModel = (
    table: string,
    tableColumns: SupabaseColumn[],
): { table: LiveCatalogTable; model: LiveDefaultModel } => {
    const name = toLiveModelName(table);
    const { columns, dimensions } = toSupabaseColumns(tableColumns);
    return {
        table: {
            name,
            apiName: table,
            maxDimensions: null,
            maxMetrics: null,
            dateRange: null,
            incompatible: [],
            columns,
        },
        model: {
            name,
            table: name,
            label: toLabel(table),
            description: `Rows of the ${table} table or view in a Supabase project, read live through its Data API, one row per record.`,
            aiHint: TABLE_AI_HINT,
            dimensions,
            metrics: [],
        },
    };
};

/**
 * One table or view's catalog table and default model, named after it and
 * with its columns. Every table starts on.
 */
export const toSupabaseTable = (table: string, definition: unknown) =>
    toTableAndModel(table, readSupabaseColumns(definition));

/** One table or view as an explore: its default model over its table. */
export const toSupabaseTableExplore = (
    table: string,
    definition: unknown,
): LiveExploreDefinition => {
    const { table: catalogTable, model } = toSupabaseTable(table, definition);
    return buildLiveExploreDefinition(catalogTable, model);
};

/** One dimension per column of a table, as its explore has them. */
export const toSupabaseDimensions = (
    columns: SupabaseColumn[],
): LiveDimensionDefinition[] => {
    const { table, model } = toTableAndModel('table', columns);
    return buildLiveExploreDefinition(table, model).dimensions;
};

const openApiSchema = z.object({
    definitions: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Every table and view the key can see, with its columns, from the Data
 * API's OpenAPI description. Only secret keys may read it.
 */
export const scanSupabaseTables = async ({
    runtime,
}: {
    runtime: LiveRuntime;
}): Promise<unknown> => {
    const description = await runtime.fetch(
        { method: 'GET', path: SUPABASE_REST_PATH, body: undefined },
        openApiSchema,
    );
    const tables = Object.fromEntries(
        Object.entries(description.definitions ?? {}).filter(([table]) =>
            isSupabaseTableName(table),
        ),
    );
    if (Object.keys(tables).length === 0) {
        throw new ParameterError(
            "Supabase lists no tables or views. Lightdash reads the Data API's default schema (normally public); check that it holds tables and is exposed in the project's Data API settings.",
        );
    }
    return { tables };
};

export const supabaseModel: LiveModel<ApiConnectorType.SUPABASE> =
    defineLiveCatalogModel({
        // Every table is its own table and explore, named after it
        catalog: { kind: 'records', tables: [] },
        models: [],
        scan: scanSupabaseTables,
        metadata: z.object({
            tables: z
                .record(z.string(), tableSchema.optional().catch(undefined))
                .optional(),
        }),
        extend: ({ tables }) => {
            const scanned = Object.entries(tables ?? {}).flatMap(
                ([table, definition]) =>
                    definition ? [toSupabaseTable(table, definition)] : [],
            );
            return {
                catalog: { tables: scanned.map(({ table }) => table) },
                explores: scanned.map(({ table, model }) =>
                    buildLiveExploreDefinition(table, model),
                ),
            };
        },
    });
