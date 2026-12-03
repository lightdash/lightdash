import { DimensionType, FilterOperator } from '@lightdash/common';
import { z } from 'zod';
import {
    column,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveRuntime,
} from '../../sdk';
import { PylonAccessError } from './api';

/** A custom field's API name: its slug under `custom_fields.`. */
const CUSTOM_FIELD_PREFIX = 'custom_fields.';

/** Custom field slugs, such as `priority` or `chat_widget.os`. */
const CUSTOM_FIELD_SLUG = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

export const isPylonCustomFieldSlug = (slug: string) =>
    CUSTOM_FIELD_SLUG.test(slug);

export const toPylonCustomFieldApiName = (slug: string) =>
    `${CUSTOM_FIELD_PREFIX}${slug}`;

/** The custom field slug an API name reads, or null for a record field. */
export const readPylonCustomFieldSlug = (apiName: string): string | null =>
    apiName.startsWith(CUSTOM_FIELD_PREFIX)
        ? apiName.slice(CUSTOM_FIELD_PREFIX.length)
        : null;

/** Whether a column is a custom field a request may ask for. */
export const isPylonCustomFieldColumn = (requested: string) => {
    const slug = readPylonCustomFieldSlug(requested);
    return slug !== null && isPylonCustomFieldSlug(slug);
};

const customFieldValueSchema = z
    .object({
        value: z.unknown().optional(),
        values: z.array(z.unknown()).nullable().optional(),
    })
    .passthrough();

/** A record's custom fields, as issues, accounts, contacts and custom objects carry them. */
export const pylonCustomFieldsSchema = z
    .record(z.string(), customFieldValueSchema.nullable())
    .nullable()
    .optional();

type PylonCustomFields = z.infer<typeof pylonCustomFieldsSchema>;

/** How a typed custom field's text value is read. */
export type PylonCustomFieldValueType = 'number' | 'boolean' | 'date';

/** Pylon stores custom field values as text; anything else reads as empty. */
const toText = (value: unknown): string | null =>
    typeof value === 'string' && value !== '' ? value : null;

const toTyped = (text: string, type: PylonCustomFieldValueType) => {
    switch (type) {
        case 'number': {
            const number = Number(text);
            return Number.isFinite(number) ? number : null;
        }
        case 'boolean':
            if (text === 'true') return true;
            return text === 'false' ? false : null;
        case 'date':
            // Pylon dates and datetimes are RFC 3339; a UTC day either way
            return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
        default:
            return text;
    }
};

/**
 * A custom field's value: typed when its type is known, else text, with
 * several values joined by commas.
 */
export const readPylonCustomFieldValue = (
    customFields: PylonCustomFields,
    slug: string,
    type?: PylonCustomFieldValueType,
): string | number | boolean | null => {
    const field = customFields?.[slug];
    if (!field) return null;
    if (field.values && field.values.length > 0) {
        const values = field.values.flatMap((value) => toText(value) ?? []);
        return values.length > 0 ? values.join(', ') : null;
    }
    const text = toText(field.value);
    return text !== null && type ? toTyped(text, type) : text;
};

/** The objects whose custom fields Pylon's custom-fields API lists. */
export const PYLON_CUSTOM_FIELD_OBJECTS = {
    issues: 'issue',
    accounts: 'account',
    contacts: 'contact',
} as const;

export type PylonCustomFieldTable = keyof typeof PYLON_CUSTOM_FIELD_OBJECTS;

/** Custom fields a declared column already reads, by table. */
const DECLARED_CUSTOM_FIELDS: Record<string, readonly string[]> = {
    issues: ['priority'],
};

export const PYLON_CUSTOM_FIELDS_PATH = '/custom-fields';

const optionSchema = z.object({ slug: z.string(), label: z.string() });

/** A custom field definition, as a Refresh stores it. */
const customFieldSchema = z.object({
    slug: z.string(),
    label: z.string(),
    description: z.string().nullable().optional(),
    type: z.string(),
    select_metadata: z
        .object({ options: z.array(optionSchema).nullable().optional() })
        .nullable()
        .optional(),
});

type PylonCustomField = z.infer<typeof customFieldSchema>;

export const pylonCustomFieldsMetadataSchema = z
    .object({
        issues: z.array(customFieldSchema),
        accounts: z.array(customFieldSchema),
        contacts: z.array(customFieldSchema),
    })
    .partial();

export type PylonCustomFieldsMetadata = z.infer<
    typeof pylonCustomFieldsMetadataSchema
>;

const customFieldsPageSchema = z.object({
    data: z.array(z.unknown()),
    pagination: z
        .object({ cursor: z.string(), has_next_page: z.boolean() })
        .nullable()
        .optional(),
});

/** Pages of definitions a Refresh reads per object. */
const MAX_DEFINITION_PAGES = 5;

const MAX_CUSTOM_FIELDS = 200;

/** One object's custom field definitions; ones in another shape are skipped. */
const readDefinitions = async (
    runtime: LiveRuntime,
    objectType: string,
): Promise<PylonCustomField[]> => {
    const definitions: PylonCustomField[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_DEFINITION_PAGES; page += 1) {
        // eslint-disable-next-line no-await-in-loop
        const { data, pagination } = await runtime.fetch(
            {
                method: 'GET',
                path: PYLON_CUSTOM_FIELDS_PATH,
                query: {
                    object_type: objectType,
                    ...(cursor ? { cursor } : {}),
                },
                body: undefined,
            },
            customFieldsPageSchema,
        );
        data.forEach((item) => {
            const parsed = customFieldSchema.safeParse(item);
            if (parsed.success) definitions.push(parsed.data);
        });
        cursor =
            pagination?.has_next_page && pagination.cursor
                ? pagination.cursor
                : undefined;
        if (!cursor) break;
    }
    return definitions;
};

