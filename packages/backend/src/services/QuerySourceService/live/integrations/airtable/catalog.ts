import {
    DimensionType,
    FilterOperator,
    getAirtableTablesPath,
    type ApiConnectorType,
} from '@lightdash/common';
import { z } from 'zod';
import {
    column,
    defineLiveCatalog,
    toLiveModelName,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveRuntime,
} from '../../sdk';

/** Most fields one table brings in; wider tables keep their first ones. */
export const AIRTABLE_MAX_FIELDS = 200;

/** Every record's id and creation time, which Airtable sends beside its fields. */
export const AIRTABLE_RECORD_ID = '$id';
export const AIRTABLE_CREATED_TIME = '$createdTime';
export const AIRTABLE_RECORD_COLUMNS = [
    AIRTABLE_RECORD_ID,
    AIRTABLE_CREATED_TIME,
];

const VALUE_FILTERS = [FilterOperator.EQUALS, FilterOperator.NOT_EQUALS];
const SET_FILTERS = [FilterOperator.NULL, FilterOperator.NOT_NULL];
const RANGE_FILTERS = [
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

export const AIRTABLE_TEXT_FILTERS = [
    ...VALUE_FILTERS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
    FilterOperator.STARTS_WITH,
    FilterOperator.ENDS_WITH,
    ...SET_FILTERS,
];

export const AIRTABLE_NUMBER_FILTERS = [
    ...VALUE_FILTERS,
    ...RANGE_FILTERS,
    ...SET_FILTERS,
];

/** An unticked checkbox is empty, so "is false" covers it. */
export const AIRTABLE_BOOLEAN_FILTERS = [FilterOperator.EQUALS];

export const AIRTABLE_DATE_FILTERS = [
    ...VALUE_FILTERS,
    ...RANGE_FILTERS,
    FilterOperator.IN_BETWEEN,
    ...SET_FILTERS,
];

/** A time "is" a day only as a range, so times take ranges. */
export const AIRTABLE_TIMESTAMP_FILTERS = [
    ...RANGE_FILTERS,
    FilterOperator.IN_BETWEEN,
    ...SET_FILTERS,
];

/** Every record's id and creation time, which Airtable sends beside its fields. */
const RECORD_COLUMNS: LiveCatalogColumn[] = [
    column({
        vendorKey: AIRTABLE_RECORD_ID,
        label: 'Record ID',
        description: "The record's Airtable id, rec followed by 14 characters.",
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS],
    }),
    column({
        vendorKey: AIRTABLE_CREATED_TIME,
        label: 'Created time',
        description: 'When the record was created, in UTC.',
        type: DimensionType.TIMESTAMP,
        filterOperators: AIRTABLE_TIMESTAMP_FILTERS,
    }),
];

/** The base schema's keys for one table, as the tables explore reads them. */
export const AIRTABLE_TABLE_COLUMNS = {
    id: 'id',
    name: 'name',
    description: 'description',
    primaryField: 'primaryField',
    fieldCount: 'fieldCount',
} as const;

/**
 * The table every source has: the tables of the base, from the base
 * schema. Each table's records are a table of their own, from the scan.
 */
export const AIRTABLE_TABLES: LiveCatalogTable[] = [
    {
        name: 'tables',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: AIRTABLE_TABLE_COLUMNS.id,
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: AIRTABLE_TABLE_COLUMNS.name,
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: AIRTABLE_TABLE_COLUMNS.description,
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: AIRTABLE_TABLE_COLUMNS.primaryField,
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: AIRTABLE_TABLE_COLUMNS.fieldCount,
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
        ],
    },
];

const fieldSchema = z.object({
    id: z.string(),
    name: z.string(),
    type: z.string(),
    description: z.string().optional(),
    options: z
        .object({
            result: z.object({ type: z.string() }).nullable().optional(),
        })
        .nullable()
        .optional(),
});

/** One table in the base schema (`GET /v0/meta/bases/{baseId}/tables`). */
export const airtableTableSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    primaryFieldId: z.string().optional(),
    fields: z.array(fieldSchema),
});

export type AirtableTable = z.infer<typeof airtableTableSchema>;
export type AirtableField = z.infer<typeof fieldSchema>;

