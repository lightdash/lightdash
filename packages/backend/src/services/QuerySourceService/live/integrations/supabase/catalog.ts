import {
    DimensionType,
    FilterOperator,
    isSupabaseTableName,
    ParameterError,
    SUPABASE_REST_PATH,
    type ApiConnectorType,
} from '@lightdash/common';
import { z } from 'zod';
import {
    column as catalogColumn,
    defineLiveCatalog,
    toLiveModelName,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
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

/**
 * A column's comment as its author wrote it: PostgREST adds a "Note:"
 * heading and key notes such as "<pk/>", which are left out.
 */
const toComment = (description: string | null): string | undefined =>
    (description ?? '')
        .replace(/<(pk|fk)[^>]*\/>/g, '')
        .replace(/^Note:\s*/m, '')
        .trim() || undefined;

/**
 * A table or view as a catalog table, named after it: a column per column
 * of it, in the Data API's order, each with its Postgres type and comment.
 */
export const toSupabaseTable = (
    table: string,
    columns: SupabaseColumn[],
): LiveCatalogTable => {
    const kept = columns.slice(0, SUPABASE_MAX_COLUMNS);
    const keys = toUniqueLiveColumnKeys(kept.map(({ name }) => name));
    return {
        name: toLiveModelName(table),
        apiName: table,
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: kept.map((column, index) =>
            catalogColumn({
                key: keys[index],
                vendorKey: column.name,
                description: toComment(column.description),
                vendorType: column.format ?? undefined,
                ...toFieldRules(column),
            }),
        ),
    };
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
            "Supabase lists no tables or views. Tables are read from the Data API's default schema (normally public); check that it holds tables and is exposed in the project's Data API settings.",
        );
    }
    return { tables };
};

/** What Supabase offers: every table and view a Refresh finds, each a table named after it. */
export const supabaseCatalog = defineLiveCatalog<
    ApiConnectorType.SUPABASE,
    { tables?: Record<string, z.infer<typeof tableSchema> | undefined> }
>({
    kind: 'records',
    tables: [],
    scan: scanSupabaseTables,
    metadata: z.object({
        tables: z
            .record(z.string(), tableSchema.optional().catch(undefined))
            .optional(),
    }),
    extend: ({ tables }) => ({
        tables: Object.entries(tables ?? {}).flatMap(([table, definition]) =>
            definition
                ? [toSupabaseTable(table, readSupabaseColumns(definition))]
                : [],
        ),
    }),
});