/**
 * Reads the custom field definitions of issues, accounts and contacts, one
 * call each. A throttled or failing Pylon fails the Refresh, so the last
 * good scan stays; an object the token can't read gets no custom fields.
 */
export const scanPylonCustomFields = async (
    runtime: LiveRuntime,
): Promise<PylonCustomFieldsMetadata> => {
    const entries = await Promise.all(
        Object.entries(PYLON_CUSTOM_FIELD_OBJECTS).map(
            async ([table, objectType]) => {
                try {
                    return [
                        table,
                        await readDefinitions(runtime, objectType),
                    ] as const;
                } catch (error) {
                    // Only a token that can't read the object skips it; any
                    // other failure fails the Refresh, so the last good scan stays
                    if (!(error instanceof PylonAccessError)) throw error;
                    return [table, []] as const;
                }
            },
        ),
    );
    return Object.fromEntries(entries);
};

const VALUE_FILTERS = [FilterOperator.EQUALS, FilterOperator.NOT_EQUALS];
const SET_FILTERS = [FilterOperator.NULL, FilterOperator.NOT_NULL];
const TEXT_FILTERS = [FilterOperator.INCLUDE, FilterOperator.NOT_INCLUDE];

/** Filters on a custom date, searched as a range of UTC days. */
const DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

type CustomFieldRule = {
    type: DimensionType;
    filterOperators: FilterOperator[];
    /** Values are option slugs. */
    hasOptions?: boolean;
};

/**
 * Every custom field type read, with the filters Pylon's search applies to
 * it; relationship and rollup fields aren't read.
 */
const CUSTOM_FIELD_RULES: Record<string, CustomFieldRule> = {
    text: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...TEXT_FILTERS, ...SET_FILTERS],
    },
    url: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...TEXT_FILTERS, ...SET_FILTERS],
    },
    select: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...SET_FILTERS],
        hasOptions: true,
    },
    multiselect: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...SET_FILTERS],
        hasOptions: true,
    },
    user: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...SET_FILTERS],
    },
    contact: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...SET_FILTERS],
    },
    number: {
        type: DimensionType.NUMBER,
        filterOperators: [
            FilterOperator.GREATER_THAN,
            FilterOperator.LESS_THAN,
            ...SET_FILTERS,
        ],
    },
    boolean: {
        type: DimensionType.BOOLEAN,
        filterOperators: [FilterOperator.EQUALS],
    },
    date: { type: DimensionType.DATE, filterOperators: DATE_FILTERS },
    datetime: { type: DimensionType.DATE, filterOperators: DATE_FILTERS },
};

/** How a request reads a column of this dimension type. */
export const toPylonCustomFieldValueType = (
    type: DimensionType,
): PylonCustomFieldValueType | null => {
    switch (type) {
        case DimensionType.NUMBER:
            return 'number';
        case DimensionType.BOOLEAN:
            return 'boolean';
        case DimensionType.DATE:
            return 'date';
        default:
            return null;
    }
};

/**
 * A custom field's name among `taken` ones: its slug in lower case with
 * `_` for other characters, prefixed when that is taken or doesn't start
 * with a letter.
 */
export const toPylonCustomFieldName = (
    slug: string,
    taken: ReadonlySet<string>,
) => {
    const name = slug.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    return /^[a-z]/.test(name) && !taken.has(name) ? name : `field_${name}`;
};

/**
 * A column per custom field the table doesn't declare, keyed from its API
 * name after the table's own keys, with Pylon's label, description, type
 * and, for a select, options. Unknown types add nothing, and
 * neither does a field whose name the table's columns or an earlier field
 * already have.
 */
export const toPylonCustomFieldColumns = (
    table: LiveCatalogTable,
    fields: PylonCustomField[] | undefined,
): LiveCatalogColumn[] => {
    const names = new Set(table.columns.map(({ key }) => key));
    const declaredSlugs = DECLARED_CUSTOM_FIELDS[table.name] ?? [];
    const kept = (fields ?? [])
        .filter(
            ({ slug, type }) =>
                isPylonCustomFieldSlug(slug) &&
                Object.hasOwn(CUSTOM_FIELD_RULES, type) &&
                !declaredSlugs.includes(slug),
        )
        .slice(0, MAX_CUSTOM_FIELDS)
        .filter(({ slug }) => {
            const name = toPylonCustomFieldName(slug, names);
            if (names.has(name)) return false;
            names.add(name);
            return true;
        });
    const keys = toUniqueLiveColumnKeys(
        kept.map(({ slug }) => toPylonCustomFieldApiName(slug)),
        table.columns.map(({ key }) => key),
    );
    return kept.map((field, index) => {
        const rule = CUSTOM_FIELD_RULES[field.type];
        const options = rule.hasOptions
            ? (field.select_metadata?.options ?? [])
            : [];
        return column({
            key: keys[index],
            vendorKey: toPylonCustomFieldApiName(field.slug),
            label: field.label,
            description: field.description ?? undefined,
            vendorType: field.type,
            options:
                options.length > 0
                    ? options.map(({ slug, label }) => ({ value: slug, label }))
                    : undefined,
            type: rule.type,
            filterOperators: rule.filterOperators,
        });
    });
};