/** The base schema's tables in Airtable's order, skipping any of an unknown shape. */
export const readAirtableTables = (tables: unknown[]): AirtableTable[] =>
    tables.flatMap((table) => {
        const parsed = airtableTableSchema.safeParse(table);
        return parsed.success ? [parsed.data] : [];
    });

const NUMBER_TYPES = new Set([
    'number',
    'currency',
    'percent',
    'rating',
    'count',
    'autoNumber',
    'duration',
]);
const TIMESTAMP_TYPES = new Set([
    'dateTime',
    'createdTime',
    'lastModifiedTime',
]);
/** Fields with no value to read. */
const SKIPPED_TYPES = new Set(['button']);

type FieldRules = Pick<LiveCatalogColumn, 'type' | 'filterOperators'>;

const toFieldRules = (type: string): FieldRules => {
    if (NUMBER_TYPES.has(type)) {
        return {
            type: DimensionType.NUMBER,
            filterOperators: AIRTABLE_NUMBER_FILTERS,
        };
    }
    if (type === 'checkbox') {
        return {
            type: DimensionType.BOOLEAN,
            filterOperators: AIRTABLE_BOOLEAN_FILTERS,
        };
    }
    if (type === 'date') {
        return {
            type: DimensionType.DATE,
            filterOperators: AIRTABLE_DATE_FILTERS,
        };
    }
    if (TIMESTAMP_TYPES.has(type)) {
        return {
            type: DimensionType.TIMESTAMP,
            filterOperators: AIRTABLE_TIMESTAMP_FILTERS,
        };
    }
    // Text, selects, people, links, lookups, attachments: read as text
    return {
        type: DimensionType.STRING,
        filterOperators: AIRTABLE_TEXT_FILTERS,
    };
};

/** Formulas and rollups take the type of their result. */
const getValueType = ({ type, options }: AirtableField) =>
    (type === 'formula' || type === 'rollup') && options?.result?.type
        ? options.result.type
        : type;

/** The fields a table's records can be read by, in Airtable's order. */
const getReadableFields = (fields: AirtableField[]) =>
    fields
        .filter(
            (field) =>
                !SKIPPED_TYPES.has(field.type) &&
                !AIRTABLE_RECORD_COLUMNS.includes(field.name),
        )
        .slice(0, AIRTABLE_MAX_FIELDS);

/**
 * One table's records as a catalog table: the record id, the creation
 * time and a column per readable field, each with Airtable's name, type
 * and description of the field. Named from the table's id, which survives
 * renames.
 */
export const toAirtableRecordsTable = (
    table: AirtableTable,
): LiveCatalogTable => {
    const readable = getReadableFields(table.fields);
    const keys = toUniqueLiveColumnKeys(
        readable.map(({ name }) => name),
        RECORD_COLUMNS.map(({ key }) => key),
    );
    const description = table.description?.trim();
    return {
        name: toLiveModelName(table.id),
        apiName: table.id,
        label: table.name.trim() || undefined,
        ...(description ? { description } : {}),
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            ...RECORD_COLUMNS,
            ...readable.map((field, index) =>
                column({
                    key: keys[index],
                    vendorKey: field.name,
                    label: field.name.trim() || undefined,
                    description: field.description?.trim() || undefined,
                    vendorType: field.type,
                    ...toFieldRules(getValueType(field)),
                }),
            ),
        ],
    };
};

const tablesSchema = z.object({ tables: z.array(z.unknown()) });

/** Every table of the base with its fields. Needs schema.bases:read. */
export const readAirtableBase = async ({
    settings,
    runtime,
}: {
    settings: { baseId: string };
    runtime: LiveRuntime;
}): Promise<AirtableTable[]> => {
    const { tables } = await runtime.fetch(
        {
            method: 'GET',
            path: getAirtableTablesPath(settings.baseId),
            body: undefined,
        },
        tablesSchema,
    );
    return readAirtableTables(tables);
};

/** What Airtable offers: the tables of the base, then each table's records, which a Refresh finds. */
export const airtableCatalog = defineLiveCatalog<
    ApiConnectorType.AIRTABLE,
    { tables: AirtableTable[] }
>({
    kind: 'records',
    tables: AIRTABLE_TABLES,
    scan: async (args) => ({ tables: await readAirtableBase(args) }),
    metadata: z.object({
        tables: z.array(airtableTableSchema).catch([]),
    }),
    extend: ({ tables }) => ({ tables: tables.map(toAirtableRecordsTable) }),
});
